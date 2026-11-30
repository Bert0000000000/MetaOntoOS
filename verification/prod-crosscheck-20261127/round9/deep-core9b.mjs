import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round9';
const EVID = path.join(OUT, 'evidence-core9');
fs.mkdirSync(EVID, { recursive: true });

const results = [];
function summarise(value, depth = 0) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return { arrayLength: value.length, first: value.length ? summarise(value[0], depth + 1) : null };
  if (depth >= 3) return '{…}';
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = summarise(v, depth + 1);
  return out;
}

async function login() {
  const r = await fetch(BASE + PREFIX + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email: 'admin@metaontoos.com', password: process.env.METAONTOOS_PASSWORD }),
    redirect: 'manual',
  });
  const cookies = r.headers.getSetCookie();
  await r.text();
  return cookies.map(c => c.split(';')[0]).join('; ');
}

async function call(id, area, method, urlPath, { body, expected, note } = {}) {
  const started = Date.now();
  const init = {
    method,
    headers: {
      accept: 'application/json',
      cookie: session,
      'x-metaontoos-account-match': ACCOUNT,
      ...(method !== 'GET' ? { origin: BASE } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    redirect: 'manual',
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  let status = 0, text = '', error = null;
  try {
    const r = await fetch(BASE + PREFIX + urlPath, init);
    status = r.status;
    text = await r.text();
  } catch (e) { error = String(e && e.message || e); }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  const entry = { id, area, method, path: urlPath, status, expected: expected ?? null, ok: expected === undefined ? null : (Array.isArray(expected) ? expected.includes(status) : status === expected), durationMs: Date.now() - started, note: note ?? '', body: json ?? text.slice(0, 500), ...(error ? { error } : {}) };
  results.push(entry);
  return entry;
}

const session = await login();
const ctx = {};

// Ontology: use the workspace-active model local-ontology/snapshot-5 (34 objects, 39 relations)
await call('P1', 'ontology', 'GET', '/ontology-kernel-api/models/local-ontology/versions/snapshot-5', { expected: 200 });
const objs = await call('P2', 'ontology', 'GET', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5', { expected: 200 });
ctx.firstObj = objs.body?.items?.[0];
if (ctx.firstObj) {
  const id = ctx.firstObj.id ?? ctx.firstObj.objectId;
  ctx.objId = id;
  await call('P3', 'ontology', 'GET', `/semantic-data-api/objects/${encodeURIComponent(id)}`, { expected: 200, note: id });
  await call('P4', 'ontology', 'GET', `/semantic-data-api/objects/${encodeURIComponent(id)}?revision=6`, { expected: 200, note: 'revision=6 (active)' });
}
const rels = await call('P5', 'ontology', 'GET', '/semantic-data-api/relations?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5', { expected: 200 });
ctx.firstRel = rels.body?.items?.[0];
if (ctx.firstRel) {
  const id = ctx.firstRel.id ?? ctx.firstRel.relationId;
  ctx.relId = id;
  await call('P6', 'ontology', 'GET', `/semantic-data-api/relations/${encodeURIComponent(id)}`, { expected: 200, note: id });
}
const from = ctx.firstRel?.from ?? 'partner';
const to = ctx.firstRel?.to ?? 'work-item';
await call('P7', 'ontology', 'GET', `/semantic-data-api/paths?modelId=local-ontology&version=snapshot-5&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { expected: 200, note: `${from}->${to}` });
await call('P8', 'ontology', 'GET', '/ontology-kernel-api/models/local-ontology/versions/auto-23', { expected: 200, note: 'internal draft version from registration-context' });
await call('P9', 'ontology', 'GET', `/ontology-kernel-api/operations/${crypto.randomUUID()}`, { expected: [404, 422], note: 'unknown operation id' });
await call('P10', 'ontology', 'GET', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5&search=' + encodeURIComponent('业务伙伴'), { expected: 200 });

// Knowledge: lexical search with the token that previously returned rows
await call('K7', 'knowledge', 'POST', '/knowledge-api/search', { body: { query: '设备', limit: 5 }, expected: 200 });
await call('K8', 'knowledge', 'POST', '/knowledge-api/combined', { body: { query: '设备', limit: 5 }, expected: 200 });
await call('K9', 'knowledge', 'GET', '/knowledge-api/documents?page=1&pageSize=50', { expected: 200 });
await call('K10', 'knowledge', 'POST', '/knowledge-api/similar', { body: { query: '不存在的主题 zzqq', limit: 5 }, expected: 200, note: 'no-match semantic query' });

// Shared: confirm full shape details needed by the report
const shared = await call('S10', 'shared', 'GET', '/shared-api/state', { expected: 200 });
const state = shared.body?.state ?? {};
ctx.shared = {
  revision: state.revision,
  canManage: shared.body?.canManage,
  operatorId: shared.body?.operatorId,
  runtime: shared.body?.runtime,
  members: (state.members || []).length,
  roles: (state.roles || []).length,
  policies: (state.policies || []).map(p => ({ id: p.id, name: p.name, status: p.status, version: p.version, mode: p.effective?.mode, maxAmount: p.effective?.maxAmount, resourceId: p.effective?.resourceId })),
  groups: (state.groups || []).length,
  credentials: (state.credentials || []).map(c => ({ id: c.id, name: c.name, status: c.status, version: c.version, subjects: (c.subjectIds || []).length, resources: (c.resourceIds || []).length })),
  resources: (state.resources || []).map(r => ({ id: r.id, name: r.name, centre: r.centre, kind: r.kind })),
  dshVersion: state.dsh?.version,
  brandVersion: state.brand?.version,
  identityVersion: state.identity?.version,
  settingsVersion: state.settings?.version,
  settings: state.settings?.effective,
  historyAction: null,
};
const history = await call('S11', 'shared', 'GET', '/shared-api/history', { expected: 200 });
ctx.history = { count: (history.body || []).length, first: (history.body || [])[0] };
await call('S12', 'shared', 'POST', '/shared-api/evaluate', { body: { subjectId: 'local-operator', resourceId: 'knowledge', action: 'read' }, expected: 200 });
await call('S13', 'shared', 'POST', '/shared-api/evaluate', { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 999999 }, expected: 200, note: 'above auto threshold -> confirm or deny' });
await call('S14', 'shared', 'GET', '/shared-api/parameters/AI/platformName', { expected: [200, 422], note: 'centre key lookup' });

fs.writeFileSync(path.join(EVID, 'deep2.json'), JSON.stringify({ stamp: new Date().toISOString(), results }, null, 2));
for (const r of results) console.log(`${r.id}\t${r.area}\t${r.method} ${r.path}\t${r.status}${r.ok === false ? ' EXPECTED:' + JSON.stringify(r.expected) : ''}\t${JSON.stringify(summarise(r.body)).slice(0, 520)}`);
console.log('CTX', JSON.stringify(ctx).slice(0, 1200));
