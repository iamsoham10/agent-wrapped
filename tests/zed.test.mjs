import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as zlib from 'node:zlib';
import { discover, threadLocation } from '../dist/providers/zed/discover.js';
import { supportsImmutable } from '../dist/providers/sqlite.js';
import { analyze } from '../dist/analytics.js';
import { render } from '../dist/report/render.js';
import { sandbox } from './helpers.mjs';
import { project, secret } from './histories.mjs';

const sqlite = supportsImmutable(process.versions.node) ? test : test.skip;
const iso = day => new Date(2026, 11, day, 12).toISOString();
const prompt = id => ({ User: {id,content:[{Text:secret}]} });
const conversation = {version:'0.3.0',title:secret,messages:[
  prompt('p1'),prompt('p1'),{Agent:{content:[{Text:secret}]}},'Resume',
  {Compaction:{summary:secret}},{User:{id:'p2',content:[{Text:'  '}]}}
]};

async function fixture(t,legacy=false) {
  const box=sandbox(t);
  const location=threadLocation(process.platform,box.dir,box.env);
  const file=join(location.root,'threads.db');
  mkdirSync(location.root,{recursive:true});
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,updated_at TEXT,data_type TEXT,data BLOB' +
    (legacy ? '' : ',created_at TEXT,folder_paths TEXT,parent_id TEXT') + ')');
  function put(id, thread, {start=iso(1), end=iso(1), type='json', paths=[project], parent=null}={}) {
    const json=Buffer.from(JSON.stringify(thread));
    const bytes=Buffer.isBuffer(thread)?thread:type==='zstd'?zlib.zstdCompressSync(json):json;
    const values=[id,end,type,bytes];
    if (!legacy) values.push(start,JSON.stringify(paths),parent);
    db.prepare('INSERT INTO threads VALUES ('+values.map(()=>'?').join(',')+')').run(...values);
  }
  return {location,file,put,db};
}

test('Zed uses local app data on Windows, Application Support on macOS and XDG on Linux',()=>{
  assert.equal(threadLocation('win32','C:/dev',{LOCALAPPDATA:'C:/Local'}).root,'C:\\Local\\Zed\\threads');
  assert.equal(threadLocation('darwin','/dev',{}).root,'/dev/Library/Application Support/Zed/threads');
  assert.equal(threadLocation('linux','/dev',{}).root,'/dev/.local/share/zed/threads');
  assert.equal(threadLocation('linux','/dev',{XDG_DATA_HOME:'/data'}).root,'/data/zed/threads');
});

sqlite('Zed reads compressed and plain threads once, filters non-user content and never modifies files',async t=>{
  const {location,file,put,db}=await fixture(t);
  put('PRIVATE_SESSION_ID',conversation,{type:'zstd'});
  put('b',conversation,{start:iso(2),end:iso(2)});
  put('child',conversation,{parent:'b'});
  put('sub',{...conversation,subagent_context:{parent_thread_id:'b'}});
  put('draft',{messages:[],draft_prompt:[{Text:secret}]});
  db.close();
  const before=readFileSync(file);
  const result=await discover(location);
  assert.equal(result.status,'success');
  assert.deepEqual(readdirSync(location.root),['threads.db']);
  assert.deepEqual(readFileSync(file),before);
  assert.equal(result.sessions.length,2);
  const stats=analyze(result.sessions);
  assert.equal(stats.monthlyPrompts[11],2);
  assert.equal(stats.longestStreak,2);
  assert.deepEqual(stats.topWorkspaces,[{name:'orbit-secret',prompts:2}]);
  const html=render(stats);
  assert.match(html,/Zed/);
  assert.doesNotMatch(html,/PRIVATE/);
  assert.doesNotMatch(html.split('<script>')[1],/Zed|orbit-secret/);
});

sqlite('explicit message dates take precedence and ambiguous days are never estimated',async t=>{
  const {location,put,db}=await fixture(t);
  put('mixed',{messages:[prompt('unknown'),
    {User:{...prompt('dated').User,timestamp:iso(3)}},
    {User:{...prompt('old').User,created_at:'2025-01-03T12:00:00Z'}}
  ]},{start:iso(1),end:iso(4),paths:[project,'/other']});
  put('missing',conversation,{start:null});
  put('bad',Buffer.from('damaged'),{type:'zstd'});
  put('future',conversation,{type:'unknown'});
  db.close();
  const result=await discover(location);
  assert.equal(result.status,'partial');
  assert.equal(result.skipped,4);
  assert.match(result.warnings.join(' '),/reliable local day/);
  const stats=analyze(result.sessions);
  assert.equal(stats.totalPrompts,1);
  assert.equal(stats.workspacePrompts,0);
  assert.equal(stats.activeDays,1);
});

sqlite('older schemas use a same-day initial snapshot, omit tool replies and hidden turns',async t=>{
  const {location,put,db}=await fixture(t,true);
  const user={id:0,role:'user',segments:[{type:'text',text:secret}]};
  put('old',{version:'0.2.0',initial_project_snapshot:{timestamp:iso(1),worktree_snapshots:[{abs_path:project}]},
    messages:[user,{...user,id:1,tool_results:[{content:secret}]},{...user,id:2,is_hidden:true},
      {...user,id:3,role:'assistant'}]});
  db.close();
  const stats=analyze((await discover(location)).sessions);
  assert.equal(stats.totalPrompts,1);
  assert.equal(stats.workspacePrompts,1);
});

test('Zed rejects linked storage, unsafe files and unsupported runtimes without printing content',async t=>{
  const box=sandbox(t);
  const location=threadLocation(process.platform,box.dir,box.env);
  assert.equal((await discover(location)).status,'not-found');
  mkdirSync(dirname(location.root),{recursive:true});
  const target=join(box.dir,'other');
  mkdirSync(target);
  symlinkSync(target,location.root,'junction');
  assert.equal((await discover(location)).status,'unavailable');
  const alt={...location,root:target};
  writeFileSync(join(target,'threads.db'),secret);
  const result=await discover(alt);
  assert.equal(result.status,'unavailable');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
