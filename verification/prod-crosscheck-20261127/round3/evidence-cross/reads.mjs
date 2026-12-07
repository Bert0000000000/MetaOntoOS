import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';

const login = await fetch(`${BASE}${PREFIX}/auth/dev-login`, {
  redirect: 'manual',
  headers: { cookie: '' },
});
const setCookie = login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie')];
const cookie = setCookie.map((v) => v.split(';')[0]).join('; ');
console.log('login', login.status, 'cookie?', Boolean(cookie));

const call = async (label, path, opts = {}) => {
  const started = Date.now();
  const headers = {
    cookie,
    'x-metaontoos-account-match': ACCOUNT,
    origin: BASE,
    ...(opts.headers || {}),
  };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  try {
    const res = await fetch(`${BASE}${PREFIX}${path}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      redirect: 'manual',
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = undefined; }
    const elapsed = Date.now() - started;
    const first = (obj) => JSON.stringify(obj).slice(0, 220);
    let note = '';
    if (json && Array.isArray(json.items)) note = `items=${json.items.length} ${first(json.items[0])}`;
    else if (json && Array.isArray(json.rows)) note = `rows=${json.rows.length} ${first(json.rows[0])}`;
    else if (json) note = first(json);
    else note = text.slice(0, 200);
    console.log(`\n## ${label} -> ${res.status} (${elapsed}ms) ${res.headers.get('content-type')}`);
    console.log(note);
    return { label, path, status: res.status, elapsed, headers: Object.fromEntries(res.headers), json, text };
  } catch (err) {
    console.log(`\n## ${label} -> FETCH_FAIL ${Date.now() - started}ms`, String(err));
    return { label, path, status: 0, elapsed: Date.now() - started, error: String(err) };
  }
};

const q = (request) => ({ request });
const results = [];
const push = (r) => { results.push(r); return r; };

push(await call('auth.config.anon', '/auth/config', { headers: { cookie: '' } }));
push(await call('auth.session.auth', '/auth/session'));

// 1. partner published query family
push(await call('partner.published.default', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 5 }) }));
push(await call('partner.published.v1.1', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 }) }));
push(await call('partner.published.v1.0', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', version: '1.0', pageSize: 5 }) }));
push(await call('partner.draft.default', '/ontology-api/objects/query', { body: q({ objectId: 'partner', pageSize: 5 }) }));
push(await call('partner.published.filter', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 5, filters: [{ propertyId: 'partner-name', op: 'eq', value: '业务伙伴示例 A' }] }) }));
push(await call('partner.published.emptyfilter', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 5, filters: [{ propertyId: 'partner-name', op: 'eq', value: '__no_such_partner__' }] }) }));
push(await call('partner.published.page2.size1', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 1, page: 2 }) }));
push(await call('partner.published.page2.size2', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 2, page: 2 }) }));
push(await call('partner.published.page99', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 2, page: 99 }) }));
push(await call('partner.published.version99', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', version: '9.9', pageSize: 5 }) }));
push(await call('partner.unknownobject', '/ontology-api/objects/query', { body: q({ objectId: 'no-such-object', mode: 'published', pageSize: 5 }) }));

// #84 inventory aggregates
push(await call('inventory.avg.total', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'published', pageSize: 2, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'avg' }] }) }));
push(await call('inventory.avg.frozen', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'published', pageSize: 2, aggregates: [{ propertyId: 'property-poc-inv-frozen', op: 'avg' }] }) }));
push(await call('inventory.count', '/ontology-api/objects/query', { body: q({ objectId: 'object-poc-inventory', mode: 'published', pageSize: 1, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'count' }] }) }));

// 2. assets/catalog/ingestion artifacts
push(await call('assets.page1', '/data-api/assets?page=1&pageSize=5'));
push(await call('assets.page2', '/data-api/assets?page=2&pageSize=5'));
push(await call('assets.page_size0', '/data-api/assets?page=1&pageSize=0'));
push(await call('assets.page_size101', '/data-api/assets?page=1&pageSize=101'));
push(await call('assets.demo.detail', '/data-api/assets/9cf9aed8-7f2c-4a43-b6e0-9a0e0c5ad4b2'));
push(await call('assets.demo.rows', '/data-api/assets/9cf9aed8-7f2c-4a43-b6e0-9a0e0c5ad4b2/rows?offset=0&limit=2'));
push(await call('assets.demo.rows.offset3', '/data-api/assets/9cf9aed8-7f2c-4a43-b6e0-9a0e0c5ad4b2/rows?offset=3&limit=2'));
push(await call('assets.demo.versions', '/data-api/assets/9cf9aed8-7f2c-4a43-b6e0-9a0e0c5ad4b2/versions'));
push(await call('datasets.list', '/data-api/datasets'));

// 3. data services + invocation
push(await call('services.list', '/data-api/services'));
push(await call('service.demo.invoke.p1', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `round3-reads-${Date.now()}-1`, consumerId: 'local-operator', page: 1, pageSize: 2 } }));
push(await call('service.demo.invoke.p2', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `round3-reads-${Date.now()}-2`, consumerId: 'local-operator', page: 2, pageSize: 2 } }));
push(await call('service.demo.invoke.p99', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `round3-reads-${Date.now()}-3`, consumerId: 'local-operator', page: 99, pageSize: 2 } }));
push(await call('service.demo.invoke.filter-empty', '/data-api/services/d25a8606-717d-4b94-8cbc-09cd178eaf8f/invoke', { body: { requestId: `round3-reads-${Date.now()}-4`, consumerId: 'local-operator', limit: 3, filters: [{ propertyId: 'name', op: 'eq', value: '__none__' }] } }));
push(await call('service.semantic.invoke', '/data-api/services/68fdbe31-d07b-497e-b853-8707f6397b39/invoke', { body: { requestId: `round3-reads-${Date.now()}-5`, consumerId: 'local-operator', limit: 2 } }));

// 4. semantic page route #85
push(await call('semantic.objects.page1', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=2'));
push(await call('semantic.objects.page99', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=99&pageSize=2'));
push(await call('semantic.status', '/semantic-data-api/status'));

// 5. knowledge docs + apps/proposals/shared
push(await call('knowledge.docs', '/knowledge-api/documents?page=1&pageSize=10'));
push(await call('apps.list', '/application-api/apps/list', { body: { limit: 10 } }));
push(await call('proposals.list', '/application-api/proposals/list', { body: { limit: 10 } }));
push(await call('shared.state', '/shared-api/state'));

// 6. security probes
push(await call('security.traversal.plain', '/data-api/../auth/config', { headers: { cookie: '' } }));
push(await call('security.traversal.encoded', '/data-api/%2e%2e/auth/config', { headers: { cookie: '' } }));
push(await call('security.identity-header', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 1 }), headers: { cookie: '', 'x-metaontoos-principal': 'forged', 'x-metaontoos-account-match': ACCOUNT } }));
push(await call('security.no-origin', '/ontology-api/objects/query', { body: q({ objectId: 'partner', mode: 'published', pageSize: 1 }), headers: { origin: '' } }));
push(await call('security.bad-json', '/data-api/assets', { method: 'POST', body: undefined, headers: { 'content-type': 'application/json' } }));
push(await call('security.unknown-api', '/data-api/not-a-route'));

writeFileSync(`${OUT}/reads.json`, JSON.stringify(results.map(({ label, path, status, elapsed, headers, json, text, error }) => ({ label, path, status, elapsed, headers: { 'content-type': headers?.['content-type'], location: headers?.location, 'set-cookie': headers?.['set-cookie'], 'strict-transport-security': headers?.['strict-transport-security'] }, json, text: text?.slice(0, 2000), error })), null, 2));
console.log('\nwrote reads.json');
