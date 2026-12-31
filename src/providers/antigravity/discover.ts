import { basename, join } from 'node:path';
import type { Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { row, timestamp, uuid, workspace } from '../metadata.js';

export async function discover(home: string, provider: 'antigravity' | 'antigravityApp' = 'antigravity') {
  const root = provider === 'antigravity' ? 'antigravity-ide' : 'antigravity';
  const reader = new Reader(join(home, '.gemini', root, 'brain'), home);
  const sessions: Session[] = [];
  for (const dir of await reader.list(reader.root, true, uuid)) {
    const file = join(dir, '.system_generated/logs/transcript.jsonl');
    const before = reader.skipped;
    if (!await reader.inspect(file)) {
      if (reader.skipped === before) reader.skip();
      reader.warnings.add('Some Antigravity conversations have no readable transcript.');
      continue;
    }
    await reader.attempt(async () => {
      const session: Session = { id: basename(dir), provider, prompts: [] };
      const seen = new Set<string>();
      for await (const line of reader.lines(file)) {
        let entry;
        try { entry = row(line); } catch { reader.skip(); continue; }
        if (entry.type !== 'USER_INPUT' || entry.source !== 'USER_EXPLICIT') continue;
        const paths = entry.workspacePaths ?? entry.workspace_paths;
        const project = Array.isArray(paths) && paths.length === 1 ? paths[0] : entry.cwd;
        if (!session.workspaceId) Object.assign(session, workspace(project));
        const time = timestamp(entry.created_at);
        if (time === undefined) continue;
        if (Number.isSafeInteger(entry.step_index)) {
          const key = String(entry.step_index) + ':' + time;
          if (seen.has(key)) continue;
          seen.add(key);
        }
        session.prompts.push({ timestamp: time });
      }
      sessions.push(session);
    });
  }
  return reader.result(provider, sessions);
}
