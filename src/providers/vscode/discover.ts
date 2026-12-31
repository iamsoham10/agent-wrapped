import { homedir } from 'node:os';
import { basename, dirname, join, win32, posix, parse } from 'node:path';
import type { Session } from '../../types.js';
import { parseSession } from './parse.js';
import { Reader } from '../filesystem.js';
import { workspaceMetadata } from '../metadata.js';

export function userRoot(platform = process.platform, home = homedir(), env = process.env, product: 'Code' | 'Cursor' = 'Code') {
  switch (platform) {
    case 'win32':
      return win32.join(env.APPDATA || win32.join(home, 'AppData', 'Roaming'), product, 'User');
    case 'darwin':
      return posix.join(home, 'Library/Application Support', product, 'User');
    case 'linux':
      return posix.join(env.XDG_CONFIG_HOME && posix.isAbsolute(env.XDG_CONFIG_HOME)
        ? env.XDG_CONFIG_HOME : posix.join(home, '.config'), product, 'User');
    default: throw new Error('Unsupported platform');
  }
}

export async function discover(root = userRoot()) {
  const reader = new Reader(root, dirname(dirname(root)));
  const sessions = new Map<string, { session: Session; jsonl: boolean; modified: number }>();
  async function scan(folder: string, metadata?: string) {
    const files = await reader.list(folder, false, /\.jsonl?$/);
    if (!files.length) return;
    const meta = metadata && await reader.text(metadata, 65536);
    const project = meta && await reader.attempt(async () => workspaceMetadata(meta));
    for (const file of files) {
      await reader.attempt(async () => {
        const info = await reader.inspect(file);
        if (!info) return;
        const jsonl = file.endsWith('.jsonl');
        const raw = jsonl ? undefined : await reader.text(file);
        if (!jsonl && raw === undefined) return;
        const lines = jsonl ? reader.lines(file) : [raw!];
        const session = await parseSession(lines, jsonl, parse(file).name);
        if (project) Object.assign(session, project);
        const old = sessions.get(session.id);
        if (!old || (jsonl && !old.jsonl) || (jsonl === old.jsonl && info.mtimeMs > old.modified)) {
          sessions.set(session.id, { session, jsonl, modified: info.mtimeMs });
        }
      });
    }
  }
  for (const folder of await reader.list(join(root, 'workspaceStorage'), true)) {
    await scan(join(folder, 'chatSessions'), basename(folder) === 'no-workspace' ? undefined : join(folder, 'workspace.json'));
  }
  await scan(join(root, 'globalStorage', 'emptyWindowChatSessions'));
  return reader.result('vscode', Array.from(sessions.values(), c => c.session));
}
