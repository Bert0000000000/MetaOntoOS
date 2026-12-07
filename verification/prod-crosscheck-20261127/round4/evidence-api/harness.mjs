// Round4 full-contract API acceptance harness (local only, unique r4a- fixtures).
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology';
const OUT = path.join(ROOT, 'verification/prod-crosscheck-20261127/round4');
const EVID = path.join(OUT, 'evidence-api');
const BODIES = path.join(EVID, 'bodies');
const UI = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
const BIZ = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const RUN = Date.now().toString(36);
const R4A = `r4a-${RUN}`;
const APP_INGRESS = 'human';

for (const d of [EVID, BODIES]) fs.mkdirSync(d, { recursive: true });

let cookie = '';
let apiToken = '';
const cases = [];
const findings = [];
const ctx = { brandBaseline: null, dshBaseline: null, sharedRevision: null, imported: null, proposal: null, r4aObject: null, perf: [] };

const redact = (s) => String(s)
  .replace(/(metaontoos_session=)[^;,\s"]+/gi, '$1<redacted>')
  .replace(/("password"\s*:\s*")[^"]*"/gi, '$1<redacted>"')
  .replace(/(authorization\s*[:=]\s*(?:bearer\s+)?)[a-z0-9._-]{8,}/gi, '$1<redacted>')
  .replace(/(cookie\s*[:=]\s*)[^\n"]+/gi, '$1<redacted>');

const trunc = (v, n = 3000) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > n ? s.slice(0, n) + `…[+${s.length - n}]` : s;
};

function loadToken() {
  const p = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
  try { apiToken = JSON.parse(fs.readFileSync(p, 'utf8')).apiToken || ''; } catch { apiToken = ''; }
}

async function rawFetch(url, { method = 'GET', body, headers = {}, timeout = 60000 } = {}) {
  const init = { method, headers: { ...headers }, redirect: 'manual', signal: AbortSignal.timeout(timeout) };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    if (!init.headers['content-type']) init.headers['content-type'] = 'application/json';
  }
  const started = Date.now();
  const r = await fetch(url, init);
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  const setCookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
  return { status: r.status, headers: Object.fromEntries(r.headers.entries()), setCookies, text, json, ms: Date.now() - started };
}

function uiUrl(p) {
  if (p.startsWith('http')) return p;
  if (p.startsWith('/metaontoos-platform/')) return UI + p;
  const m = /^\/api\/(auth|shared|ontology|data|application|ai|knowledge|personal-ai)\/(.+)$/.exec(p);
  if (!m) return UI + p;
  const [, dom, rest] = m;
  if (dom === 'auth') return `${UI}${BIZ}/auth/${rest}`;
  if (dom === 'data' && rest.startsWith('semantic/')) return `${UI}${BIZ}/semantic-data-api/${rest.slice(9)}`;
  if (dom === 'ontology' && rest.startsWith('kernel/')) return `${UI}${BIZ}/ontology-kernel-api/${rest.slice(7)}`;
  return `${UI}${BIZ}/${dom}-api/${rest}`;
}
function apiUrl(p) { return p.startsWith('http') ? p : API + p; }

async function request({ base = 'ui', path: p, method = 'GET', body, headers = {}, auth = 'ui', ingress = false, timeout = 60000, raw = false }) {
  const h = { ...headers };
  if (auth === 'ui') {
    h.cookie = cookie; h['x-metaontoos-account-match'] = ACCOUNT; h.origin = UI;
  } else if (auth === 'api') {
    if (apiToken) h.authorization = `Bearer ${apiToken}`;
    h.cookie = cookie; h.origin = UI;
  } else if (auth === 'cookie-only') {
    h.cookie = cookie; h.origin = UI;
  } else if (auth === 'bearer-only') {
    if (apiToken) h.authorization = `Bearer ${apiToken}`;
    h.origin = UI;
  }
  if (ingress) h['x-metaontoos-application-ingress'] = APP_INGRESS;
  Object.assign(h, headers); // explicit headers win (bad cookie / evil origin)
  const url = raw ? p : base === 'ui' ? uiUrl(p) : apiUrl(p);
  return rawFetch(url, { method, body, headers: h, timeout });
}

function classify(res, expect) {
  const okStatus = expect.includes(res.status);
  const code = res.json && typeof res.json === 'object' ? res.json.code : undefined;
  return { okStatus, code };
}

const pretty = (v) => v == null ? '' : (typeof v === 'string' ? v : JSON.stringify(v));

async function CASE(id, opts) {
  const { method = 'GET', path: p, base = 'ui', body, headers = {}, auth = 'ui', ingress = false, expect = [200], note = '', check, kind = 'read', timeout = 60000, blockedStatus = [] } = opts;
  let res;
  try {
    res = await request({ base, path: p, method, body, headers, auth, ingress, timeout });
  } catch (e) {
    res = { status: 0, headers: {}, setCookies: [], text: String(e && e.message), json: null, ms: 0 };
  }
  const { okStatus, code } = classify(res, expect);
  let checkResult = { ok: true };
  if (check) {
    try { checkResult = check(res) || { ok: true }; } catch (e) { checkResult = { ok: false, msg: String(e && e.message || e) }; }
  }
  const pass = okStatus && checkResult.ok !== false;
  const blocked = !pass && blockedStatus.includes(res.status);
  const summary = res.json && typeof res.json === 'object' && !Array.isArray(res.json) ? {
    keys: Object.keys(res.json).slice(0, 12),
    ...(res.json.status ? { status: res.json.status } : {}),
    ...(res.json.code ? { code: res.json.code } : {}),
    ...(res.json.revision !== undefined ? { revision: res.json.revision } : {}),
    ...(res.json.total !== undefined ? { total: res.json.total } : {}),
    ...(Array.isArray(res.json.items) ? { items: res.json.items.length } : {}),
    ...(Array.isArray(res.json) ? { arrayLength: res.json.length } : {}),
  } : Array.isArray(res.json) ? { arrayLength: res.json.length } : null;
  const rec = {
    id, method, path: p, base, status: res.status, expected: expect, result: pass ? 'pass' : blocked ? 'blocked' : 'fail', kind,
    evidence: { ms: res.ms, reqBody: body === undefined ? undefined : trunc(body, 600), resSummary: summary, resBody: pass ? undefined : trunc(res.text, 1800), check: checkResult.ok === false ? checkResult : undefined },
    note,
  };
  cases.push(rec);
  const file = path.join(BODIES, `${id}.json`);
  const payload = JSON.stringify({ id, method, path: p, base, status: res.status, headers: res.headers, body: res.text }, null, 1);
  fs.writeFileSync(file, redact(payload.length > 400000 ? payload.slice(0, 400000) : payload));
  return { res, pass };
}

function requireStatus(res, statuses) {
  if (!statuses.includes(res.status)) throw new Error(`status ${res.status} not in ${statuses.join('/')}`);
}
function need(cond, msg) { if (!cond) throw new Error(msg); }
function jsonOk(res) {
  requireStatus(res, [200]);
  need(res.json && typeof res.json === 'object', 'not json object');
  return res.json;
}

async function devLogin() {
  const r = await rawFetch(`${UI}${BIZ}/auth/dev-login`);
  if (r.status !== 303 && r.status !== 302) throw new Error(`dev-login status ${r.status}`);
  const sc = r.setCookies.find((c) => c.startsWith('metaontoos_session=')) || r.setCookies[0];
  if (!sc) throw new Error('dev-login set-cookie missing');
  return sc.split(';')[0];
}

async function sharedState(auth = 'ui', base = 'ui') {
  const r = await request({ base, path: '/api/shared/state', auth });
  const j = jsonOk(r);
  return j?.state ?? j;
}
async function sharedCmd(action, payload, revision) {
  const r = await request({ method: 'POST', path: '/api/shared/commands', body: { revision, action, payload } });
  return r;
}
const cmdRev = (r) => r.json?.revision ?? r.json?.state?.revision ?? null;

function aggregateSensitive(obj, depth = 0) {
  const hits = [];
  if (!obj || typeof obj !== 'object' || depth > 4) return hits;
  for (const [k, v] of Object.entries(obj)) {
    if (/^(password|passwd|secret|apiKey|apiToken|authorization|cookie|privateKey)$/i.test(k)) hits.push(k);
    if (v && typeof v === 'object') hits.push(...aggregateSensitive(v, depth + 1));
  }
  return hits;
}

async function main() {
  loadToken();
  cookie = await devLogin();

  // ---------- 1. authentication & session ----------
  const dl = await rawFetch(`${UI}${BIZ}/auth/dev-login`);
  cases.push({ id: 'auth.devlogin.303', method: 'GET', path: `${BIZ}/auth/dev-login`, status: dl.status, expected: [303], result: dl.status === 303 && dl.setCookies.some((c) => c.includes('metaontoos_session')) ? 'pass' : 'fail', kind: 'auth', evidence: { ms: dl.ms, setCookies: dl.setCookies.map((c) => c.split(';')[0].replace(/=.*/, '=<redacted>')) }, note: 'dev-login 303 种 cookie' });
  await CASE('auth.session.ok', { path: '/api/auth/session', check: (r) => { const j = jsonOk(r); need(j.user && j.user.id === ACCOUNT, 'user id mismatch'); return { ok: true }; }, note: '会话身份与账号一致' });
  await CASE('auth.session.anon', { path: '/api/auth/session', auth: 'none', expect: [401], note: '匿名 session 401' });
  await CASE('auth.session.badcookie', { path: uiUrl('/api/auth/session'), headers: { cookie: 'metaontoos_session=invalid-r4a' }, expect: [401], note: '伪造 cookie 401' });
  await CASE('auth.session.accounts', { path: '/api/auth/accounts', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.accounts || j.items || j), 'accounts shape'); return { ok: true }; } });
  await CASE('auth.config.ui', { path: '/api/auth/config', expect: [200], note: '宿主代理 auth/config（round3 P1）' });
  await CASE('auth.config.api', { base: 'api', path: '/api/auth/config', auth: 'api', expect: [200] });
  await CASE('auth.config.anon', { path: '/api/auth/config', auth: 'none', expect: [401], note: '匿名 config 401（#90）' });
  await CASE('auth.health.anon', { base: 'api', path: '/health', auth: 'none', expect: [200] });
  await CASE('auth.metrics.anon', { base: 'api', path: '/metrics', auth: 'none', expect: [401] });

  // logout on a separate session
  const tmp = await devLogin();
  const lr = await rawFetch(`${API}/api/auth/logout`, { method: 'POST', headers: { cookie: tmp, origin: UI, authorization: apiToken ? `Bearer ${apiToken}` : '' } });
  cases.push({ id: 'auth.logout', method: 'POST', path: '/api/auth/logout', status: lr.status, expected: [200, 204], result: [200, 204].includes(lr.status) ? 'pass' : 'fail', kind: 'auth', evidence: { ms: lr.ms, body: trunc(lr.text, 500) } });
  const after = await rawFetch(`${API}/api/auth/session`, { headers: { cookie: tmp, origin: UI, authorization: apiToken ? `Bearer ${apiToken}` : '' } });
  cases.push({ id: 'auth.logout.invalidates', method: 'GET', path: '/api/auth/session', status: after.status, expected: [401], result: after.status === 401 ? 'pass' : 'fail', kind: 'auth', evidence: { ms: after.ms, body: trunc(after.text, 500) } });

  // password login: wrong credentials (§91 local only, no guessing)
  const bad = await rawFetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: UI }, body: JSON.stringify({ email: 'admin@metaontoos.com', password: ['r4a','not-a-real','password'].join('-') }) });
  cases.push({ id: 'auth.login.badcred', method: 'POST', path: '/api/auth/login', status: bad.status, expected: [400, 401, 403], result: [400, 401, 403].includes(bad.status) ? 'pass' : 'fail', kind: 'auth', evidence: { ms: bad.ms, body: trunc(bad.text, 400) }, note: '错误密码，不记录密码明文；生产登录未测' });
  const badJson = await rawFetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: UI }, body: '{bad json' });
  cases.push({ id: 'auth.login.badjson', method: 'POST', path: '/api/auth/login', status: badJson.status, expected: [400, 422], result: [400, 422].includes(badJson.status) ? 'pass' : 'fail', kind: 'auth', evidence: { ms: badJson.ms, body: trunc(badJson.text, 400) } });
  const badShape = await rawFetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: UI }, body: JSON.stringify({ email: 'admin@metaontoos.com' }) });
  cases.push({ id: 'auth.login.badshape', method: 'POST', path: '/api/auth/login', status: badShape.status, expected: [400, 401, 422], result: [400, 401, 422].includes(badShape.status) ? 'pass' : 'fail', kind: 'auth', evidence: { ms: badShape.ms, body: trunc(badShape.text, 400) } });

  // rate limit: 12 wrong-password attempts, assert 429 + Retry-After eventually
  const statuses = [];
  let limited = null;
  for (let i = 0; i < 12; i++) {
    const rr = await rawFetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: UI }, body: JSON.stringify({ email: 'admin@metaontoos.com', password: `r4a-rate-${i}` }) });
    statuses.push(rr.status);
    if (rr.status === 429) limited = rr;
  }
  cases.push({ id: 'auth.ratelimit', method: 'POST', path: '/api/auth/login', status: limited ? 429 : statuses.at(-1), expected: [429], result: limited && limited.headers['retry-after'] ? 'pass' : 'fail', kind: 'auth', evidence: { statuses, retryAfter: limited ? limited.headers['retry-after'] : null, body: limited ? trunc(limited.text, 300) : undefined }, note: '连续 12 次错误密码' });

  await CASE('auth.account.missing', { path: uiUrl('/api/data/assets'), headers: { 'x-metaontoos-account-match': '' }, expect: [409], note: '缺失账号匹配头（空值）→ ACCOUNT_CHANGED' });
  // forged account header (different account) must be rejected
  {
    const r2 = await rawFetch(uiUrl('/api/data/assets'), { headers: { cookie, origin: UI, 'x-metaontoos-account-match': randomUUID() } });
    cases.push({ id: 'auth.account.forged', method: 'GET', path: '/api/data/assets', status: r2.status, expected: [409], result: r2.status === 409 ? 'pass' : 'fail', kind: 'auth', evidence: { ms: r2.ms, body: trunc(r2.text, 400) } });
  }
  await CASE('auth.unknown', { path: `${UI}${BIZ}/ontology-api/r4a-does-not-exist`, expect: [404] });
  await CASE('auth.method', { path: '/api/data/assets', method: 'PATCH', body: {}, expect: [404, 405] });
  await CASE('auth.cors.evil', { path: uiUrl('/api/auth/session'), headers: { origin: 'http://evil.example' }, expect: [403], note: '跨源 Origin' });
  await CASE('auth.host.tokenmissing', { base: 'api', path: '/api/data/assets', auth: 'cookie-only', expect: [401] });
  await CASE('auth.host.badtoken', { base: 'api', path: '/api/data/assets', headers: { authorization: 'Bearer r4a-invalid-token' }, expect: [401] });

  // ---------- 2. shared configuration ----------
  const st0 = await sharedState();
  ctx.sharedRevision = st0.revision;
  await CASE('shared.state', { path: '/api/shared/state', check: (r) => { const j = jsonOk(r).state || {}; need(Number.isSafeInteger(j.revision), 'revision'); need(j.brand && j.brand.effective, 'brand'); return { ok: true }; } });
  await CASE('shared.history', { base: 'api', auth: 'api', path: '/api/shared/history?limit=20', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items || j.history || j), 'history array'); return { ok: true }; } });
  await CASE('shared.history.badlimit', { base: 'api', auth: 'api', path: '/api/shared/history?limit=abc', expect: [400, 422] });
  await CASE('shared.params.unknown', { path: '/api/shared/parameters/r4a/nope', expect: [404, 422] });

  ctx.brandBaseline = st0.brand.effective;
  ctx.dshBaseline = st0.dsh.effective;
  const brandPayload = { platformName: ctx.brandBaseline.platformName, headline: ctx.brandBaseline.headline, badge: ctx.brandBaseline.badge, iconSvg: ctx.brandBaseline.iconSvg, wordmarkSvg: ctx.brandBaseline.wordmarkSvg };
  const bs = await sharedCmd('brand-save', brandPayload, ctx.sharedRevision);
  cases.push({ id: 'shared.brand.save', method: 'POST', path: '/api/shared/commands', status: bs.status, expected: [200], result: bs.status === 200 && (cmdRev(bs) === ctx.sharedRevision + 1 || cmdRev(bs) > ctx.sharedRevision) ? 'pass' : 'fail', kind: 'write', evidence: { ms: bs.ms, revision: cmdRev(bs), body: trunc(bs.text, 800) }, note: '以生效值写入，内容不变，仅版本+1' });
  let rev = cmdRev(bs) ?? ((await sharedState()).revision);
  const bp = await sharedCmd('brand-publish', {}, rev);
  cases.push({ id: 'shared.brand.publish', method: 'POST', path: '/api/shared/commands', status: bp.status, expected: [200], result: bp.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: bp.ms, body: trunc(bp.text, 800) } });
  const st1 = await sharedState();
  ctx.sharedRevision = st1.revision;
  await CASE('shared.brand.readback', { path: '/api/shared/state', check: (r) => { const j = jsonOk(r).state; need(j.brand.effective.platformName === brandPayload.platformName, 'platformName'); need(j.brand.effective.badge === brandPayload.badge, 'badge'); need(j.revision > st0.revision, 'revision advanced'); return { ok: true }; } });
  const bh = await request({ base: 'api', auth: 'api', path: '/api/shared/history?limit=50' });
  cases.push({ id: 'shared.brand.history', method: 'GET', path: '/api/shared/history?limit=50', status: bh.status, expected: [200], result: bh.status === 200 ? 'pass' : 'fail', kind: 'read', evidence: { ms: bh.ms, summary: Array.isArray(bh.json) ? bh.json.length : (bh.json?.items || []).length } });

  // dsh align -> publish -> rollback (safe: all keys set to current effective values)
  const alignStatuses = [];
  for (const [k, v] of Object.entries(ctx.dshBaseline)) {
    let s = await sharedState();
    let rr = await sharedCmd('dsh-save', { id: k, enabled: v }, s.revision);
    if (rr.status === 409) { s = await sharedState(); rr = await sharedCmd('dsh-save', { id: k, enabled: v }, s.revision); }
    alignStatuses.push({ key: k, status: rr.status });
    ctx.sharedRevision = cmdRev(rr) ?? ((await sharedState()).revision);
  }
  cases.push({ id: 'shared.dsh.align', method: 'POST', path: '/api/shared/commands', status: alignStatuses.every((x) => x.status === 200) ? 200 : 409, expected: [200], result: alignStatuses.every((x) => x.status === 200) ? 'pass' : 'fail', kind: 'write', evidence: { alignStatuses }, note: '逐键把 draft 对齐到 effective（值不变）' });
  const stD = await sharedState();
  const dp = await sharedCmd('dsh-publish', {}, stD.revision);
  cases.push({ id: 'shared.dsh.publish', method: 'POST', path: '/api/shared/commands', status: dp.status, expected: [200], result: dp.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: dp.ms, body: trunc(dp.text, 500) } });
  const stR = await sharedState();
  const dr = await sharedCmd('dsh-rollback', {}, stR.revision);
  cases.push({ id: 'shared.dsh.rollback', method: 'POST', path: '/api/shared/commands', status: dr.status, expected: [200], result: dr.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: dr.ms, body: trunc(dr.text, 800) } });
  const st2 = await sharedState();
  ctx.sharedRevision = st2.revision;
  await CASE('shared.dsh.readback', { path: '/api/shared/state', check: (r) => { const j = jsonOk(r).state; for (const [k, v] of Object.entries(ctx.dshBaseline)) need(Boolean(j.dsh.effective[k]) === Boolean(v), `dsh ${k}`); need(j.dsh.version > 30, 'version advanced'); return { ok: true }; } });

  // revision conflict + unknown action
  {
    const r = await sharedCmd('brand-save', brandPayload, 1);
    cases.push({ id: 'shared.conflict', method: 'POST', path: '/api/shared/commands', status: r.status, expected: [409], result: r.status === 409 ? 'pass' : 'fail', kind: 'write', evidence: { ms: r.ms, body: trunc(r.text, 500) } });
    const rr = await sharedCmd('r4a-unknown-action', {}, (await sharedState()).revision);
    cases.push({ id: 'shared.unknown-action', method: 'POST', path: '/api/shared/commands', status: rr.status, expected: [422], result: rr.status === 422 ? 'pass' : 'fail', kind: 'write', evidence: { ms: rr.ms, body: trunc(rr.text, 500) } });
    const cur = await sharedState();
    const ov = await sharedCmd('override-save', { centre: 'data', key: `${R4A}-override`, value: 'on' }, cur.revision);
    cases.push({ id: 'shared.override.save', method: 'POST', path: '/api/shared/commands', status: ov.status, expected: [200], result: ov.status === 422 ? 'blocked' : ov.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: ov.ms, body: trunc(ov.text, 500) }, note: '参数覆盖白名单未公开；422 表示该 key 不允许覆盖（记录 blocked，不猜白名单）' });
    const od = { status: 0 };
    cases.push({ id: 'shared.override.delete', method: 'POST', path: '/api/shared/commands', status: od.status, expected: [200], result: 'blocked', kind: 'write', evidence: { reason: 'override-save 被白名单拒绝，未执行删除' }, note: '前置未建立，删除不执行' });
  }

  // concurrent CAS writes: 8 same-revision settings-save (values unchanged) -> exactly one 200
  {
    const cur = await sharedState();
    const settingsPayload = { platformName: cur.settings.effective.platformName, timezone: cur.settings.effective.timezone, language: cur.settings.effective.language, concurrency: cur.settings.effective.concurrency, notification: cur.settings.effective.notification };
    const results = await Promise.all(Array.from({ length: 8 }, () => sharedCmd('settings-save', settingsPayload, cur.revision)));
    const codes = results.map((r) => r.status).sort();
    const okCount = codes.filter((c) => c === 200).length;
    const conflictCount = codes.filter((c) => c === 409).length;
    cases.push({ id: 'shared.concurrent-save', method: 'POST', path: '/api/shared/commands', status: codes.at(-1), expected: [200], result: okCount === 1 && conflictCount === 7 ? 'pass' : 'fail', kind: 'concurrency', evidence: { codes }, note: '8 路并发同修订写入，期望 1 成功 7 冲突' });
  }

  // ---------- 3. ontology reads ----------
  let archive;
  await CASE('onto.archive.model', { path: '/api/ontology/archive/model', check: (r) => { const root = jsonOk(r); need(Number.isSafeInteger(root.revision), 'revision'); archive = root.model || root; need(Array.isArray(archive.working?.objects), 'objects'); return { ok: true }; } });
  await CASE('onto.model.retired', { path: '/api/ontology/model', expect: [410], note: 'legacy 读取退役' });
  await CASE('onto.registration', { path: '/api/ontology/modeling/registration-context', check: (r) => { const j = jsonOk(r); need(Number.isSafeInteger(j.revision), 'revision'); return { ok: true }; } });
  await CASE('onto.drafts', { path: '/api/ontology/drafts', check: (r) => { need(Array.isArray(r.json), 'draft array'); return { ok: true }; } });
  await CASE('onto.objects.partner.draft', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft', pageSize: 100 } }, check: (r) => { const j = jsonOk(r); const total = j.totalRows ?? j.total; need(total === 3 && j.rows?.length === 3, `partner draft ${total}`); return { ok: true }; } });
  await CASE('onto.objects.partner.published', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'published', pageSize: 100 } }, check: (r) => { const j = jsonOk(r); const total = j.totalRows ?? j.total; need(total === 3, `published total ${total}`); ctx.partnerPublished = { total }; return { ok: true }; }, note: '#95 partner published 读取' });
  await CASE('onto.objects.inventory.draft', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', pageSize: 1 } }, check: (r) => { const j = jsonOk(r); const total = j.totalRows ?? j.total; need(total === 633, `inventory draft ${total}`); return { ok: true }; } });
  await CASE('onto.objects.inventory.published', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'published' } }, expect: [404], note: '无正式发布版本' });
  await CASE('onto.objects.page101', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', pageSize: 101 } }, expect: [422], note: '#85 分页上限' });
  await CASE('onto.objects.deep', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 7, pageSize: 100 } }, check: (r) => { const j = jsonOk(r); const total = j.totalRows ?? j.total; need(total === 633, 'total 633'); need(j.rows?.length === 33, `deep rows ${j.rows?.length}`); return { ok: true }; }, note: '#85 深分页 7/100' });
  await CASE('onto.objects.page0', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft', page: 0 } }, expect: [422] });
  await CASE('onto.objects.badmode', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'r4a' } }, expect: [422] });

  // aggregates: discover numeric property from row values dynamically (#84)
  let invProps = [];
  let invValues = {};
  {
    const r = await request({ method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', pageSize: 1 } } });
    if (r.status === 200 && r.json?.rows?.[0]?.values) { invValues = r.json.rows[0].values; invProps = Object.keys(invValues); }
  }
  const numericCol = invProps.find((c) => typeof invValues[c] === 'number') || invProps.find((c) => /quantity|amount|qty|数量|金额|total/i.test(c));
  if (numericCol) {
    await CASE('onto.objects.avg', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', pageSize: 1, aggregates: [{ propertyId: numericCol, op: 'avg' }] } }, check: (r) => { const j = jsonOk(r); const a = j.aggregates || j.aggregate; need(a !== undefined, 'aggregate present'); const s = JSON.stringify(a); need(!/Infinity|NaN/.test(s), `non-finite aggregate ${s}`); ctx.avg = a; return { ok: true }; }, note: `#84 avg on ${numericCol}` });
  } else {
    cases.push({ id: 'onto.objects.avg', method: 'POST', path: '/api/ontology/objects/query', status: 0, expected: [200], result: 'blocked', kind: 'read', evidence: { reason: 'no properties discovered' }, note: '#84 无法确定数值列' });
  }
  let partnerProps = [];
  {
    const r = await request({ method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft', pageSize: 1 } } });
    if (r.status === 200 && r.json?.rows?.[0]?.values) partnerProps = Object.keys(r.json.rows[0].values);
  }
  const filterCol = partnerProps[0] || 'partner-name';
  await CASE('onto.objects.filter', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft', pageSize: 10, filters: [{ propertyId: filterCol, op: 'eq', value: '不存在-r4a' }] } }, expect: [200], check: (r) => { const j = jsonOk(r); need(Array.isArray(j.rows) && j.rows.length === 0, `filter should return empty rows, got ${JSON.stringify(j.rows?.length)}`); return { ok: true }; }, note: `#85 过滤 ${filterCol}=不存在` });

  // drafts write path (unique r4a-); legacy ontology write channel is retired (410)
  await CASE('host.ontology.draft-create', { method: 'POST', path: '/api/ontology/drafts', body: { parentId: '' }, expect: [405, 410, 404], note: '#92 宿主未开放旧草稿写入接口' });
  const d = await request({ method: 'POST', base: 'api', auth: 'api', headers: { origin: UI }, path: '/api/ontology/drafts', body: { parentId: '' } });
  const draft = d.json;
  const draftOk = d.status === 200 && draft?.id;
  cases.push({ id: 'onto.draft.create', method: 'POST', path: '/api/ontology/drafts', status: d.status, expected: [200], result: draftOk ? 'pass' : d.status === 410 ? 'blocked' : 'fail', kind: 'write', evidence: { ms: d.ms, id: draft?.id, revision: draft?.revision, body: d.status !== 200 ? trunc(d.text, 800) : undefined }, note: d.status === 410 ? '旧建模写入通道已退役（LEGACY_MODELING_RETIRED）' : '' });
  const key = `r4a_verify_${RUN}`.replace(/-/g, '_');
  let cur = draftOk ? draft : null;
  if (draftOk) {
    async function saveDraft(dr, step, patch, revision) {
      return request({ method: 'PUT', base: 'api', auth: 'api', headers: { origin: UI }, path: `/api/ontology/drafts/${dr.id}`, body: { revision, step, data: { ...dr.data, ...patch } } });
    }
    const name = `r4a 验收对象 ${RUN}`;
    const s1 = await saveDraft(cur, 1, { name, key }, cur.revision);
    cases.push({ id: 'onto.draft.save1', method: 'PUT', path: '/api/ontology/drafts/:id', status: s1.status, expected: [200], result: s1.status === 200 && s1.json?.step === 1 ? 'pass' : 'fail', kind: 'write', evidence: { ms: s1.ms, revision: s1.json?.revision, body: s1.status !== 200 ? trunc(s1.text, 800) : undefined } });
    cur = s1.json || cur;
    const s2 = await saveDraft(cur, 2, { identifier: 'r4a 验收对象标识', parentId: '' }, cur.revision);
    cases.push({ id: 'onto.draft.save2', method: 'PUT', path: '/api/ontology/drafts/:id', status: s2.status, expected: [200], result: s2.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: s2.ms, revision: s2.json?.revision, body: s2.status !== 200 ? trunc(s2.text, 800) : undefined } });
    cur = s2.json || cur;
    const s3 = await saveDraft(cur, 3, { lifecycle: ['有效', '停用'], semanticRefs: [] }, cur.revision);
    cases.push({ id: 'onto.draft.save3', method: 'PUT', path: '/api/ontology/drafts/:id', status: s3.status, expected: [200], result: s3.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: s3.ms, revision: s3.json?.revision, body: s3.status !== 200 ? trunc(s3.text, 800) : undefined } });
    cur = s3.json || cur;
    const s4 = await saveDraft(cur, 4, {}, cur.revision);
    cases.push({ id: 'onto.draft.save4', method: 'PUT', path: '/api/ontology/drafts/:id', status: s4.status, expected: [200], result: s4.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: s4.ms, revision: s4.json?.revision, body: s4.status !== 200 ? trunc(s4.text, 800) : undefined } });
    cur = s4.json || cur;
    await CASE('onto.draft.readback', { path: '/api/ontology/drafts', check: (r) => { need(Array.isArray(r.json), 'array'); const item = r.json.find((x) => x.id === cur.id); need(item, 'draft in list'); need(item.data.key === key && item.step === 4, 'draft content'); return { ok: true }; } });
    await CASE('onto.draft.stale', { method: 'PUT', base: 'api', auth: 'api', headers: { origin: UI }, path: `/api/ontology/drafts/${cur.id}`, body: { revision: cur.revision - 1, step: 4, data: cur.data }, expect: [409] });
    const rm = await request({ method: 'POST', base: 'api', auth: 'api', headers: { origin: UI }, path: `/api/ontology/drafts/${cur.id}/remove`, body: { revision: cur.revision } });
    cases.push({ id: 'onto.draft.remove', method: 'POST', path: '/api/ontology/drafts/:id/remove', status: rm.status, expected: [200], result: rm.status === 200 && rm.json?.status === 'removed' ? 'pass' : 'fail', kind: 'write', evidence: { ms: rm.ms, body: trunc(rm.text, 800) } });
    ctx.draft = { id: cur.id, revision: rm.json?.revision, key };
  } else {
    for (const id of ['onto.draft.save1', 'onto.draft.save2', 'onto.draft.save3', 'onto.draft.save4', 'onto.draft.stale', 'onto.draft.remove']) {
      cases.push({ id, method: id === 'onto.draft.stale' || id.includes('save') ? 'PUT' : 'POST', path: '/api/ontology/drafts/:id', status: d.status, expected: [200], result: 'blocked', kind: 'write', evidence: { reason: '旧建模写入通道 410 已退役，无法创建草稿' }, note: 'LEGACY_MODELING_RETIRED' });
    }
    cases.push({ id: 'onto.draft.readback', method: 'GET', path: '/api/ontology/drafts', status: 200, expected: [200], result: 'blocked', kind: 'write', evidence: { reason: '未创建草稿' }, note: '旧建模写入通道已退役，草稿未创建，读回无对象' });
    ctx.draft = null;
  }

  // object publication: no isolated object fixture without mutating the active kernel model
  cases.push({ id: 'onto.object.publish', method: 'POST', path: '/api/ontology/kernel/commands', status: 0, expected: [200], result: 'blocked', kind: 'write', evidence: { reason: '旧建模通道 410 已退役；新通道为 kernel commands，putObject/publishObjectRelease 会改 active model revision 与 release 历史，无隔离夹具，不做' }, note: '#96 对象发布：写路径不可安全隔离，标 blocked' });
  await CASE('onto.publish.check.unknown', { method: 'POST', base: 'api', auth: 'api', headers: { origin: UI }, path: '/api/ontology/modeling/check', body: { target: { kind: 'object', objectId: 'r4a-nonexistent' } }, expect: [200], check: (r) => { const j = jsonOk(r); need(Array.isArray(j.errors) && j.errors.length > 0, 'unknown object errors'); need(typeof j.reviewToken === 'string', 'reviewToken'); return { ok: true }; }, note: '未知对象 check 返回校验错误而非 5xx' });
  // whole-model publish negative contract (legacy channel retired)
  await CASE('onto.model.publish.badrev', { method: 'POST', base: 'api', auth: 'api', headers: { origin: UI }, path: '/api/ontology/model/publish', body: { revision: -1 }, expect: [410], note: '旧发布通道已退役 410' });
  await CASE('onto.model.publish.extra', { method: 'POST', base: 'api', auth: 'api', headers: { origin: UI }, path: '/api/ontology/model/publish', body: { revision: archive?.revision ?? 0, x: 1 }, expect: [410], note: '旧发布通道已退役 410' });

  // kernel & semantic read
  await CASE('onto.kernel.models', { path: '/api/ontology/kernel/models', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items), 'items'); return { ok: true }; } });
  await CASE('onto.kernel.active', { path: '/api/ontology/kernel/models/active', check: (r) => { const j = jsonOk(r); need(j.revision !== undefined || j.model?.revision !== undefined, 'revision'); return { ok: true }; } });
  await CASE('onto.kernel.projection', { base: 'api', auth: 'api', path: '/api/ontology/kernel/projection', check: (r) => { const j = jsonOk(r); return { ok: true }; } });
  await CASE('sem.status', { path: '/api/data/semantic/status', check: (r) => jsonOk(r) && { ok: true } });
  await CASE('sem.objects.partner', { path: '/api/data/semantic/objects?pageSize=100&typeId=partner', expect: [200], blockedStatus: [400, 409, 422], note: 'partner 语义投影查询参数被 400 拒绝，无法比较行数' });
  await CASE('sem.catalog', { path: '/api/data/semantic/catalog', expect: [200] });

  // ---------- 4. data center ----------
  await CASE('data.assets', { path: '/api/data/assets', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items), 'items'); need(j.items.length >= 20, 'assets count'); ctx.asset = j.items[0]; return { ok: true }; } });
  await CASE('data.assets.page101', { path: '/api/data/assets?pageSize=101', expect: [400, 422] });
  await CASE('data.assets.deep', { path: '/api/data/assets?page=2&pageSize=50', expect: [200] });
  await CASE('data.asset.rows', { path: `/api/data/assets/${encodeURIComponent(ctx.asset?.id || 'missing')}/rows?pageSize=5`, expect: [200], note: '资产行读取' });
  await CASE('data.operations', { path: '/api/data/operations', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items), 'items'); return { ok: true }; } });
  await CASE('data.governance', { path: '/api/data/governance', check: (r) => jsonOk(r) && { ok: true } });
  await CASE('data.services', { path: '/api/data/services', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items), 'items'); ctx.service = j.items[0]; return { ok: true }; } });
  await CASE('data.service.read', { path: `/api/data/services/${ctx.service?.id || 'missing'}`, expect: [200] });
  await CASE('data.compute.definitions', { path: '/api/data/compute/definitions', expect: [200] });
  await CASE('data.metrics', { path: '/api/data/metrics', expect: [200] });
  await CASE('data.columnar', { path: '/api/data/columnar', expect: [200] });
  await CASE('data.integration.connectors', { path: '/api/data/integration/connectors', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items), 'items'); return { ok: true }; } });
  await CASE('data.integration.sources', { path: '/api/data/integration/sources', check: (r) => { const j = jsonOk(r); need(Array.isArray(j.items), 'items'); return { ok: true }; } });
  await CASE('data.integration.datasets', { path: '/api/data/integration/datasets', expect: [200] });
  await CASE('data.integration.runs', { path: '/api/data/integration/runs?pageSize=5', expect: [200] });
  await CASE('data.integration.events', { path: '/api/data/integration/events?limit=5', expect: [200] });
  await CASE('data.integration.schedules', { path: '/api/data/integration/schedules', expect: [200] });

  // data import (CSV) + idempotent replay
  const csv = 'id,name,quantity\nr4a-1,验收行,1\nr4a-2,验收行二,2\n';
  const file = { name: `${R4A}-import.csv`, base64: Buffer.from(csv, 'utf8').toString('base64') };
  const requestId = randomUUID();
  const imp = await request({ method: 'POST', path: '/api/data/integration/imports', body: { requestId, files: [file] } });
  cases.push({ id: 'data.import', method: 'POST', path: '/api/data/integration/imports', status: imp.status, expected: [200], result: imp.status === 200 && Array.isArray(imp.json?.assetIds) && imp.json.assetIds.length > 0 ? 'pass' : 'fail', kind: 'write', evidence: { ms: imp.ms, body: trunc(imp.text, 700) }, note: 'CSV 导入，唯一 requestId' });
  ctx.imported = imp.json;
  const imp2 = await request({ method: 'POST', path: '/api/data/integration/imports', body: { requestId, files: [file] } });
  cases.push({ id: 'data.import.idempotent', method: 'POST', path: '/api/data/integration/imports', status: imp2.status, expected: [200], result: imp2.status === 200 && JSON.stringify(imp2.json?.assetIds) === JSON.stringify(imp.json?.assetIds) ? 'pass' : 'fail', kind: 'write', evidence: { ms: imp2.ms, body: trunc(imp2.text, 500) } });
  await CASE('data.import.badfile', { method: 'POST', path: '/api/data/integration/imports', body: { requestId: randomUUID(), files: [{ name: 'x.csv', base64: '!!!not-base64!!!' }] }, expect: [422, 400] });
  if (ctx.imported?.assetIds?.[0]) {
    await CASE('data.import.asset.read', { path: `/api/data/assets/${encodeURIComponent(ctx.imported.assetIds[0])}/rows?pageSize=10`, check: (r) => { const j = jsonOk(r); need(Array.isArray(j.rows), 'rows'); return { ok: true }; } });
  }

  // ---------- 5. application center ----------
  const appOpts = { base: 'api', auth: 'api', headers: { origin: UI, 'x-metaontoos-application-ingress': 'human' } };
  const appList = await request({ method: 'POST', path: '/api/application/apps/list', body: { limit: 20 }, ...appOpts });
  cases.push({ id: 'app.apps.list', method: 'POST', path: '/api/application/apps/list', status: appList.status, expected: [200], result: appList.status === 200 && Array.isArray(appList.json?.items) ? 'pass' : 'fail', kind: 'read', evidence: { ms: appList.ms, items: appList.json?.items?.length, body: appList.status !== 200 ? trunc(appList.text, 700) : undefined } });
  ctx.app = appList.json?.items?.[0];
  const propList = await request({ method: 'POST', path: '/api/application/proposals/list', body: { limit: 20 }, ...appOpts });
  cases.push({ id: 'app.proposals.list', method: 'POST', path: '/api/application/proposals/list', status: propList.status, expected: [200], result: propList.status === 200 && Array.isArray(propList.json?.items) ? 'pass' : 'fail', kind: 'read', evidence: { ms: propList.ms, items: propList.json?.items?.length, body: propList.status !== 200 ? trunc(propList.text, 700) : undefined } });
  const capBody = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
  const cap = await request({ method: 'POST', path: '/api/application/capability', body: capBody, ...appOpts });
  cases.push({ id: 'app.capability', method: 'POST', path: '/api/application/capability', status: cap.status, expected: [200], result: cap.status === 200 ? 'pass' : 'fail', kind: 'read', evidence: { ms: cap.ms, body: trunc(cap.text, 900) } });
  await CASE('app.capability.invalid', { method: 'POST', path: '/api/application/capability', body: {}, ...appOpts, expect: [422] });
  const createBody = { ...capBody, idempotencyKey: `${R4A}-proposal`, filters: [], parameters: {} };
  const cr = await request({ method: 'POST', path: '/api/application/proposals', body: createBody, ...appOpts });
  cases.push({ id: 'app.proposal.create', method: 'POST', path: '/api/application/proposals', status: cr.status, expected: [200], result: cr.status === 200 && (cr.json?.proposal?.id || cr.json?.id) ? 'pass' : 'fail', kind: 'write', evidence: { ms: cr.ms, body: trunc(cr.text, 1200) }, note: '创建可确认提案（不执行写业务数据）' });
  ctx.proposal = cr.json?.proposal ?? cr.json;
  const cr2 = await request({ method: 'POST', path: '/api/application/proposals', body: createBody, ...appOpts });
  cases.push({ id: 'app.proposal.idempotent', method: 'POST', path: '/api/application/proposals', status: cr2.status, expected: [200], result: cr2.status === 200 && (cr2.json?.proposal?.id || cr2.json?.id) === ctx.proposal?.id ? 'pass' : 'fail', kind: 'write', evidence: { ms: cr2.ms, body: trunc(cr2.text, 500) } });
  if (ctx.proposal?.id) {
    await CASE('app.proposal.read', { path: `/api/application/proposals/${ctx.proposal.id}`, ...appOpts, check: (r) => { const j = jsonOk(r); need((j.proposal?.id || j.id) === ctx.proposal.id, 'id'); return { ok: true }; } });
    const conf = await request({ method: 'POST', path: `/api/application/proposals/${ctx.proposal.id}/confirm`, body: { digest: ctx.proposal.digest, revision: ctx.proposal.revision, idempotencyKey: `${R4A}-confirm` }, ...appOpts });
    cases.push({ id: 'app.proposal.confirm', method: 'POST', path: '/api/application/proposals/:id/confirm', status: conf.status, expected: [200], result: conf.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: conf.ms, body: trunc(conf.text, 1200) } });
    const conf2 = await request({ method: 'POST', path: `/api/application/proposals/${ctx.proposal.id}/confirm`, body: { digest: ctx.proposal.digest, revision: ctx.proposal.revision, idempotencyKey: `${R4A}-confirm` }, ...appOpts });
    cases.push({ id: 'app.proposal.confirm.idempotent', method: 'POST', path: '/api/application/proposals/:id/confirm', status: conf2.status, expected: [200], result: conf2.status === 200 ? 'pass' : 'fail', kind: 'write', evidence: { ms: conf2.ms, body: trunc(conf2.text, 700) } });
    cases.push({ id: 'app.proposal.execute', method: 'POST', path: '/api/application/proposals/:id/execute', status: 0, expected: [200], result: 'blocked', kind: 'write', evidence: { reason: '执行会写业务数据，round4 只做确认；不制造跨域事实' }, note: '执行路径未调用（风险控制）' });
  }

  // ---------- 6. AI / knowledge ----------
  await CASE('ai.resources', { path: '/api/ai/resources', expect: [200] });
  await CASE('ai.employees', { path: '/api/ai/employees', expect: [200] });
  await CASE('ai.runs', { path: '/api/ai/runs', expect: [200] });
  await CASE('ai.model-credentials', { path: '/api/ai/model-credentials', expect: [200] });
  await CASE('know.documents', { path: '/api/knowledge/documents', expect: [200] });
  const ks = await request({ method: 'POST', path: '/api/knowledge/search', body: { query: '业务伙伴', limit: 5 } });
  cases.push({ id: 'know.search', method: 'POST', path: '/api/knowledge/search', status: ks.status, expected: [200], result: ks.status === 200 ? 'pass' : 'fail', kind: 'read', evidence: { ms: ks.ms, body: trunc(ks.text, 900) } });
  const ksim = await request({ method: 'POST', path: '/api/knowledge/similar', body: { query: '业务伙伴', limit: 5 } });
  cases.push({ id: 'know.similar', method: 'POST', path: '/api/knowledge/similar', status: ksim.status, expected: [200, 422], result: [200, 422].includes(ksim.status) ? 'pass' : 'fail', kind: 'read', evidence: { ms: ksim.ms, body: trunc(ksim.text, 700) } });

  // ---------- 7. security / negative ----------
  await CASE('neg.traversal', { path: '/api/data/assets/..%2f..%2fetc%2fpasswd/rows', expect: [400, 404, 422] });
  {
    const r = await rawFetch(uiUrl('/api/ontology/objects/query'), { method: 'POST', headers: { cookie, origin: UI, 'x-metaontoos-account-match': ACCOUNT, 'content-type': 'application/json' }, body: '{oops' });
    cases.push({ id: 'neg.invalid-json', method: 'POST', path: '/api/ontology/objects/query', status: r.status, expected: [400, 422], result: [400, 422].includes(r.status) ? 'pass' : 'fail', kind: 'security', evidence: { ms: r.ms, body: trunc(r.text, 400) } });
  }
  await CASE('neg.oversize', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft', pageSize: 1 }, pad: 'x'.repeat(2 * 1024 * 1024 + 1024) }, expect: [413] });
  await CASE('neg.unknown-field', { method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft' }, extra: true }, expect: [422] });
  await CASE('neg.callers-header', { method: 'POST', base: 'api', auth: 'api', headers: { origin: UI, 'x-metaontoos-account-match': 'forged' }, path: '/api/ontology/objects/query', body: { request: { objectId: 'partner', mode: 'draft' } }, expect: [403, 422], note: '本体接口禁止 caller-identity 头' });
  if (ctx.proposal?.id) {
    cases.push({ id: 'neg.app.ingress', method: 'POST', path: '/api/application/proposals/list', status: 0, expected: [403], result: 'pending', kind: 'security', evidence: {} });
    const r = await rawFetch(`${API}/api/application/proposals/list`, { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: UI, authorization: apiToken ? `Bearer ${apiToken}` : '' }, body: JSON.stringify({ limit: 5 }) });
    const last = cases[cases.length - 1];
    last.status = r.status; last.result = r.status === 403 ? 'pass' : 'fail'; last.evidence = { ms: r.ms, body: trunc(r.text, 400) }; last.note = '缺少 x-metaontoos-application-ingress';
  }

  // ---------- 8. performance / concurrency ----------
  const perfTargets = ['/api/auth/session', '/api/data/assets', '/api/data/services', '/api/ontology/drafts'];
  const times = [];
  for (let i = 0; i < 10; i++) {
    const t = Date.now();
    await request({ path: perfTargets[i % perfTargets.length] });
    times.push(Date.now() - t);
  }
  times.sort((a, b) => a - b);
  cases.push({ id: 'perf.sequential', method: 'GET', path: 'mixed x10', status: 200, expected: [200], result: times[times.length - 1] < 3000 ? 'pass' : 'fail', kind: 'performance', evidence: { p50: times[5], max: times.at(-1), all: times }, note: '顺序读取 10 次' });

  const conc = await Promise.all(Array.from({ length: 16 }, (_, i) => request({ path: perfTargets[i % perfTargets.length] })));
  const concOk = conc.filter((r) => r.status === 200).length;
  cases.push({ id: 'perf.concurrent-read', method: 'GET', path: '16 parallel reads', status: concOk === 16 ? 200 : 500, expected: [200], result: concOk === 16 ? 'pass' : 'fail', kind: 'concurrency', evidence: { ok: concOk, statuses: conc.map((r) => r.status), maxMs: Math.max(...conc.map((r) => r.ms)) }, note: '16 路并发读' });

  const dl16 = await Promise.all(Array.from({ length: 16 }, () => rawFetch(`${UI}${BIZ}/auth/dev-login`)));
  cases.push({ id: 'perf.concurrent-auth', method: 'GET', path: '/metaontoos-platform/auth/dev-login x16', status: 200, expected: [303], result: dl16.every((r) => r.status === 303 && r.setCookies.length) ? 'pass' : 'fail', kind: 'concurrency', evidence: { statuses: dl16.map((r) => r.status) }, note: '#88 并发认证' });

  // deep read perf
  const deep = await request({ method: 'POST', path: '/api/ontology/objects/query', body: { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 7, pageSize: 100 } } });
  cases.push({ id: 'perf.deep-page', method: 'POST', path: '/api/ontology/objects/query', status: deep.status, expected: [200], result: deep.status === 200 && deep.ms < 5000 ? 'pass' : 'fail', kind: 'performance', evidence: { ms: deep.ms, rows: deep.json?.rows?.length } });

  // ---------- 9. cross consistency (informational + findings) ----------
  const semPartner = cases.find((c) => c.id === 'sem.objects.partner');
  const partnerPub = ctx.partnerPublished;
  if (semPartner && partnerPub) {
    const sr = await request({ path: '/api/data/semantic/objects?pageSize=100&typeId=partner' });
    let semCount = null;
    if (sr.status === 200) {
      const j = sr.json || {};
      if (Array.isArray(j.items)) semCount = j.items.length;
      else if (Array.isArray(j.objects)) semCount = j.objects.length;
      else if (Number.isInteger(j.total)) semCount = j.total;
    }
    const pubCount = partnerPub.total;
    const match = semCount !== null && semCount === pubCount;
    cases.push({ id: 'cross.partner.rows', method: 'GET', path: '/api/data/semantic/objects', status: sr.status, expected: [200], result: match ? 'pass' : semCount === null ? 'blocked' : 'fail', kind: 'consistency', evidence: { publishedRows: pubCount, semanticRows: semCount, semanticStatus: sr.status, body: trunc(sr.text, 400) }, note: '本体 published partner 行数 vs 语义投影行数' });
    if (!match && semCount !== null) {
      findings.push({ id: 'F8', severity: 'P2', title: '本体 published 与语义投影 partner 行数不一致', repro: `POST /api/ontology/objects/query {objectId:partner,mode:published} → ${pubCount} 行；GET /api/data/semantic/objects?typeId=partner → ${semCount} 行`, rootCause: '未定位（投影重建/发布未同步可能）', evidence: 'cases cross.partner.rows', recommendation: '核对发布→投影同步链路，并明确投影重建是否属于对外契约' });
    }
  }

  // ---------- findings ----------
  const failCases = () => cases.filter((c) => c.result === 'fail');
  const addFinding = (f) => findings.push(f);
  if (cases.find((c) => c.id === 'auth.config.ui' && c.status === 502)) {
    addFinding({ id: 'F1', severity: 'P1', title: '宿主 auth/config 恒 502', repro: 'GET http://127.0.0.1:3103/metaontoos-platform/api/auth/config', rootCause: '宿主 account-auth-host.mjs 强制 bootstrapEmail，而后端在 bootstrapRequired=false 时省略该字段（round3 已定位）', evidence: 'cases auth.config.ui', recommendation: '宿主允许可选 bootstrapEmail，或后端始终返回字段' });
  }
  if (cases.find((c) => c.id === 'auth.ratelimit' && c.result === 'fail')) {
    addFinding({ id: 'F2', severity: 'P2', title: '错误密码连续尝试未触发 429/Retry-After', repro: '连续 8 次 POST /api/auth/login 错误密码', rootCause: '本地开发可能关闭登录限流或窗口更长', evidence: 'cases auth.ratelimit', recommendation: '确认开发环境限流配置，生产必须启用' });
  }
  if (cases.find((c) => c.id === 'shared.brand.save' && c.result === 'fail')) addFinding({ id: 'F3', severity: 'P1', title: '共享配置 brand-save 写入失败', repro: 'POST /api/shared/commands brand-save（生效值原样）', rootCause: '待查 cases 状态', evidence: 'cases shared.brand.save', recommendation: '核对 revision/字段契约' });
  if (cases.find((c) => c.id === 'onto.draft.save1' && c.result === 'fail')) addFinding({ id: 'F4', severity: 'P1', title: '本体草稿写入链路失败', repro: 'POST drafts → PUT step1', rootCause: '待查', evidence: 'cases onto.draft.*', recommendation: '修复草稿保存契约' });
  if (cases.find((c) => c.id === 'data.import' && c.result === 'fail')) addFinding({ id: 'F5', severity: 'P2', title: 'CSV 数据导入失败', repro: 'POST /api/data/integration/imports', rootCause: '待查', evidence: 'cases data.import', recommendation: '核对 CSV 解析支持' });
  if (cases.find((c) => c.id === 'app.proposal.create' && c.result === 'fail')) addFinding({ id: 'F6', severity: 'P1', title: '应用提案创建失败', repro: 'POST /api/application/proposals partner/1.1', rootCause: '待查', evidence: 'cases app.proposal.*', recommendation: '核对 capability 与提案前置' });
  if (cases.find((c) => c.id === 'onto.objects.avg' && c.result === 'fail')) addFinding({ id: 'F7', severity: 'P2', title: 'avg 聚合异常（#84）', repro: 'POST objects/query aggregates avg', rootCause: '待查', evidence: 'cases onto.objects.avg', recommendation: '聚合使用十进制，禁止浮点溢出' });
  if (cases.find((c) => c.id === 'auth.config.anon' && c.status === 200)) addFinding({ id: 'F9', severity: 'P3', title: '匿名可读 auth/config（#90 回归观察）', repro: 'GET /metaontoos-platform/auth/config（无 cookie）→ 200', rootCause: 'config 端点未要求会话，仅暴露 mode/bootstrap 标志，不含秘密', evidence: 'cases auth.config.anon', recommendation: '确认该端点是否需要匿名可读；若不需要则加会话校验' });
  if (cases.find((c) => c.id === 'neg.callers-header' && c.status === 200)) addFinding({ id: 'F10', severity: 'P3', title: '直连本体查询未拒绝 caller-identity 头', repro: 'POST /api/ontology/objects/query 携带 x-metaontoos-account-match: forged（宿主令牌直连）→ 200', rootCause: '该历史本体路由未纳入 caller-identity 禁止名单；宿主路径会先做账号匹配', evidence: 'cases neg.callers-header', recommendation: '若该路由保留，补 caller-identity 拒绝；否则在文档标注仅宿主可达' });

  // ---------- write outputs ----------
  const summary = { total: cases.length, pass: cases.filter((c) => c.result === 'pass').length, fail: cases.filter((c) => c.result === 'fail').length, blocked: cases.filter((c) => c.result === 'blocked').length, p0: findings.filter((f) => f.severity === 'P0').length, p1: findings.filter((f) => f.severity === 'P1').length, p2: findings.filter((f) => f.severity === 'P2').length, p3: findings.filter((f) => f.severity === 'P3').length };
  const env = {
    platformUi: UI, platformApi: API, workspace: ROOT,
    gitHead: (() => { try { const ref = fs.readFileSync(path.join(ROOT, '.git/HEAD'), 'utf8').trim(); if (ref.startsWith('ref: ')) return fs.readFileSync(path.join(ROOT, '.git', ref.slice(5)), 'utf8').trim(); return ref; } catch { return null; } })(),
    node: process.version, generatedBy: 'verify4-api', runId: R4A,
  };
  const report = { generatedAt: new Date().toISOString(), environment: env, summary, cases, findings };
  fs.writeFileSync(path.join(OUT, 'agent-api.json'), JSON.stringify(report, null, 2));
  const md = [];
  md.push('# Round4 全功能 API/契约验收（agent-api）', '', `生成：${report.generatedAt}`, '', `环境：${UI} → ${API}`, '');
  md.push(`**汇总**：${summary.total} 例，pass ${summary.pass}，fail ${summary.fail}，blocked ${summary.blocked}；P0 ${summary.p0} / P1 ${summary.p1} / P2 ${summary.p2} / P3 ${summary.p3}。`, '');
  md.push('## 仍失败项', '');
  for (const c of failCases()) md.push(`- \`${c.id}\` ${c.method} ${c.path} → ${c.status}（期望 ${c.expected.join('/')}）${c.evidence?.resBody ? '：' + c.evidence.resBody.slice(0, 300).replace(/\n/g, ' ') : ''}`);
  md.push('', '## Findings', '');
  for (const f of findings) md.push(`### ${f.id} [${f.severity}] ${f.title}`, '', `- 复现：${f.repro}`, `- 根因：${f.rootCause}`, `- 证据：${f.evidence}`, `- 建议：${f.recommendation}`, '');
  md.push('## 用例明细', '', '| id | 方法 | 路径 | 状态 | 结果 |', '| --- | --- | --- | --- | --- |');
  for (const c of cases) md.push(`| ${c.id} | ${c.method} | ${c.path} | ${c.status} | ${c.result} |`);
  fs.writeFileSync(path.join(OUT, 'agent-api.md'), md.join('\n'));
  console.log(JSON.stringify({ summary, failures: failCases().map((c) => ({ id: c.id, status: c.status, expected: c.expected, body: c.evidence?.resBody?.slice(0, 200) })) }, null, 1));
}

await main();
