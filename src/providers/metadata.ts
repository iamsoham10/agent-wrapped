import { posix, win32 } from 'node:path';
import { createHash } from 'node:crypto';

export type Data = Record<string, unknown>;
export function object(value: unknown): Data {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Data : {};
}

export function row(raw: string): Data {
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
  return data;
}

export function str(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function timestamp(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 8.64e15) return value;
  const iso = str(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(iso)) return;
  const ms = Date.parse(iso);
  if (Number.isFinite(ms)) return ms;
}

export function textParts(value: unknown): string {
  if (!Array.isArray(value)) return str(value);
  return value.map(item => {
    const part = object(item);
    return (!part.type || part.type === 'text') && !part.synthetic && !part.ignored ? str(part.text) : '';
  }).filter(Boolean).join('\n');
}

export function workspace(raw: unknown) {
  let path = str(raw);
  if (!path || /[\x00-\x1f\x7f]/.test(path)) return {};
  if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
  const windows = /^[a-z]:[/\\]/i.test(path);
  const api = windows ? win32 : posix;
  if (!api.isAbsolute(path) || /^[/\\]{2}/.test(path)) return {};
  const normalized = api.normalize(path).replace(/[/\\]+$/, '');
  const workspaceName = api.basename(normalized).replace(/\.code-workspace$/, '');
  if (!workspaceName || /[/\\]/.test(workspaceName) || /^[a-z]:$/i.test(workspaceName)) return {};
  const key = windows ? normalized.toLowerCase() : normalized;
  return { workspaceId: createHash('sha256').update(key).digest('hex'), workspaceName };
}

export function workspaceMetadata(raw: string) {
  const data = row(raw);
  const uri = new URL(str(data.folder ?? data.workspace));
  if (uri.protocol !== 'file:' || uri.hostname || /%2f|%5c/i.test(uri.pathname)) return {};
  return workspace(decodeURIComponent(uri.pathname));
}

export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
