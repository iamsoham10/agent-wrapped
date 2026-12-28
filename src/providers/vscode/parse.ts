import type { Session } from '../../types.js';

type RecordData = Record<string, unknown>;
const fields = new Set(['timestamp', 'isSystemInitiated', 'hiddenFromTranscript',
  'requestHiddenFromTranscript', 'isHidden']);

function valid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid VS Code chat record');
}

function record(value: unknown): RecordData {
  valid(value && typeof value === 'object' && !Array.isArray(value));
  return value as RecordData;
}

function projectRequest(value: unknown): RecordData {
  const source = record(value);
  const result: RecordData = {};
  for (const field of fields) result[field] = source[field];
  return result;
}

function snapshot(value: unknown) {
  const data = record(value);
  valid(Array.isArray(data.requests));
  return { id: data.sessionId, requests: data.requests.map(projectRequest) };
}

// Project the mutation log onto countable metadata. Never follow arbitrary keys
// into an object or retain response, attachment, title or message contents.
function apply(state: ReturnType<typeof snapshot>, entry: RecordData) {
  const { kind, k, v, i } = entry;
  valid(kind === 1 || kind === 2 || kind === 3);
  valid(Array.isArray(k) && k.length > 0 && k.every(part =>
    (typeof part === 'string' && !['__proto__', 'prototype', 'constructor'].includes(part)) ||
    (Number.isSafeInteger(part) && part >= 0)));
  if (k[0] === 'sessionId') {
    valid(k.length === 1 && kind !== 2);
    state.id = kind === 3 ? undefined : v;
    return;
  }
  if (k[0] !== 'requests') return;
  if (k.length === 1) {
    if (kind === 3) state.requests = [];
    if (kind === 1) {
      valid(Array.isArray(v));
      state.requests = v.map(projectRequest);
    }
    if (kind === 2) {
      if (i !== undefined) {
        valid(typeof i === 'number' && Number.isInteger(i) && i >= 0 && i <= state.requests.length);
        state.requests.length = i;
      }
      valid(v === undefined || Array.isArray(v));
      for (const request of v ?? []) state.requests.push(projectRequest(request));
    }
    return;
  }

  const index = k[1];
  valid(Number.isInteger(index) && index >= 0 && index <= state.requests.length);
  if (k.length === 2) {
    valid(kind !== 2);
    state.requests[index] = kind === 3 ? {} : projectRequest(v);
  } else if (fields.has(k[2])) {
    valid(k.length === 3 && kind !== 2 && index < state.requests.length);
    state.requests[index][k[2]] = kind === 3 ? undefined : v;
  }
}

export async function parseSession(
  lines: AsyncIterable<string> | Iterable<string>, jsonl: boolean, fallbackId: string
): Promise<Session> {
  let state: ReturnType<typeof snapshot> | undefined;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const data = record(JSON.parse(line));
    if (!jsonl) state = snapshot(data);
    else if (data.kind === 0) state = snapshot(data.v);
    else {
      valid(state);
      apply(state, data);
    }
  }
  valid(state);
  const id = typeof state.id === 'string' && state.id ? state.id : fallbackId;
  const prompts: Session['prompts'] = [];
  for (const request of state.requests) {
    if (request.isSystemInitiated || request.isHidden ||
        request.hiddenFromTranscript || request.requestHiddenFromTranscript) continue;
    const timestamp = request.timestamp;
    if (typeof timestamp === 'number' && Number.isFinite(new Date(timestamp).getTime())) {
      prompts.push({ timestamp });
    }
  }
  return { id, provider: 'vscode', prompts };
}
