// Focused C7/C8 probe against the demo service created by create-demo-service.mjs.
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
await page.waitForTimeout(1200);

const call = async (method, pathname, body) => page.evaluate(async ({method, pathname, body}) => {
  const response = await fetch(`/metaontoos-platform/data-api${pathname}`, {
    method, credentials: 'same-origin',
    headers: body === undefined ? undefined : {'content-type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* raw */ }
  return {status: response.status, body: parsed ?? text};
}, {method, pathname, body});

const id = 'd25a8606-717d-4b94-8cbc-09cd178eaf8f';
const cases = {
  publishedContract: await call('GET', `/services/${id}`),
  filtered: await call('POST', `/services/${id}/invoke`, {
    requestId: `acc-c7-filter-${Date.now()}`, consumerId: 'local-operator', limit: 10,
    filters: [{columnId: 'column-6', op: 'eq', value: '运行'}],
  }),
  limited: await call('POST', `/services/${id}/invoke`, {
    requestId: `acc-c7-limit-${Date.now()}`, consumerId: 'local-operator', limit: 2,
  }),
  unknownFilterColumn: await call('POST', `/services/${id}/invoke`, {
    requestId: `acc-c8-unknown-${Date.now()}`, consumerId: 'local-operator',
    filters: [{columnId: 'not-a-column', op: 'eq', value: 'x'}],
  }),
  overLimit: await call('POST', `/services/${id}/invoke`, {
    requestId: `acc-c8-limit-${Date.now()}`, consumerId: 'local-operator', limit: 9999,
  }),
  unknownService: await call('GET', '/services/00000000-0000-4000-8000-000000000000'),
  invocations: await call('GET', `/services/${id}/invocations?page=1&pageSize=20`),
};
const evidence = {
  probedAt: new Date().toISOString(),
  serviceId: id,
  cases,
  verdict: {
    published: cases.publishedContract.status === 200 && cases.publishedContract.body.status === 'published',
    filterApplied: cases.filtered.status === 200 && cases.filtered.body.rows.every(row => row.values[2] === '运行'),
    limitApplied: cases.limited.status === 200 && cases.limited.body.rows.length === 2,
    unknownColumnRejected: cases.unknownFilterColumn.status === 422 && cases.unknownFilterColumn.body.code === 'SERVICE_UNKNOWN_COLUMN',
    overLimitRejected: cases.overLimit.status === 422,
    unknownService404: cases.unknownService.status === 404,
    invocationEvidence: cases.invocations.status === 200 && cases.invocations.body.items.length >= 2,
  },
};
const out = path.join(here, '../acceptance/data-service/contract.json');
fs.writeFileSync(out, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence.verdict, null, 2));
await browser.close();
