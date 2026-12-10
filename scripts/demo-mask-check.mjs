#!/usr/bin/env node
/**
 * 掩码信号契约探针（只读，不发写请求）。
 *
 * 校验发布数据面必须由后端权威返回 hiddenFields，且与「发布定义字段 − 返回字段」差集一致：
 *   - admin：hiddenFields=[]（是空数组，不是缺失）
 *   - viewer：hiddenFields 严格等于 [安全库存字段 ID]，且字段差集与它完全相等
 *   - 隐藏字段不出现在 values/rawValues/missingFields/sums/aggregates；空结果页也带信号
 *   - 隐藏字段 filter → 403 QUERY_FIELD_FORBIDDEN
 *
 * 用法：
 *   node scripts/demo-mask-check.mjs --base http://127.0.0.1:3107 \
 *     --credentials <identity-credentials.json> [--version 1.0]
 *
 * 退出码：0 全部通过；1 有失败；2 执行错误。
 */
import {readFileSync, existsSync} from 'node:fs';

const arg = (name, fallback = '') => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};

const base = arg('base', 'http://127.0.0.1:3107').replace(/\/$/, '');
const prefix = arg('prefix', '/metaontoos-platform').replace(/\/$/, '');
const credentialsPath = arg('credentials');
const version = arg('version', '1.0');
const safety = 'property-poc-material-safety-stock';
const material = 'object-poc-material';

if (!credentialsPath || !existsSync(credentialsPath)) {
  console.error(`[ERROR] credentials file not found: ${credentialsPath}`);
  process.exit(2);
}
const credentials = JSON.parse(readFileSync(credentialsPath, 'utf8'));

async function login(who) {
  const response = await fetch(base + prefix + '/auth/login', {
    method: 'POST',
    headers: {'content-type': 'application/json', origin: base, accept: 'application/json'},
    body: JSON.stringify({email: who.email, password: who.password}),
    signal: AbortSignal.timeout(15000),
  });
  const cookie = (response.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('metaontoos_session='));
  if (response.status !== 200 || !cookie) throw new Error(`login failed ${who.email}: HTTP ${response.status}`);
  const me = await (await fetch(base + prefix + '/auth/session', {headers: {cookie, accept: 'application/json'}})).json();
  return {cookie, account: me?.user?.id};
}

const call = async (session, path, body) => {
  const response = await fetch(base + prefix + path, {
    method: 'POST',
    headers: {cookie: session.cookie, accept: 'application/json', 'x-metaontoos-account-match': session.account, 'content-type': 'application/json', origin: base},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text.slice(0, 200); }
  return {status: response.status, body: json};
};

let failed = 0;
const check = (id, ok, detail) => {
  if (!ok) failed += 1;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${id} ${detail}`);
};

try {
  const admin = await login(credentials['demo-admin']);
  const viewer = await login(credentials['demo-viewer']);
  const request = {objectId: material, mode: 'published', version, page: 1, pageSize: 5};
  const adminResult = await call(admin, '/ontology-api/objects/query', {request});
  const viewerResult = await call(viewer, '/ontology-api/objects/query', {request});

  check('MASK-01', adminResult.status === 200 && Array.isArray(adminResult.body?.hiddenFields) && adminResult.body.hiddenFields.length === 0,
    `admin 200 且 hiddenFields=[]（得到 ${JSON.stringify(adminResult.body?.hiddenFields)}）`);
  const expectedHidden = [safety];
  const viewerHidden = viewerResult.body?.hiddenFields;
  check('MASK-02', viewerResult.status === 200 && Array.isArray(viewerHidden) && JSON.stringify(viewerHidden) === JSON.stringify(expectedHidden),
    `viewer 200 且 hiddenFields 严格等于 ${JSON.stringify(expectedHidden)}（得到 ${JSON.stringify(viewerHidden)}）`);

  const defined = Number(arg('defined', '14'));
  const viewerFields = Array.isArray(viewerResult.body?.fields) ? viewerResult.body.fields.map((field) => field.id) : [];
  check('MASK-03', viewerFields.length === defined - 1 && !viewerFields.includes(safety),
    `viewer 返回 ${viewerFields.length} 字段（定义 ${defined} − 1），安全库存不在 fields`);
  check('MASK-08', defined - viewerFields.length === (viewerHidden?.length ?? -1),
    `字段差集 ${defined - viewerFields.length} 与 hiddenFields 数量 ${viewerHidden?.length ?? -1} 相等`);

  const row = (viewerResult.body?.rows ?? []).find((item) => item.recordId === 'MAT-1001') ?? viewerResult.body?.rows?.[0];
  const leaked = row && (safety in (row.values ?? {}) || safety in (row.rawValues ?? {}) || (row.missingFields ?? []).includes(safety));
  check('MASK-04', Boolean(row) && !leaked, 'viewer 行值/rawValues/missingFields 均不含被掩码字段');
  const sumsLeak = Object.hasOwn(viewerResult.body?.sums ?? {}, safety) || Object.keys(viewerResult.body?.aggregates ?? {}).some((key) => key.endsWith(':' + safety));
  check('MASK-05', !sumsLeak, 'sums/aggregates 不含被掩码字段');

  const denied = await call(viewer, '/ontology-api/objects/query', {request: {...request, filters: [{propertyId: safety, op: 'eq', value: '500'}]}});
  check('MASK-06', denied.status === 403 && denied.body?.code === 'QUERY_FIELD_FORBIDDEN',
    `隐藏字段 filter 返回 403 QUERY_FIELD_FORBIDDEN（得到 ${denied.status} ${denied.body?.code ?? ''}）`);

  const adminFilter = await call(admin, '/ontology-api/objects/query', {request: {...request, filters: [{propertyId: safety, op: 'eq', value: '500'}]}});
  check('MASK-07', adminFilter.status === 200 && Number(adminFilter.body?.matchingCount ?? -1) === 1,
    `admin 用同一字段 filter 正常（matchingCount=${adminFilter.body?.matchingCount}）`);

  const empty = await call(viewer, '/ontology-api/objects/query', {request: {...request, filters: [{propertyId: 'property-poc-material-code', op: 'eq', value: 'NO-SUCH-MATERIAL'}]}});
  check('MASK-09', empty.status === 200 && (empty.body?.rows ?? []).length === 0
    && JSON.stringify(empty.body?.hiddenFields) === JSON.stringify(expectedHidden),
    `空结果页仍带 hiddenFields=${JSON.stringify(empty.body?.hiddenFields)}，rows=${(empty.body?.rows ?? []).length}`);
} catch (error) {
  console.error(`[ERROR] ${error?.message ?? error}`);
  process.exit(2);
}

console.log(`掩码契约：${failed ? `FAIL（${failed} 项）` : 'PASS'}`);
process.exit(failed ? 1 : 0);
