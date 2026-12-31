import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { agents, type Provider, type ProviderId, type ProviderResult } from '../types.js';
import { discover as vscode, userRoot } from './vscode/discover.js';
import { discover as claude } from './claude/discover.js';
import { discover as codex } from './codex/discover.js';
import { discover as gemini } from './gemini/discover.js';
import { discover as opencode } from './opencode/discover.js';
import { discover as antigravity } from './antigravity/discover.js';
import { discover as cursor } from './cursor/discover.js';
import { discover as zed, threadLocation } from './zed/discover.js';

export function providers(home = homedir(), env = process.env): Provider[] {
  const config = env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME);
  const data = env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : '';
  const code = process.platform === 'win32' ? '%APPDATA%/Code/User'
    : process.platform === 'darwin' ? '~/Library/Application Support/Code/User'
    : config ? '$XDG_CONFIG_HOME/Code/User' : '~/.config/Code/User';
  const location = threadLocation(process.platform, home, env);
  function source(id: ProviderId, locations: string[], discover: Provider['discover']) {
    return { id, name: agents[id], locations, discover };
  }
  return [
    source('vscode', [code], () => vscode(userRoot(process.platform, home, env))),
    source('claude', ['~/.claude/projects'], () => claude(home)),
    source('codex', ['~/.codex/sessions', '~/.codex/archived_sessions'], () => codex(home)),
    source('gemini', ['~/.gemini/tmp'], () => gemini(home)),
    source('opencode', [data ? '$XDG_DATA_HOME/opencode' : '~/.local/share/opencode'],
      () => opencode(data ? join(data, 'opencode') : join(home, '.local/share/opencode'), data || home)),
    source('antigravity', ['~/.gemini/antigravity-ide/brain'], () => antigravity(home)),
    source('codexApp', ['~/.codex/sessions', '~/.codex/archived_sessions'], () => codex(home, 'codexApp')),
    source('antigravityApp', ['~/.gemini/antigravity/brain'], () => antigravity(home, 'antigravityApp')),
    source('cursor', [code.replace('Code/User', 'Cursor/User')],
      () => cursor(userRoot(process.platform, home, env, 'Cursor'))),
    source('zed', [location.label], () => zed(location))
  ];
}

export async function scan(approved: Provider[]) {
  const results: ProviderResult[] = [];
  for (const source of approved) {
    try { results.push(await source.discover()); }
    catch {
      results.push({ provider: source.id, status: 'unavailable', sessions: [], skipped: 1, warnings: [] });
    }
  }
  return results;
}
