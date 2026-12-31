import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { YEAR, type Session } from '../../types.js';
import { Reader } from '../filesystem.js';
import { str, timestamp, workspace, workspaceMetadata } from '../metadata.js';
import { readSnapshot } from '../sqlite.js';
import { userRoot } from '../vscode/discover.js';

interface Composer {
  session: Session;
  folder: string;
  excluded: boolean;
  lastUpdate?: number;
  headers: Map<string, number | undefined>;
  messages: Map<string, number | undefined>;
}

// Cursor's state database also holds unrelated application data. Only query
// known chat keys and project metadata. Prompt text stays inside SQLite.
const projectFields = `
  coalesce(json_extract(doc,'$.workspaceIdentifier.uri.fsPath'),
           json_extract(doc,'$.agentLocation.environment.uri.fsPath'),
           CASE WHEN json_array_length(doc,'$.trackedGitRepos') = 1
             THEN json_extract(doc,'$.trackedGitRepos[0].repoPath') END) AS folderPath,
  json_extract(doc,'$.workspaceIdentifier.id') AS workspace,
  json_extract(doc,'$.lastUpdatedAt') AS lastUpdate,
  (coalesce(json_extract(doc,'$.isDraft'),0) OR coalesce(json_extract(doc,'$.isSubagent'),0)
    OR coalesce(json_extract(doc,'$.isBestOfNSubcomposer'),0)
    OR json_extract(doc,'$.status') = 'draft') AS excluded`;

const messageFields = `
  json_extract(doc,'$.createdAt') AS created,
  coalesce(json_extract(doc,'$.startedAtMs'), json_extract(doc,'$.createdAtMs')) AS started,
  coalesce(json_extract(doc,'$.timestamp'), json_extract(doc,'$.sentAt'), json_extract(doc,'$.sentAtMs')) AS sent,
  json_extract(doc,'$.bubbleId') AS bubble,
  CASE WHEN json_extract(doc,'$.type') = 1
      AND length(trim(json_extract(doc,'$.text'),char(9,10,13,32))) > 0
      AND NOT coalesce(json_extract(doc,'$.isSynthetic'),0)
      AND NOT coalesce(json_extract(doc,'$.isSystemMessage'),0)
      AND NOT coalesce(json_extract(doc,'$.isHidden'),0)
      AND NOT coalesce(json_extract(doc,'$.isDraft'),0)
      AND json_extract(doc,'$.toolFormerData') IS NULL
    THEN 1 ELSE 0 END AS prompt`;

function readChats(db: DatabaseSync, tables: Set<string>, reader: Reader) {
  const chats = new Map<string, Composer>();
  if (!tables.has('cursorDiskKV')) {
    reader.skip('Unsupported Cursor chat database.');
    return chats;
  }
  function composer(id: string) {
    let chat = chats.get(id);
    if (!chat) {
      chat = { session: { provider:'cursor', id, prompts:[] }, folder:'', excluded:false,
        headers: new Map(), messages: new Map() };
      chats.set(id,chat);
    }
    return chat;
  }

  // Older databases keep the metadata in composerData alone.
  const metadata = [`
    SELECT substr(key,14) AS id, NULL AS folder, 0 AS subagent, CAST(value AS TEXT) AS doc
    FROM cursorDiskKV WHERE key GLOB 'composerData:*'`];
  if (tables.has('composerHeaders')) {
    const columns = new Set(db.prepare("PRAGMA table_info(composerHeaders)").all().map(c=>c.name));
    if (columns.has('composerId') && columns.has('value')) {
      metadata.push(`SELECT composerId AS id,
        ${columns.has('workspaceId') ? 'workspaceId' : 'NULL'} AS folder,
        ${columns.has('isSubagent') ? 'isSubagent' : '0'} AS subagent,
        CAST(value AS TEXT) AS doc FROM composerHeaders`);
    }
  }
  for (const source of metadata) {
    const query = db.prepare(`SELECT id, folder, subagent, ${projectFields} FROM (${source}) WHERE json_valid(doc)`);
    for (const item of query.iterate()) {
      const id = str(item.id);
      if (!id) continue;
      const chat = composer(id);
      const updated = timestamp(item.lastUpdate);
      if (updated !== undefined && updated >= 1e12) chat.lastUpdate = Math.max(chat.lastUpdate ?? 0, updated);
      chat.excluded ||= Boolean(item.excluded || item.subagent);
      chat.folder ||= str(item.folder) || str(item.workspace);
      if (!chat.session.workspaceId) Object.assign(chat.session, workspace(item.folderPath));
    }
  }

  // The order index may be embedded or split across composerConvHeaders pages.
  const headers = db.prepare(`
    WITH lists AS (
      SELECT substr(key,14) AS id,
        CASE WHEN json_valid(value) THEN json_extract(value,'$.fullConversationHeadersOnly') END AS items
        FROM cursorDiskKV WHERE key GLOB 'composerData:*'
      UNION ALL
      SELECT substr(key,21,instr(substr(key,21),':')-1), CAST(value AS TEXT)
        FROM cursorDiskKV WHERE key GLOB 'composerConvHeaders:*:*'
    )
    SELECT lists.id, json_extract(h.value,'$.bubbleId') AS bubble,
      json_extract(h.value,'$.createdAt') AS created, json_extract(h.value,'$.startedAtMs') AS started
    FROM lists, json_each(CASE WHEN json_valid(items) THEN items END) h WHERE h.type='object'`);
  for (const h of headers.iterate()) {
    const id = str(h.id), bubble = str(h.bubble);
    if (id && bubble) composer(id).headers.set(bubble, timestamp(h.created) ?? timestamp(h.started));
  }

  const bubbles = db.prepare(`
    SELECT key, ${messageFields} FROM (
      SELECT key, CAST(value AS TEXT) AS doc FROM cursorDiskKV WHERE key GLOB 'bubbleId:*:*'
    ) WHERE json_valid(doc)`);
  const inline = db.prepare(`
    SELECT key, idx, ${messageFields} FROM (
      SELECT c.key, b.key AS idx, b.value AS doc
      FROM cursorDiskKV c, json_each(CASE WHEN c.key GLOB 'composerData:*' AND json_valid(c.value)
        THEN c.value END,'$.conversation') b
      WHERE c.key GLOB 'composerData:*' AND b.type='object'
    ) WHERE json_valid(doc)`);
  for (const statement of [bubbles,inline]) {
    for (const m of statement.iterate()) {
      if (!m.prompt) continue;
      const [,id,bubble] = str(m.key).split(':');
      if (!id) continue;
      const chat = composer(id);
      if (chat.excluded) continue;
      const key = bubble || str(m.bubble) || 'inline-' + m.idx;
      if (chat.headers.size && !chat.headers.has(key)) continue;
      const time = timestamp(m.created) ?? timestamp(m.started) ?? timestamp(m.sent) ?? chat.headers.get(key);
      // A migrated message can occur in both formats. Prefer its dated copy.
      if (chat.messages.get(key) === undefined) chat.messages.set(key,time);
    }
  }
  return chats;
}

export async function discover(root = userRoot(process.platform, undefined, process.env, 'Cursor')) {
  const reader = new Reader(root, dirname(dirname(root)));
  const file = join(root,'globalStorage','state.vscdb');
  const chats = await readSnapshot(reader,file,'Cursor',(db,tables) => readChats(db,tables,reader));
  const sessions: Session[] = [];
  const folders = new Map<string, ReturnType<typeof workspace>>();
  const start = +new Date(YEAR,0,1);
  for (const {session, folder, messages, excluded, lastUpdate} of chats?.values() ?? []) {
    if (excluded || !messages.size) continue;
    for (const time of messages.values()) {
      if (time !== undefined) session.prompts.push({timestamp:time});
      else if (lastUpdate === undefined || lastUpdate >= start) {
        // Last update can rule out an old chat but cannot date a prompt.
        reader.skip('Some Cursor prompts have no reliable message timestamp.');
      }
    }
    if (!session.prompts.length) continue;
    if (!session.workspaceId && /^[a-f0-9]{32}$/i.test(folder)) {
      if (!folders.has(folder)) {
        const raw = await reader.text(join(root,'workspaceStorage',folder,'workspace.json'),65536);
        const project = raw && await reader.attempt(async () => workspaceMetadata(raw));
        folders.set(folder,project || {});
      }
      Object.assign(session,folders.get(folder));
    }
    sessions.push(session);
  }
  return reader.result('cursor',sessions);
}
