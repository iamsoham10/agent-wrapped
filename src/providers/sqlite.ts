import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import type { Reader } from './filesystem.js';

export function supportsImmutable(version: string) {
  const [major, minor] = version.split('.').map(Number);
  return major >= 24 || (major === 22 && minor >= 16);
}

async function snapshotMode(reader: Reader, path: string) {
  const before = reader.skipped;
  const journal = await reader.inspect(path + '-journal');
  const wal = await reader.inspect(path + '-wal');
  const shm = await reader.inspect(path + '-shm');
  if (journal || reader.skipped !== before) return;
  if (!wal && !shm) return 'immutable';
  // Both sidecars must already exist. Never ignore committed WAL frames.
  if (wal && shm && shm.size >= 32768) return 'wal';
}

export async function readSnapshot<T>(
  reader: Reader, path: string, label: string, query: (db: DatabaseSync, tables: Set<string>) => T
): Promise<T | undefined> {
  const info = await reader.inspect(path);
  if (!info) return;
  if (!supportsImmutable(process.versions.node)) {
    reader.skip('SQLite history needs Node 22.16+ on the 22 line or Node 24+.');
    return;
  }
  const retry = label + ' database could not be read safely. Close ' + label + ' and retry.';
  const mode = await snapshotMode(reader, path);
  if (!mode) { reader.skip(retry); return; }
  const uri = pathToFileURL(path);
  uri.search = mode === 'wal' ? 'mode=ro&readonly_shm=1' : 'mode=ro&immutable=1';
  let result: T;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(uri.href, { readOnly: true, allowExtension: false });
    try {
      db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; BEGIN');
      const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(t => String(t.name)));
      result = query(db, tables);
    } finally { db.close(); }
  } catch {
    reader.skip(retry);
    return;
  }
  const after = await reader.inspect(path);
  if (!after || after.ino !== info.ino || after.dev !== info.dev ||
      (mode === 'immutable' && (after.mtimeMs !== info.mtimeMs || after.size !== info.size)) ||
      await snapshotMode(reader, path) !== mode) { reader.skip(retry); return; }
  return result;
}
