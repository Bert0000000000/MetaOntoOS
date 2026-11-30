import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';
const call = makeCaller((await login()).cookie);
const nonce = `r8x-svc-${Date.now().toString(36)}`;
const out = { nonce, chain2: { steps: [] }, chain4: { steps: [] } };
const typeId = 'object-2e18def6-79d7-4457-891b-c91e379fd1f8';
const propertyId = 'property-33acbd1b-96a4-4c2e-bea1-c7e3c6db815f';
const SVC85 = '39f890e0-24a6-47af-b211-3c0bf90be885';
const step = (b, name, r, extra = {}) => { const body = r.body ?? {}; const rec = { name, status: r.status, code: body.code ?? null, ...extra }; b.steps.push(rec); console.log(name, r.status, body.code ?? '', JSON.stringify(extra).slice(0, 300)); return r; };
const view = (r) => ({ status: r.status, code: r.body?.code ?? null, complete: r.body?.complete, total: r.body?.pagination?.total, scanned: r.body?.pagination?.scanned, page: r.body?.pagination?.page, pageSize: r.body?.pagination?.pageSize, rows: (r.body?.rows ?? []).length, first: r.body?.rows?.[0]?.row, last: r.body?.rows?.at(-1)?.row, invocation: { id: r.body?.invocation?.id, status: r.body?.invocation?.status, requestId: r.body?.invocation?.requestId } });

// chain 2: existing published semantic service, 1203-row type, filtered 300
const cons = await call(`/data-api/services/${SVC85}/consumers`);
const consumers = cons.body?.items ?? cons.body?.consumers ?? [];
out.chain2.consumers = { status: cons.status, items: consumers.map(c => ({ id: c.consumerId ?? c.id, status: c.status, quota: c.quotaPerHour, used: c.used ?? c.callsThisHour })) };
const consumerId = consumers.find(c => (c.consumerId ?? c.id) === 'cross7-big-operator' && c.status === 'active') ? 'cross7-big-operator' : consumers.find(c => c.status === 'active')?.consumerId ?? consumers[0]?.consumerId;
out.chain2.consumerId = consumerId;
const invoke = async (label, page, pageSize = 50, requestId = randomUUID()) => {
  const r = await call(`/data-api/services/${SVC85}/invoke`, { method: 'POST', body: { requestId, consumerId, page, pageSize } });
  out.chain2[label] = view(r); if (r.status !== 200) out.chain2[label].body = r.body; console.log('chain2', label, JSON.stringify(out.chain2[label]).slice(0, 300)); return { r, requestId };
};
if (consumerId) {
  const p1 = await invoke('page1', 1);
  const p2 = await invoke('page2', 2);
  const p1b = await invoke('page1Repeat', 1, 50, p1.requestId);
  out.chain2.sameRequestSameInvocation = p1.r.body?.invocation?.id === p1b.r.body?.invocation?.id;
  const rows1 = (p1.r.body?.rows ?? []).map(x => x.row), rows2 = (p2.r.body?.rows ?? []).map(x => x.row);
  out.chain2.assertions = {
    all200: [p1.r.status, p2.r.status, p1b.r.status].every(s => s === 200),
    complete: p1.r.body?.complete === true && p2.r.body?.complete === true && p1b.r.body?.complete === true,
    total300: p1.r.body?.pagination?.total === 300 && p2.r.body?.pagination?.total === 300,
    scanned1203: p1.r.body?.pagination?.scanned === 1203,
    page1Window: rows1.length === 50 && rows1[0] === 1 && rows1[49] === 50,
    page2Window: rows2.length === 50 && rows2[0] === 51 && rows2[49] === 100,
    repeatStable: p1b.r.body?.invocation?.id === p1.r.body?.invocation?.id,
  };
} else out.chain2.blocked = 'no active consumer registered on 39f890e0';

// chain 4: create -> publish -> register -> approve -> invoke -> idempotent replay -> retire -> invoke rejected
const definition = { source: { kind: 'semantic', id: 'local-ontology', modelVersion: 'snapshot-5', typeId }, columns: ['objectId', propertyId], filters: [{ columnId: propertyId, op: 'contains', value: 'TARGET' }], maxRows: 10 };
const created = step(out.chain4, 'create', await call('/data-api/services', { method: 'POST', body: { name: `R8 验证服务 ${nonce}`, definition } }));
const svc = created.body?.service ?? created.body;
out.chain4.serviceId = svc?.id ?? svc?.serviceId;
if (out.chain4.serviceId) {
  const id = out.chain4.serviceId;
  step(out.chain4, 'publish', await call(`/data-api/services/${id}/publish`, { method: 'POST', body: {} }), { id });
  const consumer = `${nonce}-operator`;
  step(out.chain4, 'register', await call(`/data-api/services/${id}/consumers`, { method: 'POST', body: { consumerId: consumer, label: `R8 验证消费方 ${nonce}`, quotaPerHour: 60 } }), { consumer });
  step(out.chain4, 'approve', await call(`/data-api/services/${id}/consumers/${consumer}/approve`, { method: 'POST', body: {} }), { consumer });
  const req = randomUUID();
  const inv = step(out.chain4, 'invoke', await call(`/data-api/services/${id}/invoke`, { method: 'POST', body: { requestId: req, consumerId: consumer, page: 1, pageSize: 5 } }), { req });
  out.chain4.invoke = view(inv);
  const inv2 = step(out.chain4, 'invokeReplay', await call(`/data-api/services/${id}/invoke`, { method: 'POST', body: { requestId: req, consumerId: consumer, page: 1, pageSize: 5 } }), { req });
  out.chain4.replay = { ...view(inv2), sameInvocation: inv.body?.invocation?.id === inv2.body?.invocation?.id };
  step(out.chain4, 'retire', await call(`/data-api/services/${id}/retire`, { method: 'POST', body: {} }), { id });
  const after = step(out.chain4, 'invokeAfterRetire', await call(`/data-api/services/${id}/invoke`, { method: 'POST', body: { requestId: randomUUID(), consumerId: consumer, page: 1, pageSize: 5 } }), { id });
  out.chain4.afterRetire = { status: after.status, code: after.body?.code, message: after.body?.message };
  out.chain4.assertions = {
    created: created.status === 200 && !!out.chain4.serviceId,
    published: out.chain4.steps.find(s => s.name === 'publish')?.status === 200,
    approved: out.chain4.steps.find(s => s.name === 'approve')?.status === 200,
    invoked: inv.status === 200 && (inv.body?.rows ?? []).length > 0,
    replaySameInvocation: inv.body?.invocation?.id === inv2.body?.invocation?.id,
    retired: out.chain4.steps.find(s => s.name === 'retire')?.status === 200,
    invokeRejectedAfterRetire: after.status === 409 || after.status === 403,
  };
}
console.log('assertions2', JSON.stringify(out.chain2.assertions), 'assertions4', JSON.stringify(out.chain4.assertions));
save('probe-services.json', out);
console.log('saved service', out.chain4.serviceId);
