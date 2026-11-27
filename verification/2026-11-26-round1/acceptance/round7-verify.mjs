// Round7 independent read-only verification. No product mutations.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'domcontentloaded', timeout: 60000});
await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);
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
  try { parsed = JSON.parse(text); } catch { /* raw */ }
  return {status: response.status, body: parsed ?? text.slice(0, 2000)};
}, {prefix, method, pathname, body});

const appId = 'acb6ec56-66f2-461b-a041-498f579674f5';
const proposalId = '0b7b1b4b-553f-4b2c-9931-ab64a34bd134';
const oldService = '6663ce52-c0cb-461e-ad1a-0827a0904970';
const newService = '68fdbe31-d07b-497e-b853-8707f6397b39';
const restoredService = 'f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed';

const out = {startedAt: new Date().toISOString(), runtime: {current: null, running: null}, checks: {}, data: {}};
out.data.app = await call('application-api', 'GET', `/apps/${appId}`);
out.data.proposal = await call('application-api', 'GET', `/proposals/${proposalId}`);
out.data.employees = await call('ai-api', 'GET', '/employees');
out.data.employee23 = await call('ai-api', 'GET', '/employees/18fa3696-1978-4d57-9c7d-1104ed40a33a/versions/1');
out.data.employeeSnapshot = await call('ai-api', 'GET', '/employees/97e7fdf0-ec96-4543-993c-6f5f70552285/versions/1');
out.data.oldService = await call('data-api', 'GET', `/services/${oldService}`);
out.data.newService = await call('data-api', 'GET', `/services/${newService}`);
out.data.restoredService = await call('data-api', 'GET', `/services/${restoredService}`);
// A fresh requestId must receive 410 before any idempotent replay path.
out.data.oldFresh = await call('data-api', 'POST', `/services/${oldService}/invoke`, {requestId: `round7-old-fresh-${Date.now()}`, consumerId: 'local-operator', limit: 2});
out.data.newReplay = await call('data-api', 'POST', `/services/${newService}/invoke`, {requestId: 'f5-current-1795740323812', consumerId: 'local-operator', limit: 20});
out.data.restoredReplay = await call('data-api', 'POST', `/services/${restoredService}/invoke`, {requestId: 'f5-restored-1795740324477', consumerId: 'local-operator', limit: 20});
out.data.knowledge = await call('knowledge-api', 'GET', '/documents?page=1&pageSize=50');
out.data.devices = await call('semantic-data-api', 'GET', `/objects?modelId=local-ontology&version=snapshot-5&typeId=object-excel-demo-device-1015&page=1&pageSize=50`);
out.pageErrors = pageErrors;

const app = out.data.app.body?.app;
out.checks.appPublished = out.data.app.status === 200 && app?.status === 'published' && app?.revision === 1;
out.checks.appPinnedSnapshot = app?.modelVersion === 'snapshot-5' && app?.objectVersion === '1.1';
out.checks.appHasFormTask = (app?.forms?.length ?? 0) === 1 && (app?.tasks?.length ?? 0) === 1;
out.checks.proposalCompensated = out.data.proposal.status === 200 && out.data.proposal.body?.proposal?.status === 'compensated';
out.checks.proposalReverted3 = (out.data.proposal.body?.proposal?.compensation?.reverted?.length ?? 0) === 3;
const employees = out.data.employees.body?.employees ?? [];
out.checks.employeeBindings = employees.filter(e => e.ontology).map(e => ({id: e.id, version: e.ontology.version}));
out.checks.employee23 = out.data.employee23.body?.ontology?.version === '23.1';
out.checks.employeeSnapshot = out.data.employeeSnapshot.body?.ontology?.version === 'snapshot-5';
out.checks.oldServiceRetired = out.data.oldService.status === 200 && out.data.oldService.body?.status === 'retired';
out.checks.oldFresh410 = out.data.oldFresh.status === 410 && out.data.oldFresh.body?.code === 'SERVICE_RETIRED';
out.checks.newServicePublished = out.data.newService.status === 200 && out.data.newService.body?.status === 'published';
out.checks.newSource = out.data.newService.body?.definition?.source ?? null;
out.checks.newReplay = out.data.newReplay.status === 200 && (out.data.newReplay.body?.invocation?.rowCount ?? 0) === 15;
out.checks.restoredReplay = out.data.restoredReplay.status === 200 && (out.data.restoredReplay.body?.invocation?.rowCount ?? 0) === 20;
const docs = out.data.knowledge.body?.items ?? [];
out.checks.knowledgeD3Asset = docs.some(d => d.id === '6f41d4dc-68f5-4b07-b30c-579c43d877ea' && d.sourceKind === 'asset' && d.sourceId === '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm');
out.checks.deviceRows = (out.data.devices.body?.items ?? []).length === 3;
out.checks.deviceSource = (out.data.devices.body?.items ?? []).every(i => i.source?.assetId === '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm' && i.source?.batchId && i.source?.mappingRunId && i.source?.inputDigest);
const resultChecks = ['appPublished','appPinnedSnapshot','appHasFormTask','proposalCompensated','proposalReverted3','employee23','employeeSnapshot','oldServiceRetired','oldFresh410','newServicePublished','newReplay','restoredReplay','knowledgeD3Asset','deviceRows','deviceSource'];
out.verdict = resultChecks.every(k => out.checks[k] === true);

fs.writeFileSync(path.join(here, 'round7-verify.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({verdict: out.verdict, checks: out.checks, statuses: {
  app: out.data.app.status, proposal: out.data.proposal.status, employees: out.data.employees.status,
  oldService: out.data.oldService.status, oldFresh: out.data.oldFresh.status,
  newService: out.data.newService.status, newReplay: out.data.newReplay.status,
  restoredReplay: out.data.restoredReplay.status, devices: out.data.devices.status,
}}, null, 2));
await browser.close();
