import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { supportsImmutable, discover } from '../dist/providers/opencode/discover.js';
import { sandbox } from './helpers.mjs';
import { legacy, ms, project, secret, write, paths } from './histories.mjs';

const supported = supportsImmutable(process.versions.node);
const sqlite = supported ? test : test.skip;

async function database(box, schema) {
  const { DatabaseSync } = await import('node:sqlite');
  const root = join(box.dir, paths.opencode);
  mkdirSync(root, {recursive:true});
  const file = join(root,'opencode.db');
  const db = new DatabaseSync(file);
  try { schema(db); } finally { db.close(); }
  return { root, file };
}

function v1(db) {
  db.exec('CREATE TABLE session(id TEXT PRIMARY KEY,directory TEXT,parent_id TEXT);' +
    'CREATE TABLE message(id TEXT PRIMARY KEY,session_id TEXT,data TEXT,time_created INTEGER);' +
    'CREATE TABLE part(message_id TEXT,session_id TEXT,data TEXT)');
  db.prepare('INSERT INTO session VALUES(?,?,NULL)').run('ses_1',project);
  db.prepare('INSERT INTO message VALUES (?,?,?,?)').run('a','ses_1','{"role":"user"}',ms);
  db.prepare('INSERT INTO message VALUES (?,?,?,?)').run('b','ses_1','{"role":"user"}',ms);
  db.prepare('INSERT INTO message VALUES (?,?,?,?)').run('c','ses_1','{"role":"assistant"}',ms);
  for (const id of ['a','a','b','c']) db.prepare('INSERT INTO part VALUES (?,?,?)')
    .run(id,'ses_1',JSON.stringify({type:'text',text:secret,synthetic:id==='b'}));
}

function v2(db) {
  db.exec('CREATE TABLE session_v2(id TEXT PRIMARY KEY,directory TEXT,parent_id TEXT);' +
    'CREATE TABLE session_message(id TEXT PRIMARY KEY,session_id TEXT,type TEXT,data TEXT,time_created INTEGER)');
  db.prepare('INSERT INTO session_v2 VALUES(?,?,NULL)').run('ses_1',project);
  db.prepare('INSERT INTO session_v2 VALUES(?,?,?)').run('ses_child',project,'ses_1');
  for (const [id,sid,role] of [['d','ses_1','user'],['e','ses_1','user'],['f','ses_1','synthetic'],
    ['g','ses_child','user'],['h','ses_1','assistant'],['i','ses_1','user']]) {
    db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?)')
      .run(id,sid,role,JSON.stringify({text:secret,synthetic:id==='i'}),ms);
  }
}

test('unsupported releases retain legacy JSON, filters synthetic parts and parent agents', async t => {
  assert.equal(supportsImmutable('22.12.0'), false);
  assert.equal(supportsImmutable('22.16.0'), true);
  assert.equal(supportsImmutable('24.0.0'), true);
  const box = sandbox(t);
  legacy(box);
  write(box,paths.opencode+'/storage/session/proj/ses_child.json',{id:'ses_child',parentID:'ses_1'});
  write(box,paths.opencode+'/storage/message/ses_1/msg_2.json',{id:'msg_2',sessionID:'ses_1',role:'user',time:{created:ms}});
  write(box,paths.opencode+'/storage/part/msg_2/prt_2.json',{messageID:'msg_2',sessionID:'ses_1',type:'text',text:secret,ignored:true});
  write(box,paths.opencode+'/opencode.db','invalid');
  const result = await discover(join(box.dir,paths.opencode));
  assert.equal(result.status,'partial');
  assert.equal(result.sessions.length,1);
  assert.equal(result.sessions[0].prompts.length,1);
  if (!supported) assert.match(result.warnings.join(''),/Node/);
});

for (const [label,setup,count] of [
  ['v1',v1,1], ['v2',v2,2], ['both schemas and legacy migration',db=>{v1(db);v2(db);},2]
]) {
  sqlite('OpenCode ' + label + ' counts real messages once and leaves no sidecars', async t => {
    const box = sandbox(t);
    if (count === 2 && label !== 'v2') legacy(box);
    const {root,file} = await database(box, setup);
    const contents = readFileSync(file);
    const before = readdirSync(root);
    const modified = statSync(file).mtimeMs;
    const result = await discover(root);
    assert.equal(result.status,'success',JSON.stringify(result.warnings));
    assert.equal(result.sessions.length,1);
    assert.equal(result.sessions[0].prompts.length,count);
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
    assert.deepEqual(readdirSync(root),before);
    assert.deepEqual(readFileSync(file),contents);
    assert.equal(statSync(file).mtimeMs,modified);
  });
}

sqlite('active and unsupported databases are skipped with actionable warnings', async t => {
  const box = sandbox(t);
  const {root} = await database(box,db=>db.exec('CREATE TABLE unknown(id TEXT)'));
  assert.match((await discover(root)).warnings.join(''),/Unsupported/);
  write(box,paths.opencode+'/opencode.db-wal','PRIVATE');
  const result = await discover(root);
  assert.equal(result.status,'unavailable');
  assert.match(result.warnings.join(''), /Close OpenCode/);
  assert.equal(readFileSync(join(root,'opencode.db-wal'),'utf8'),'PRIVATE');
});

sqlite('reads committed November and December WAL frames without changing the main file or sidecars', async t => {
  const box = sandbox(t);
  const { DatabaseSync } = await import('node:sqlite');
  const { root,file } = await database(box,v1);
  const writer = new DatabaseSync(file);
  try {
    writer.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
    const add = (id,month) => {
      writer.prepare('INSERT INTO message VALUES(?,?,?,?)').run(id,'ses_1','{"role":"user"}',+new Date(2026,month,15));
      writer.prepare('INSERT INTO part VALUES(?,?,?)').run(id,'ses_1',JSON.stringify({type:'text',text:secret}));
    };
    add('nov',10);
    add('dec',11);
    writer.exec('BEGIN');
    add('uncommitted',11);
    const state = () => readdirSync(root).sort().map(name => {
      const path = join(root,name);
      const {size,mtimeMs} = statSync(path);
      if (!name.endsWith('-shm')) return [name,mtimeMs,readFileSync(path)];
      // Windows prevents byte reads across SQLite's shared-memory lock range.
      const fd = openSync(path,'r');
      const buffer = Buffer.alloc(size);
      try {
        readSync(fd,buffer,0,120,0);
        readSync(fd,buffer,128,size-128,128);
      } finally { closeSync(fd); }
      return [name,mtimeMs,buffer];
    });
    const before = state();
    const code = [
      "import {discover} from './dist/providers/opencode/discover.js'",
      "import {analyze} from './dist/analytics.js'",
      "const result = await discover(process.argv[1])",
      "console.log(JSON.stringify(analyze(result.sessions)))"
    ].join(';');
    const child = spawnSync(process.execPath,['--input-type=module','-e',code,root],{encoding:'utf8'});
    assert.equal(child.status,0,child.stderr);
    const stats = JSON.parse(child.stdout);
    assert.deepEqual(stats.monthlyPrompts.slice(10),[1,1]);
    assert.equal(stats.topWorkspaces[0].prompts,3);
    assert.deepEqual(state(),before);
    writer.exec('ROLLBACK');
  } finally { writer.close(); }
});
