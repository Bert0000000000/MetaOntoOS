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
  requestId: `f3-semantic-${Date.now()}`, consumerId: 'local-operator', limit: 2,
});
const paged = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `f3-semantic-page-${Date.now()}`, consumerId: 'local-operator', limit: 1,
  filters: nameColumn ? [{columnId: nameColumn, op: 'contains', value: '锥'}] : undefined,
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
  invoke: invoked, paged,
  missingModel, numericVersion,
  verdict: invoked.status === 200 && Array.isArray(invoked.body.rows) && invoked.body.rows.length > 0
    && invoked.body.rows.length <= 2 && invoked.body.invocation?.evidence?.source?.kind === 'semantic'
    && invoked.body.invocation?.evidence?.source?.modelVersion === '23.1'
    && paged.status === 200 && paged.body?.rows?.length === 1
    && missingModel.status === 404 && numericVersion.status === 422
    ? 'PASS: published semantic service returned bounded rows and rejected missing/numeric model versions'
    : 'FAIL: semantic service did not satisfy the acceptance contract',
};
const out = path.join(here, '../acceptance/f3-semantic');
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({verdict: evidence.verdict, serviceId, columns, invokeStatus: invoked.status, rows: invoked.body?.rows?.length, error: invoked.body?.message, missing: missingModel.status, numeric: numericVersion.status}, null, 2));
await browser.close();
