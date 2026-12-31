import { join } from 'node:path';
import type { Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { object, row, str, textParts, timestamp, workspace, type Data } from '../metadata.js';

function visible(content: unknown) {
  const text = textParts(content);
  return !!text && !/^(?:<session_context>|<hook_context>|<environment_context>)/i.test(text);
}

// Retain ordering for every role so rewinding to an assistant message works.
async function read(reader: Reader, path: string): Promise<Session | undefined> {
  const messages = new Map<string, { user: boolean; visible: boolean; time?: number; display: boolean }>();
  let id = '';
  let subagent = false;
  function message(data: Data, fallback = '') {
    const key = str(data.id) || fallback;
    if (!key) throw Error();
    messages.set(key, {
      user: data.type === 'user' && !data.synthetic,
      visible: visible(data.displayContent ?? data.content),
      display: data.displayContent != null, time: timestamp(data.timestamp)
    });
  }
  function metadata(data: Data) {
    id = str(data.sessionId) || id;
    if (data.kind === 'subagent' || data.subagentMetadata) subagent = true;
    if (Array.isArray(data.messages)) {
      messages.clear();
      data.messages.forEach((value, index) => message(object(value), '#' + index));
    }
  }
  function patch(data: Data) {
    const existing = messages.get(str(data.id));
    if (existing && !existing.display && 'content' in data) existing.visible = visible(data.content);
  }
  if (path.endsWith('.json')) {
    const data = row(await reader.text(path) ?? '');
    if (!Array.isArray(data.messages)) throw Error();
    metadata(data);
  } else {
    for await (const line of reader.lines(path)) {
      const data = row(line);
      if ('$rewindTo' in data) {
        const ids = [...messages.keys()];
        const index = ids.indexOf(str(data.$rewindTo));
        for (const key of ids.slice(Math.max(0, index))) messages.delete(key);
      } else if ('$patch' in data) {
        const update = object(data.$patch);
        patch(update);
        if (Array.isArray(update.updates)) for (const entry of update.updates) patch(object(entry));
        if (Array.isArray(update.removeIds)) for (const key of update.removeIds) messages.delete(str(key));
        if (Array.isArray(update.orderIds)) for (const key of update.orderIds) {
          const value = messages.get(key);
          if (value) { messages.delete(key); messages.set(key, value); }
        }
      } else if ('$set' in data) metadata(object(data.$set));
      else if (data.type && data.id) message(data);
      else metadata(data);
    }
  }
  if (subagent) return;
  if (!id) throw Error();
  const session: Session = { provider: 'gemini', id, prompts: [] };
  for (const { user, visible, time } of messages.values()) {
    if (user && visible && time !== undefined) session.prompts.push({ timestamp: time });
  }
  return session;
}

export async function discover(home: string) {
  const reader = new Reader(join(home, '.gemini/tmp'), home);
  const sessions = new Map<string, Session>();
  const logs = new Set<string>();
  for (const dir of await reader.list(reader.root, true)) {
    const files = await reader.list(join(dir, 'chats'), false, /^session-.+\.jsonl?$/);
    if (!files.length) continue;
    const project = workspace(await reader.text(join(dir, '.project_root'), 65536));
    for (const file of files) {
      const session = await reader.attempt(() => read(reader, file));
      if (!session || logs.has(session.id)) continue;
      sessions.set(session.id, { ...session, ...project });
      if (file.endsWith('.jsonl')) logs.add(session.id);
    }
  }
  return reader.result('gemini', [...sessions.values()]);
}
