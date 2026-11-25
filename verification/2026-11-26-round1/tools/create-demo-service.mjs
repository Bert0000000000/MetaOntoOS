// Creates, publishes and invokes a read-only data service over the existing demo equipment asset.
// This is environment configuration, not product code; evidence is written next to acceptance probes.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', {name: '登录并进入工作台'}).click();
await page.waitForURL('**/workbench', {timeout: 30000});
await page.waitForTimeout(1500);

const call = async (method, pathname, body) => page.evaluate(async ({method, pathname, body}) => {
  const response = await fetch(`/metaontoos-platform/data-api${pathname}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : {'content-type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* keep raw */ }
  return {status: response.status, body: parsed ?? text};
}, {method, pathname, body});

const assetId = '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const existing = await call('GET', '/services');
const created = existing.status === 200 && existing.body.items.find(item => item.name === '演示设备台账只读服务')
  ? {status: 200, body: existing.body.items.find(item => item.name === '演示设备台账只读服务')}
  : await call('POST', '/services', {
      name: '演示设备台账只读服务',
      definition: {
        source: {kind: 'asset', id: assetId},
        columns: ['column-1', 'column-2', 'column-6'],
        maxRows: 10,
        description: '演示：按已登记资产返回设备编码、名称与运行状态；只读、无 SQL、最多 10 行。',
      },
    });

const serviceId = created.body.id;
const published = created.body.status === 'published'
  ? created
  : await call('POST', `/services/${serviceId}/publish`, {});
const registered = await call('POST', `/services/${serviceId}/consumers`, {
  consumerId: 'local-operator', label: '本地操作员（验收）', quotaPerHour: 100,
});
// A re-run after approval returns CONSUMER_ALREADY_REGISTERED, which is fine.
const consumers = await call('GET', `/services/${serviceId}/consumers`);
const consumer = consumers.status === 200 ? consumers.body.items.find(item => item.consumerId === 'local-operator') : null;
const approved = consumer?.status === 'active'
  ? {status: 200, body: consumer}
  : await call('POST', `/services/${serviceId}/consumers/local-operator/approve`, {});
const requestId = `acc-f3-${Date.now()}`;
const invoked = await call('POST', `/services/${serviceId}/invoke`, {
  requestId, consumerId: 'local-operator', limit: 10,
});
const invocations = await call('GET', `/services/${serviceId}/invocations?page=1&pageSize=5`);
const listAfter = await call('GET', '/services');

const evidence = {
  probedAt: new Date().toISOString(),
  serviceId,
  assetId,
  create: created,
  publish: published,
  register: registered,
  consumers,
  approve: approved,
  invoke: invoked,
  invocations,
  listAfter,
  verdict: invoked.status === 200 && Array.isArray(invoked.body.rows) && invoked.body.rows.length > 0
    ? 'PASS: published service invoked with rows'
    : 'FAIL: service did not return rows',
};
const out = path.join(here, '../acceptance/data-service');
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({status: invoked.status, rows: invoked.body?.rows?.length, verdict: evidence.verdict, serviceId, error: invoked.body?.message}, null, 2));
await browser.close();
