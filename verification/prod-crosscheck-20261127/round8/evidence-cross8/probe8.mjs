// Round8 cross-centre probe: read-only inventory before the 16 chains.
import { login, makeCaller, save, uniq, brief } from './lib.mjs';

const tag = process.env.R8_TAG || uniq('r8x');
const steps = [];
const record = (id, r, extra = {}) => { steps.push({ id, status: r.status, ms: r.ms, bytes: r.bytes, ...extra }); console.log(id, r.status, r.ms + 'ms', r.bytes, extra.note ?? ''); return r; };

const session = await login();
const call = makeCaller(session.cookie);
const state = { tag, loginStatus: session.status, loginCookie: Boolean(session.cookie), steps };
console.log('login', session.status, Boolean(session.cookie));

const models = record('kernel.models', await call('/ontology-kernel-api/models'));
const mItems = models.body?.items ?? models.body?.models ?? [];
state.models = mItems.map(m => ({ modelId: m.modelId, version: m.version, status: m.status, revision: m.revision, workspaceActive: m.workspaceActive, active: m.active }));
console.log('models', state.models.length, JSON.stringify(state.models.filter(m => m.workspaceActive)));

const assets = record('data.assets', await call('/data-api/assets'));
const aItems = assets.body?.items ?? assets.body?.assets ?? [];
state.assets = aItems.map(a => ({ assetId: a.assetId, datasetId: a.datasetId, datasetName: a.datasetName, rowCount: a.rowCount, revision: a.revision, status: a.status, updatedAt: a.updatedAt }));
console.log('assets', state.assets.length, JSON.stringify(state.assets.slice(0, 6)));

const services = record('data.services', await call('/data-api/services'));
const sItems = services.body?.items ?? services.body?.services ?? [];
state.services = sItems.map(s => ({ id: s.id, name: s.name, status: s.status, updatedAt: s.updatedAt }));
console.log('services', state.services.length);

const typeId = 'object-2e18def6-79d7-4457-891b-c91e379fd1f8';
const sem = record('semantic.zz', await call(`/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=${typeId}&page=1&pageSize=3`));
state.zz = {
  status: sem.status, dataRevision: sem.body?.dataRevision, model: sem.body?.model,
  pagination: sem.body?.pagination,
  items: (sem.body?.items ?? []).map(i => ({ objectId: i.objectId, revision: i.revision, typeId: i.typeId, values: i.values, source: i.source })),
};
console.log('zz', sem.status, 'total', state.zz.pagination?.total, 'items', state.zz.items.length, 'keys', JSON.stringify(Object.keys(state.zz.items[0] ?? {})));

const partner = record('ontology.partner.published', await call('/ontology-api/objects/query', { method: 'POST', body: { request: { objectId: 'partner', mode: 'published', pageSize: 10 } } }));
state.partnerPublished = { status: partner.status, total: partner.body?.total ?? partner.body?.pagination?.total, meta: partner.body?.metadata, items: (partner.body?.items ?? []).slice(0, 3).map(i => ({ objectId: i.objectId, revision: i.revision, source: i.source })) };
console.log('partner.published', partner.status, state.partnerPublished.total, JSON.stringify(state.partnerPublished.meta));

const knowledge = record('knowledge.documents', await call('/knowledge-api/documents'));
state.knowledge = { status: knowledge.status, total: knowledge.body?.total, items: (knowledge.body?.items ?? []).map(d => ({ id: d.id, title: d.title, chunks: d.chunkCount ?? d.chunks?.length, updatedAt: d.updatedAt })) };
console.log('knowledge', knowledge.status, state.knowledge.total, state.knowledge.items.length);

const apps = record('application.apps', await call('/application-api/apps/list', { method: 'POST', body: { limit: 20 } }));
state.apps = (apps.body?.items ?? []).map(a => ({ id: a.id, name: a.name, status: a.status, revision: a.revision, updatedAt: a.updatedAt }));
console.log('apps', apps.status, state.apps.length, JSON.stringify(state.apps.slice(0, 5)));

const proposals = record('application.proposals', await call('/application-api/proposals/list', { method: 'POST', body: { limit: 20 } }));
state.proposals = (proposals.body?.items ?? []).map(p => ({ id: p.id, status: p.status, appId: p.appId, createdAt: p.createdAt, expiresAt: p.expiresAt, eligibility: p.eligibility?.code }));
console.log('proposals', proposals.status, state.proposals.length, JSON.stringify(state.proposals.slice(0, 5)));

const shared = record('shared.state', await call('/shared-api/state'));
state.shared = { status: shared.status, keys: Object.keys(shared.body ?? {}), stateKeys: Object.keys(shared.body?.state ?? {}), runtime: shared.body?.runtime, canManage: shared.body?.canManage };
console.log('shared', shared.status, state.shared.keys.join(','), '| state', state.shared.stateKeys.join(','));
state.shared.policy = brief(JSON.stringify(shared.body?.state?.policy ?? shared.body?.state?.policies ?? null), 600);
console.log('shared.policy', state.shared.policy);

for (const [id, modelId, version] of [
  ['model.localinit', '本地初始化验收_20261026', 'v1'],
  ['model.r6f1', 'acceptance-r6-f1-20261126000349', 'v1'],
]) {
  const r = record(id, await call(`/ontology-kernel-api/models/${encodeURIComponent(modelId)}/versions/${encodeURIComponent(version)}`));
  const d = r.body?.definition;
  state[id] = r.status === 200 ? {
    status: r.status, record: { revision: r.body?.revision, status: r.body?.status, digest: r.body?.digest, size: r.bytes },
    definition: d ? { modelId: d.modelId, version: d.version, objectTypes: (d.objectTypes ?? []).map(t => ({ id: t.id, properties: (t.properties ?? []).map(p => p.id) })), relationTypes: (d.relationTypes ?? []).map(t => t.id), sectionsKeys: Object.keys(d.sections ?? {}), sourceKeys: Object.keys(d.sections?.source ?? {}), releases: (d.sections?.source?.releases ?? d.releases ?? []).length } : null,
    topLevelKeys: Object.keys(r.body ?? {}),
  } : { status: r.status, body: brief(JSON.stringify(r.body ?? r.raw), 400) };
  console.log(id, r.status, JSON.stringify(state[id].definition ?? state[id]));
}

save('probe8.json', state);
console.log('saved probe8.json');
