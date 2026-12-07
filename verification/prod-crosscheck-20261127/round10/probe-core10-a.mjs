// Round10 core probe A: dev-login session + #109 focus checks.
// Read-only: only GET/POST reads and the documented evaluate dry-run.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = path.join(import.meta.dirname, 'evidence-core10');
fs.mkdirSync(OUT, { recursive: true });

const log = [];
function rec(entry) {
  log.push(entry);
  return entry;
}

async function login() {
  const r = await fetch(BASE + PREFIX + '/auth/dev-login', {
    method: 'GET',
    headers: { accept: 'text/html,application/json', origin: BASE },
    redirect: 'manual',
  });
  const cookies = r.headers.getSetCookie?.() ?? [];
  const cookie = cookies.map((c) => c.split(';')[0]).join('; ');
  let body = '';
  try { body = (await r.text()).slice(0, 300); } catch { body = ''; }
  return {
    status: r.status,
    location: r.headers.get('location'),
    setCookieCount: cookies.length,
    cookies: cookies.map((c) => c.split(';')[0]),
    hasSession: /metaontoos_session=/.test(cookie),
    body,
  };
}

async function call(method, urlPath, { body, headers = {}, cookie } = {}) {
  const started = Date.now();
  const h = {
    accept: 'application/json',
    'x-metaontoos-account-match': ACCOUNT,
    ...(cookie ? { cookie } : {}),
    ...(method !== 'GET' ? { origin: BASE } : {}),
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...headers,
  };
  let status = 0, text = '', error = null;
  try {
    const r = await fetch(BASE + PREFIX + urlPath, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    status = r.status;
    text = await r.text();
  } catch (e) {
    error = String(e?.message ?? e);
  }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return {
    method,
    path: urlPath,
    status,
    durationMs: Date.now() - started,
    body: json ?? text.slice(0, 800),
    ...(error ? { error } : {}),
  };
}

const session = await login();
rec({ id: 'A0-dev-login', ...session, cookies: session.cookies.length });

const cookie = session.hasSession ? (session.cookies[session.cookies.length - 1] ?? '') : '';
const results = [];
if (!cookie) {
  fs.writeFileSync(path.join(OUT, 'a.json'), JSON.stringify({ at: new Date().toISOString(), login: session, results }, null, 2));
  console.log(JSON.stringify({ login: session }, null, 2));
  process.exit(2);
}

// --- #109-1: history limit contract ---
async function p(id, method, urlPath, opts = {}) {
  const r = await call(method, urlPath, { ...opts, cookie });
  const entry = { id, ...r };
  results.push(entry);
  console.log(`[${r.status}] ${id} ${method} ${urlPath}`);
  return entry;
}

const h5 = await p('A1-history-limit5', 'GET', '/shared-api/history?limit=5');
rec({ id: 'A1b-history-limit5-shape', status: h5.status,
  isArray: Array.isArray(h5.body),
  length: Array.isArray(h5.body) ? h5.body.length : null,
  keys: Array.isArray(h5.body) && h5.body[0] ? Object.keys(h5.body[0]) : null,
  atValues: Array.isArray(h5.body) ? h5.body.map((x) => x?.at ?? x?.createdAt ?? null) : null,
  error: h5.body?.error ?? h5.body?.message ?? null });

await p('A2-history-limit0', 'GET', '/shared-api/history?limit=0');
await p('A3-history-limit5-workspace', 'GET', '/shared-api/history?limit=5&workspace=x');
await p('A4-history-limit-abc', 'GET', '/shared-api/history?limit=abc');
await p('A5-history-limit501', 'GET', '/shared-api/history?limit=501');
await p('A6-history-nolimit', 'GET', '/shared-api/history');
await p('A7-history-limit1', 'GET', '/shared-api/history?limit=1');
await p('A8-history-unknown-query', 'GET', '/shared-api/history?foo=1');

// --- #109-2: evaluate amount edge ---
const ev = await p('B1-evaluate-amount-neg1', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: -1 } });
rec({ id: 'B1b-evaluate-amount-neg1-shape', status: ev.status, body: ev.body });
await p('B2-evaluate-amount0', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 0 } });
await p('B3-evaluate-amount-big', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 999999 } });
await p('B4-evaluate-amount-neg05', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: -0.5 } });
await p('B5-evaluate-amount-string', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: '1' } });
await p('B6-evaluate-missing-amount', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write' } });
await p('B7-evaluate-unknown-resource', 'POST', '/shared-api/evaluate',
  { body: { subjectId: 'local-operator', resourceId: 'no-such-resource', action: 'write', amount: 0 } });

fs.writeFileSync(path.join(OUT, 'a.json'), JSON.stringify({ at: new Date().toISOString(), login: { status: session.status, setCookieCount: session.setCookieCount, hasSession: session.hasSession }, results }, null, 2));
console.log(`wrote a.json (${results.length} results)`);
