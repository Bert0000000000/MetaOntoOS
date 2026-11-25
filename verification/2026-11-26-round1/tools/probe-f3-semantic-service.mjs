// Acceptance probe: a published data service backed by the active semantic model.
// Writes evidence only; it does not change product code.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', {name: '登录并进入工作台'}).click();
await page.waitForURL('**/workbench', {timeout: 30000});
await page.waitForTimeout(1000);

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
  return {status: response.status, body: parsed ?? text};
}, {prefix, method, pathname, body});

const semantic = await call('semantic-data-api', 'GET', '/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&pageSize=2');
if (semantic.status !== 200 || !Array.isArray(semantic.body.items) || semantic.body.items.length === 0) {
  console.error(JSON.stringify({error: 'semantic objects unavailable', semantic}, null, 2));
  await browser.close();
  process.exit(1);
}
const columns = ['objectId', 'revision', ...Object.keys(semantic.body.items[0].values ?? {})].slice(0, 8);
const nameColumn = columns.find(column => column.endsWith('-name'));
const name = 'F3 语义物料只读服务';
const existing = await call('data-api', 'GET', '/services');
const previous = existing.status === 200 ? existing.body.items.find(item => item.name === name) : null;
const created = previous ? {status: 200, body: previous} : (await call('data-api', 'POST', '/services', {
  name,
  definition: {
    source: {kind: 'semantic', id: 'local-ontology', modelVersion: '23.1', typeId: 'object-poc-material'},
    columns,
    maxRows: 20,
    description: '验收：按已发布语义模型 local-ontology@23.1 的物料对象提供只读表格；无 SQL、无直连 Cypher，最多 20 行。',
  },
}));
const serviceId = created.body.id;
const published = created.body.status === 'published' ? created : await call('data-api', 'POST', `/services/${serviceId}/publish`, {});
const consumers = await call('data-api', 'GET', `/services/${serviceId}/consumers`);
const registered = consumers.body?.items?.some(item => item.consumerId === 'local-operator')
  ? {status: 200, body: consumers.body.items.find(item => item.consumerId === 'local-operator')}
  : await call('data-api', 'POST', `/services/${serviceId}/consumers`, {consumerId: 'local-operator', label: '本地操作员（F3 验收）', quotaPerHour: 100});
const approved = registered.body?.status === 'active'
  ? {status: 200, body: registered.body}
  : await call('data-api', 'POST', `/services/${serviceId}/consumers/local-operator/approve`, {});
const invoked = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-${Date.now()}`, consumerId: 'local-operator', page: 1, pageSize: 2, filters: [],
});
const secondPage = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-page2-${Date.now()}`, consumerId: 'local-operator', page: 2, pageSize: 2, filters: [],
});
const filtered = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-filter-${Date.now()}`, consumerId: 'local-operator', page: 1, pageSize: 1,
  filters: nameColumn ? [{columnId: nameColumn, op: 'contains', value: '锥'}] : [],
});
const oversized = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-oversized-${Date.now()}`, consumerId: 'local-operator', page: 1, pageSize: 1001,
});
const overServiceLimit = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-over-service-limit-${Date.now()}`, consumerId: 'local-operator', page: 1, pageSize: 21,
});
const mixedLimitPage = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-mixed-limit-page-${Date.now()}`, consumerId: 'local-operator', limit: 2, page: 2,
});
const outOfRange = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-out-of-range-${Date.now()}`, consumerId: 'local-operator', page: 99999, pageSize: 2,
});
const missingModel = await call('data-api', 'POST', '/services', {
  name: `F3 缺失语义模型 ${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'missing-model', modelVersion: '1', typeId: 'object-poc-material'}, columns: ['objectId'], maxRows: 1},
});
const numericVersion = await call('data-api', 'POST', '/services', {
  name: `F3 数字版本 ${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'local-ontology', modelVersion: '23.1', typeId: 'object-poc-material', version: 1}, columns: ['objectId'], maxRows: 1},
});

const evidence = {
  probedAt: new Date().toISOString(),
  model: semantic.body.model,
  discoveredColumns: columns,
  serviceId, columns,
  create: created, publish: published, register: registered, approve: approved,
  invoke: invoked, secondPage, filtered, oversized, overServiceLimit, mixedLimitPage, outOfRange,
  missingModel, numericVersion,
  verdict: invoked.status === 200 && invoked.body?.rows?.length === 2
    && invoked.body?.pagination?.page === 1 && invoked.body?.pagination?.pageSize === 2
    && invoked.body?.pagination?.total > 2 && invoked.body?.pagination?.totalPages > 1
    && invoked.body?.invocation?.evidence?.source?.kind === 'semantic'
    && invoked.body?.invocation?.evidence?.source?.modelVersion === '23.1'
    && secondPage.status === 200 && secondPage.body?.rows?.length === 2
    && secondPage.body?.pagination?.page === 2
    && new Set(invoked.body.rows.map(row => row.values?.[0])).size === 2
    && invoked.body.rows.every(row => !secondPage.body.rows.some(other => other.values?.[0] === row.values?.[0]))
    && filtered.status === 200 && filtered.body?.rows?.length === 1
    && oversized.status === 422 && overServiceLimit.status === 422 && mixedLimitPage.status === 422 && outOfRange.status === 422
    && missingModel.status === 404 && numericVersion.status === 422
    ? 'PASS: published semantic service returned disjoint bounded pages and rejected invalid pagination/model versions'
    : 'FAIL: semantic service did not satisfy the acceptance contract',
};
const out = path.join(here, '../acceptance/f3-semantic');
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({verdict: evidence.verdict, serviceId, columns, invokeStatus: invoked.status, rows: invoked.body?.rows?.length, pagination: invoked.body?.pagination, page2Rows: secondPage.body?.rows?.length, filteredRows: filtered.body?.rows?.length, oversized: oversized.status, overServiceLimit: overServiceLimit.status, mixedLimitPage: mixedLimitPage.status, outOfRange: outOfRange.status, missing: missingModel.status, numeric: numericVersion.status}, null, 2));
await browser.close();
