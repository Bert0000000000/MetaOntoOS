import { login, makeCaller, save } from './lib.mjs';
const s=await login(); const call=makeCaller(s.cookie);
const m=await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-5');
console.log('model',m.status,m.bytes);
const d=m.body?.definition;
const partner=(d?.objectTypes||[]).find(t=>t.id==='partner');
console.log('partner',JSON.stringify(partner,null,1));
save('model-snapshot5-compact.json',{status:m.status,record:{revision:m.body?.revision,status:m.body?.status,digest:m.body?.digest},definition:{modelId:d?.modelId,version:d?.version,partner,sectionsKeys:Object.keys(d?.sections||{}),sourceKeys:Object.keys(d?.sections?.source||{}),releases:(d?.sections?.source?.releases||[]).length,releaseList:(d?.sections?.source?.releases||[]).map(r=>({objectId:r.objectId,version:r.version,snapshotVersion:r.snapshotVersion}))}});
