// Round9 follow-up: object revision semantics + relation detail + list statuses.
import fs from 'node:fs';
import path from 'node:path';

const GW = 'http://127.0.0.1:3103';
const H = `${GW}/metaontoos-platform`;
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const EMAIL = process.env.METAONTOOS_EMAIL || 'admin@metaontoos.com';
const PASSWORD = process.env.METAONTOOS_PASSWORD;
const OUT = path.join(import.meta.dirname, 'evidence-core9');
const results = [];

const summarize = (v, depth = 0) => {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.slice(0, 2).map((x) => summarize(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'digest' && typeof x === 'string') out[k] = x.slice(0, 16) + '…';
    else if (k === 'content' && typeof x === 'string') out[k] = `<${x.length} chars>`;
    else out[k] = summarize(x, depth + 1);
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

const OBJ = 'src_0016f11cfda56beb8e222496c5c2e257aed2372576df9eea1178560208b6ac9a';

// Q1-Q5: object detail revision semantics (only revision query is accepted).
await probe('Q1-object-detail-rev1', 'GET', `/semantic-data-api/objects/${OBJ}?revision=1`);
await probe('Q2-object-detail-rev2', 'GET', `/semantic-data-api/objects/${OBJ}?revision=2`);
await probe('Q3-object-detail-rev0', 'GET', `/semantic-data-api/objects/${OBJ}?revision=0`);
await probe('Q4-object-detail-rev-abc', 'GET', `/semantic-data-api/objects/${OBJ}?revision=abc`);
await probe('Q5-object-detail-model-plus-rev', 'GET',
  `/semantic-data-api/objects/${OBJ}?modelId=local-ontology&version=snapshot-5&revision=1`);

// Q6: relation detail unknown id.
await probe('Q6-relation-detail-unknown', 'GET', '/semantic-data-api/relations/00000000-0000-4000-8000-000000000000');

// Q7-Q8: list status distributions and archive facts.
const models = await probe('Q7-kernel-models-page1', 'GET', '/ontology-kernel-api/models?page=1&pageSize=50');
if (models.body?.items) {
  const byStatus = {};
  for (const it of models.body.items) byStatus[it.status] = (byStatus[it.status] || 0) + 1;
  results.push({ id: 'Q7b-status-distribution', status: models.status, body: { total: models.body.pagination?.total ?? models.body.items.length, byStatus } });
  console.log('statuses', JSON.stringify(byStatus));
}
const drafts = await probe('Q8-ontology-drafts', 'GET', '/ontology-api/drafts');
if (Array.isArray(drafts.body?.items)) {
  const byStatus = {};
  for (const it of drafts.body.items) byStatus[it.status] = (byStatus[it.status] || 0) + 1;
  results.push({ id: 'Q8b-draft-status-distribution', status: drafts.status, body: { count: drafts.body.items.length, byStatus } });
}

// Q9-Q10: shared settings/identity effective values for coverage.
const state = await probe('Q9-shared-state', 'GET', '/shared-api/state');
if (state.body?.state) {
  const s = state.body.state;
  results.push({ id: 'Q9b-shared-effective', status: state.status, body: {
    revision: s.revision,
    settings: s.settings, brand: s.brand, dsh: s.dsh,
    identity: s.identity ? { version: s.identity.version, effective: s.identity.effective } : null,
    resources: (s.resources || []).map((r) => ({ id: r.id, name: r.name, kind: r.kind, actions: r.actions })),
    policies: (s.policies || []).map((p) => ({ id: p.id, name: p.name, status: p.status, version: p.version, mode: p.mode, maxAmount: p.maxAmount, confirmGroup: p.confirmGroup })),
  } });
}
const reg = await probe('Q10-registration-context', 'GET', '/ontology-api/modeling/registration-context');
if (reg.body) {
  results.push({ id: 'Q10b-registration-summary', status: reg.status, body: {
    revision: reg.body.revision, modelRevision: reg.body.modelRevision, version: reg.body.version,
    source: reg.body.source, exceptions: reg.body.exceptions, sources: reg.body.sources,
    releases: (reg.body.releases || []).map((r) => ({ id: r.id, simulated: r.simulated, status: r.status, at: r.at })),
  } });
}

fs.writeFileSync(path.join(OUT, 'deep4.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(`wrote deep4.json (${results.length} results)`);
