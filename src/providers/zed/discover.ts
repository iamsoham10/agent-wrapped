import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import * as zlib from 'node:zlib';
import { YEAR, type Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { object, row, str, timestamp, workspace, type Data } from '../metadata.js';
import { readSnapshot } from '../sqlite.js';

export function threadLocation(platform = process.platform, home = homedir(), env = process.env) {
  if (platform === 'win32') {
    const anchor = env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local');
    return { anchor, root: win32.join(anchor, 'Zed', 'threads'), label: '%LOCALAPPDATA%/Zed/threads/threads.db' };
  }
  if (platform === 'darwin') {
    const suffix = 'Library/Application Support/Zed/threads';
    return { anchor: home, root: posix.join(home, suffix), label: '~/' + suffix + '/threads.db' };
  }
  const xdg = env.XDG_DATA_HOME;
  const custom = xdg && posix.isAbsolute(xdg);
  const anchor = custom ? xdg : home;
  return {
    anchor, root: posix.join(anchor, custom ? 'zed/threads' : '.local/share/zed/threads'),
    label: (custom ? '$XDG_DATA_HOME' : '~/.local/share') + '/zed/threads/threads.db'
  };
}

function project(raw: unknown, snapshot: Data) {
  const paths = str(raw);
  if (paths) {
    try {
      const decoded: unknown = JSON.parse(paths);
      if (Array.isArray(decoded)) return decoded.length === 1 ? workspace(decoded[0]) : {};
      if (typeof decoded === 'string') return workspace(decoded);
    } catch {
      // Older stores may contain one unquoted path. Reject ambiguous lists.
      if (!/[\n\r,;\0]/.test(paths)) return workspace(paths);
    }
  }
  const trees = snapshot.worktree_snapshots;
  if (!Array.isArray(trees) || trees.length !== 1) return {};
  const tree = object(trees[0]);
  return workspace(tree.abs_path ?? tree.root_path);
}

function hasText(content: unknown) {
  if (typeof content === 'string') return !!content.trim();
  return Array.isArray(content) && content.some(part => {
    const block = object(part);
    return str(block.Text) || (block.type === 'text' && str(block.text));
  });
}

function userMessage(entry: Data) {
  const user = entry.User ? object(entry.User) : entry;
  if (!entry.User && str(user.role).toLowerCase() !== 'user') return;
  if (user.is_hidden || user.is_synthetic || user.is_draft ||
      (Array.isArray(user.tool_results) && user.tool_results.length)) return;
  if (hasText(user.content) || hasText(user.segments) || str(user.text)) return user;
}

function sessionFromThread(reader: Reader, item: Data, thread: Data): Session | undefined {
  if (thread.subagent_context || thread.parent_id || thread.is_draft) return;
  if (!str(item.id) || !Array.isArray(thread.messages)) throw Error();
  const initial = object(thread.initial_project_snapshot);
  const created = timestamp(item.created_at) ?? timestamp(thread.created_at) ?? timestamp(initial.timestamp);
  const updated = timestamp(item.updated_at) ?? timestamp(thread.updated_at);
  // A thread-wide timestamp is useful only if both bounds establish one local day.
  const sameDay = created !== undefined && updated !== undefined && created <= updated &&
    new Date(created).toDateString() === new Date(updated).toDateString();
  const session: Session = { provider: 'zed', id: str(item.id), prompts: [],
    ...project(item.folder_paths, initial) };
  // A later copy can provide a date missing on an earlier copy of the same prompt.
  const dates = new Map<string | number | symbol, number | undefined>();
  for (const value of thread.messages) {
    const entry = object(value);
    const user = userMessage(entry);
    if (!user) continue;
    const explicit = timestamp(user.timestamp) ?? timestamp(user.created_at) ?? timestamp(entry.timestamp);
    const key = typeof user.id === 'number' ? user.id : str(user.id) || Symbol();
    if (dates.get(key) === undefined) dates.set(key, explicit);
  }
  for (const explicit of dates.values()) {
    const time = explicit ?? (sameDay ? created : undefined);
    if (time === undefined) {
      if (updated === undefined || updated >= +new Date(YEAR, 0, 1)) {
        reader.skip('Zed prompts without a reliable local day were excluded.');
      }
      continue;
    }
    session.prompts.push({timestamp: time});
  }
  if (session.prompts.length) return session;
}

// Bound both the input fetched from SQLite and the expanded in-memory document.
const maxBytes = 64 * 1024 * 1024;

export async function discover(location = threadLocation()) {
  const reader = new Reader(location.root, location.anchor);
  const file = join(location.root, 'threads.db');
  const sessions = await readSnapshot(reader, file, 'Zed', (db, tables) => {
    const result: Session[] = [];
    const columns = new Set(db.prepare('PRAGMA table_info(threads)').all().map(c => c.name));
    if (!tables.has('threads') || !['id','data','data_type','updated_at'].every(key => columns.has(key))) {
      reader.skip('Unsupported Zed thread database.');
      return result;
    }
    const query = db.prepare(`
      SELECT id, data_type, updated_at,
        ${columns.has('created_at') ? 'created_at' : 'NULL'} AS created_at,
        ${columns.has('folder_paths') ? 'folder_paths' : 'NULL'} AS folder_paths,
        CASE WHEN length(CAST(data AS BLOB)) <= ? THEN CAST(data AS BLOB) END AS body
      FROM threads ${columns.has('parent_id') ? 'WHERE parent_id IS NULL' : ''}`);
    for (const item of query.iterate(maxBytes)) {
      try {
        if (!(item.body instanceof Uint8Array)) throw Error();
        let bytes = item.body;
        if (item.data_type === 'zstd') {
          if (!zlib.zstdDecompressSync) {
            reader.skip('Compressed Zed history requires Node with Zstandard support.');
            continue;
          }
          bytes = zlib.zstdDecompressSync(bytes, {maxOutputLength: maxBytes});
        } else if (item.data_type !== 'json') {
          reader.skip('Unsupported Zed thread encoding.');
          continue;
        }
        const thread = row(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8'));
        const session = sessionFromThread(reader, item, thread);
        if (session) result.push(session);
      } catch { reader.skip(); }
    }
    return result;
  });
  return reader.result('zed', sessions ?? []);
}
