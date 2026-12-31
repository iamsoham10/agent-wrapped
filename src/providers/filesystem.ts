import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PassThrough } from 'node:stream';
import * as zlib from 'node:zlib';
import type { ProviderId, ProviderResult, Session } from '../types.js';

const MB = 1024 * 1024;
const limit = 512 * MB;
const maxLine = 16 * MB;

function inside(root: string, path: string) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

// A reader belongs to one approved source. Paths are built from fixed components
// and directory entries, never from workspace metadata or transcript contents.
export class Reader {
  skipped = 0;
  found = false;
  warnings = new Set<string>();
  private rootReal?: string;
  private checkedAnchor = false;
  constructor(readonly root: string, private readonly anchor = root) {}

  skip(message?: string) {
    this.skipped++;
    if (message) this.warnings.add(message);
  }

  async attempt<T>(operation: () => Promise<T>): Promise<T | undefined> {
    try { return await operation(); }
    catch { this.skip(); }
  }

  async inspect(path: string, directory = false) {
    try {
      if (!isAbsolute(this.anchor) || !inside(this.anchor, this.root) ||
          !inside(this.root, path) || /^[/\\]{2}/.test(this.anchor)) throw Error();
      if (!this.checkedAnchor) {
        const base = await lstat(this.anchor);
        if (!base.isDirectory() || base.isSymbolicLink()) throw Error();
        this.checkedAnchor = true;
      }
      let current = this.anchor;
      const parts = relative(this.anchor, path).split(sep).filter(Boolean);
      // Check the ancestors first, including intermediate .gemini and .codex
      // directories. Never enumerate those shared parent directories.
      for (const part of parts.slice(0, -1)) {
        current = join(current, part);
        const parent = await lstat(current);
        if (!parent.isDirectory() || parent.isSymbolicLink()) throw Error();
      }
      const info = await lstat(path);
      if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile() || info.nlink > 1)) throw Error();
      this.rootReal ??= await realpath(this.root);
      if (!inside(this.rootReal, await realpath(path))) throw Error();
      this.found = true;
      return info;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.skip();
    }
  }

  async list(path: string, directories: boolean, pattern = /./) {
    if (!await this.inspect(path, true)) return [];
    try {
      const names: string[] = [];
      for (const item of await readdir(path, { withFileTypes: true })) {
        if (!pattern.test(item.name)) continue;
        if (item.isSymbolicLink()) this.skip();
        else if (directories ? item.isDirectory() : item.isFile()) names.push(join(path, item.name));
      }
      return names.sort();
    } catch { this.skip(); return []; }
  }

  async text(path: string, max = 32 * MB) {
    const info = await this.inspect(path);
    if (!info) return;
    if (info.size > max) { this.skip(); return; }
    return this.attempt(async () => {
      const file = await open(path, 'r');
      try {
        const actual = await file.stat();
        if (actual.ino !== info.ino || actual.dev !== info.dev || actual.size > max) throw Error();
        const buffer = Buffer.alloc(actual.size);
        let offset = 0;
        while (offset < buffer.length) {
          const { bytesRead } = await file.read(buffer, offset, buffer.length - offset);
          if (!bytesRead) throw Error();
          offset += bytesRead;
        }
        return buffer.toString('utf8');
      } finally { await file.close(); }
    });
  }

  async *lines(path: string) {
    const info = await this.inspect(path);
    if (!info) throw Error();
    if (info.size > limit) throw Error();
    const compressed = path.endsWith('.zst');
    if (compressed && !zlib.createZstdDecompress) {
      this.warnings.add('Compressed history needs a Node release with Zstandard support.');
      throw Error();
    }
    const file = await open(path, 'r');
    try {
      const actual = await file.stat();
      if (info.ino !== actual.ino || info.dev !== actual.dev) throw Error();
      const input = file.createReadStream({ autoClose: false });
      const stream = new PassThrough();
      const done = compressed
        ? pipeline(input, zlib.createZstdDecompress(), stream)
        : pipeline(input, stream);
      // Consume pipeline failures even when a parser stops early.
      void done.catch(() => {});
      try {
        let total = 0;
        let pending = '';
        stream.setEncoding('utf8');
        for await (const chunk of stream) {
          total += Buffer.byteLength(chunk);
          if (total > limit) throw Error();
          const rows = (pending + chunk).split('\n');
          pending = rows.pop()!;
          if (pending.length > maxLine) throw Error();
          for (const row of rows) {
            if (row.length > maxLine) throw Error();
            if (row.trim()) yield row;
          }
        }
        await done;
        if (pending.trim()) yield pending;
      } finally {
        stream.destroy();
        input.destroy();
        await done.catch(() => {});
      }
    } finally { await file.close(); }
  }

  result(provider: ProviderId, sessions: Session[]): ProviderResult {
    const hasPrompts = sessions.some(session => session.prompts.length);
    const status = this.skipped ? (hasPrompts ? 'partial' : 'unavailable')
      : hasPrompts ? 'success' : this.found ? 'empty' : 'not-found';
    return { provider, status, sessions, skipped: this.skipped, warnings: [...this.warnings] };
  }
}
