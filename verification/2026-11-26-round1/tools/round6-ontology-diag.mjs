// Round 6 ontology diagnostics — inspect kernel read failures seen in the A1 walk.
import {readAccount,launch,netLog,login,hostGet,catalogGet} from './round6-ontology-lib.mjs';

const account=await readAccount();
const {browser,page}=await launch();
const net=netLog(page);
try{
 await login(page,account);
 const cases=['/models?page=1&pageSize=50','/models?page=1&pageSize=200','/models/acceptance-r6-a1-20261125234631/versions/1','/models/acceptance-r6-a1-20261125234631/versions/1?revision=1','/models/acceptance-r6-a1-20261125234631/versions/1?revision=0'];
 const results={};
 for(const path of cases){
  const r=await hostGet(page,'/metaontoos-platform/ontology-kernel-api'+path);
  results[path]={status:r.status,body:(r.body||'').slice(0,1500),modelCount:Array.isArray(r.json?.items)?r.json.items.length:undefined,models:Array.isArray(r.json?.items)?r.json.items.map(i=>`${i.modelId}@${i.version}:${i.status}`):undefined};
 }
 const catalog=await catalogGet(page);
 results.catalogStatus=catalog.status;
 console.log(JSON.stringify(results,null,2));
 console.log('NET '+JSON.stringify(net.filter(n=>n.url.includes('ontology-kernel-api')),null,2));
}finally{await browser.close();}
