import { login, makeCaller, save, brief } from './lib.mjs';

const l = await login();
const call = makeCaller(l.cookie);
const out = { at: new Date().toISOString(), probes: {} };
async function p(key, path, opts = {}) {
  const r = await call(path, opts);
  out.probes[key] = r;
  console.log(`\n## ${key} [${r.method} ${r.path}] -> ${r.status} ${r.ms}ms bytes=${r.bytes}`);
  console.log(brief(r.body ?? r.raw, 700));
  return r;
}

const ctx = await p('mapping.context', '/semantic-data-api/mapping/context');
const ds = await p('integration.datasets', '/data-api/integration/datasets');
const svc = await p('services', '/data-api/services');
const det = await p('asset.detail', '/data-api/assets/9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm');
const rows = await p('asset.rows', '/data-api/assets/9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm/rows?page=1&pageSize=10');
const pub = await p('ontology.published.partner', '/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 } } });
const pubDefault = await p('ontology.published.partner.default', '/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', pageSize: 5 } } });
const pubAgg = await p('ontology.published.partner.agg', '/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5, aggregate: { kind: 'count' } } } });
const cap = await p('app.capability', '/application-api/capability', { method: 'POST', body: { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' } });
const capApp = await p('app.capability.withApp', '/application-api/capability', { method: 'POST', body: { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance', appId: 'acb6ec56-66f2-461b-a041-498f579674f5' } });
const appOne = await p('app.read', '/application-api/apps/acb6ec56-66f2-461b-a041-498f579674f5');
const models = await p('kernel.models', '/ontology-kernel-api/models');

out.summary = {
  mappingContext: ctx.status,
  contextSources: ctx.body?.sources?.length,
  contextTargets: ctx.body?.targets?.length,
  datasets: ds.body?.items?.length,
  services: svc.body?.items?.length ?? svc.body?.services?.length,
  serviceStatuses: (svc.body?.items ?? []).map(s => ({ id: s.id, status: s.status, assetId: s.assetId, maxRows: s.maxRows })),
  publishedPartner: { status: pub.status, rows: pub.body?.rows?.length, matching: pub.body?.matchingCount },
  publishedDefault: { status: pubDefault.status, rows: pubDefault.body?.rows?.length, matching: pubDefault.body?.matchingCount },
  capability: { status: cap.status, capStatus: cap.body?.status, code: cap.body?.code },
  capabilityWithApp: { status: capApp.status, capStatus: capApp.body?.status, code: capApp.body?.code },
  appStatus: appOne.body?.status,
  models: (models.body?.items ?? []).filter(m => m.modelId === 'local-ontology').map(m => ({ version: m.version, status: m.status, active: m.active, workspaceActive: m.workspaceActive, revision: m.revision })),
};
save('probe2.json', out);
console.log('\nSUMMARY', JSON.stringify(out.summary, null, 2));
