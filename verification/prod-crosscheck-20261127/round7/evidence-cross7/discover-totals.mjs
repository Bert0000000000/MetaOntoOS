// Round7 discovery 2: semantic object totals per type on the workspaceActive version.
import { login, makeCaller, save, API, BASE, ACCOUNT } from './lib.mjs';

const { cookie } = await login();
const call = makeCaller(cookie);
const out = { generatedAt: new Date().toISOString(), base: BASE, api: API, account: ACCOUNT, models: [], totals: [] };

const models = await call('/ontology-kernel-api/models');
const catalog = await call('/semantic-data-api/catalog');
const catModels = catalog.body?.models ?? [];
out.catalogRevision = { dataRevision: catalog.body?.dataRevision, authorizationRevision: catalog.body?.authorizationRevision };
for (const entry of catModels) {
  out.models.push({
    modelId: entry.model?.modelId, version: entry.model?.version, digest: entry.model?.digest,
    active: entry.active, activeInModel: entry.activeInModel, workspaceActive: entry.workspaceActive,
    objectTypes: (entry.objectTypes ?? []).length, relationTypes: (entry.relationTypes ?? []).length,
  });
}
save('discover-catalog.json', out);

const active = catModels.find(m => m.model?.modelId === 'local-ontology' && m.workspaceActive === true);
if (!active) throw new Error('no workspaceActive local-ontology model');
out.workspaceActive = { version: active.model.version, digest: active.model.digest, objectTypes: active.objectTypes.length };

const totals = [];
for (const t of active.objectTypes) {
  const typeId = t.id;
  const r = await call(`/semantic-data-api/objects?modelId=local-ontology&version=${encodeURIComponent(active.model.version)}&typeId=${encodeURIComponent(typeId)}&page=1&pageSize=1`);
  totals.push({ typeId, name: t.name, status: r.status, total: r.body?.pagination?.total ?? null, code: r.body?.code ?? null });
}
out.totals = totals;
save('discover-totals.json', out);
console.log(JSON.stringify({ workspaceActive: out.workspaceActive, totals: totals.filter(t => (t.total ?? 0) > 0).sort((a, b) => (b.total ?? 0) - (a.total ?? 0)) }, null, 1));
