// Option A QA: API-level acceptance against the 3107 demo stack.
// Read-only except: one proposal confirm+execute (baseline is reset afterwards) and one 1.1 publish if a draft exists.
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
  console.log(`[${entry.status.toUpperCase()}] ${id} ${name} :: ${String(actual).slice(0, 220)}`);
  if (evidence !== undefined) transcript[id] = evidence;
  return entry;
};

const session = {};
async function login(label, email, password) {
  const response = await fetch(BASE + PREFIX + '/auth/login', {
    method: 'POST',
    headers: {'content-type': 'application/json', origin: BASE, accept: 'application/json'},
    body: JSON.stringify({email, password}),
  });
  const cookies = (response.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
  const cookie = cookies.find((c) => c.startsWith('metaontoos_session=')) ?? '';
  if (!cookie) throw new Error(`login ${label} failed: HTTP ${response.status} ${(await response.text()).slice(0, 120)}`);
  const me = await (await fetch(BASE + PREFIX + '/auth/session', {headers: {cookie}})).json();
  session[label] = {cookie, account: me?.user?.id, email: me?.user?.email, principal: me?.user?.principalId};
  console.log('login', label, me?.user?.email, me?.user?.principalId, 'account', me?.user?.id);
}
async function call(label, method, path, body) {
  const s = session[label];
  const headers = {cookie: s.cookie, accept: 'application/json', 'x-metaontoos-account-match': s.account};
  if (body !== undefined) { headers['content-type'] = 'application/json'; headers.origin = BASE; }
  const response = await fetch(BASE + PREFIX + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text.slice(0, 400); }
  return {status: response.status, body: json};
}
const query = async (label, objectId, version, pageSize = 20, filters = []) =>
  call(label, 'POST', '/ontology-api/objects/query', {request: {objectId, mode: 'published', version, page: 1, pageSize, filters}});
const total = (result) => Number(result.body?.totalRows ?? -1);
const fields = (result) => Array.isArray(result.body?.fields) ? result.body.fields : [];
const findRow = (result, recordId) => (result.body?.rows ?? []).find((row) => row.recordId === recordId);

await login('admin', credentials['demo-admin'].email, credentials['demo-admin'].password);
await login('planner', credentials['demo-planner'].email, credentials['demo-planner'].password);
await login('warehouse', credentials['demo-warehouse'].email, credentials['demo-warehouse'].password);
await login('viewer', credentials['demo-viewer'].email, credentials['demo-viewer'].password);
await login('buyer', credentials['demo-buyer'].email, credentials['demo-buyer'].password);

// 1) active 1.0 release data plane
const material = await query('admin', 'object-poc-material', '1.0');
const inventory = await query('admin', 'object-poc-inventory', '1.0');
const supplier = await query('admin', 'object-poc-supplier', '1.0');
record('E2E-01', '业务对象发布数据面 1.0：物料 24 / 库存 48 / 供应商 8',
  '24/48/8',
  `${total(material)}/${total(inventory)}/${total(supplier)}`,
  total(material) === 24 && total(inventory) === 48 && total(supplier) === 8,
  {material: total(material), inventory: total(inventory), supplier: total(supplier)});

// 2) preview page size 5, same version, no contract error
const preview = await query('admin', 'object-poc-material', '1.0', 5);
record('E2E-02', '物料预览 5 / 24（pageSize=5，同一发布版本）',
  'rows=5, total=24, modelVersion=1.0',
  `rows=${preview.body?.rows?.length}, total=${total(preview)}, modelVersion=${preview.body?.modelVersion}`,
  preview.status === 200 && preview.body?.rows?.length === 5 && total(preview) === 24 && preview.body?.modelVersion === '1.0',
  {status: preview.status, rows: preview.body?.rows?.length, total: total(preview)});

// 3) pending proposal -> same account confirm + execute -> readback 25
const proposals = await call('admin', 'POST', '/application-api/proposals/list', {limit: 20});
const pending = (proposals.body?.items ?? []).find((item) => item.status === 'pending');
record('E2E-03', '存在待确认提案（INV-0003 22→25）', 'pending 1 条', pending ? pending.id : 'none', Boolean(pending), pending ?? null);
let executeOk = false, readback = null, receipt = null;
if (pending) {
  const detail = await call('warehouse', 'GET', `/application-api/proposals/${pending.id}`);
  const proposal = detail.body?.proposal;
  const before = JSON.stringify(detail.body).includes('"22"');
  const after = JSON.stringify(detail.body).includes('"25"');
  record('E2E-04', '提案详情：before 22 / after 25 / 确认组可见', 'before=22, after=25, canConfirm 信息存在',
    `status=${detail.status}, before=${before}, after=${after}, eligibility=${JSON.stringify(detail.body?.eligibility ?? null)}`,
    detail.status === 200 && before && after, {proposal: proposal ? {id: proposal.id, status: proposal.status, digest: proposal.digest, revision: proposal.revision} : null});

  const decision = {digest: proposal?.digest, revision: proposal?.revision, idempotencyKey: crypto.randomUUID()};
  const confirmed = await call('warehouse', 'POST', `/application-api/proposals/${pending.id}/confirm`, decision);
  record('E2E-05', '同一账号（warehouse）人工确认提案', '200 且状态 confirmed',
    `status=${confirmed.status}, code=${confirmed.body?.code ?? ''}, proposalStatus=${confirmed.body?.proposal?.status ?? ''}`,
    confirmed.status === 200, {status: confirmed.status, body: confirmed.body?.proposal?.status ?? confirmed.body});

  if (confirmed.status === 200) {
    const executed = await call('warehouse', 'POST', `/application-api/proposals/${pending.id}/execute`, {...decision, idempotencyKey: crypto.randomUUID()});
    receipt = executed.body?.proposal?.result?.executionId ?? null;
    record('E2E-06', '同一账号（warehouse）显式执行提案', '200 且回执 executionId',
      `status=${executed.status}, proposalStatus=${executed.body?.proposal?.status ?? ''}, receipt=${receipt}`,
      executed.status === 200 && Boolean(receipt), {status: executed.status, receipt});

    const afterExecute = await query('admin', 'object-poc-inventory', '1.0', 50);
    const row = findRow(afterExecute, 'INV-0003');
    readback = row?.values?.['property-poc-inv-available'] ?? null;
    record('E2E-07', '执行后读回 INV-0003 可用库存 = 25（同一数据面）', '25',
      `available=${readback}, stateRevision=${row?.state?.revision ?? 'n/a'}`,
      readback === '25' || readback === 25, {available: readback});
    executeOk = readback === '25' || readback === 25;
  }
}

// 4) viewer masking: same object/release, one fewer field, safety stock absent
const adminMaterialFields = fields(material).map((field) => field.id);
const viewerMaterial = await query('viewer', 'object-poc-material', '1.0');
const viewerFields = fields(viewerMaterial).map((field) => field.id);
const safety = 'property-poc-material-safety-stock';
record('E2E-08', 'viewer 掩码：同对象同 release 比 admin 少字段且无安全库存',
  `admin=${adminMaterialFields.length}, viewer=${viewerFields.length}, safetyHidden=true`,
  `admin=${adminMaterialFields.length}, viewer=${viewerFields.length}, viewerStatus=${viewerMaterial.status}, safetyPresent=${viewerFields.includes(safety)}`,
  viewerMaterial.status === 200 && viewerFields.length === adminMaterialFields.length - 1 && !viewerFields.includes(safety),
  {adminFields: adminMaterialFields.length, viewerFields: viewerFields.length, hidden: adminMaterialFields.filter((id) => !viewerFields.includes(id))});

// 5) buyer boundary: shared configuration denied with business message
const buyerShared = await call('buyer', 'GET', '/shared-api/state');
record('E2E-09', 'buyer 访问共享配置被拒且返回业务文案', '403 + 中文业务文案（非技术码直出）',
  `status=${buyerShared.status}, code=${buyerShared.body?.code ?? ''}, message=${String(buyerShared.body?.message ?? '').slice(0, 60)}`,
  buyerShared.status === 403 && /[\u4e00-\u9fa5]/.test(String(buyerShared.body?.message ?? '')), {status: buyerShared.status, body: buyerShared.body});

// 6) optional 1.1 publish when a draft exists
const models = await call('admin', 'GET', '/ontology-kernel-api/models?page=1&pageSize=50');
const drafts = (models.body?.items ?? []).filter((item) => item.status === 'draft' && item.modelId === 'demo-ontology');
const materialDraft = drafts.find((item) => String(item.version).includes('1.1'));
transcript.drafts = drafts.map((item) => item.version);
let publish = {attempted: false, draft: materialDraft?.version ?? null};
if (materialDraft) {
  const check = await call('admin', 'POST', '/ontology-api/modeling/check', {target: {kind: 'object', objectId: 'object-poc-material'}});
  const snapshotRevision = check.body?.revision;
  const reviewToken = check.body?.reviewToken;
  const published = await call('admin', 'POST', '/ontology-api/modeling/command', {
    revision: snapshotRevision,
    command: {type: 'publish-object', objectId: 'object-poc-material', version: '1.1', scope: 'demo', changeNote: 'Option A QA publish', reviewToken},
  });
  const afterPublish = await query('admin', 'object-poc-material', '1.1');
  publish = {attempted: true, draft: materialDraft.version, check: check.status, publish: published.status, code: published.body?.code, afterTotal: afterPublish.body?.totalRows};
  record('E2E-10', '发布物料 1.1 后数据面 24 条且无 409', 'publish 200, count=24',
    `check=${check.status}, publish=${published.status}, code=${published.body?.code ?? ''}, count=${afterPublish.body?.totalRows ?? afterPublish.body?.code}`,
    published.status === 200 && afterPublish.status === 200 && afterPublish.body?.totalRows === 24, publish);
} else {
  record('E2E-10', '发布物料 1.1 后数据面 24 条且无 409', '存在 1.1 草稿并发布', `未找到 1.1 草稿（drafts=${drafts.map((d) => d.version).join('|') || 'none'}）`, false, publish);
}

writeFileSync(OUT + 'e2e-api.json', JSON.stringify({generatedAt: new Date().toISOString(), checks, transcript, publish, executeOk}, null, 2));
const failed = checks.filter((check) => check.status === 'fail');
console.log(`\n共 ${checks.length} 项：通过 ${checks.length - failed.length}，失败 ${failed.length}`);
process.exit(failed.length ? 1 : 0);
