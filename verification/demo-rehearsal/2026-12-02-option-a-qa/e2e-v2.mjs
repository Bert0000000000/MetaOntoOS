// Option A QA round 2: viewer masking, 1.1 publish record, full mainline, buyer boundary.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';

const BASE = 'http://127.0.0.1:3107';
const PREFIX = '/metaontoos-platform';
const OUT = new URL('./', import.meta.url).pathname.replace(/^\//, '');
mkdirSync(OUT, {recursive: true});
const credentials = JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json', 'utf8'));

const checks = [];
const transcript = {};
const record = (id, name, expected, actual, ok, evidence) => {
  const entry = {id, name, expected, actual, status: ok ? 'pass' : 'fail'};
  checks.push(entry);
  console.log(`[${entry.status.toUpperCase()}] ${id} ${name} :: ${String(actual).slice(0, 200)}`);
  if (evidence !== undefined) transcript[id] = evidence;
};
const session = {};
async function login(label) {
  const who = credentials['demo-' + label];
  const response = await fetch(BASE + PREFIX + '/auth/login', {method: 'POST', headers: {'content-type': 'application/json', origin: BASE}, body: JSON.stringify({email: who.email, password: who.password})});
  const cookie = (response.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const me = await (await fetch(BASE + PREFIX + '/auth/session', {headers: {cookie}})).json();
  session[label] = {cookie, account: me.user.id, principal: me.user.principalId};
}
async function call(label, method, path, body) {
  const s = session[label];
  const headers = {cookie: s.cookie, accept: 'application/json', 'x-metaontoos-account-match': s.account};
  if (body !== undefined) { headers['content-type'] = 'application/json'; headers.origin = BASE; }
  const response = await fetch(BASE + PREFIX + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
  const text = await response.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text.slice(0, 300); }
  return {status: response.status, body: json};
}
const query = (label, objectId, version, pageSize = 5, filters = []) =>
  call(label, 'POST', '/ontology-api/objects/query', {request: {objectId, mode: 'published', version, page: 1, pageSize, filters}});
const count = (result) => Number(result.body?.totalRows ?? -1);
const fieldIds = (result) => (result.body?.fields ?? []).map((field) => field.id);

await login('admin');
await login('planner');
await login('warehouse');
await login('viewer');
await login('buyer');

// 1) active 1.0 release data plane + preview
const active = await call('admin', 'GET', '/ontology-kernel-api/models/active');
const m10 = await query('admin', 'object-poc-material', '1.0');
const i10 = await query('admin', 'object-poc-inventory', '1.0');
const s10 = await query('admin', 'object-poc-supplier', '1.0');
const preview = await query('admin', 'object-poc-material', '1.0', 5);
record('R2-01', 'active 1.0 发布数据面 24/48/8', '24/48/8',
  `${count(m10)}/${count(i10)}/${count(s10)}（active=${active.body?.definition?.version}）`,
  active.body?.definition?.version === '1.0' && count(m10) === 24 && count(i10) === 48 && count(s10) === 8,
  {active: active.body?.definition?.version, material: count(m10), inventory: count(i10), supplier: count(s10)});
record('R2-02', '物料预览 5/24', 'rows=5, total=24',
  `rows=${preview.body?.rows?.length}, total=${count(preview)}, modelVersion=${preview.body?.modelVersion}`,
  preview.body?.rows?.length === 5 && count(preview) === 24, {rows: preview.body?.rows?.length, total: count(preview)});

// 2) viewer masking
const vm = await query('viewer', 'object-poc-material', '1.0');
const vi = await query('viewer', 'object-poc-inventory', '1.0');
const vs = await query('viewer', 'object-poc-supplier', '1.0');
const safety = 'property-poc-material-safety-stock';
const mat1001 = (vm.body?.rows ?? []).find((row) => row.recordId === 'MAT-1001');
record('R2-03', 'viewer 读取发布数据面 200、24/48/8', '200 且 24/48/8',
  `${vm.status}/${vi.status}/${vs.status} → ${count(vm)}/${count(vi)}/${count(vs)}`,
  vm.status === 200 && vi.status === 200 && vs.status === 200 && count(vm) === 24 && count(vi) === 48 && count(vs) === 8,
  {material: count(vm), inventory: count(vi), supplier: count(vs)});
record('R2-04', 'viewer 安全库存字段与行值均不可见', `admin=${fieldIds(m10).length} 字段, viewer=${fieldIds(vm).length}，无 ${safety}`,
  `admin=${fieldIds(m10).length}, viewer=${fieldIds(vm).length}, fieldHidden=${!fieldIds(vm).includes(safety)}, valueHidden=${mat1001?.values?.[safety] === undefined}`,
  fieldIds(vm).length === fieldIds(m10).length - 1 && !fieldIds(vm).includes(safety) && mat1001?.values?.[safety] === undefined,
  {adminFields: fieldIds(m10).length, viewerFields: fieldIds(vm).length});
const denied = await query('viewer', 'object-poc-material', '1.0', 5, [{propertyId: safety, op: 'eq', value: '500'}]);
record('R2-05', 'viewer 用隐藏字段过滤 → 403 QUERY_FIELD_FORBIDDEN', '403 + QUERY_FIELD_FORBIDDEN',
  `${denied.status} ${denied.body?.code ?? ''}`,
  denied.status === 403 && denied.body?.code === 'QUERY_FIELD_FORBIDDEN', {status: denied.status, code: denied.body?.code});

// 3) 1.1 publish record (independent of Forge log)
const snapshot = await call('admin', 'GET', '/ontology-kernel-api/models/demo-ontology/versions/snapshot-8');
const releases = snapshot.body?.definition?.sections?.releases ?? snapshot.body?.definition?.releases ?? [];
const release11 = releases.find((item) => item?.objectId === 'object-poc-material' && item?.version === '1.1');
const properties = release11?.snapshot?.objects?.find((item) => item.id === 'object-poc-material')?.properties ?? [];
const replenish = properties.find((item) => String(item.id).includes('replenish'));
record('R2-06', '发布记录 snapshot-8 真实存在且含物料 1.1（补货策略 origin=source）', 'published revision 3，15 属性，1.1 release，origin=source',
  `status=${snapshot.body?.status}, revision=${snapshot.body?.revision}, release11=${Boolean(release11)}, properties=${properties.length}, replenish=${replenish?.origin ?? 'none'}`,
  snapshot.body?.status === 'published' && snapshot.body?.revision === 3 && Boolean(release11) && properties.length === 15 && replenish?.origin === 'source',
  {publishedAt: release11?.publishedAt, replenish: replenish ? {id: replenish.id, origin: replenish.origin} : null});
const m11 = await query('admin', 'object-poc-material', '1.1');
record('R2-07', 'active 回 1.0 后 1.1 数据面不可读（版本指针语义，符合设计）', '404 RELEASE_NOT_FOUND',
  `${m11.status} ${m11.body?.code ?? ''}`, m11.status === 404 && m11.body?.code === 'RELEASE_NOT_FOUND', {status: m11.status, code: m11.body?.code});

// 4) same-account confirm + execute P1 -> readback 25
const proposals = await call('admin', 'POST', '/application-api/proposals/list', {limit: 20});
const pending = (proposals.body?.items ?? []).find((item) => item.status === 'pending');
let confirmed = null, executed = null, readback = null;
if (pending) {
  const detail = await call('warehouse', 'GET', `/application-api/proposals/${pending.id}`);
  const proposal = detail.body?.proposal;
  confirmed = await call('warehouse', 'POST', `/application-api/proposals/${pending.id}/confirm`, {digest: proposal.digest, revision: proposal.revision, idempotencyKey: crypto.randomUUID()});
  const afterConfirm = confirmed.body?.proposal;
  executed = await call('warehouse', 'POST', `/application-api/proposals/${pending.id}/execute`, {digest: afterConfirm?.digest, revision: afterConfirm?.revision, idempotencyKey: crypto.randomUUID()});
  const inventory = await query('admin', 'object-poc-inventory', '1.0', 50);
  const row = (inventory.body?.rows ?? []).find((item) => item.recordId === 'INV-0003');
  readback = row?.values?.['property-poc-inv-available'];
  transcript['R2-08'] = {confirm: confirmed.status, execute: executed.status, receipt: executed.body?.proposal?.result?.executionId ?? null, readback, stateRevision: row?.state?.revision};
  record('R2-09', '同一账号（warehouse）确认 + 执行 P1 后读回 25', 'confirm 200、execute 200、readback 25',
    `confirm=${confirmed.status}, execute=${executed.status}, readback=${readback}, receipt=${transcript['R2-08'].receipt}`,
    confirmed.status === 200 && executed.status === 200 && (readback === '25' || readback === 25), transcript['R2-08']);
} else {
  record('R2-09', '同一账号确认 + 执行 P1 后读回 25', '存在 pending 提案', '没有 pending 提案', false);
}

// 5) buyer boundary
const buyerShared = await call('buyer', 'GET', '/shared-api/state');
record('R2-10', 'buyer 共享配置 403 + 业务文案', '403 且中文业务文案',
  `${buyerShared.status} ${buyerShared.body?.code ?? ''} ${String(buyerShared.body?.message ?? '').slice(0, 40)}`,
  buyerShared.status === 403 && /[\u4e00-\u9fa5]/.test(String(buyerShared.body?.message ?? '')), {status: buyerShared.status, body: buyerShared.body});

// 6) BOM remains an explained 422, not a demo path
const bom = await query('admin', 'object-poc-bom', '1.0');
record('R2-11', 'BOM 1.0 仍为可解释 422（不进演示）', '422 BOUND_FIELD_MISSING',
  `${bom.status} ${bom.body?.code ?? ''}`, bom.status === 422 && bom.body?.code === 'BOUND_FIELD_MISSING', {status: bom.status, code: bom.body?.code});

writeFileSync(OUT + 'e2e-v2.json', JSON.stringify({generatedAt: new Date().toISOString(), checks, transcript}, null, 2));
const failed = checks.filter((check) => check.status === 'fail');
console.log(`\n共 ${checks.length} 项：通过 ${checks.length - failed.length}，失败 ${failed.length}`);
process.exit(failed.length ? 1 : 0);
