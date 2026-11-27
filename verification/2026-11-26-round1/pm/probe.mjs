import fs from 'node:fs';
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const base = 'http://127.0.0.1:3104';
const login = await fetch('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', {redirect: 'manual'});
const cookie = (login.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ');
async function call(path, init = {}) {
  const res = await fetch(base + path, {...init, headers: {Authorization: 'Bearer ' + cfg.apiToken, Origin: 'http://127.0.0.1:3103', Accept: 'application/json', Cookie: cookie, ...(init.body ? {'Content-Type': 'application/json'} : {})}});
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text.slice(0, 300); }
  return {status: res.status, body};
}
const out = {generatedAt: new Date().toISOString()};
const active = await call('/api/ontology/kernel/models/active');
const d = active.body.definition ?? {}, w = d.sections?.source?.working ?? {};
out.activeModel = {
  status: active.status, revision: active.body.revision, modelId: d.modelId, version: d.version,
  objectTypes: (d.objectTypes ?? []).length, relationTypes: (d.relationTypes ?? []).length,
  properties: (d.objectTypes ?? []).reduce((n, o) => n + (o.properties ?? []).length, 0),
  requiredProperties: (d.objectTypes ?? []).reduce((n, o) => n + (o.properties ?? []).filter(p => p.required).length, 0),
  objectsWithParent: (d.objectTypes ?? []).filter(o => o.parentId).length,
  propertyKinds: [...new Set((d.objectTypes ?? []).flatMap(o => (o.properties ?? []).map(p => p.kind)))],
  actions: (w.actions ?? []).length, flows: (w.flows ?? []).length, bindings: (w.bindings ?? []).length,
  rules: (w.rules ?? []).length, identityRules: (w.identityRules ?? []).length, valueRules: (w.valueRules ?? []).length, measures: (w.measures ?? []).length,
  semanticsItems: (d.sections?.source?.semantics?.items ?? []).length,
  releases: (d.sections?.releases ?? []).length, sourceReleases: (d.sections?.source?.releases ?? []).length,
  formalReleases: (d.sections?.releases ?? []).filter(r => r.publication === 'formal').length,
  simulatedReleases: (d.sections?.releases ?? []).filter(r => r.publication === 'simulated').length,
  sourceCatalog: (d.sections?.source?.sources ?? []).length,
  sectionKeys: Object.keys(d.sections ?? {}), workingKeys: Object.keys(w),
};
const status = await call('/api/data/semantic/status');
out.status = {status: status.status, body: status.body};
const catalog = await call('/api/data/semantic/catalog');
out.catalog = {status: catalog.status, engine: catalog.body.engine, dataRevision: catalog.body.dataRevision, models: (catalog.body.models ?? []).map(m => ({model: m.model, active: m.active, workspaceActive: m.workspaceActive, objectTypes: (m.objectTypes ?? []).length, relationTypes: (m.relationTypes ?? []).length, zeroPropTypes: (m.objectTypes ?? []).filter(o => o.propertyCount === 0).length}))};
const objs = await call('/api/data/semantic/objects?modelId=local-ontology&version=23.1&typeId=partner&pageSize=5');
out.objects = {status: objs.status, total: objs.body?.pagination?.total, itemCount: (objs.body?.items ?? []).length, keys: (objs.body?.items ?? [])[0] ? Object.keys((objs.body.items ?? [])[0]) : [], sample: (objs.body?.items ?? []).slice(0, 1)};
const rels = await call('/api/data/semantic/relations?modelId=local-ontology&version=23.1&pageSize=5');
out.relations = {status: rels.status, total: rels.body?.pagination?.total, itemCount: (rels.body?.items ?? []).length};
const missingVersion = await call('/api/ontology/kernel/models/local-ontology/versions/no-such-version');
out.missingVersion = {status: missingVersion.status, body: missingVersion.body};
const missingObject = await call('/api/data/semantic/objects/does-not-exist');
out.missingObject = {status: missingObject.status, body: missingObject.body};
const badCatalogQuery = await call('/api/data/semantic/catalog?pageSize=5');
out.badCatalogQuery = {status: badCatalogQuery.status, body: badCatalogQuery.body};
fs.writeFileSync('probe-result.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
