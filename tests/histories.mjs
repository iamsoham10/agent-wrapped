import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const uuid = '11111111-1111-4111-8111-111111111111';
export const project = '/home/PRIVATE_USER_IDENTIFIER/orbit-secret';
export const secret = 'PRIVATE_PROMPT_SECRET PRIVATE_API_KEY PRIVATE_SOURCE_CODE';
export const iso = '2026-06-21T12:00:00Z';
export const ms = Date.parse(iso);
export const paths = {
  claude: '.claude/projects/proj/' + uuid + '.jsonl',
  codex: '.codex/sessions/2026/06/21/rollout-1.jsonl',
  codexApp: '.codex/sessions/2026/12/21/rollout-2.jsonl',
  gemini: '.gemini/tmp/project/chats/session-1.jsonl',
  antigravity: '.gemini/antigravity-ide/brain/' + uuid + '/.system_generated/logs/transcript.jsonl',
  antigravityApp: '.gemini/antigravity/brain/' + uuid.replace('1','3') + '/.system_generated/logs/transcript.jsonl',
  opencode: '.local/share/opencode'
};

export function write(box, path, data) {
  const target = join(box.dir, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  return target;
}
export function rows(...data) { return data.map(d => JSON.stringify(d)).join('\n'); }
export const claude = { type:'user', sessionId:uuid, uuid:'PRIVATE_MESSAGE_ID', cwd:project,
  message:{content:secret},timestamp:iso };
export const meta = {type:'session_meta',payload:{id:'PRIVATE_SESSION_ID',source:'cli',cwd:project}};
export const codex = {type:'event_msg',timestamp:iso,payload:{type:'user_message',message:secret}};
export const gemini = {id:'PRIVATE_MESSAGE_ID',type:'user',timestamp:iso,content:[{text:secret}]};
export const antigravity = {type:'USER_INPUT',source:'USER_EXPLICIT',step_index:1,created_at:iso,content:secret};

export function legacy(box) {
  const base = paths.opencode + '/storage';
  write(box, base + '/session/proj/ses_1.json', {id:'ses_1',directory:project});
  write(box, base + '/message/ses_1/msg_1.json', {id:'msg_1',sessionID:'ses_1',role:'user',time:{created:ms}});
  write(box, base + '/part/msg_1/prt_1.json', {type:'text',sessionID:'ses_1',messageID:'msg_1',text:secret});
}
export function populate(box) {
  box.fixture(box.workspace('abc',{folder:'file://' + project}));
  write(box, paths.claude, claude);
  write(box, paths.codex, rows(meta,codex));
  write(box, paths.codexApp, rows({...meta,payload:{...meta.payload,id:'PRIVATE_APP_ID',source:'vscode',thread_source:'user'}},
    {...codex,timestamp:'2026-12-21T12:00:00Z'}));
  write(box, paths.gemini, rows({sessionId:'PRIVATE_SESSION_ID'},gemini));
  write(box, '.gemini/tmp/project/.project_root',project);
  write(box, paths.antigravity, antigravity);
  write(box, paths.antigravityApp, {...antigravity,created_at:'2026-11-15T12:00:00Z'});
  legacy(box);
}
