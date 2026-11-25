// Independent Round5 F3 probe. Read-only except clearly marked invalid create requests
// (they must be rejected before persistence). Writes only under acceptance/addendum-06-f3.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here);
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
const consoleErrors = [];
page.on('pageerror', error => consoleErrors.push(String(error)));
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'domcontentloaded', timeout: 60000});
const email = page.locator('input[type="email"],input[name="email"]').first();
await email.waitFor({state: 'visible', timeout: 30000});
await email.fill(account.email);
await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
await page.getByRole('button', {name: /登录/}).first().click();
await page.waitForURL(url => !url.pathname.startsWith('/login'), {timeout: 60000});
await page.waitForTimeout(800);

const call = async (prefix, method, pathname, body) => page.evaluate(async ({prefix, method, pathname, body}) => {
  const response = await fetch(`/metaontoos-platform/${prefix}${pathname}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : {'content-type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* keep raw */ }
  return {status: response.status, headers: Object.fromEntries([...response.headers.entries()].filter(([k]) => ['cache-control', 'x-content-type-options'].includes(k))), body: parsed ?? text};
}, {prefix, method, pathname, body});

const serviceId = '32ce328b-a5ab-4c07-8b77-a0fc8ce153b7';
const services = await call('data-api', 'GET', '/services');
const service = await call('data-api', 'GET', `/services/${serviceId}`);
const invoke = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-two-${Date.now()}`, consumerId: 'local-operator', limit: 2,
});
const invokeOne = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-one-${Date.now()}`, consumerId: 'local-operator', limit: 1,
});
const filtered = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-filter-${Date.now()}`, consumerId: 'local-operator', limit: 5,
  filters: [{columnId: 'property-poc-material-name', op: 'contains', value: '锥'}],
});
const pagination = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-page-${Date.now()}`, consumerId: 'local-operator', limit: 2, page: 1, pageSize: 2,
});
const limitZero = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-zero-${Date.now()}`, consumerId: 'local-operator', limit: 0,
});
const limitOver = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-over-${Date.now()}`, consumerId: 'local-operator', limit: 1001,
});
const unknownColumn = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc-f3-ind-unknown-${Date.now()}`, consumerId: 'local-operator', limit: 2,
  filters: [{columnId: 'does-not-exist', op: 'eq', value: 'x'}],
});
const invocations = await call('data-api', 'GET', `/services/${serviceId}/invocations?page=1&pageSize=5`);
const numericVersion = await call('data-api', 'POST', '/services', {
  name: `验收-数字版本拒绝-${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'local-ontology', modelVersion: '23.1', typeId: 'object-poc-material', version: 1}, columns: ['objectId'], maxRows: 1},
});
const missingType = await call('data-api', 'POST', '/services', {
  name: `验收-缺类型拒绝-${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'local-ontology', modelVersion: '23.1'}, columns: ['objectId'], maxRows: 1},
});
const missingModel = await call('data-api', 'POST', '/services', {
  name: `验收-缺模型拒绝-${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'missing-model', modelVersion: '1', typeId: 'object-poc-material'}, columns: ['objectId'], maxRows: 1},
});
const rawCypherKind = await call('data-api', 'POST', '/services', {
  name: `验收-原始查询拒绝-${Date.now()}`,
  definition: {source: {kind: 'cypher', id: 'MATCH (n) RETURN n'}, columns: ['objectId'], maxRows: 1},
});
const mixedSource = await call('data-api', 'POST', '/services', {
  name: `验收-混合来源拒绝-${Date.now()}`,
  definition: {source: {kind: 'asset', id: 'a'.repeat(64), modelVersion: '23.1'}, columns: ['column-1'], maxRows: 1},
});
const after = await call('data-api', 'GET', '/services');

const columns = service.body?.definition?.columns ?? [];
const rowOk = Array.isArray(invoke.body?.rows) && invoke.body.rows.every(row => Array.isArray(row?.values) && row.values.length === columns.length);
const evidence = {
  probedAt: new Date().toISOString(),
  runtimeRevision: 'a7ce914e37f57af785ac68e81adb423b8ad5a10a',
  serviceList: {status: services.status, names: (services.body?.items ?? []).map(item => item.name)},
  service: {status: service.status, id: service.body?.id, name: service.body?.name, statusValue: service.body?.status, revision: service.body?.revision, source: service.body?.definition?.source, columns, maxRows: service.body?.definition?.maxRows},
  invoke: {status: invoke.status, rowCount: invoke.body?.rowCount, rows: invoke.body?.rows, length: invoke.body?.rows?.length, columns: invoke.body?.columns, evidence: invoke.body?.invocation?.evidence},
  invokeOne: {status: invokeOne.status, length: invokeOne.body?.rows?.length},
  filtered: {status: filtered.status, length: filtered.body?.rows?.length},
  pagination: {status: pagination.status, body: pagination.body},
  limitZero: {status: limitZero.status, code: limitZero.body?.code, message: limitZero.body?.message},
  limitOver: {status: limitOver.status, code: limitOver.body?.code, message: limitOver.body?.message},
  unknownColumn: {status: unknownColumn.status, code: unknownColumn.body?.code, message: unknownColumn.body?.message},
  invocations: {status: invocations.status, total: invocations.body?.pagination?.total, firstStatus: invocations.body?.items?.[0]?.status},
  rejectedCreates: {
    numericVersion: {status: numericVersion.status, code: numericVersion.body?.code, message: numericVersion.body?.message},
    missingType: {status: missingType.status, code: missingType.body?.code, message: missingType.body?.message},
    missingModel: {status: missingModel.status, code: missingModel.body?.code, message: missingModel.body?.message},
    rawCypherKind: {status: rawCypherKind.status, code: rawCypherKind.body?.code, message: rawCypherKind.body?.message},
    mixedSource: {status: mixedSource.status, code: mixedSource.body?.code, message: mixedSource.body?.message},
  },
  serviceCountBefore: services.body?.items?.length,
  serviceCountAfter: after.body?.items?.length,
  rowValuesAligned: rowOk,
  consoleErrors,
  ui: {},
  verdict: null,
};

// UI: data center -> data service -> semantic source form (no save).
try {
  await page.goto('http://127.0.0.1:3103/workbench', {waitUntil: 'domcontentloaded', timeout: 60000});
  await page.locator('button[aria-label="数据中心"]').first().waitFor({state: 'visible', timeout: 45000});
  await page.locator('button[aria-label="数据中心"]').first().click({timeout: 20000});
  await page.waitForTimeout(1500);
  await page.getByRole('button', {name: '数据服务', exact: true}).click();
  await page.waitForSelector('[data-testid="data-service-catalog"]', {timeout: 20000});
  await page.waitForTimeout(500);
  await page.screenshot({path: path.join(outDir, '01-data-service-catalog.png'), fullPage: false});
  const kind = page.getByLabel('数据服务来源类型');
  await kind.selectOption('semantic');
  await page.waitForTimeout(1500);
  const source = page.getByLabel('数据服务来源', {exact: true});
  await source.locator('option').nth(1).waitFor({state: 'attached', timeout: 30000});
  const sourceOptions = await source.locator('option').allTextContents();
  const values = await source.locator('option').evaluateAll(options => options.map(option => ({text: option.textContent, value: option.value})));
  const modelOption = values.find(option => option.value === 'local-ontology@@23.1') ?? values.find(option => option.value.includes('@@'));
  if (modelOption) await source.selectOption(modelOption.value);
  await page.waitForTimeout(1200);
  const type = page.getByLabel('语义对象类型');
  await type.locator('option').nth(1).waitFor({state: 'attached', timeout: 30000});
  const typeOptions = await type.locator('option').evaluateAll(options => options.map(option => option.value));
  if (typeOptions.includes('object-poc-material')) await type.selectOption('object-poc-material');
  await page.waitForTimeout(1200);
  const columnLabels = await page.locator('[data-testid="data-service-form"] input[type="checkbox"]').evaluateAll(inputs => inputs.map(input => input.getAttribute('aria-label')));
  await page.screenshot({path: path.join(outDir, '02-semantic-form.png'), fullPage: false});
  evidence.ui = {
    url: page.url(),
    hasCatalog: await page.locator('[data-testid="data-service-catalog"]').count(),
    sourceOptions,
    selectedSource: modelOption?.value ?? null,
    typeOptions,
    selectedType: await type.inputValue(),
    columnLabels,
    serviceRowsVisible: await page.locator('[aria-label="数据服务列表"] li').count(),
    detailVisible: await page.locator('[data-testid="data-service-detail"]').count(),
    consoleErrors,
  };
  const detailButton = page.getByRole('button', {name: /查看数据服务/}).first();
  if (await detailButton.count()) {
    await detailButton.click();
    await page.waitForTimeout(500);
    evidence.ui.detailVisible = await page.locator('[data-testid="data-service-detail"]').count();
    evidence.ui.detailText = (await page.locator('[data-testid="data-service-detail"]').innerText()).slice(0, 1200);
    await page.screenshot({path: path.join(outDir, '03-service-detail.png'), fullPage: false});
  }
} catch (error) {
  evidence.ui.error = String(error);
  await page.screenshot({path: path.join(outDir, 'ui-error.png'), fullPage: false}).catch(() => {});
}

evidence.verdict = {
  servicePublishedSemantic: service.status === 200 && service.body?.status === 'published' && service.body?.definition?.source?.kind === 'semantic' && service.body?.definition?.source?.modelVersion === '23.1' && service.body?.definition?.source?.typeId === 'object-poc-material',
  invokeBoundedTwo: invoke.status === 200 && invoke.body?.rows?.length === 2 && invoke.body?.invocation?.rowCount === 2 && rowOk,
  evidenceBindsModelAndDigest: invoke.body?.invocation?.evidence?.source?.kind === 'semantic' && invoke.body?.invocation?.evidence?.source?.modelVersion === '23.1' && invoke.body?.invocation?.evidence?.source?.typeId === 'object-poc-material' && /^[0-9a-f]{64}$/.test(invoke.body?.invocation?.evidence?.source?.digest ?? ''),
  invokeOne: invokeOne.status === 200 && invokeOne.body?.rows?.length === 1,
  filtered: filtered.status === 200 && filtered.body?.rows?.length <= 5,
  noPaginationContract: pagination.status === 422 && /不支持的参数/.test(String(pagination.body?.message)),
  limitGuards: limitZero.status === 422 && limitOver.status === 422,
  unknownColumnRejected: unknownColumn.status === 422,
  numericVersionRejected: numericVersion.status === 422,
  missingModel404: missingModel.status === 404,
  rawCypherRejected: rawCypherKind.status === 422,
  mixedSourceRejected: mixedSource.status === 422,
  noServiceCreatedByInvalidRequests: services.body?.items?.length === after.body?.items?.length,
};
evidence.verdict.result = Object.values(evidence.verdict).every(Boolean) ? 'PASS: bounded semantic source, evidence binding, guards' : 'PARTIAL/FAIL: see individual checks';
const out = path.join(outDir, 'result.json');
fs.writeFileSync(out, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({verdict: evidence.verdict, serviceStatus: service.status, invokeStatus: invoke.status, rows: invoke.body?.rows?.length, rowCount: invoke.body?.rowCount, ui: evidence.ui, errors: consoleErrors.slice(0, 5)}, null, 2));
await browser.close();
