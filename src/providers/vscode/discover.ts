import { lstat, open, readFile, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, win32, posix, isAbsolute, relative, sep, parse } from 'node:path';
import type { Session } from '../../types.js';
import { parseSession } from './parse.js';

export function userRoot(platform = process.platform, home = homedir(), env = process.env) {
  switch (platform) {
    case 'win32':
      return win32.join(env.APPDATA || win32.join(home, 'AppData', 'Roaming'), 'Code', 'User');
    case 'darwin':
      return posix.join(home, 'Library/Application Support/Code/User');
    case 'linux':
      return posix.join(env.XDG_CONFIG_HOME && posix.isAbsolute(env.XDG_CONFIG_HOME)
        ? env.XDG_CONFIG_HOME : posix.join(home, '.config'), 'Code/User');
    default: throw new Error('Unsupported platform');
  }
}

function workspaceName(raw: string): string | undefined {
  const data = JSON.parse(raw);
  const uri = data.folder ?? data.workspace;
  if (typeof uri !== 'string') return;
  const path = new URL(uri).pathname.replace(/\/+$/, '');
  const name = decodeURIComponent(posix.basename(path));
  if (/[\\/\x00-\x1f\x7f]/.test(name) || /^[A-Za-z]:$/.test(name)) return;
  return (data.folder ? name : name.replace(/\.code-workspace$/, '')).trim() || undefined;
}

interface Candidate {
  session: Session;
  jsonl: boolean;
  modified: number;
}

export async function discover(root = userRoot()) {
  let skipped = 0;
  let found = false;
  const sessions = new Map<string, Candidate>();
  const result = () => ({ found, skipped, sessions: Array.from(sessions.values(), c => c.session) });

  // Every directory between User and the file is checked before descending.
  const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
  let base: string;
  try {
    for (const dir of [join(root, '..'), root]) {
      const info = await lstat(dir);
      if (info.isSymbolicLink() || !info.isDirectory()) {
        skipped++;
        return result();
      }
    }
    base = await realpath(root);
    found = true;
  } catch (error) {
    if (!missing(error)) skipped++;
    return result();
  }

  async function inspect(path: string, directory = false) {
    try {
      const info = await lstat(path);
      if (info.isSymbolicLink() || !(directory ? info.isDirectory() : info.isFile())) {
        skipped++;
        return;
      }
      const rel = relative(base, await realpath(path));
      if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
        skipped++;
        return;
      }
      return info;
    } catch (error) {
      if (!missing(error)) skipped++;
    }
  }

  async function list(path: string) {
    if (!await inspect(path, true)) return [];
    try {
      return await readdir(path, { withFileTypes: true });
    } catch {
      skipped++;
      return [];
    }
  }

  async function scan(folder: string, workspaceId?: string) {
    const files = (await list(folder)).filter(e => /\.jsonl?$/.test(e.name));
    if (!files.length) return;
    let name: string | undefined;
    if (workspaceId && workspaceId !== 'no-workspace') {
      const meta = join(folder, '..', 'workspace.json');
      if (await inspect(meta)) {
        try { name = workspaceName(await readFile(meta, 'utf8')); }
        catch { skipped++; }
      }
    }
    for (const file of files) {
      const path = join(folder, file.name);
      const info = await inspect(path);
      if (!info) continue;
      const jsonl = file.name.endsWith('.jsonl');
      try {
        const handle = await open(path, 'r');
        let session: Session;
        try {
          const lines = jsonl ? handle.readLines() : [await handle.readFile('utf8')];
          session = await parseSession(lines, jsonl, parse(file.name).name);
        } finally {
          await handle.close();
        }
        if (name) {
          session.workspaceId = workspaceId;
          session.workspaceName = name;
        }
        const old = sessions.get(session.id);
        if (!old || (jsonl && !old.jsonl) || (jsonl === old.jsonl && info.mtimeMs > old.modified)) {
          sessions.set(session.id, { session, jsonl, modified: info.mtimeMs });
        }
      } catch { skipped++; }
    }
  }

  const storage = join(base, 'workspaceStorage');
  for (const entry of await list(storage)) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const folder = join(storage, entry.name);
    if (await inspect(folder, true)) await scan(join(folder, 'chatSessions'), entry.name);
  }
  const global = join(base, 'globalStorage');
  if (await inspect(global, true)) await scan(join(global, 'emptyWindowChatSessions'));
  return result();
}
