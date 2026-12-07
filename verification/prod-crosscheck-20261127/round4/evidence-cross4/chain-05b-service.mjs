// E2E chain step 3b: service idempotent replay, quotas, filters, pagination on the mapped objects.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { login, makeCaller, save, slim, brief, EVID } from './lib.mjs';

const map = JSON.parse(readFileSync(join(EVID, 'chain-03-mapping.json'), 'utf8'));
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const consumer = `r4c-consumer-b-${stamp}`;
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { consumer, steps: [] };
const log = (label, r, extra = {}) => {
  const item = { label, ...slim(r, extra) };
  out.steps.push(item);
  console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 300));
  return item;
};
const definition = {
  source: { kind: 'semantic', id: 'local-ontology', modelVersion: map.model.version, typeId: map.target.id },
  columns: ['objectId', 'revision', ...map.target.properties.map(p => p.id)],
  filters: [], maxRows: 50,
  description: 'r4c 幂等/配额验收服务',
};
const created = await call('/data-api/services', { method: 'POST', body: { name: `r4c-幂等服务-${stamp}`, definition } });
log('service.create', created, { id: created.body?.id });
const sid = created.body?.id;
if (sid) {
  log('service.publish', await call(`/data-api/services/${sid}/publish`, { method: 'POST', body: {} }));
  const reg = await call(`/data-api/services/${sid}/consumers`, { method: 'POST', body: { consumerId: consumer, label: 'r4c 幂等消费方', quotaPerHour: 3 } });
  log('consumer.register', reg, { statusValue: reg.body?.status });
  log('consumer.approve', await call(`/data-api/services/${sid}/consumers/${encodeURIComponent(consumer)}/approve`, { method: 'POST', body: {} }));
  const req = `r4c-idem-${stamp}`;
  const first = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: req, consumerId: consumer, limit: 10, page: 1, pageSize: 10 } });
  log('invoke.first', first, { invocationStatus: first.body?.invocation?.status, rowCount: first.body?.invocation?.rowCount, rows: first.body?.invocation?.result?.rows?.length });
  out.first = first.body?.invocation;
  const replay = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: req, consumerId: consumer } });
  log('invoke.replay', replay, { invocationId: replay.body?.invocation?.id, rowCount: replay.body?.invocation?.rowCount, reused: replay.body?.invocation?.id === first.body?.invocation?.id });
  const conflict = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: req, consumerId: consumer, limit: 5 } });
  log('invoke.replay.diffInput', conflict);
  const filtered = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-filter-${stamp}`, consumerId: consumer, filters: [{ columnId: 'property-excel-demo-workshop-1015-code', op: 'eq', value: 'R4C-E002' }] } });
  log('invoke.filter.eq', filtered, { rowCount: filtered.body?.invocation?.rowCount, rows: filtered.body?.invocation?.result?.rows });
  const empty = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-filter-empty-${stamp}`, consumerId: consumer, filters: [{ columnId: 'property-excel-demo-workshop-1015-code', op: 'eq', value: 'R4C-NOPE' }] } });
  log('invoke.filter.empty', empty, { rowCount: empty.body?.invocation?.rowCount });
  const paged = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-page-${stamp}`, consumerId: consumer, page: 2, pageSize: 1 } });
  log('invoke.page2', paged, { rows: paged.body?.invocation?.result?.rows?.length, pagination: paged.body?.invocation?.result?.pagination ?? paged.body?.invocation?.pagination });
  const unknownCol = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-uc-${stamp}`, consumerId: consumer, filters: [{ columnId: 'nope', op: 'eq', value: 'x' }] } });
  log('invoke.unknownColumn', unknownCol);
  const badOp = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-bo-${stamp}`, consumerId: consumer, filters: [{ columnId: 'property-excel-demo-workshop-1015-code', op: 'like', value: 'R4C' }] } });
  log('invoke.badOp', badOp);
  // quota: quotaPerHour=3, already 3 successful invocations (first, filter, empty); next must be 429 + Retry-After.
  const quota = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-quota-${stamp}`, consumerId: consumer } });
  log('invoke.quota', quota, { retryAfter: quota.headers?.['retry-after'] });
  out.quotaHeaders = quota.headers;
  log('invocations.list', await call(`/data-api/services/${sid}/invocations?page=1&pageSize=20`), { total: 0 });
  log('service.retire', await call(`/data-api/services/${sid}/retire`, { method: 'POST', body: {} }));
}
save('chain-05b-service.json', out);
console.log('saved chain-05b-service.json');
