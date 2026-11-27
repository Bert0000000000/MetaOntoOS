import fs from 'node:fs';
const BASE='http://127.0.0.1:3104', WEB='http://127.0.0.1:3103';
const cfg=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const token=cfg.apiToken; const out=[]; const log=[];
const login=await fetch(WEB+'/metaontoos-platform/auth/dev-login',{redirect:'manual'});
const cookie=(login.headers.getSetCookie?.()[0]??login.headers.get('set-cookie')??'').split(';')[0];
async function call(id,method,path,{body,origin=WEB,base=BASE}={}){
  const headers={Accept:'application/json',Authorization:`Bearer ${token}`,Cookie:cookie};
  if(origin)headers.Origin=origin;
  if(body!==undefined)headers['Content-Type']='application/json';
  const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
  const t=await r.text();
  out.push({id,method,path,status:r.status,apiVersion:r.headers.get('x-metaontoos-api-version'),body:t.slice(0,800)});
  log.push(`${id} -> ${r.status} ${t.slice(0,240)}`);
}
for(let i=1;i<=4;i++){await call('catalog.retry'+i,'GET','/api/data/semantic/catalog'); await new Promise(r=>setTimeout(r,1200));}
await call('evaluate.allow','POST','/api/shared/evaluate',{body:{subjectId:'local-operator',resourceId:'shared',action:'read',ownerId:'local-operator'}});
await call('evaluate.deny-session','POST','/api/shared/evaluate',{body:{subjectId:'local-operator',resourceId:'data',action:'read',sessionAgeMinutes:100000}});
await call('evaluate.deny-resource','POST','/api/shared/evaluate',{body:{subjectId:'local-operator',resourceId:'no-such-resource',action:'read'}});
await call('evaluate.deny-subject','POST','/api/shared/evaluate',{body:{subjectId:'no-such-subject',resourceId:'shared',action:'read'}});
await call('credential.allow-shared','POST','/api/shared/credentials/check',{body:{id:'223313eb-0f67-4b9e-88eb-ba07e6eee14c',subjectId:'local-operator',resourceId:'shared'}});
await call('credential.deny-data','POST','/api/shared/credentials/check',{body:{id:'223313eb-0f67-4b9e-88eb-ba07e6eee14c',subjectId:'local-operator',resourceId:'data'}});
await call('kernel.active.before','GET','/api/ontology/kernel/models/active');
await call('publish.wrong-revision','POST','/api/ontology/kernel/commands',{body:{operationId:'audit-publish-wrong-rev-20261126b',expectedRevision:0,kind:'publishModel',payload:{modelId:'local-ontology',version:'auto-23'}}});
await call('publish.missing-model','POST','/api/ontology/kernel/commands',{body:{operationId:'audit-publish-missing-20261126b',expectedRevision:0,kind:'publishModel',payload:{modelId:'audit-definitely-missing',version:'0.0.0'}}});
await call('kernel.active.after','GET','/api/ontology/kernel/models/active');
await call('save.invalid-kind','POST','/api/ontology/kernel/commands',{body:{operationId:'audit-invalid-kind',expectedRevision:0,kind:'deleteModel',payload:{}}});
fs.writeFileSync('probe3-result.json',JSON.stringify({at:new Date().toISOString(),out,log},null,2));
console.log(log.join('\n'));
