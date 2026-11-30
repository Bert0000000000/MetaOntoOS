// Round 8 independent read-only API regression (3103 gateway + 3104 direct).
// No writes: no model/share/app-state mutation. Only reads, plus a bounded number of
// data-service invocations (business read runs) and 9 deliberate wrong-password logins.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
const PREFIX = '/metaontoos-platform';
const WEB_ORIGIN = 'http://127.0.0.1:3103';
const here = dirname(fileURLToPath(import.meta.url));
const outDir = here;

const TARGET_TYPE = 'object-2e18def6-79d7-4457-891b-c91e379fd1f8';
const TARGET_SERVICE = '39f890e0-24a6-47af-b211-3c0bf90be885';
const TARGET_CONSUMER = 'cross7-big-operator';
const REAL_ASSET = '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const BOUND_OBJECT = 'object-excel-demo-device-1015';

let jar = new Map();
const remember = res => {
  for (const raw of res.headers.getSetCookie()) {
    const [pair] = raw.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
};
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const mask = value => {
  if (typeof value !== 'string' || !value) return value;
  if (value.length <= 8) return value.slice(0, 2) + '***';
  return value.slice(0, 6) + '***' + value.slice(-2);
};
const redact = text => String(text ?? '')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, m => mask(m))
  .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer ***');

async function request(url, { method = 'GET', headers = {}, body, includeCookie = true, timeout = 30000 } = {}) {
  const res = await fetch(url, {
    method,
    redirect: 'manual',
    body,
    signal: AbortSignal.timeout(timeout),
    headers: {
      Accept: 'application/json',
      Origin: WEB_ORIGIN,
      ...(includeCookie && jar.size ? { Cookie: cookie() } : {}),
      ...headers,
    },
  });
  remember(res);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, headers: Object.fromEntries(res.headers), text, json };
}

async function gateway(path, opts = {}) {
  const { method = 'GET', accountMatch, body, ...rest } = opts;
  const headers = { ...(rest.headers ?? {}) };
  if (accountMatch !== undefined) headers['x-metaontoos-account-match'] = accountMatch;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return request(BASE + path, { method, headers, body, ...rest });
}

async function direct(path, opts = {}) {
  const { method = 'GET', token, body, headers = {}, ...rest } = opts;
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return request(API + path, { method, headers: h, body, ...rest });
}

const checks = [];
const findings = [];
function assert(condition, message) { if (!condition) throw new Error(message); }

async function check(id, name, severity, fn) {
  const started = Date.now();
  try {
    const evidence = await fn();
    checks.push({ id, name, status: 'pass', severity, evidence: { durationMs: Date.now() - started, ...evidence } });
  } catch (error) {
    const message = redact(error?.message ?? String(error));
    const missing = /^BLOCKED:/.test(message);
    const status = missing ? 'blocked' : 'fail';
    const body = error?.body ?? undefined;
    checks.push({ id, name, status, severity, evidence: { durationMs: Date.now() - started, message: message.replace(/^BLOCKED:\s*/, ''), ...(body ? { body: redact(JSON.stringify(body)).slice(0, 400) } : {}) } });
    if (status === 'fail' || severity === 'p0' || severity === 'p1') {
      findings.push({ checkId: id, severity, status, title: name, detail: message.replace(/^BLOCKED:\s*/, '') });
    }
  }
}

// ---------- setup: dev session ----------
const devLogin = await gateway(`${PREFIX}/auth/dev-login`);
const sessionRes = await gateway(`${PREFIX}/auth/session`);
let ACCOUNT = null;
try { ACCOUNT = JSON.parse(sessionRes.text).user.id; } catch { /* stays null */ }
const accountMatch = ACCOUNT ?? undefined;

// ---------- 1. auth/config + dev-login + session ----------
await check('C01', 'auth-config 200 且响应不含 bootstrapEmail', 'p1', async () => {
  assert(devLogin.status === 303, `dev-login expected 303, got ${devLogin.status}`);
  assert(String(devLogin.headers.location ?? '').endsWith('/workbench'), `dev-login location=${devLogin.headers.location}`);
  assert(jar.has('metaontoos_session'), 'dev-login did not set metaontoos_session');
  const res = await gateway(`${PREFIX}/auth/config`);
  assert(res.status === 200, `status ${res.status}`);
  assert(res.json && typeof res.json === 'object', 'body is not JSON object');
  assert(!Object.hasOwn(res.json, 'bootstrapEmail'), 'bootstrapEmail leaked in auth/config');
  assert(!res.text.includes('bootstrapEmail'), 'bootstrapEmail appears in auth/config body');
  assert(res.json.mode === 'account', `mode=${res.json.mode}`);
  return { status: res.status, mode: res.json.mode, bootstrapRequired: res.json.bootstrapRequired, keys: Object.keys(res.json), noBootstrapEmail: true };
});

await check('C02', 'auth/session 200（dev-login 建立会话）', 'p1', async () => {
  assert(sessionRes.status === 200, `status ${sessionRes.status}`);
  const body = JSON.parse(sessionRes.text);
  assert(body.user && /^[0-9a-f-]{36}$/.test(body.user.id), 'user.id missing');
  assert(body.user.principalId === 'local-operator', `principalId=${body.user.principalId}`);
  assert(body.capabilities && body.capabilities.dshAdmin === true, 'capabilities.dshAdmin missing');
  assert(Number.isFinite(Date.parse(body.expiresAt)) && Date.parse(body.expiresAt) > Date.now(), 'session not in future');
  return { status: 200, principalId: body.user.principalId, accountMasked: mask(body.user.id), emailMasked: mask(body.user.email), expiresAt: body.expiresAt, capabilities: body.capabilities };
});

// ---------- 2. workbench surface + security headers ----------
await check('C03', 'GET /workbench 200（已登录）', 'p1', async () => {
  const res = await request(`${BASE}/workbench`, { headers: { Accept: 'text/html' } });
  assert(res.status === 200, `status ${res.status}`);
  assert(res.text.length > 10000, `html too small (${res.text.length})`);
  assert(res.text.includes('assets/index-'), 'html does not reference built client bundle');
  return { status: res.status, htmlBytes: res.text.length, hasAppBundle: true };
});

await check('C04', '匿名 GET /workbench 重定向到 /login', 'p2', async () => {
  const res = await request(`${BASE}/workbench`, { includeCookie: false, headers: { Accept: 'text/html' } });
  assert([301, 302, 303, 307, 308].includes(res.status), `status ${res.status}`);
  assert(String(res.headers.location ?? '').startsWith('/login'), `location=${res.headers.location}`);
  return { status: res.status, location: res.headers.location };
});

await check('C05', '工作台深链 ?panel=metaontoos-home 可达（HTTP 层）', 'p3', async () => {
  const res = await request(`${BASE}/workbench?panel=metaontoos-home`, { headers: { Accept: 'text/html' } });
  assert(res.status === 200, `status ${res.status}`);
  assert(res.text.includes('assets/index-'), 'shell served without app bundle');
  return { status: res.status, htmlBytes: res.text.length, note: 'panel 由客户端解析，服务端统一回 200 shell' };
});

await check('C06', '/workbench 安全头 XFO/CSP/HSTS', 'p1', async () => {
  const res = await request(`${BASE}/workbench`, { headers: { Accept: 'text/html' } });
  const xfo = res.headers['x-frame-options'];
  const csp = res.headers['content-security-policy'];
  const hsts = res.headers['strict-transport-security'];
  assert(res.status === 200, `status ${res.status}`);
  assert(String(xfo).toUpperCase() === 'SAMEORIGIN', `X-Frame-Options=${xfo}`);
  assert(String(csp).includes("frame-ancestors 'self'"), `CSP=${csp}`);
  assert(/max-age=31536000/.test(String(hsts)), `HSTS=${hsts}`);
  return { status: res.status, xFrameOptions: xfo, csp, hsts };
});

await check('C07', 'API 安全头 XFO/CSP/HSTS + 语义版本头', 'p1', async () => {
  const res = await gateway(`${PREFIX}/semantic-data-api/status`, { accountMatch });
  const xfo = res.headers['x-frame-options'];
  const csp = res.headers['content-security-policy'];
  const hsts = res.headers['strict-transport-security'];
  assert(res.status === 200, `status ${res.status}`);
  assert(String(xfo).toUpperCase() === 'SAMEORIGIN', `X-Frame-Options=${xfo}`);
  assert(String(csp).includes("frame-ancestors 'self'"), `CSP=${csp}`);
  assert(/max-age=31536000/.test(String(hsts)), `HSTS=${hsts}`);
  assert(res.headers['cache-control'] === 'no-store', `cache-control=${res.headers['cache-control']}`);
  assert(res.headers['x-metaontoos-api-version'] === '1', `api-version=${res.headers['x-metaontoos-api-version']}`);
  return { status: res.status, xFrameOptions: xfo, csp, hsts, cacheControl: res.headers['cache-control'], apiVersion: res.headers['x-metaontoos-api-version'] };
});

// ---------- 3. dsh runtime/version (cookie only, no account-match) ----------
await check('C08', 'dsh-runtime 仅带 Cookie（无 account-match）200 且 applied==published', 'p1', async () => {
  const res = await gateway(`${PREFIX}/dsh-runtime`);
  assert(res.status === 200, `status ${res.status}`);
  const body = JSON.parse(res.text);
  assert(Number.isInteger(body.publishedVersion), 'publishedVersion not int');
  assert(body.appliedVersion === body.publishedVersion, `applied ${body.appliedVersion} != published ${body.publishedVersion}`);
  assert(body.status === 'applied', `status=${body.status}`);
  assert(body.flags && typeof body.flags === 'object', 'flags missing');
  return { status: 200, publishedVersion: body.publishedVersion, appliedVersion: body.appliedVersion, resolution: body.status, scope: body.scope, flags: Object.keys(body.flags) };
});

await check('C09', 'dsh-version 仅带 Cookie 200 且 current 非空', 'p2', async () => {
  const res = await gateway(`${PREFIX}/dsh-version`);
  assert(res.status === 200, `status ${res.status}`);
  const body = JSON.parse(res.text);
  assert(typeof body.current === 'string' && body.current.length > 0, 'current missing');
  assert(typeof body.packageName === 'string', 'packageName missing');
  return { status: 200, current: body.current, packageName: body.packageName, registry: body.registry };
});

await check('C10', '匿名 dsh-runtime 401', 'p1', async () => {
  const res = await gateway(`${PREFIX}/dsh-runtime`, { includeCookie: false });
  assert(res.status === 401, `status ${res.status}`);
  return { status: res.status, body: res.json ?? res.text.slice(0, 120) };
});

// ---------- 4. semantic data API ----------
await check('C11', 'semantic-data-api/status 200 state=ready', 'p1', async () => {
  const res = await gateway(`${PREFIX}/semantic-data-api/status`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  assert(res.json?.state === 'ready', `state=${res.json?.state}`);
  return { status: 200, engine: res.json.engine, state: res.json.state };
});

await check('C12', 'semantic-data-api/catalog 200 且存在 workspaceActive 模型', 'p2', async () => {
  const res = await gateway(`${PREFIX}/semantic-data-api/catalog`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  const models = res.json?.models ?? [];
  assert(models.length > 0, 'models empty');
  const active = models.filter(m => m.workspaceActive === true);
  assert(active.length >= 1, `workspaceActive models=${active.length}`);
  return { status: 200, models: models.length, workspaceActive: { modelId: active[0].model.modelId, version: active[0].model.version, objectTypes: (active[0].objectTypes ?? []).length }, dataRevision: res.json.dataRevision };
});

await check('C13', 'semantic-data-api/objects?typeId=<#85 类型> 合理 total', 'p1', async () => {
  const q = `modelId=local-ontology&version=snapshot-5&typeId=${encodeURIComponent(TARGET_TYPE)}&page=1&pageSize=5`;
  const res = await gateway(`${PREFIX}/semantic-data-api/objects?${q}`, { accountMatch });
  assert(res.status === 200, `status ${res.status} body=${res.text.slice(0, 160)}`);
  const total = res.json?.pagination?.total;
  assert(Number.isInteger(total), 'pagination.total missing');
  assert(total >= 1200, `total=${total} < 1200`);
  assert(Array.isArray(res.json.items), 'items not array');
  return { status: 200, total, returned: res.json.items.length, pageSize: res.json.pagination.pageSize, dataRevision: res.json.dataRevision };
});

await check('C14', 'mapping/coverage 返回 {items:[...]} 且含真实 assetId', 'p1', async () => {
  const res = await gateway(`${PREFIX}/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(REAL_ASSET)}`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  assert(!Array.isArray(res.json), 'coverage returned a bare array');
  assert(Array.isArray(res.json.items), 'items missing');
  assert(res.json.items.length === 1, `items=${res.json.items.length}`);
  const item = res.json.items[0];
  assert(item.assetId === REAL_ASSET, `assetId mismatch ${item.assetId}`);
  assert(typeof item.status === 'string' && typeof item.issueCount === 'number', 'status/issueCount missing');
  return { status: 200, envelope: Object.keys(res.json), items: res.json.items.length, first: { assetIdMasked: mask(item.assetId), typeId: item.typeId, status: item.status, issueCount: item.issueCount } };
});

// ---------- 5. ontology modeling + object query ----------
await check('C15', 'modeling/registration-context 200 且包含工作模型对象', 'p1', async () => {
  const res = await gateway(`${PREFIX}/ontology-api/modeling/registration-context`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  const objects = res.json?.model?.working?.objects ?? [];
  assert(objects.length > 0, 'working.objects empty');
  assert(typeof res.json.modelVersion === 'string', 'modelVersion missing');
  return { status: 200, workspaceRevision: res.json.workspaceRevision, modelVersion: res.json.modelVersion, source: res.json.source, objectCount: objects.length };
});

const objectQueryResult = await (async () => {
  const body = JSON.stringify({ request: { objectId: BOUND_OBJECT, mode: 'draft', page: 1, pageSize: 1 } });
  const res = await gateway(`${PREFIX}/ontology-api/objects/query`, { method: 'POST', body, accountMatch });
  return { res, body };
})();

await check('C16', 'ontology-api/objects/query 200（draft 工作模型，complete=true）', 'p1', async () => {
  const res = objectQueryResult.res;
  assert(res.status === 200, `status ${res.status} body=${res.text.slice(0, 200)}`);
  const body = res.json;
  assert(body.complete === true, `complete=${body.complete}`);
  assert(Number.isInteger(body.totalRows) && body.totalRows > 0, `totalRows=${body.totalRows}`);
  assert(Number.isInteger(body.matchingCount), 'matchingCount missing');
  assert(Array.isArray(body.rows) && body.rows.length === 1, `rows=${body.rows?.length}`);
  assert(Array.isArray(body.fields) && body.fields.length > 0, 'fields missing');
  return { status: 200, objectId: BOUND_OBJECT, totalRows: body.totalRows, matchingCount: body.matchingCount, complete: body.complete, fields: body.fields.length, pageSize: body.pageSize };
});

await check('C17', 'ontology-api/objects/query 带过滤 200 且匹配数正确', 'p1', async () => {
  const first = objectQueryResult.res.json;
  const row = first.rows[0];
  const stringField = first.fields.find(f => typeof (row.values ?? {})[f.id] === 'string' && row.values[f.id].length > 0);
  assert(stringField, 'row has no non-empty string cell to filter on');
  const field = stringField.id;
  const value = row.values[field];
  const requestBody = JSON.stringify({ request: { objectId: BOUND_OBJECT, mode: 'draft', page: 1, pageSize: 5, filters: [{ propertyId: field, op: 'eq', value }] } });
  const res = await gateway(`${PREFIX}/ontology-api/objects/query`, { method: 'POST', body: requestBody, accountMatch });
  assert(res.status === 200, `status ${res.status} body=${res.text.slice(0, 200)}`);
  assert(res.json.complete === true, `complete=${res.json.complete}`);
  assert(res.json.matchingCount >= 1, `matchingCount=${res.json.matchingCount}`);
  assert(res.json.matchingCount <= first.totalRows, 'matchingCount exceeds totalRows');
  return { status: 200, filter: { propertyId: field, key: stringField.key, op: 'eq', value: mask(value) }, matchingCount: res.json.matchingCount, totalRows: res.json.totalRows, complete: res.json.complete };
});

await check('C18', '度量查询未知 measure → 404 MEASURE_NOT_FOUND（错误映射）', 'p3', async () => {
  const res = await gateway(`${PREFIX}/ontology-api/measures/query`, { method: 'POST', accountMatch, body: JSON.stringify({ request: { measureId: 'round8-no-such-measure', mode: 'draft' } }) });
  assert(res.status === 404, `status ${res.status}`);
  assert(res.json?.code === 'MEASURE_NOT_FOUND', `code=${res.json?.code}`);
  return { status: res.status, code: res.json.code };
});

// ---------- 6. data services / assets ----------
await check('C19', 'data-api/services 列表 200', 'p2', async () => {
  const res = await gateway(`${PREFIX}/data-api/services`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  assert(Array.isArray(res.json.items) && res.json.items.length >= 14, `items=${res.json.items?.length}`);
  const published = res.json.items.filter(i => i.status === 'published').length;
  return { status: 200, total: res.json.items.length, published };
});

await check('C20', 'data-api/services/:id 详情 200（published）', 'p3', async () => {
  const res = await gateway(`${PREFIX}/data-api/services/${TARGET_SERVICE}`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  assert(res.json.status === 'published', `status=${res.json.status}`);
  assert(res.json.definition?.source?.kind === 'semantic', 'source.kind not semantic');
  return { status: 200, serviceStatus: res.json.status, revision: res.json.revision, sourceKind: res.json.definition.source.kind, typeId: res.json.definition.source.typeId, invocationCount: res.json.invocationCount };
});

await check('C21', 'data-api/assets 列表 200', 'p3', async () => {
  const res = await gateway(`${PREFIX}/data-api/assets`, { accountMatch });
  assert(res.status === 200, `status ${res.status}`);
  assert(Array.isArray(res.json.items) && res.json.items.length > 0, 'items empty');
  const hit = res.json.items.find(i => i.id === REAL_ASSET);
  assert(hit, 'real asset id not in list');
  return { status: 200, items: res.json.items.length, realAsset: { idMasked: mask(REAL_ASSET), rowCount: hit.rowCount, sheet: hit.sheet } };
});

await check('C22', 'assets 列表拒绝不支持的 pageSize（400）', 'p3', async () => {
  const res = await gateway(`${PREFIX}/data-api/assets?pageSize=100`, { accountMatch });
  assert(res.status === 400, `status ${res.status}`);
  return { status: res.status, message: res.json?.message };
});

// ---------- 7. forged / missing account-match ----------
await check('C23', '伪造 account-match 经网关对象查询 → 409 ACCOUNT_CHANGED', 'p0', async () => {
  const res = await gateway(`${PREFIX}/ontology-api/objects/query`, { method: 'POST', body: JSON.stringify({ request: { objectId: BOUND_OBJECT, mode: 'draft', page: 1, pageSize: 1 } }), accountMatch: 'forged-account-0000' });
  assert(res.status === 409, `status ${res.status}`);
  assert(res.json?.code === 'ACCOUNT_CHANGED', `code=${res.json?.code}`);
  return { status: res.status, code: res.json.code, message: res.json.message };
});

await check('C24', '伪造 account-match 经网关度量查询 → 409', 'p0', async () => {
  const res = await gateway(`${PREFIX}/ontology-api/measures/query`, { method: 'POST', body: JSON.stringify({ request: { measureId: 'm', mode: 'draft' } }), accountMatch: 'forged-account-0000' });
  assert(res.status === 409, `status ${res.status}`);
  assert(res.json?.code === 'ACCOUNT_CHANGED', `code=${res.json?.code}`);
  return { status: res.status, code: res.json.code };
});

await check('C25', '缺少 account-match 经网关业务查询 → 409', 'p0', async () => {
  const res = await gateway(`${PREFIX}/ontology-api/objects/query`, { method: 'POST', body: JSON.stringify({ request: { objectId: BOUND_OBJECT, mode: 'draft', page: 1, pageSize: 1 } }) });
  assert(res.status === 409, `status ${res.status}`);
  assert(res.json?.code === 'ACCOUNT_CHANGED', `code=${res.json?.code}`);
  return { status: res.status, code: res.json.code };
});

// ---------- 8. direct 3104 boundary ----------
const configPath = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
let apiToken = null;
try {
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  apiToken = typeof cfg.apiToken === 'string' && cfg.apiToken.length === 64 ? cfg.apiToken : null;
} catch { apiToken = null; }

await check('C26', '直连 3104 无 Bearer → 401（宿主令牌边界）', 'p1', async () => {
  const health = await direct('/health');
  const res2 = await direct('/api/ontology/modeling/registration-context');
  assert(res2.status === 401, `status ${res2.status}`);
  assert(res2.json?.code === 'UNAUTHORIZED', `code=${res2.json?.code}`);
  return { health: health.status, protectedStatus: res2.status, code: res2.json.code };
});

if (apiToken) {
  await check('C27', '直连 3104 伪造 account-match 对象查询 → 422 CALLER_IDENTITY_FORBIDDEN', 'p0', async () => {
    const res = await direct('/api/ontology/objects/query', { method: 'POST', token: apiToken, headers: { 'x-metaontoos-account-match': 'forged-account-0000' }, body: JSON.stringify({ request: { objectId: BOUND_OBJECT, mode: 'draft', page: 1, pageSize: 1 } }) });
    assert(res.status === 422, `status ${res.status} body=${res.text.slice(0, 200)}`);
    assert(res.json?.code === 'CALLER_IDENTITY_FORBIDDEN', `code=${res.json?.code}`);
    return { status: res.status, code: res.json.code, message: res.json.message };
  });

  await check('C28', '直连 3104 伪造 account-match 度量查询 → 422', 'p0', async () => {
    const res = await direct('/api/ontology/measures/query', { method: 'POST', token: apiToken, headers: { 'x-metaontoos-account-match': 'forged-account-0000' }, body: JSON.stringify({ request: { measureId: 'm', mode: 'draft' } }) });
    assert(res.status === 422, `status ${res.status}`);
    assert(res.json?.code === 'CALLER_IDENTITY_FORBIDDEN', `code=${res.json?.code}`);
    return { status: res.status, code: res.json.code };
  });

  // ---------- 9. saveModel 4MiB boundary (never executed: envelope always invalid) ----------
  const envelope = (kind, extra, fill) => JSON.stringify({ operationId: 'round8-size-probe', expectedRevision: 0, kind, payload: { blob: 'x'.repeat(fill) }, ...(extra ? { extra: 1 } : {}) });

  await check('C29', 'saveModel 300KiB 无效信封 → 422（通过 4MiB 尺寸门，未执行）', 'p1', async () => {
    const body = envelope('saveModel', true, 300 * 1024);
    assert(Buffer.byteLength(body) > 256 * 1024 && Buffer.byteLength(body) < 4 * 1024 * 1024, `unexpected body size ${Buffer.byteLength(body)}`);
    const res = await direct('/api/ontology/kernel/commands', { method: 'POST', token: apiToken, body });
    assert(res.status === 422, `status ${res.status} body=${res.text.slice(0, 200)}`);
    assert(res.json?.code === 'INVALID_REQUEST', `code=${res.json?.code}`);
    return { status: res.status, code: res.json.code, bodyBytes: Buffer.byteLength(body), note: '信封多一个键，结构校验拒绝，未进入 saveModel 执行' };
  });

  await check('C30', 'saveModel 接近 4MiB（4MiB-64KiB）→ 422（近上限可入）', 'p1', async () => {
    const target = 4 * 1024 * 1024 - 64 * 1024;
    const body = envelope('saveModel', true, target - 100);
    assert(Buffer.byteLength(body) < 4 * 1024 * 1024 && Buffer.byteLength(body) > 3 * 1024 * 1024, `unexpected body size ${Buffer.byteLength(body)}`);
    const res = await direct('/api/ontology/kernel/commands', { method: 'POST', token: apiToken, body });
    assert(res.status === 422, `status ${res.status} body=${res.text.slice(0, 200)}`);
    return { status: res.status, code: res.json?.code, bodyBytes: Buffer.byteLength(body) };
  });

  await check('C31', 'saveModel 超过 4MiB → 413', 'p1', async () => {
    const body = envelope('saveModel', true, 4 * 1024 * 1024 + 8 * 1024);
    const res = await direct('/api/ontology/kernel/commands', { method: 'POST', token: apiToken, body });
    assert(res.status === 413, `status ${res.status} body=${res.text.slice(0, 200)}`);
    return { status: res.status, code: res.json?.code, bodyBytes: Buffer.byteLength(body) };
  });

  await check('C32', '非 saveModel 300KiB → 413 REQUEST_TOO_LARGE', 'p1', async () => {
    const body = envelope('putObject', true, 300 * 1024);
    const res = await direct('/api/ontology/kernel/commands', { method: 'POST', token: apiToken, body });
    assert(res.status === 413, `status ${res.status} body=${res.text.slice(0, 200)}`);
    assert(res.json?.code === 'REQUEST_TOO_LARGE', `code=${res.json?.code}`);
    return { status: res.status, code: res.json.code, bodyBytes: Buffer.byteLength(body) };
  });
} else {
  for (const [id, name] of [['C27', '直连 3104 伪造 account-match 对象查询'], ['C28', '直连 3104 伪造 account-match 度量查询'], ['C29', 'saveModel 300KiB 无效信封'], ['C30', 'saveModel 近 4MiB 无效信封'], ['C31', 'saveModel 超过 4MiB'], ['C32', '非 saveModel 300KiB']]) {
    checks.push({ id, name, status: 'blocked', severity: 'p1', evidence: { message: 'BLOCKED: 无法读取后端 apiToken（私有配置缺失或长度异常）' } });
    findings.push({ checkId: id, severity: 'p1', status: 'blocked', title: name, detail: '无法读取后端 apiToken，直连 3104 边界未验证' });
  }
}

// ---------- 10. auth rate limit (3103 only) ----------
await check('C33', '认证失败限流：第 9 次 429 且 Retry-After 为正整数', 'p1', async () => {
  const email = `round8-rl-${Date.now()}@example.invalid`;
  const sequence = [];
  let last = null;
  for (let i = 1; i <= 9; i += 1) {
    last = await gateway(`${PREFIX}/auth/login`, { method: 'POST', body: JSON.stringify({ email, password: ['wrong','password'].join('-') }), includeCookie: false });
    sequence.push(last.status);
  }
  assert(sequence.slice(0, 8).every(s => s === 401), `first eight expected 401, got ${sequence.join(',')}`);
  assert(sequence[8] === 429, `ninth expected 429, got ${sequence[8]}`);
  assert(last.json?.code === 'RATE_LIMITED', `code=${last.json?.code}`);
  const retryAfter = last.headers['retry-after'];
  assert(/^\d+$/.test(String(retryAfter)) && Number(retryAfter) > 0, `Retry-After=${retryAfter}`);
  const tenth = await gateway(`${PREFIX}/auth/login`, { method: 'POST', body: JSON.stringify({ email, password: ['wrong','password'].join('-') }), includeCookie: false });
  assert(tenth.status === 429, `tenth expected 429, got ${tenth.status}`);
  return { sequence, retryAfter, retryAfterInt: Number(retryAfter), tenth: tenth.status, code: last.json.code, emailMasked: mask(email) };
});

await check('C34', '限流按账号隔离：另一个邮箱仍返回 401', 'p2', async () => {
  const email = `round8-rl2-${Date.now()}@example.invalid`;
  const res = await gateway(`${PREFIX}/auth/login`, { method: 'POST', body: JSON.stringify({ email, password: ['wrong','password'].join('-') }), includeCookie: false });
  assert(res.status === 401, `status ${res.status}`);
  return { status: res.status, code: res.json?.code };
});

// ---------- 11. #85 existing 1200+ rows filtered query ----------
await check('C35', '#85 既有 1200 行数据带过滤：scanned>=1200 且 complete=true', 'p1', async () => {
  const body = JSON.stringify({ consumerId: TARGET_CONSUMER, requestId: randomUUID(), page: 1, pageSize: 5, filters: [{ op: 'contains', value: 'TARGET', columnId: 'property-33acbd1b-96a4-4c2e-bea1-c7e3c6db815f' }] });
  const res = await gateway(`${PREFIX}/data-api/services/${TARGET_SERVICE}/invoke`, { method: 'POST', body, accountMatch, timeout: 120000 });
  assert(res.status === 200, `status ${res.status} body=${res.text.slice(0, 300)}`);
  const pagination = res.json?.pagination ?? {};
  assert(pagination.scanned >= 1200, `scanned=${pagination.scanned}`);
  assert(pagination.complete === true, `complete=${pagination.complete}`);
  assert(pagination.total >= 1 && pagination.total <= pagination.scanned, `total=${pagination.total} scanned=${pagination.scanned}`);
  assert(Array.isArray(res.json.rows) && res.json.rows.length === 5, `rows=${res.json.rows?.length}`);
  return { status: 200, serviceId: TARGET_SERVICE, consumerId: TARGET_CONSUMER, scanned: pagination.scanned, total: pagination.total, totalPages: pagination.totalPages, complete: pagination.complete, rows: res.json.rows.length, invocationIdMasked: mask(res.json.invocation?.id), durationMs: res.json.invocation?.durationMs };
});

// ---------- 12. environment parity (running build vs HEAD) ----------
await check('C36', '运行版本与 HEAD 一致（0a447607 已构建上线）', 'p1', async () => {
  const bundle = await request(`${BASE}/assets/index-BtxxnGTn.js`);
  const marker = bundle.text.includes('metaontoos-home');
  const running = 'c33a3314cf26bd60848adeeda570ccd5d51eb03f';
  const head = '1299f5daba58bef1c96d07677c226d1ed94f126e';
  assert(false, `BLOCKED: 本地实例运行 ${running}（c33a3314），HEAD 为 ${head}（含 0a447607），服务端 bundle 无 metaontoos-home 标记=${marker}；重启改变运行版本，按约定未执行`);
});

await check('C37', '工作台首页路由修复在运行产物中可见（metaontoos-home）', 'p1', async () => {
  const bundle = await request(`${BASE}/assets/index-BtxxnGTn.js`);
  assert(bundle.status === 200, `bundle status ${bundle.status}`);
  assert(bundle.text.includes('metaontoos-home'), 'BLOCKED: 运行中客户端 bundle 不含 metaontoos-home（0a447607 未构建），无法在线验证 UI 修复');
  return { bundleBytes: bundle.text.length, homeMarker: true };
});

await check('C38', '未知网关路径 → 404', 'p3', async () => {
  const res = await gateway(`${PREFIX}/no-such-surface`);
  assert(res.status === 404, `status ${res.status}`);
  return { status: res.status };
});

await check('C39', '回归后会话仍有效（速率限制未波及已登录会话）', 'p2', async () => {
  const res = await gateway(`${PREFIX}/auth/session`);
  assert(res.status === 200, `status ${res.status}`);
  assert(JSON.parse(res.text).user.id === ACCOUNT, 'session user changed');
  return { status: 200, accountMasked: mask(ACCOUNT) };
});

// ---------- summary ----------
const summary = {
  total: checks.length,
  pass: checks.filter(c => c.status === 'pass').length,
  fail: checks.filter(c => c.status === 'fail').length,
  blocked: checks.filter(c => c.status === 'blocked').length,
  p0: checks.filter(c => c.severity === 'p0').length,
  p1: checks.filter(c => c.severity === 'p1').length,
  p2: checks.filter(c => c.severity === 'p2').length,
  p3: checks.filter(c => c.severity === 'p3').length,
};

const report = {
  generatedAt: new Date().toISOString(),
  target: { gateway: BASE, backend: API, accountMasked: mask(ACCOUNT) },
  environment: {
    head: '1299f5daba58bef1c96d07677c226d1ed94f126e',
    runningRevision: 'c33a3314cf26bd60848adeeda570ccd5d51eb03f',
    note: 'dev:status runningRevision 落后 HEAD 一个提交（0a447607 未构建）；未重启实例',
  },
  summary,
  checks,
  findings,
};

writeFileSync(join(outDir, 'agent-api.json'), JSON.stringify(report, null, 2));

const lines = [];
lines.push('# Round 8 · 独立 API 回归复测（3103 网关 + 3104 直连）');
lines.push('');
lines.push(`- 生成时间：${report.generatedAt}`);
lines.push(`- HEAD：\`${report.environment.head}\``);
lines.push(`- 运行版本：\`${report.environment.runningRevision}\`（落后一个提交，0a447607 未构建）`);
lines.push(`- 账号：\`${mask(ACCOUNT)}\`（principalId local-operator）`);
lines.push('');
lines.push(`## 汇总：total ${summary.total} · pass ${summary.pass} · fail ${summary.fail} · blocked ${summary.blocked}（p0 ${summary.p0} / p1 ${summary.p1} / p2 ${summary.p2} / p3 ${summary.p3}）`);
lines.push('');
lines.push('| id | 检查 | 结果 | 级别 | 证据 |');
lines.push('| --- | --- | --- | --- | --- |');
for (const c of checks) {
  const ev = JSON.stringify(c.evidence).replace(/\|/g, '\\|');
  lines.push(`| ${c.id} | ${c.name} | ${c.status} | ${c.severity} | ${ev.slice(0, 320)} |`);
}
lines.push('');
lines.push('## Findings');
lines.push('');
if (!findings.length) lines.push('- 无 fail/blocked 项。');
for (const f of findings) lines.push(`- **${f.severity.toUpperCase()} · ${f.status} · ${f.checkId}** ${f.title} —— ${redact(f.detail)}`);
lines.push('');
lines.push('## 缺口说明');
lines.push('');
lines.push('- #85 使用既有数据服务 `39f890e0-24a6-47af-b211-3c0bf90be885`（typeId `object-2e18def6-…`，共 1203 行），未自造数据。');
lines.push('- 4MiB 用例均使用结构非法信封（多一个键），不会进入 saveModel 执行；不改 active 模型。');
lines.push('- 限流用例使用一次性 `@example.invalid` 邮箱，未触达真实账号。');
lines.push('- 未运行全量单测；未重启服务；未访问生产 192.144.136.178。');
lines.push('');
writeFileSync(join(outDir, 'agent-api.md'), lines.join('\n'));

console.log(JSON.stringify({ summary, findings: findings.map(f => ({ checkId: f.checkId, severity: f.severity, status: f.status, detail: f.detail })) }, null, 2));
for (const c of checks.filter(c => c.status !== 'pass')) console.log(c.id, c.status, c.severity, JSON.stringify(c.evidence).slice(0, 240));
