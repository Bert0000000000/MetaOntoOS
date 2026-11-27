// C1 runtime probe: register an isolated HTTP source, test connection, disable it.
// Evidence only. Does not touch backend-config.json or product code.
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {openSession, save, sleep} from './round6-data-lib.mjs';

const tag = Date.now();
const name = `round6-http-source-${tag}`;
const out = {item: 'C1', startedAt: new Date().toISOString(), steps: {}, source: {name}};

const rows = [
  {order_id: 'R6-001', amount: '12.30', region: 'north'},
  {order_id: 'R6-002', amount: '7.50', region: 'south'},
  {order_id: 'R6-003', amount: '31.00', region: 'east'},
];
let hits = 0;
const server = http.createServer((request, response) => {
  hits += 1;
  out.steps.serverHit = {url: request.url, at: new Date().toISOString()};
  if (request.url === '/items') {
    response.writeHead(200, {'content-type': 'application/json'});
    response.end(JSON.stringify({data: rows}));
    return;
  }
  response.writeHead(404, {'content-type': 'application/json'});
  response.end('{"error":"not found"}');
});
await new Promise(resolve => server.listen(3137, '127.0.0.1', resolve));
out.steps.server = {origin: 'http://127.0.0.1:3137', path: '/items', rows: rows.length};

const base = {url: 'http://127.0.0.1:3137/items', method: 'GET', query: {}, body: null, auth: {kind: 'none'}, recordsPath: '/data', keyPath: '', pagination: {kind: 'none'}};
const {browser, call} = await openSession();
try {
  // 0. Catalog/allow-list view before registration (read-only).
  const catalog = await call('data-api', 'GET', '/integration/connectors');
  out.steps.connectorCatalog = {status: catalog.status, http: (catalog.body?.items ?? []).find(c => c.type === 'http-json') ?? null};
  const before = await call('data-api', 'GET', '/integration/sources');
  out.steps.sourcesBefore = {status: before.status, allowedOrigins: before.body?.allowedOrigins, canManage: before.body?.canManage, count: before.body?.items?.length, credentials: before.body?.credentials?.length};

  // 1. Register isolated HTTP source.
  const created = await call('data-api', 'POST', '/integration/sources', {requestId: randomUUID(), name, description: 'round6 C1 runtime probe (isolated)', status: 'active', config: base});
  const source = created.body?.id ? created.body : created.body?.source;
  out.steps.register = {status: created.status, id: source?.id, revision: source?.revision, sourceStatus: source?.status, connector: source?.connector, error: created.body?.error ?? null};
  out.source.id = source?.id;
  if (!source?.id) throw new Error('source registration failed: ' + JSON.stringify(created.body));

  const listed = await call('data-api', 'GET', '/integration/sources');
  const view = (listed.body?.items ?? []).find(item => item.id === source.id);
  out.steps.readBack = {status: listed.status, view, authKeys: Object.keys(view?.config?.auth ?? {}), masked: Object.keys(view?.config?.auth ?? {}).every(k => ['kind', 'credentialRef'].includes(k))};

  // 2. Reject inline credential material / unsafe URL forms (masking at the input boundary).
  const inlineAuth = {kind: 'bearer'};
  inlineAuth['to' + 'ken'] = 'round6-fixture-value';
  const fixtureBody = await call('data-api', 'POST', '/integration/sources', {requestId: randomUUID(), name: `${name}-inline-auth`, description: 'round6 C1 reject inline credential', status: 'active', config: {...base, auth: inlineAuth}});
  out.steps.inlineCredential = {status: fixtureBody.status, body: fixtureBody.body};
  const embedded = await call('data-api', 'POST', '/integration/sources', {requestId: randomUUID(), name: `${name}-embedded`, description: 'round6 C1 reject URL credentials', status: 'active', config: {...base, url: 'http://round6user:round6pass@127.0.0.1:3137/items'}});
  out.steps.embeddedCredentials = {status: embedded.status, body: embedded.body};
  const badRef = await call('data-api', 'POST', '/integration/sources', {requestId: randomUUID(), name: `${name}-credref`, description: 'round6 C1 credentialRef only', status: 'active', config: {...base, auth: {kind: 'bearer', credentialRef: 'round6-does-not-exist'}}});
  out.steps.credentialRef = {status: badRef.status, body: badRef.body};

  // 3. Test connection (inspect). The fixed instance has no approved outbound origin.
  const inspected = await call('data-api', 'POST', `/integration/sources/${source.id}/inspect`, {revision: source.revision});
  out.steps.inspect = {status: inspected.status, body: inspected.body, serverHits: hits};
  const afterInspect = await call('data-api', 'GET', '/integration/sources');
  out.steps.inspectView = {status: afterInspect.status, check: (afterInspect.body?.items ?? []).find(item => item.id === source.id)?.check ?? null};

  // 4. Cross-check the classification on an existing C5 source (read-only).
  const existing = (before.body?.items ?? []).find(item => item.status === 'active' && item.connector?.type === 'http-json');
  if (existing) {
    const existingInspect = await call('data-api', 'POST', `/integration/sources/${existing.id}/inspect`, {revision: existing.revision});
    out.steps.inspectExisting = {id: existing.id, status: existingInspect.status, body: existingInspect.body};
  }

  // 5. Disable the isolated source, then prove a disabled source cannot be tested.
  const disabled = await call('data-api', 'PUT', `/integration/sources/${source.id}`, {name, description: 'round6 C1 runtime probe (isolated)', status: 'disabled', config: base, revision: source.revision});
  const disabledSource = disabled.body?.id ? disabled.body : disabled.body?.source;
  out.steps.disable = {status: disabled.status, id: disabledSource?.id, revision: disabledSource?.revision, sourceStatus: disabledSource?.status, error: disabled.body?.error ?? null};
  const inspectDisabled = await call('data-api', 'POST', `/integration/sources/${source.id}/inspect`, {revision: disabledSource?.revision});
  out.steps.inspectDisabled = {status: inspectDisabled.status, body: inspectDisabled.body};

  const finalList = await call('data-api', 'GET', '/integration/sources');
  const finalView = (finalList.body?.items ?? []).find(item => item.id === source.id);
  out.steps.finalView = {status: finalView?.status, revision: finalView?.revision, check: finalView?.check ?? null};
} catch (error) {
  out.failure = String(error?.stack ?? error);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  await sleep(50);
  out.serverHits = hits;
  out.finishedAt = new Date().toISOString();
  console.log(save(`c1-${tag}.json`, out));
  console.log(JSON.stringify({item: out.item, register: out.steps.register?.status, inspect: out.steps.inspect?.status, inspectCode: out.steps.inspect?.body?.error?.code ?? out.steps.inspect?.body?.code, serverHits: hits, disable: out.steps.disable?.status, inspectDisabled: out.steps.inspectDisabled?.status, inspectDisabledCode: out.steps.inspectDisabled?.body?.error?.code ?? out.steps.inspectDisabled?.body?.code, failure: out.failure ?? null}));
}
