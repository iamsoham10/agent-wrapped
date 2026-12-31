import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { discover, userRoot } from '../dist/providers/vscode/discover.js';
import { sandbox } from './helpers.mjs';

test('standard stable data roots across platforms', () => {
  assert.equal(userRoot('win32', 'C:\\Users\\Dev', { APPDATA: 'C:\\Roaming' }), 'C:\\Roaming\\Code\\User');
  assert.equal(userRoot('darwin', '/home', {}), '/home/Library/Application Support/Code/User');
  assert.equal(userRoot('linux', '/home', {}), '/home/.config/Code/User');
  assert.equal(userRoot('linux', '/home', { XDG_CONFIG_HOME: '/custom' }), '/custom/Code/User');
});

test('missing installation and malformed files do not prevent discovery', async t => {
  const { root, workspace, fixture } = sandbox(t);
  assert.deepEqual(await discover(root), { provider: 'vscode', status: 'not-found', skipped: 0, sessions: [], warnings: [] });
  const path = workspace();
  fixture(path);
  writeFileSync(join(path, 'corrupt.jsonl'), 'PRIVATE-SECRET');
  const result = await discover(root);
  assert.equal(result.skipped, 1);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].workspaceName, 'project one');
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-SECRET|private\//);
});

test('deduplicates migrated files and prefers newest valid log over JSON', async t => {
  const { root, workspace, fixture } = sandbox(t);
  const old = workspace('old', null);
  const path = workspace('new', { workspace: 'file:///folder/new.code-workspace' });
  fixture(old, 'old.jsonl');
  utimesSync(join(old, 'old.jsonl'), 100, 100);
  fixture(path, 'current.jsonl');
  writeFileSync(join(path, 'current.json'), '{"sessionId":"log","requests":[]}');
  const global = join(root, 'globalStorage', 'emptyWindowChatSessions');
  mkdirSync(global, { recursive: true });
  fixture(global);
  const { sessions } = await discover(root);
  assert.equal(sessions.length, 2);
  assert.equal(sessions.find(s => s.id === 'legacy').workspaceName, undefined);
  assert.equal(sessions.find(s => s.id === 'log').workspaceName, 'new');
  assert.equal(sessions.find(s => s.id === 'log').prompts.length, 2);
});

test('ignores unrelated files, transferred history, and directory links', async t => {
  const { dir, root, workspace, fixture } = sandbox(t);
  const path = workspace('safe');
  const outside = join(dir, 'outside');
  mkdirSync(join(outside, 'chatSessions'), { recursive: true });
  fixture(join(outside, 'chatSessions'));
  fixture(join(path, '..'));
  const transferred = join(root, 'globalStorage', 'transferredChatSessions');
  mkdirSync(transferred, { recursive: true });
  fixture(transferred);
  symlinkSync(outside, join(root, 'workspaceStorage', 'link'), 'junction');
  if (process.platform !== 'win32') {
    symlinkSync(join(outside, 'chatSessions', 'sample.json'), join(path, 'link.json'));
  }
  const result = await discover(root);
  assert.equal(result.sessions.length, 0);
  assert.ok(result.skipped > 0);
});
