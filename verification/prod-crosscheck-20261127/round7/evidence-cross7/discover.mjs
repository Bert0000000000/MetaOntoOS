// Round7 cross-centre discovery: read-only shape census before writing assertions.
import { login, rawFetch, makeCaller, save, slim, brief, API, BASE, ACCOUNT, listOf } from './lib.mjs';

const { cookie, status: loginStatus } = await login();
const call = makeCaller(cookie);
const out = { generatedAt: new Date().toISOString(), loginStatus, base: BASE, api: API, account: ACCOUNT, probe: {} };
const p = (k, v) => { out.probe[k] = v; console.log(k, '=>', brief(v, 500)); };

// 1. assets (catalog) and datasets with row counts
const assets = await call('/data-api/assets?page=1&pageSize=50');
p('assets', slim(assets, {
  count: listOf(assets.body).length,
  summary: assets.body?.summary,
  items: listOf(assets.body).map(a => ({ id: a.id, kind: a.kind, name: a.name, datasetId: a.datasetId, rowCount: a.rowCount, rows: a.rows ?? a.rowCount, updatedAt: a.updatedAt })),
}));

// 2. data services
const services = await call('/data-api/services');
p('services', slim(services, {
  count: listOf(services.body).length,
  items: listOf(services.body).map(s => ({ id: s.id, name: s.name, status: s.status, source: s.definition?.source, columns: s.definition?.columns, filters: s.definition?.filters, maxRows: s.definition?.maxRows })),
}));

// 3. semantic catalog
const catalog = await call('/semantic-data-api/catalog');
p('semantic.catalog', slim(catalog, { body: catalog.body }));

// 4. kernel models
const models = await call('/ontology-kernel-api/models');
p('kernel.models', slim(models, {
  count: (models.body?.items ?? []).length,
  local: (models.body?.items ?? []).filter(m => m.modelId === 'local-ontology').map(m => ({ version: m.version, revision: m.revision, status: m.status, active: m.active, workspaceActive: m.workspaceActive, digest: m.digest })),
}));

// 5. semantic totals per type on workspaceActive
const active = (models.body?.items ?? []).find(m => m.modelId === 'local-ontology' && m.workspaceActive === true);
const catalogVersions = Array.isArray(catalog.body) ? catalog.body : catalog.body?.items ?? catalog.body?.versions ?? [];
const activeCat = catalogVersions.find(v => v.version === active?.version || v.workspaceActive === true);
out.workspaceActive = active ? { version: active.version, revision: active.revision, digest: active.digest, catalog: activeCat } : null;
p('workspaceActive', out.workspaceActive);
if (active) {
  const types = activeCat?.types ?? activeCat?.objectTypes ?? [];
  const totals = [];
  for (const t of types) {
    const typeId = t.id ?? t.typeId;
    const r = await call(`/semantic-data-api/objects?modelId=local-ontology&version=${encodeURIComponent(active.version)}&typeId=${encodeURIComponent(typeId)}&page=1&pageSize=1`);
    totals.push({ typeId, status: r.status, total: r.body?.pagination?.total ?? null, code: r.body?.code ?? null });
  }
  out.semanticTotals = totals;
  p('semanticTotals', totals.filter(t => t.status !== 200 || (t.total ?? 0) > 0));
}

// 6. shared config read
const shared = await call('/shared-api/state');
p('shared.state', slim(shared, { revision: shared.body?.revision, keys: Object.keys(shared.body ?? {}) }));

// 7. apps + pending proposals
const apps = await call('/application-api/apps/list', { method: 'POST', body: { limit: 50 } });
p('apps', slim(apps, { items: listOf(apps.body).map(a => ({ id: a.id, name: a.name, status: a.status, modelVersion: a.modelVersion, objectId: a.objectId, objectVersion: a.objectVersion, actionId: a.actionId, flowId: a.flowId })) }));

const proposals = await call('/application-api/proposals/list', { method: 'POST', body: { limit: 50 } });
p('proposals', slim(proposals, { items: listOf(proposals.body).map(x => ({ id: x.id, status: x.status, objectId: x.selection?.objectId, version: x.selection?.version, actionId: x.selection?.actionId, createdAt: x.createdAt, eligibility: x.eligibility })) }));

// 8. published object versions for partner
const pq = (version) => call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', ...(version ? { version } : {}), pageSize: 5 } } });
for (const v of [undefined, '1.0', '1.1']) {
  const r = await pq(v);
  p(`published.partner.${v ?? 'default'}`, slim(r, { total: r.body?.matchingCount ?? r.body?.totalRows, rows: r.body?.rows?.length, modelVersion: r.body?.modelVersion ?? r.body?.version, objectVersion: r.body?.objectVersion }));
}

// 9. object publication / snapshots
const releases = await call('/ontology-api/object-publications?objectId=partner');
p('object-publications.partner', slim(releases));
const snapshots = await call('/ontology-api/object-snapshots?objectId=partner');
p('object-snapshots.partner', slim(snapshots));

save('discover.json', out);
console.log('saved discover.json');
