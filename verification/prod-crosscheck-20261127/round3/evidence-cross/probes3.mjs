import { readFileSync, writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const DEMO = '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const login = await fetch(`${BASE}${PREFIX}/auth/dev-login`, { redirect: 'manual' });
const cookie = (login.headers.getSetCookie?.() ?? []).map((v) => v.split(';')[0]).join('; ');

async function call(label, path, opts = {}) {
  const started = Date.now();
  const headers = { cookie: opts.anon ? '' : cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE, ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  try {
    const res = await fetch(`${BASE}${PREFIX}${path}`, { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: 'manual' });
    const text = await res.text(); let json; try { json = JSON.parse(text); } catch {}
    const elapsed = Date.now() - started;
    const clip = (v) => JSON.stringify(v ?? null).slice(0, 260);
    let summary;
    if (json?.asset) summary = `asset=${json.asset.name} rowCount=${json.asset.rowCount} columns=${clip(json.columns)}`;
    else if (Array.isArray(json?.rows)) summary = `rows=${json.rows.length} columns=${clip(json.columns)} pagination=${clip(json.pagination)} first=${clip(json.rows[0])}`;
    else if (Array.isArray(json?.items)) summary = `items=${json.items.length} pagination=${clip(json.pagination)} first=${clip(json.items[0])}`;
    else if (json?.fields || json?.rows) summary = clip(json);
    else summary = clip(json ?? text);
    console.log(`\n## ${label} -> ${res.status} (${elapsed}ms)`);
    console.log(summary);
    return { label, path, status: res.status, elapsed, json, text: text.slice(0, 4000), headers: { allow: res.headers.get('allow'), 'content-type': res.headers.get('content-type'), 'cache-control': res.headers.get('cache-control'), 'strict-transport-security': res.headers.get('strict-transport-security'), 'set-cookie': res.headers.get('set-cookie'), location: res.headers.get('location') } };
  } catch (err) { console.log(`\n## ${label} -> FETCH_FAIL`, String(err)); return { label, path, status: 0, elapsed: Date.now() - started, error: String(err) }; }
}
const results = [];
const push = (r) => { results.push(r); return r; };

// Direct backend auth config using private runtime token (never printed)
let backendConfig;
try {
  const cfg = JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
  const token = cfg.apiToken ?? cfg.token ?? cfg.hostToken;
  if (!token) throw new Error('no token key: ' + Object.keys(cfg).join(','));
  const started = Date.now();
  const res = await fetch('http://127.0.0.1:3104/api/auth/config', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  const text = await res.text();
  backendConfig = { status: res.status, elapsed: Date.now() - started, text, keys: (() => { try { return Object.keys(JSON.parse(text)); } catch { return []; } })() };
  console.log('\n## backend.auth.config ->', backendConfig.status, backendConfig.elapsed + 'ms');
  console.log(backendConfig.text.slice(0, 400));
} catch (err) { backendConfig = { error: String(err) }; console.log('\n## backend.auth.config ERROR', String(err)); }

push(await call('asset.rows.page2', `/data-api/assets/${DEMO}/rows?page=2&pageSize=2`));
push(await call('asset.rows.page99', `/data-api/assets/${DEMO}/rows?page=99&pageSize=2`));
push(await call('asset.rows.page1', `/data-api/assets/${DEMO}/rows?page=1&pageSize=2`));
push(await call('svc.demo.filter-empty', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-empty2-${Date.now()}`, consumerId: 'local-operator', limit: 3, filters: [{ columnId: 'column-1', op: 'eq', value: '__none__' }] } }));
push(await call('svc.demo.filter-hit', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-hit-${Date.now()}`, consumerId: 'local-operator', limit: 3, filters: [{ columnId: 'column-1', op: 'eq', value: 'DEMO-E001' }] } }));
push(await call('svc.demo.p1.size2', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-page1-${Date.now()}`, consumerId: 'local-operator', page: 1, pageSize: 2 } }));
push(await call('svc.demo.p2.size2', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-page2-${Date.now()}`, consumerId: 'local-operator', page: 2, pageSize: 2 } }));
push(await call('svc.demo.p3.size2', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-page3-${Date.now()}`, consumerId: 'local-operator', page: 3, pageSize: 2 } }));
push(await call('semantic.objects.partner', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=2'));
push(await call('semantic.objects.inventory', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=object-poc-inventory&page=1&pageSize=2'));
push(await call('semantic.objects.inventory.p21', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=object-poc-inventory&page=21&pageSize=50'));
push(await call('semantic.objects.badtype', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=no-such&page=1&pageSize=2'));

// app / knowledge / dsh internal anon
push(await call('knowledge.doc.demo', '/knowledge-api/documents/6f41d4dc-68f5-4b07-b30c-579c43d877ea'));
push(await call('apps.list.full', '/application-api/apps/list', { body: { limit: 10 } }));
push(await call('proposals.list.full', '/application-api/proposals/list', { body: { limit: 10 } }));
push(await call('dsh.config.anon', '/internal/dsh/config', { anon: true }));

// host/security headers anonymous
push(await call('website.root', '/website/', { anon: true }));
push(await call('login.page', '/login', { anon: true }));
push(await call('workbench.deep', '/workbench/ontology/model', { anon: true }));
push(await call('auth.logout.get', '/auth/logout', { anon: true }));
push(await call('auth.session.anon', '/auth/session', { anon: true }));

writeFileSync(`${OUT}/probes3.json`, JSON.stringify({ backendConfig, results }, null, 2));
console.log('\nwrote probes3.json');
