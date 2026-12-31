import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { userRoot } from '../dist/providers/vscode/discover.js';

export function sandbox(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agent-wrapped-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, APPDATA: dir, LOCALAPPDATA: dir, XDG_CONFIG_HOME: dir, XDG_DATA_HOME: '', HOME: dir, USERPROFILE: dir };
  const root = userRoot(process.platform, dir, env);
  function workspace(id = 'abc', metadata = { folder: 'file:///private/project%20one' }) {
    const folder = join(root, 'workspaceStorage', id);
    const path = join(folder, 'chatSessions');
    mkdirSync(path, { recursive: true });
    if (metadata) writeFileSync(join(folder, 'workspace.json'), JSON.stringify(metadata));
    return path;
  }
  function fixture(path, filename = 'sample.json') {
    const ext = filename.split('.').at(-1);
    copyFileSync(new URL('./fixtures/session.' + ext, import.meta.url), join(path, filename));
  }
  return { dir, env, root, workspace, fixture };
}
