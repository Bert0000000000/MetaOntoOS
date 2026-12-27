import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateObjectQueryShape } from '../../frontend/packages/workbench/src/contracts/object-query.mjs';
import { validateApplicationResponse } from '../../frontend/packages/workbench/src/contracts/application-response.mjs';

const require = createRequire('D:/Hermes/Runtime/MetaOntoOS/development/browser-driver/package.json');
const { chromium } = require('playwright-core');
const out = resolve('verification/application-studio-20261225');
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
const source = {
  modelId, version,
  working: { objects: [orderObject], actions: [action], flows: [flow] },
  releases: [release], semantics: { items: [] }, sources: [],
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
const calls = { kernel: [], capability: [], query: [], save: [], publish: [], create: [] };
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
function queryResult(request) {
  const page = request.page ?? 1;
  const pageSize = request.pageSize ?? 20;
  const start = (page - 1) * pageSize;
  return {
    objectId: request.objectId, mode: request.mode, modelVersion: request.version ?? version,
    revision: 7, readAt: now(), complete: true, page, pageSize,
    totalRows: queryRows.length, matchingCount: queryRows.length,
    rows: start === 0 ? queryRows.slice(0, pageSize) : [],
    sums: {}, aggregates: {}, fields: queryFields,
    evidence: {
      scannedRows: queryRows.length, totalRows: queryRows.length, complete: true, duplicateRecordIds: [], missingIdentityRows: 0,
      sources: [{ key: 'mock-orders', bindingIds: ['binding-orders'], sourceId: 'mock-source', sourceEntity: 'orders', kind: 'inline', scope: 'published' }],
    },
  };
}
function appSummary(app) {
  return {
    id: app.id, name: app.name, status: app.status, revision: app.revision, modelId: app.modelId, modelVersion: app.modelVersion,
    objectId: app.objectId, objectVersion: app.objectVersion, actionId: app.actionId, flowId: app.flowId, updatedAt: app.updatedAt,
  };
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
  const next = {
    ...existing, status: 'published', revision: existing.revision + 1, updatedAt: now(),
    publishedAt: now(), publishedBy: { accountId: 'mock-account', principalId: 'mock-principal' },
    publishedDefinition: sha(canonical({ ...existing, updatedAt: undefined })), provider: 'platform-property-update',
    retiredAt: null, retiredBy: null,
  };
  const response = { app: next };
  validateApplicationResponse('app-publish', response, { id, input: body });
  apps[apps.indexOf(existing)] = next;
  return { status: 200, body: response };
}
function proposalFor(request) {
  const created = new Date();
  const target = {
    businessIdentityKey: 'ORD-001', canonicalRowId: 'orders:ORD-001', revision: 1,
    before: { review: '草稿', amount: '100', note: '原始备注' },
    after: { review: String(request.parameters.newStatus ?? '') }, relevant: { review: '草稿' },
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
    if (request.method() === 'POST' && path === '/proposals') {
      calls.create.push(structuredClone(body));
      const response = {
        proposal: proposalFor(body),
        eligibility: { canConfirm: true, canExecute: false, code: 'READY_TO_CONFIRM', confirmGroupId: 'mock-group' },
        audit: [],
      };
      validateApplicationResponse('create', response, body);
      return sendJson(route, 200, response);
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
    assert.match(await page.locator('.moo-studio-facts').innerText(), /表单\s*1\s*·\s*页面\s*1\s*·\s*事件\s*4/);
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
    assert.equal(await eventCards.count(), 4);
    await page.getByTestId('builder-add-event').click();
    assert.equal(await eventCards.count(), 5);
    await page.getByLabel('事件提示消息 5').fill('已锁定所选订单记录');
    assert.match(await page.locator('.moo-studio-facts').innerText(), /表单\s*1\s*·\s*页面\s*1\s*·\s*事件\s*5/);
    await checkNoAlert('编辑动作和事件');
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
    assert.equal(app.builder.pages[0].title, '订单复核中心');
    assert.equal(app.builder.pages[0].blocks.length, 4);
    assert.equal(app.builder.pages[0].blocks[3].title, '操作提示');
    assert.equal(app.builder.actions.length, 1);
    assert.equal(app.builder.actions[0].label, '提交复核提案');
    assert.equal(app.forms[0].fields[0].label, '复核结论');
    assert.equal(app.builder.events.length, 5);
    assert.equal(app.builder.events[4].message, '已锁定所选订单记录');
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
    assert.equal(await page.locator('.moo-studio-editor').getAttribute('data-readonly'), 'true');
    assert.equal(await page.getByTestId('application-authoring-save').isDisabled(), true);
    await page.screenshot({ path: resolve(out, 'e2e-builder-published.png'), fullPage: true });
  });

  await step('打开运行台：能力读取与 app-open 自动刷新', async () => {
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
    assert.equal(calls.query.length, 1);
    assert.deepEqual(
      { objectId: calls.query[0].objectId, mode: calls.query[0].mode, version: calls.query[0].version, page: calls.query[0].page, pageSize: calls.query[0].pageSize },
      { objectId: 'orders', mode: 'published', version: '1.0', page: 1, pageSize: 10 },
    );
    const runtimeText = await page.getByTestId('application-runtime').innerText();
    assert.match(runtimeText, /边界：此处只创建待确认提案/);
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
    await page.waitForFunction(() => document.querySelector('.moo-runtime-events')?.textContent?.includes('应用打开'), null, { timeout: 10000 });
    const initialEvents = await page.locator('.moo-runtime-events').innerText();
    assert.match(initialEvents, /应用打开/);
    assert.match(initialEvents, /刷新当前数据表/);
    assert.match(initialEvents, /已处理/);
    assert.equal(await page.getByTestId('application-runtime-action-action-main').isDisabled(), true);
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
    const selectedEvents = await page.locator('.moo-runtime-events').innerText();
    assert.match(selectedEvents, /选中记录/);
    assert.match(selectedEvents, /已锁定所选订单记录/);
    assert.equal(calls.query.length, 1);
    const submit = page.getByTestId('application-runtime-action-action-main');
    assert.equal(await submit.innerText(), '提交复核提案');
    assert.equal(await submit.isEnabled(), true);
    assert.match(await page.locator('.moo-runtime-bound').innerText(), /动作绑定字段（2）/);
    await page.locator('.moo-runtime-bound summary').click();
    assert.match(await page.locator('.moo-runtime-bound').innerText(), /金额/);
    assert.match(await page.locator('.moo-runtime-bound').innerText(), /备注/);
    await page.screenshot({ path: resolve(out, 'e2e-runtime-selected.png'), fullPage: true });
  });

  await step('提交正式待确认提案并核对参数、回执与二次刷新', async () => {
    const input = page.getByLabel('复核结论', { exact: true });
    await input.fill('复核通过');
    const createdResponse = page.waitForResponse(response => response.url().endsWith('/application-api/proposals') && response.request().method() === 'POST');
    await page.getByTestId('application-runtime-action-action-main').click();
    const response = await createdResponse;
    assert.equal(response.status(), 200);
    await page.getByTestId('application-runtime-receipt').waitFor({ timeout: 15000 });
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
    const receiptText = (await page.getByTestId('application-runtime-receipt').innerText()).replace(/\s+/g, ' ');
    assert.match(receiptText, /已生成提案，等待人工核对/);
    assert.match(receiptText, /匹配目标 1 条/);
    assert.match(receiptText, /状态待人工确认/);
    await page.waitForFunction(() => document.querySelectorAll('.moo-runtime-events .moo-runtime-event').length >= 4, null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="application-runtime-row"]').length === 2, null, { timeout: 15000 });
    assert.equal(calls.query.length, 2, 'proposal-created → refresh-records 应触发第二次正式查询');
    assert.equal(calls.query[1].objectId, 'orders');
    assert.equal(calls.query[1].mode, 'published');
    assert.equal(calls.query[1].version, '1.0');
    await page.waitForFunction(() => document.querySelector('.moo-runtime-banner--success')?.textContent?.includes('待确认提案已生成'), null, { timeout: 10000 });
    const eventsText = await page.locator('.moo-runtime-events').innerText();
    assert.match(eventsText, /提案已生成/);
    assert.match(eventsText, /刷新当前数据表/);
    assert.match(eventsText, /显示提示消息/);
    assert.match(eventsText, /待确认提案已生成/);
    assert.match(eventsText, /已向当前正式对象重新读取数据/);
    assert.equal(apps[0].status, 'published', '运行台不得改动已发布应用定义');
    assert.equal(apps[0].revision, 1);
    await page.getByTestId('application-runtime').evaluate(node => node.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: resolve(out, 'e2e-runtime-proposal.png'), fullPage: true });
  });

  await step('整理可复用的验证证据并检查浏览器错误', async () => {
    assert.deepEqual(pageErrors, [], '页面不应出现未捕获运行时错误');
    const relevantConsoleErrors = consoleErrors.filter(text => /application|ontology-kernel|ontology-api\/objects\/query/.test(text));
    assert.deepEqual(relevantConsoleErrors, [], '模拟请求链路不应产生 console error');
    const summary = {
      ok: true, generatedAt: now(), browser: 'Chromium (Playwright headless)',
      pageUrl: page.url(), appId: apps[0].id, appStatus: apps[0].status, appRevision: apps[0].revision,
      builder: {
        pages: apps[0].builder.pages.map(item => ({ id: item.id, title: item.title, blocks: item.blocks.length })),
        actions: apps[0].builder.actions, forms: apps[0].forms, events: apps[0].builder.events,
      },
      calls: { kernel: calls.kernel, capability: calls.capability, query: calls.query, create: calls.create },
      assertions: {
        noDirectWrite: true, parametersOnlyActionInputs: true, boundFieldsExcluded: true,
        pendingProposalReceiptShown: true, secondQueryAfterProposalCreated: true, eventTrailRecorded: true,
        definitionFrozenAfterPublish: true, pageErrors: pageErrors.length, relevantConsoleErrors: relevantConsoleErrors.length,
      },
      note: '本脚本使用浏览器侧模拟的内核/查询/应用服务响应验证真实工作台 UI 与契约；不写入真实后端或生产数据。',
    };
    writeFileSync(resolve(out, 'e2e-result.json'), JSON.stringify(summary, null, 2));
    console.log(`E2E OK app=${summary.appId} proposalTargets=${calls.create[0].filters.length} queryCalls=${calls.query.length}`);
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
