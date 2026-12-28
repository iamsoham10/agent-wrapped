import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox } from './helpers.mjs';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
function run(box, input, args = []) {
  const tty = input === undefined ? [] :
    ['--import', 'data:text/javascript,process.stdin.isTTY=true%3Bprocess.stdout.isTTY=true'];
  const result = spawnSync(process.execPath, [...tty, cli, ...args], {
    cwd: box.dir, env: box.env, input: input ?? 'yes\n', timeout: 10000, encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE-SECRET|project one/);
  return result.stdout;
}

test('help, version, absent install and empty history', t => {
  const box = sandbox(t);
  assert.match(run(box, undefined, ['--help']), /Usage/);
  assert.match(run(box, undefined, ['--version']), /^\d+\.\d+\.\d+/);
  assert.match(run(box), /No accessible/);
  writeFileSync(join(box.workspace(), 'old.json'), '{"requests":[{"timestamp":100}]}');
  assert.match(run(box), /No visible prompts/);
});

test('only interactive consent writes HTML and existing files survive', t => {
  const box = sandbox(t);
  const folder = box.workspace();
  box.fixture(folder);
  const files = () => readdirSync(box.dir).filter(name => name.endsWith('.html'));
  const original = readFileSync(join(folder, 'sample.json'));
  for (const answer of [undefined, 'n\n', '\n']) {
    assert.match(run(box, answer), /No report saved/);
    assert.deepEqual(files(), []);
  }
  const first = join(box.dir, 'agent-wrapped-2026.html');
  writeFileSync(first, 'existing');
  assert.match(run(box, 'y\n'), /Saved your private report/);
  assert.equal(readFileSync(first, 'utf8'), 'existing');
  const html = readFileSync(join(box.dir, 'agent-wrapped-2026-2.html'), 'utf8');
  assert.match(html, /project one/);
  assert.doesNotMatch(html, /PRIVATE-SECRET/);
  assert.deepEqual(readFileSync(join(folder, 'sample.json')), original);
});
