import { login, makeCaller } from './lib.mjs';
const call = makeCaller((await login()).cookie);
for (let page=1; page<=4; page++) {
  const r = await call(`/ontology-kernel-api/models?page=${page}&pageSize=50`);
  const b = r.body ?? {};
  const items = b.items ?? [];
  const ours = items.filter(m=>m.modelId?.includes('r8x-objrelease'));
  console.log('page', page, r.status, 'items', items.length, 'total', b.pagination?.total ?? b.total, 'ours', ours.map(o=>`${o.modelId}@${o.version}`));
}
const d = await call('/ontology-kernel-api/models/r8x-objrelease-mx2piedz/versions/snapshot-1');
console.log('snapshot-1', d.status, d.body?.code, 'rev', d.body?.revision, 'status', d.body?.status, 'releases', d.body?.definition?.sections?.source?.releases?.length);
console.log(JSON.stringify(d.body?.definition?.sections?.source?.releases ?? []).slice(0,800));
