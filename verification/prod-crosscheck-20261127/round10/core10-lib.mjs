// Shared harness for round10 read-only core regression probes.
// Session comes from the local dev-login endpoint; no credential is written to disk.
import fs from 'node:fs';
import path from 'node:path';

export const BASE = 'http://127.0.0.1:3103';
export const PREFIX = '/metaontoos-platform';
export const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
export const EVID = path.join(import.meta.dirname, 'evidence-core10');
fs.mkdirSync(EVID, { recursive: true });

export const state = { cookie: '', login: null, checks: [] };

export async function login() {
  const r = await fetch(BASE + PREFIX + '/auth/dev-login', {
    method: 'GET',
    headers: { accept: 'text/html,application/json', origin: BASE },
    redirect: 'manual',
  });
  const cookies = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
  try { await r.text(); } catch { /* drained */ }
  state.cookie = cookies.find((c) => c.startsWith('metaontoos_session=')) ?? cookies.join('; ');
  state.login = { status: r.status, location: r.headers.get('location'), setCookieCount: cookies.length, hasSession: /metaontoos_session=/.test(state.cookie) };
  if (!state.cookie) throw new Error(`dev-login failed: status=${r.status}`);
  return state.login;
}

export async function rawOnce(method, urlPath, { body, headers = {}, cookie, accountMatch = ACCOUNT, origin = true, rawBody, signal } = {}) {
  const started = Date.now();
  const h = { accept: 'application/json', ...(headers || {}) };
  if (accountMatch !== null && accountMatch !== undefined) h['x-metaontoos-account-match'] = accountMatch;
  if (cookie) h.cookie = cookie;
  // `origin` may be: true (same-origin default for mutations), a literal origin string, or null/false (send none).
  if (typeof origin === 'string') h.origin = origin;
  else if (origin === false || origin === null) delete h.origin;
  else if (method !== 'GET') h.origin = BASE;
  const hasType = Object.keys(h).some((k) => k.toLowerCase() === 'content-type');
  if (!hasType && (body !== undefined || rawBody !== undefined)) h['content-type'] = 'application/json';
  let status = 0, text = '', error = null, res = null;
  try {
    res = await fetch(BASE + PREFIX + urlPath, {
      method,
      headers: h,
      body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      ...(signal ? { signal } : {}),
    });
    status = res.status;
    text = await res.text();
  } catch (e) {
    error = String(e?.message ?? e);
  }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return {
    method, path: urlPath, status, durationMs: Date.now() - started,
    requestHeaders: h,
    headers: res ? Object.fromEntries(['content-type', 'set-cookie', 'cache-control'].filter((k) => res.headers.get(k)).map((k) => [k, res.headers.get(k)])) : {},
    body: json ?? text.slice(0, 900),
    ...(error ? { error } : {}),
  };
}

// Retries transient platform faults (status 0 / 5xx) once and records every attempt so a
// cold-start lease failure stays visible instead of being silently masked.
export async function raw(method, urlPath, opts = {}) {
  const attempts = [];
  const first = await rawOnce(method, urlPath, opts);
  attempts.push({ status: first.status, durationMs: first.durationMs, error: first.error ?? null, body: first.status >= 400 ? first.body : undefined });
  let last = first;
  if (first.status === 0 || first.status >= 500) {
    await new Promise((r) => setTimeout(r, 1500));
    last = await rawOnce(method, urlPath, opts);
    attempts.push({ status: last.status, durationMs: last.durationMs, error: last.error ?? null, body: last.status >= 400 ? last.body : undefined });
    last.firstAttempt = attempts[0];
    last.retried = true;
  }
  last.attempts = attempts;
  return last;
}

export function pick(obj, expr) {
  let cur = obj;
  for (const key of expr.split('.')) {
    if (key === '') continue;
    cur = cur?.[key];
    if (cur === undefined) return undefined;
  }
  return cur;
}

export function check(rec) {
  const status = rec.response?.status ?? 0;
  const expected = rec.expected;
  const ok = Array.isArray(expected) ? expected.includes(status) : status === expected;
  const entry = {
    id: rec.id,
    area: rec.area,
    method: rec.method,
    path: rec.path,
    status,
    expected,
    ok,
    note: rec.note ?? '',
    durationMs: rec.response?.durationMs ?? null,
    ...(rec.assertions ? { assertions: rec.assertions } : {}),
    ...(rec.detail ? { detail: rec.detail } : {}),
    ...(rec.response?.error ? { error: rec.response.error } : {}),
    ...(rec.response?.retried ? { retried: true, attempts: rec.response.attempts } : {}),
    body: rec.response?.body,
  };
  state.checks.push(entry);
  const mark = ok ? 'PASS' : 'FAIL';
  const failedAssert = (rec.assertions || []).filter((a) => !a.ok);
  console.log(`[${status}] ${mark} ${rec.id} ${rec.method} ${rec.path}${failedAssert.length ? ' ASSERT:' + failedAssert.map((a) => a.what).join(';') : ''}`);
  return entry;
}

export function save(name, payload) {
  fs.writeFileSync(path.join(EVID, name), JSON.stringify(payload, null, 2));
}

export function summarizeBody(value, depth = 0) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && value.length > 160) return `<${value.length} chars>`;
    return value;
  }
  if (Array.isArray(value)) return { arrayLength: value.length, first: value.length ? summarizeBody(value[0], depth + 1) : null };
  if (depth >= 2) return '{…}';
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (['iconSvg', 'wordmarkSvg', 'publishedDefinition', 'definition', 'content'].includes(k)) { out[k] = `<${typeof v} len=${v?.length ?? (typeof v === 'object' ? Object.keys(v || {}).length : 0)}>`; continue; }
    if (k === 'digest' && typeof v === 'string') { out[k] = v.slice(0, 16) + '…'; continue; }
    out[k] = summarizeBody(v, depth + 1);
  }
  return out;
}
