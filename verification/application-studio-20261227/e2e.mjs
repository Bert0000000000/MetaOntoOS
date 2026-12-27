import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateObjectQueryShape } from '../../frontend/packages/workbench/src/contracts/object-query.mjs';
import { validateApplicationResponse } from '../../frontend/packages/workbench/src/contracts/application-response.mjs';

const require = createRequire('D:/Hermes/Runtime/MetaOntoOS/development/browser-driver/package.json');
const { chromium } = require('playwright-core');
const out = resolve('verification/application-studio-20261227');
mkdirSync(out, { recursive: true });

const sha = value => createHash('sha256').update(value).digest('hex');
const canonical = value => Array.isArray(value)
  ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object'
    ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
    : JSON.stringify(value);
const h = ch => ch.repeat(64);

// ---------- formal model fixture (browser-side model contract + workbench release) ----------
const modelId = 'orders-model';
const version = '1.0';
const workbenchProperties = [
  { id: 'review', name: '复核状态', key: 'review', type: 'string', required: true, origin: 'platform' },
  { id: 'amount', name: '金额', key: 'amount', type: 'number', required: false, origin: 'platform' },
  { id: 'note', name: '备注', key: 'note', type: 'string', required: false, origin: 'platform' },
];
const orderObject = { id: 'orders', name: '订单', description: '订单复核对象', properties: workbenchProperties };
const binding = {
  provider: 'platform-property-update', version: 1, resourceId: 'application',
  assignments: [{ propertyId: 'review', parameter: 'newStatus' }], preconditions: [], amount: { kind: 'nonmonetary' },
};
const action = {
  id: 'review', name: '复核订单', objectId: 'orders', description: '核对订单后提交复核结论。',
  parameters: [{ name: 'newStatus', type: 'string', required: true }], execution: binding,
};
const flow = { id: 'flow-review', name: '订单复核流程', steps: [{ id: 'step-review', actionId: 'review' }] };
const release = {
  publication: 'formal', simulated: false, objectId: 'orders', objectName: '订单', version,
  snapshot: { objects: [orderObject], actions: [action], flows: [flow] },
};
const invoiceProperties = [
  { id: 'review', name: '审核结论', key: 'review', type: 'string', required: true, origin: 'platform' },
  { id: 'amount', name: '报销金额', key: 'amount', type: 'number', required: false, origin: 'platform' },
  { id: 'note', name: '发票备注', key: 'note', type: 'string', required: false, origin: 'platform' },
];
const invoiceObject = { id: 'invoices', name: '发票', description: '费用发票审核对象', properties: invoiceProperties };
const invoiceBinding = {
  provider: 'platform-property-update', version: 1, resourceId: 'application',
  assignments: [{ propertyId: 'review', parameter: 'newStatus' }], preconditions: [], amount: { kind: 'nonmonetary' },
};
const invoiceAction = {
  id: 'review', name: '审核发票', objectId: 'invoices', description: '核对发票后提交审核结论。',
  parameters: [{ name: 'newStatus', type: 'string', required: true }], execution: invoiceBinding,
};
const invoiceFlow = { id: 'flow-invoice-review', name: '发票审核流程', steps: [{ id: 'step-invoice-review', actionId: 'review' }] };
const invoiceRelease = {
  publication: 'formal', simulated: false, objectId: 'invoices', objectName: '发票', version,
  snapshot: { objects: [invoiceObject], actions: [invoiceAction], flows: [invoiceFlow] },
};
const source = {
  modelId, version,
  working: { objects: [orderObject, invoiceObject], actions: [action, invoiceAction], flows: [flow, invoiceFlow] },
  releases: [release, invoiceRelease], semantics: { items: [] }, sources: [],
};
const definition = {
  modelId, version,
  objectTypes: [{
    id: 'orders', name: '订单',
    properties: [
      { id: 'review', name: '复核状态', key: 'review', kind: 'string', required: true, origin: 'platform' },
      { id: 'amount', name: '金额', key: 'amount', kind: 'number', required: false, origin: 'platform' },
      { id: 'note', name: '备注', key: 'note', kind: 'string', required: false, origin: 'platform' },
    ],
  }, {
    id: 'invoices', name: '发票',
    properties: [
      { id: 'review', name: '审核结论', key: 'review', kind: 'string', required: true, origin: 'platform' },
      { id: 'amount', name: '报销金额', key: 'amount', kind: 'number', required: false, origin: 'platform' },
      { id: 'note', name: '发票备注', key: 'note', kind: 'string', required: false, origin: 'platform' },
    ],
  }],
  relationTypes: [],
  sections: { source },
};
const definitionDigest = sha(canonical(definition));
const modelRecord = { definition, revision: 1, status: 'published', digest: definitionDigest };
const modelDirectory = {
  engine: 'neo4j', dataRevision: '1', authorizationRevision: 'mock-e2e',
  items: [{ modelId, version, digest: definitionDigest, revision: 1, status: 'published', active: true, workspaceActive: true }],
  pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
};

// ---------- stateful mock application service + query service ----------
const now = () => new Date().toISOString();
const apps = [];
const runs = [];
const appVersions = new Map();
const proposals = new Map();
const calls = {
  kernel: [], capability: [], query: [], save: [], publish: [], create: [],
  runs: { start: [], list: [], read: [], event: [], close: [] },
  confirm: [], execute: [], compensate: [],
};
let queryCount = 0;
const queryFields = [
  { id: 'review', name: '复核状态', key: 'review', type: 'string', origin: 'platform' },
  { id: 'amount', name: '金额', key: 'amount', type: 'number', origin: 'platform' },
  { id: 'note', name: '备注', key: 'note', type: 'string', origin: 'platform' },
];
const queryRows = [
  {
    recordId: 'row-1', canonicalRowId: 'orders:ORD-001', values: { review: '草稿', amount: 100, note: '原始备注' },
    rawValues: { review: '草稿', amount: '100', note: '原始备注' }, identityStatus: 'present', missingFields: [],
    updatedAt: now(), provenance: { sourceId: 'mock-source', bindingIds: ['binding-orders'], sheet: '订单', originalRow: 2 },
  },
  {
    recordId: 'row-2', canonicalRowId: 'orders:ORD-002', values: { review: '已复核', amount: 200, note: '无需处理' },
    rawValues: { review: '已复核', amount: '200', note: '无需处理' }, identityStatus: 'present', missingFields: [],
    updatedAt: now(), provenance: { sourceId: 'mock-source', bindingIds: ['binding-orders'], sheet: '订单', originalRow: 3 },
  },
];
const invoiceFields = [
  { id: 'review', name: '审核结论', key: 'review', type: 'string', origin: 'platform' },
  { id: 'amount', name: '报销金额', key: 'amount', type: 'number', origin: 'platform' },
  { id: 'note', name: '发票备注', key: 'note', type: 'string', origin: 'platform' },
];
const invoiceRows = [
  {
    recordId: 'invoice-row-1', canonicalRowId: 'invoices:INV-001', values: { review: '待审核', amount: 500, note: '差旅发票' },
    rawValues: { review: '待审核', amount: '500', note: '差旅发票' }, identityStatus: 'present', missingFields: [],
    updatedAt: now(), provenance: { sourceId: 'mock-invoice-source', bindingIds: ['binding-invoices'], sheet: '发票', originalRow: 2 },
  },
  {
    recordId: 'invoice-row-2', canonicalRowId: 'invoices:INV-002', values: { review: '已审核', amount: 800, note: '办公用品' },
    rawValues: { review: '已审核', amount: '800', note: '办公用品' }, identityStatus: 'present', missingFields: [],
    updatedAt: now(), provenance: { sourceId: 'mock-invoice-source', bindingIds: ['binding-invoices'], sheet: '发票', originalRow: 3 },
  },
];
const rowsFor = objectId => objectId === 'invoices' ? invoiceRows : queryRows;
const fieldsFor = objectId => objectId === 'invoices' ? invoiceFields : queryFields;
function queryResult(request) {
  const page = request.page ?? 1;
  const pageSize = request.pageSize ?? 20;
  const start = (page - 1) * pageSize;
  const rows = rowsFor(request.objectId);
  const fields = fieldsFor(request.objectId);
  return {
    objectId: request.objectId, mode: request.mode, modelVersion: request.version ?? version,
    revision: 7, readAt: now(), complete: true, page, pageSize,
    totalRows: rows.length, matchingCount: rows.length,
    rows: start === 0 ? rows.slice(0, pageSize) : [],
    sums: {}, aggregates: {}, fields,
    evidence: {
      scannedRows: rows.length, totalRows: rows.length, complete: true, duplicateRecordIds: [], missingIdentityRows: 0,
      sources: [{ key: `mock-${request.objectId}`, bindingIds: [`binding-${request.objectId}`], sourceId: request.objectId === 'invoices' ? 'mock-invoice-source' : 'mock-source', sourceEntity: request.objectId, kind: 'inline', scope: 'published' }],
    },
  };
}
function appSummary(app) {
  return {
    id: app.id, name: app.name, status: app.status, revision: app.revision, modelId: app.modelId, modelVersion: app.modelVersion,
    objectId: app.objectId, objectVersion: app.objectVersion, actionId: app.actionId, flowId: app.flowId, updatedAt: app.updatedAt,
  };
}
function versionsOf(appId) {
  if (!appVersions.has(appId)) appVersions.set(appId, []);
  return appVersions.get(appId);
}
function versionFor(appId, version) {
  return versionsOf(appId).find(item => item.version === version);
}
function versionRecord(app) {
  return {
    appId: app.id, version: app.publishedVersion, appRevision: app.revision, appName: app.name,
    definition: app.publishedDefinition, definitionVersion: app.publishedDefinitionVersion,
    provider: app.provider, publishedAt: app.publishedAt, publishedBy: structuredClone(app.publishedBy),
    snapshot: structuredClone(app),
  };
}
function versionSummary(record) {
  const { snapshot: _snapshot, ...summary } = structuredClone(record);
  return summary;
}
function snapshotOfRun(run) {
  assert(run.appVersion !== undefined && run.appVersion !== null, '本次验收运行必须固定到不可变发布版本');
  const record = versionFor(run.appId, run.appVersion);
  assert(record && record.definition === run.appDefinition, '运行快照必须与固定定义一致');
  return record.snapshot;
}
function persistApp(body) {
  if (body.id === undefined) {
    const draft = structuredClone(body.app);
    const created = now();
    const app = {
      ...draft, id: randomUUID(), status: 'draft', revision: 0, createdAt: created, updatedAt: created,
      createdBy: { accountId: 'mock-account', principalId: 'mock-principal' },
      publishedAt: null, publishedBy: null, publishedDefinition: null, provider: null, retiredAt: null, retiredBy: null,
    };
    const response = { app };
    validateApplicationResponse('app-save', response, body);
    apps.push(app);
    return { status: 200, body: response };
  }
  const existing = apps.find(item => item.id === body.id);
  if (!existing) return { status: 404, body: { code: 'APPLICATION_APP_NOT_FOUND', message: '应用不存在。' } };
  if (existing.revision !== body.revision) return { status: 409, body: { code: 'APPLICATION_REVISION_CONFLICT', message: '应用修订已变化，请重新读取。' } };
  const next = {
    ...existing, ...structuredClone(body.app), updatedAt: now(),
    id: existing.id, status: 'draft', revision: existing.revision + 1, createdAt: existing.createdAt, createdBy: existing.createdBy,
    publishedAt: null, publishedBy: null, publishedDefinition: null, provider: null, retiredAt: null, retiredBy: null,
  };
  const response = { app: next };
  validateApplicationResponse('app-save', response, body);
  apps[apps.indexOf(existing)] = next;
  return { status: 200, body: response };
}
function publishApp(id, body) {
  const existing = apps.find(item => item.id === id);
  if (!existing) return { status: 404, body: { code: 'APPLICATION_APP_NOT_FOUND', message: '应用不存在。' } };
  if (existing.revision !== body.revision) return { status: 409, body: { code: 'APPLICATION_REVISION_CONFLICT', message: '应用修订已变化，请重新读取。' } };
  if (existing.status !== 'draft') return { status: 409, body: { code: 'APPLICATION_APP_FROZEN', message: '应用已发布或已退役，定义已冻结。' } };
  const publishedBindings = existing.builder?.version === 2
    ? existing.builder.bindings.map(item => ({
      id: item.id,
      selection: { objectId: item.objectId, version: item.objectVersion, actionId: item.actionId, flowId: item.flowId },
      definition: sha(canonical({ appId: existing.id, bindingId: item.id, binding: item })),
      provider: 'platform-property-update',
    }))
    : undefined;
  const next = {
    ...existing, status: 'published', revision: existing.revision + 1, updatedAt: now(),
    publishedAt: now(), publishedBy: { accountId: 'mock-account', principalId: 'mock-principal' },
    publishedDefinitionVersion: 1,
    publishedVersion: Math.max(existing.publishedVersion ?? 0, ...versionsOf(existing.id).map(item => item.version)) + 1,
    publishedDefinition: sha(canonical({ ...existing, updatedAt: undefined })), provider: 'platform-property-update',
    ...(publishedBindings ? { publishedBindings } : {}),
    retiredAt: null, retiredBy: null,
  };
  const response = { app: next };
  validateApplicationResponse('app-publish', response, { id, input: body });
  const record = versionRecord(next);
  validateApplicationResponse('app-version-read', { version: record }, { appId: id, version: next.publishedVersion });
  versionsOf(id).push(record);
  apps[apps.indexOf(existing)] = next;
  return { status: 200, body: response };
}
// The public API has no edit-after-publish path yet. This helper reproduces the
// durable state produced by a later publish (new immutable version + updated live app)
// so the browser can verify that an existing run and a new run load different pins.
function publishNextVersionForPinTest(id) {
  const existing = apps.find(item => item.id === id);
  assert(existing?.status === 'published', '版本快照场景需要已发布应用');
  const nextVersion = Math.max(existing.publishedVersion ?? 0, ...versionsOf(id).map(item => item.version)) + 1;
  const next = structuredClone(existing);
  next.name = `${existing.name} · v${nextVersion}`;
  next.revision = existing.revision + 1;
  next.publishedAt = now();
  next.updatedAt = next.publishedAt;
  next.publishedVersion = nextVersion;
  next.builder = {
    ...next.builder,
    pages: next.builder.pages.map(item => ({ ...item, title: `${item.title} · v${nextVersion}` })),
    events: [
      ...next.builder.events,
      {
        id: `pin-v${nextVersion}-notice`,
        trigger: 'app-open',
        effect: 'notice',
        message: `[版本 ${nextVersion}] 应用打开提示`,
      },
    ],
  };
  next.publishedDefinition = sha(canonical({ ...next, updatedAt: undefined }));
  validateApplicationResponse('app-read', { app: next }, { id });
  const record = versionRecord(next);
  validateApplicationResponse('app-version-read', { version: record }, { appId: id, version: nextVersion });
  versionsOf(id).push(record);
  apps[apps.indexOf(existing)] = next;
  return record;
}
function proposalFor(request) {
  const created = new Date();
  const sourceRow = rowsFor(request.objectId)[0];
  const businessIdentityKey = sourceRow.canonicalRowId.split(':').at(-1);
  const target = {
    businessIdentityKey, canonicalRowId: sourceRow.canonicalRowId, revision: 1,
    before: { review: String(sourceRow.values.review), amount: String(sourceRow.values.amount), note: String(sourceRow.values.note) },
    after: { review: String(request.parameters.newStatus ?? '') }, relevant: { review: String(sourceRow.values.review) },
    definitionFingerprint: h('d'), identitySchemaFingerprint: h('1'), platformSchemaFingerprint: h('2'),
  };
  return {
    id: randomUUID(), status: 'pending', revision: 0, digest: sha(JSON.stringify(request)),
    createdAt: created.toISOString(), expiresAt: new Date(created.getTime() + 15 * 60_000).toISOString(),
    amount: '0', request: structuredClone(request),
    proposer: { accountId: 'mock-account', principalId: 'mock-principal', invocation: 'human' },
    pins: { definition: definitionDigest, sources: h('3'), policy: h('4'), provider: 'platform-property-update', policyId: 'mock-policy', policyVersion: 1 },
    targets: [target], confirmation: null, result: null,
  };
}

const actor = { accountId: 'mock-account', principalId: 'mock-principal' };
function auditEntry(proposal, event, extra = {}) {
  return {
    id: randomUUID(), proposalId: proposal.id, event, actorId: actor.principalId, accountId: actor.accountId,
    invocation: 'human', at: now(), digest: proposal.digest, errorCode: null, result: null, ...extra,
  };
}
function eligibilityFor(proposal) {
  const base = { confirmGroupId: 'mock-group' };
  if (proposal.status === 'pending') return { ...base, canConfirm: true, canExecute: false, canCompensate: false, code: 'READY_TO_CONFIRM' };
  if (proposal.status === 'confirmed') return { ...base, canConfirm: false, canExecute: true, canCompensate: false, code: 'READY_TO_EXECUTE' };
  if (proposal.status === 'succeeded') return { ...base, canConfirm: false, canExecute: false, canCompensate: true, code: 'READY_TO_COMPENSATE' };
  return { ...base, canConfirm: false, canExecute: false, canCompensate: false, code: proposal.status === 'compensated' ? 'COMPENSATED' : 'TERMINAL' };
}
function viewFor(entry) {
  return { proposal: structuredClone(entry.proposal), eligibility: eligibilityFor(entry.proposal), audit: structuredClone(entry.audit) };
}
function runSummary(run) {
  return {
    id: run.id, appId: run.appId, appName: run.appName, appRevision: run.appRevision, appVersion: run.appVersion ?? null, status: run.status,
    startedAt: run.startedAt, updatedAt: run.updatedAt, closedAt: run.closedAt, eventCount: run.eventCount, lastTrigger: run.lastTrigger,
  };
}
function appendRunEvent(run, trigger, proposalId) {
  const snapshot = snapshotOfRun(run);
  assert(run.status === 'active', '只能向已发布的进行中会话追加事件');
  const rules = (snapshot.builder?.events ?? []).filter(item => item.trigger === trigger)
    .map(item => ({ ruleId: item.id, effect: item.effect, message: item.message ?? '' }));
  const proposal = proposalId ? proposals.get(proposalId)?.proposal : null;
  const at = now();
  const event = {
    id: randomUUID(), seq: run.eventCount + 1, at, trigger, rules,
    proposalId: proposalId ?? null, proposalStatus: proposal?.status ?? null,
  };
  run.events.push(event);
  if (run.events.length > 100) run.events.splice(0, run.events.length - 100);
  run.eventCount += 1;
  run.lastTrigger = trigger;
  run.revision += 1;
  run.updatedAt = at;
  return event;
}
function startRun(app) {
  const existing = runs.find(item => item.appId === app.id && item.status === 'active');
  if (existing) return existing;
  assert(app.status === 'published', '已发布应用才能启动运行');
  const version = versionFor(app.id, app.publishedVersion);
  assert(version && version.definition === app.publishedDefinition, '运行必须固定到发布时写入的版本记录');
  const startedAt = now();
  const run = {
    id: randomUUID(), appId: app.id, appName: version.appName, appRevision: version.appRevision,
    appVersion: version.version, appDefinition: version.definition, status: 'active',
    startedAt, updatedAt: startedAt, closedAt: null, eventCount: 0, lastTrigger: null,
    revision: 0, events: [],
  };
  runs.push(run);
  return run;
}
function runViewResponse(run) {
  return { run: structuredClone(run), appSnapshot: structuredClone(snapshotOfRun(run)) };
}
function createProposal(request) {
  const proposal = proposalFor(request);
  const entry = { proposal, audit: [] };
  entry.audit.push(auditEntry(proposal, 'proposed'));
  proposals.set(proposal.id, entry);
  return entry;
}
function decide(kind, entry, body) {
  const p = entry.proposal;
  const expectedStatus = kind === 'confirm' ? 'pending' : kind === 'execute' ? 'confirmed' : 'succeeded';
  if (p.status !== expectedStatus || body.revision !== p.revision || body.digest !== p.digest) return { status: 409, body: { code: 'APPLICATION_DECISION_CONFLICT', message: '提案状态或修订已变化。' } };
  const at = now();
  let response;
  if (kind === 'confirm') {
    p.status = 'confirmed';
    p.revision = 1;
    p.confirmation = { ...actor, sessionId: 'mock-session', at, expiresAt: new Date(Date.parse(at) + 10 * 60_000).toISOString(), digest: p.digest };
    entry.audit.push(auditEntry(p, 'confirmed'));
    response = viewFor(entry);
  } else if (kind === 'execute') {
    const target = p.targets[0];
    const row = rowsFor(p.request.objectId).find(item => item.canonicalRowId === target.canonicalRowId) ?? rowsFor(p.request.objectId)[0];
    p.result = {
      executionId: randomUUID(), finishedAt: at, errorCode: null,
      changes: [{ businessIdentityKey: target.businessIdentityKey, revision: target.revision + 1, values: { review: target.after.review }, updatedAt: at }],
    };
    p.status = 'succeeded';
    p.revision = 2;
    row.values = { ...row.values, review: target.after.review };
    row.updatedAt = at;
    entry.audit.push(auditEntry(p, 'succeeded', { result: p.result }));
    response = viewFor(entry);
  } else {
    const target = p.targets[0];
    const row = rowsFor(p.request.objectId).find(item => item.canonicalRowId === target.canonicalRowId) ?? rowsFor(p.request.objectId)[0];
    const previousReview = target.before.review;
    p.compensation = {
      executionId: randomUUID(), finishedAt: at, at, ...actor,
      reverted: [{ businessIdentityKey: target.businessIdentityKey, revision: target.revision + 2, values: { review: previousReview }, updatedAt: at }],
    };
    p.status = 'compensated';
    p.revision = 3;
    row.values = { ...row.values, review: previousReview };
    row.updatedAt = at;
    entry.audit.push(auditEntry(p, 'compensated', { result: p.result }));
    response = viewFor(entry);
  }
  validateApplicationResponse(kind, response, { id: p.id, input: body });
  return { status: 200, body: response };
}

function sendJson(route, status, payload) {
  return route.fulfill({ status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, body: JSON.stringify(payload) });
}

const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:/Users/houuu/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe',
  args: ['--no-sandbox'],
});
let page;
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, locale: 'zh-CN' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });

  await page.route('**/metaontoos-platform/ontology-kernel-api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.kernel.push({ method: request.method(), path });
    if (request.method() === 'GET' && path.endsWith('/models/active-overview')) {
      return sendJson(route, 200, {
        engine: 'neo4j', dataRevision: '1', authorizationRevision: 'mock-e2e',
        models: [{ model: { modelId, version, digest: definitionDigest }, revision: 1, definition }],
      });
    }
    if (request.method() === 'GET' && path.endsWith('/models/active')) return sendJson(route, 200, modelRecord);
    if (request.method() === 'GET' && path.endsWith('/models')) return sendJson(route, 200, modelDirectory);
    if (request.method() === 'GET' && path.endsWith(`/models/${modelId}/versions/${version}`)) return sendJson(route, 200, modelRecord);
    return sendJson(route, 404, { code: 'MOCK_UNHANDLED', message: `未模拟的内核请求：${request.method()} ${path}` });
  });

  await page.route('**/metaontoos-platform/ontology-api/objects/query', async route => {
    const request = route.request();
    assert.equal(request.method(), 'POST');
    const body = request.postDataJSON();
    const input = body?.request;
    const validated = validateObjectQueryShape(input);
    calls.query.push(structuredClone(validated));
    queryCount += 1;
    return sendJson(route, 200, queryResult(validated));
  });

  await page.route('**/metaontoos-platform/application-api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/metaontoos-platform/application-api', '');
    const body = request.method() === 'GET' ? undefined : request.postDataJSON();
    if (request.method() === 'POST' && path === '/capability') {
      calls.capability.push(structuredClone(body));
      const response = {
        selection: { objectId: body.objectId, version: body.version, actionId: body.actionId, flowId: body.flowId },
        status: 'executable', code: 'EXECUTABLE', humanConfirmationRequired: true, provider: 'platform-property-update',
      };
      validateApplicationResponse('capability', response, body);
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && path === '/apps/list') {
      const response = { request: structuredClone(body), items: [...apps].sort((a, b) => a.id.localeCompare(b.id)).map(appSummary), nextCursor: null };
      validateApplicationResponse('apps-list', response, body);
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && path === '/apps/save') {
      calls.save.push(structuredClone(body));
      const result = persistApp(body);
      if (result.status !== 200) return sendJson(route, result.status, result.body);
      return sendJson(route, 200, result.body);
    }
    if (request.method() === 'GET' && /^\/apps\/[0-9a-f-]+\/versions$/.test(path)) {
      const id = path.split('/')[2];
      const response = { appId: id, items: [...versionsOf(id)].sort((a, b) => b.version - a.version).map(versionSummary) };
      validateApplicationResponse('app-versions', response, { appId: id });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'GET' && /^\/apps\/[0-9a-f-]+\/versions\/[0-9]+$/.test(path)) {
      const [, id, rawVersion] = path.match(/^\/apps\/([0-9a-f-]+)\/versions\/([0-9]+)$/);
      const version = Number(rawVersion);
      const record = versionFor(id, version);
      if (!record) return sendJson(route, 404, { code: 'APPLICATION_APP_VERSION_NOT_FOUND', message: '应用版本不存在。' });
      const response = { version: structuredClone(record) };
      validateApplicationResponse('app-version-read', response, { appId: id, version });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'GET' && /^\/apps\/[0-9a-f-]+$/.test(path)) {
      const id = path.slice('/apps/'.length);
      const app = apps.find(item => item.id === id);
      if (!app) return sendJson(route, 404, { code: 'APPLICATION_APP_NOT_FOUND', message: '应用不存在。' });
      const response = { app };
      validateApplicationResponse('app-read', response, { id });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && /^\/apps\/[0-9a-f-]+\/publish$/.test(path)) {
      const id = path.split('/')[2];
      calls.publish.push({ id, body: structuredClone(body) });
      const result = publishApp(id, body);
      if (result.status !== 200) return sendJson(route, result.status, result.body);
      return sendJson(route, 200, result.body);
    }
    if (request.method() === 'POST' && path === '/runs/start') {
      calls.runs.start.push(structuredClone(body));
      const app = apps.find(item => item.id === body.appId);
      if (!app) return sendJson(route, 404, { code: 'APPLICATION_APP_NOT_FOUND', message: '应用不存在。' });
      if (app.status !== 'published') return sendJson(route, 422, { code: 'APPLICATION_APP_NOT_PUBLISHED', message: '应用尚未发布。' });
      const run = startRun(app);
      const response = runViewResponse(run);
      validateApplicationResponse('run-start', response, body);
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && path === '/runs/list') {
      calls.runs.list.push(structuredClone(body));
      const matched = runs.filter(item => body.appId === undefined || item.appId === body.appId)
        .sort((a, b) => b.id.localeCompare(a.id)).filter(item => body.after === undefined || item.id < body.after);
      const pageItems = matched.slice(0, body.limit);
      const response = {
        request: structuredClone(body), items: pageItems.map(runSummary),
        nextCursor: matched.length > body.limit ? pageItems.at(-1).id : null,
      };
      validateApplicationResponse('run-list', response, body);
      return sendJson(route, 200, response);
    }
    if (request.method() === 'GET' && /^\/runs\/[0-9a-f-]+$/.test(path)) {
      const id = path.slice('/runs/'.length);
      calls.runs.read.push(id);
      const run = runs.find(item => item.id === id);
      if (!run) return sendJson(route, 404, { code: 'APPLICATION_RUN_NOT_FOUND', message: '运行会话不存在。' });
      const response = runViewResponse(run);
      validateApplicationResponse('run-read', response, { id });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && /^\/runs\/[0-9a-f-]+\/events$/.test(path)) {
      const id = path.split('/')[2];
      calls.runs.event.push({ id, body: structuredClone(body) });
      const run = runs.find(item => item.id === id);
      if (!run) return sendJson(route, 404, { code: 'APPLICATION_RUN_NOT_FOUND', message: '运行会话不存在。' });
      if (run.status !== 'active') return sendJson(route, 409, { code: 'APPLICATION_RUN_CLOSED', message: '运行会话已结束。' });
      if (body.proposalId && !proposals.has(body.proposalId)) return sendJson(route, 404, { code: 'APPLICATION_PROPOSAL_NOT_FOUND', message: '提案不存在。' });
      appendRunEvent(run, body.trigger, body.proposalId);
      const response = { run: structuredClone(run) };
      validateApplicationResponse('run-event', response, { id, input: body });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && /^\/runs\/[0-9a-f-]+\/close$/.test(path)) {
      const id = path.split('/')[2];
      calls.runs.close.push(id);
      const run = runs.find(item => item.id === id);
      if (!run) return sendJson(route, 404, { code: 'APPLICATION_RUN_NOT_FOUND', message: '运行会话不存在。' });
      if (run.status === 'active') {
        const at = now();
        run.status = 'closed'; run.closedAt = at; run.updatedAt = at; run.revision += 1;
      }
      const response = { run: structuredClone(run) };
      validateApplicationResponse('run-close', response, { id });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && path === '/proposals') {
      calls.create.push(structuredClone(body));
      const response = viewFor(createProposal(body));
      validateApplicationResponse('create', response, body);
      return sendJson(route, 200, response);
    }
    if (request.method() === 'GET' && /^\/proposals\/[0-9a-f-]+$/.test(path)) {
      const id = path.slice('/proposals/'.length);
      const entry = proposals.get(id);
      if (!entry) return sendJson(route, 404, { code: 'APPLICATION_PROPOSAL_NOT_FOUND', message: '提案不存在。' });
      const response = viewFor(entry);
      validateApplicationResponse('read', response, { id });
      return sendJson(route, 200, response);
    }
    if (request.method() === 'POST' && /^\/proposals\/[0-9a-f-]+\/(confirm|execute|compensate)$/.test(path)) {
      const [, id, kind] = path.match(/^\/proposals\/([0-9a-f-]+)\/(confirm|execute|compensate)$/);
      const entry = proposals.get(id);
      if (!entry) return sendJson(route, 404, { code: 'APPLICATION_PROPOSAL_NOT_FOUND', message: '提案不存在。' });
      calls[kind].push({ id, body: structuredClone(body) });
      const result = decide(kind, entry, body);
      return sendJson(route, result.status, result.body);
    }
    return sendJson(route, 404, { code: 'MOCK_UNHANDLED', message: `未模拟的应用请求：${request.method()} ${path}` });
  });

  const checkNoAlert = async label => {
    const alerts = page.locator('[role="alert"]');
    const count = await alerts.count();
    for (let i = 0; i < count; i += 1) {
      const text = (await alerts.nth(i).innerText()).trim();
      if (text) throw new Error(`${label}: 页面出现错误提示：${text}`);
    }
  };
  const waitText = async (testId, text, timeout = 15000) => {
    await page.waitForFunction(({ testId, text }) => document.querySelector(`[data-testid="${testId}"]`)?.textContent?.includes(text), { testId, text }, { timeout });
  };
  const waitFor = async (predicate, label, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`等待超时：${label}`);
  };
  const step = async (label, body) => { console.log(`STEP ${label}`); const value = await body(); console.log(`PASS ${label}`); return value; };

  await step('登录并进入“我的应用”', async () => {
    await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForURL('http://127.0.0.1:3103/workbench', { timeout: 90000 });
    await page.getByRole('button', { name: '应用中心', exact: true }).click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: '我的应用', exact: true }).click();
    await page.getByTestId('application-center').waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId('application-center-empty').count(), 1);
  });

  await step('从正式模型选择动作并生成初始草稿', async () => {
    await page.getByTestId('application-center-create').click();
    await page.getByTestId('application-authoring').waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-authoring-option"] option').length > 1, null, { timeout: 20000 });
    const options = await page.locator('[data-testid="application-authoring-option"] option').allTextContents();
    assert(options.some(text => text.includes('订单') && text.includes('复核订单') && text.includes('订单复核流程')), `未找到正式动作选项：${options.join(' | ')}`);
    const optionValue = await page.locator('[data-testid="application-authoring-option"] option').filter({ hasText: '复核订单' }).first().getAttribute('value');
    await page.getByTestId('application-authoring-option').selectOption(optionValue);
    await page.getByTestId('builder-pages-panel').waitFor({ timeout: 15000 });
    assert.match(await page.getByTestId('application-authoring-name').inputValue(), /复核订单应用/);
    assert.equal(await page.locator('.moo-studio-block').count(), 3);
    assert.match(await page.locator('.moo-studio-facts').innerText(), /表单\s*1\s*·\s*页面\s*1\s*·\s*事件\s*11/);
    await checkNoAlert('选择动作');
  });

  await step('编辑页面标题、说明并新增说明块', async () => {
    await page.getByLabel('页面标题').fill('订单复核中心');
    await page.locator('[data-block-type="notice"] textarea').first().fill('核对订单后选中一行，填写复核结论并提交待确认提案。');
    await page.getByTestId('builder-add-notice').click();
    const notices = page.locator('.moo-studio-block[data-block-type="notice"]');
    assert.equal(await notices.count(), 2);
    assert.equal(await page.locator('.moo-studio-block').count(), 4);
    await notices.last().getByLabel('内容块标题').fill('操作提示');
    await notices.last().locator('textarea').fill('请先选择目标记录，再填写复核结论。');
    await checkNoAlert('编辑页面');
  });

  await step('编辑表单字段、动作入口与事件规则', async () => {
    await page.getByTestId('builder-tab-actions').click();
    await page.getByTestId('builder-actions-panel').waitFor();
    assert.equal(await page.getByTestId('builder-action-form-warning').count(), 0);
    assert.equal(await page.getByTestId('builder-form-missing-params').count(), 0);
    const cards = page.locator('[data-testid="builder-actions-panel"] .moo-studio-cards');
    const actionCards = cards.nth(0).locator('.moo-studio-item-card');
    assert.equal(await actionCards.count(), 1);
    await page.getByRole('button', { name: '＋ 动作入口', exact: true }).click();
    assert.equal(await actionCards.count(), 2);
    await actionCards.nth(1).getByRole('button', { name: '移除', exact: true }).click();
    assert.equal(await actionCards.count(), 1);
    await actionCards.first().locator('input').first().fill('提交复核提案');

    const formCards = cards.nth(1).locator('.moo-studio-item-card');
    const labelInputs = formCards.first().getByLabel('字段显示名');
    assert.equal(await labelInputs.count(), 3);
    await labelInputs.nth(0).fill('复核结论');
    await page.getByTestId('builder-add-form-def').click();
    assert.equal(await formCards.count(), 2);
    await formCards.nth(1).locator('.moo-studio-delete').click();
    assert.equal(await formCards.count(), 1);
    assert.equal(await page.getByTestId('builder-form-missing-params').count(), 0);

    await page.getByTestId('builder-tab-events').click();
    await page.getByTestId('builder-events-panel').waitFor();
    const eventCards = page.locator('.moo-studio-event-card');
    assert.equal(await eventCards.count(), 11);
    await page.getByTestId('builder-add-event').click();
    assert.equal(await eventCards.count(), 12);
    await page.getByLabel('事件提示消息 12').fill('已锁定所选订单记录');
    assert.match(await page.locator('.moo-studio-facts').innerText(), /表单\s*1\s*·\s*页面\s*1\s*·\s*事件\s*12/);
    await checkNoAlert('编辑动作和事件');
  });

  await step('添加第二个正式动作绑定并生成发票页面（v2）', async () => {
    await page.getByTestId('builder-tab-actions').click();
    await page.getByTestId('builder-actions-panel').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="builder-binding-option"] option').length > 1, null, { timeout: 10000 });
    const invoiceOption = await page.getByTestId('builder-binding-option').locator('option').filter({ hasText: '审核发票' }).first().getAttribute('value');
    assert(invoiceOption, '应可选择已发布的发票审核动作');
    await page.getByTestId('builder-binding-option').selectOption(invoiceOption);
    await page.getByTestId('builder-add-binding').click();
    assert.equal(await page.getByTestId('builder-binding-list').locator('.moo-studio-binding-row').count(), 2);
    const facts = await page.locator('.moo-studio-facts').innerText();
    assert.match(facts, /正式动作绑定\s*2\s*个/);
    assert.match(facts, /表单\s*2\s*·\s*页面\s*2\s*·\s*事件\s*12/);
    await page.getByTestId('builder-tab-pages').click();
    await page.getByTestId('builder-pages-panel').waitFor();
    assert.equal(await page.getByTestId('builder-page-binding').inputValue(), 'binding-2');
    assert.equal(await page.locator('.moo-studio-block').count(), 3);
    await page.getByLabel('页面标题').fill('发票审核中心');
    await page.getByTestId('builder-tab-actions').click();
    const actionCards = page.locator('[data-testid="builder-actions-panel"] .moo-studio-cards').nth(0).locator('.moo-studio-item-card');
    assert.equal(await actionCards.count(), 2);
    assert.match(await actionCards.nth(1).innerText(), /发票/);
    await actionCards.nth(1).locator('input').first().fill('提交发票审核提案');
    const formCards = page.locator('[data-testid="builder-actions-panel"] .moo-studio-cards').nth(1).locator('.moo-studio-item-card');
    assert.equal(await formCards.count(), 2);
    assert.equal(await formCards.nth(1).getAttribute('data-binding-id'), 'binding-2');
    assert.equal(await formCards.nth(1).getByLabel('字段显示名').first().inputValue(), '审核结论');
    await page.getByTestId('builder-tab-events').click();
    await page.getByTestId('builder-events-panel').waitFor();
    assert.equal(await page.locator('.moo-studio-event-card').count(), 12);
    await checkNoAlert('添加第二个动作绑定');
  });

  await step('保存草稿（验证持久化与响应契约）', async () => {
    const savedResponse = page.waitForResponse(response => response.url().endsWith('/application-api/apps/save') && response.request().method() === 'POST');
    await page.getByTestId('application-authoring-save').click();
    const response = await savedResponse;
    assert.equal(response.status(), 200);
    await waitText('application-authoring-status', '草稿 · 修订 0');
    await checkNoAlert('保存草稿');
    assert.equal(calls.save.length, 1);
    assert.equal(apps.length, 1);
    const app = apps[0];
    assert.equal(app.status, 'draft');
    assert.equal(app.revision, 0);
    assert.equal(app.builder.version, 2);
    assert.equal(app.builder.bindings.length, 2);
    assert.deepEqual(app.builder.bindings[1], {
      id: 'binding-2', objectId: 'invoices', objectVersion: '1.0', actionId: 'review', flowId: 'flow-invoice-review',
    });
    assert.equal(app.builder.pages[0].title, '订单复核中心');
    assert.equal(app.builder.pages[0].blocks.length, 4);
    assert.equal(app.builder.pages[0].blocks[3].title, '操作提示');
    assert.equal(app.builder.pages[0].bindingId, 'binding-1');
    assert.equal(app.builder.pages[1].title, '发票审核中心');
    assert.equal(app.builder.pages[1].bindingId, 'binding-2');
    assert.equal(app.builder.pages[1].blocks.length, 3);
    assert.equal(app.builder.actions.length, 2);
    assert.equal(app.builder.actions[0].label, '提交复核提案');
    assert.equal(app.builder.actions[1].label, '提交发票审核提案');
    assert.equal(app.forms[0].fields[0].label, '复核结论');
    assert.equal(app.forms[1].bindingId, 'binding-2');
    assert.equal(app.forms[1].fields[0].label, '审核结论');
    assert.equal(app.builder.events.length, 12);
    assert.equal(app.builder.events[11].message, '已锁定所选订单记录');
  });

  await step('发布应用并冻结定义', async () => {
    const publishedResponse = page.waitForResponse(response => /\/application-api\/apps\/[0-9a-f-]+\/publish$/.test(response.url()) && response.request().method() === 'POST');
    await page.getByTestId('application-authoring-publish').click();
    const response = await publishedResponse;
    assert.equal(response.status(), 200);
    await waitText('application-authoring-status', '已发布 · 修订 1');
    await checkNoAlert('发布应用');
    assert.equal(calls.publish.length, 1);
    assert.equal(apps[0].status, 'published');
    assert.equal(apps[0].revision, 1);
    assert.match(apps[0].publishedDefinition, /^[a-f0-9]{64}$/);
    assert.equal(apps[0].publishedBindings.length, 2);
    assert.deepEqual(apps[0].publishedBindings[1].selection, {
      objectId: 'invoices', version: '1.0', actionId: 'review', flowId: 'flow-invoice-review',
    });
    for (const item of apps[0].publishedBindings) {
      assert.match(item.definition, /^[a-f0-9]{64}$/);
      assert.equal(item.provider, 'platform-property-update');
    }
    assert.notEqual(apps[0].publishedBindings[0].definition, apps[0].publishedBindings[1].definition);
    assert.equal(await page.locator('.moo-studio-editor').getAttribute('data-readonly'), 'true');
    assert.equal(await page.getByTestId('application-authoring-save').isDisabled(), true);
    await page.screenshot({ path: resolve(out, 'e2e-builder-published.png'), fullPage: true });
  });

  await step('打开运行台：持久化会话、能力读取与 app-open 自动刷新', async () => {
    await page.getByTestId('application-authoring-open-runtime').click();
    await page.getByTestId('application-runtime').waitFor();
    await page.getByTestId('application-runtime-capability').waitFor({ timeout: 15000 });
    const capabilityText = (await page.getByTestId('application-runtime-capability').innerText()).replace(/\s+/g, ' ');
    assert.match(capabilityText, /可承载正式动作/);
    assert.match(capabilityText, /executable/);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-runtime-row"]').length === 2, null, { timeout: 15000 });
    assert.equal(calls.capability.length, 1);
    assert.equal(calls.capability[0].appId, apps[0].id);
    assert.equal(calls.capability[0].objectId, 'orders');
    assert.equal(calls.capability[0].version, '1.0');
    assert.equal(calls.capability[0].actionId, 'review');
    assert.equal(calls.capability[0].flowId, 'flow-review');
    assert.match(await page.getByTestId('application-runtime-binding').innerText(), /绑定\s+orders\s+v1\.0\s+·\s+review\s+·\s+flow-review/);
    assert.match(await page.getByTestId('application-runtime-page-binding').innerText(), /复核订单.*binding-1/);
    assert.equal(await page.locator('.moo-runtime-pages button[data-binding]').count(), 2);
    assert.equal(await page.locator('.moo-runtime-pages button[aria-current="page"]').getAttribute('data-binding'), 'binding-1');
    await waitFor(() => calls.runs.start.length === 1, 'runStart');
    assert.deepEqual(calls.runs.start[0], { appId: apps[0].id });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, 'active');
    await waitFor(() => calls.runs.list.length >= 1, 'runList');
    assert.equal(calls.query.length, 1);
    assert.deepEqual(
      { objectId: calls.query[0].objectId, mode: calls.query[0].mode, version: calls.query[0].version, page: calls.query[0].page, pageSize: calls.query[0].pageSize },
      { objectId: 'orders', mode: 'published', version: '1.0', page: 1, pageSize: 10 },
    );
    const runtimeText = await page.getByTestId('application-runtime').innerText();
    assert.match(runtimeText, /边界：提交只创建待确认提案/);
    assert.match(runtimeText, /核对订单后选中一行/);
    assert.match(runtimeText, /操作提示/);
    assert.match(runtimeText, /复核结论/);
    assert.match(runtimeText, /动作绑定字段（2）/);
    const tableText = await page.getByTestId('application-runtime-block-block-records').innerText();
    assert.match(tableText, /复核状态/);
    assert.match(tableText, /金额/);
    assert.match(tableText, /备注/);
    assert.match(tableText, /草稿/);
    assert.match(tableText, /原始备注/);
    assert.match(tableText, /已复核/);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-events"] [data-trigger="app-open"]')?.textContent?.includes('应用打开'), null, { timeout: 10000 });
    const initialEvents = await page.locator('[data-testid="application-runtime-events"]').innerText();
    assert.match(initialEvents, /应用打开/);
    assert.match(initialEvents, /刷新当前数据表/);
    assert.match(initialEvents, /已按规则读取当前正式数据表/);
    assert.match(initialEvents, /持久化 · 1 条/);
    assert.equal(runs[0].eventCount, 1);
    assert.equal(runs[0].events.length, 1);
    assert.equal(calls.runs.event.length, 1);
    assert.equal(calls.runs.event[0].body.trigger, 'app-open');
    assert.equal(await page.getByTestId('application-runtime-action-action-main').isDisabled(), true);
    await page.screenshot({ path: resolve(out, 'e2e-runtime-open.png'), fullPage: true });
  });

  await step('选择目标记录并校验事件编排与初始值', async () => {
    const firstRow = page.getByTestId('application-runtime-row').first();
    await firstRow.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-row"][data-selected="true"]') !== null, null, { timeout: 10000 });
    const selectedText = await page.getByTestId('application-runtime-row').first().innerText();
    assert.match(selectedText, /草稿/);
    const input = page.getByLabel('复核结论', { exact: true });
    assert.equal(await input.count(), 1);
    assert.equal(await input.inputValue(), '草稿');
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--info')?.textContent?.includes('已锁定所选订单记录'), null, { timeout: 10000 });
    await waitFor(() => calls.runs.event.length === 2, 'record-selected 持久化事件');
    assert.equal(calls.runs.event[1].body.trigger, 'record-selected');
    assert.equal(calls.runs.event[1].body.proposalId, undefined);
    const selectedEvents = await page.locator('[data-testid="application-runtime-events"]').innerText();
    assert.match(selectedEvents, /选中记录/);
    assert.match(selectedEvents, /已锁定所选订单记录/);
    assert.equal(calls.query.length, 1, 'record-selected 不含刷新规则，不应重复查询');
    const submit = page.getByTestId('application-runtime-action-action-main');
    assert.equal(await submit.innerText(), '提交复核提案');
    assert.equal(await submit.isEnabled(), true);
    assert.match(await page.getByTestId('application-runtime-bound-fields').innerText(), /动作绑定字段（2）/);
    await page.getByTestId('application-runtime-bound-fields').locator('summary').click();
    assert.match(await page.getByTestId('application-runtime-bound-fields').innerText(), /金额/);
    assert.match(await page.getByTestId('application-runtime-bound-fields').innerText(), /备注/);
    await page.screenshot({ path: resolve(out, 'e2e-runtime-selected.png'), fullPage: true });
  });

  let proposalId = '';
  await step('提交正式待确认提案并核对参数、回执与二次刷新', async () => {
    const input = page.getByLabel('复核结论', { exact: true });
    await input.fill('复核通过');
    const createdResponse = page.waitForResponse(response => response.url().endsWith('/application-api/proposals') && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-action-action-main').click();
    const response = await createdResponse;
    assert.equal(response.status(), 200);
    await page.getByTestId('application-runtime-proposal').waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'pending', null, { timeout: 15000 });
    await checkNoAlert('提交提案');
    assert.equal(calls.create.length, 1);
    const request = calls.create[0];
    assert.deepEqual(Object.keys(request).sort(), ['actionId', 'appId', 'filters', 'flowId', 'idempotencyKey', 'objectId', 'parameters', 'version']);
    assert.equal(request.objectId, 'orders');
    assert.equal(request.version, '1.0');
    assert.equal(request.actionId, 'review');
    assert.equal(request.flowId, 'flow-review');
    assert.equal(request.appId, apps[0].id);
    assert.deepEqual(request.parameters, { newStatus: '复核通过' });
    assert.deepEqual(request.filters, [
      { propertyId: 'review', op: 'eq', value: '草稿' },
      { propertyId: 'amount', op: 'eq', value: 100 },
      { propertyId: 'note', op: 'eq', value: '原始备注' },
    ]);
    assert.match(request.idempotencyKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const pendingText = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(pendingText, /待人工确认/);
    assert.match(pendingText, /匹配目标 1 条/);
    assert.match(pendingText, /ORD-001/);
    assert.match(pendingText, /草稿/);
    assert.match(pendingText, /复核通过/);
    assert.match(pendingText, /人工确认当前提案/);
    proposalId = [...proposals.keys()][0];
    assert.equal(proposals.size, 1);
    assert.equal(proposals.get(proposalId).proposal.status, 'pending');
    await waitFor(() => calls.query.length === 2, 'proposal-created 刷新查询');
    assert.equal(calls.query[1].objectId, 'orders');
    assert.equal(calls.query[1].mode, 'published');
    assert.equal(calls.query[1].version, '1.0');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-runtime-events"] [data-trigger="proposal-created"]').length === 2, null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('待确认提案已生成'), null, { timeout: 10000 });
    const eventsText = await page.locator('[data-testid="application-runtime-events"]').innerText();
    assert.match(eventsText, /提案已生成/);
    assert.match(eventsText, /刷新当前数据表/);
    assert.match(eventsText, /显示提示消息/);
    assert.match(eventsText, /待确认提案已生成/);
    assert.match(eventsText, /已按规则读取当前正式数据表/);
    await waitFor(() => calls.runs.event.length === 3, 'proposal-created 持久化事件');
    assert.equal(runs[0].events.length, 3);
    assert.equal(runs[0].events[2].trigger, 'proposal-created');
    assert.equal(runs[0].events[2].proposalId, proposalId);
    assert.equal(runs[0].events[2].proposalStatus, 'pending');
    assert.deepEqual(runs[0].events[2].rules.map(rule => rule.effect), ['refresh-records', 'notice']);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-runtime-row"]').length === 2, null, { timeout: 15000 });
    assert.equal(apps[0].status, 'published', '运行台不得改动已发布应用定义');
    assert.equal(apps[0].revision, 1);
    await page.getByTestId('application-runtime').evaluate(node => node.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: resolve(out, 'e2e-runtime-proposal.png'), fullPage: true });
  });

  await step('人工确认提案：核对 revision、幂等键与持久化轨迹', async () => {
    const confirmedResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/proposals/${proposalId}/confirm`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-confirm').click();
    const response = await confirmedResponse;
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'confirmed', null, { timeout: 15000 });
    await waitFor(() => calls.confirm.length === 1, 'confirm 请求');
    const confirm = calls.confirm[0];
    assert.equal(confirm.id, proposalId);
    assert.deepEqual(Object.keys(confirm.body).sort(), ['digest', 'idempotencyKey', 'revision']);
    assert.equal(confirm.body.revision, 0);
    assert.equal(confirm.body.digest, proposals.get(proposalId).proposal.digest);
    assert.equal(confirm.body.idempotencyKey, `confirm-${proposalId}-0-${confirm.body.digest.slice(0, 32)}`);
    const confirmed = proposals.get(proposalId).proposal;
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.revision, 1);
    assert.equal(calls.execute.length, 0, '人工确认不得自动执行');
    const text = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(text, /已确认，待显式执行/);
    assert.match(text, /提案已人工确认；执行前会重新核对授权、目标与过期时间/);
    assert.match(text, /显式执行已确认提案/);
    assert.equal(await page.getByTestId('application-runtime-confirm').count(), 0);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-events"] [data-trigger="proposal-confirmed"]') !== null, null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('提案已确认'), null, { timeout: 10000 });
    await waitFor(() => calls.runs.event.length === 4, 'proposal-confirmed 持久化事件');
    assert.equal(runs[0].events[3].trigger, 'proposal-confirmed');
    assert.equal(runs[0].events[3].proposalStatus, 'confirmed');
    assert.deepEqual(runs[0].events[3].rules.map(rule => rule.effect), ['notice']);
    assert.equal(calls.query.length, 2, '确认事件无刷新规则，不应发起额外查询');
    assert.equal(calls.execute.length, 0);
    await checkNoAlert('人工确认');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-confirmed.png'), fullPage: true });
  });

  await step('显式执行并核对写入回执与第三次正式读取', async () => {
    const executedResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/proposals/${proposalId}/execute`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-execute').click();
    const response = await executedResponse;
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'succeeded', null, { timeout: 15000 });
    await waitFor(() => calls.execute.length === 1, 'execute 请求');
    const execute = calls.execute[0];
    assert.equal(execute.id, proposalId);
    assert.deepEqual(Object.keys(execute.body).sort(), ['digest', 'idempotencyKey', 'revision']);
    assert.equal(execute.body.revision, 1);
    assert.equal(execute.body.digest, proposals.get(proposalId).proposal.digest);
    assert.equal(execute.body.idempotencyKey, `execute-${proposalId}-1-${execute.body.digest.slice(0, 32)}`);
    const executed = proposals.get(proposalId).proposal;
    assert.equal(executed.status, 'succeeded');
    assert.equal(executed.revision, 2);
    assert.equal(executed.result.changes[0].values.review, '复核通过');
    assert.equal(executed.result.changes[0].revision, 2);
    assert.equal(queryRows[0].values.review, '复核通过');
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-row"]')?.textContent?.includes('复核通过'), null, { timeout: 15000 });
    await waitFor(() => calls.query.length === 3, 'proposal-succeeded 刷新查询');
    await waitFor(() => calls.runs.event.length === 5, 'proposal-succeeded 持久化事件');
    assert.equal(runs[0].events[4].trigger, 'proposal-succeeded');
    assert.equal(runs[0].events[4].proposalStatus, 'succeeded');
    assert.deepEqual(runs[0].events[4].rules.map(rule => rule.effect), ['refresh-records', 'notice']);
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('动作执行成功'), null, { timeout: 10000 });
    const text = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(text, /执行成功（已读取持久化回执）/);
    assert.match(text, /执行回执/);
    assert.match(text, /已写入/);
    assert.match(text, /显式补偿并回退业务值/);
    assert.equal(await page.getByTestId('application-runtime-execute').count(), 0);
    await checkNoAlert('显式执行');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-executed.png'), fullPage: true });
  });

  await step('显式补偿并核对业务回退、回执与第四次正式读取', async () => {
    const compensatedResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/proposals/${proposalId}/compensate`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-compensate').click();
    const response = await compensatedResponse;
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'compensated', null, { timeout: 15000 });
    await waitFor(() => calls.compensate.length === 1, 'compensate 请求');
    const compensate = calls.compensate[0];
    assert.equal(compensate.id, proposalId);
    assert.deepEqual(Object.keys(compensate.body).sort(), ['digest', 'idempotencyKey', 'revision']);
    assert.equal(compensate.body.revision, 2);
    assert.equal(compensate.body.digest, proposals.get(proposalId).proposal.digest);
    assert.equal(compensate.body.idempotencyKey, `compensate-${proposalId}-2-${compensate.body.digest.slice(0, 32)}`);
    const compensated = proposals.get(proposalId).proposal;
    assert.equal(compensated.status, 'compensated');
    assert.equal(compensated.revision, 3);
    assert.equal(compensated.compensation.reverted[0].values.review, '草稿');
    assert.equal(queryRows[0].values.review, '草稿');
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-row"]')?.textContent?.includes('草稿'), null, { timeout: 15000 });
    await waitFor(() => calls.query.length === 4, 'proposal-compensated 补偿后刷新');
    await waitFor(() => calls.runs.event.length === 6, 'proposal-compensated 持久化事件');
    assert.equal(runs[0].events[5].trigger, 'proposal-compensated');
    assert.equal(runs[0].events[5].proposalStatus, 'compensated');
    assert.deepEqual(runs[0].events[5].rules.map(rule => rule.effect), ['refresh-records', 'notice']);
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('补偿已完成'), null, { timeout: 10000 });
    const text = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(text, /已补偿（已回退业务值）/);
    assert.match(text, /补偿后 草稿/);
    assert.match(text, /补偿 1 条于/);
    assert.match(text, /已写入/);
    assert.equal(await page.getByTestId('application-runtime-compensate').count(), 0);
    const eventsText = await page.locator('[data-testid="application-runtime-events"]').innerText();
    assert.match(eventsText, /补偿完成/);
    assert.match(eventsText, /持久化 · 6 条/);
    await checkNoAlert('显式补偿');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-compensated.png'), fullPage: true });
  });

  await step('刷新页面：恢复同一运行会话、最后提案与持久化轨迹', async () => {
    const activeRunId = runs[0].id;
    const previousStartCount = calls.runs.start.length;
    const previousQueryCount = calls.query.length;
    const previousEventCount = calls.runs.event.length;
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByTestId('application-runtime').waitFor({ timeout: 30000 });
    await waitFor(() => calls.runs.start.length >= previousStartCount + 1, '刷新后 runStart 恢复调用');
    await page.waitForTimeout(800);
    assert.equal(calls.runs.start.at(-1).appId, apps[0].id);
    assert.equal(calls.runs.start.slice(previousStartCount).every(call => call.appId === apps[0].id), true, '刷新只恢复同一个已发布应用');
    assert.equal(runs.length, 1, '刷新不得创建重复运行记录');
    assert.equal(runs[0].id, activeRunId);
    assert.equal(runs[0].status, 'active');
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'compensated', null, { timeout: 20000 });
    await waitFor(() => calls.query.length >= previousQueryCount + 1, '恢复后 app-open 自动刷新');
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-events"] [data-trigger="app-open"]')?.textContent?.includes('应用打开'), null, { timeout: 15000 });
    await waitFor(() => calls.runs.event.length === previousEventCount + 1, '恢复后仅记录一次 app-open 事件');
    assert.equal(calls.query.slice(previousQueryCount).every(call => call.objectId === 'orders'), true, '恢复后查询只读取当前绑定订单');
    assert.equal(calls.runs.event.slice(previousEventCount).filter(call => call.body.trigger === 'app-open').length, 1, '恢复后仅记录一次 app-open 事件');
    assert.equal(runs[0].events.length, 7);
    assert.equal(runs[0].events[5].trigger, 'proposal-compensated');
    assert.equal(runs[0].events[6].trigger, 'app-open');
    assert.equal(runs[0].eventCount, 7);
    assert.equal(proposals.get(proposalId).proposal.status, 'compensated');
    assert.equal(runs[0].events.length, 7, '页面刷新后的重挂载不得重复记录 app-open');
    const text = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(text, /已补偿（已回退业务值）/);
    assert.match(text, /补偿后 草稿/);
    const eventsText = await page.locator('[data-testid="application-runtime-events"]').innerText();
    assert.match(eventsText, /持久化 · 7 条/);
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-testid="application-runtime-row"]')];
      return rows.length === 2 && (rows[0].textContent ?? '').includes('草稿');
    }, null, { timeout: 15000 });
    assert.equal(await calls.create.length, 1, '刷新不得重复提交提案');
    await checkNoAlert('刷新后恢复');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-resumed.png'), fullPage: true });
  });

  let closedRunId = '';
  await step('返回即关闭运行会话；重开生成新会话并可只读查看历史轨迹', async () => {
    closedRunId = runs[0].id;
    const closeResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/runs/${closedRunId}/close`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-back').click();
    const closed = await closeResponse;
    assert.equal(closed.status(), 200);
    await page.getByTestId('application-center').waitFor({ timeout: 15000 });
    assert.equal(runs[0].id, closedRunId);
    assert.equal(runs[0].status, 'closed');
    assert.notEqual(runs[0].closedAt, null);
    assert.equal(runs[0].events.length, 7, '关闭会话后事件证据必须保留');
    assert.equal(runs[0].eventCount, 7);
    assert.deepEqual(calls.runs.close, [closedRunId]);

    const startsBeforeReopen = calls.runs.start.length;
    await page.getByTestId('application-center-run').click();
    await page.getByTestId('application-runtime').waitFor({ timeout: 15000 });
    await waitFor(() => runs.filter(item => item.status === 'active').length === 1 && calls.runs.start.length >= startsBeforeReopen + 1, '重开生成新运行会话');
    const reopened = runs.find(item => item.status === 'active');
    assert.notEqual(reopened.id, closedRunId);
    assert.equal(reopened.appId, apps[0].id);
    await waitFor(() => calls.runs.list.length >= 2, '重开后 runList');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-runtime-events"] [data-trigger="app-open"]').length === 1, null, { timeout: 15000 });
    assert.equal(runs.find(item => item.id === closedRunId).status, 'closed');
    assert.equal(reopened.events.length, 1);
    assert.equal(reopened.events[0].trigger, 'app-open');
    assert.equal(reopened.eventCount, 1, '新会话只记录一次 app-open');
    await page.waitForFunction(() => document.querySelector('.moo-runtime-run[data-status="closed"]') !== null, null, { timeout: 15000 });
    const closedRow = page.locator('.moo-runtime-run[data-status="closed"]').first();
    assert.match(await closedRow.innerText(), new RegExp(closedRunId.slice(0, 8)));
    const queryCountBeforeHistory = calls.query.length;
    const historyResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/runs/${closedRunId}`) && response.request().method() === 'GET');
    await closedRow.getByTestId('application-runtime-history-open').click();
    assert.equal((await historyResponse).status(), 200);
    await page.getByTestId('application-runtime-history-detail').waitFor({ timeout: 15000 });
    assert.equal(calls.runs.read.length, 1);
    assert.equal(calls.runs.read[0], closedRunId);
    const history = page.getByTestId('application-runtime-history-detail');
    const historyMeta = await history.getAttribute('data-run-status');
    assert.equal(historyMeta, 'closed');
    const historyText = (await history.innerText()).replace(/\s+/g, ' ');
    assert.match(historyText, /历史运行 · 已结束/);
    assert.match(historyText, /会话已关闭/);
    assert.match(historyText, /补偿完成/);
    assert.match(historyText, /提案已生成/);
    assert.match(historyText, /历史详情仅用于证据核对/);
    const historyEventSeqs = await history.locator('[data-testid="application-runtime-event"]').evaluateAll(nodes => [...new Set(nodes.map(node => (node.textContent.match(/#(\d+)/) || [])[1]))]);
    assert.equal(historyEventSeqs.length, 7, '历史详情应只读展示旧会话 7 条事件快照');
    assert.equal(runs.find(item => item.id === reopened.id).events.length, 1, '查看历史不得改写当前运行事件');
    assert.equal(calls.query.length, queryCountBeforeHistory, '历史详情不得重放读取规则');
    assert.equal(await page.locator('[data-testid="application-runtime-events"]').innerText().then(text => /持久化 · 1 条/.test(text)), true);
    await page.getByTestId('application-runtime').evaluate(node => node.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: resolve(out, 'e2e-runtime-history.png'), fullPage: true });
    await checkNoAlert('历史轨迹');
  });

  let v2QueryBaseline = 0;
  let invoiceProposalId = '';
  await step('v2 多绑定运行台：切到发票页面只读取发票绑定', async () => {
    const active = runs.find(item => item.status === 'active');
    assert(active, '重开后应有进行中的运行会话');
    const previousCapability = calls.capability.length;
    const previousQuery = calls.query.length;
    const previousEvents = active.eventCount;
    v2QueryBaseline = previousQuery;
    assert.match(await page.getByTestId('application-runtime-binding').innerText(), /绑定\s+orders\s+v1\.0/);
    await page.locator('.moo-runtime-pages button[data-binding="binding-2"]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-page-binding"]')?.textContent?.includes('binding-2'), null, { timeout: 15000 });
    await waitFor(() => calls.capability.length === previousCapability + 1, '发票绑定能力读取');
    assert.deepEqual(
      { objectId: calls.capability.at(-1).objectId, version: calls.capability.at(-1).version, actionId: calls.capability.at(-1).actionId, flowId: calls.capability.at(-1).flowId, appId: calls.capability.at(-1).appId },
      { objectId: 'invoices', version: '1.0', actionId: 'review', flowId: 'flow-invoice-review', appId: apps[0].id },
    );
    await waitFor(() => calls.query.length === previousQuery + 1, '切换页面后只读取发票数据');
    assert.equal(calls.query.at(-1).objectId, 'invoices');
    assert.equal(calls.query.at(-1).mode, 'published');
    assert.equal(calls.query.at(-1).version, '1.0');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-runtime-row"]').length === 2 && document.querySelector('[data-testid="application-runtime-row"]')?.textContent?.includes('待审核'), null, { timeout: 15000 });
    const header = await page.getByTestId('application-runtime-binding').innerText();
    assert.match(header, /绑定\s+invoices\s+v1\.0\s+·\s+review\s+·\s+flow-invoice-review/);
    const runtimeText = await page.getByTestId('application-runtime').innerText();
    assert.match(runtimeText, /主绑定 orders v1\.0/);
    assert.match(runtimeText, /当前页动作「审核发票」/);
    const pageBinding = await page.getByTestId('application-runtime-page-binding').innerText();
    assert.match(pageBinding, /审核发票.*binding-2/);
    assert.equal(await page.locator('.moo-runtime-pages button[aria-current="page"]').getAttribute('data-binding'), 'binding-2');
    const invoiceTable = await page.getByTestId('application-runtime-block-block-records').innerText();
    assert.match(invoiceTable, /审核结论/);
    assert.match(invoiceTable, /报销金额/);
    assert.match(invoiceTable, /待审核/);
    assert.match(invoiceTable, /差旅发票/);
    assert.doesNotMatch(invoiceTable, /原始备注/);
    assert.equal(await page.getByLabel('审核结论', { exact: true }).count(), 1);
    assert.equal(await page.getByLabel('复核结论', { exact: true }).count(), 0);
    assert.equal(await page.getByTestId('application-runtime-action-action-main').count(), 0);
    assert.equal(await page.getByTestId('application-runtime-action-action-2').count(), 1);
    assert.equal((await page.getByTestId('application-runtime-action-action-2').innerText()).trim(), '提交发票审核提案');
    assert.equal(await page.getByTestId('application-runtime-proposal').count(), 0, '切换到另一个绑定后不应显示订单绑定的旧提案');
    assert.equal(active.eventCount, previousEvents, '切页读取能力与数据不应改写运行事件');
    await checkNoAlert('切换到发票绑定');
    await page.screenshot({ path: resolve(out, 'e2e-v2-invoices-binding.png'), fullPage: true });
  });

  await step('发票页面选中记录并提交发票提案：请求使用发票绑定与所选行参数', async () => {
    const active = runs.find(item => item.status === 'active');
    const beforeSelectEvents = active.eventCount;
    await page.getByTestId('application-runtime-row').first().click();
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-row"][data-selected="true"]') !== null, null, { timeout: 10000 });
    const input = page.getByLabel('审核结论', { exact: true });
    assert.equal(await input.inputValue(), '待审核');
    await waitFor(() => active.eventCount === beforeSelectEvents + 1, '发票页面 record-selected 事件');
    assert.equal(active.events.at(-1).trigger, 'record-selected');
    assert.equal(calls.query.length, v2QueryBaseline + 1, '发票 record-selected 不含刷新规则，不应额外读取');
    await input.fill('审核通过');
    const createdResponse = page.waitForResponse(response => response.url().endsWith('/application-api/proposals') && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-action-action-2').click();
    assert.equal((await createdResponse).status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'pending', null, { timeout: 15000 });
    await checkNoAlert('提交发票提案');
    assert.equal(calls.create.length, 2);
    const request = calls.create[1];
    assert.equal(request.appId, apps[0].id);
    assert.equal(request.objectId, 'invoices');
    assert.equal(request.version, '1.0');
    assert.equal(request.actionId, 'review');
    assert.equal(request.flowId, 'flow-invoice-review');
    assert.deepEqual(request.parameters, { newStatus: '审核通过' });
    assert.deepEqual(request.filters, [
      { propertyId: 'review', op: 'eq', value: '待审核' },
      { propertyId: 'amount', op: 'eq', value: 500 },
      { propertyId: 'note', op: 'eq', value: '差旅发票' },
    ]);
    invoiceProposalId = [...proposals.keys()][1];
    assert.notEqual(invoiceProposalId, proposalId);
    assert.equal(proposals.get(invoiceProposalId).proposal.request.objectId, 'invoices');
    const pendingText = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(pendingText, /INV-001/);
    assert.match(pendingText, /待审核/);
    assert.match(pendingText, /审核通过/);
    assert.match(pendingText, /绑定\s+审核发票|绑定\s+invoices/);
    assert.equal(await page.getByTestId('application-runtime-confirm').isEnabled(), true);
    await waitFor(() => calls.query.length === v2QueryBaseline + 2, '发票提案创建后刷新发票数据');
    assert.equal(calls.query.at(-1).objectId, 'invoices');
    assert.equal(active.events.at(-1).trigger, 'proposal-created');
    assert.equal(active.events.at(-1).proposalId, invoiceProposalId);
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('待确认提案已生成'), null, { timeout: 10000 });
    await page.getByTestId('application-runtime').evaluate(node => node.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(150);
    await page.screenshot({ path: resolve(out, 'e2e-v2-invoice-pending.png'), fullPage: true });
  });

  await step('人工确认、显式执行并补偿发票提案：只修改发票目标行', async () => {
    const active = runs.find(item => item.status === 'active');
    const beforeConfirmEvents = active.eventCount;
    const confirmedResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/proposals/${invoiceProposalId}/confirm`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-confirm').click();
    assert.equal((await confirmedResponse).status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'confirmed', null, { timeout: 15000 });
    assert.equal(calls.confirm.length, 2);
    assert.equal(calls.confirm[1].id, invoiceProposalId);
    await waitFor(() => active.eventCount === beforeConfirmEvents + 1, '发票确认事件入轨');
    assert.equal(active.events.at(-1).trigger, 'proposal-confirmed');
    assert.equal(await page.getByTestId('application-runtime-execute').isEnabled(), true);

    const beforeExecuteEvents = active.eventCount;
    const executedResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/proposals/${invoiceProposalId}/execute`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-execute').click();
    assert.equal((await executedResponse).status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'succeeded', null, { timeout: 15000 });
    assert.equal(calls.execute.length, 2);
    assert.equal(calls.execute[1].id, invoiceProposalId);
    assert.equal(invoiceRows[0].values.review, '审核通过');
    assert.equal(queryRows[0].values.review, '草稿', '发票动作不得修改订单对象数据');
    assert.equal(proposals.get(invoiceProposalId).proposal.result.changes[0].businessIdentityKey, 'INV-001');
    assert.equal(proposals.get(invoiceProposalId).proposal.result.changes[0].values.review, '审核通过');
    await waitFor(() => calls.query.length === v2QueryBaseline + 3, '发票执行后刷新');
    assert.equal(calls.query.at(-1).objectId, 'invoices');
    await waitFor(() => active.eventCount === beforeExecuteEvents + 1 && active.events.at(-1).trigger === 'proposal-succeeded', '发票执行事件入轨');
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-row"]')?.textContent?.includes('审核通过'), null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('动作执行成功'), null, { timeout: 10000 });
    await checkNoAlert('执行发票提案');
    await page.screenshot({ path: resolve(out, 'e2e-v2-invoice-executed.png'), fullPage: true });

    const beforeCompensateEvents = active.eventCount;
    const compensatedResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/proposals/${invoiceProposalId}/compensate`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-compensate').click();
    assert.equal((await compensatedResponse).status(), 200);
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-proposal"]')?.getAttribute('data-status') === 'compensated', null, { timeout: 15000 });
    assert.equal(calls.compensate.length, 2);
    assert.equal(calls.compensate[1].id, invoiceProposalId);
    assert.equal(invoiceRows[0].values.review, '待审核');
    assert.equal(invoiceRows[1].values.review, '已审核', '未选中的发票行不应改变');
    assert.equal(queryRows[0].values.review, '草稿', '补偿发票不得回退订单对象数据');
    assert.equal(proposals.get(invoiceProposalId).proposal.compensation.reverted[0].values.review, '待审核');
    await waitFor(() => calls.query.length === v2QueryBaseline + 4, '发票补偿后刷新');
    assert.equal(calls.query.at(-1).objectId, 'invoices');
    await waitFor(() => active.eventCount === beforeCompensateEvents + 1 && active.events.at(-1).trigger === 'proposal-compensated', '发票补偿事件入轨');
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-row"]')?.textContent?.includes('待审核'), null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('补偿已完成'), null, { timeout: 10000 });
    const finalText = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(finalText, /INV-001/);
    assert.match(finalText, /已补偿（已回退业务值）/);
    assert.match(finalText, /补偿后 待审核/);
    assert.deepEqual(calls.query.slice(v2QueryBaseline).map(item => item.objectId), ['invoices', 'invoices', 'invoices', 'invoices']);
    assert.equal(calls.capability.at(-1).objectId, 'invoices');
    assert.equal(active.events.filter(event => event.trigger === 'proposal-succeeded' && event.proposalId === invoiceProposalId).length, 1);
    await checkNoAlert('补偿发票提案');
    await page.screenshot({ path: resolve(out, 'e2e-v2-invoice-compensated.png'), fullPage: true });
    assert.equal(active.events.at(-1).proposalId, invoiceProposalId);
    assert.equal(proposals.get(invoiceProposalId).proposal.status, 'compensated');
  });

  await step('刷新恢复：按历史提案所属绑定直接回到发票页面与同一会话', async () => {
    const active = runs.find(item => item.status === 'active');
    const activeRunId = active.id;
    const previousStartCount = calls.runs.start.length;
    const previousQueryCount = calls.query.length;
    const previousEventCount = active.eventCount;
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByTestId('application-runtime').waitFor({ timeout: 30000 });
    await waitFor(() => calls.runs.start.length >= previousStartCount + 1, '刷新后恢复运行会话');
    await page.waitForFunction(() => {
      const meta = document.querySelector('[data-testid="application-runtime-page-binding"]')?.textContent ?? '';
      const card = document.querySelector('[data-testid="application-runtime-proposal"]');
      return meta.includes('binding-2') && card?.getAttribute('data-status') === 'compensated';
    }, null, { timeout: 25000 });
    assert.equal(runs.filter(item => item.status === 'active').length, 1);
    assert.equal(runs.find(item => item.id === activeRunId)?.status, 'active');
    assert.equal(runs.length, 2, '刷新不得新建运行记录');
    assert.match(await page.getByTestId('application-runtime-binding').innerText(), /绑定\s+invoices\s+v1\.0/);
    assert.match(await page.getByTestId('application-runtime-page-binding').innerText(), /审核发票.*binding-2/);
    assert.equal(await page.locator('.moo-runtime-pages button[aria-current="page"]').getAttribute('data-binding'), 'binding-2');
    const restored = (await page.getByTestId('application-runtime-proposal').innerText()).replace(/\s+/g, ' ');
    assert.match(restored, /INV-001/);
    assert.match(restored, /已补偿（已回退业务值）/);
    assert.match(restored, /补偿后 待审核/);
    assert.equal(await page.getByLabel('审核结论', { exact: true }).count(), 1);
    await waitFor(() => calls.query.length >= previousQueryCount + 1, '刷新后只按发票绑定刷新');
    assert.equal(calls.query.slice(previousQueryCount).every(call => call.objectId === 'invoices'), true, '刷新后所有查询都只读取发票，不泄漏订单绑定');
    await waitFor(() => active.eventCount === previousEventCount + 1, '刷新后只追加一次 app-open');
    await page.waitForTimeout(700);
    assert.equal(active.eventCount, previousEventCount + 1, '刷新不得重复记录 app-open');
    assert.equal(active.events.at(-1).trigger, 'app-open');
    assert.equal(calls.create.length, 2, '刷新不得重复提交发票提案');
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-testid="application-runtime-row"]')];
      return rows.length === 2 && (rows[0].textContent ?? '').includes('待审核');
    }, null, { timeout: 15000 });
    assert.equal((await page.getByTestId('application-runtime-row').first().innerText()).includes('待审核'), true);
    await checkNoAlert('刷新恢复发票提案');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-v2-invoice-restored.png'), fullPage: true });
  });

  await step('复制直达链接：清除会话标记后仍从深链打开运行台，host 去除 panel 后刷新也可恢复', async () => {
    const app = apps[0];
    const deepLinkPattern = new RegExp(`/workbench\\?panel=metaontoos-center-APP&app=${app.id}$`);
    await page.getByTestId('application-runtime-copy-link').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-copy-status"]')?.textContent?.includes('已复制直达链接'), null, { timeout: 10000 });
    const copiedLink = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copiedLink, deepLinkPattern, '运行台复制的是带 panel 与应用 id 的直达链接');
    assert.equal(new URL(copiedLink).searchParams.get('app'), app.id);
    assert.equal(new URL(copiedLink).searchParams.get('panel'), 'metaontoos-center-APP');
    const runCountBeforeDeepLink = runs.length;
    await page.evaluate(() => sessionStorage.clear());
    assert.equal(await page.evaluate(() => sessionStorage.getItem('moo:application-runtime-resume')), null, '直达场景必须不依赖旧的会话恢复标记');
    await page.goto(copiedLink, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByTestId('application-runtime').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => {
      const meta = document.querySelector('[data-testid="application-runtime-page-binding"]')?.textContent ?? '';
      const card = document.querySelector('[data-testid="application-runtime-proposal"]');
      return meta.includes('binding-2') && card?.getAttribute('data-status') === 'compensated';
    }, null, { timeout: 25000 });
    assert.equal(new URL(page.url()).searchParams.get('panel'), null, 'host 会清理显式 panel 参数');
    assert.equal(new URL(page.url()).searchParams.get('app'), app.id, 'host 清理 panel 时保留应用 id 供刷新恢复');
    assert.equal(runs.length, runCountBeforeDeepLink, '深链打开已发布应用仍复用同一应用级运行会话，不新增运行记录');
    assert.match(await page.getByTestId('application-runtime-binding').innerText(), /绑定\s+invoices\s+v1\.0/);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByTestId('application-runtime').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="application-runtime-page-binding"]')?.textContent?.includes('binding-2'), null, { timeout: 25000 });
    assert.equal(new URL(page.url()).searchParams.get('app'), app.id, '只剩 app 参数时刷新仍打开应用中心');
    assert.equal(new URL(page.url()).searchParams.get('panel'), null);
    assert.equal(runs.length, runCountBeforeDeepLink, '刷新深链不得新增运行记录');
    await checkNoAlert('深链恢复运行台');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-v2-direct-link-restored.png'), fullPage: true });
  });

  let publishedVersionAfterPin = null;
  let pinnedV1RunId = '';
  let activeV2RunId = '';
  await step('运行版本固定：活动会话刷新仍使用 v1 快照，关闭重开固定最新 v2，历史仍读 v1', async () => {
    const activeV1 = runs.find(item => item.status === 'active');
    assert(activeV1, '深链恢复后应有活动会话');
    assert.equal(activeV1.appVersion, 1, '已有活动会话启动于 v1');
    const v1Name = activeV1.appName;
    const v1EventCount = activeV1.eventCount;
    const v1RunCount = runs.length;
    const startsBeforeRepublish = calls.runs.start.length;
    const eventsBeforeRepublish = calls.runs.event.length;
    const nextVersion = publishNextVersionForPinTest(apps[0].id);
    publishedVersionAfterPin = nextVersion.version;
    assert.equal(publishedVersionAfterPin, 2);
    assert.equal(apps[0].publishedVersion, 2);
    assert.equal(versionsOf(apps[0].id).length, 2);
    assert.equal(versionFor(apps[0].id, 1).snapshot.name, v1Name, 'v1 版本记录不可被后续发布改写');
    assert.equal(versionFor(apps[0].id, 2).snapshot.name, `${v1Name} · v2`);
    assert.equal(versionFor(apps[0].id, 1).snapshot.builder.events.some(item => item.trigger === 'app-open' && item.message.includes('[版本 2]')), false);
    assert.equal(nextVersion.snapshot.builder.events.some(item => item.trigger === 'app-open' && item.effect === 'notice' && item.message.includes('[版本 2] 应用打开提示')), true);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByTestId('application-runtime').waitFor({ timeout: 30000 });
    await waitFor(() => calls.runs.start.length >= startsBeforeRepublish + 1, '发布新版本后刷新仍调用 runStart 恢复活动会话');
    await waitFor(() => activeV1.eventCount === v1EventCount + 1, 'v1 活动会话刷新仍按旧快照追加一次 app-open');
    await page.waitForFunction(() => {
      const node = document.querySelector('[data-testid="application-runtime"]');
      return node?.getAttribute('data-app-version') === '1'
        && document.querySelector('[data-testid="application-runtime-definition-version"]')?.textContent?.includes('固定使用启动时的发布版本 v1');
    }, null, { timeout: 20000 });
    await page.waitForTimeout(800);
    assert.equal(runs.length, v1RunCount, '刷新已固定版本的会话不得创建新运行记录');
    assert.equal(runs.find(item => item.status === 'active').id, activeV1.id, '仍复用同一个 v1 活动会话');
    assert.equal(activeV1.eventCount, v1EventCount + 1, '刷新已固定版本的会话只追加一次 app-open');
    assert.equal(calls.runs.event.length, eventsBeforeRepublish + 1);
    assert.equal(activeV1.events.at(-1).trigger, 'app-open');
    assert.equal(activeV1.events.at(-1).rules.some(rule => rule.message.includes('[版本 2]')), false, 'v1 会话的新事件必须读取 v1 的事件规则快照');
    assert.equal(activeV1.events.at(-1).rules.length, 1);
    assert.equal(activeV1.events.at(-1).rules[0].effect, 'refresh-records', 'v1 会话仍只执行启动版本的一条 app-open 刷新规则');
    assert.equal(activeV1.events.at(-1).rules[0].message, '');
    assert.equal((await page.locator('.moo-runtime-top h2').innerText()).trim(), v1Name, '活动会话标题保持启动版本的应用名');
    const pinnedHeader = await page.locator('.moo-runtime-top').innerText();
    assert.match(pinnedHeader, /固定版本 v1/i);
    assert.doesNotMatch(pinnedHeader, / v2(?: ·|$)/m);
    const pinnedPages = await page.locator('.moo-runtime-pages').innerText();
    assert.doesNotMatch(pinnedPages, /· v2/, '活动会话的页面导航使用 v1 页面标题');
    assert.match(pinnedPages, /发票审核中心/);
    const pinnedEvents = await page.getByTestId('application-runtime-events').innerText();
    assert.doesNotMatch(pinnedEvents, /\[版本 2\] 应用打开提示/, '活动会话不得显示后续发布版本的事件规则');
    assert.match(pinnedEvents, /已按规则读取当前正式数据表/);
    assert.equal(calls.query.at(-1).objectId, 'invoices', '固定 v1 的活动会话仍停留在发票绑定');
    assert.match(await page.getByTestId('application-runtime-page-binding').innerText(), /审核发票.*binding-2/);
    assert.equal(await page.getByTestId('application-runtime-proposal').getAttribute('data-status'), 'compensated');
    await checkNoAlert('新发布后活动会话刷新固定旧版本');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-pinned-v1-after-v2-publish.png'), fullPage: true });

    pinnedV1RunId = activeV1.id;
    const closeResponse = page.waitForResponse(response => response.url().endsWith(`/application-api/runs/${pinnedV1RunId}/close`) && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-back').click();
    assert.equal((await closeResponse).status(), 200);
    await page.getByTestId('application-center').waitFor({ timeout: 15000 });
    assert.equal(runs.find(item => item.id === pinnedV1RunId).status, 'closed');

    const startsBeforeNewRun = calls.runs.start.length;
    const eventsBeforeNewRun = calls.runs.event.length;
    await page.getByTestId('application-center-run').click();
    await page.getByTestId('application-runtime').waitFor({ timeout: 20000 });
    await waitFor(() => calls.runs.start.length >= startsBeforeNewRun + 1, '关闭 v1 会话后重开调用 runStart');
    await waitFor(() => runs.filter(item => item.status === 'active').length === 1, '重开仅生成一个活动 v2 会话');
    const activeV2 = runs.find(item => item.status === 'active');
    activeV2RunId = activeV2.id;
    assert.notEqual(activeV2.id, pinnedV1RunId, '重开生成新的运行会话');
    assert.equal(activeV2.appVersion, 2, '新会话固定最新发布版本');
    assert.equal(activeV2.appRevision, apps[0].revision);
    assert.equal(activeV2.appName, `${v1Name} · v2`);
    await page.waitForFunction(() => {
      const node = document.querySelector('[data-testid="application-runtime"]');
      return node?.getAttribute('data-app-version') === '2'
        && document.querySelector('[data-testid="application-runtime-definition-version"]')?.textContent?.includes('固定使用启动时的发布版本 v2');
    }, null, { timeout: 20000 });
    await waitFor(() => activeV2.eventCount === 1 && calls.runs.event.length === eventsBeforeNewRun + 1, 'v2 新会话只记录一次 app-open');
    await page.waitForTimeout(700);
    assert.equal(activeV2.eventCount, 1);
    assert.equal(activeV2.events[0].trigger, 'app-open');
    assert.equal(activeV2.events[0].rules.some(rule => rule.message.includes('[版本 2] 应用打开提示')), true, '新会话的事件规则使用最新发布快照');
    assert.equal(activeV2.events[0].rules.some(rule => rule.effect === 'notice' && rule.message.includes('[版本 2]')), true);
    assert.equal((await page.locator('.moo-runtime-top h2').innerText()).trim(), `${v1Name} · v2`, '新会话显示新发布版本的应用名');
    assert.match(await page.locator('.moo-runtime-top').innerText(), /固定版本 v2/i);
    const v2Pages = await page.locator('.moo-runtime-pages').innerText();
    assert.match(v2Pages, /订单复核中心 · v2/);
    assert.match(v2Pages, /发票审核中心 · v2/);
    const v2Events = await page.getByTestId('application-runtime-events').innerText();
    assert.match(v2Events, /\[版本 2\] 应用打开提示/, '新会话显示 v2 快照中的提示规则');
    assert.equal(calls.runs.event.length, eventsBeforeNewRun + 1, 'v2 新会话恢复过程只追加一次 app-open');
    await checkNoAlert('重开固定最新 v2 版本');
    await page.screenshot({ path: resolve(out, 'e2e-runtime-new-run-pinned-v2.png'), fullPage: true });

    assert.equal(runs.find(item => item.id === pinnedV1RunId).status, 'closed');
    assert.equal(runs.find(item => item.id === pinnedV1RunId).appVersion, 1, '关闭的旧会话仍保留 v1 版本号');
    assert.equal(versionFor(apps[0].id, 1).snapshot.name, v1Name, '新会话发布调用不重写旧版本记录');
    await page.waitForFunction(() => document.querySelector('.moo-runtime-run[data-status="closed"]') !== null, null, { timeout: 15000 });
    const readCountBeforeHistory = calls.runs.read.length;
    const historyResponse = page.waitForResponse(response => /\/application-api\/runs\/[0-9a-f-]+$/.test(new URL(response.url()).pathname) && response.request().method() === 'GET');
    await page.locator('.moo-runtime-run[data-status="closed"]').first().getByTestId('application-runtime-history-open').click();
    assert.equal((await historyResponse).status(), 200);
    await page.getByTestId('application-runtime-history-detail').waitFor({ timeout: 15000 });
    assert.equal(calls.runs.read.length, readCountBeforeHistory + 1);
    const historyText = (await page.getByTestId('application-runtime-history-detail').innerText()).replace(/\s+/g, ' ');
    assert.match(historyText, /版本 v1/);
    assert.match(historyText, /历史运行 · 已结束/);
    assert.doesNotMatch(historyText, /\[版本 2\]/);
    await checkNoAlert('v2 会话中查看旧版历史只读证据');
  });

  await step('整理可复用的验证证据并检查浏览器错误', async () => {
    assert.deepEqual(pageErrors, [], '页面不应出现未捕获运行时错误');
    const relevantConsoleErrors = consoleErrors.filter(text => /application|ontology-kernel|ontology-api\/objects\/query/.test(text));
    assert.deepEqual(relevantConsoleErrors, [], '模拟请求链路不应产生 console error');
    const summary = {
      ok: true, generatedAt: now(), browser: 'Chromium (Playwright headless)', pageUrl: page.url(),
      appId: apps[0].id, appStatus: apps[0].status, appRevision: apps[0].revision,
      proposalId, closedRunId,
      builder: {
        pages: apps[0].builder.pages.map(item => ({ id: item.id, title: item.title, blocks: item.blocks.length })),
        actions: apps[0].builder.actions, forms: apps[0].forms, events: apps[0].builder.events,
      },
      calls: { kernel: calls.kernel, capability: calls.capability, query: calls.query, create: calls.create, confirm: calls.confirm, execute: calls.execute, compensate: calls.compensate, runs: calls.runs },
      finalState: { proposalStatus: proposals.get(proposalId).proposal.status, proposalRevision: proposals.get(proposalId).proposal.revision, recordedRuns: runs.map(item => ({ id: item.id, status: item.status, appVersion: item.appVersion, eventCount: item.eventCount, retained: item.events.length, lastTrigger: item.lastTrigger })) },
      assertions: {
        noDirectWrite: true, parametersOnlyActionInputs: true, boundFieldsExcluded: true,
        pendingProposalReceiptShown: true, humanConfirmedBeforeExecute: true, executedWritesReceipt: true,
        compensatedRestoresValue: true, reloadRestoresRunAndProposal: true, leaveClosesAndReopenCreatesNew: true,
        historyReadOnlyNoRuleReplay: true, persistedTriggerSnapshots: runs.reduce((total, item) => total + item.events.reduce((sum, event) => sum + event.rules.length, 0), 0), queryCalls: calls.query.length,
        copiedLinkRestoresRuntimeInFreshSession: true, strippedDirectLinkSurvivesReload: true,
        pinnedRunKeepsSnapshotAfterRepublish: true, newRunUsesLatestPublishedVersion: true, historicalRunStillReadsV1Snapshot: true,
        appVersions: versionsOf(apps[0].id).map(record => ({ version: record.version, appRevision: record.appRevision, appName: record.appName })),
        pinnedV1RunId, activeV2RunId,
        definitionFrozenAfterPublish: true, pageErrors: pageErrors.length, relevantConsoleErrors: relevantConsoleErrors.length,
      },
      note: '本脚本使用浏览器侧模拟的内核/查询/应用服务响应验证真实工作台 UI 与契约；不写入真实后端或生产数据。后端真实持久化与权限边界由 application-runtime.test.ts 及宿主/服务集成测试覆盖。',
    };
    writeFileSync(resolve(out, 'e2e-result.json'), JSON.stringify(summary, null, 2));
    console.log(`E2E OK app=${summary.appId} proposal=${proposalId} events=${calls.runs.event.length} historyEvents=${runs.find(item => item.id === closedRunId).events.length} queryCalls=${calls.query.length}`);
  });

} catch (error) {
  console.error('E2E FAILED:', error?.stack || error);
  if (page) {
    try { await page.screenshot({ path: resolve(out, 'e2e-failure.png'), fullPage: true }); } catch {}
    try { console.error('PAGE TEXT:', (await page.locator('main').innerText()).slice(0, 5000)); } catch {}
    try { console.error('TESTIDS:', await page.locator('[data-testid]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid')))); } catch {}
  }
  process.exitCode = 1;
} finally {
  await browser.close();
}
