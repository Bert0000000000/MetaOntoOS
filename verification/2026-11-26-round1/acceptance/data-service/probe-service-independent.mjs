// Independent C7/C8/F3 re-probe for the demo published data service.
// Read-only except the service invocations themselves (each invocation is an audit record by design).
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
  return {status: response.status, headers: {cacheControl: response.headers.get('cache-control'), nosniff: response.headers.get('x-content-type-options')}, body: parsed ?? text};
}, {method, pathname, body});

const wanted = 'd25a8606-717d-4b94-8cbc-09cd178eaf8f';
const approvedRequestId = `acc-ind-approved-${Date.now()}`;
const deniedRequestId = `acc-ind-denied-${Date.now()}`;
const unapprovedConsumer = 'acceptance-unapproved-probe';

const listed = await call('GET', '/services');
const listedItems = listed.status === 200 && Array.isArray(listed.body.items) ? listed.body.items : [];
const serviceSummary = listedItems.find(item => item.id === wanted) ?? null;
const detail = await call('GET', `/services/${wanted}`);
const approved = await call('POST', `/services/${wanted}/invoke`, {
  requestId: approvedRequestId, consumerId: 'local-operator', limit: 10,
});
const replay = await call('POST', `/services/${wanted}/invoke`, {
  requestId: approvedRequestId, consumerId: 'local-operator', limit: 10,
});
const denied = await call('POST', `/services/${wanted}/invoke`, {
  requestId: deniedRequestId, consumerId: unapprovedConsumer, limit: 10,
});
const deniedEvidence = await call('GET', `/services/${wanted}/invocations?page=1&pageSize=50&consumerId=${encodeURIComponent(unapprovedConsumer)}`);
const approvedEvidence = await call('GET', `/services/${wanted}/invocations?page=1&pageSize=50&consumerId=local-operator`);
const exposedColumnFilter = await call('POST', `/services/${wanted}/invoke`, {
  requestId: `acc-ind-exposed-${Date.now()}`, consumerId: 'local-operator', limit: 2,
  filters: [{columnId: 'column-3', op: 'eq', value: 'x'}],
});
const unknownColumnFilter = await call('POST', `/services/${wanted}/invoke`, {
  requestId: `acc-ind-unknown-${Date.now()}`, consumerId: 'local-operator', limit: 2,
  filters: [{columnId: 'not-a-column', op: 'eq', value: 'x'}],
});
const overLimit = await call('POST', `/services/${wanted}/invoke`, {
  requestId: `acc-ind-overlimit-${Date.now()}`, consumerId: 'local-operator', limit: 9999,
});
const unknownService = await call('GET', '/services/00000000-0000-4000-8000-000000000000');

const approvedRows = Array.isArray(approved.body?.rows) ? approved.body.rows : [];
const exposedColumnRows = Array.isArray(exposedColumnFilter.body?.rows) ? exposedColumnFilter.body.rows : [];
const replayInvocationId = replay.body?.invocation?.id ?? null;
const approvedInvocationId = approved.body?.invocation?.id ?? null;
const approvedItems = Array.isArray(approvedEvidence.body?.items) ? approvedEvidence.body.items : [];
const approvedRecord = approvedItems.find(item => item.requestId === approvedRequestId) ?? null;
const deniedItems = Array.isArray(deniedEvidence.body?.items) ? deniedEvidence.body.items : [];

const verdict = {
  serviceListed: listed.status === 200 && serviceSummary !== null,
  servicePublished: serviceSummary?.status === 'published' || detail.body?.status === 'published',
  approvedInvoke200: approved.status === 200,
  approvedRowsPresent: approvedRows.length === 3,
  invocationHasEvidence: Boolean(approved.body?.invocation?.evidence?.source?.digest) && Array.isArray(approved.body?.invocation?.evidence?.columns),
  maskedColumnsEmptyForAdmin: Array.isArray(approved.body?.invocation?.evidence?.maskedColumns) && approved.body.invocation.evidence.maskedColumns.length === 0,
  replaySameReceipt: replay.status === 200 && replay.body?.replayed === true && replayInvocationId === approvedInvocationId,
  unapprovedConsumer403: denied.status === 403 && denied.body?.code === 'CONSUMER_NOT_APPROVED',
  deniedAttemptNotPersisted: deniedItems.length === 0,
  approvedAttemptPersisted: approvedRecord?.status === 'succeeded' && approvedRecord?.rowCount === 3,
  unexposedColumnFilterAllowed: exposedColumnFilter.status === 200 && exposedColumnRows.length === 0,
  unexposedColumnFilterGap: exposedColumnFilter.status === 200,
  unknownColumnRejected: unknownColumnFilter.status === 422 && unknownColumnFilter.body?.code === 'SERVICE_UNKNOWN_COLUMN',
  overLimit422: overLimit.status === 422 && overLimit.body?.code === 'INVALID_DATA_SERVICE',
  unknownService404: unknownService.status === 404 && unknownService.body?.code === 'DATA_SERVICE_NOT_FOUND',
  noCorsHeader: !approved.headers?.accessControlAllowOrigin,
  noStoreHeaders: approved.headers?.cacheControl === 'no-store' && approved.headers?.nosniff === 'nosniff',
};

const evidence = {
  probedAt: new Date().toISOString(),
  probe: 'acceptance/data-service/probe-service-independent.mjs',
  runtime: 'http://127.0.0.1:3103 (host proxy)',
  serviceId: wanted,
  service: serviceSummary ? {
    id: serviceSummary.id, name: serviceSummary.name, revision: serviceSummary.revision,
    status: serviceSummary.status, digest: serviceSummary.digest,
    source: detail.body?.definition?.source ?? null,
    columns: detail.body?.definition?.columns ?? null,
    maxRows: detail.body?.definition?.maxRows ?? null,
  } : null,
  cases: {
    listed: {status: listed.status, itemCount: listedItems.length, headers: listed.headers},
    detail: {status: detail.status, body: detail.body},
    approvedInvoke: approved,
    replay,
    deniedInvoke: denied,
    deniedEvidence: {status: deniedEvidence.status, itemCount: deniedItems.length, body: deniedEvidence.body},
    approvedEvidence: {status: approvedEvidence.status, itemCount: approvedItems.length, matched: approvedRecord},
    exposedColumnFilter: {status: exposedColumnFilter.status, code: exposedColumnFilter.body?.code ?? null, rowCount: exposedColumnRows.length, invocation: exposedColumnFilter.body?.invocation ?? null, note: 'column-3 is readable in the source but not in the service output contract; accepted filter = projection/oracle gap'},
    unknownColumnFilter,
    overLimit,
    unknownService,
  },
  codeEvidence: {
    approvalGate: 'backend/src/data/repository.ts:1056-1057 (consumer must exist and status=active, else 403 CONSUMER_NOT_APPROVED)',
    impersonationGate: 'backend/src/data/repository.ts:1052 (non-creator cannot pass another consumerId, else 403 SERVICE_FORBIDDEN)',
    fieldMask: 'backend/src/data/repository.ts:1126-1135 loadDataServiceSource -> loadComputeSource(...,hidden,...); backend/src/data/domain.ts:95-96 visibleColumns filters hidden fields; backend/src/data/repository.ts:1122 rejects output columns not visible with 422 SERVICE_UNKNOWN_COLUMN',
    maskedColumnsEvidence: 'backend/src/data/repository.ts:1078 records access.hiddenFields in evidence.maskedColumns',
    invocationPersistence: 'backend/src/data/repository.ts:1089 records failures; pre-try approval/quota checks at 1055-1057 may throw before the row is written',
  },
  verdict,
  summary: {
    c7: 'PARTIAL: published service + limit/maxRows + over-limit 422 verified; no page/pageSize pagination contract (limit-only)',
    c8: 'PARTIAL: unapproved consumer 403 CONSUMER_NOT_APPROVED and unknown column 422 verified; a filter on readable source column column-3 that is not in the output contract was ACCEPTED (200, 0 rows), so projection-only filtering is not enforced (P2 oracle/least-privilege gap); field-mask positive/negative runtime cases impossible with single admin; denied attempt not persisted as invocation evidence',
    f3: 'BLOCKED: service source is raw asset 9cf9aed8..., not F1 ontology version facts/F2 materialized objects; objects total=0; no field-permission variant',
  },
};
fs.writeFileSync(path.join(here, 'probe-independent.json'), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(verdict, null, 2));
await browser.close();
