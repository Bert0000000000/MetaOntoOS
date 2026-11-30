import { login, makeCaller, save } from './lib.mjs';
const s = await login(); const call = makeCaller(s.cookie);
const r = await call('/ontology-api/objects/query',{method:'POST',body:{request:{objectId:'partner',mode:'published',pageSize:10}}});
console.log('status',r.status,'keys',Object.keys(r.body||{}));
console.log(JSON.stringify({total:r.body?.total,metadata:r.body?.metadata,pagination:r.body?.pagination,items0:r.body?.items?.[0],model:r.body?.model,releases:r.body?.releases},null,1).slice(0,3500));
save('probe-partner.json',{status:r.status,body:r.body});
for (const [id,modelId,version] of [['localinit','%E6%9C%AC%E5%9C%B0%E5%88%9D%E5%A7%8B%E5%8C%96%E9%AA%8C%E6%94%B6_20261026','1'],['r6f1','acceptance-r6-f1-20261126000349','1']]) {
  const d = await call(`/ontology-kernel-api/models/${modelId}/versions/${version}`);
  console.log(id,d.status,'keys',Object.keys(d.body||{}));
  save(`model-${id}.json`,{status:d.status,body:d.body});
  if(d.status===200) console.log(id, JSON.stringify({record:{revision:d.body.revision,status:d.body.status},definition:{modelId:d.body.definition?.modelId,version:d.body.definition?.version,types:(d.body.definition?.objectTypes||[]).map(t=>[t.id,(t.properties||[]).map(p=>p.id)]),relations:(d.body.definition?.relationTypes||[]).map(t=>t.id),sections:Object.keys(d.body.definition?.sections||{}),sourceKeys:Object.keys(d.body.definition?.sections?.source||{}),releases:(d.body.definition?.sections?.source?.releases||[]).length}}).slice(0,2000));
}
