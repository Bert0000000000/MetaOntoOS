import { login, makeCaller } from './lib.mjs';
const call = makeCaller((await login()).cookie);
const r = await call('/ontology-kernel-api/models?page=1&pageSize=100');
const ours = (r.body?.items ?? []).filter(m=>m.modelId?.includes('r8x-objrelease'));
console.log(JSON.stringify(ours, null, 1));
for (const m of ours) {
  const d = await call(`/ontology-kernel-api/models/${m.modelId}/versions/${m.version}`);
  const rel = d.body?.definition?.sections?.source?.releases ?? [];
  console.log('detail', m.version, d.status, 'rev', d.body?.revision, 'status', d.body?.status, 'releases', rel.length, JSON.stringify(rel.filter(x=>x.objectId==='object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118').map(x=>({version:x.version,snapshotVersion:x.snapshotVersion,snapshotRevision:x.snapshotRevision,publication:x.publication}))));
}
