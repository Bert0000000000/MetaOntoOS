import { login, makeCaller, save } from './lib.mjs';
const s=await login(); const call=makeCaller(s.cookie);
for (const id of ['091bc4da-200a-461b-b9ac-6728d8dcd2f1','0b7b1b4b-553f-4b2c-9931-ab64a34bd134']) {
  const r=await call(`/application-api/proposals/${id}`);
  const p=r.body?.proposal;
  console.log('proposal',id,r.status,JSON.stringify({status:p?.status,request:p?.request,pins:p?.pins,result:p?.result,compensation:p?.compensation,eligibility:r.body?.eligibility}).slice(0,4000));
  save(`proposal-${id}.json`,{status:r.status,body:r.body});
}
const m=await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-5');
const sem=(m.body?.definition?.sections?.source?.semantics?.items||[]).filter(i=>JSON.stringify(i).includes('partner')||JSON.stringify(i).toLowerCase().includes('status'));
console.log('semantic candidates',sem.length,JSON.stringify(sem).slice(0,4000));
save('model-semantics-partner.json',{items:sem});
