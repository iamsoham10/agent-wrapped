import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox } from './helpers.mjs';
import { populate } from './histories.mjs';
import { userRoot } from '../dist/providers/vscode/discover.js';
import { threadLocation } from '../dist/providers/zed/discover.js';
import { supportsImmutable } from '../dist/providers/sqlite.js';
import { mkdirSync } from 'node:fs';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const guard = new URL('./guard.mjs', import.meta.url).href;

async function run(box, selection, save, args = []) {
  const child = spawn(process.execPath, ['--import', guard, cli, ...args], {
    cwd: box.dir, env: { ...box.env, TEST_TTY: selection === undefined ? 'no' : 'yes' },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'], timeout: 15000
  });
  const calls = [];
  let output = '';
  let selected = false;
  let answered = false;
  let premature = false;
  child.on('message', call => {
    if (!selected) premature = true;
    calls.push(call);
  });
  child.stdout.on('data', bytes => {
    output += bytes;
    if (!selected && output.includes('Your selection [N]:')) {
      selected = true;
      if (selection === null) child.stdin.end();
      else child.stdin.write(selection + '\n');
    }
    if (!answered && output.includes('Generate your Wrapped?')) {
      answered = true;
      child.stdin.write((save ?? '') + '\n');
    }
  });
  child.stderr.on('data', data => { output += data; });
  if (selection === undefined) child.stdin.end('yes\nyes\n');
  const status = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  assert.equal(status, 0, output);
  assert.equal(premature, false, JSON.stringify(calls.slice(0, 3)));
  assert.ok(calls.every(call => !call.forbidden));
  assert.doesNotMatch(output, /PRIVATE|project one|orbit-secret/);
  return { output, calls };
}

test('non-interactive input, help, version, invalid, cancel, EOF and Ctrl+C never touch any store', async t => {
  const box = sandbox(t);
  populate(box);
  for (const input of [undefined, '', 'n', '1,11', null, '\x03']) {
    const { output, calls } = await run(box, input);
    assert.match(output, /No session history accessed/);
    assert.deepEqual(calls, []);
  }
  for (const flag of ['--help', '--version']) {
    const { output, calls } = await run(box, 'y', '', [flag]);
    assert.match(output, flag === '--help' ? /Usage/ : /^\d+\.\d+\.\d+/);
    assert.deepEqual(calls, []);
  }
});

test('empty and absent stores have distinct messages and never ask for export', async t => {
  const box = sandbox(t);
  assert.match((await run(box, '1')).output, /No history found/);
  writeFileSync(join(box.workspace(), 'old.json'), '{"requests":[{"timestamp":100}]}');
  const {output} = await run(box, '1');
  assert.match(output, /No visible prompts/);
  assert.doesNotMatch(output, /Generate your Wrapped/);
});

test('access denied on one source leaves the others usable without exposing raw errors', async t => {
  const box = sandbox(t);
  populate(box);
  box.env.SIMULATE_DENIAL = 'yes';
  const { output, calls } = await run(box,'2,4','n');
  assert.match(output,/Claude Code\s+Unavailable/);
  assert.match(output,/Gemini CLI\s+1 session/);
  assert.match(output,/Counts may be incomplete/);
  assert.ok(!calls.some(c => c.path.includes('antigravity') || c.path.includes('.codex')));
});

test('each approval isolates discovery to the selected directories, including sibling Gemini stores', async t => {
  const box = sandbox(t);
  populate(box);
  const approved = [
    /Code\/User/, /\.claude\/projects/, /\.codex\/(sessions|archived_sessions)/,
    /\.gemini\/tmp/, /opencode\/storage/, /\.gemini\/antigravity-ide/,
    /\.codex\/(sessions|archived_sessions)/, /\.gemini\/antigravity\//
  ];
  for (const [index, path] of approved.entries()) {
    const { output, calls } = await run(box, String(index + 1), 'n');
    assert.match(output, /No report saved/);
    assert.ok(calls.some(c => path.test(c.path)));
    assert.match(output, /1 prompt\b/);
    assert.ok(calls.every(c => !/Cursor|zed\/threads/i.test(c.path)));
    assert.ok(calls.every(c => !approved.some(other => other.source !== path.source && other.test(c.path))));
    assert.equal(calls.filter(c => c.method === 'writeFile').length, 0);
  }
  assert.equal(readdirSync(box.dir).filter(name => name.endsWith('.html')).length, 0);
});

test('only independent export consent writes private HTML, existing files survive, no remembered access', async t => {
  const box = sandbox(t);
  const folder = box.workspace();
  box.fixture(folder);
  const original = readFileSync(join(folder, 'sample.json'));
  assert.match((await run(box, '1', '')).output, /No report saved/);
  const first = join(box.dir, 'agent-wrapped-2026.html');
  writeFileSync(first, 'existing');
  assert.match((await run(box, '1', 'y')).output, /Saved your private report/);
  assert.equal(readFileSync(first, 'utf8'), 'existing');
  const html = readFileSync(join(box.dir, 'agent-wrapped-2026-2.html'), 'utf8');
  assert.match(html, /project one/);
  assert.doesNotMatch(html, /PRIVATE-SECRET/);
  assert.deepEqual(readFileSync(join(folder, 'sample.json')), original);
  assert.deepEqual((await run(box, 'n')).calls, []);
});

test('option 9 isolates Cursor and all-source approval includes it', {skip:!supportsImmutable(process.versions.node)}, async t => {
  const box = sandbox(t);
  populate(box);
  const folder = join(userRoot(process.platform, box.dir, box.env, 'Cursor'),'globalStorage');
  mkdirSync(folder,{recursive:true});
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(folder,'state.vscdb'));
  db.exec('CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value TEXT)');
  db.prepare('INSERT INTO cursorDiskKV VALUES (?,?)').run('composerData:test',
    JSON.stringify({conversation:[{type:1,text:'PRIVATE',createdAt:'2026-11-20T12:00:00Z'}]}));
  db.close();
  const {output,calls} = await run(box,'9','n');
  assert.match(output,/Cursor\s+1 session/);
  assert.match(output,/1 prompt\b/);
  assert.ok(calls.some(c=>c.path.includes('Cursor/User/globalStorage/state.vscdb')));
  assert.ok(calls.every(c=>!/\.claude|\.codex|\.gemini|opencode|Code\/User|zed\/threads/i.test(c.path)));
  assert.deepEqual((await run(box,'n')).calls,[]);
  assert.match((await run(box,'y','n')).output,/9 active agents/);
});

test('option 10 reads only Zed, and all-source permission includes Zed', {skip:!supportsImmutable(process.versions.node)}, async t => {
  const box = sandbox(t);
  populate(box);
  const {root} = threadLocation(process.platform,box.dir,box.env);
  mkdirSync(root,{recursive:true});
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(join(root,'threads.db'));
  db.exec('CREATE TABLE threads(id TEXT, data_type TEXT, data BLOB, created_at TEXT, updated_at TEXT)');
  const time = '2026-12-20T12:00:00Z';
  db.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run('thread','json',
    JSON.stringify({messages:[{User:{id:'one',content:[{Text:'PRIVATE'}]}}]}),time,time);
  db.close();
  const {output,calls} = await run(box,'10','n');
  assert.match(output,/Zed\s+1 session/);
  assert.match(output,/1 prompt\b/);
  assert.ok(calls.some(c=>/zed\/threads\/threads.db$/i.test(c.path)));
  assert.ok(calls.every(c=>!/\.claude|\.codex|\.gemini|opencode|(?:Code|Cursor)\/User/i.test(c.path)));
  assert.deepEqual((await run(box,'n')).calls,[]);
  assert.match((await run(box,'y','n')).output,/9 active agents/);
});

test('all sources with Cursor and Zed absent keep the other eight in the private breakdown', async t => {
  const box = sandbox(t);
  populate(box);
  const { output } = await run(box, 'yes', 'yes');
  assert.match(output, /8 active agents/);
  assert.match(output, /8 prompts/);
  const html = readFileSync(join(box.dir, 'agent-wrapped-2026.html'), 'utf8');
  assert.match(html, /orbit-secret/);
  assert.match(html, /tie<\/span> at the top/);
  assert.doesNotMatch(html, /PRIVATE|\.codex|\.gemini|\.claude/);
  assert.match(html, /November · 1/);
  assert.match(html, /December · 1/);
  assert.match(html, /6 of 8 prompts could be linked/);
  for (const name of ['Claude Code','Codex CLI','Gemini CLI','OpenCode','Antigravity IDE','VS Code Chat','Codex app/IDE','Antigravity app']) {
    assert.ok(html.includes(name));
    assert.ok(!html.split('<script>')[1].includes(name));
  }
});
