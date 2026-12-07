// Round11 recon: read-only endpoint shape discovery for the API acceptance probe.
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';

const login = await fetch(BASE + PREFIX + '/auth/dev-login', { redirect: 'manual', headers: { origin: BASE, accept: 'text/html' } });
const cookies = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
const cookie = cookies.find((c) => c.startsWith('metaontoos_session=')) ?? '';
console.log('login', login.status, 'cookies', cookies.length, 'hasSession', Boolean(cookie));

async function get(path, { headers = {}, cookieOverride = cookie, account = ACCOUNT } = {}) {
  const h = { accept: 'application/json, text/html', ...(account ? { 'x-metaontoos-account-match': account } : {}), ...headers };
  if (cookieOverride) h.cookie = cookieOverride;
  const started = Date.now();
  const target = path.startsWith('/workbench') ? BASE + path : BASE + PREFIX + path;
  const r = await fetch(target, { redirect: 'manual', headers: h });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html */ }
  return { path, status: r.status, ms: Date.now() - started, ct: r.headers.get('content-type'), body: json ?? text.slice(0, 300) };
}

const cases = [
  '/auth/config',
  '/dsh-runtime',
  '/dsh-version',
  '/shared-api/history?limit=5',
  '/shared-api/history?limit=0',
  '/shared-api/history?limit=abc',
  '/shared-api/history?limit=501',
  '/data-api/columnar',
  '/data-api/columnar?sourceKind=compute-result',
  '/data-api/columnar?sourceKind=bad',
  '/data-api/assets?page=1&pageSize=20',
  '/semantic-data-api/status',
  '/ontology-api/modeling/registration-context',
  '/workbench',
];
const cookieOnly = new Set(['/auth/config', '/dsh-runtime', '/dsh-version', '/workbench']);
for (const p of cases) {
  const r = await get(p, { account: cookieOnly.has(p) ? null : ACCOUNT });
  const summary = Array.isArray(r.body)
    ? { array: true, len: r.body.length, firstKeys: r.body[0] ? Object.keys(r.body[0]) : null }
    : r.body && typeof r.body === 'object'
      ? { keys: Object.keys(r.body).slice(0, 20), ready: r.body.ready, revision: r.body.revision }
      : { text: String(r.body).slice(0, 120) };
  console.log(JSON.stringify({ p: r.path, status: r.status, ms: r.ms, ct: r.ct, summary }));
}

const forged = await get('/dsh-runtime', { headers: { 'x-metaontoos-account-match': '11111111-1111-4111-8111-111111111111' } });
console.log('forged dsh-runtime', forged.status, JSON.stringify(forged.body).slice(0, 300));
const forgedBiz = await get('/data-api/assets?page=1&pageSize=1', { headers: { 'x-metaontoos-account-match': '11111111-1111-4111-8111-111111111111' } });
console.log('forged business', forgedBiz.status, JSON.stringify(forgedBiz.body).slice(0, 300));
const anon = await get('/data-api/assets?page=1&pageSize=1', { cookieOverride: null });
console.log('anon business', anon.status, JSON.stringify(anon.body).slice(0, 200));
