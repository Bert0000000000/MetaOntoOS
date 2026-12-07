// Round4 reconnaissance: read-only snapshot of live contract state (no writes).
import fs from 'node:fs';

const UI = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const login = await fetch(UI + '/metaontoos-platform/auth/dev-login', { redirect: 'manual' });
const cookie = /metaontoos_session=([^;]+)/.exec(login.headers.get('set-cookie') || '')?.[1];
if (!cookie) throw new Error('dev-login failed: ' + login.status);
const auth = { cookie: 'metaontoos_session=' + cookie, authorization: `Bearer ${cfg.apiToken}`, accept: 'application/json' };

async function get(path) {
  const res = await fetch(API + path, { headers: auth });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, json, text };
}
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o?.[k]]));
function tail(arr, n = 3) { return Array.isArray(arr) ? arr.slice(-n) : arr; }

const out = {};
const session = await get('/api/auth/session');
out.session = { status: session.status, user: pick(session.json?.user, ['id', 'email', 'name']) };

const state = (await get('/api/shared/state')).json?.state;
const slimBrand = (b) => b && { platformName: b.platformName, headline: b.headline, badge: b.badge, iconSvgLen: b.iconSvg?.length, wordmarkSvgLen: b.wordmarkSvg?.length, version: b.version };
out.shared = {
  revision: state?.revision,
  history: state?.history?.length,
  brand: state?.brand && { draft: slimBrand(state.brand.draft), effective: slimBrand(state.brand.effective) },
  settings: state?.settings && pick(state.settings, ['draft', 'effective', 'version']),
  dsh: state?.dsh && { version: state.dsh.version, draft: state.dsh.draft, effective: state.dsh.effective, previous: state.dsh.previous?.version },
  members: state?.members?.length, roles: state?.roles?.length, resources: state?.resources?.length,
};

const model = (await get('/api/ontology/archive/model')).json?.model;
const objects = model?.working?.objects ?? [];
const releases = model?.releases ?? [];
out.model = {
  revision: (await get('/api/ontology/kernel/models/active')).json?.revision,
  objectCount: objects.length,
  actionCount: model?.working?.actions?.length ?? 0,
  flowCount: model?.working?.flows?.length ?? 0,
  objects: objects.map(o => ({ id: o.id, name: o.name, key: o.key, parentId: o.parentId, released: releases.filter(r => r.objectId === o.id).map(r => r.version) })),
  actions: (model?.working?.actions ?? []).map(a => pick(a, ['id', 'name', 'objectId', 'kind', 'execution'])),
  flows: (model?.working?.flows ?? []).map(f => pick(f, ['id', 'name', 'objectId'])),
  releases: releases.map(r => ({ objectId: r.objectId, version: r.version, scope: r.scope, publication: r.publication, simulated: r.simulated, deleted: r.deleted, at: r.publishedAt })),
};

const countType = async (id, mode) => {
  const res = await fetch(API + '/api/ontology/objects/query', {
    method: 'POST', headers: { ...auth, origin: UI, 'content-type': 'application/json' },
    body: JSON.stringify({ request: { objectId: id, mode, page: 1, pageSize: 1 } }),
  });
  const j = await res.json().catch(() => undefined);
  return { status: res.status, total: j?.totalRows, code: j?.code };
};
out.counts = {};
for (const o of objects) out.counts[o.id] = { draft: await countType(o.id, 'draft'), published: await countType(o.id, 'published') };

out.drafts = (await get('/api/ontology/drafts')).json;
out.kernel = {
  models: (await get('/api/ontology/kernel/models')).json,
  projection: (await get('/api/ontology/kernel/projection')).json?.projection ?? (await get('/api/ontology/kernel/projection')).json,
  registration: (await get('/api/ontology/modeling/registration-context')).json,
};

const data = {};
for (const p of ['/api/data/assets', '/api/data/operations', '/api/data/governance', '/api/data/services', '/api/data/compute/definitions', '/api/data/metrics', '/api/data/columnar', '/api/data/integration/connectors', '/api/data/integration/sources', '/api/data/integration/datasets', '/api/data/integration/runs', '/api/data/integration/schedules']) {
  const r = await get(p);
  const j = r.json;
  data[p] = { status: r.status, keys: j && Object.keys(j).slice(0, 12), count: Array.isArray(j?.items) ? j.items.length : undefined };
}
const assets = (await get('/api/data/assets')).json?.items ?? [];
data.assetSample = assets.slice(0, 3);
const services = (await get('/api/data/services')).json?.items ?? [];
data.serviceSample = services.slice(0, 3);
const connectors = (await get('/api/data/integration/connectors')).json?.items ?? [];
data.connectorSample = connectors.slice(0, 5);
const datasets = (await get('/api/data/integration/datasets')).json?.items ?? [];
data.datasetSample = datasets.slice(0, 3);
out.data = data;

const app = {};
for (const p of ['/api/application/capability']) {
  const res = await fetch(API + p, { method: 'POST', headers: { ...auth, origin: UI, 'content-type': 'application/json', 'x-metaontoos-application-ingress': 'human' }, body: JSON.stringify({}) });
  app[p] = { status: res.status, body: await res.text() };
}
app.apps = await (await fetch(API + '/api/application/apps/list', { method: 'POST', headers: { ...auth, origin: UI, 'content-type': 'application/json', 'x-metaontoos-application-ingress': 'human' }, body: '{"limit":20}' })).text();
app.proposals = await (await fetch(API + '/api/application/proposals/list', { method: 'POST', headers: { ...auth, origin: UI, 'content-type': 'application/json', 'x-metaontoos-application-ingress': 'human' }, body: '{"limit":20}' })).text();
out.application = app;

out.knowledge = { docs: (await get('/api/knowledge/documents')).json?.items?.length };
out.ai = { resources: (await get('/api/ai/resources')).json, employees: (await get('/api/ai/employees')).json?.employees?.length, runs: (await get('/api/ai/runs')).json };

for (const [k, v] of Object.entries(out)) {
  const s = JSON.stringify(v);
  console.log(`\n===== ${k} (${s.length}B) =====\n${s.slice(0, 4000)}`);
}
fs.writeFileSync(new URL('./recon.json', import.meta.url), JSON.stringify(out, null, 1));

