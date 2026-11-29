// Round5 discovery: read-only shape census before writing assertions.
import { login, rawFetch, makeCaller, save, slim, brief, API, BASE, ACCOUNT } from './lib.mjs';

const { cookie, status: loginStatus } = await login();
const call = makeCaller(cookie);
const out = { generatedAt: new Date().toISOString(), loginStatus, base: BASE, api: API, account: ACCOUNT, probe: {} };
const p = (k, v) => { out.probe[k] = v; console.log(k, '=>', brief(v, 400)); };
const listOf = (b) => (Array.isArray(b) ? b : b?.items ?? b?.apps ?? b?.models ?? b?.services ?? []);

const apps = await call('/application-api/apps/list', { method: 'POST', body: {} });
p('apps.list', slim(apps, { count: listOf(apps.body).length, items: listOf(apps.body).map(a => ({ id: a.id, name: a.name, status: a.status, modelVersion: a.modelVersion, objectId: a.objectId, objectVersion: a.objectVersion, actionId: a.actionId, flowId: a.flowId, publishedDefinitionVersion: a.publishedDefinitionVersion, publishedDefinition: a.publishedDefinition })) }));

const known = 'acb6ec56-66f2-461b-a041-498f579674f5';
const app = await call(`/application-api/apps/${known}`);
p('app.detail', slim(app, { body: app.body }));

const cap = await call('/application-api/capability', { method: 'POST', body: { appId: known } });
p('capability.appIdOnly', slim(cap));

const models = await call('/ontology-kernel-api/models');
const local = listOf(models.body).filter(m => m.modelId === 'local-ontology');
p('kernel.models', slim(models, {
  count: (models.body?.items ?? []).length,
  local: local.map(m => ({ version: m.version, revision: m.revision, status: m.status, active: m.active, workspaceActive: m.workspaceActive, digest: m.digest, updatedAt: m.updatedAt })),
  keys: Object.keys(models.body ?? {}),
}));

const catalog = await call('/semantic-data-api/catalog');
p('semantic.catalog', slim(catalog, { body: catalog.body }));

const services = await call('/data-api/services');
p('services.list', slim(services, { count: listOf(services.body).length, items: listOf(services.body).map(s => ({ id: s.id, name: s.name, status: s.status })) }));

const q = (request) => call('/ontology-api/objects/query', { method: 'POST', body: { request } });
const v10 = await q({ objectId: 'partner', mode: 'published', version: '1.0', pageSize: 5 });
p('published.partner.1.0', slim(v10));
const v11 = await q({ objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 });
p('published.partner.1.1', slim(v11, { matching: v11.body?.matchingCount, rows: v11.body?.rows?.length }));
const vdef = await q({ objectId: 'partner', mode: 'published', pageSize: 5 });
p('published.partner.default', slim(vdef, { matching: vdef.body?.matchingCount, version: vdef.body?.version ?? vdef.body?.modelVersion, rows: vdef.body?.rows?.length }));

for (const ver of local.map(m => m.version)) {
  const sem = await call(`/semantic-data-api/objects?modelId=local-ontology&version=${encodeURIComponent(ver)}&typeId=partner&page=1&pageSize=5`);
  p(`semantic.partner@${ver}`, slim(sem, { total: sem.body?.pagination?.total, digest: sem.body?.model?.digest ?? sem.body?.digest, keys: Object.keys(sem.body ?? {}) }));
}

// forged account-match through the 3103 gateway on object query
const forged = await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 } }, headers: { 'x-metaontoos-account-match': '00000000-0000-4000-8000-000000000000' } });
p('forged.account.object.query', slim(forged));
const forgedMeasure = await call('/ontology-api/measures/query', { method: 'POST', body: { request: { measures: [] } }, headers: { 'x-metaontoos-account-match': '11111111-1111-4111-8111-111111111111' } });
p('forged.account.measures.query', slim(forgedMeasure));

// header census
const hdrs = {};
for (const [label, path, opts] of [
  ['gateway.health.anon', '/health', { anon: true }],
  ['gateway.root.anon', '/', { anon: true, root: true }],
  ['gateway.login.anon', '/login', { anon: true, root: true }],
  ['gateway.assets.authed', '/data-api/assets', {}],
  ['gateway.objects.authed', '/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 1 } } }],
]) {
  if (opts.root) {
    const r = await rawFetch(BASE + path, { headers: { accept: 'text/html' } });
    hdrs[label] = { status: r.status, headers: r.headers, contentType: r.headers['content-type'] };
  } else if (opts.anon) {
    const r = await rawFetch(API + path, { headers: { accept: 'application/json', origin: BASE } });
    hdrs[label] = { status: r.status, headers: r.headers };
  } else {
    const r = await call(path, { method: opts.method ?? 'GET', body: opts.body });
    hdrs[label] = { status: r.status, headers: r.headers };
  }
}
const backend = await rawFetch('http://127.0.0.1:3104/api/health', { headers: { accept: 'application/json' } });
hdrs['backend.health.direct'] = { status: backend.status, headers: backend.headers };
p('headers', hdrs);

save('discover.json', out);
console.log('saved discover.json');
