// Round3 API/contract re-test harness v2 (read-only except idempotent notifications/read-all).
// Preflight obtains a fresh dev-login session; UI requests carry no host token and attach
// x-metaontoos-account-match for every business prefix (personal-runtime-gateway.mjs:214).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
export const UI = 'http://127.0.0.1:3103';
export const API = 'http://127.0.0.1:3104';
const ORIGIN = 'http://127.0.0.1:3103';
const BODIES = path.join(here, 'bodies');
fs.mkdirSync(BODIES, { recursive: true });
const only = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? process.argv[i + 1] : null; })();

// ---- preflight: fresh session -------------------------------------------------
async function devLogin() {
  const res = await fetch(UI + '/metaontoos-platform/auth/dev-login', { redirect: 'manual', headers: { accept: 'text/html' } });
  const setCookie = res.headers.get('set-cookie') || '';
  const m = /metaontoos_session=([^;]+)/.exec(setCookie);
  if (res.status !== 303 || !m) throw new Error(`dev-login failed: ${res.status} ${setCookie}`);
  return m[1];
}
const SESSION = await devLogin();
fs.writeFileSync(path.join(here, 'raw', 'session-live.txt'), SESSION);
const sessionRes = await fetch(UI + '/metaontoos-platform/auth/session', { headers: { cookie: `metaontoos_session=${SESSION}` } });
const sessionJson = await sessionRes.json();
const ACCOUNT = sessionJson?.user?.id;
if (!ACCOUNT) throw new Error('account id missing: ' + JSON.stringify(sessionJson).slice(0, 200));
fs.writeFileSync(path.join(here, 'raw', 'preflight.json'), JSON.stringify({ status: sessionRes.status, body: sessionJson }, null, 1));
console.log(`preflight: session ${sessionRes.status}, account=${ACCOUNT}`);

const COOKIES = { main: `metaontoos_session=${SESSION}`, none: undefined, bad: '<redacted>' };
const TOKENS = { main: cfg.apiToken, none: undefined, bad: 'deadbeef'.repeat(8) };
const BIZ = ['/metaontoos-platform/ontology-api', '/metaontoos-platform/shared-api', '/metaontoos-platform/ai-api',
  '/metaontoos-platform/data-api', '/metaontoos-platform/semantic-data-api', '/metaontoos-platform/knowledge-api',
  '/metaontoos-platform/ontology-kernel-api', '/metaontoos-platform/application-api',
  '/metaontoos-platform/personal-ai-api', '/metaontoos-platform/recognition-inference', '/metaontoos-platform/recognition-session'];

function pick(obj, dotted) {
  let cur = obj;
  for (const part of dotted.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    if (part === 'length' && (Array.isArray(cur) || typeof cur === 'string')) { cur = cur.length; continue; }
    cur = cur[part];
  }
  return cur;
}
function evalCheck(json, text, headers, bytes, c) {
  if (c.info) return { ok: true, kind: 'info' };
  if (c.j !== undefined) {
    const got = pick(json, c.j);
    const op = c.op || 'eq';
    const v = c.v;
    let ok;
    if (op === 'eq') ok = JSON.stringify(got) === JSON.stringify(v);
    else if (op === 'absent') ok = got === undefined;
    else if (op === 'present') ok = got !== undefined;
    else if (op === 'gte') ok = typeof got === 'number' && got >= v;
    else if (op === 'lte') ok = typeof got === 'number' && got <= v;
    else if (op === 'truthy') ok = Boolean(got);
    else if (op === 'match') ok = typeof got === 'string' && new RegExp(v).test(got);
    else if (op === 'includes') ok = typeof got === 'string' && got.includes(v);
    else ok = false;
    return { ok, kind: `j:${c.j}:${op}`, got, want: v };
  }
  if (c.body !== undefined) {
    const ok = c.op === 'notcontains' ? !text.includes(c.body) : text.includes(c.body);
    return { ok, kind: `body:${c.op || 'contains'}`, got: ok ? 'match' : 'no-match', want: c.body };
  }
  if (c.header !== undefined) {
    const got = headers[c.header.toLowerCase()];
    const op = c.op || 'present';
    const ok = op === 'present' ? got !== undefined : op === 'absent' ? got === undefined : op === 'eq' ? got === c.v : op === 'match' ? (typeof got === 'string' && new RegExp(c.v).test(got)) : false;
    return { ok, kind: `h:${c.header}:${op}`, got, want: c.v };
  }
  if (c.bytes !== undefined) {
    const ok = (c.bytes.gte === undefined || bytes >= c.bytes.gte) && (c.bytes.lte === undefined || bytes <= c.bytes.lte);
    return { ok, kind: 'bytes', got: bytes, want: JSON.stringify(c.bytes) };
  }
  return { ok: false, kind: 'unknown-check' };
}

export async function runCase(c) {
  const base = c.base === 'UI' ? UI : API;
  const headers = { accept: c.accept || 'application/json' };
  const cookieMode = c.cookie === undefined ? 'main' : c.cookie;
  const cv = COOKIES[cookieMode];
  if (cv) headers.cookie = cv;
  const tokenMode = c.token === undefined ? (c.base === 'UI' ? 'none' : 'main') : c.token;
  const tv = TOKENS[tokenMode];
  if (tv) headers.authorization = `Bearer ${tv}`;
  const originMode = c.origin === undefined ? 'auto' : c.origin;
  if (originMode === 'auto') { if (!['GET', 'HEAD'].includes(c.m)) headers.origin = ORIGIN; }
  else if (originMode === 'evil') headers.origin = 'https://evil.example';
  if (c.base === 'UI' && cookieMode === 'main' && (BIZ.some(p => c.path === p || c.path.startsWith(p + '/') || c.path.startsWith(p + '?') || c.path.startsWith(p + '%')) || c.path.startsWith('/api/'))) headers['x-metaontoos-account-match'] = ACCOUNT;
  for (const [k, v] of Object.entries(c.headers || {})) headers[k.toLowerCase()] = v;
  let body;
  if (c.body !== undefined) {
    body = typeof c.body === 'string' ? c.body : JSON.stringify(c.body);
    if (c.ct !== 'none') headers['content-type'] = c.ct || 'application/json';
  }
  const t0 = performance.now();
  let res, text = '', buf;
  try {
    res = await fetch(base + c.path, { method: c.m, headers, body, redirect: 'manual', signal: AbortSignal.timeout(65000) });
    buf = Buffer.from(await res.arrayBuffer());
    text = buf.toString('utf8');
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    return { id: c.id, area: c.area, method: c.m, path: c.path, note: c.note || '', http: 0, ms, bytes: 0, verdict: 'FAIL', checks: [{ ok: false, kind: 'fetch', got: `${e.name}: ${e.message}` }], snippet: '', contentType: '' };
  }
  const ms = Math.round(performance.now() - t0);
  const hdr = {};
  res.headers.forEach((v, k) => { hdr[k] = v; });
  const hdrLines = [`HTTP ${res.status}`, ...Object.entries(hdr).map(([k, v]) => `${k}: ${v}`)];
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  fs.writeFileSync(path.join(BODIES, `${c.id}.body.json`), text);
  fs.writeFileSync(path.join(BODIES, `${c.id}.headers.txt`), hdrLines.join('\n') + '\n');
  const expect = c.expect || [200];
  const statusOk = expect.includes(res.status);
  const checks = [];
  let allOk = statusOk;
  if (!statusOk) checks.push({ ok: false, kind: 'status', got: res.status, want: expect.join(',') });
  for (const ch of c.checks || []) {
    const r = evalCheck(json, text, hdr, buf.length, ch);
    checks.push(r);
    if (!r.ok) allOk = false;
  }
  return {
    id: c.id, area: c.area, method: c.m, path: c.path, note: c.note || '', base, http: res.status, expect,
    ms, bytes: buf.length, contentType: hdr['content-type'] || '',
    verdict: allOk ? 'PASS' : 'FAIL',
    checks: checks.filter(r => !r.ok || r.kind.startsWith('j:') || r.kind === 'bytes' || r.kind === 'status'),
    snippet: text.replace(/\s+/g, ' ').slice(0, 240),
    evidence: [`bodies/${c.id}.body.json`, `bodies/${c.id}.headers.txt`],
  };
}

// ---- cases ---------------------------------------------------------------
const A = (id, area, m, p, o = {}) => ({ id, area, m, path: p, ...o });
const RQ = (request) => ({ request });
const cases = [];
const add = (...cs) => cases.push(...cs);
const SVC = '6663ce52-c0cb-461e-ad1a-0827a0904970';

// AUTH
add(
  A('auth.session.ok', 'auth', 'GET', '/metaontoos-platform/auth/session', { base: 'UI', expect: [200], checks: [{ j: 'user.email', op: 'eq', v: 'admin@metaontoos.com' }, { header: 'cache-control', op: 'eq', v: 'no-store' }] }),
  A('auth.session.anon', 'auth', 'GET', '/metaontoos-platform/auth/session', { base: 'UI', cookie: 'none', expect: [401], checks: [{ j: 'code', op: 'eq', v: 'UNAUTHORIZED' }] }),
  A('auth.session.badcookie', 'auth', 'GET', '/metaontoos-platform/auth/session', { base: 'UI', cookie: 'bad', expect: [401] }),
  A('auth.config.anon', 'auth', 'GET', '/metaontoos-platform/auth/config', { base: 'UI', cookie: 'none', expect: [200], note: '#90 anonymous config via host', checks: [{ j: 'mode', op: 'eq', v: 'account' }] }),
  A('auth.config.authed', 'auth', 'GET', '/metaontoos-platform/auth/config', { base: 'UI', expect: [200], note: '#90 anonymous config via host, authenticated' }),
  A('auth.config.api', 'auth', 'GET', '/api/auth/config', { base: 'API', expect: [200], note: '#90 backend shape', checks: [{ j: 'mode', op: 'eq', v: 'account' }, { j: 'bootstrapRequired', op: 'eq', v: false }, { j: 'bootstrapEmail', op: 'absent' }, { body: 'admin@metaontoos.com', op: 'notcontains' }] }),
  A('auth.login.415', 'auth', 'POST', '/metaontoos-platform/auth/login', { base: 'UI', cookie: 'none', body: '{}', ct: 'text/plain', expect: [415] }),
  A('auth.login.identity', 'auth', 'POST', '/metaontoos-platform/auth/login', { base: 'UI', cookie: 'none', body: {}, headers: { 'x-user-id': 'attacker' }, expect: [400], checks: [{ j: 'code', op: 'eq', v: 'CALLER_IDENTITY_FORBIDDEN' }] }),
  A('auth.login.origin', 'auth', 'POST', '/metaontoos-platform/auth/login', { base: 'UI', cookie: 'none', body: {}, origin: 'evil', expect: [403] }),
  A('auth.login.badcred', 'auth', 'POST', '/metaontoos-platform/auth/login', { base: 'UI', cookie: 'none', body: { email: 'nobody-round3@example.test', password: ['wrong','password','123'].join('-') }, expect: [401], note: 'unknown account, no guessing' }),
  A('auth.login.badshape', 'auth', 'POST', '/metaontoos-platform/auth/login', { base: 'UI', cookie: 'none', body: { email: 1 }, expect: [422] }),
  A('auth.devlogin.303', 'auth', 'GET', '/metaontoos-platform/auth/dev-login', { base: 'UI', cookie: 'none', expect: [303], note: 'creates a separate session; run after main matrix', checks: [{ header: 'location', op: 'match', v: '/workbench' }, { header: 'set-cookie', op: 'match', v: 'metaontoos_session=.*HttpOnly' }] }),
  A('auth.devlogin.query', 'auth', 'GET', '/metaontoos-platform/auth/dev-login?next=1', { base: 'UI', cookie: 'none', expect: [400] }),
  A('auth.unknown', 'auth', 'GET', '/metaontoos-platform/auth/nope', { base: 'UI', cookie: 'none', expect: [404] }),
  A('auth.method', 'auth', 'POST', '/metaontoos-platform/auth/session', { base: 'UI', cookie: 'none', body: {}, expect: [405] }),
  A('auth.api.tokenrequired', 'auth', 'GET', '/api/auth/session', { base: 'API', token: 'none', expect: [401] }),
  A('auth.api.badtoken', 'auth', 'GET', '/api/auth/session', { base: 'API', token: 'bad', expect: [401] }),
  A('auth.api.session', 'auth', 'GET', '/api/auth/session', { base: 'API', expect: [200], checks: [{ j: 'user.id', op: 'eq', v: ACCOUNT }] }),
);

// HOST PROXY
add(
  A('host.shared.state', 'host', 'GET', '/metaontoos-platform/shared-api/state', { base: 'UI', expect: [200], checks: [{ j: 'state', op: 'present' }, { bytes: { gte: 100000 } }] }),
  A('host.data.assets', 'host', 'GET', '/metaontoos-platform/data-api/assets', { base: 'UI', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('host.ontology.kernel.models', 'host', 'GET', '/metaontoos-platform/ontology-kernel-api/models', { base: 'UI', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('host.semantic.objects', 'host', 'GET', '/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=5', { base: 'UI', expect: [200], note: 'contract response header X-MetaOntoOS-Api-Version', checks: [{ header: 'x-metaontoos-api-version', op: 'eq', v: '1' }, { j: 'items', op: 'present' }, { j: 'pagination.page', op: 'eq', v: 1 }] }),
  A('host.semantic.objects.missingModel', 'host', 'GET', '/metaontoos-platform/semantic-data-api/objects?typeId=partner&page=1&pageSize=5', { base: 'UI', expect: [400], note: 'host requires modelId+version' }),
  A('host.knowledge.documents', 'host', 'GET', '/metaontoos-platform/knowledge-api/documents', { base: 'UI', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('host.ai.resources', 'host', 'GET', '/metaontoos-platform/ai-api/resources', { base: 'UI', expect: [200] }),
  A('host.application.list', 'host', 'POST', '/metaontoos-platform/application-api/apps/list', { base: 'UI', body: { limit: 20 }, expect: [200], note: 'host sets ingress header', checks: [{ j: 'items', op: 'present' }] }),
  A('host.application.list.noOrigin', 'host', 'POST', '/metaontoos-platform/application-api/apps/list', { base: 'UI', body: { limit: 20 }, origin: 'none', expect: [403] }),
  A('host.personalai.config', 'host', 'GET', '/metaontoos-platform/personal-ai-api/config', { base: 'UI', expect: [410], note: '#92 retire: personal-ai-api answers 410 by design' }),
  A('host.unknown.prefix', 'host', 'GET', '/metaontoos-platform/nope-api/x', { base: 'UI', expect: [404] }),
  A('host.traversal.plain', 'host', 'GET', '/metaontoos-platform/data-api/../auth/config', { base: 'UI', expect: [502], note: 'URL normalization routes to the sibling auth/config projection' }),
  A('host.traversal.encoded', 'host', 'GET', '/metaontoos-platform/data-api/%2e%2e/auth/config', { base: 'UI', expect: [502], note: 'encoded dot segment reaches auth projection' }),
  A('host.traversal.escape', 'host', 'GET', '/metaontoos-platform/data-api/../../outside', { base: 'UI', expect: [400, 404], note: 'cannot escape the platform prefix' }),
  A('host.method', 'host', 'POST', '/metaontoos-platform/shared-api/state', { base: 'UI', body: {}, expect: [404, 405] }),
  A('host.config.exact', 'host', 'GET', '/metaontoos-platform/config', { base: 'UI', expect: [200] }),
  A('host.accountmatch.missing', 'host', 'GET', '/metaontoos-platform/shared-api/state', { base: 'UI', headers: { 'x-metaontoos-account-match': '' }, expect: [409], note: 'account-match precondition' }),
);

// SHARED
add(
  A('shared.state', 'shared', 'GET', '/api/shared/state', { base: 'API', expect: [200], checks: [{ j: 'state', op: 'present' }, { bytes: { gte: 100000 } }] }),
  A('shared.history', 'shared', 'GET', '/api/shared/history', { base: 'API', expect: [200] }),
  A('shared.params.invalid', 'shared', 'GET', '/api/shared/parameters/ontology/theme', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'VALIDATION' }], note: 'parameter name whitelist' }),
  A('shared.commands.invalid', 'shared', 'POST', '/api/shared/commands', { base: 'API', body: {}, expect: [422] }),
  A('shared.commands.foreign', 'shared', 'POST', '/api/shared/commands', { base: 'API', body: { revision: 0, action: 'nope' }, expect: [422] }),
);

// DATA
add(
  A('data.assets', 'data', 'GET', '/api/data/assets', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }, { j: 'pagination', op: 'present' }] }),
  A('data.assets.page', 'data', 'GET', '/api/data/assets?page=1&pageSize=5', { base: 'API', expect: [200] }),
  A('data.assets.badpage', 'data', 'GET', '/api/data/assets?page=0', { base: 'API', expect: [422] }),
  A('data.assets.unknown.invalidId', 'data', 'GET', '/api/data/assets/does-not-exist', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_DATA_REQUEST' }], note: 'identifier format validation' }),
  A('data.assets.unknown.digest', 'data', 'GET', `/api/data/assets/${'0'.repeat(64)}.d`, { base: 'API', expect: [404], note: 'well-formed 64-hex document asset id, absent -> 404' }),
  A('data.operations', 'data', 'GET', '/api/data/operations', { base: 'API', expect: [200] }),
  A('data.governance', 'data', 'GET', '/api/data/governance', { base: 'API', expect: [200], checks: [{ j: 'modelRevision', op: 'gte', v: 1 }], note: 'coverageReason observed' }),
  A('data.services', 'data', 'GET', '/api/data/services', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('data.services.consumers', 'data', 'GET', `/api/data/services/${SVC}/consumers`, { base: 'API', expect: [200] }),
  A('data.services.unknown', 'data', 'GET', '/api/data/services/00000000-0000-4000-8000-000000000000', { base: 'API', expect: [404] }),
  A('data.compute.defs', 'data', 'GET', '/api/data/compute/definitions', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('data.compute.runs', 'data', 'GET', '/api/data/compute/runs', { base: 'API', expect: [200] }),
  A('data.metrics', 'data', 'GET', '/api/data/metrics', { base: 'API', expect: [200] }),
  A('data.columnar', 'data', 'GET', '/api/data/columnar', { base: 'API', expect: [200] }),
  A('data.integration.connectors', 'data', 'GET', '/api/data/integration/connectors', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('data.integration.sources', 'data', 'GET', '/api/data/integration/sources', { base: 'API', expect: [200] }),
  A('data.integration.datasets', 'data', 'GET', '/api/data/integration/datasets', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('data.integration.schedules', 'data', 'GET', '/api/data/integration/schedules', { base: 'API', expect: [200], checks: [{ j: 'items.length', op: 'eq', v: 0 }], note: 'empty workspace semantics' }),
  A('data.integration.runs', 'data', 'GET', '/api/data/integration/runs', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('data.integration.runs.page', 'data', 'GET', '/api/data/integration/runs?page=1&pageSize=2', { base: 'API', expect: [200], checks: [{ j: 'pageSize', op: 'eq', v: 2 }, { j: 'items.length', op: 'lte', v: 2 }] }),
  A('data.integration.events', 'data', 'GET', '/api/data/integration/events', { base: 'API', expect: [200] }),
  A('data.integration.unknown.invalidId', 'data', 'GET', '/api/data/integration/datasets/nope', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_DATA_INTEGRATION_REQUEST' }] }),
  A('data.integration.imports.nonJson', 'data', 'POST', '/api/data/integration/imports', { base: 'API', body: 'x', ct: 'text/plain', expect: [422], note: 'documented 415 scope = object/measure queries only' }),
  A('data.mapping.context', 'data', 'GET', '/api/data/semantic/mapping/context', { base: 'API', expect: [200], checks: [{ j: 'canManage', op: 'present' }] }),
  A('data.mapping.coverage.noIds', 'data', 'GET', '/api/data/semantic/mapping/coverage', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_REQUEST' }], note: 'ids query param required' }),
  A('data.mapping.runs', 'data', 'GET', '/api/data/semantic/mapping/runs', { base: 'API', expect: [200] }),
  A('data.mapping.checks.bad', 'data', 'POST', '/api/data/semantic/mapping/checks', { base: 'API', body: {}, expect: [422] }),
  A('data.notifications.readall', 'data', 'POST', '/api/data/notifications/read-all', { base: 'API', body: {}, expect: [200], note: 'idempotent write' }),
  A('data.metadata.proposals', 'data', 'GET', '/api/data/metadata-changes/proposals', { base: 'API', expect: [200] }),
  A('data.records.unknown', 'data', 'GET', '/api/data/records/nope/nope', { base: 'API', expect: [404, 422] }),
);

// ONTOLOGY
add(
  A('onto.archive.model', 'ontology', 'GET', '/api/ontology/archive/model', { base: 'API', expect: [200], checks: [{ j: 'model', op: 'present' }, { bytes: { gte: 150000 } }] }),
  A('onto.legacy.model', 'ontology', 'GET', '/api/ontology/model', { base: 'API', expect: [410], checks: [{ j: 'code', op: 'eq', v: 'LEGACY_MODEL_READ_RETIRED' }] }),
  A('onto.drafts', 'ontology', 'GET', '/api/ontology/drafts', { base: 'API', expect: [200], checks: [{ j: '0.id', op: 'present' }] }),
  A('onto.drafts.query', 'ontology', 'GET', '/api/ontology/drafts?status=draft', { base: 'API', expect: [200], note: 'round2 gateway answered 400; backend contract' }),
  A('onto.registration', 'ontology', 'GET', '/api/ontology/modeling/registration-context', { base: 'API', expect: [200], checks: [{ j: 'modelId', op: 'eq', v: 'local-ontology' }, { j: 'revision', op: 'gte', v: 1 }] }),
  A('onto.objects.partner.published', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'partner', mode: 'published', page: 1, pageSize: 100 }), expect: [200], note: '#95 published read', checks: [{ j: 'rows.length', op: 'eq', v: 3 }, { j: 'mode', op: 'eq', v: 'published' }, { j: 'totalRows', op: 'eq', v: 3 }] }),
  A('onto.objects.inventory.avg.draft', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 100, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'avg' }] }), expect: [200], note: '#84 avg over whole set (draft)', checks: [{ j: 'aggregates', op: 'present' }] }),
  A('onto.objects.inventory.avg.multi.draft', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 100, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'avg' }, { propertyId: 'property-poc-inv-available', op: 'sum' }, { propertyId: 'property-poc-inv-id', op: 'count' }] }), expect: [200], note: '#84 avg+sum+count' }),
  A('onto.objects.inventory.avg.published', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'object-poc-inventory', mode: 'published', page: 1, pageSize: 100, aggregates: [{ propertyId: 'property-poc-inv-total', op: 'avg' }] }), expect: [404, 200], note: 'RELEASE_NOT_FOUND when the type has no published release' }),
  A('onto.objects.inventory.filter.draft', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 20, filters: [{ propertyId: 'property-poc-inv-available', op: 'gt', value: 0 }] }), expect: [200] }),
  A('onto.objects.inventory.draft.p1', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 100 }), expect: [200], checks: [{ j: 'rows.length', op: 'eq', v: 100 }, { j: 'totalRows', op: 'eq', v: 633 }], note: '#85: 633-row draft is the widest pageable set available' }),
  A('onto.objects.inventory.draft.p2', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 2, pageSize: 100 } }, expect: [200], checks: [{ j: 'rows.length', op: 'eq', v: 100 }, { j: 'totalRows', op: 'eq', v: 633 }] }),
  A('onto.objects.inventory.draft.p7', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 7, pageSize: 100 } }, expect: [200], checks: [{ j: 'rows.length', op: 'eq', v: 33 }, { j: 'totalRows', op: 'eq', v: 633 }] }),
  A('onto.objects.inventory.draft.p8', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 8, pageSize: 100 } }, expect: [200, 422], note: 'out-of-range page: empty page or typed 422' }),
  A('onto.objects.inventory.filter.p1', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 100, filters: [{ propertyId: 'property-poc-inv-total', op: 'gte', value: 0 }] } }, expect: [200], checks: [{ j: 'totalRows', op: 'eq', v: 633 }, { j: 'rows.length', op: 'eq', v: 100 }], note: '#85: filter + page keeps total stable' }),
  A('onto.objects.inventory.pagesize.bound', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 101 }), expect: [422], note: 'maxPageSize=100' }),
  A('onto.objects.badmode', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'partner', mode: 'head' }), expect: [422] }),
  A('onto.objects.badextra', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: { request: { objectId: 'partner', mode: 'published' }, extra: 1 }, expect: [422] }),
  A('onto.objects.identity', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'partner', mode: 'published' }), headers: { 'x-user-id': 'attacker' }, expect: [422], checks: [{ j: 'code', op: 'eq', v: 'CALLER_IDENTITY_FORBIDDEN' }] }),
  A('onto.objects.querystring', 'ontology', 'POST', '/api/ontology/objects/query?page=1', { base: 'API', body: RQ({ objectId: 'partner', mode: 'published' }), expect: [422] }),
  A('onto.objects.unknownType', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'no-such-type', mode: 'published' }), expect: [404] }),
  A('onto.objects.nonjson', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: 'x', ct: 'text/plain', expect: [415], checks: [{ j: 'code', op: 'eq', v: 'JSON_REQUIRED' }] }),
  A('onto.objects.oversize', 'ontology', 'POST', '/api/ontology/objects/query', { base: 'API', body: RQ({ objectId: 'partner', mode: 'published', filters: Array.from({ length: 20 }, (_, i) => ({ propertyId: 'p' + i, op: 'eq', value: 'x'.repeat(990) })) }), expect: [413], note: 'route bodyLimit 16384' }),
  A('onto.measures.unknown', 'ontology', 'POST', '/api/ontology/measures/query', { base: 'API', body: RQ({ measureId: 'no-such-measure', mode: 'published' }), expect: [404], checks: [{ j: 'code', op: 'eq', v: 'MEASURE_NOT_FOUND' }] }),
  A('onto.measures.badmode', 'ontology', 'POST', '/api/ontology/measures/query', { base: 'API', body: RQ({ measureId: 'm1', mode: 'head' }), expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_MEASURE_QUERY' }] }),
  A('onto.kernel.models', 'ontology', 'GET', '/api/ontology/kernel/models', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('onto.kernel.active', 'ontology', 'GET', '/api/ontology/kernel/models/active', { base: 'API', expect: [200], checks: [{ j: 'revision', op: 'gte', v: 1 }, { j: 'status', op: 'eq', v: 'published' }] }),
  A('onto.kernel.projection', 'ontology', 'GET', '/api/ontology/kernel/projection', { base: 'API', expect: [200] }),
  A('onto.kernel.operation.unknown', 'ontology', 'GET', '/api/ontology/kernel/operations/nope', { base: 'API', expect: [404] }),
  A('onto.kernel.command.badkind', 'ontology', 'POST', '/api/ontology/kernel/commands', { base: 'API', body: { operationId: 'r3-badkind', expectedRevision: 0, kind: 'nope', payload: {} }, expect: [422] }),
);

const padTo = (targetBytes) => {
  const base = { operationId: 'r3-size-probe', expectedRevision: 0, kind: 'saveModel', payload: { modelId: 'local-ontology', padding: '' } };
  const overhead = Buffer.byteLength(JSON.stringify(base), 'utf8');
  base.payload.padding = 'a'.repeat(targetBytes - overhead);
  return base;
};
const padKind = (kind, targetBytes) => {
  const base = { operationId: 'r3-size-probe-' + kind, expectedRevision: 0, kind, payload: { objectId: 'probe', padding: '' } };
  const overhead = Buffer.byteLength(JSON.stringify(base), 'utf8');
  base.payload.padding = 'a'.repeat(targetBytes - overhead);
  return base;
};
add(
  A('onto.kernel.saveModel.294360', 'ontology', 'POST', '/api/ontology/kernel/commands', { base: 'API', body: padTo(294360), expect: [200], note: '#97: 294,360 B envelope must not be 413', checks: [{ j: 'state', op: 'eq', v: 'rejected' }, { j: 'code', op: 'eq', v: 'UNKNOWN_FIELD' }] }),
  A('onto.kernel.putObject.300k', 'ontology', 'POST', '/api/ontology/kernel/commands', { base: 'API', body: padKind('putObject', 300 * 1024), expect: [413], note: '256 KiB command budget keeps 413', checks: [{ j: 'code', op: 'eq', v: 'REQUEST_TOO_LARGE' }] }),
  A('onto.kernel.saveModel.4mib.over', 'ontology', 'POST', '/api/ontology/kernel/commands', { base: 'API', body: padKind('saveModel', 4 * 1024 * 1024 + 1), expect: [413], note: '#97: over the 4 MiB saveModel budget, route-level Fastify limit answers 413 INVALID_REQUEST' }),
  A('onto.kernel.putObject.unknownType', 'ontology', 'POST', '/api/ontology/kernel/commands', { base: 'API', body: { operationId: 'r3-neg-put-1', expectedRevision: 6, kind: 'putObject', payload: { typeId: 'no-such-type', recordId: 'r3-neg-1', values: {} } }, expect: [200, 422], note: '#96 single-object path rejects an unknown type without mutating' }),
  A('onto.kernel.putObject.missingPayload', 'ontology', 'POST', '/api/ontology/kernel/commands', { base: 'API', body: { operationId: 'r3-neg-put-2', expectedRevision: 6, kind: 'putObject', payload: {} }, expect: [200, 422], note: 'typed command rejection, not a crash', checks: [{ j: 'state', op: 'eq', v: 'rejected' }] }),
  A('onto.kernel.active.unchanged', 'ontology', 'GET', '/api/ontology/kernel/models/active', { base: 'API', expect: [200], checks: [{ j: 'revision', op: 'eq', v: 6 }, { j: 'definition.version', op: 'eq', v: 'snapshot-5' }], note: 'negative probes left the active model untouched' }),
);

// SEMANTIC PAGES (#85) through 3104 semantic projection of the workspaceActive release snapshot-5
add(
  A('sem.objects.requiresModel', 'ontology', 'GET', '/api/data/semantic/objects?typeId=partner&page=1&pageSize=5', { base: 'API', expect: [422] }),
  A('sem.objects.partner.p1', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=2', { base: 'API', expect: [200], checks: [{ j: 'items.length', op: 'eq', v: 0 }, { j: 'pagination.page', op: 'eq', v: 1 }, { j: 'pagination.pageSize', op: 'eq', v: 2 }, { j: 'pagination.total', op: 'eq', v: 0 }, { j: 'pagination.totalPages', op: 'eq', v: 1 }], note: 'projection empty while ontology published read has 3 partner rows' }),
  A('sem.objects.partner.p2', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=2&pageSize=2', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'SEMANTIC_PAGE_OUT_OF_RANGE' }], note: 'page beyond totalPages is a typed 422, contract does not state this' }),
  A('sem.objects.pageSize51', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=51', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_REQUEST' }] }),
  A('sem.objects.pageOutOfRange', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1000001&pageSize=5', { base: 'API', expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_REQUEST' }] }),
  A('sem.objects.typeUnknown', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=no-such-type&page=1&pageSize=5', { base: 'API', expect: [200], checks: [{ j: 'items.length', op: 'eq', v: 0 }], note: 'unknown type returns an empty page rather than 404' }),
  A('sem.objects.revisionBad', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=5&dataRevision=abc', { base: 'API', expect: [422] }),
  A('sem.objects.inventory', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=object-poc-inventory&page=1&pageSize=50', { base: 'API', expect: [200], checks: [{ j: 'pagination.total', op: 'eq', v: 0 }], note: 'no projected rows -> >1000-row pagination cannot be exercised' }),
  A('sem.objects.detail.empty', 'ontology', 'GET', '/api/data/semantic/objects/partner-001', { base: 'API', expect: [404], checks: [{ j: 'code', op: 'eq', v: 'NOT_FOUND' }], note: 'kernel record partner-001 not visible on the semantic projection' }),
  A('sem.objects.release11', 'ontology', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=1.1&typeId=partner&page=1&pageSize=5', { base: 'API', expect: [404], checks: [{ j: 'code', op: 'eq', v: 'MODEL_NOT_FOUND' }], note: 'the release echoed by /api/ontology/objects/query is absent from the projection' }),
  A('sem.relations.snapshot5', 'ontology', 'GET', '/api/data/semantic/relations?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5', { base: 'API', expect: [200], checks: [{ j: 'items.length', op: 'eq', v: 0 }] }),
);

// APPLICATION (through host ingress)
add(
  A('app.apps.list.host', 'application', 'POST', '/metaontoos-platform/application-api/apps/list', { base: 'UI', body: { limit: 20 }, expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('app.proposals.list.host', 'application', 'POST', '/metaontoos-platform/application-api/proposals/list', { base: 'UI', body: { limit: 20 }, expect: [200] }),
  A('app.apps.list.badshape.host', 'application', 'POST', '/metaontoos-platform/application-api/apps/list', { base: 'UI', body: {}, expect: [422], checks: [{ j: 'code', op: 'eq', v: 'INVALID_APPLICATION_REQUEST' }] }),
  A('app.ingress.identity.host', 'application', 'POST', '/metaontoos-platform/application-api/apps/list', { base: 'UI', body: { limit: 20 }, headers: { 'x-operator': 'attacker' }, expect: [400], checks: [{ j: 'code', op: 'eq', v: 'CALLER_IDENTITY_FORBIDDEN' }], note: 'gateway trusts() rejects caller identity before the app handler' }),
  A('app.apps.unknown.host', 'application', 'GET', '/metaontoos-platform/application-api/apps/00000000-0000-4000-8000-000000000000', { base: 'UI', expect: [404] }),
  A('app.proposals.unknown.host', 'application', 'GET', '/metaontoos-platform/application-api/proposals/00000000-0000-4000-8000-000000000000', { base: 'UI', expect: [404] }),
  A('app.backend.ingress.required', 'application', 'POST', '/api/application/apps/list', { base: 'API', body: { limit: 20 }, expect: [403], checks: [{ j: 'code', op: 'eq', v: 'APPLICATION_INGRESS_REQUIRED' }], note: 'backend must refuse direct callers without host ingress' }),
);

// KNOWLEDGE / AI
add(
  A('know.docs', 'knowledge', 'GET', '/api/knowledge/documents', { base: 'API', expect: [200], checks: [{ j: 'items', op: 'present' }] }),
  A('know.search', 'knowledge', 'POST', '/api/knowledge/search', { base: 'API', body: { query: '验收' }, expect: [200] }),
  A('know.combined', 'knowledge', 'POST', '/api/knowledge/combined', { base: 'API', body: { query: '验收' }, expect: [200] }),
  A('know.similar', 'knowledge', 'POST', '/api/knowledge/similar', { base: 'API', body: { query: '验收' }, expect: [200] }),
  A('know.search.bad', 'knowledge', 'POST', '/api/knowledge/search', { base: 'API', body: {}, expect: [422] }),
  A('ai.resources', 'ai', 'GET', '/api/ai/resources', { base: 'API', expect: [200], checks: [{ j: 'principalId', op: 'present' }] }),
  A('ai.employees', 'ai', 'GET', '/api/ai/employees', { base: 'API', expect: [200], checks: [{ j: 'employees', op: 'present' }] }),
  A('ai.credentials', 'ai', 'GET', '/api/ai/model-credentials', { base: 'API', expect: [200], checks: [{ body: 'sk-', op: 'notcontains' }] }),
  A('ai.runs', 'ai', 'GET', '/api/ai/runs', { base: 'API', expect: [200] }),
  A('ai.resource.unknown', 'ai', 'GET', '/api/ai/resources/nope', { base: 'API', expect: [404] }),
  A('ai.employee.versions.unknown', 'ai', 'GET', '/api/ai/employees/nope/versions/1', { base: 'API', expect: [404] }),
);

// PERSONAL
add(
  A('personal.config', 'personal', 'GET', '/api/personal-ai/config', { base: 'API', headers: { 'x-metaontoos-account-match': ACCOUNT }, expect: [200] }),
  A('personal.config.noMatch', 'personal', 'GET', '/api/personal-ai/config', { base: 'API', expect: [422], checks: [{ j: 'message', op: 'eq', v: '个人配置需绑定当前已验证账号。' }] }),
  A('personal.config.mismatch', 'personal', 'GET', '/api/personal-ai/config', { base: 'API', headers: { 'x-metaontoos-account-match': 'someone-else' }, expect: [403], checks: [{ j: 'code', op: 'eq', v: 'ACCOUNT_MISMATCH' }] }),
  A('personal.commands.bad', 'personal', 'POST', '/api/personal-ai/commands', { base: 'API', headers: { 'x-metaontoos-account-match': ACCOUNT }, body: {}, expect: [422] }),
  A('personal.credentials.route', 'personal', 'POST', '/api/internal/personal-runtime/credentials', { base: 'API', body: {}, expect: [422, 405, 400] }),
);

// HEALTH / CONTRACTS
add(
  A('health.api', 'contracts', 'GET', '/health', { base: 'API', expect: [200], checks: [{ j: 'ready', op: 'eq', v: true }, { j: 'scope', op: 'eq', v: 'local-development-workspace' }] }),
  A('health.ui', 'contracts', 'GET', '/metaontoos-platform', { base: 'UI', expect: [200, 404] }),
  A('metrics.api', 'contracts', 'GET', '/metrics', { base: 'API', expect: [200], checks: [{ header: 'content-type', op: 'match', v: 'text/plain' }] }),
  A('hdr.hsts.api', 'contracts', 'GET', '/health', { base: 'API', expect: [200], checks: [{ header: 'strict-transport-security', op: 'present', info: true }] }),
  A('hdr.hsts.ui', 'contracts', 'GET', '/workbench', { base: 'UI', accept: 'text/html', expect: [200, 303], checks: [{ header: 'strict-transport-security', op: 'present', info: true }] }),
  A('hdr.nosniff', 'contracts', 'GET', '/health', { base: 'API', expect: [200], checks: [{ header: 'x-content-type-options', op: 'eq', v: 'nosniff' }] }),
  A('hdr.nosniff.ui', 'contracts', 'GET', '/workbench', { base: 'UI', accept: 'text/html', expect: [200, 303], checks: [{ header: 'x-content-type-options', op: 'present', info: true }], note: 'HTML shell header set recorded; P3 observation if absent' }),
  A('auth.login.page', 'auth', 'GET', '/login', { base: 'UI', cookie: 'none', accept: 'text/html', expect: [200], checks: [{ body: 'text/html', op: 'notcontains', info: true }] }),
  A('neg.unknown.route', 'contracts', 'GET', '/api/does-not-exist', { base: 'API', expect: [404] }),
  A('neg.method', 'contracts', 'PUT', '/health', { base: 'API', body: {}, expect: [404, 405] }),
  A('neg.unknown.host.route', 'contracts', 'GET', '/metaontoos-platform/api/does-not-exist', { base: 'UI', expect: [400, 404] }),
);

const results = [];
for (const c of cases) {
  if (only && !c.id.startsWith(only)) continue;
  const r = await runCase(c);
  results.push(r);
  const bad = r.checks.filter(x => !x.ok).map(x => `${x.kind} got=${String(x.got).slice(0, 80)} want=${String(x.want).slice(0, 40)}`).join(' ; ');
  console.log(`${r.verdict.padEnd(4)} ${r.id.padEnd(38)} ${String(r.http).padStart(3)} ${String(r.bytes).padStart(7)}B ${String(r.ms).padStart(5)}ms ${bad.slice(0, 180)}`);
}
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(results, null, 1));
const pass = results.filter(r => r.verdict === 'PASS').length, fail = results.filter(r => r.verdict === 'FAIL').length;
console.log(`\nTOTAL=${results.length} PASS=${pass} FAIL=${fail}`);
if (fail) { console.log('\nFAILURES:'); for (const r of results.filter(x => x.verdict === 'FAIL')) console.log(`- ${r.id}: expect ${r.expect} got ${r.http} :: ${r.snippet.slice(0, 200)}`); }
