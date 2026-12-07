// E2E chain step 3: semantic data service over the mapped object type — create, publish, consume, retire.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { login, makeCaller, save, slim, brief, EVID } from './lib.mjs';

const map = JSON.parse(readFileSync(join(EVID, 'chain-03-mapping.json'), 'utf8'));
const typeId = map.target.id;
const version = map.model.version;
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const consumer = `r4c-consumer-${stamp}`;
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { typeId, version, consumer, steps: [] };
const log = (label, r, extra = {}) => {
  const item = { label, ...slim(r, extra) };
  out.steps.push(item);
  console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 260));
  return item;
};

const before = await call('/data-api/services');
log('services.before', before, { count: before.body?.items?.length });
const definition = {
  source: { kind: 'semantic', id: 'local-ontology', modelVersion: version, typeId },
  columns: ['objectId', 'revision', ...map.target.properties.map(p => p.id)],
  filters: [],
  maxRows: 50,
  description: 'r4c 端到端链路验收：资产导入→字段映射→语义对象只读服务，无 SQL、无直连 Cypher。',
};
const created = await call('/data-api/services', { method: 'POST', body: { name: `r4c-语义映射服务-${stamp}`, definition } });
log('service.create', created, { id: created.body?.id, revision: created.body?.revision, status: created.body?.status });
out.service = { id: created.body?.id, name: created.body?.name, revision: created.body?.revision };
const sid = created.body?.id;
if (sid) {
  log('service.publish', await call(`/data-api/services/${sid}/publish`, { method: 'POST', body: {} }));
  const inv1 = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-invoke-${stamp}-1`, limit: 10 } });
  log('service.invoke.public', inv1, { rowCount: inv1.body?.evidence?.rowCount ?? inv1.body?.rowCount, rows: inv1.body?.result?.rows?.length });
  out.invokePublic = { status: inv1.status, rowCount: inv1.body?.evidence?.rowCount ?? inv1.body?.rowCount, rows: inv1.body?.result?.rows };
  const reg = await call(`/data-api/services/${sid}/consumers`, { method: 'POST', body: { consumerId: consumer, label: 'r4c 验收消费方', quotaPerHour: 100 } });
  log('consumer.register', reg, { statusValue: reg.body?.status, consumerId: reg.body?.consumerId });
  const invPre = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-invoke-${stamp}-pre`, consumerId: consumer, limit: 10 } });
  log('service.invoke.consumer.pending', invPre);
  const approve = await call(`/data-api/services/${sid}/consumers/${encodeURIComponent(consumer)}/approve`, { method: 'POST', body: {} });
  log('consumer.approve', approve, { statusValue: approve.body?.status });
  const inv2 = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-invoke-${stamp}-2`, consumerId: consumer, limit: 10 } });
  log('service.invoke.consumer.approved', inv2, { rowCount: inv2.body?.evidence?.rowCount ?? inv2.body?.rowCount });
  out.invokeApproved = { status: inv2.status, rowCount: inv2.body?.evidence?.rowCount ?? inv2.body?.rowCount, evidence: inv2.body?.evidence };
  const invReplay = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: `r4c-invoke-${stamp}-1`, limit: 10 } });
  log('service.invoke.replay', invReplay, { sameRowCount: (invReplay.body?.evidence?.rowCount ?? invReplay.body?.rowCount) === (inv1.body?.evidence?.rowCount ?? inv1.body?.rowCount) });
  log('service.invocations', await call(`/data-api/services/${sid}/invocations?page=1&pageSize=20`));
  const inv3 = await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: 'r4c-invoke-filter', filters: [{ columnId: 'no-such-column', op: 'eq', value: 'x' }] } });
  log('service.invoke.unknownColumn', inv3);
  log('service.invoke.missingRequestId', await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { limit: 5 } }));
  log('service.invoke.extraParam', await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: 'r4c-extra', nope: 1 } }));
  log('service.get.errorMethod', await call(`/data-api/services/${sid}/invoke`));
  log('service.retire', await call(`/data-api/services/${sid}/retire`, { method: 'POST', body: {} }));
  log('service.invoke.afterRetire', await call(`/data-api/services/${sid}/invoke`, { method: 'POST', body: { requestId: 'r4c-after-retire' } }));
}
log('service.invoke.unknownId', await call('/data-api/services/00000000-0000-4000-8000-000000000000/invoke', { method: 'POST', body: { requestId: 'r4c-unknown' } }));
log('services.queryParam', await call('/data-api/services?x=1'));
log('services.create.badDefinition', await call('/data-api/services', { method: 'POST', body: { name: 'r4c-bad', definition: { source: { kind: 'semantic', id: 'local-ontology', modelVersion: version, typeId }, columns: [], filters: [], maxRows: 5, description: 'bad' } } }));
log('services.create.unknownType', await call('/data-api/services', { method: 'POST', body: { name: 'r4c-bad2', definition: { ...definition, source: { ...definition.source, typeId: 'no-such-type' } } } }));
const after = await call('/data-api/services');
log('services.after', after, { count: after.body?.items?.length });
if (sid) out.serviceAfter = (after.body?.items ?? []).find(s => s.id === sid);
save('chain-05-service.json', out);
console.log('saved chain-05-service.json');
