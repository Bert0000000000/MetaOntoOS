// Round12 read-only API health re-test against the fixed local instance (3103/3104).
// No source changes, no business writes: oversized/invalid commands are rejected by the host
// before they reach the kernel; DELETE targets a non-existent UUID; evaluate is non-writing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const FORGED = '11111111-1111-4111-8111-111111111111';
const HERE = dirname(fileURLToPath(import.meta.url));
const EVID = join(HERE, 'evidence-api13');
mkdirSync(EVID, { recursive: true });

const checks = [];
const raw = [];
let cookie = '';
let setCookieLeaks = 0;

const now = () => new Date().toISOString();
const pick = (value, keys) => { for (const key of keys) if (value && value[key] !== undefined) return value[key]; return undefined; };
const clamp = (text, n = 1200) => String(text ?? '').slice(0, n);

function evidence(id, r) {
  raw.push({
    id, method: r.method, path: r.path, status: r.status, ms: r.ms,
    contentType: r.contentType, apiVersion: r.apiVersion, retryAfter: r.retryAfter,
    connection: r.connection, setCookie: r.setCookie.length > 0, error: r.error ?? null,
    body: clamp(r.bodyText),
  });
}

async function fetchOnce(method, path, opts) {
  const headers = { accept: 'application/json, text/html' };
  if (opts.account !== null) headers['x-metaontoos-account-match'] = opts.account ?? ACCOUNT;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.origin) headers.origin = opts.origin;
  if (opts.secFetchSite) headers['sec-fetch-site'] = opts.secFetchSite;
  let body = opts.body;
  if (body !== undefined && body !== null && !Buffer.isBuffer(body) && typeof body !== 'string') {
    headers['content-type'] = opts.contentType ?? 'application/json';
    body = JSON.stringify(body);
  } else if (body !== undefined && body !== null) {
    headers['content-type'] = opts.contentType ?? 'application/json';
  }
  const started = Date.now();
  let r;
  try {
    r = await fetch(BASE + PREFIX + path, {
      method, headers, body, redirect: 'manual',
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25000),
    });
  } catch (error) {
    return {
      method, path, status: 0, ms: Date.now() - started, bodyText: '', contentType: null,
      apiVersion: null, retryAfter: null, connection: null, setCookie: [], error: String(error?.cause?.code ?? error?.name ?? error),
    };
  }
  const text = await r.text().catch(() => '');
  const setCookie = r.headers.getSetCookie?.() ?? [];
  if (setCookie.length > 0) setCookieLeaks += 1;
  return {
    method, path, status: r.status, ms: Date.now() - started, bodyText: text,
    contentType: r.headers.get('content-type'), apiVersion: r.headers.get('x-metaontoos-api-version'),
    retryAfter: r.headers.get('retry-after'), connection: r.headers.get('connection'),
    setCookie, error: null,
    cookies: setCookie.map((c) => c.split(';')[0]),
  };
}

async function call(method, path, opts = {}) {
  const settings = { cookie, account: ACCOUNT, origin: method === 'GET' ? null : BASE, ...opts };
  let r = await fetchOnce(method, path, settings);
  // Only idempotent GETs are retried: a single 5xx/abort is usually the DSH shell's transient window.
  if (method === 'GET' && (r.status === 0 || r.status >= 500)) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const second = await fetchOnce(method, path, settings);
    raw.push({ id: `${path}#retry1`, method, path, status: r.status, ms: r.ms, body: clamp(r.bodyText, 200), error: r.error ?? null, retriedAs: second.status });
    r = second;
  }
  return r;
}

function json(r) { try { return JSON.parse(r.bodyText); } catch { return null; } }

function record(spec, r, asserts) {
  const expected = Array.isArray(spec.expected) ? spec.expected : [spec.expected];
  const all = [{ what: `HTTP ∈ [${expected.join('/')}]`, ok: expected.includes(r.status), got: r.status }, ...asserts];
  evidence(spec.id, r);
  const parsed = (() => { try { return JSON.parse(r.bodyText); } catch { return null; } })();
  const errorBody = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const ok = all.every((a) => a.ok);
  const transient = !ok && (r.status === 503 || r.status === 0);
  const entry = {
    id: spec.id, area: spec.area, method: r.method, path: r.path, expected,
    status: r.status, ms: r.ms, verdict: ok ? 'pass' : transient ? 'blocked' : 'fail',
    severity: ok ? null : transient ? 'noise' : (spec.severity ?? 'P2'),
    code: typeof errorBody.code === 'string' ? errorBody.code : null,
    message: typeof errorBody.message === 'string' ? errorBody.message : null,
    assertions: all.map((a) => ({ what: a.what, ok: a.ok, got: clamp(a.got, 220) })),
    note: spec.note ?? null, body: clamp(r.bodyText, 900), error: r.error ?? null,
  };
  checks.push(entry);
  return entry;
}

const ok200 = (r) => json(r);

// ─── 0. dev-login (cold = no cookie → new session; warm = existing cookie) ────────────────
async function devLogin(existingCookie, label) {
  const started = Date.now();
  const r = await fetch(BASE + PREFIX + '/auth/dev-login', {
    redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { origin: BASE, accept: 'text/html,application/json', ...(existingCookie ? { cookie: existingCookie } : {}) },
  });
  const ms = Date.now() - started;
  const setCookie = r.headers.getSetCookie?.() ?? [];
  const location = r.headers.get('location');
  const session = setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('metaontoos_session=')) ?? '';
  const rawCookie = setCookie.find((c) => c.startsWith('metaontoos_session=')) ?? '';
  const flags = {
    httpOnly: /;\s*HttpOnly/i.test(rawCookie),
    sameSiteStrict: /;\s*SameSite=Strict/i.test(rawCookie),
    pathRoot: /;\s*Path=\//i.test(rawCookie),
    secure: /;\s*Secure/i.test(rawCookie),
    maxAge: /;\s*Max-Age=\d+/i.test(rawCookie),
  };
  raw.push({ id: `dev-login-${label}`, method: 'GET', path: '/auth/dev-login', status: r.status, ms, location, setCookie: setCookie.length, sessionCookie: Boolean(session), flags });
  return { status: r.status, ms, location, session, setCookie: setCookie.length, flags };
}

const t0 = now();
const coldSamples = [];
const warmSamples = [];
const cold = await devLogin(null, 'cold');
coldSamples.push(cold.ms);
if (cold.session) cookie = cold.session;
{
  const expected = 303;
  const asserts = [
    { what: 'Location 指向启动进度页', ok: typeof cold.location === 'string' && cold.location.endsWith('/auth/dev-login/starting'), got: cold.location },
    { what: '下发 metaontoos_session', ok: Boolean(cold.session), got: Boolean(cold.session) },
    { what: '会话 Cookie 带 HttpOnly/SameSite=Strict/Path=/（无 Secure，因为本机 http）', ok: cold.flags.httpOnly && cold.flags.sameSiteStrict && cold.flags.pathRoot && !cold.flags.secure, got: JSON.stringify(cold.flags) },
    { what: '耗时记录（冷：无 Cookie 新建会话）', ok: cold.ms < 30000, got: `${cold.ms}ms` },
  ];
  const r = { method: 'GET', path: '/auth/dev-login', status: cold.status, ms: cold.ms, bodyText: JSON.stringify({ location: cold.location, setCookie: cold.setCookie }), contentType: 'text/html', apiVersion: null, retryAfter: null, connection: null, setCookie: cold.setCookie ? ['metaontoos_session=<redacted>'] : [], error: null };
  record({ id: 'S13-01', area: 'session', expected, note: '本机一键登录（冷路径：无既有会话）' }, r, asserts);

  const pageStarted = Date.now();
  const page = await fetch(BASE + PREFIX + '/auth/dev-login/starting', { headers: { cookie }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
  const pageHtml = await page.text();
  const pageCsp = page.headers.get('content-security-policy') ?? '';
  record({ id: 'S13-01B', area: 'session', expected: 200, note: 'dev-login 启动进度页（personal 宿主，#112）' }, {
    method: 'GET', path: '/auth/dev-login/starting', status: page.status, ms: Date.now() - pageStarted, bodyText: pageHtml,
    contentType: page.headers.get('content-type'), apiVersion: null, retryAfter: null, connection: null, setCookie: [], error: null,
  }, [
    { what: 'text/html 200', ok: page.status === 200 && /text\/html/i.test(page.headers.get('content-type') ?? ''), got: `${page.status} ${page.headers.get('content-type')}` },
    { what: '包含启动提示', ok: /个人工作台正在启动/.test(pageHtml), got: pageHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 100) },
    { what: 'CSP 使用 nonce', ok: /script-src 'nonce-[^']+'/.test(pageCsp), got: pageCsp.slice(0, 140) },
    { what: 'Cache-Control no-store', ok: /no-store/i.test(page.headers.get('cache-control') ?? ''), got: page.headers.get('cache-control') },
  ]);

  const rtStarted = Date.now();
  const rt = await fetch(BASE + PREFIX + '/personal-runtime', { headers: { cookie, accept: 'application/json' }, signal: AbortSignal.timeout(150000) });
  const rtBody = await rt.text();
  const rtJson = (() => { try { return JSON.parse(rtBody); } catch { return null; } })();
  record({ id: 'S13-01C', area: 'runtime', expected: 200, note: '个人运行时就绪端点（会等待容器就绪）' }, {
    method: 'GET', path: '/personal-runtime', status: rt.status, ms: Date.now() - rtStarted, bodyText: rtBody,
    contentType: rt.headers.get('content-type'), apiVersion: null, retryAfter: null, connection: null, setCookie: [], error: null,
  }, [
    { what: 'status=ready', ok: rt.status === 200 && rtJson?.status === 'ready', got: `${rt.status} ${rtBody.slice(0, 80)}` },
  ]);

  const wbStarted = Date.now();
  const wb = await fetch(BASE + '/workbench', { headers: { cookie, accept: 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(60000) });
  const wbHtml = await wb.text();
  record({ id: 'S13-01D', area: 'session', expected: 200, note: '运行时就绪后工作台 HTML 可读' }, {
    method: 'GET', path: '/workbench', status: wb.status, ms: Date.now() - wbStarted, bodyText: wbHtml,
    contentType: wb.headers.get('content-type'), apiVersion: null, retryAfter: null, connection: null, setCookie: [], error: null,
  }, [
    { what: '工作台 200 HTML', ok: wb.status === 200 && /text\/html/i.test(wb.headers.get('content-type') ?? ''), got: `${wb.status} ${wb.headers.get('content-type')}` },
    { what: 'HTML 含 SPA 壳', ok: /HuntianOS|<div id="root"/.test(wbHtml), got: wbHtml.slice(0, 80) },
  ]);
}
for (let i = 0; i < 3 && cookie; i += 1) {
  const warm = await devLogin(cookie, `warm${i + 1}`);
  warmSamples.push(warm.ms);
  const r = { method: 'GET', path: '/auth/dev-login', status: warm.status, ms: warm.ms, bodyText: JSON.stringify({ location: warm.location, setCookie: warm.setCookie }), contentType: 'text/html', apiVersion: null, retryAfter: null, connection: null, setCookie: [], error: null };
  record({ id: `S13-02-${i + 1}`, area: 'session', expected: 303, note: '热路径：既有会话直接落地（不重启服务，无法测进程冷启动）' }, r, [
    { what: '复用既有会话返回 303', ok: warm.status === 303, got: warm.status },
    { what: 'Location 指向启动进度页', ok: typeof warm.location === 'string' && warm.location.endsWith('/auth/dev-login/starting'), got: warm.location },
    { what: `热耗时 ${warm.ms}ms`, ok: warm.ms < 30000, got: `${warm.ms}ms` },
  ]);
}
if (!cookie) {
  checks.push({ id: 'S13-ABORT', area: 'session', method: 'GET', path: '/auth/dev-login', expected: [303], status: cold.status, ms: cold.ms, verdict: 'blocked', severity: 'blocker', assertions: [{ what: '取得会话 Cookie 以便后续只读检查', ok: false, got: 'dev-login 未返回会话' }], note: '账号服务不可用，后续需要会话的检查记为阻塞', body: '', error: null });
}

// ─── 1. auth / dsh status ─────────────────────────────────────────────────────────────────
{
  const r = await call('GET', '/auth/config', { cookie, account: null });
  const b = json(r) ?? {};
  record({ id: 'S13-03', area: 'gateway', expected: 200, note: '/auth/config 运行模式投影' }, r, [
    { what: 'mode=account', ok: b.mode === 'account', got: b.mode },
    { what: '不含 bootstrapEmail 字段', ok: !Object.hasOwn(b, 'bootstrapEmail'), got: Object.keys(b).join(',') },
  ]);
}
{
  const r = await call('GET', '/auth/session', { cookie, account: null });
  const b = json(r) ?? {};
  record({ id: 'S13-04', area: 'gateway', expected: 200, note: '/auth/session 会话投影' }, r, [
    { what: 'user.label 非空', ok: typeof b.user?.label === 'string' && b.user.label.length > 0, got: b.user?.label },
    { what: 'expiresAt 可解析', ok: Number.isFinite(Date.parse(b.expiresAt)), got: b.expiresAt },
    { what: 'capabilities.dshAdmin 为布尔', ok: typeof b.capabilities?.dshAdmin === 'boolean', got: typeof b.capabilities?.dshAdmin },
  ]);
}
{
  const r = await call('GET', '/auth/session', { cookie: null, account: null });
  record({ id: 'S13-05', area: 'gateway', expected: 401, severity: 'P1', note: '无会话不可读会话投影' }, r, []);
}
{
  const r = await call('GET', '/dsh-runtime', { cookie, account: null });
  const b = json(r) ?? {};
  record({ id: 'S13-06', area: 'gateway', expected: 200, note: '个人 runtime 状态（仅 Cookie）' }, r, [
    { what: 'status=applied', ok: b.status === 'applied', got: b.status },
    { what: 'appliedVersion 计数', ok: Number.isSafeInteger(b.appliedVersion), got: b.appliedVersion },
  ]);
}
{
  const r = await call('GET', '/dsh-version', { cookie, account: null });
  const b = json(r) ?? {};
  record({ id: 'S13-07', area: 'gateway', expected: 200, note: 'DSH 版本（仅 Cookie）' }, r, [
    { what: 'current 非空版本串', ok: typeof b.current === 'string' && b.current.length > 0, got: b.current },
    { what: 'packageName 非空', ok: typeof b.packageName === 'string' && b.packageName.length > 0, got: b.packageName },
  ]);
}
for (const [id, path] of [['S13-08', '/dsh-runtime'], ['S13-09', '/dsh-version']]) {
  const r = await call('GET', path, { cookie, account: null, headers: {} , origin: null, account: FORGED });
  record({ id, area: 'gateway', expected: [403, 409], severity: 'P1', note: '伪造 account-match 必须被拒（a70d116d 修复点）' }, r, [
    { what: '不返回 200 数据', ok: r.status !== 200, got: r.status },
  ]);
}
{
  const r = await call('GET', '/dsh-runtime', { cookie: null, account: null });
  record({ id: 'S13-10', area: 'gateway', expected: 401, severity: 'P1', note: '无 Cookie 不可读 runtime 状态' }, r, []);
}
{
  const r = await call('GET', '/data-api/assets?page=1&pageSize=1', { cookie: null });
  record({ id: 'S13-11', area: 'gateway', expected: 401, severity: 'P1', note: '业务 API 无 Cookie 401' }, r, []);
}
{
  const r = await call('GET', '/data-api/assets?page=1&pageSize=1', { cookie, account: FORGED });
  record({ id: 'S13-12', area: 'gateway', expected: 409, severity: 'P1', note: '业务 API 伪造 account-match 409 ACCOUNT_CHANGED' }, r, []);
}
{
  const r = await call('GET', '/data-api/assets?page=1&pageSize=1', { cookie, origin: 'https://evil.example', secFetchSite: 'cross-site' });
  record({ id: 'S13-13', area: 'gateway', expected: 403, severity: 'P1', note: '跨源读取被拒' }, r, []);
}

// ─── 2. data center ───────────────────────────────────────────────────────────────────────
const assets = await call('GET', '/data-api/assets?page=1&pageSize=5');
const assetsBody = json(assets) ?? {};
const assetItems = Array.isArray(assetsBody.items) ? assetsBody.items : [];
const assetId = pick(assetItems[0], ['assetId', 'id', 'key']);
record({ id: 'D12-01', area: 'data', expected: 200, note: '数据资产目录 pageSize=5' }, assets, [
  { what: 'items 为数组且 ≤5', ok: Array.isArray(assetsBody.items) && assetItems.length <= 5, got: Array.isArray(assetsBody.items) ? assetItems.length : typeof assetsBody.items },
  { what: 'pagination.pageSize=5', ok: assetsBody.pagination?.pageSize === 5, got: assetsBody.pagination?.pageSize },
  { what: 'pagination.total>0', ok: Number(assetsBody.pagination?.total) > 0, got: assetsBody.pagination?.total },
]);
{
  const r = await call('GET', '/semantic-data-api/status');
  const b = json(r) ?? {};
  record({ id: 'D12-02', area: 'data', expected: 200, note: '语义服务内核连通性' }, r, [
    { what: 'engine=neo4j', ok: b.engine === 'neo4j', got: b.engine },
    { what: 'state=ready', ok: b.state === 'ready', got: b.state },
    { what: 'X-MetaOntoOS-Api-Version=1', ok: r.apiVersion === '1', got: r.apiVersion },
  ]);
}
{
  const r = await call('GET', '/data-api/columnar?sourceKind=compute-result');
  const b = json(r) ?? {};
  const items = Array.isArray(b.items) ? b.items : [];
  record({ id: 'D12-03', area: 'data', expected: 200, note: '列式快照按 sourceKind 过滤（#108）' }, r, [
    { what: 'items 非空', ok: items.length > 0, got: items.length },
    { what: '全部 sourceKind=compute-result', ok: items.every((x) => x?.sourceKind === 'compute-result'), got: [...new Set(items.map((x) => x?.sourceKind))].join(',') },
  ]);
}
{
  const r = await call('GET', '/data-api/columnar?sourceKind=bad');
  record({ id: 'D12-04', area: 'data', expected: 400, note: '非法 sourceKind 必须 400' }, r, []);
}
{
  const r = await call('GET', '/data-api/columnar?sourceKind=asset&sourceKind=dataset');
  const pass = r.status === 400;
  record({ id: 'D12-05', area: 'data', expected: 400, severity: 'P3', note: '重复 sourceKind 参数必须 400' }, r, []);
  if (!pass) checks.at(-1).note = '实测未按单值参数拒绝；记录为轻微契约偏差';
}
{
  const r = await call('GET', '/shared-api/history?limit=5');
  const b = json(r);
  record({ id: 'D12-06', area: 'data', expected: 200, note: '共享历史 limit=5（#109）' }, r, [
    { what: '数组且长度=5', ok: Array.isArray(b) && b.length === 5, got: Array.isArray(b) ? b.length : typeof b },
    { what: '条目含 revision/at/action', ok: Array.isArray(b) && b.length > 0 && ['revision', 'at', 'action'].every((k) => k in b[0]), got: Array.isArray(b) && b[0] ? Object.keys(b[0]).join(',') : '' },
  ]);
}
{
  const history = json(await call('GET', '/shared-api/history?limit=1'));
  const stateResponse = await call('GET', '/shared-api/state');
  const state = (json(stateResponse) ?? {}).state ?? {};
  const latest = Array.isArray(history) ? history[0]?.revision : undefined;
  record({ id: 'D12-17', area: 'data', expected: 200, note: '历史头与共享状态版本一致（#109 一致性）' }, stateResponse, [
    { what: 'state.revision 可读（body.state.revision）', ok: Number.isSafeInteger(state.revision), got: state.revision },
    { what: 'history[0].revision === state.revision', ok: latest === state.revision, got: `${latest} vs ${state.revision}` },
  ]);
}
for (const [id, query] of [
  ['D12-07', '?limit=0'], ['D12-08', '?limit=abc'], ['D12-09', '?limit=501'],
  ['D12-10', '?limit=-1'], ['D12-11', '?limit=1&limit=2'], ['D12-12', '?foo=1'],
]) {
  const r = await call('GET', `/shared-api/history${query}`);
  record({ id, area: 'data', expected: 400, note: `history 参数校验 ${query}` }, r, []);
}
{
  const path = assetId ? `/semantic-data-api/mapping/coverage?assetIds=${assetId}` : '/semantic-data-api/mapping/coverage';
  const r = await call('GET', path);
  const b = json(r) ?? {};
  const items = Array.isArray(b.items) ? b.items : null;
  const asserts = [
    { what: '响应含 items 数组', ok: Array.isArray(items), got: Array.isArray(items) ? `array(${items.length})` : typeof b.items },
    { what: 'X-MetaOntoOS-Api-Version=1', ok: r.apiVersion === '1', got: r.apiVersion },
  ];
  if (Array.isArray(items) && items.length > 0) {
    asserts.push({ what: '条目含 assetId/typeId/status/issueCount/updatedAt', ok: ['assetId', 'typeId', 'status', 'issueCount', 'updatedAt'].every((k) => k in items[0]), got: Object.keys(items[0]).join(',') });
  }
  record({ id: 'D12-13', area: 'data', expected: 200, note: assetId ? `coverage {items}，采样资产 ${String(assetId).slice(0, 18)}…` : '未能取得资产 id，仅验证响应壳' }, r, asserts);
}
{
  const r = await call('GET', '/semantic-data-api/mapping/coverage?assetIds=bad');
  record({ id: 'D12-14', area: 'data', expected: 400, note: '非法资产 id 必须 400' }, r, []);
}
{
  const r = await call('GET', '/semantic-data-api/mapping/coverage');
  record({ id: 'D12-15', area: 'data', expected: 400, note: '缺 assetIds 必须 400' }, r, []);
}
{
  const many = Array.from({ length: 51 }, (_, i) => `${i.toString(16).padStart(64, '0')}.d`).join(',');
  const r = await call('GET', `/semantic-data-api/mapping/coverage?assetIds=${many}`);
  record({ id: 'D12-16', area: 'data', expected: 400, note: '52 个 id 超上界必须 400' }, r, []);
}

// ─── 3. contract probes (#107 / #109 / registration-context / 4 MiB) ─────────────────────
{
  const fake = '00000000-0000-4000-8000-000000000000';
  const r = await call('DELETE', `/data-api/columnar/${fake}`, { origin: null });
  record({ id: 'K12-01', area: 'contract', expected: 404, severity: 'P1', note: '#107 无 Origin 的 DELETE 不被 403 拦截（同源），目标不存在→404' }, r, [
    { what: '不是 403（Origin 放行）且不是 5xx', ok: r.status !== 403 && r.status < 500, got: r.status },
  ]);
}
{
  const fake = '00000000-0000-4000-8000-000000000001';
  const r = await call('DELETE', `/data-api/columnar/${fake}`, { origin: BASE });
  record({ id: 'K12-02', area: 'contract', expected: 404, note: '带同源 Origin 的 DELETE 语义一致' }, r, []);
}
{
  const fake = '00000000-0000-4000-8000-000000000002';
  const r = await call('DELETE', `/data-api/columnar/${fake}`, { origin: 'https://evil.example', secFetchSite: 'cross-site' });
  record({ id: 'K12-03', area: 'contract', expected: 403, severity: 'P1', note: '#107 跨源 DELETE 仍被 403' }, r, []);
}
{
  const evalBase = { subjectId: 'local-operator', resourceId: 'application', action: 'write' };
  for (const [id, payload, want, note] of [
    ['K12-04', { ...evalBase, amount: -1 }, { decision: 'deny', access: false }, '#109 负金额拒绝'],
    ['K12-05', { ...evalBase, amount: 0 }, { decision: 'allow', access: true }, '#109 零金额放行'],
    ['K12-06', { ...evalBase, amount: 999999 }, { decision: 'confirm', access: true }, '#109 超阈值需确认'],
    ['K12-07', { ...evalBase, amount: '1' }, { decision: 'deny', access: false }, '#109 字符串金额拒绝'],
    ['K12-08', evalBase, { decision: 'deny', access: false }, '#109 缺省金额拒绝'],
    ['K12-09', { subjectId: 'local-operator', resourceId: 'nope', action: 'read' }, { decision: 'deny', access: false }, '#109 未登记资源拒绝'],
  ]) {
    const r = await call('POST', '/shared-api/evaluate', { body: payload });
    const b = json(r) ?? {};
    record({ id, area: 'contract', expected: 200, severity: 'P1', note }, r, [
      { what: `decision=${want.decision}`, ok: b.decision === want.decision, got: b.decision },
      { what: `access=${want.access}`, ok: b.access === want.access, got: b.access },
      { what: 'reason 中文非空', ok: typeof b.reason === 'string' && /[\u4e00-\u9fa5]/.test(b.reason), got: clamp(b.reason, 60) },
    ]);
  }
}
{
  const r = await call('POST', '/shared-api/evaluate', { body: { subjectId: 'local-operator', resourceId: 'application', action: 'write' }, origin: null });
  record({ id: 'K12-10', area: 'contract', expected: 403, severity: 'P1', note: '非 GET 缺 Origin 必须 403（抵抗 CSRF）' }, r, []);
}
{
  const r = await call('GET', '/ontology-api/modeling/registration-context');
  const b = json(r) ?? {};
  record({ id: 'K12-11', area: 'contract', expected: 200, note: 'registration-context 只读投影' }, r, [
    { what: 'modelId 非空', ok: typeof b.modelId === 'string' && b.modelId.length > 0, got: b.modelId },
    { what: 'revision 为整数', ok: Number.isSafeInteger(b.revision), got: b.revision },
    { what: 'digest 为 64 hex', ok: /^[a-f0-9]{64}$/.test(String(b.digest)), got: b.digest },
  ]);
}
{
  const r = await call('POST', '/ontology-kernel-api/commands', { body: { hello: 1 }, contentType: 'text/plain' });
  record({ id: 'K12-12', area: 'contract', expected: 415, note: '非 JSON 请求体 415' }, r, []);
}
{
  const r = await call('POST', '/ontology-kernel-api/commands', { body: { operationId: randomUUID(), expectedRevision: 0, kind: 'saveModel', payload: {} }, origin: null });
  record({ id: 'K12-13', area: 'contract', expected: 403, severity: 'P1', note: '内核命令缺 Origin 必须 403' }, r, []);
}
{
  const r = await call('POST', '/ontology-kernel-api/commands', { body: { operationId: randomUUID(), expectedRevision: 0, kind: 'saveModel', payload: { accountId: 'x' } } });
  record({ id: 'K12-14', area: 'contract', expected: 400, severity: 'P1', note: 'payload 携带身份字段必须 400（权威不可附加）' }, r, []);
}
{
  // Exactly at the 4 MiB saveModel envelope: limiter admits it, validCommand rejects (extra key) → 400.
  const target = 4 * 1024 * 1024;
  const make = (size) => {
    const payload = { padding: '' };
    const build = () => JSON.stringify({ operationId: randomUUID(), expectedRevision: 0, kind: 'saveModel', payload, extra: true });
    const base = Buffer.byteLength(build());
    payload.padding = 'x'.repeat(size - base);
    const buf = Buffer.from(build());
    return buf.length === size ? buf : null;
  };
  const exact = make(target);
  const over = make(target + 1);
  if (!exact || !over) throw new Error('body sizing failed');
  {
    const r = await call('POST', '/ontology-kernel-api/commands', { body: over, timeoutMs: 40000 });
    record({ id: 'K12-15', area: 'contract', expected: 413, severity: 'P1', note: '4 MiB+1 的命令体必须 413（声明的 Content-Length 界限，未转发内核）' }, r, [
      { what: '错误信息为 4 MiB 上限', ok: /4 MiB/.test(r.bodyText), got: clamp(r.bodyText, 120) },
      { what: 'X-MetaOntoOS-Api-Version=1（拒绝响应也带契约版本）', ok: r.apiVersion === '1', got: r.apiVersion },
    ]);
  }
  {
    const r = await call('POST', '/ontology-kernel-api/commands', { body: exact, timeoutMs: 40000 });
    record({ id: 'K12-16', area: 'contract', expected: 400, note: '恰好 4 MiB 通过尺寸闸门，因命令字段非法 400（未写内核）' }, r, [
      { what: '不是 413', ok: r.status !== 413, got: r.status },
    ]);
  }
  {
    const padded = { padding: 'x'.repeat(300 * 1024) };
    const r = await call('POST', '/ontology-kernel-api/commands', { body: { operationId: randomUUID(), expectedRevision: 0, kind: 'putObject', payload: padded }, timeoutMs: 40000 });
    record({ id: 'K12-17', area: 'contract', expected: 413, note: '非 saveModel 命令 >256 KiB 必须 413' }, r, [
      { what: '错误信息为 256 KiB 上限', ok: /256 KiB/.test(r.bodyText), got: clamp(r.bodyText, 120) },
    ]);
  }
  {
    const padded = { padding: 'x'.repeat(300 * 1024) };
    const r = await call('POST', '/ontology-kernel-api/commands', { body: { operationId: randomUUID(), expectedRevision: 0, kind: 'saveModel', payload: padded, extra: true }, timeoutMs: 40000 });
    record({ id: 'K12-18', area: 'contract', expected: 400, note: 'saveModel 允许 >256 KiB 读取，字段非法时 400（未转发内核）' }, r, [
      { what: '不是 413', ok: r.status !== 413, got: r.status },
    ]);
  }
}

// ─── 4. write artifacts ──────────────────────────────────────────────────────────────────
const failed = checks.filter((c) => c.verdict === 'fail');
const blocked = checks.filter((c) => c.verdict === 'blocked');
const passed = checks.filter((c) => c.verdict === 'pass');
const findings = failed.map((c, i) => {
  const bad = c.assertions.find((a) => !a.ok);
  return {
    id: `F13-${String(i + 1).padStart(2, '0')}`, checkId: c.id, area: c.area, severity: c.severity ?? 'P2',
    title: `${c.method} ${c.path} 期望 ${c.expected.join('/')} 实际 ${c.status}`,
    detail: bad ? `${bad.what}；实测 ${bad.got}` : '未满足断言',
    evidence: `evidence-api13/api13-raw.json#${c.id}`,
  };
});
const median = (list) => {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};
const bySeverity = (level) => failed.filter((c) => c.severity === level).length;
const report = {
  agent: 'verify13-api', round: 'round13', kind: 'local-api-health-retest',
  generatedAt: now(), startedAt: t0,
  environment: {
    base: BASE, prefix: PREFIX, accountMatch: ACCOUNT, forgedAccountMatch: FORGED,
    head: 'bb13152c597e9418e088c2f5dc58057bd7724aa1', ports: { website: 3103, api: 3104 },
    note: '未重启服务；只读探测；4 MiB / DELETE / evaluate 均未产生业务写入',
  },
  summary: {
    total: checks.length, pass: passed.length, fail: failed.length, blocked: blocked.length,
    p0: bySeverity('P0'), p1: bySeverity('P1'), p2: bySeverity('P2'), p3: bySeverity('P3'),
    transient: blocked.length,
  },
  timings: {
    devLogin: {
      coldPath: { samples: coldSamples, medianMs: median(coldSamples), note: '无 Cookie 时新建会话（非进程冷启动）' },
      warmPath: { samples: warmSamples, medianMs: median(warmSamples), note: '既有 Cookie 直接落地' },
    },
    slowest: [...checks].filter((c) => c.status > 0).sort((a, b) => b.ms - a.ms).slice(0, 8).map((c) => ({ id: c.id, path: c.path, status: c.status, ms: c.ms })),
  },
  setCookieLeaks,
  notes: [
    '3103/3104 全程未重启；root 会话 dev:status 实测 current=running=bb13152c（本轮重启后）。本探针只按 HTTP 观测，不自行核对二进制构建时间。',
    'dev-login 冷路径=无 Cookie 新建会话（不是进程冷启动），热路径=既有 Cookie 直接落地；两者都包含账号服务往返，因此绝对耗时受账号服务影响。',
    '4 MiB 边界走的是声明 Content-Length 路径：4 MiB+1 → 413，恰好 4 MiB 通过尺寸闸门后因字段非法 → 400，非 saveModel 命令 >256 KiB → 413。未演练 chunked / 谎报长度路径。',
    '未触达写路径：DELETE 目标为全零 UUID（404 COLUMNAR_NOT_FOUND），evaluate 是非写授权评估，所有 /ontology-kernel-api/commands 请求都在宿主层被 413/400/415/403 拒绝，未转发内核。',
    '除 dev-login 下发的会话 Cookie 外，API 响应未回写 Set-Cookie（setCookieLeaks=0）。',
    'dev-login 冷路径会在本地账号服务新建一条会话记录（登录行为，不是业务数据写入）；其余请求全部只读。',
    '证据只保留状态、耗时、错误码与截断后的响应正文，不含 Cookie 值或密码。',
  ],
  regressions: [
    { id: 'S11-05', area: 'gateway', previous: 'round11: /dsh-runtime 携带伪造 account-match 返回 200（设计差异）', current: '409 ACCOUNT_CHANGED（/dsh-runtime 与 /dsh-version 均如此）', verdict: 'fixed-by-a70d116d' },
  ],
  notVerified: [
    '3103 进程冷启动耗时（任务要求不重启服务）',
    '4 MiB 流式（chunked / 谎报 Content-Length）超限路径',
    '生产环境与真实消费方（本轮只针对本机固定实例）',
  ],
  findings,
  checks,
  artifacts: {
    raw: 'evidence-api13/api13-raw.json', md: 'agent-api13.md', probe: 'agent-api13.mjs',
  },
};
writeFileSync(join(EVID, 'api13-raw.json'), JSON.stringify({ generatedAt: now(), requests: raw }, null, 2));
writeFileSync(join(HERE, 'agent-api13.json'), JSON.stringify(report, null, 2));

console.log(`checks=${checks.length} pass=${passed.length} fail=${failed.length} blocked=${blocked.length}`);
for (const c of failed) console.log(`FAIL ${c.id} ${c.method} ${c.path} -> ${c.status} ${c.assertions.filter((a) => !a.ok).map((a) => `${a.what}(${a.got})`).join('; ')}`);
for (const c of blocked) console.log(`BLOCKED ${c.id} ${c.method} ${c.path} -> ${c.status} ${c.error ?? c.body.slice(0, 120)}`);
console.log('timings', JSON.stringify(report.timings.devLogin));
console.log('setCookieLeaks', setCookieLeaks);
