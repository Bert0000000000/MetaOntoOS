// Round11 API acceptance probe (read-only except one throwaway columnar snapshot).
// Session cookie is kept in memory; artifacts never contain cookie or raw Set-Cookie values.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const FORGED = '11111111-1111-4111-8111-111111111111';
const EVID = path.join(import.meta.dirname, 'evidence-api11');
fs.mkdirSync(EVID, { recursive: true });

const state = { cookie: '', login: null };
const checks = [];
const transcript = {};
const created = { snapshotId: null };

function compact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return { arrayLength: value.length, sample: value.slice(0, 4).map((v) => compact(v, depth + 1)) };
  if (typeof value === 'object') {
    if (depth >= 2) return { keys: Object.keys(value).slice(0, 20) };
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 30)) {
      if (typeof v === 'string' && v.length > 240) out[k] = v.slice(0, 240) + '…';
      else if (typeof v === 'object') out[k] = compact(v, depth + 1);
      else out[k] = v;
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) return value.slice(0, 500) + '…';
  return value;
}

function record(id, name, expected, actual, ok, evidence, extra = {}) {
  const entry = {
    id,
    name,
    expected,
    actual,
    status: ok ? 'pass' : 'fail',
    severity: extra.severity ?? 'P2',
    evidence: compact(evidence),
    ...(extra.note ? { note: extra.note } : {}),
  };
  checks.push(entry);
  console.log(`[${entry.status.toUpperCase()}] ${id} ${name} :: ${String(actual).slice(0, 180)}`);
  return entry;
}

async function call(method, urlPath, { cookie = state.cookie, account = ACCOUNT, origin = method === 'GET' ? null : BASE, body, headers = {}, root = false } = {}) {
  const h = { accept: 'application/json, text/html', ...headers };
  if (cookie) h.cookie = cookie;
  if (account) h['x-metaontoos-account-match'] = account;
  if (origin) h.origin = origin;
  if (body !== undefined) h['content-type'] = 'application/json';
  const started = Date.now();
  let status = 0, text = '', error = null, res = null;
  try {
    res = await fetch((root ? BASE : BASE + PREFIX) + urlPath, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    status = res.status;
    text = await res.text();
  } catch (e) {
    error = String(e?.name ?? e?.message ?? e);
  }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* html/plain */ }
  return {
    method, path: urlPath, status, durationMs: Date.now() - started,
    contentType: res?.headers.get('content-type') ?? null,
    setCookieCount: res?.headers.getSetCookie?.().length ?? 0,
    body: json ?? text.slice(0, 2000),
    ...(error ? { error } : {}),
  };
}

// ---------- 1. session ----------
{
  const r = await fetch(BASE + PREFIX + '/auth/dev-login', { redirect: 'manual', headers: { origin: BASE, accept: 'text/html,application/json' } });
  const setCookies = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
  const session = setCookies.find((c) => c.startsWith('metaontoos_session=')) ?? '';
  let bodyText = '';
  try { bodyText = (await r.text()).slice(0, 200); } catch { /* drained */ }
  state.cookie = session;
  state.login = { status: r.status, location: r.headers.get('location'), setCookieCount: setCookies.length, hasSession: Boolean(session), bodyText };
  transcript.login = { ...state.login, bodyText: undefined };
  const ok = r.status === 303 && Boolean(session) && String(r.headers.get('location')).endsWith('/workbench');
  record('S11-01', 'dev-login 取得会话（303 + metaontoos_session + Location /workbench）',
    '303, 有 metaontoos_session Cookie, Location 指向 /workbench',
    `status=${r.status}, setCookie=${setCookies.length}, location=${r.headers.get('location')}`,
    ok, transcript.login, { severity: 'P0' });
  if (!session) {
    fs.writeFileSync(path.join(EVID, 'api11-raw.json'), JSON.stringify({ at: new Date().toISOString(), login: transcript.login, checks }, null, 2));
    console.error('dev-login gave no session cookie; aborting');
    process.exit(2);
  }
}

const G = (p, opts = {}) => call('GET', p, opts);
const P = (p, body, opts = {}) => call('POST', p, { body, ...opts });

// ---------- 2. auth config / runtime / workbench ----------
{
  const r = await G('/auth/config', { account: null });
  transcript['auth-config'] = r;
  const body = r.body ?? {};
  const hasBootstrapEmail = JSON.stringify(body).includes('bootstrapEmail');
  const ok = r.status === 200 && !hasBootstrapEmail && typeof body.bootstrapRequired === 'boolean';
  record('S11-02', '/auth/config 无 bootstrapEmail', '200 且响应不含 bootstrapEmail 字段',
    `status=${r.status}, keys=${body && typeof body === 'object' ? Object.keys(body).join('|') : 'n/a'}, bootstrapRequired=${body?.bootstrapRequired}`,
    ok, r, { severity: 'P0' });
}
{
  const r = await G('/dsh-runtime', { account: null });
  transcript['dsh-runtime'] = r;
  const b = r.body ?? {};
  const ok = r.status === 200 && b.status === 'applied' && Number.isInteger(b.appliedVersion);
  record('S11-03', '/dsh-runtime 仅凭 Cookie 可读', '200 且 status=applied，含 appliedVersion',
    `status=${r.status}, status=${b.status}, appliedVersion=${b.appliedVersion}, publishedVersion=${b.publishedVersion}`,
    ok, r, { severity: 'P1' });
}
{
  const r = await G('/dsh-version', { account: null });
  transcript['dsh-version'] = r;
  const b = r.body ?? {};
  const ok = r.status === 200 && typeof b.current === 'string' && b.current.length > 0;
  record('S11-04', '/dsh-version 仅凭 Cookie 可读', '200 且 current 为非空版本串',
    `status=${r.status}, current=${b.current}, packageName=${b.packageName}`, ok, r, { severity: 'P1' });
}
{
  const r = await G('/dsh-runtime', { account: FORGED, headers: { 'x-metaontoos-account-match': FORGED } });
  transcript['dsh-runtime-forged'] = r;
  const ok = [403, 409].includes(r.status);
  record('S11-05', '/dsh-runtime 带伪造 account-match 不应 200', '403 或 409（拒绝伪造账号绑定）',
    `status=${r.status}, code=${r.body?.code ?? ''}`,
    ok, r, {
      severity: 'P3',
      note: ok ? '与验收预期一致' : '实际 200：源码 personal-runtime-gateway.mjs 对 /dsh-runtime、/dsh-version 有意不校验 account-match（#92 UI-03），与业务 API 的 409 语义不同；round10 已记录该设计差异，非本轮回归',
    });
}
{
  const r = await G('/workbench', { root: true, account: null });
  transcript.workbench = r;
  const html = typeof r.body === 'string' ? r.body : '';
  const ok = r.status === 200 && String(r.contentType).includes('text/html') && html.length > 1000;
  record('S11-06', '/workbench 返回工作台外壳', '200 + text/html + 非空 HTML',
    `status=${r.status}, contentType=${r.contentType}, htmlBytes=${html.length}`, ok, r, { severity: 'P0' });
}

// ---------- 3. shared history limits ----------
{
  const r = await G('/shared-api/history?limit=5');
  transcript['history-5'] = r;
  const arr = Array.isArray(r.body) ? r.body : [];
  const ok = r.status === 200 && arr.length === 5 && arr.every((x) => Number.isInteger(x?.revision) && typeof x?.action === 'string');
  record('H11-01', '/shared-api/history?limit=5', '200，数组长度 5，元素含 revision/action',
    `status=${r.status}, length=${arr.length}, actions=${arr.slice(0, 5).map((x) => x?.action).join(',')}`,
    ok, { status: r.status, durationMs: r.durationMs, summary: arr.slice(0, 5).map((x) => ({ revision: x?.revision, action: x?.action, at: x?.at })) },
    { severity: 'P0' });
}
for (const [id, q, label] of [
  ['H11-02', 'limit=0', '0'],
  ['H11-03', 'limit=abc', 'abc'],
  ['H11-04', 'limit=501', '501'],
]) {
  const r = await G('/shared-api/history?' + q);
  transcript['history-' + label] = r;
  const ok = r.status === 400;
  record(id, `/shared-api/history?${q} 参数校验`, '400',
    `status=${r.status}, message=${typeof r.body?.message === 'string' ? r.body.message.slice(0, 60) : ''}`,
    ok, r, { severity: 'P1' });
}

// ---------- 4. columnar snapshot lifecycle ----------
let assetId = null;
let createdSnapshot = null;
{
  const r = await G('/data-api/columnar');
  transcript['columnar-list'] = r;
  const items = r.body?.items ?? [];
  const ok = r.status === 200 && Array.isArray(items) && items.length > 0;
  record('C11-01', 'GET /data-api/columnar 快照列表', '200 且 items 为非空数组',
    `status=${r.status}, count=${items.length}`, ok, { status: r.status, count: items.length, first: items.slice(0, 5).map((s) => ({ id: s.id, kind: s.sourceKind, rows: s.rowCount })) }, { severity: 'P1' });
}
{
  // Pick the 3-row demo asset used by the existing asset snapshot; fall back to any small table.
  const r = await G('/data-api/assets?page=1&pageSize=20');
  transcript['assets'] = { status: r.status, durationMs: r.durationMs };
  const items = r.body?.items ?? [];
  const demo = items.find((a) => a?.name === '演示设备台账' && a?.kind === 'table');
  const small = items.find((a) => a?.kind === 'table' && Number(a?.rowCount) > 0 && Number(a?.rowCount) <= 10);
  const chosen = demo ?? small;
  assetId = chosen?.assetId ?? chosen?.id ?? null;
  record('C11-02', '选择可导出的本地小表资产', '存在 3 行 demo 表（或 <=10 行 table）',
    `status=${r.status}, chosen=${assetId}, name=${chosen?.name}, rows=${chosen?.rowCount}`,
    r.status === 200 && Boolean(assetId), { status: r.status, count: items.length, chosen: { id: assetId, name: chosen?.name, rowCount: chosen?.rowCount } }, { severity: 'P2' });
}
if (assetId) {
  const r = await P('/data-api/columnar', { sourceKind: 'asset', assetId });
  transcript['columnar-create'] = r;
  const b = r.body ?? {};
  created.snapshotId = b.id ?? null;
  const ok = r.status === 200 && typeof b.id === 'string' && b.sourceKind === 'asset' && b.rowCount === 3;
  record('C11-03', '新建本地 columnar 快照（asset 来源）', '200，id 为 UUID、sourceKind=asset、rowCount=3',
    `status=${r.status}, id=${b.id}, sourceKind=${b.sourceKind}, rowCount=${b.rowCount}, sha256=${String(b.sha256).slice(0, 12)}…`,
    ok, r, { severity: 'P1' });
}
if (created.snapshotId) {
  const r = await P(`/data-api/columnar/${created.snapshotId}/verify`, {});
  transcript['columnar-verify'] = r;
  const ok = r.status === 200 && r.body?.match === true;
  record('C11-04', '新建快照自校验', '200 且 match=true',
    `status=${r.status}, match=${r.body?.match}, rows=${r.body?.rowCount}`, ok, r, { severity: 'P2' });
}
{
  const r = await G('/data-api/columnar?sourceKind=compute-result');
  transcript['columnar-compute'] = r;
  const items = r.body?.items ?? [];
  const ok = r.status === 200 && items.length > 0 && items.every((s) => s.sourceKind === 'compute-result');
  record('C11-05', 'GET /data-api/columnar?sourceKind=compute-result', '200，items 非空且全部 sourceKind=compute-result',
    `status=${r.status}, count=${items.length}, kinds=${[...new Set(items.map((s) => s.sourceKind))].join(',')}`, ok, { status: r.status, count: items.length }, { severity: 'P0' });
}
{
  const r = await G('/data-api/columnar?sourceKind=bad');
  transcript['columnar-bad'] = r;
  const ok = r.status === 400;
  record('C11-06', 'GET /data-api/columnar?sourceKind=bad', '400',
    `status=${r.status}, message=${typeof r.body?.message === 'string' ? r.body.message.slice(0, 60) : ''}`, ok, r, { severity: 'P1' });
}
if (created.snapshotId) {
  // DELETE intentionally sends no Origin and no Sec-Fetch-Site: same-origin delete path per acceptance brief.
  const r = await call('DELETE', `/data-api/columnar/${created.snapshotId}`, { origin: null });
  transcript['columnar-delete'] = r;
  const ok = r.status === 200 && r.body?.deleted === true && r.body?.objectRetained === true;
  record('C11-07', '无 Origin DELETE 新建快照（经 3103）', '200 且 deleted=true, objectRetained=true',
    `status=${r.status}, body=${JSON.stringify(r.body).slice(0, 160)}`, ok, r, { severity: 'P0' });

  const again = await call('DELETE', `/data-api/columnar/${created.snapshotId}`, { origin: null });
  transcript['columnar-delete-again'] = again;
  const ok2 = again.status === 404;
  record('C11-08', '重复 DELETE 同一快照返回 404', '404（COLUMNAR_NOT_FOUND）',
    `status=${again.status}, code=${again.body?.code ?? ''}`, ok2, again, { severity: 'P1' });

  const list = await G('/data-api/columnar');
  transcript['columnar-list-after'] = { status: list.status };
  const ids = (list.body?.items ?? []).map((s) => s.id);
  const ok3 = list.status === 200 && !ids.includes(created.snapshotId);
  record('C11-09', '删除后快照清单不再包含该 id', '200 且 items 不含已删 id',
    `status=${list.status}, count=${ids.length}, containsDeleted=${ids.includes(created.snapshotId)}`, ok3, { status: list.status, count: ids.length }, { severity: 'P2' });
}

// ---------- 5. evaluate ----------
for (const [id, amount, expect, label] of [
  ['E11-01', -1, 'deny', 'amount=-1'],
  ['E11-02', '1', 'deny', 'amount="1"（字符串）'],
  ['E11-03', 0, 'allow', 'amount=0'],
]) {
  const r = await P('/shared-api/evaluate', { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount });
  transcript['evaluate-' + id] = r;
  const b = r.body ?? {};
  const ok = r.status === 200 && b.decision === expect && b.access === (expect === 'allow');
  record(id, `POST /shared-api/evaluate ${label}`, `200 且 decision=${expect}, access=${expect === 'allow'}`,
    `status=${r.status}, decision=${b.decision}, access=${b.access}, reason=${String(b.reason ?? '').slice(0, 50)}`,
    ok, r, { severity: id === 'E11-01' ? 'P0' : 'P2' });
}

// ---------- 6. semantic / ontology readiness ----------
{
  const r = await G('/semantic-data-api/status');
  transcript['semantic-status'] = r;
  const b = r.body ?? {};
  const ok = r.status === 200 && b.state === 'ready';
  record('O11-01', '/semantic-data-api/status 就绪', '200 且 state=ready',
    `status=${r.status}, state=${b.state}, engine=${b.engine}`, ok, r, { severity: 'P0' });
}
{
  const r = await G('/ontology-api/modeling/registration-context');
  transcript['registration-context'] = r;
  const b = r.body ?? {};
  const ok = r.status === 200 && Number.isInteger(b.revision) && typeof b.digest === 'string' && b.modelId !== undefined;
  record('O11-02', '/ontology-api/modeling/registration-context', '200，含 revision/digest/modelId',
    `status=${r.status}, revision=${b.revision}, modelId=${b.modelId}, digest=${String(b.digest).slice(0, 12)}…`,
    ok, r, { severity: 'P0' });
}
{
  const r = await G('/ontology-api/modeling/registration-context', { cookie: null });
  transcript['registration-context-anon'] = r;
  const ok = r.status === 401;
  record('O11-03', 'registration-context 无 Cookie 必须 401', '401',
    `status=${r.status}, code=${r.body?.code ?? ''}`, ok, r, { severity: 'P1' });
}

// ---------- 7. auth negatives / hygiene ----------
{
  const r = await G('/data-api/assets?page=1&pageSize=1', { cookie: null });
  transcript['biz-anon'] = r;
  const ok = r.status === 401;
  record('A11-01', '业务 API 无 Cookie 拒绝', '401',
    `status=${r.status}, code=${r.body?.code ?? ''}`, ok, { status: r.status, code: r.body?.code }, { severity: 'P0' });
}
{
  const r = await G('/data-api/assets?page=1&pageSize=1', { account: FORGED, headers: { 'x-metaontoos-account-match': FORGED } });
  transcript['biz-forged'] = r;
  const ok = r.status === 409 && r.body?.code === 'ACCOUNT_CHANGED';
  record('A11-02', '业务 API 伪造 account-match 拒绝', '409 ACCOUNT_CHANGED',
    `status=${r.status}, code=${r.body?.code ?? ''}`, ok, { status: r.status, code: r.body?.code }, { severity: 'P0' });
}
{
  const r = await G('/data-api/assets?page=1&pageSize=1', { account: null });
  transcript['biz-missing-header'] = r;
  const ok = r.status === 409;
  record('A11-03', '业务 API 缺 account-match 拒绝', '409',
    `status=${r.status}, code=${r.body?.code ?? ''}`, ok, { status: r.status, code: r.body?.code }, { severity: 'P1' });
}
{
  const r = await P('/data-api/columnar', {}, { origin: 'https://evil.example' });
  transcript['biz-cross-origin'] = r;
  const ok = r.status === 403;
  record('A11-04', '跨源 POST 被宿主拒绝', '403',
    `status=${r.status}, message=${typeof r.body?.message === 'string' ? r.body.message.slice(0, 50) : ''}`, ok, r, { severity: 'P0' });
}
{
  const apiResponses = Object.entries(transcript).filter(([k, v]) => v && typeof v === 'object' && 'status' in v && k !== 'login');
  const withSetCookie = apiResponses.filter(([, v]) => Number(v.setCookieCount ?? 0) > 0 || v.hasSession === true).map(([k]) => k);
  const ok = withSetCookie.length === 0;
  record('A11-05', 'API 响应不回写 Set-Cookie', '除 dev-login 外无 Set-Cookie',
    `checked=${apiResponses.length}, withSetCookie=${withSetCookie.join(',') || 'none'}`, ok, { checked: apiResponses.length, withSetCookie }, { severity: 'P1' });
}

fs.writeFileSync(path.join(EVID, 'api11-raw.json'), JSON.stringify({
  at: new Date().toISOString(),
  login: transcript.login,
  created,
  checks,
  transcript: Object.fromEntries(Object.entries(transcript).map(([k, v]) => [k, v && typeof v === 'object' && 'body' in v ? { status: v.status, durationMs: v.durationMs, body: compact(v.body), error: v.error } : v])),
}, null, 2));
console.log(`\nprobe done: checks=${checks.length} pass=${checks.filter((c) => c.status === 'pass').length} fail=${checks.filter((c) => c.status === 'fail').length}`);
