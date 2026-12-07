import { writeFileSync } from 'node:fs';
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
    const res = await fetch(`${BASE}${PREFIX}${path}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      redirect: 'manual',
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch {}
    const elapsed = Date.now() - started;
    const clipped = (v) => JSON.stringify(v ?? null).slice(0, 300);
    let summary;
    if (Array.isArray(json?.rows)) summary = `rows=${json.rows.length} totalRows=${json.totalRows} complete=${json.complete} pagination=${clipped(json.pagination)} first=${clipped(json.rows[0])}`;
    else if (Array.isArray(json?.items)) summary = `items=${json.items.length} first=${clipped(json.items[0])}`;
    else if (Array.isArray(json?.objects)) summary = `objects=${json.objects.length} ${clipped(Object.keys(json))} first=${clipped(json.objects[0])}`;
    else if (Array.isArray(json)) summary = `array[${json.length}] first=${clipped(json[0])}`;
    else summary = clipped(json ?? text);
    console.log(`\n## ${label} -> ${res.status} (${elapsed}ms)`);
    console.log(summary);
    return { label, path, status: res.status, elapsed, json, text: text.slice(0, 4000), headers: { 'content-type': res.headers.get('content-type'), 'set-cookie': res.headers.get('set-cookie'), 'strict-transport-security': res.headers.get('strict-transport-security') } };
  } catch (err) {
    console.log(`\n## ${label} -> FETCH_FAIL ${Date.now() - started}ms`, String(err));
    return { label, path, status: 0, elapsed: Date.now() - started, error: String(err) };
  }
}
const results = [];
const push = (r) => { results.push(r); return r; };
const q = (request) => ({ request });

push(await call('auth.config.anon', '/auth/config', { anon: true }));
push(await call('auth.config.authed', '/auth/config'));

push(await call('partner.published.emptyfilter', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 5, filters: [{ propertyId: 'partner-name', op: 'eq', value: '__no_such_partner__' }] }) }));
push(await call('partner.published.page99', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 2, page: 99 }) }));
push(await call('partner.draft', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'draft', pageSize: 5 }) }));

// #84 on draft head model (published mode has no formal inventory release)
push(await call('inventory.draft.avg', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'draft', pageSize: 2, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'avg' }] }) }));
push(await call('inventory.draft.sum', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'draft', pageSize: 2, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'sum' }] }) }));
push(await call('inventory.draft.count', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'draft', pageSize: 1, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'count' }] }) }));
push(await call('inventory.draft.rows', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'draft', pageSize: 3 }) }));

// assets with real id
push(await call('asset.demo.detail', `/data-api/assets/${DEMO}`));
push(await call('asset.demo.rows', `/data-api/assets/${DEMO}/rows?offset=0&limit=2`));
push(await call('asset.demo.rows.offset3', `/data-api/assets/${DEMO}/rows?offset=3&limit=2`));
push(await call('asset.demo.rows.limit100', `/data-api/assets/${DEMO}/rows?offset=0&limit=100`));
push(await call('asset.demo.versions', `/data-api/assets/${DEMO}/versions`));
push(await call('integration.datasets', '/data-api/integration/datasets'));
push(await call('catalog', '/data-api/catalog'));

// data service empty-set and semantic page limits
push(await call('svc.demo.filter-empty', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-empty-${Date.now()}`, consumerId: 'local-operator', limit: 3, filters: [{ propertyId: 'column-1', op: 'eq', value: '__none__' }] } }));
push(await call('svc.demo.limit-override-max', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `r3-limit-${Date.now()}`, consumerId: 'local-operator', limit: 100 } }));
push(await call('svc.sem.p1', '/data-api/services/68fdbe31-d07b-497e-b853-8707f6397b39/invoke', { body: { requestId: `r3-sem1-${Date.now()}`, consumerId: 'local-operator', page: 1, pageSize: 2 } }));
push(await call('svc.sem.p2', '/data-api/services/68fdbe31-d07b-497e-b853-8707f6397b39/invoke', { body: { requestId: `r3-sem2-${Date.now()}`, consumerId: 'local-operator', page: 2, pageSize: 2 } }));
push(await call('svc.sem.p51', '/data-api/services/68fdbe31-d07b-497e-b853-8707f6397b39/invoke', { body: { requestId: `r3-sem51-${Date.now()}`, consumerId: 'local-operator', page: 51, pageSize: 20 } }));
push(await call('svc.sem.p99', '/data-api/services/68fdbe31-d07b-497e-b853-8707f6397b39/invoke', { body: { requestId: `r3-sem99-${Date.now()}`, consumerId: 'local-operator', page: 99, pageSize: 20 } }));

push(await call('semantic.objects.page1', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=2'));
push(await call('semantic.objects.page600', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=object-poc-inventory&page=600&pageSize=2'));
push(await call('semantic.objects.page11.size100', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=object-poc-inventory&page=11&pageSize=100'));

writeFileSync(`${OUT}/probes2.json`, JSON.stringify(results, null, 2));
console.log('\nwrote probes2.json');
