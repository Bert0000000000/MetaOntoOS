// Round9 extra read-only coverage: kernel status/projection/catalog, semantic/knowledge/app edges.
import fs from 'node:fs';
import path from 'node:path';

const GW = 'http://127.0.0.1:3103';
const H = `${GW}/metaontoos-platform`;
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const EMAIL = process.env.METAONTOOS_EMAIL || 'admin@metaontoos.com';
const PASSWORD = process.env.METAONTOOS_PASSWORD;
const OUT = path.join(import.meta.dirname, 'evidence-core9');
const results = [];

const summarize = (v) => {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.slice(0, 2).map(summarize);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'digest' && typeof x === 'string') out[k] = x.slice(0, 16) + '…';
    else if (typeof x === 'string' && x.length > 400) out[k] = `<${x.length} chars>`;
    else out[k] = summarize(x);
  }
  return out;
};

async function call(p, init = {}, cookie = null) {
  const headers = { accept: 'application/json', 'x-metaontoos-account-match': ACCOUNT, ...(init.headers || {}) };
  if (init.body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if ((init.method || 'GET') !== 'GET') headers.origin = 'http://127.0.0.1:3103';
  const res = await fetch(H + p, { ...init, headers, redirect: 'manual' });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 300); }
  return { status: res.status, body, setCookie: res.headers.getSetCookie?.() || [] };
}

const login = await call('/auth/login', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
const cookie = login.setCookie.map((c) => c.split(';')[0]).join('; ');
if (login.status !== 200 || !cookie) { console.error('login failed', login.status); process.exit(1); }

async function probe(id, method, p, body) {
  const r = await call(p, body === undefined ? { method } : { method, body: JSON.stringify(body) }, cookie);
  results.push({ id, method, path: p, status: r.status, body: summarize(r.body) });
  console.log(`[${r.status}] ${id} ${method} ${p}`);
  return r;
}

// R1-R4: kernel read-only status endpoints.
await probe('R1-kernel-status', 'GET', '/ontology-kernel-api/status');
await probe('R2-kernel-projection', 'GET', '/ontology-kernel-api/projection');
const cat = await probe('R3-kernel-catalog', 'GET', '/ontology-kernel-api/catalog');
if (cat.body?.models) results.push({ id: 'R3b-catalog-models', status: cat.status, body: cat.body.models.map((m) => ({ modelId: m.modelId, version: m.version, digest: m.digest?.slice(0, 16), active: m.active, workspaceActive: m.workspaceActive })) });
await probe('R4-kernel-unknown-version', 'GET', '/ontology-kernel-api/models/local-ontology/versions/nope-9');
await probe('R5-kernel-models-page0', 'GET', '/ontology-kernel-api/models?page=0&pageSize=10');

// R6-R9: semantic data query edges.
await probe('R6-semantic-objects-page0', 'GET', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=0&pageSize=5');
await probe('R7-semantic-objects-pageSize0', 'GET', '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=0');
await probe('R8-semantic-object-unknown', 'GET', '/semantic-data-api/objects/does-not-exist');
await probe('R9-semantic-measures', 'GET', '/semantic-data-api/measures?modelId=local-ontology&version=snapshot-5');

// R10-R12: application capability with appId + validator edges (read-only).
await probe('R10-app-capability-with-app', 'POST', '/application-api/capability',
  { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance', appId: 'acb6ec56-66f2-461b-a041-498f579674f5' });
await probe('R11-app-proposals-list-bad-after', 'POST', '/application-api/proposals/list', { limit: 5, after: 'nope' });
await probe('R12-app-proposal-unknown', 'GET', '/application-api/proposals/00000000-0000-4000-8000-000000000000');

// R13-R16: knowledge edges.
await probe('R13-knowledge-documents-pageSize100', 'GET', '/knowledge-api/documents?page=1&pageSize=100');
await probe('R14-knowledge-search-limit51', 'POST', '/knowledge-api/search', { query: '设备', limit: 51 });
await probe('R15-knowledge-search-long-query', 'POST', '/knowledge-api/search', { query: 'x'.repeat(201) });
await probe('R16-knowledge-combined-limit21', 'POST', '/knowledge-api/combined', { query: '设备', limit: 21 });

// R17-R19: shared parameters centre behavior + evaluate amount edge.
await probe('R17-param-onto-platformName', 'GET', '/shared-api/parameters/ONTO/platformName');
await probe('R18-param-data-timezone', 'GET', '/shared-api/parameters/DATA/timezone');
await probe('R19-evaluate-amount-negative', 'POST', '/shared-api/evaluate',
  { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: -1 });

// R20: registration-context releases exact shape.
const reg = await probe('R20-registration-releases', 'GET', '/ontology-api/modeling/registration-context');
if (reg.body?.model?.releases) {
  results.push({ id: 'R20b-release-shape', status: reg.status, body: reg.body.model.releases.map((r) => ({
    version: r.version, simulated: r.simulated, status: r.status, at: r.at,
    snapshotKeys: Object.keys(r.snapshot || {}), note: r.note,
  })) });
}

fs.writeFileSync(path.join(OUT, 'deep5.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(`wrote deep5.json (${results.length} results)`);
