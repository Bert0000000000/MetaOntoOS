import { login, makeCaller } from './lib.mjs';
const call = makeCaller((await login()).cookie);
for (const [m,v] of [['local-ontology','snapshot-5'],['local-ontology','snapshot-6'],['r8x-objrelease-mx2piedz','1.0'],['r8x-objrelease-mx2piedz','0.9']]) {
  const r = await call(`/ontology-kernel-api/models/${m}/versions/${v}`);
  const d = r.body?.definition;
  const releases = d?.sections?.source?.releases ?? [];
  console.log(m, v, r.status, 'rev', r.body?.revision, 'status', r.body?.status, 'digest', r.body?.digest?.slice(0,12), 'releases', releases.length, releases.filter(x=>x.objectId==='object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118').map(x=>({version:x.version,snapshotVersion:x.snapshotVersion,snapshotRevision:x.snapshotRevision})));
}
const ops = await call('/ontology-kernel-api/models?page=1&pageSize=50');
const ours = (ops.body?.items ?? ops.body?.models ?? ops.body?.data ?? []).filter(m=>m.modelId?.includes('r8x-objrelease'));
console.log('list keys', Object.keys(ops.body??{}), 'ours', JSON.stringify(ours).slice(0,800));
