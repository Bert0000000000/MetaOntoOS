import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASE = process.env.META_BASE || 'http://127.0.0.1:3103';
export const API = '/metaontoos-platform';
export const ACCOUNT = process.env.META_ACCOUNT || '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
export const EVID = dirname(fileURLToPath(import.meta.url));

export const SECURITY_HEADERS = ['content-type','cache-control','x-content-type-options','referrer-policy','set-cookie','access-control-allow-origin','access-control-allow-credentials','access-control-allow-headers','access-control-allow-methods','access-control-expose-headers','vary','location','retry-after','www-authenticate','allow','content-security-policy','strict-transport-security','x-frame-options','permissions-policy','x-request-id','content-length'];

export function redactHeaders(headers) {
  const out = {};
  for (const name of SECURITY_HEADERS) {
    const v = headers.get(name);
    if (v) out[name] = name === 'set-cookie'
      ? v.replace(/metaontoos_session=[^;]+/g, 'metaontoos_session=[redacted]')
      : v;
  }
  return out;
}

export async function rawFetch(path, { method = 'GET', headers = {}, body, timeout = 90000 } = {}) {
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
    try { parsed = raw ? JSON.parse(raw) : null; } catch { /* text */ }
    return {
      url, method, status: response.status, ms: Date.now() - started,
      headers: redactHeaders(response.headers), bytes: Buffer.byteLength(raw),
      body: parsed, raw, setCookies: response.headers.getSetCookie?.() ?? [], setCookie: response.headers.getSetCookie?.()?.[0],
    };
  } catch (error) {
    return { url, method, status: 0, ms: Date.now() - started, error: String(error?.message || error) };
  }
}

export function makeCaller(cookie) {
  return async function call(path, { method = 'GET', headers = {}, body, timeout = 90000, auth = true } = {}) {
    const h = { accept: 'application/json', origin: BASE, ...headers };
    if (auth) {
      if (cookie) h.cookie = cookie;
      h['x-metaontoos-account-match'] = ACCOUNT;
    }
    const r = await rawFetch(API + path, { method, headers: h, body, timeout });
    r.path = path;
    return r;
  };
}

export async function login() {
  const r = await rawFetch(`${API}/auth/dev-login`, {
    headers: { 'x-metaontoos-account-match': ACCOUNT, accept: 'application/json', origin: BASE, referer: `${BASE}/` },
  });
  const setCookie = r.setCookies.find(c => c.startsWith('metaontoos_session='));
  if (!setCookie) throw new Error(`dev-login did not set session cookie (status ${r.status}) body=${String(r.raw).slice(0,200)}`);
  return { cookie: setCookie.split(';')[0], status: r.status, setCookie };
}

export function save(name, data) {
  const file = join(EVID, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

export function slim(r, extra = {}) {
  return {
    path: r.path, method: r.method, status: r.status, ms: r.ms, bytes: r.bytes,
    headers: r.headers, error: r.error, body: r.body, ...extra,
  };
}

export function uniq(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function brief(v, n = 300) {
  const s = typeof v === 'string' ? v : JSON.stringify(v ?? null);
  return s.length > n ? s.slice(0, n) + '…' : s;
}

export const listOf = (b) => (Array.isArray(b) ? b : b?.items ?? b?.apps ?? b?.models ?? b?.services ?? b?.assets ?? []);
