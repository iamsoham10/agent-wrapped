import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, symlinkSync, truncateSync } from 'node:fs';
import * as zlib from 'node:zlib';
import { providers, scan } from '../dist/providers/index.js';
import { analyze } from '../dist/analytics.js';
import { workspace } from '../dist/providers/metadata.js';
import { sandbox } from './helpers.mjs';
import { write, rows, paths, ms, uuid, secret, claude, meta, codex, gemini, antigravity, populate } from './histories.mjs';

function sources(box) { return providers(box.dir, box.env); }
const read = (box, id) => sources(box).find(p => p.id === id).discover();
const count = result => result.sessions.flatMap(s => s.prompts).length;

test('Claude counts text and text blocks, excludes duplicates, context and tool messages', async t => {
  const box = sandbox(t);
  const message = (uuid, content, extra) => ({ ...claude, uuid, message: { content }, ...extra });
  write(box,paths.claude, rows(claude,claude,
    message('b',[{type:'text',text:secret}]),
    message('c',[{type:'tool_result',content:secret}]),
    message('d','<command-name>/help</command-name>'),
    message('e',secret,{isMeta:true}),message('f',secret,{isSidechain:true}),
    message('g',secret,{isCompactSummary:true}),message('h',secret,{forkedFrom:{messageUuid:'b'}}),
    message('i',secret,{timestamp:'invalid'}),message('j','<ide_opened_file>context</ide_opened_file>')));
  write(box,'.claude/projects/proj/agent-1.jsonl',claude);
  write(box,'.claude/projects/proj/subagents/'+uuid+'.jsonl',message('k', secret));
  const result = await read(box,'claude');
  assert.equal(count(result),2);
  assert.equal(result.sessions[0].workspaceName,'orbit-secret');
  assert.ok(!JSON.stringify(result).includes(secret));
});

test('Codex CLI counts only interactive events, excludes mirrors, archives, automation and inherited prefixes', async t => {
  const box = sandbox(t);
  const roll = (name, ...data) => write(box,'.codex/archived_sessions/rollout-'+name+'.jsonl',rows(...data));
  write(box,paths.codex,rows(meta,codex,{...codex,type:'response_item'}));
  roll('duplicate',meta,codex);
  for (const source of ['exec','vscode','appServer',{subagent:'x'}]) {
    roll(typeof source === 'string' ? source : 'agent',
      {...meta,payload:{id:'excluded',source}},codex);
  }
  roll('fork',{...meta,payload:{id:'child',source:'cli',forked_from_id:meta.payload.id}},
    meta,codex,{...codex,payload:{type:'user_message',message:'follow-up'}});
  const item = {...codex,payload:{type:'item_completed',item:{id:'a',type:'UserMessage',content:[{type:'text',text:secret}]}}};
  roll('paginated',{...meta,payload:{id:'page',source:'cli',history_mode:'paginated'}},codex,item,item,
    {...item,payload:{...item.payload,type:'item_started'}});
  const result = await read(box,'codex');
  assert.equal(result.sessions.length,3);
  assert.equal(count(result),3);
});

test('Codex compressed rollouts honor runtime availability and handle invalid streams', async t => {
  const box = sandbox(t);
  write(box,paths.codex+'.zst',zlib.zstdCompressSync ? zlib.zstdCompressSync(rows(meta,codex)) : 'bad');
  write(box,'.codex/archived_sessions/rollout-broken.jsonl.zst','invalid');
  const result = await read(box,'codex');
  assert.equal(count(result),zlib.zstdCompressSync ? 1 : 0);
  assert.ok(result.skipped >= 1);
  if (!zlib.zstdCompressSync) assert.match(result.warnings.join(''), /Zstandard/);
});

test('Gemini replays replacements, edits, reorders and rewinds, deduplicates JSON and excludes subagents', async t => {
  const box = sandbox(t);
  const file = paths.gemini;
  const head = {sessionId:'a'};
  const msg = id => ({ ...gemini, id });
  write(box,file.slice(0,-1),{...head,messages:[msg('x'),msg('y')]});
  write(box,file,rows(head,msg('old'),{$set:{messages:[msg('a'),msg('b'),msg('c'),msg('d')]}},
    {$patch:{id:'a',content:[]}},{$patch:{updates:[{id:'b',content:'<hook_context>text'}],removeIds:['c']}},
    msg('d'),msg('e'),msg('f'),{$patch:{orderIds:['f','e']}},{$rewindTo:'e'},
    {...msg('tool'),content:[{functionResponse:{}}]}));
  write(box,file.replace('1.jsonl','2.json'),{sessionId:'b',messages:[msg('other')]});
  write(box,file.replace('1.jsonl','3.jsonl'),rows({sessionId:'c',kind:'subagent'},msg('auto')));
  const result = await read(box,'gemini');
  assert.equal(result.sessions.length,2);
  assert.equal(count(result),3);
});

test('Antigravity counts explicit input, permits reused indices after rewind, excludes mirrors and binary data', async t => {
  const box = sandbox(t);
  write(box,paths.antigravity,rows(antigravity,antigravity,
    {...antigravity,source:'SYSTEM'},{...antigravity,type:'TOOL_RESULT'},
    {...antigravity,created_at:'2026-06-22T12:00:00Z'}));
  write(box,paths.antigravity.replace('transcript.jsonl','transcript_full.jsonl'),antigravity);
  write(box,paths.antigravity.replace(uuid,uuid.replace('1','2')).replace('transcript.jsonl','session.pb'),secret);
  const result = await read(box,'antigravity');
  assert.equal(count(result),2);
  assert.equal(result.status,'partial');
});

test('all providers skip missing stores, malformed or oversized input and retain no raw prompt text', async t => {
  const box = sandbox(t);
  const empty = await scan(sources(box));
  assert.ok(empty.every(s => s.status === 'not-found'));
  populate(box);
  const full = await scan(sources(box));
  const stats = analyze(full.flatMap(r => r.sessions));
  assert.equal(stats.totalPrompts,8);
  assert.equal(stats.agents.length,8);
  assert.deepEqual(stats.topWorkspaces,[{ name:'orbit-secret',prompts:6 }]);
  assert.doesNotMatch(JSON.stringify(full), /PRIVATE_PROMPT_SECRET|PRIVATE_API_KEY|PRIVATE_SOURCE_CODE|PRIVATE_USER_IDENTIFIER/);
  for (const key of ['claude','codex','gemini','antigravity','codexApp','antigravityApp']) write(box,paths[key],'{bad');
  write(box,paths.opencode+'/storage/session/proj/ses_1.json','{bad');
  truncateSync(join(box.workspace(),'sample.json'),33 * 1024 * 1024);
  for (const result of await scan(sources(box))) {
    if (['cursor','zed'].includes(result.provider)) { assert.equal(result.status,'not-found'); continue; }
    assert.ok(result.skipped > 0,result.provider);
    assert.equal(count(result),0);
  }
});

test('directory links cannot redirect approved readers into unapproved stores', async t => {
  const box = sandbox(t);
  const target = join(box.dir,'elsewhere');
  mkdirSync(target);
  for (const name of ['.gemini','.claude','.codex','.local']) symlinkSync(target,join(box.dir,name),'junction');
  const results = await scan(sources(box).slice(1,8));
  for (const result of results) {
    assert.equal(count(result),0);
    assert.equal(result.status,'unavailable',result.provider);
  }
});

test('shared workspace normalization is lexical and Windows-aware', () => {
  assert.deepEqual(workspace('C:\\Home\\repo\\'), workspace('/c:/Home/repo'));
  assert.notEqual(workspace('/a/repo').workspaceId, workspace('/b/repo').workspaceId);
  assert.deepEqual(workspace('relative'), {});
});

test('empty and out-of-year stores do not create 2026 activity', async t => {
  const box = sandbox(t);
  const invalid = { timestamp: 'yesterday' };
  const old = '2025-07-10T10:10:00Z';
  write(box,paths.claude,rows({...claude,...invalid},{...claude,timestamp:old}));
  write(box,paths.codex,rows(meta,{...codex,...invalid},{...codex,timestamp:old}));
  write(box,paths.gemini,rows({sessionId:'s'},{...gemini,...invalid},{...gemini,id:'b',timestamp:old}));
  write(box,paths.antigravity,rows({...antigravity,created_at:old},{...antigravity,created_at:null}));
  write(box,paths.opencode+'/storage/session/proj/ses_1.json',{id:'ses_1'});
  write(box,'ignored/history.jsonl',secret);
  write(box,'.claude/history.jsonl',claude);
  write(box,'.codex/history.jsonl',codex);
  write(box,paths.antigravityApp,{...antigravity,created_at:old});
  write(box,'.gemini/antigravity-cli/brain/'+uuid+'/.system_generated/logs/transcript.jsonl',antigravity);
  const results = await scan(sources(box));
  assert.equal(analyze(results.flatMap(r=>r.sessions)),undefined);
  assert.deepEqual(results.map(count),[0,1,1,1,0,1,0,1,0,0]);
});

test('truncated independent events keep valid preceding records and warn', async t => {
  const box = sandbox(t);
  write(box,paths.claude,rows(claude)+'\n{');
  write(box,paths.codex,rows(meta,codex)+'\n{');
  write(box,paths.antigravity,rows(antigravity)+'\n{');
  for (const source of ['claude','codex','antigravity']) {
    const result = await read(box,source);
    assert.equal(count(result),1);
    assert.equal(result.status,'partial');
  }
});

test('session IDs are scoped per agent and day totals/streaks span all agents', () => {
  const sample = (provider, dates) => ({ id:'shared', provider, prompts:dates.map(timestamp=>({timestamp})) });
  const stats = analyze([sample('codex',[ms,ms+86400000]),sample('codex',[ms]),
    sample('claude',[ms,ms+2*86400000]),sample('vscode',[0])]);
  assert.equal(stats.totalSessions,2);
  assert.equal(stats.totalPrompts,4);
  assert.equal(stats.longestStreak,3);
  assert.equal(stats.activeDays,3);
  assert.deepEqual(stats.agents.map(a=>a.provider),['claude','codex']);
});
