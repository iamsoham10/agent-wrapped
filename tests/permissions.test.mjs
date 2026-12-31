import test from 'node:test';
import assert from 'node:assert/strict';
import { selectProviders } from '../dist/permissions.js';
import { providers, scan } from '../dist/providers/index.js';

test('permission accepts whole selections, never a partially valid list', () => {
  const all = providers();
  for (const input of ['', ' n ', 'NO', '0', '11', '-1', '1,11', '1,', '2.5', 'yes,3', '1,,2']) {
    assert.deepEqual(selectProviders(input, all), []);
  }
  for (const input of ['Y', ' yes ']) assert.deepEqual(selectProviders(input, all), all);
  assert.deepEqual(selectProviders(' 3, 1, 3 ', all).map(p => p.id), ['vscode', 'codex']);
  assert.deepEqual(selectProviders('9,10', all).map(p => p.id), ['cursor', 'zed']);
});

test('selected agents run in order and a failed provider cannot leak exceptions or block the next', async () => {
  const calls = [];
  const all = providers().map(p => ({ ...p, discover: async () => {
    calls.push(p.id);
    if (p.id === 'gemini') throw Error('PRIVATE-SECRET');
    return { provider: p.id, sessions: [], status: 'empty' };
  }}));
  const results = await scan(selectProviders('4,5', all));
  assert.deepEqual(calls, ['gemini', 'opencode']);
  assert.deepEqual(results.map(r => r.status), ['unavailable', 'empty']);
  assert.doesNotMatch(JSON.stringify(results), /PRIVATE-SECRET/);
});
