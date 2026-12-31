import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../dist/analytics.js';

function session(name, ...dates) {
  return { provider: 'vscode', id: String(++sequence), workspaceName: name, workspaceId: name,
    prompts: dates.map(date => ({ timestamp: +new Date(date) })) };
}
let sequence = 0;

test('local boundaries, crossing sessions, repeated days and earliest peak tie', () => {
  const result = analyze([
    session('one', '2025-12-31T23:59:59', '2026-01-01T00:00:00', '2026-01-01T18:00:00'),
    session('two', '2026-12-30T23:00:00', '2026-12-31T23:59:59', '2027-01-01T00:00:00'),
    session('old', '2025-04-05T12:00:00')
  ]);
  assert.deepEqual(result, {
    year: 2026, totalSessions: 2, totalPrompts: 4, activeDays: 3, longestStreak: 2,
    workspacePrompts: 4,
    agents: [{provider: 'vscode', totalSessions: 2, totalPrompts: 4, activeDays: 3}],
    busiestMonth: 0, monthlyPrompts: [2,0,0,0,0,0,0,0,0,0,0,2],
    topWorkspaces: [{ name: 'one', prompts: 2 }, { name: 'two', prompts: 2 }]
  });
});

test('calendar streak crosses DST in both directions', () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    for (const start of [new Date(2026, 2, 7), new Date(2026, 9, 31)]) {
      const dates = Array.from({length: 4}, (_, i) => new Date(2026, start.getMonth(), start.getDate() + i));
      assert.equal(analyze([session('a', ...dates)]).longestStreak, 4);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test('workspace ranking uses IDs, keeps ties alphabetical and excludes anonymous chats', () => {
  const sample = name => session(name, '2026-06-09T12:00:00');
  const stats = analyze([sample('c'), sample('b'), sample('a'), sample('c'),
    { ...sample('a'), workspaceId: 'a2' }, sample(undefined)]);
  assert.equal(stats.totalPrompts, 6);
  assert.equal(stats.workspacePrompts, 5);
  assert.deepEqual(stats.topWorkspaces, [
    { name: 'c', prompts: 2 }, { name: 'a', prompts: 1 }, { name: 'a', prompts: 1 }
  ]);
  assert.equal(analyze([]), undefined);
  assert.equal(analyze([session('old', '2024-01-01T12:00:00')]), undefined);
});

test('all twelve local months survive aggregation, including chats crossing month and year boundaries', () => {
  const prompts = [];
  for (let month = 0; month < 12; month++) {
    for (let n = 0; n <= month; n++) prompts.push({timestamp: +new Date(2026, month, 1, 0, n)});
  }
  prompts.push({timestamp: +new Date(2027, 0, 1)});
  const stats = analyze([{...session('one'), prompts}]);
  assert.deepEqual(stats.monthlyPrompts, [1,2,3,4,5,6,7,8,9,10,11,12]);
  assert.equal(stats.totalPrompts, stats.monthlyPrompts.reduce((sum,n) => sum+n,0));
  assert.equal(stats.busiestMonth,11);
});
