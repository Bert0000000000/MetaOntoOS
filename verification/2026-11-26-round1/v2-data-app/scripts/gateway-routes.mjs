import {readFile,writeFile} from 'node:fs/promises';
const dir='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app';
const jar=await readFile(dir+'/cookies.txt','utf8');
const line=jar.split(/\r?\n/).find(l=>l.includes('metaontoos_session'));
const cookie='metaontoos_session='+line.trim().split(/\s+/).pop();
const acct='0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const base='http://127.0.0.1:3103';
const reqs=[
 ['GET','/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=5'],
 ['GET','/metaontoos-platform/ontology-kernel-api/status'],
 ['GET','/metaontoos-platform/semantic-data-api/status'],
 ['GET','/metaontoos-platform/semantic-data-api/catalog'],
 ['GET','/metaontoos-platform/data-api/assets?page=1&pageSize=1'],
 ['GET','/metaontoos-platform/ai-api/employees?page=1&pageSize=5'],
 ['GET','/metaontoos-platform/knowledge-api/documents?page=1&pageSize=20'],
 ['POST','/metaontoos-platform/data-api/semantic/objects',{modelId:'local-ontology',version:'23.1'}],
 ['POST','/metaontoos-platform/data-api/objects',{id:'x'}],
 ['POST','/metaontoos-platform/semantic-data-api/objects',{modelId:'local-ontology',version:'23.1'}],
 ['GET','/metaontoos-platform/data-api/services'],
];
const out=[];
for(const [method,path,body] of reqs){
  const t=Date.now();
  try{
    const headers={cookie,'x-metaontoos-account-match':acct,origin:base};
    if(body)headers['content-type']='application/json';
    const r=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined,redirect:'manual'});
    const text=(await r.text()).slice(0,600);
    out.push({method,path,status:r.status,ms:Date.now()-t,code:r.headers.get('x-metaontoos-api-version'),text});
  }catch(e){out.push({method,path,error:String(e),ms:Date.now()-t});}
}
await writeFile(dir+'/raw/gateway-routes.json',JSON.stringify(out,null,2),'utf8');
console.log(JSON.stringify(out.map(o=>({m:o.method,p:o.path,s:o.status,ms:o.ms,t:(o.text||o.error||'').slice(0,160)})),null,1));
