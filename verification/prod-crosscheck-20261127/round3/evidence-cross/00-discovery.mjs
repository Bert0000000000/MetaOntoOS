import { login, makeCaller, save, slim, BASE, API, rawFetch } from './lib.mjs';

const out = { at: new Date().toISOString(), base: BASE, login: null, calls: {}, state: {} };

const auth = await login();
out.login = { status: auth.status, location: auth.location, ms: auth.ms, setCookieAttributes: auth.setCookie.split(';').slice(1).map(s => s.trim()) };
out.login.cookieFlags = {
  httpOnly: /HttpOnly/i.test(auth.setCookie),
  secure: /;\s*Secure/i.test(auth.setCookie),
  sameSite: (/SameSite=([^;]+)/i.exec(auth.setCookie) || [])[1] || null,
  path: (/Path=([^;]+)/i.exec(auth.setCookie) || [])[1] || null,
  maxAge: (/Max-Age=([^;]+)/i.exec(auth.setCookie) || [])[1] || null,
};
const call = makeCaller(auth.cookie);

// anonymous config is tested separately in security probe (no cookie)
const session = await call('/auth/session');
out.calls.session = slim(session);

const health = await rawFetch(BASE + '/health');
out.calls.health = { status: health.status, ms: health.ms, body: health.body };

const reg = await call('/ontology-api/modeling/registration-context');
out.calls.registrationContext = slim(reg);
if (reg.status === 200 && reg.body) {
  out.state.reg = {
    modelId: reg.body.modelId ?? reg.body.model?.modelId,
    revision: reg.body.revision,
    version: reg.body.version ?? reg.body.active?.version,
    keys: Object.keys(reg.body),
  };
}

const active = await call('/ontology-kernel-api/models/active');
out.calls.activeModel = slim(active);
if (active.status === 200 && active.body) {
  out.state.active = {
    keys: Object.keys(active.body),
    modelId: active.body.modelId ?? active.body.model?.modelId,
    version: active.body.version ?? active.body.activeVersion,
    revision: active.body.revision,
    objectCount: Array.isArray(active.body.objects) ? active.body.objects.length : undefined,
    defObjects: active.body.definition?.objectTypes?.length,
  };
}

const models = await call('/ontology-kernel-api/models?pageSize=20');
out.calls.models = slim(models);
if (models.status === 200 && models.body) {
  out.state.models = {
    keys: Object.keys(models.body),
    total: models.body.total,
    count: Array.isArray(models.body.items) ? models.body.items.length : undefined,
    sample: (models.body.items || []).slice(0, 5).map(m => ({ modelId: m.modelId, version: m.version, status: m.status, active: m.active, revision: m.revision })),
  };
}

const assets = await call('/data-api/assets?page=1&pageSize=5');
out.calls.assets = slim(assets);
if (assets.status === 200 && assets.body) {
  out.state.assets = {
    keys: Object.keys(assets.body),
    total: assets.body.total ?? assets.body.pagination?.total,
    count: Array.isArray(assets.body.items) ? assets.body.items.length : undefined,
    sample: (assets.body.items || []).slice(0, 3).map(a => ({ id: a.id, name: a.name, sourceId: a.sourceId, rows: a.rows ?? a.rowCount })),
  };
}

const sources = await call('/data-api/integration/sources');
out.calls.sources = slim(sources);
if (sources.status === 200) {
  out.state.sources = Array.isArray(sources.body) ? sources.body.map(s => ({ id: s.id, name: s.name, kind: s.kind, status: s.status })) : { keys: Object.keys(sources.body || {}) };
}

const datasets = await call('/data-api/integration/datasets');
out.calls.datasets = slim(datasets);
if (datasets.status === 200) {
  out.state.datasets = Array.isArray(datasets.body) ? datasets.body.map(d => ({ id: d.id, name: d.name, sourceId: d.sourceId, rows: d.rows })) : { keys: Object.keys(datasets.body || {}) };
}

const services = await call('/data-api/services?page=1&pageSize=10');
out.calls.services = slim(services);
if (services.status === 200 && services.body) {
  out.state.services = {
    keys: Object.keys(services.body),
    total: services.body.total,
    count: Array.isArray(services.body.items) ? services.body.items.length : undefined,
    sample: (services.body.items || []).slice(0, 6).map(s => ({ id: s.id, name: s.name, status: s.status, sourceKind: s.source?.kind, sourceId: s.source?.assetId ?? s.source?.table, rows: s.rowCount ?? s.rows })),
  };
}

const semStatus = await call('/semantic-data-api/status');
out.calls.semanticStatus = slim(semStatus);
const catalog = await call('/semantic-data-api/catalog');
out.calls.semanticCatalog = { ...slim(catalog), body: catalog.status === 200 ? { keys: Object.keys(catalog.body || {}), summary: catalog.body?.summary ?? catalog.body?.counts ?? catalog.body } : catalog.body };

const proposals = await call('/application-api/proposals/list', { method: 'POST', body: { limit: 5 } });
out.calls.proposalsList = slim(proposals);
const apps = await call('/application-api/apps/list', { method: 'POST', body: { limit: 5 } });
out.calls.appsList = slim(apps);

const shared = await call('/shared-api/state');
out.calls.sharedState = slim(shared);
if (shared.status === 200 && shared.body) {
  const b = shared.body;
  out.state.shared = {
    keys: Object.keys(b),
    nestedKeys: b.state && typeof b.state === 'object' ? Object.keys(b.state) : undefined,
    revision: b.revision,
  };
}

const knowledgeDocs = await call('/knowledge-api/documents?page=1&pageSize=10');
out.calls.knowledgeDocs = slim(knowledgeDocs);
if (knowledgeDocs.status === 200 && knowledgeDocs.body) {
  out.state.knowledge = {
    keys: Object.keys(knowledgeDocs.body),
    total: knowledgeDocs.body.total,
    count: Array.isArray(knowledgeDocs.body.items) ? knowledgeDocs.body.items.length : undefined,
    sample: (knowledgeDocs.body.items || []).slice(0, 3).map(d => ({ id: d.id, title: d.title, sourceId: d.sourceId, sourceType: d.sourceType })),
  };
}

const ctx = await call('/data-api/integration/connectors');
out.calls.connectors = slim(ctx);

save('00-discovery.json', out);
console.log(JSON.stringify({
  login: { status: out.login.status, location: out.login.location, cookieFlags: out.login.cookieFlags },
  calls: Object.fromEntries(Object.entries(out.calls).map(([k, v]) => [k, { status: v.status, ms: v.ms, error: v.error }])),
  state: out.state,
}, null, 2));
