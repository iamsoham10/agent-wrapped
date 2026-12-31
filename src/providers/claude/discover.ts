import { basename, join } from 'node:path';
import type { Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { object, row, str, textParts, timestamp, uuid, workspace } from '../metadata.js';

const generated = /^(?:<(?:(?:local-)?command[-_]|system-reminder|ide_|task-notification|hook_context|teammate-message|tick>|goal>)|\[Request interrupted by user)/i;

export async function discover(home: string) {
  const reader = new Reader(join(home, '.claude/projects'), home);
  const sessions = new Map<string, Session>();
  const seen = new Set<string>();
  for (const project of await reader.list(reader.root, true)) {
    for (const path of await reader.list(project, false, /\.jsonl$/)) {
      const id = basename(path, '.jsonl');
      if (!uuid.test(id)) continue;
      const session: Session = sessions.get(id) ?? { id, provider: 'claude', prompts: [] };
      await reader.attempt(async () => {
        for await (const line of reader.lines(path)) {
          let entry;
          try { entry = row(line); } catch { reader.skip(); continue; }
          if (entry.type !== 'user' || entry.isMeta || entry.isSidechain || entry.isCompactSummary ||
              entry.isSynthetic || entry.teamName || entry.forkedFrom ||
              (entry.sessionId && entry.sessionId !== id)) continue;
          const content = object(entry.message).content;
          if (Array.isArray(content) && content.some(item => object(item).type === 'tool_result')) continue;
          const text = textParts(content);
          const time = timestamp(entry.timestamp);
          const key = str(entry.uuid);
          if (!text || generated.test(text) || time === undefined || (key && seen.has(key))) continue;
          if (key) seen.add(key);
          if (!session.workspaceId) Object.assign(session, workspace(entry.cwd));
          session.prompts.push({ timestamp: time });
        }
      });
      if (session.prompts.length) sessions.set(id, session);
    }
  }
  return reader.result('claude', [...sessions.values()]);
}
