// Round5 #100: 429 Retry-After — import parser saturation and service consumer quota.
import { randomUUID } from 'node:crypto';
import { login, makeCaller, save, slim, uniq } from './lib.mjs';

const out = { generatedAt: new Date().toISOString(), issue: '#100', steps: {}, asserts: {}, result: 'fail' };
const { cookie } = await login();
const call = makeCaller(cookie);
const step = (k, r, extra = {}) => { out.steps[k] = slim(r, extra); return out.steps[k]; };
const stamp = Date.now().toString(36);

// A. import parser saturation: 8 concurrent POSTs sharing one requestId.
const csv = ['设备编码,设备名称,设备类别,运行状态', `R5C-X001,r5c-并发空压机-${stamp},动力设备,运行`, `R5C-X002,r5c-并发输送机-${stamp},输送设备,运行`].join('\n');
const requestId = randomUUID();
const files = [{ name: `r5c-并发导入-${stamp}.csv`, base64: Buffer.from('\ufeff' + csv, 'utf8').toString('base64') }];
const t0 = Date.now();
const rs = await Promise.all(Array.from({ length: 8 }, () => call('/data-api/integration/imports', { method: 'POST', body: { requestId, files } })));
out.import = {
  requestId, elapsedMs: Date.now() - t0,
  statuses: rs.map(r => r.status),
  responses: rs.map(r => ({ status: r.status, retryAfter: r.headers?.['retry-after'] ?? null, code: r.body?.code ?? null, message: r.body?.message ?? null, assetIds: r.body?.assetIds ?? null })),
};
const ok200 = rs.filter(r => r.status === 200);
const busy429 = rs.filter(r => r.status === 429);
out.asserts.importExactlyTwoSucceed = ok200.length === 2;
out.asserts.importRestBusy = busy429.length === 6 && rs.every(r => r.status === 200 || r.status === 429);
out.asserts.importBusyCode = busy429.every(r => r.body?.code === 'PARSER_BUSY');
out.asserts.importBusyRetryAfter2 = busy429.length > 0 && busy429.every(r => String(r.headers?.['retry-after'] ?? '') === '2');
out.asserts.importNoRetryAfterOn200 = ok200.every(r => !r.headers?.['retry-after']);
out.asserts.importAssetCreated = ok200.length > 0 && ok200.every(r => typeof r.body?.assetId === 'string' || (Array.isArray(r.body?.assetIds) && r.body.assetIds.length > 0));

// B. honour Retry-After: wait 2.2 s, retry once sequentially.
await new Promise(res => setTimeout(res, 2200));
const retry = await call('/data-api/integration/imports', { method: 'POST', body: { requestId: randomUUID(), files } });
step('import.after-retry-after', retry, { assetId: retry.body?.assetId ?? null, assetIds: retry.body?.assetIds ?? null });
out.asserts.importRetrySucceeds = retry.status === 200;

// C. service consumer quota: create a copy of the published F5 semantic service, quota 1/hour.
const list = await call('/data-api/services');
const f5 = (list.body?.items ?? []).find(s => s.id === '68fdbe31-4a63-4f66-9d4d-79e2b1ec3ae5') ?? (list.body?.items ?? []).find(s => s.name?.includes('F5 语义成品'));
out.serviceSource = f5 ? { id: f5.id, name: f5.name, status: f5.status, definition: f5.definition } : null;
out.asserts.serviceSourceFound = Boolean(f5?.definition?.source?.typeId);
if (f5?.definition) {
  const definition = JSON.parse(JSON.stringify(f5.definition));
  const name = `r5c-配额验收服务-${stamp}`;
  const created = await call('/data-api/services', { method: 'POST', body: { name, definition } });
  const sid = created.body?.id;
  step('service.create', created, { id: sid, name });
  out.asserts.serviceCreated = created.status === 200 && typeof sid === 'string';
  if (sid) {
    out.serviceId = sid;
    const pub = await call(`/data-api/services/${sid}/publish`, { method: 'POST', body: {} });
    step('service.publish', pub, { status: pub.body?.status ?? null });
    out.asserts.servicePublished = pub.status === 200;

    const consumer = uniq(`r5c-consumer-${stamp}`);
    out.consumer = consumer;
    const reg = await call(`/data-api/services/${sid}/consumers`, { method: 'POST', body: { consumerId: consumer, label: 'r5c 配额验收消费方', quotaPerHour: 1 } });
    step('consumer.register', reg, { status: reg.body?.status ?? null, quotaPerHour: reg.body?.quotaPerHour ?? null });
    const approve = await call(`/data-api/services/${sid}/consumers/${encodeURIComponent(consumer)}/approve`, { method: 'POST', body: {} });
    step('consumer.approve', approve, { status: approve.body?.status ?? null });
    out.asserts.consumerApproved = approve.status === 200 && approve.body?.status === 'active';

    const inv1 = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: uniq(`r5c-quota-1-${stamp}`), consumerId: consumer, page: 1, pageSize: 5 } });
    step('invoke.first', inv1, { invocationId: inv1.body?.invocation?.id ?? null, statusValue: inv1.body?.invocation?.status ?? null, rowCount: inv1.body?.invocation?.rowCount ?? null });
    out.asserts.invokeFirst200 = inv1.status === 200;

    const inv2 = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: uniq(`r5c-quota-2-${stamp}`), consumerId: consumer, page: 1, pageSize: 5 } });
    step('invoke.quota-exhausted', inv2);
    out.quota429 = { status: inv2.status, code: inv2.body?.code ?? null, message: inv2.body?.message ?? null, retryAfter: inv2.headers?.['retry-after'] ?? null };
    out.asserts.quota429 = inv2.status === 429 && inv2.body?.code === 'QUOTA_EXCEEDED';
    out.asserts.quotaRetryAfter3600 = String(inv2.headers?.['retry-after'] ?? '') === '3600';

    const invs = await call(`/data-api/services/${sid}/invocations?page=1&pageSize=20`);
    step('invocations.list', invs, { total: Array.isArray(invs.body?.items) ? invs.body.items.length : null, items: (invs.body?.items ?? []).map(i => ({ status: i.status, errorCode: i.errorCode ?? null, requestId: i.requestId })) });
    const retire = await call(`/data-api/services/${sid}/retire`, { method: 'POST', body: {} });
    step('service.retire', retire, { status: retire.body?.status ?? null });
    out.asserts.serviceRetired = retire.status === 200;
  }
}

out.result = Object.entries(out.asserts).filter(([k]) => k !== 'serviceSourceFound').every(([, v]) => v === true) ? 'pass' : 'fail';
save('probe-100-quota-import.json', out);
console.log(JSON.stringify({ result: out.result, asserts: out.asserts, import: { statuses: out.import.statuses, responses: out.import.responses.map(r => ({ s: r.status, ra: r.retryAfter, code: r.code })) }, quota: out.quota429, service: out.serviceId }, null, 1).slice(0, 2600));
