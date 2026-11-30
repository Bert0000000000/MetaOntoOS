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
function redact(value) {
  return value;
}

async function login() {
  const email = 'admin@metaontoos.com';
  const password = process.env.METAONTOOS_PASSWORD;
  if (!password) throw new Error('METAONTOOS_PASSWORD missing');
  const r = await fetch(BASE + PREFIX + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email, password }),
    redirect: 'manual',
  });
  const cookies = r.headers.getSetCookie();
  const text = await r.text();
  const cookie = cookies.map(c => c.split(';')[0]).join('; ');
  return { status: r.status, cookie, body: text.slice(0, 300) };
}

async function call(id, area, method, urlPath, { body, headers, expected, note } = {}) {
  const started = Date.now();
  const init = {
    method,
    headers: {
      accept: 'application/json',
      cookie: session.cookie,
      'x-metaontoos-account-match': ACCOUNT,
      ...(method !== 'GET' ? { origin: BASE } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(headers || {}),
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
  const entry = {
    id, area, method, path: urlPath,
    status, expected: expected ?? null,
    ok: expected === undefined ? null : (Array.isArray(expected) ? expected.includes(status) : status === expected),
    durationMs: Date.now() - started,
    note: note ?? '',
    body: json ?? text.slice(0, 500),
    ...(error ? { error } : {}),
  };
  results.push(entry);
  return entry;
}

const session = await login();
const head = 'ede4f620';
const stamp = new Date().toISOString();

const ctx = {};
async function step(name, fn) {
  try { await fn(); } catch (e) { results.push({ id: name, area: 'harness', error: String(e && e.message || e), status: 0 }); }
}

// ---------- Home / workbench ----------
await step('H1', async () => { ctx.runtime = await call('H1', 'home', 'GET', '/dsh-runtime', { expected: 200 }); });
await step('H2', async () => { ctx.version = await call('H2', 'home', 'GET', '/dsh-version', { expected: 200 }); });
await step('H3', async () => { ctx.config = await call('H3', 'home', 'GET', '/config', { expected: 200 }); });
await step('H4', async () => { ctx.reg = await call('H4', 'home', 'GET', '/ontology-api/modeling/registration-context', { expected: 200 }); });
await step('H5', async () => { ctx.active = await call('H5', 'ontology', 'GET', '/ontology-kernel-api/models/active', { expected: 200 }); });

// ---------- Ontology ----------
await step('O1', async () => {
  ctx.models = await call('O1', 'ontology', 'GET', '/ontology-kernel-api/models?page=1&pageSize=50', { expected: 200 });
  const items = ctx.models.body?.items ?? [];
  ctx.modelItems = items;
});
await step('O2', async () => {
  const activeModel = ctx.active.body?.definition?.modelId ?? 'local-ontology';
  const activeVersion = ctx.active.body?.definition?.version ?? 'snapshot-5';
  ctx.detailActive = await call('O2', 'ontology', 'GET', `/ontology-kernel-api/models/${activeModel}/versions/${activeVersion}`, { expected: 200, note: `active=${activeModel}/${activeVersion}` });
});
await step('O3', async () => {
  const draft = (ctx.modelItems || []).find(x => x.status === 'draft');
  if (!draft) { results.push({ id: 'O3', area: 'ontology', status: 0, error: 'no draft model in list' }); return; }
  ctx.detailDraft = await call('O3', 'ontology', 'GET', `/ontology-kernel-api/models/${draft.modelId}/versions/${draft.version}`, { expected: 200, note: `draft=${draft.modelId}/${draft.version}` });
});
await step('O4', async () => {
  ctx.detailMissing = await call('O4', 'ontology', 'GET', '/ontology-kernel-api/models/unknown-model/versions/1', { expected: [404, 422], note: 'missing model' });
});
await step('O5', async () => { ctx.catalog = await call('O5', 'ontology', 'GET', '/semantic-data-api/catalog', { expected: 200 }); });
await step('O6', async () => {
  const model = (ctx.catalog.body?.models || []).find(m => m.active) || (ctx.catalog.body?.models || [])[0];
  ctx.catalogActive = model;
  if (!model) { results.push({ id: 'O6', area: 'ontology', status: 0, error: 'no catalog model' }); return; }
  const { modelId, version } = model.model;
  ctx.objPage = await call('O6', 'ontology', 'GET', `/semantic-data-api/objects?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&page=1&pageSize=5`, { expected: 200, note: `${modelId}/${version}` });
});
await step('O7', async () => {
  const item = ctx.objPage?.body?.items?.[0];
  if (!item) { results.push({ id: 'O7', area: 'ontology', status: 0, error: 'no object row' }); return; }
  const id = item.id ?? item.objectId;
  ctx.objId = id;
  ctx.objDetail = await call('O7', 'ontology', 'GET', `/semantic-data-api/objects/${encodeURIComponent(id)}`, { expected: 200, note: id });
});
await step('O8', async () => {
  const model = ctx.catalogActive;
  const { modelId, version } = model.model;
  ctx.relPage = await call('O8', 'ontology', 'GET', `/semantic-data-api/relations?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&page=1&pageSize=5`, { expected: 200 });
});
await step('O9', async () => {
  const item = ctx.relPage?.body?.items?.[0];
  if (!item) { results.push({ id: 'O9', area: 'ontology', status: 0, error: 'no relation row' }); return; }
  const id = item.id ?? item.relationId;
  ctx.relId = id;
  ctx.relDetail = await call('O9', 'ontology', 'GET', `/semantic-data-api/relations/${encodeURIComponent(id)}`, { expected: 200, note: id });
});
await step('O10', async () => {
  const item = ctx.relPage?.body?.items?.[0];
  const from = item?.from ?? 'partner', to = item?.to ?? 'work-item';
  const model = ctx.catalogActive;
  const { modelId, version } = model.model;
  ctx.paths = await call('O10', 'ontology', 'GET', `/semantic-data-api/paths?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { expected: 200, note: `${from}->${to}` });
});
await step('O11', async () => {
  ctx.objNoModel = await call('O11', 'ontology', 'GET', '/semantic-data-api/objects?page=1&pageSize=5', { expected: 400, note: 'missing modelId must be rejected' });
});
await step('O12', async () => {
  ctx.drafts = await call('O12', 'ontology', 'GET', '/ontology-api/drafts', { expected: 200 });
});
await step('O13', async () => { ctx.archive = await call('O13', 'ontology', 'GET', '/ontology-api/archive/model', { expected: 200 }); });
await step('O14', async () => { ctx.legacy = await call('O14', 'ontology', 'GET', '/ontology-api/model', { expected: 410, note: 'retired legacy read' }); });

// ---------- Application ----------
await step('A1', async () => {
  ctx.apps = await call('A1', 'application', 'POST', '/application-api/apps/list', { body: { limit: 20 }, expected: 200 });
  ctx.app = (ctx.apps.body?.items || [])[0];
});
await step('A2', async () => {
  if (!ctx.app) { results.push({ id: 'A2', area: 'application', status: 0, error: 'no app' }); return; }
  ctx.appDetail = await call('A2', 'application', 'GET', `/application-api/apps/${ctx.app.id}`, { expected: 200 });
});
await step('A3', async () => {
  ctx.proposals = await call('A3', 'application', 'POST', '/application-api/proposals/list', { body: { limit: 20 }, expected: 200 });
  const items = ctx.proposals.body?.items || [];
  ctx.pending = items.find(x => x.status === 'pending');
  ctx.succeeded = items.find(x => x.status === 'succeeded');
  ctx.proposalStats = items.reduce((acc, x) => { acc[x.status] = (acc[x.status] || 0) + 1; return acc; }, {});
});
await step('A4', async () => {
  if (!ctx.pending) { results.push({ id: 'A4', area: 'application', status: 0, error: 'no pending proposal' }); return; }
  ctx.pendingDetail = await call('A4', 'application', 'GET', `/application-api/proposals/${ctx.pending.id}`, { expected: 200 });
});
await step('A5', async () => {
  const sel = ctx.pending?.selection || ctx.succeeded?.selection || { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
  ctx.capability = await call('A5', 'application', 'POST', '/application-api/capability', { body: { ...sel, ...(ctx.app ? { appId: ctx.app.id } : {}) }, expected: [200, 422], note: JSON.stringify(sel) });
});
await step('A6', async () => {
  if (!ctx.pending) { results.push({ id: 'A6', area: 'application', status: 0, error: 'no pending proposal' }); return; }
  ctx.executeWrong = await call('A6', 'application', 'POST', `/application-api/proposals/${ctx.pending.id}/execute`, {
    body: { digest: '0'.repeat(64), revision: ctx.pending.revision, idempotencyKey: crypto.randomUUID() },
    expected: [409], note: 'unconfirmed proposal must reject before any write',
  });
});
await step('A7', async () => {
  if (!ctx.pending) { results.push({ id: 'A7', area: 'application', status: 0, error: 'no pending proposal' }); return; }
  ctx.compensateWrong = await call('A7', 'application', 'POST', `/application-api/proposals/${ctx.pending.id}/compensate`, {
    body: { digest: '0'.repeat(64), revision: ctx.pending.revision, idempotencyKey: crypto.randomUUID() },
    expected: [409], note: 'non-succeeded proposal must not compensate',
  });
});
await step('A8', async () => { ctx.appMissing = await call('A8', 'application', 'GET', `/application-api/apps/${crypto.randomUUID()}`, { expected: 404 }); });
await step('A9', async () => { ctx.propMissing = await call('A9', 'application', 'GET', `/application-api/proposals/${crypto.randomUUID()}`, { expected: 404 }); });
await step('A10', async () => { ctx.appsBad = await call('A10', 'application', 'POST', '/application-api/apps/list', { body: { limit: 0 }, expected: 422 }); });
await step('A11', async () => { ctx.capBad = await call('A11', 'application', 'POST', '/application-api/capability', { body: {}, expected: 422 }); });
await step('A12', async () => { ctx.appQuery = await call('A12', 'application', 'GET', `/application-api/apps/${ctx.app?.id ?? crypto.randomUUID()}?x=1`, { expected: 400, note: 'query strings rejected by contract' }); });

// ---------- Shared ----------
await step('S1', async () => { ctx.shared = await call('S1', 'shared', 'GET', '/shared-api/state', { expected: 200 }); });
await step('S2', async () => { ctx.history = await call('S2', 'shared', 'GET', '/shared-api/history', { expected: 200 }); });
await step('S3', async () => { ctx.historyLimit = await call('S3', 'shared', 'GET', '/shared-api/history?limit=5', { expected: [200, 400], note: 'host has no query allowlist; backend supports limit' }); });
await step('S4', async () => { ctx.param = await call('S4', 'shared', 'GET', '/shared-api/parameters/SHARED/platformName', { expected: 200 }); });
await step('S5', async () => { ctx.paramBad = await call('S5', 'shared', 'GET', '/shared-api/parameters/SHARED/nope', { expected: [400, 422] }); });
await step('S6', async () => { ctx.evalShared = await call('S6', 'shared', 'POST', '/shared-api/evaluate', { body: { subjectId: 'local-operator', resourceId: 'shared', action: 'read' }, expected: 200 }); });
await step('S7', async () => { ctx.evalWrite = await call('S7', 'shared', 'POST', '/shared-api/evaluate', { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 0 }, expected: 200, note: 'execution policy read-only evaluation' }); });
await step('S8', async () => { ctx.evalUnknown = await call('S8', 'shared', 'POST', '/shared-api/evaluate', { body: { subjectId: 'local-operator', resourceId: 'nope', action: 'read' }, expected: 200, note: 'expect decision=deny' }); });
await step('S9', async () => {
  const cred = ctx.shared.body?.state?.credentials?.[0];
  if (!cred) { results.push({ id: 'S9', area: 'shared', status: 0, error: 'no credential reference' }); return; }
  const subjectId = cred.subjectIds?.[0] ?? 'local-operator';
  const resourceId = cred.resourceIds?.[0] ?? 'ai';
  ctx.credCheck = await call('S9', 'shared', 'POST', '/shared-api/credentials/check', { body: { id: cred.id, subjectId, resourceId }, expected: 200, note: 'reference validity only' });
});

// ---------- Knowledge ----------
await step('K1', async () => { ctx.kDocs = await call('K1', 'knowledge', 'GET', '/knowledge-api/documents?page=1&pageSize=5', { expected: 200 }); });
await step('K2', async () => { ctx.kSearch = await call('K2', 'knowledge', 'POST', '/knowledge-api/search', { body: { query: '合作伙伴', limit: 5 }, expected: 200 }); });
await step('K3', async () => { ctx.kCombined = await call('K3', 'knowledge', 'POST', '/knowledge-api/combined', { body: { query: '合作伙伴', limit: 5 }, expected: 200 }); });
await step('K4', async () => { ctx.kSimilar = await call('K4', 'knowledge', 'POST', '/knowledge-api/similar', { body: { query: '合作伙伴', limit: 5 }, expected: [200, 422], note: '422 only when embedding unconfigured' }); });
await step('K5', async () => { ctx.kSearchBad = await call('K5', 'knowledge', 'POST', '/knowledge-api/search', { body: { query: '', limit: 5 }, expected: 422 }); });
await step('K6', async () => { ctx.kDocsBad = await call('K6', 'knowledge', 'GET', '/knowledge-api/documents?page=1&pageSize=0', { expected: 400 }); });

// ---------- AI ----------
await step('AI1', async () => { ctx.aiResources = await call('AI1', 'ai', 'GET', '/ai-api/resources', { expected: 200 }); });
await step('AI2', async () => { ctx.aiEmployees = await call('AI2', 'ai', 'GET', '/ai-api/employees', { expected: 200 }); ctx.employee = (ctx.aiEmployees.body?.employees || [])[0]; });
await step('AI3', async () => { ctx.aiCreds = await call('AI3', 'ai', 'GET', '/ai-api/model-credentials', { expected: 200 }); });
await step('AI4', async () => { ctx.aiRuns = await call('AI4', 'ai', 'GET', '/ai-api/runs?limit=5', { expected: 200 }); });
await step('AI5', async () => { ctx.aiResourceMissing = await call('AI5', 'ai', 'GET', `/ai-api/resources/${crypto.randomUUID()}`, { expected: 404 }); });
await step('AI6', async () => { ctx.aiCallMissing = await call('AI6', 'ai', 'GET', `/ai-api/model-calls/${crypto.randomUUID()}`, { expected: 404 }); });
await step('AI7', async () => {
  if (!ctx.employee) { results.push({ id: 'AI7', area: 'ai', status: 0, error: 'no employee' }); return; }
  ctx.employeeVersion = await call('AI7', 'ai', 'GET', `/ai-api/employees/${ctx.employee.id}/versions/${ctx.employee.publishedVersion ?? 1}`, { expected: [200, 404] });
});

const redacted = results.map(r => ({ ...r, body: redact(r.body) }));
const payload = { head, stamp, login: { status: session.status }, results: redacted };
fs.writeFileSync(path.join(EVID, 'deep.json'), JSON.stringify(payload, null, 2));

for (const r of results) {
  const s = r.body === undefined ? '' : JSON.stringify(summarise(r.body)).slice(0, 500);
  console.log(`${r.id}\t${r.area}\t${r.method} ${r.path}\t${r.status}${r.ok === false ? ' EXPECTED:' + JSON.stringify(r.expected) : ''}\t${s}`);
}
console.log('LOGIN', session.status, 'saved', path.join(EVID, 'deep.json'));
