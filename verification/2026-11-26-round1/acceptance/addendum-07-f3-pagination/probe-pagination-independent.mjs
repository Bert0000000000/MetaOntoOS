// Independent Round5 pagination sign-off probe. Read-only except data-service
// invocations (product writes invocation evidence) and invalid create attempts
// that must be rejected before persistence. Writes only this addendum directory.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
const consoleErrors = [];
const failedResponses = [];
page.on('pageerror', error => consoleErrors.push(String(error)));
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('response', response => {
  if (response.status() >= 400) failedResponses.push({status: response.status(), url: response.url()});
});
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

const getWithRetry = async pathname => {
  let result = await call('data-api', 'GET', pathname);
  for (let attempt = 0; attempt < 2 && result.status >= 500; attempt += 1) {
    await page.waitForTimeout(1500);
    result = await call('data-api', 'GET', pathname);
  }
  return result;
};

const serviceId = '32ce328b-a5ab-4c07-8b77-a0fc8ce153b7';
const invoke = (suffix, body) => call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: `acc07-${suffix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
  consumerId: 'acceptance-round7',
  ...body,
});

const services = await getWithRetry('/services');
let service = await getWithRetry(`/services/${serviceId}`);
const serviceDetailFirstStatus = service.status;
const page1 = await invoke('page1', {page: 1, pageSize: 2});
const page1RequestId = page1.body?.invocation?.requestId;
const page2 = await invoke('page2', {page: 2, pageSize: 2});
const lastPage = await invoke('last', {page: 68, pageSize: 2});
const overPage = await invoke('over', {page: 69, pageSize: 2});
const allRows = await invoke('all', {page: 1, pageSize: 1000});
const pageSize21 = await invoke('size-21', {page: 1, pageSize: 21});
const completePages = [];
for (let pageNumber = 1; pageNumber <= 7; pageNumber += 1) {
  completePages.push(await invoke(`complete-${pageNumber}`, {page: pageNumber, pageSize: 20}));
}
const pageOnly = await invoke('page-only', {page: 2});
const pageSizeOnly = await invoke('size-only', {pageSize: 2});
const filteredPage1 = await invoke('filter-p1', {page: 1, pageSize: 1, filters: [{columnId: 'property-poc-material-name', op: 'contains', value: '锥'}]});
const filteredPage2 = await invoke('filter-p2', {page: 2, pageSize: 1, filters: [{columnId: 'property-poc-material-name', op: 'contains', value: '锥'}]});
const filteredOver = await invoke('filter-over', {page: 5, pageSize: 1, filters: [{columnId: 'property-poc-material-name', op: 'contains', value: '锥'}]});
const pageZero = await invoke('page-zero', {page: 0, pageSize: 2});
const pageOverMax = await invoke('page-max', {page: 1_000_001, pageSize: 2});
const pageSizeZero = await invoke('size-zero', {page: 1, pageSize: 0});
const pageSizeOver = await invoke('size-over', {page: 1, pageSize: 1001});
const limitWithPage = await invoke('limit-page', {limit: 2, page: 2});
const limitWithPageSize = await invoke('limit-size', {limit: 2, pageSize: 2});
const replay = await call('data-api', 'POST', `/services/${serviceId}/invoke`, {
  requestId: page1RequestId, consumerId: 'acceptance-round7', page: 1, pageSize: 2,
});
const invocations = await getWithRetry(`/services/${serviceId}/invocations?page=1&pageSize=5`);
const numericVersion = await call('data-api', 'POST', '/services', {
  name: `验收-数字版本拒绝-${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'local-ontology', modelVersion: '23.1', typeId: 'object-poc-material', version: 1}, columns: ['objectId'], maxRows: 1},
});
const missingModel = await call('data-api', 'POST', '/services', {
  name: `验收-缺模型拒绝-${Date.now()}`,
  definition: {source: {kind: 'semantic', id: 'missing-model', modelVersion: '1', typeId: 'object-poc-material'}, columns: ['objectId'], maxRows: 1},
});
const after = await getWithRetry('/services');

const rowsOf = response => Array.isArray(response.body?.rows) ? response.body.rows : [];
const idsOf = response => new Set(rowsOf(response).map(row => row.values?.[0]));
const pageInfo = response => response.body?.pagination;
const codeOf = response => response.body?.code;
const messageOf = response => response.body?.message;
const completeIds = new Set(completePages.flatMap(response => [...idsOf(response)]));
const completeRowCount = completePages.reduce((sum, response) => sum + rowsOf(response).length, 0);

const evidence = {
  probedAt: new Date().toISOString(),
  runtimeRevision: '4da5141bae97c5b1bf7d60d43af90befee9d9821',
  serviceList: {status: services.status, names: (services.body?.items ?? []).map(item => item.name)},
  service: {
    firstStatus: serviceDetailFirstStatus,
    status: service.status,
    id: service.body?.id,
    name: service.body?.name,
    published: service.body?.status === 'published',
    revision: service.body?.revision,
    source: service.body?.definition?.source,
    columns: service.body?.definition?.columns ?? [],
    maxRows: service.body?.definition?.maxRows,
  },
  page1: {status: page1.status, rowIds: [...idsOf(page1)], rows: rowsOf(page1), pagination: pageInfo(page1), evidencePagination: page1.body?.invocation?.evidence?.result?.pagination ?? null, headers: page1.headers},
  page2: {status: page2.status, rowIds: [...idsOf(page2)], rows: rowsOf(page2), pagination: pageInfo(page2)},
  lastPage: {status: lastPage.status, rowIds: [...idsOf(lastPage)], pagination: pageInfo(lastPage)},
  overPage: {status: overPage.status, code: codeOf(overPage), message: messageOf(overPage)},
  pageSize1000: {status: allRows.status, code: codeOf(allRows), message: messageOf(allRows)},
  pageSize21: {status: pageSize21.status, code: codeOf(pageSize21), message: messageOf(pageSize21)},
  completePages: {pages: completePages.map(response => ({status: response.status, rowCount: rowsOf(response).length, pagination: pageInfo(response)})), rowCount: completeRowCount, uniqueCount: completeIds.size},
  failedResponses: failedResponses.slice(0, 40),
  pageOnly: {status: pageOnly.status, rowCount: rowsOf(pageOnly).length, pagination: pageInfo(pageOnly)},
  pageSizeOnly: {status: pageSizeOnly.status, rowCount: rowsOf(pageSizeOnly).length, pagination: pageInfo(pageSizeOnly)},
  filteredPage1: {status: filteredPage1.status, rowIds: [...idsOf(filteredPage1)], pagination: pageInfo(filteredPage1)},
  filteredPage2: {status: filteredPage2.status, rowIds: [...idsOf(filteredPage2)], pagination: pageInfo(filteredPage2)},
  filteredOver: {status: filteredOver.status, code: codeOf(filteredOver), message: messageOf(filteredOver)},
  pageZero: {status: pageZero.status, code: codeOf(pageZero), message: messageOf(pageZero)},
  pageOverMax: {status: pageOverMax.status, code: codeOf(pageOverMax), message: messageOf(pageOverMax)},
  pageSizeZero: {status: pageSizeZero.status, code: codeOf(pageSizeZero), message: messageOf(pageSizeZero)},
  pageSizeOver: {status: pageSizeOver.status, code: codeOf(pageSizeOver), message: messageOf(pageSizeOver)},
  limitWithPage: {status: limitWithPage.status, code: codeOf(limitWithPage), message: messageOf(limitWithPage), pagination: pageInfo(limitWithPage), rowCount: rowsOf(limitWithPage).length},
  limitWithPageSize: {status: limitWithPageSize.status, code: codeOf(limitWithPageSize), message: messageOf(limitWithPageSize)},
  replay: {status: replay.status, replayed: replay.body?.replayed, invocationId: replay.body?.invocation?.id, pagination: pageInfo(replay)},
  evidenceFrozenPagination: page1.body?.invocation?.evidence?.result?.pagination ?? null,
  invocations: {status: invocations.status, total: invocations.body?.pagination?.total, statuses: (invocations.body?.items ?? []).slice(0, 5).map(item => item.status)},
  rejectedCreates: {
    numericVersion: {status: numericVersion.status, code: codeOf(numericVersion), message: messageOf(numericVersion)},
    missingModel: {status: missingModel.status, code: codeOf(missingModel), message: messageOf(missingModel)},
  },
  serviceCountBefore: services.body?.items?.length,
  serviceCountAfter: after.body?.items?.length,
  consoleErrors,
  ui: {},
  verdict: {},
};

const page1Ids = idsOf(page1);
const page2Ids = idsOf(page2);
const overlap = [...page1Ids].filter(id => page2Ids.has(id));
const filteredIds = new Set([...idsOf(filteredPage1), ...idsOf(filteredPage2)]);
evidence.verdict = {
  servicePublishedSemantic: service.status === 200 && service.body?.status === 'published' && service.body?.definition?.source?.kind === 'semantic' && service.body?.definition?.source?.modelVersion === '23.1' && service.body?.definition?.source?.typeId === 'object-poc-material',
  page1Shape: page1.status === 200 && rowsOf(page1).length === 2 && pageInfo(page1)?.page === 1 && pageInfo(page1)?.pageSize === 2 && pageInfo(page1)?.total === 135 && pageInfo(page1)?.totalPages === 68,
  page2Shape: page2.status === 200 && rowsOf(page2).length === 2 && pageInfo(page2)?.page === 2 && pageInfo(page2)?.totalPages === 68,
  disjoint: overlap.length === 0 && page1Ids.size === 2 && page2Ids.size === 2,
  allPagesComplete: completePages.every(response => response.status === 200) && completeRowCount === 135 && completeIds.size === 135,
  pageSizeAboveMaxRejected: allRows.status === 422 && codeOf(allRows) === 'SERVICE_PAGE_SIZE_EXCEEDED' && pageSize21.status === 422 && codeOf(pageSize21) === 'SERVICE_PAGE_SIZE_EXCEEDED',
  lastPage: lastPage.status === 200 && rowsOf(lastPage).length === 1 && pageInfo(lastPage)?.page === 68,
  overPage422: overPage.status === 422 && codeOf(overPage) === 'SERVICE_PAGE_OUT_OF_RANGE',
  pageOnlyValid: pageOnly.status === 200 && rowsOf(pageOnly).length === 20 && pageInfo(pageOnly)?.page === 2 && pageInfo(pageOnly)?.pageSize === 20,
  pageSizeOnlyValid: pageSizeOnly.status === 200 && rowsOf(pageSizeOnly).length === 2 && pageInfo(pageSizeOnly)?.page === 1,
  filteredPaging: filteredPage1.status === 200 && filteredPage2.status === 200 && pageInfo(filteredPage1)?.total === 4 && pageInfo(filteredPage2)?.total === 4 && filteredIds.size === 2,
  filteredOver422: filteredOver.status === 422 && codeOf(filteredOver) === 'SERVICE_PAGE_OUT_OF_RANGE',
  pageGuards422: pageZero.status === 422 && pageOverMax.status === 422 && pageSizeZero.status === 422 && pageSizeOver.status === 422,
  limitAndPageSizeRejected: limitWithPageSize.status === 422,
  limitAndPageRejected: limitWithPage.status === 422,
  replayFrozen: replay.status === 200 && replay.body?.replayed === true && pageInfo(replay)?.page === 1 && pageInfo(replay)?.pageSize === 2,
  missingModel404: missingModel.status === 404 && codeOf(missingModel) === 'MODEL_NOT_FOUND',
  numericVersion422: numericVersion.status === 422,
  noServiceCreatedByInvalidRequests: services.body?.items?.length === after.body?.items?.length,
};
const contractMismatches = [];
if (!evidence.verdict.limitAndPageRejected) contractMismatches.push('limit+page accepted although the documented contract says limit is mutually exclusive with page/pageSize');
if (!evidence.verdict.pageSizeAboveMaxRejected) contractMismatches.push('pageSize above the service maxRows (20) is not rejected with SERVICE_PAGE_SIZE_EXCEEDED');
evidence.verdict.contractMismatches = contractMismatches;
evidence.verdict.result = Object.entries(evidence.verdict).filter(([key]) => !['result', 'contractMismatches'].includes(key)).every(([, value]) => value === true)
  ? (contractMismatches.length === 0 ? 'PASS: pagination pages are disjoint, bounded and replay-stable; guards reject invalid windows' : 'PARTIAL: pagination core and guards pass; documented mixed-parameter/page-size contract is not exactly enforced')
  : 'PARTIAL/FAIL: see individual booleans';

// UI: data center -> data service -> open F3 service -> invoke tab with page/pageSize fields.
try {
  await page.goto('http://127.0.0.1:3103/workbench', {waitUntil: 'domcontentloaded', timeout: 60000});
  await page.locator('button[aria-label="数据中心"]').first().waitFor({state: 'visible', timeout: 45000});
  await page.locator('button[aria-label="数据中心"]').first().click({timeout: 20000});
  await page.waitForTimeout(1200);
  await page.getByRole('button', {name: '数据服务', exact: true}).click();
  await page.waitForSelector('[data-testid="data-service-catalog"]', {timeout: 20000});
  await page.waitForTimeout(800);
  const listText = await page.locator('[data-testid="data-service-catalog"]').innerText();
  const viewButton = page.getByRole('button', {name: /查看数据服务/}).filter({hasText: /F3|语义/}).first();
  const genericView = page.getByRole('button', {name: /查看数据服务/}).first();
  if (await viewButton.count()) await viewButton.click(); else await genericView.click();
  await page.waitForTimeout(1000);
  const detail = page.locator('[data-testid="data-service-detail"]');
  const invokeTab = page.getByRole('button', {name: /调用测试/}).first();
  if (await invokeTab.count()) await invokeTab.click();
  await page.waitForTimeout(700);
  const pageInput = page.getByLabel('调用页码');
  const sizeInput = page.getByLabel('调用每页行数');
  const consumer = page.getByLabel('调用消费方');
  if (await consumer.count()) await consumer.selectOption('acceptance-round7').catch(() => {});
  await page.screenshot({path: path.join(here, 'ui-pagination-form.png'), fullPage: false});
  evidence.ui = {
    url: page.url(),
    listText: listText.slice(0, 1500),
    detailVisible: await detail.count(),
    detailText: (await detail.innerText().catch(() => '')).slice(0, 1800),
    pageInputVisible: await pageInput.count(),
    pageSizeInputVisible: await sizeInput.count(),
    pageInputValue: await pageInput.inputValue().catch(() => null),
    pageSizeInputValue: await sizeInput.inputValue().catch(() => null),
    consoleErrors,
  };
  const run = page.getByRole('button', {name: /^调用服务$/}).first();
  if (await run.count()) {
    await run.click();
    await page.waitForTimeout(2500);
    evidence.ui.resultVisible = await page.locator('[data-testid="data-service-invoke-result"]').count();
    evidence.ui.resultText = (await page.locator('[data-testid="data-service-invoke-result"]').innerText().catch(() => '')).slice(0, 1000);
    await page.screenshot({path: path.join(here, 'ui-pagination-result.png'), fullPage: false});
  }
} catch (error) {
  evidence.ui.error = String(error);
  await page.screenshot({path: path.join(here, 'ui-error.png'), fullPage: false}).catch(() => {});
}

if (evidence.verdict.limitAndPageRejected !== true) evidence.verdict.result = 'PARTIAL: limit+page accepted although contract claims mutual exclusion; see booleans';
const out = path.join(here, 'result.json');
fs.writeFileSync(out, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({
  verdict: evidence.verdict, serviceId,
  page1: pageInfo(page1), page2: pageInfo(page2),
  page1Rows: rowsOf(page1).length, page2Rows: rowsOf(page2).length, overlap,
  pageSize1000: {status: allRows.status, code: codeOf(allRows)},
  pageSize21: {status: pageSize21.status, code: codeOf(pageSize21)},
  completePages: {pages: completePages.length, rowCount: completeRowCount, uniqueCount: completeIds.size},
  lastPage: {status: lastPage.status, rows: rowsOf(lastPage).length, pagination: pageInfo(lastPage)},
  overPage: {status: overPage.status, code: codeOf(overPage)},
  pageOnly: {status: pageOnly.status, rows: rowsOf(pageOnly).length, pagination: pageInfo(pageOnly)},
  filtered: {p1: pageInfo(filteredPage1), p2: pageInfo(filteredPage2), over: codeOf(filteredOver)},
  guards: {pageZero: pageZero.status, pageMax: pageOverMax.status, sizeZero: pageSizeZero.status, sizeOver: pageSizeOver.status},
  limitWithPage: {status: limitWithPage.status, code: codeOf(limitWithPage)},
  limitWithPageSize: {status: limitWithPageSize.status},
  replay: {status: replay.status, replayed: replay.body?.replayed, pagination: pageInfo(replay)},
  evidencePagination: evidence.evidenceFrozenPagination,
  ui: evidence.ui,
  consoleErrors: consoleErrors.slice(0, 5),
}, null, 2));
await browser.close();
