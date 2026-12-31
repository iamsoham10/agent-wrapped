import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { userRoot } from '../dist/providers/vscode/discover.js';
import { discover } from '../dist/providers/cursor/discover.js';
import { supportsImmutable } from '../dist/providers/sqlite.js';
import { analyze } from '../dist/analytics.js';
import { render } from '../dist/report/render.js';
import { sandbox } from './helpers.mjs';
import { project, secret, ms } from './histories.mjs';

const sqlite = supportsImmutable(process.versions.node) ? test : test.skip;
const folder = '0123456789abcdef0123456789abcdef';
const prompt = {type:1,text:secret,createdAt:'2026-12-15T10:00:00Z'};

async function fixture(t) {
  const box = sandbox(t);
  const root = userRoot(process.platform,box.dir,box.env,'Cursor');
  const file = join(root,'globalStorage','state.vscdb');
  mkdirSync(dirname(file),{recursive:true});
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value BLOB); CREATE TABLE ItemTable(key TEXT PRIMARY KEY,value BLOB)');
  db.prepare('INSERT INTO ItemTable VALUES(?,?)').run('unrelated',secret);
  function put(key, value) {
    db.prepare('INSERT INTO cursorDiskKV VALUES(?,?)').run(key,Buffer.from(JSON.stringify(value)));
  }
  return {root,file,db,put};
}

test('Cursor roots are separate from VS Code on each supported OS',()=>{
  assert.equal(userRoot('win32','C:/home',{APPDATA:'C:/config'},'Cursor'),'C:\\config\\Cursor\\User');
  assert.equal(userRoot('darwin','/home',{},'Cursor'),'/home/Library/Application Support/Cursor/User');
  assert.equal(userRoot('linux','/home',{XDG_CONFIG_HOME:'/custom'},'Cursor'),'/custom/Cursor/User');
});

sqlite('Cursor uses dated visible prompts, header order and metadata without modifying state or sharing names', async t=>{
  const {root,file,db,put} = await fixture(t);
  db.exec('CREATE TABLE composerHeaders(composerId TEXT PRIMARY KEY,workspaceId TEXT,isSubagent INTEGER,value TEXT)');
  const insert = db.prepare('INSERT INTO composerHeaders VALUES(?,?,?,?)');
  insert.run('main',folder,0,'{}');
  insert.run('child',folder,1,'{}');
  put('composerData:main',{name:secret,fullConversationHeadersOnly:[
    {bubbleId:'a',createdAt:ms},{bubbleId:'b'},{bubbleId:'c'},{bubbleId:'system'},{bubbleId:'old'}
  ]});
  put('bubbleId:main:a',{type:1,text:secret});
  put('bubbleId:main:b',prompt);
  put('bubbleId:main:c',{...prompt,type:2});
  put('bubbleId:main:system',{...prompt,isSynthetic:true});
  put('bubbleId:main:old',{...prompt,createdAt:'2025-06-01T01:00:00Z'});
  put('bubbleId:main:removed',prompt);
  put('bubbleId:child:user',prompt);
  put('composerData:draft',{isDraft:true,conversation:[prompt]});
  put('composerData:old',{lastUpdatedAt:Date.parse('2025-10-26T12:00:00Z'),conversation:[{type:1,text:secret}]});
  put('composerDraft:unrelated',{conversation:[prompt]});
  db.close();
  const workspaceDir=join(root,'workspaceStorage',folder);
  mkdirSync(workspaceDir,{recursive:true});
  writeFileSync(join(workspaceDir,'workspace.json'),JSON.stringify({folder:'file://'+project}));
  const before=readFileSync(file);
  const result=await discover(root);
  assert.equal(result.status,'success');
  assert.equal(result.sessions.length,1);
  const stats=analyze(result.sessions);
  assert.equal(stats.totalPrompts,2);
  assert.equal(stats.monthlyPrompts[5],1);
  assert.equal(stats.monthlyPrompts[11],1);
  assert.deepEqual(stats.topWorkspaces,[{name:'orbit-secret',prompts:2}]);
  const html=render(stats);
  assert.match(html,/Cursor/);
  assert.doesNotMatch(html,/PRIVATE/);
  assert.doesNotMatch(html.split('<script>')[1],/Cursor|orbit-secret/);
  assert.deepEqual(readFileSync(file),before);
  assert.deepEqual(readdirSync(dirname(file)),['state.vscdb']);
});

sqlite('Cursor supports inline conversations, paged headers, deduplication and missing timestamps',async t=>{
  const {root,db,put}=await fixture(t);
  put('composerData:legacy',{workspaceIdentifier:{uri:{fsPath:project}},createdAt:ms,
    conversation:[{type:1,text:secret,bubbleId:'a'},{...prompt,text:' '},{...prompt,type:2},{type:1,text:secret}]});
  put('bubbleId:legacy:a',prompt);
  put('composerData:paged',{fullConversationHeadersOnly:[],trackedGitRepos:[{repoPath:project}]});
  put('composerConvHeaders:paged:000000',[{bubbleId:'p',startedAtMs:ms}]);
  put('bubbleId:paged:p',{type:1,text:secret});
  put('bubbleId:paged:stale',prompt);
  db.close();
  const result=await discover(root);
  assert.equal(result.status,'partial');
  assert.equal(result.skipped,1);
  assert.match(result.warnings.join(''),/timestamp/);
  const stats=analyze(result.sessions);
  assert.equal(stats.totalSessions,2);
  assert.equal(stats.totalPrompts,2);
  assert.equal(stats.workspacePrompts,2);
});

test('Cursor skips linked or inaccessible storage and unsupported versions safely', async t=>{
  const {dir}=sandbox(t);
  const root=join(dir,'Cursor','User');
  const storage=join(root,'globalStorage');
  mkdirSync(root,{recursive:true});
  symlinkSync(dir,storage,'junction');
  assert.equal((await discover(root)).status,'unavailable');
  const alternate=join(dir,'isolated','User');
  mkdirSync(join(alternate,'globalStorage'),{recursive:true});
  writeFileSync(join(alternate,'globalStorage','state.vscdb'),secret);
  const result=await discover(alternate);
  assert.equal(result.status,'unavailable');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
