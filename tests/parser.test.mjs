import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSession } from '../dist/providers/vscode/parse.js';

const fixture = ext => readFileSync(new URL('./fixtures/session.' + ext, import.meta.url), 'utf8');
const start = '{"kind":0,"v":{"requests":[]}}';

test('legacy snapshots retain only dated user prompts', async () => {
  assert.deepEqual(await parseSession([fixture('json')], false, 'file'), {
    id: 'legacy', provider: 'vscode', prompts: [{ timestamp: 1772323200000 }]
  });
});

test('log replays nested changes, truncation, append and unsets', async () => {
  assert.deepEqual(await parseSession(fixture('jsonl').split('\n'), true, 'file'), {
    id: 'log', provider: 'vscode',
    prompts: [{ timestamp: 1772323600000 }, { timestamp: 1772323500000 }]
  });
});

test('latest snapshot replaces the previous state', async () => {
  const lines = [...fixture('jsonl').split('\n'), start, '{"kind":1,"k":["requests"],"v":[{"timestamp":42}]}'];
  assert.deepEqual((await parseSession(lines, true, 'file')).prompts, [{ timestamp: 42 }]);
});

test('invalid files, unsafe mutations and out-of-range indexes are rejected', async () => {
  for (const data of [[], ['{'], ['{"kind":1,"k":["requests"]}'], [start, '{"kind":10}'],
    [start, '{"kind":1,"k":["__proto__","unsafe"],"v":true}'],
    [start, '{"kind":2,"k":["requests"],"i":99999999}']]) {
    await assert.rejects(parseSession(data, true, 'file'));
  }
  assert.equal({}.unsafe, undefined);
});
