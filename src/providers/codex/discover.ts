import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { object, row, str, textParts, timestamp, workspace } from '../metadata.js';

interface Rollout {
  session: Session;
  parent: string;
  events: { timestamp: number; item: string; fingerprint: string }[];
}

type CodexSource = 'codex' | 'codexApp';

async function read(reader: Reader, path: string, provider: CodexSource) {
  let rollout: Rollout | undefined;
  let paginated = false;
  const items = new Set<string>();
  for await (const line of reader.lines(path)) {
    let entry;
    try { entry = row(line); } catch { reader.skip(); continue; }
    const data = object(entry.payload);
    if (entry.type === 'session_meta') {
      if (rollout) continue; // A copied fork may include the parent's header.
      const selected = provider === 'codex' ? data.source === 'cli'
        : data.source === 'vscode' || data.source === 'appServer' || data.source === 'app_server';
      if (!selected || (data.thread_source && data.thread_source !== 'user') ||
          data.parent_thread_id || data.agent_path || data.agent_role) return;
      const id = str(data.id);
      if (!id) throw Error();
      paginated = data.history_mode === 'paginated';
      rollout = {
        session: { id, provider, prompts: [], ...workspace(data.cwd) },
        parent: str(data.forked_from_id), events: []
      };
      continue;
    }
    if (!rollout || entry.type !== 'event_msg') continue;
    const item = object(data.item);
    if (paginated ? data.type !== 'item_completed' || item.type !== 'UserMessage'
                  : data.type !== 'user_message') continue;
    const time = timestamp(entry.timestamp);
    const text = paginated ? textParts(item.content) : str(data.message);
    const id = paginated ? str(item.id) : str(data.message_id);
    if (!text || time === undefined || (id && items.has(id))) continue;
    if (id) items.add(id);
    // Compare ordered prefixes only within a declared parent/child relationship.
    const fingerprint = createHash('sha256').update(text).digest('hex');
    rollout.events.push({ timestamp: time, item: id, fingerprint });
  }
  if (!rollout) throw Error();
  return rollout;
}

export async function discover(home: string, provider: CodexSource = 'codex') {
  const reader = new Reader(join(home, '.codex'), home);
  const byId = new Map<string, Rollout>();
  async function folder(path: string) {
    for (const file of await reader.list(path, false, /^rollout-.+\.jsonl(?:\.zst)?$/)) {
      const result = await reader.attempt(() => read(reader, file, provider));
      if (result && !byId.has(result.session.id)) byId.set(result.session.id, result);
    }
  }
  for (const year of await reader.list(join(reader.root, 'sessions'), true, /^\d{4}$/)) {
    for (const month of await reader.list(year, true, /^(0[1-9]|1[0-2])$/)) {
      for (const day of await reader.list(month, true, /^(0[1-9]|[12]\d|3[01])$/)) await folder(day);
    }
  }
  await folder(join(reader.root, 'archived_sessions'));
  const sessions: Session[] = [];
  for (const { session, parent, events } of byId.values()) {
    const inherited = byId.get(parent)?.events ?? [];
    let first = 0;
    while (first < events.length && first < inherited.length) {
      const a = events[first], b = inherited[first];
      if ((a.item && b.item) ? a.item !== b.item : a.fingerprint !== b.fingerprint) break;
      first++;
    }
    session.prompts = events.slice(first).map(({ timestamp }) => ({ timestamp }));
    sessions.push(session);
  }
  return reader.result(provider, sessions);
}
