import { login, makeCaller, save, brief } from './lib.mjs';

const started = new Date().toISOString();
const l = await login();
const call = makeCaller(l.cookie);
const out = { startedAt: started, login: { status: l.status }, probes: {} };

async function p(key, path, opts = {}) {
  const r = await call(path, opts);
  out.probes[key] = r;
  console.log(`\n## ${key} [${r.method} ${r.path}] -> ${r.status} ${r.ms}ms bytes=${r.bytes}`);
  console.log(brief(r.body ?? r.raw, 900));
  return r;
}

const assets = await p('assets', '/data-api/assets?page=1&pageSize=25');
const datasets = await p('datasets', '/data-api/datasets?page=1&pageSize=25');
const services = await p('services', '/data-api/services?page=1&pageSize=50');
const mappingCtx = await p('mapping.context', '/data-api/semantic/mapping/context');
const coverage = await p('mapping.coverage', '/data-api/semantic/mapping/coverage');
const runs = await p('mapping.runs', '/data-api/semantic/mapping/runs?page=1&pageSize=10');
const active = await p('kernel.active', '/ontology-kernel-api/models/active');
const models = await p('kernel.models', '/ontology-kernel-api/models');
const catalog = await p('semantic.catalog', '/semantic-data-api/catalog');
const semStatus = await p('semantic.status', '/semantic-data-api/status');
const objects = await p('semantic.partner', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=5');
const rels = await p('semantic.relations', '/semantic-data-api/relations?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5');
const apps = await p('apps.list', '/application-api/apps/list', { method: 'POST', body: { limit: 20 } });
const proposals = await p('proposals.list', '/application-api/proposals/list', { method: 'POST', body: { limit: 20 } });
const knowledge = await p('knowledge.list', '/knowledge-api/documents?page=1&pageSize=10');
const shared = await p('shared.state', '/shared-api/state');
const authSession = await p('auth.session', '/auth/session');
const authConfig = await p('auth.config', '/auth/config');

out.summary = {
  assets: Array.isArray(assets.body?.items) ? assets.body.items.length : assets.body?.total,
  firstAsset: assets.body?.items?.[0] ? { id: assets.body.items[0].id, name: assets.body.items[0].name, rowCount: assets.body.items[0].rowCount, status: assets.body.items[0].status, kinds: Object.keys(assets.body.items[0]) } : null,
  servicesStatus: services.status,
  mappingCtxStatus: mappingCtx.status,
  activeVersion: active.body?.definition?.version,
  activeRevision: active.body?.revision,
  activeObjects: active.body?.definition?.objectTypes?.length,
  catalogStatus: catalog.status,
  catalogObjects: Array.isArray(catalog.body?.objects) ? catalog.body.objects.length : catalog.body?.objectTypes?.length,
  partnerRows: objects.body?.rows?.length,
  partnerTotal: objects.body?.matchingCount ?? objects.body?.totalRows,
  relationsTotal: rels.body?.matchingCount ?? rels.body?.totalRows,
  appsCount: apps.body?.items?.length,
  proposalsCount: proposals.body?.items?.length,
  knowledgeCount: knowledge.body?.items?.length,
  sharedRevision: shared.body?.state?.revision,
  sharedPolicies: shared.body?.state?.policies?.map(x => ({ id: x.id, status: x.status })),
  sessionMode: authSession.body?.mode ?? authSession.body?.identity?.mode,
  configMode: authConfig.body?.mode,
};
save('discover.json', out);
console.log('\nSUMMARY', JSON.stringify(out.summary, null, 2));
