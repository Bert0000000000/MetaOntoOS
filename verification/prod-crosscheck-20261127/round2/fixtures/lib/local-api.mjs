/**
 * Minimal client for the local fixed instance (127.0.0.1:3104 API / 127.0.0.1:3103 host).
 *
 * Read-only by default: `call()` only builds a request. Mutating calls live in the
 * fixture script and are guarded there. Secrets are read from the private runtime
 * config, never from the repository.
 */
import { readFileSync } from 'node:fs';

export const CONFIG_PATH = process.env.META_BACKEND_CONFIG
  || 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
export const API_BASE = process.env.META_API_BASE || 'http://127.0.0.1:3104';
export const WEB_ORIGIN = process.env.META_WEB_ORIGIN || 'http://127.0.0.1:3103';
export const WORKSPACE_ID = process.env.META_WORKSPACE || 'local-ontology';

export function loadConfig() {
  const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  if (typeof raw.apiToken !== 'string' || !raw.apiToken) throw new Error('backend-config.json 缺少 apiToken');
  return raw;
}

export function redact(value, depth = 0) {
  const sensitive = /(session|password|token|secret|api[_-]?key|authorization|credential|hash)/i;
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map(item => redact(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = sensitive.test(key) ? '[redacted]' : redact(item, depth + 1);
    return out;
  }
  return value;
}

/** Direct privileged API call (Bearer = host token). */
export async function api(path, { method = 'GET', headers = {}, body, timeout = 60000 } = {}) {
  const config = loadConfig();
  const init = {
    method,
    headers: { accept: 'application/json', authorization: `Bearer ${config.apiToken}`, ...headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(timeout),
  };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    if (!init.headers['content-type']) init.headers['content-type'] = 'application/json';
  }
  const started = Date.now();
  const response = await fetch(new URL(path, API_BASE), init);
  const text = await response.text();
  let parsed = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: response.status, ms: Date.now() - started, body: parsed, text, headers: Object.fromEntries(response.headers) };
}

/** Session cookie from the local dev login (Bearer + Origin required by the backend). */
export async function devSession() {
  const config = loadConfig();
  const response = await fetch(new URL('/api/auth/dev-session', API_BASE), {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${config.apiToken}`,
      origin: WEB_ORIGIN,
      'content-type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  if (response.status !== 200) throw new Error(`dev-session ${response.status}: ${text.slice(0, 300)}`);
  const cookies = response.headers.getSetCookie?.() ?? [];
  const cookie = cookies.map(value => value.split(';')[0]).join('; ');
  if (!/metaontoos_session=/.test(cookie)) throw new Error('dev-session 未返回会话 Cookie');
  const payload = JSON.parse(text);
  return { cookie, user: payload.user, expiresAt: payload.expiresAt };
}

/** Same-origin business call through 3103 with the session cookie and account match header. */
export async function host(path, { cookie, account, method = 'GET', body, headers = {}, timeout = 60000 } = {}) {
  const base = process.env.META_HOST_BASE || 'http://127.0.0.1:3103';
  const init = {
    method,
    headers: {
      accept: 'application/json',
      cookie,
      origin: WEB_ORIGIN,
      ...(account ? { 'x-metaontoos-account-match': account } : {}),
      ...headers,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(timeout),
  };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    if (!init.headers['content-type']) init.headers['content-type'] = 'application/json';
  }
  const started = Date.now();
  const response = await fetch(new URL(path, base), init);
  const text = await response.text();
  let parsed = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: response.status, ms: Date.now() - started, body: parsed, text };
}

export async function listAccounts(cookie) {
  const result = await api('/api/auth/accounts', { headers: { cookie, origin: WEB_ORIGIN } });
  if (result.status !== 200) throw new Error(`accounts ${result.status}: ${result.text.slice(0, 300)}`);
  const body = result.body ?? {};
  return Array.isArray(body) ? body : Array.isArray(body.accounts) ? body.accounts : [];
}

/** Every object id + a representative property list from the archive snapshot (frozen PG copy). */
export function objectsOf(model) {
  const working = model?.working ?? model ?? {};
  return Array.isArray(working.objects) ? working.objects : [];
}

export const failText = error => String(error?.stack || error?.message || error);
