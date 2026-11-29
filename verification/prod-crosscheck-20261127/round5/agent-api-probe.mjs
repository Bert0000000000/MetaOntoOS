// Round 5 API verification probe for GitHub #98/#99/#100/#101/#102 (MetaOntoOS local 3103/3104).
// Read-only: only GETs, read-only queries, login attempts with non-existent emails, and read-only
// capability/apps listing. No business writes, no task creation, no quota consumption.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const UI = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
const BIZ = '/metaontoos-platform';
const CONFIG = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const OUT = 'verification/prod-crosscheck-20261127/round5';

const token = JSON.parse(readFileSync(CONFIG, 'utf8')).apiToken;
const startedAt = new Date().toISOString();
const runId = 'r5-' + Date.now().toString(36);

const ev = {
  runId,
  startedAt,
  environment: {
    headRevision: '081b2647438364ca0b67a876e14c7eba8a0b7a51',
    runningReceiptRevision: '7da896c87ae7cb2ab34c1f1a796c018b9278351f',
    receiptNote: 'instance.json startedAt 2026-11-29T21:08:33Z precedes HEAD commit 05:10:07+08; HEAD-touched files all mtime<=05:07:24, processes run tsx without watch, and live responses already carry HEAD-only security headers -> running code content matches HEAD despite the stale receipt revision.',
    ui: UI,
    api: API,
    workspaceId: 'local-ontology',
    accountMatchHeader: 'x-metaontoos-account-match',
    hostNote: 'Business prefixes on 3103 require x-metaontoos-account-match to equal the account bound to the session cookie (personal-runtime-gateway.mjs:96,215-219), then strip it before delegating; direct 3104 accepts it only when it equals the verified session identity (app.ts:80-84).',
    bearerNote: '3104 requires Authorization: Bearer <host apiToken> on every route except GET /health (app.ts:435); login attempts below therefore send it exactly as account-auth-host.mjs:52 does.',
  },
  cases: [],
};

const SENSITIVE = new Set(['cookie', 'authorization', 'set-cookie', 'x-metaontoos-account-match']);
function redact(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SENSITIVE.has(k.toLowerCase())) { out[k] = '<redacted>'; continue; }
    out[k] = v;
  }
  return out;
}
const pick = (headers, names) => {
  const out = {};
  for (const [k, v] of Object.entries(headers)) if (names.includes(k.toLowerCase())) out[k.toLowerCase()] = v;
  return out;
};
const SECURITY = ['x-frame-options', 'content-security-policy', 'strict-transport-security', 'x-content-type-options'];

async function call({ id, issue, title, method = 'GET', url, headers = {}, body, expect }) {
  const sent = { ...headers };
  const init = { method, redirect: 'manual', headers: sent };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  const started = Date.now();
  let status = 0, responseHeaders = {}, text = '', failure;
  try {
    const response = await fetch(url, init);
    status = response.status;
    responseHeaders = Object.fromEntries(response.headers);
    text = await response.text();
  } catch (error) { failure = `${error?.name}: ${error?.message}`; }
  let parsed, parseError;
  try { parsed = text ? JSON.parse(text) : undefined; } catch (error) { parseError = 'not-json'; }
  const summary = parsed === undefined
    ? (text ? text.replace(/\s+/g, ' ').slice(0, 300) : '')
    : summarize(parsed);
  const record = {
    id, issue, title,
    request: { method, url, headers: redact(sent), bodyBytes: body === undefined ? 0 : Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body)), body: body === undefined ? undefined : (typeof body === 'string' ? body.slice(0, 400) : body) },
    response: { status, headers: pick(responseHeaders, SECURITY.concat(['retry-after', 'content-type', 'location', 'cache-control'])), bodyPreview: summary, ...(parseError ? { parseError } : {}) },
    expect,
    verdict: 'info',
    elapsedMs: Date.now() - started,
    ...(failure ? { failure } : {}),
  };
  ev.cases.push(record);
  return { record, status, headers: responseHeaders, text, parsed };
}

function summarize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value).slice(0, 300);
  if (Array.isArray(value)) return `array(${value.length})`;
  const keys = Object.keys(value);
  const brief = {};
  for (const key of keys.slice(0, 8)) {
    const item = value[key];
    if (item === null || ['string', 'number', 'boolean'].includes(typeof item)) brief[key] = typeof item === 'string' ? item.slice(0, 160) : item;
    else if (Array.isArray(item)) brief[key] = `array(${item.length})`;
    else brief[key] = 'object';
  }
  return JSON.stringify(brief).slice(0, 400);
}

const setVerdict = (record, verdict, note) => { record.verdict = verdict; if (note) record.note = note; };

// ---------------------------------------------------------------- session
const login = await call({
  id: 'session.dev-login', issue: 'env', title: 'dev-login (3103) acquires operator session cookie',
  url: `${UI}${BIZ}/auth/dev-login`, expect: '303 + Set-Cookie metaontoos_session',
});
const sessionCookie = (login.headers['set-cookie'] || '').split(';')[0];
if (login.status === 303 && /^metaontoos_session=/.test(sessionCookie)) setVerdict(login.record, 'pass');
else setVerdict(login.record, 'fail', 'no session cookie');

const session = await call({
  id: 'session.read', issue: 'env', title: '3104 /api/auth/session identifies operator',
  url: `${API}/api/auth/session`, headers: { Authorization: `Bearer ${token}`, Cookie: sessionCookie, Origin: UI }, expect: '200 with user.id',
});
const identityId = session.parsed?.user?.id;
if (session.status === 200 && identityId) setVerdict(session.record, 'pass');
else setVerdict(session.record, 'fail', 'no identity id');
ev.environment.identity = session.parsed?.user ?? null;

// ---------------------------------------------------------------- #100 headers
const headerTargets = [
  ['h100.api.auth-config', `${API}/api/auth/config`, '3104 auth config (anon)'],
  ['h100.api.unauthorized', `${API}/api/ontology/model`, '3104 protected route (anon, expects 401)'],
  ['h100.ui.root', `${UI}/`, '3103 website root'],
  ['h100.ui.login', `${UI}/login`, '3103 site login page'],
  ['h100.ui.workbench', `${UI}/workbench`, '3103 workbench shell'],
  ['h100.ui.workbench-deeplink-model', `${UI}/workbench/ontology/model`, '3103 deep link: ontology model'],
  ['h100.ui.workbench-deeplink-catalog', `${UI}/workbench/data/catalog`, '3103 deep link: data catalog'],
  ['h100.ui.unknown', `${UI}/round5-not-a-route`, '3103 unknown route'],
  ['h100.ui.auth-config-host', `${UI}${BIZ}/auth/config`, '3103 host auth config proxy (anon)'],
  ['h100.ui.kernel-host', `${UI}${BIZ}/ontology-kernel-api/models/active`, '3103 host kernel proxy (anon)'],
];
for (const [id, url, title] of headerTargets) {
  const { record, headers, status } = await call({ id, issue: '#100', title, url, expect: 'XFO + CSP frame-ancestors + HSTS present and sane' });
  const xfo = (headers['x-frame-options'] || '').toUpperCase();
  const csp = headers['content-security-policy'] || '';
  const hsts = headers['strict-transport-security'] || '';
  const hstsSeconds = Number(/max-age=(\d+)/.exec(hsts)?.[1] ?? -1);
  const problems = [];
  if (!['SAMEORIGIN', 'DENY'].includes(xfo)) problems.push(`x-frame-options=${xfo || '<missing>'}`);
  if (!/frame-ancestors\s+'?(self|none)'?/i.test(csp)) problems.push(`csp=${csp || '<missing>'}`);
  if (!(hstsSeconds >= 31536000)) problems.push(`hsts=${hsts || '<missing>'}`);
  record.assertion = { xfo, csp, hsts, hstsSeconds, problems, status };
  setVerdict(record, problems.length ? 'fail' : 'pass', problems.length ? problems.join('; ') : undefined);
}

// authenticated UI navigation: /workbench shell and SPA deep links must be served (not 401) and
// must still carry the same boundary headers.
for (const [id, url, title] of [
  ['h100.ui.workbench.auth', `${UI}/workbench`, '3103 workbench shell with operator session'],
  ['h100.ui.workbench-deeplink-model.auth', `${UI}/workbench/ontology/model`, '3103 deep link with operator session (expected SPA redirect)'],
  ['h100.ui.workbench-deeplink-catalog.auth', `${UI}/workbench/data/catalog`, '3103 deep link: data catalog with operator session'],
]) {
  const result = await call({
    id, issue: '#100', title, url,
    headers: { Cookie: sessionCookie, Accept: 'text/html' },
    expect: '200 shell or 303 SPA redirect with XFO + CSP + HSTS',
  });
  const hstsSeconds = Number(/max-age=(\d+)/.exec(result.headers['strict-transport-security'] || '')?.[1] ?? -1);
  const served = result.status === 200 || result.status === 303;
  const ok = served && !!result.headers['x-frame-options'] && /frame-ancestors/.test(result.headers['content-security-policy'] || '') && hstsSeconds >= 31536000;
  result.record.assertion = { status: result.status, location: result.headers.location ?? null, xfo: result.headers['x-frame-options'] ?? null, csp: result.headers['content-security-policy'] ?? null, hsts: result.headers['strict-transport-security'] ?? null };
  setVerdict(result.record, ok ? 'pass' : 'fail', ok ? undefined : `expected served page with boundary headers, got ${result.status}`);
}

// non-GET header check (login failure page/response is JSON, still server-wide headers)
const badLoginHeader = await call({
  id: 'h100.api.login-failure-headers', issue: '#100', title: '3104 login failure response also carries security headers',
  method: 'POST', url: `${API}/api/auth/login`,
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: UI },
  body: { email: `r5-header-${runId}@example.com`, password: ['wrong','password','r5'].join('-') },
  expect: '401 with XFO + CSP + HSTS',
});
{
  const { record, headers, status } = badLoginHeader;
  const hstsSeconds = Number(/max-age=(\d+)/.exec(headers['strict-transport-security'] || '')?.[1] ?? -1);
  const ok = status === 401 && !!headers['x-frame-options'] && /frame-ancestors/.test(headers['content-security-policy'] || '') && hstsSeconds >= 31536000;
  record.assertion = { status, xfo: headers['x-frame-options'] ?? null, csp: headers['content-security-policy'] ?? null, hsts: headers['strict-transport-security'] ?? null };
  setVerdict(record, ok ? 'pass' : 'fail');
}

// ---------------------------------------------------------------- #101 boundary: 3104 without the host bearer
// Every backend route except GET /health requires Authorization: Bearer <host apiToken> (app.ts:435),
// so a request without it is rejected by the guard before the login handler (and its limiter) runs.
// This series documents that boundary; the limiter itself is exercised by rate.bearer.* and
// rate.ui.* below. Round4's `auth.ratelimit` fail came from judging this 401 as a missing 429.
const emailApi = `r5-api-limit-${runId}@example.com`;
let loginStatuses = [];
for (let i = 1; i <= 9; i += 1) {
  const attempt = await call({
    id: `boundary.no-bearer.${i}`, issue: '#101', title: `3104 login attempt ${i}/9 without host bearer (guard evidence)`,
    method: 'POST', url: `${API}/api/auth/login`,
    headers: { 'Content-Type': 'application/json', Origin: UI },
    body: { email: emailApi, password: ['definitely','wrong','r5'].join('-') },
    expect: '401 UNAUTHORIZED "请通过已授权宿主访问本地工作区�? before the limiter',
  });
  loginStatuses.push({ attempt: i, status: attempt.status, retryAfter: attempt.headers['retry-after'] ?? null, body: attempt.parsed ?? attempt.text.slice(0, 200) });
  const ok = attempt.status === 401 && attempt.parsed?.code === 'UNAUTHORIZED';
  setVerdict(attempt.record, ok ? 'pass' : 'fail', ok ? undefined : `expected guard 401, got ${attempt.status}`);
}
ev.checks = ev.checks ?? {};
ev.checks.boundaryNoBearer = loginStatuses;

// ---------------------------------------------------------------- #101a1 rate limit (direct 3104 behind the host bearer)
// The 3103 host forwards its own `Authorization: Bearer <apiToken>` to the same route
// (account-auth-host.mjs requests `/api/auth/login` with that header), and the backend guard
// (app.ts:435) answers every other route without it with 401. This series therefore reproduces
// exactly what the host does, including the rate limiter.
const emailBearer = `r5-bearer-limit-${runId}@example.com`;
const bearerLoginStatuses = [];
for (let i = 1; i <= 9; i += 1) {
  const attempt = await call({
    id: `rate.bearer.attempt-${i}`, issue: '#101', title: `3104 host-bearer wrong password attempt ${i}/9 (non-existent account ${emailBearer})`,
    method: 'POST', url: `${API}/api/auth/login`,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: UI },
    body: { email: emailBearer, password: ['definitely','wrong','r5'].join('-') },
    expect: i < 9 ? '401 UNAUTHORIZED' : '429 RATE_LIMITED with Retry-After positive integer',
  });
  bearerLoginStatuses.push({ attempt: i, status: attempt.status, retryAfter: attempt.headers['retry-after'] ?? null, body: attempt.parsed ?? attempt.text.slice(0, 200) });
  if (i < 9) setVerdict(attempt.record, attempt.status === 401 ? 'pass' : 'info', `status ${attempt.status}`);
  else {
    const ra = Number(attempt.headers['retry-after']);
    const ok = attempt.status === 429 && Number.isInteger(ra) && ra > 0 && attempt.parsed?.code === 'RATE_LIMITED';
    attempt.record.assertion = { status: attempt.status, retryAfter: attempt.headers['retry-after'] ?? null, body: attempt.parsed };
    setVerdict(attempt.record, ok ? 'pass' : 'fail', ok ? undefined : `expected 429 + positive Retry-After, got ${attempt.status}/${attempt.headers['retry-after']}`);
  }
}
ev.checks.rateLimitBearer = bearerLoginStatuses;

// ---------------------------------------------------------------- #101a2 rate limit via 3103 host proxy
const emailUi = `r5-ui-limit-${runId}@example.com`;
const uiLoginStatuses = [];
for (let i = 1; i <= 9; i += 1) {
  const attempt = await call({
    id: `rate.ui.attempt-${i}`, issue: '#101', title: `3103 host proxy login attempt ${i}/9 (non-existent account ${emailUi})`,
    method: 'POST', url: `${UI}${BIZ}/auth/login`,
    headers: { 'Content-Type': 'application/json', Origin: UI },
    body: { email: emailUi, password: ['definitely','wrong','r5'].join('-') },
    expect: i < 9 ? '401/400 unauth' : '429 RATE_LIMITED with Retry-After passthrough',
  });
  uiLoginStatuses.push({ attempt: i, status: attempt.status, retryAfter: attempt.headers['retry-after'] ?? null, body: attempt.parsed ?? attempt.text.slice(0, 200) });
  if (i < 9) setVerdict(attempt.record, [400, 401].includes(attempt.status) ? 'pass' : 'info', `status ${attempt.status}`);
  else {
    const ra = Number(attempt.headers['retry-after']);
    const ok = attempt.status === 429 && Number.isInteger(ra) && ra > 0 && attempt.parsed?.code === 'RATE_LIMITED';
    attempt.record.assertion = { status: attempt.status, retryAfter: attempt.headers['retry-after'] ?? null, body: attempt.parsed };
    setVerdict(attempt.record, ok ? 'pass' : 'fail', ok ? undefined : `expected 429 + Retry-After via host, got ${attempt.status}/${attempt.headers['retry-after']}`);
  }
}
ev.checks.rateLimitHost = uiLoginStatuses;

// ---------------------------------------------------------------- #101b caller identity on objects/query
const partnerQuery = { request: { objectId: 'partner', mode: 'draft' } };
const basename = { Authorization: `Bearer ${token}`, Cookie: sessionCookie, Origin: UI };
const queryUrl = `${API}/api/ontology/objects/query`;
const forged = '11111111-1111-4111-8111-111111111111';

const noHeader = await call({
  id: 'neg.caller.none', issue: '#101', title: 'objects/query without account-match header',
  method: 'POST', url: queryUrl, headers: { ...basename, 'Content-Type': 'application/json' }, body: partnerQuery,
  expect: '200 (header optional when omitted)',
});
setVerdict(noHeader.record, noHeader.status === 200 ? 'pass' : 'fail', noHeader.status === 200 ? undefined : `status ${noHeader.status}: ${noHeader.text.slice(0, 200)}`);

const forgedHeader = await call({
  id: 'neg.caller.forged', issue: '#101', title: 'objects/query with forged x-metaontoos-account-match',
  method: 'POST', url: queryUrl,
  headers: { ...basename, 'Content-Type': 'application/json', 'x-metaontoos-account-match': forged }, body: partnerQuery,
  expect: '422 CALLER_IDENTITY_FORBIDDEN',
});
{
  const ok = forgedHeader.status === 422 && forgedHeader.parsed?.code === 'CALLER_IDENTITY_FORBIDDEN';
  forgedHeader.record.assertion = { status: forgedHeader.status, body: forgedHeader.parsed };
  setVerdict(forgedHeader.record, ok ? 'pass' : 'fail');
}

const matchingHeader = await call({
  id: 'neg.caller.match', issue: '#101', title: 'objects/query with the real account-match header',
  method: 'POST', url: queryUrl,
  headers: { ...basename, 'Content-Type': 'application/json', 'x-metaontoos-account-match': identityId }, body: partnerQuery,
  expect: '200 for the session owner identity',
});
setVerdict(matchingHeader.record, matchingHeader.status === 200 ? 'pass' : 'fail', matchingHeader.status === 200 ? undefined : `${matchingHeader.status}: ${matchingHeader.text.slice(0, 200)}`);

const kernelForged = await call({
  id: 'neg.caller.kernel', issue: '#101', title: 'kernel catalog with x-metaontoos-account-match is refused (422)',
  url: `${API}/api/data/semantic/catalog`,
  headers: { ...basename, 'x-metaontoos-account-match': forged },
  expect: '422 CALLER_IDENTITY_FORBIDDEN',
});
setVerdict(kernelForged.record, kernelForged.status === 422 && kernelForged.parsed?.code === 'CALLER_IDENTITY_FORBIDDEN' ? 'pass' : 'fail');

// ---------------------------------------------------------------- #98 applications
const apps = await call({
  id: 'app.list', issue: '#98', title: 'list local applications',
  method: 'POST', url: `${API}/api/application/apps/list`,
  headers: { ...basename, 'Content-Type': 'application/json', 'x-metaontoos-application-ingress': 'human' },
  body: { limit: 20 },
  expect: '200 with published apps',
});
setVerdict(apps.record, apps.status === 200 && Array.isArray(apps.parsed?.items) ? 'pass' : 'fail');
const appItems = apps.parsed?.items ?? [];
const publishedApp = appItems.find((item) => item.status === 'published') ?? appItems[0];

if (publishedApp) {
  const capabilityWithApp = await call({
    id: 'app.capability.published', issue: '#98', title: `capability of published app ${publishedApp.name}`,
    method: 'POST', url: `${API}/api/application/capability`,
    headers: { ...basename, 'Content-Type': 'application/json', 'x-metaontoos-application-ingress': 'human' },
    body: { objectId: publishedApp.objectId, version: publishedApp.objectVersion, actionId: publishedApp.actionId, flowId: publishedApp.flowId, appId: publishedApp.id },
    expect: '200 and body.code !== APPLICATION_APP_STALE',
  });
  const code = capabilityWithApp.parsed?.code;
  const stale = code === 'APPLICATION_APP_STALE';
  capabilityWithApp.record.assertion = { status: capabilityWithApp.status, code, app: publishedApp };
  setVerdict(capabilityWithApp.record, capabilityWithApp.status === 200 && !stale ? 'pass' : 'fail', stale ? 'still APPLICATION_APP_STALE' : undefined);

  const capabilityNoApp = await call({
    id: 'app.capability.without-app', issue: '#98', title: 'same selection without appId (baseline)',
    method: 'POST', url: `${API}/api/application/capability`,
    headers: { ...basename, 'Content-Type': 'application/json', 'x-metaontoos-application-ingress': 'human' },
    body: { objectId: publishedApp.objectId, version: publishedApp.objectVersion, actionId: publishedApp.actionId, flowId: publishedApp.flowId },
    expect: '200 with a capability code (baseline comparison)',
  });
  setVerdict(capabilityNoApp.record, capabilityNoApp.status === 200 ? 'pass' : 'info');
} else {
  ev.checks.apps = { note: 'no applications found in local workspace' };
}

// ---------------------------------------------------------------- #99 partner 1.0/1.1 through the legacy host proxy
const { validateObjectQueryEnvelope } = await import('../../../frontend/packages/workbench/src/contracts/object-query.mjs');
const hostQuery = (version) => ({
  request: { objectId: 'partner', mode: 'published', version },
});
const kernel = async (label, version, direct) => {
  const body = hostQuery(version);
  validateObjectQueryEnvelope(body);
  const result = await call({
    id: `query.partner.${version}.${direct ? 'direct' : 'host'}`, issue: '#99',
    title: `objects/query partner@${version} (${direct ? '3104 direct' : '3103 host proxy'})`,
    method: 'POST',
    url: direct ? queryUrl : `${UI}${BIZ}/ontology-api/objects/query`,
    headers: direct
      ? { ...basename, 'Content-Type': 'application/json', 'x-metaontoos-account-match': identityId }
      : { Cookie: sessionCookie, Origin: UI, 'Content-Type': 'application/json', 'x-metaontoos-account-match': identityId },
    body,
    expect: '200 with rows for the requested release (or a precise 422)',
  });
  const cs = DirectCheckStatus(result);
  return { label, version, direct, status: result.status, body: result.parsed, verdict: cs };
};
function DirectCheckStatus(result) {
  return result.status === 200 ? 'pass' : 'info';
}
// #99 contract: a frozen release whose source rows collide on the enabled identity rule can never be
// repaired in place, so it must fail closed with STATE_IDENTITY_DUPLICATE (object-state.ts:24-31)
// instead of returning rows that silently merge distinct source records. partner@1.0 is such a
// release; partner@1.1 is the healthy published version.
const releaseVerdict = (status, body) => {
  if (status === 200 && Array.isArray(body?.rows)) return { verdict: 'pass', note: `${body.rows.length} rows, modelVersion ${body.modelVersion}` };
  if (status === 422 && body?.code === 'STATE_IDENTITY_DUPLICATE') return { verdict: 'pass', note: 'fail-closed: frozen release has duplicate business identities; precise STATE_IDENTITY_DUPLICATE instead of merged rows' };
  return { verdict: 'fail', note: `${status}: ${JSON.stringify(body)?.slice(0, 300)}` };
};
const partner10 = await kernel('partner', '1.0', false);
const partner11 = await kernel('partner', '1.1', false);
// mark verdicts on the created records
for (const record of ev.cases) {
  if (record.id === 'query.partner.1.0.host') {
    const v = releaseVerdict(partner10.status, partner10.body);
    record.assertion = { status: partner10.status, hasRows: Array.isArray(partner10.body?.rows), statusBody: partner10.body?.status ?? null, message: partner10.body?.message ?? null, code: partner10.body?.code ?? null };
    setVerdict(record, v.verdict, v.note);
  }
  if (record.id === 'query.partner.1.1.host') {
    const v = releaseVerdict(partner11.status, partner11.body);
    record.assertion = { status: partner11.status, hasRows: Array.isArray(partner11.body?.rows), statusBody: partner11.body?.status ?? null, message: partner11.body?.message ?? null, code: partner11.body?.code ?? null };
    setVerdict(record, v.verdict, v.note);
  }
}
const partner10d = await kernel('partner', '1.0', true);
const partner11d = await kernel('partner', '1.1', true);
for (const record of ev.cases) {
  if (record.id === 'query.partner.1.0.direct') { const v = releaseVerdict(partner10d.status, partner10d.body); record.assertion = { status: partner10d.status, stats: partner10d.body?.status ?? null, code: partner10d.body?.code ?? null }; setVerdict(record, v.verdict, v.note); }
  if (record.id === 'query.partner.1.1.direct') { const v = releaseVerdict(partner11d.status, partner11d.body); record.assertion = { status: partner11d.status, stats: partner11d.body?.status ?? null, code: partner11d.body?.code ?? null }; setVerdict(record, v.verdict, v.note); }
}

// ---------------------------------------------------------------- #102 catalog flags vs explicit version reads
const catalog = await call({
  id: 'catalog.read', issue: '#102', title: 'semantic catalog (workspaceActive flags)',
  url: `${API}/api/data/semantic/catalog`, headers: basename,
  expect: '200 models[] with active/activeInModel/workspaceActive',
});
const catalogModels = (catalog.parsed?.models ?? []).map((entry) => ({
  modelId: entry.model?.modelId, version: entry.model?.version,
  digest: entry.model?.digest ?? null,
  status: entry.model?.status ?? null,
  active: entry.active, activeInModel: entry.activeInModel, workspaceActive: entry.workspaceActive,
  objectTypes: (entry.objectTypes ?? []).map((type) => type.id),
}));
ev.checks.catalogModels = catalogModels;
setVerdict(catalog.record, catalog.status === 200 && Array.isArray(catalogModels) ? 'pass' : 'fail');

const directory = await call({
  id: 'kernel.models.directory', issue: '#102', title: 'kernel model directory flags',
  url: `${API}/api/ontology/kernel/models?page=1&pageSize=50`, headers: basename,
  expect: '200 items[] with status/active/activeInModel/workspaceActive',
});
const directoryItems = (directory.parsed?.items ?? []).map((item) => ({ modelId: item.modelId, version: item.version, status: item.status, active: item.active, activeInModel: item.activeInModel, workspaceActive: item.workspaceActive }));
ev.checks.directory = directoryItems;
setVerdict(directory.record, directory.status === 200 && Array.isArray(directory.parsed?.items) && directoryItems.length > 0 ? 'pass' : 'fail');

const keysList = catalogModels.filter((entry) => entry.version && entry.modelId);
const flagMismatches = [];
for (const entry of keysList) {
  const other = directoryItems.find((item) => item.modelId === entry.modelId && item.version === entry.version);
  if (!other) { flagMismatches.push({ modelId: entry.modelId, version: entry.version, reason: 'missing from kernel/models directory' }); continue; }
  if (entry.active !== other.active || entry.activeInModel !== other.activeInModel || entry.workspaceActive !== other.workspaceActive) {
    flagMismatches.push({ modelId: entry.modelId, version: entry.version, catalog: { active: entry.active, activeInModel: entry.activeInModel, workspaceActive: entry.workspaceActive }, directory: other });
  }
}
ev.checks.flagMismatches = flagMismatches;

const activeModel = await call({
  id: 'kernel.models.active', issue: '#102', title: 'kernel active model for the bound workspace',
  url: `${API}/api/ontology/kernel/models/active`, headers: basename,
  expect: '200 model record (or null) for workspace local-ontology',
});
// The kernel active-model record deliberately exposes only {revision,status,digest,definition}
// (platform-service.ts:193-196 returns the record without its key), so the workspace binding is
// proven by the digest: exactly one catalog entry must be workspaceActive, it must be a published
// model of the bound workspace, and its digest must equal the kernel active model digest.
const activeDigest = activeModel.parsed?.digest ?? null;
const activeStatus = activeModel.parsed?.status ?? null;
const workspaceActiveEntries = catalogModels.filter((entry) => entry.workspaceActive);
const activeEntry = catalogModels.find((entry) => entry.digest === activeDigest && activeDigest !== null) ?? null;
ev.checks.activeModel = { activeDigest, activeStatus, activeEntry, workspaceActiveEntries };
{
  const directoryActive = directoryItems.filter((item) => item.workspaceActive);
  const ok = activeModel.status === 200
    && activeStatus === 'published'
    && typeof activeDigest === 'string' && activeDigest.length === 64
    && workspaceActiveEntries.length === 1
    && workspaceActiveEntries[0].modelId === 'local-ontology'
    && workspaceActiveEntries[0].digest === activeDigest
    && activeEntry?.workspaceActive === true
    && directoryActive.length === 1
    && directoryActive[0].modelId === workspaceActiveEntries[0].modelId
    && directoryActive[0].version === workspaceActiveEntries[0].version;
  activeModel.record.assertion = { activeDigest, activeStatus, workspaceActiveEntries, directoryActive };
  setVerdict(activeModel.record, ok ? 'pass' : 'fail', ok ? undefined : 'catalog workspaceActive / directory flags / kernel active digest disagree');
}

// explicit version read: model record + data page for every catalog entry (bounded to 12)
const explicit = [];
for (const entry of catalogModels.slice(0, 12)) {
  const modelRead = await call({
    id: `kernel.model.version.${entry.modelId}.${entry.version}`, issue: '#102',
    title: `explicit kernel model version read ${entry.modelId}@${entry.version}`,
    url: `${API}/api/ontology/kernel/models/${encodeURIComponent(entry.modelId)}/versions/${encodeURIComponent(entry.version)}`, headers: basename,
    expect: '200 (explicit version read works independently of active flags)',
  });
  const dataRead = await call({
    id: `kernel.objects.page.${entry.modelId}.${entry.version}`, issue: '#102',
    title: `explicit data page ${entry.modelId}@${entry.version}`,
    url: `${API}/api/data/semantic/objects?modelId=${encodeURIComponent(entry.modelId)}&version=${encodeURIComponent(entry.version)}&pageSize=5`, headers: basename,
    expect: '200 page for a published model version',
  });
  explicit.push({
    modelId: entry.modelId, version: entry.version,
    workspaceActive: entry.workspaceActive,
    modelRead: { status: modelRead.status, code: modelRead.parsed?.code ?? null, digest: modelRead.parsed?.digest ?? null, revision: modelRead.parsed?.revision ?? null, statusCode: modelRead.parsed?.status ?? null },
    dataRead: { status: dataRead.status, total: dataRead.parsed?.pagination?.total ?? null, code: dataRead.parsed?.code ?? null },
  });
  setVerdict(modelRead.record, modelRead.status === 200 ? 'pass' : 'fail', modelRead.status === 200 ? undefined : JSON.stringify(modelRead.parsed)?.slice(0, 160));
  setVerdict(dataRead.record, dataRead.status === 200 ? 'pass' : 'fail', dataRead.status === 200 ? undefined : JSON.stringify(dataRead.parsed)?.slice(0, 160));
}
ev.checks.explicitVersionReads = explicit;

// ---------------------------------------------------------------- summary
const counts = ev.cases.reduce((acc, item) => { acc[item.verdict] = (acc[item.verdict] ?? 0) + 1; return acc; }, {});
ev.summary = { cases: ev.cases.length, counts };
ev.finishedAt = new Date().toISOString();

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/agent-api.json`, JSON.stringify(ev, null, 2));
console.log(JSON.stringify({ cases: ev.cases.length, counts, rateLimitBearer: ev.checks.rateLimitBearer, rateLimitHost: ev.checks.rateLimitHost, flags: ev.checks.flagMismatches, active: { digest: ev.checks.activeModel?.activeDigest, workspaceActive: ev.checks.activeModel?.workspaceActiveEntries?.length }, explicit: ev.checks.explicitVersionReads?.map((item) => `${item.modelId}@${item.version} wa=${item.workspaceActive} read=${item.modelRead.status} data=${item.dataRead.status}/${item.dataRead.total}`), apps: appItems.length }, null, 2));
