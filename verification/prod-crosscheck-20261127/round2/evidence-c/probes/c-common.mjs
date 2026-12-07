import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const BASE = process.env.META_BASE || 'http://127.0.0.1:3103';
export const COOKIE = process.env.META_COOKIE || 'metaontoos_session=r6VT604Vdr4P5J1V0tCWBgrBYhMErJXYp4OzwbTg68E';
export const ACCOUNT = process.env.META_ACCOUNT || '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
export const EVID = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const SENSITIVE = /(metaontoos_session|password|passwd|secret|token|api[_-]?key|authorization|credential|dsn)/i;
export function redact(value, depth = 0) {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 2000 ? value.slice(0, 2000) + `…[${value.length} bytes]` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map(v => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE.test(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  return value;
}

const SECURITY_HEADERS = ['content-type', 'cache-control', 'x-content-type-options', 'referrer-policy', 'set-cookie', 'access-control-allow-origin', 'location', 'retry-after', 'www-authenticate', 'allow', 'content-security-policy', 'strict-transport-security'];

export async function call(path, { method = 'GET', headers = {}, body, label, timeout = 30000 } = {}) {
  const url = path.startsWith('http') ? path : BASE + path;
  const started = Date.now();
  const init = { method, headers: { ...headers }, redirect: 'manual', signal: AbortSignal.timeout(timeout) };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    if (!init.headers['content-type']) init.headers['content-type'] = 'application/json';
  }
  try {
    const response = await fetch(url, init);
    const raw = await response.text();
    let parsed = raw;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { /* keep text */ }
    const h = {};
    for (const name of SECURITY_HEADERS) {
      const v = response.headers.get(name);
      if (v) h[name] = name === 'set-cookie' ? v.replace(/metaontoos_session=[^;]+/, 'metaontoos_session=[redacted]') : v;
    }
    return {
      label, method, path, status: response.status, ms: Date.now() - started, headers: h,
      bytes: Buffer.byteLength(raw), body: redact(parsed), raw: parsed,
      setCookies: response.headers.getSetCookie?.() ?? [],
    };
  } catch (error) {
    return { label, method, path, status: 0, ms: Date.now() - started, error: String(error?.message || error) };
  }
}

export function authHeaders({ account = true, origin = BASE, cookie = COOKIE, accept = 'application/json' } = {}) {
  const h = { accept };
  if (cookie) h.cookie = cookie;
  if (origin) h.origin = origin;
  if (account) h['x-metaontoos-account-match'] = ACCOUNT;
  return h;
}

export function save(name, data) {
  const file = join(EVID, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

export function summarize(r, extra = {}) {
  return {
    label: r.label, method: r.method, path: r.path, status: r.status, ms: r.ms, bytes: r.bytes,
    headers: r.headers, error: r.error, body: r.body, ...extra,
  };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function uniq(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
