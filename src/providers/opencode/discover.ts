import { basename, join } from 'node:path';
import { readSnapshot } from '../sqlite.js';
import type { DatabaseSync } from 'node:sqlite';
import type { Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { object, row, str, timestamp, workspace } from '../metadata.js';

type Sessions = Map<string, Session>;

export { supportsImmutable } from '../sqlite.js';

function query(db: DatabaseSync, modern: boolean): Sessions {
  // Both queries return metadata only. Inspect text presence inside SQLite
  // without materializing message contents in the result set.
  const sql = modern ? `
    SELECT s.id, s.directory, m.id AS message, m.time_created AS created
    FROM session_v2 s JOIN session_message m ON s.id = m.session_id
    WHERE s.parent_id IS NULL AND m.type = 'user'
      AND CASE WHEN json_valid(m.data) THEN
        length(trim(json_extract(m.data, '$.text'))) > 0
        AND NOT coalesce(json_extract(m.data, '$.synthetic'), 0) END
  ` : `
    SELECT s.id, s.directory, m.id AS message,
      coalesce(json_extract(m.data, '$.time.created'), m.time_created) AS created
    FROM session s JOIN message m ON m.session_id = s.id
    WHERE s.parent_id IS NULL
      AND CASE WHEN json_valid(m.data) THEN json_extract(m.data, '$.role') = 'user'
        AND NOT coalesce(json_extract(m.data, '$.synthetic'), 0) END
      AND EXISTS (
        SELECT 1 FROM part p WHERE p.message_id = m.id AND p.session_id = s.id
          AND CASE WHEN json_valid(p.data) THEN
            json_extract(p.data, '$.type') = 'text'
            AND NOT coalesce(json_extract(p.data, '$.synthetic'), 0)
            AND NOT coalesce(json_extract(p.data, '$.ignored'), 0)
            AND length(trim(json_extract(p.data, '$.text'))) > 0 END
      )
  `;
  const sessions: Sessions = new Map();
  for (const item of db.prepare(sql).iterate()) {
    const id = str(item.id);
    const time = timestamp(item.created);
    if (!id || time === undefined) continue;
    let session = sessions.get(id);
    if (!session) {
      session = { id, provider: 'opencode', prompts: [], ...workspace(item.directory) };
      sessions.set(id, session);
    }
    session.prompts.push({ timestamp: time });
  }
  return sessions;
}

async function database(reader: Reader, sessions: Sessions) {
  const path = join(reader.root, 'opencode.db');
  const loaded = await readSnapshot(reader, path, 'OpenCode', (db, tables) => {
    const result: Sessions = new Map();
    let recognized = false;
    for (const modern of [false, true]) {
      const required = modern ? ['session_v2', 'session_message'] : ['session', 'message', 'part'];
      if (!required.every(name => tables.has(name))) continue;
      recognized = true;
      try {
        for (const [id, session] of query(db, modern)) result.set(id, session);
      } catch { reader.skip('Could not read an OpenCode database schema.'); }
    }
    if (!recognized) reader.skip('Unsupported OpenCode database schema.');
    return result;
  });
  if (loaded) for (const [id, session] of loaded) sessions.set(id, session);
}

async function legacy(reader: Reader, sessions: Sessions) {
  const storage = join(reader.root, 'storage');
  const read = (file: string) => reader.attempt(async () => row(await reader.text(file) ?? ''));
  for (const dir of await reader.list(join(storage, 'session'), true)) {
    for (const file of await reader.list(dir, false, /^ses_[\w-]+\.json$/)) {
      const data = await read(file);
      const id = basename(file, '.json');
      if (!data || data.id !== id || data.parentID || sessions.has(id)) continue;
      const session: Session = { provider: 'opencode', id, prompts: [], ...workspace(data.directory) };
      const files = await reader.list(join(storage, 'message', id), false, /^msg_[\w-]+\.json$/);
      for (const path of files) {
        const msg = await read(path);
        const message = basename(path, '.json');
        if (!msg || msg.id !== message || msg.sessionID !== id || msg.role !== 'user' || msg.synthetic) continue;
        const time = timestamp(object(msg.time).created);
        if (time === undefined) continue;
        for (const part of await reader.list(join(storage, 'part', message), false, /^prt_[\w-]+\.json$/)) {
          const item = await read(part);
          if (item?.type === 'text' && item.messageID === message && item.sessionID === id &&
              !item.ignored && !item.synthetic && str(item.text)) {
            session.prompts.push({ timestamp: time });
            break;
          }
        }
      }
      sessions.set(id, session);
    }
  }
}

export async function discover(root: string, anchor = root) {
  const reader = new Reader(root, anchor);
  const sessions: Sessions = new Map();
  await reader.attempt(() => database(reader, sessions));
  await reader.attempt(() => legacy(reader, sessions));
  return reader.result('opencode', [...sessions.values()]);
}
