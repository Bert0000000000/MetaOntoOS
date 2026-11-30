// Round9 core-domain discovery: login, then read-only GET/POST probes.
// Password comes from env; nothing here writes cookies or credentials to disk.
import {writeFileSync,mkdirSync} from 'node:fs';

const BASE='http://127.0.0.1:3103';
const ACCOUNT='0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const email=process.env.METAONTOOS_EMAIL??'admin@metaontoos.com';
const password=process.env.METAONTOOS_PASSWORD;
if(!password){console.error('METAONTOOS_PASSWORD missing');process.exit(2);}
const outDir=new URL('./evidence-core9/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
mkdirSync(outDir,{recursive:true});

let cookie='';
async function login(){
  const r=await fetch(BASE+'/metaontoos-platform/auth/login',{method:'POST',headers:{'content-type':'application/json',origin:BASE},body:JSON.stringify({email,password}),redirect:'manual'});
  const text=await r.text();
  const sc=r.headers.getSetCookie?.()??[];
  for(const c of sc){const m=/^metaontoos_session=[^;]+/.exec(c);if(m)cookie=m[0];}
  return {status:r.status,setCookieCount:sc.length,hasSession:!!cookie,body:text.slice(0,300)};
}
async function call(method,path,body,{accountMatch=true,extraHeaders={}}={}){
  const headers={accept:'application/json',...(cookie?{cookie}:{}),...(accountMatch?{'x-metaontoos-account-match':ACCOUNT}:{}),...(method!=='GET'?{origin:BASE}:{}),...extraHeaders};
  if(body!==undefined)headers['content-type']='application/json';
  const started=Date.now();
  let r,text='';
  try{
    r=await fetch(BASE+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
    text=await r.text();
  }catch(e){return {method,path,status:0,error:String(e),durationMs:Date.now()-started};}
  let json=null;try{json=JSON.parse(text);}catch{}
  return {method,path,status:r.status,durationMs:Date.now()-started,contentType:r.headers.get('content-type'),json,textBytes:Buffer.byteLength(text),text:json?undefined:text.slice(0,600)};
}
const summarize=(v,depth=0)=>{
  if(v===null)return null;
  if(Array.isArray(v))return {arrayLength:v.length,first:v.length?summarize(v[0],depth+1):null};
  if(typeof v==='object'){
    const keys=Object.keys(v);
    const out={};
    for(const k of keys.slice(0,40)){
      const val=v[k];
      if(k==='content'||k==='text'||k==='iconSvg'||k==='wordmarkSvg'){out[k]=`<${typeof val} len=${val?.length??0}>`;continue;}
      if(k==='digest'||k==='contentHash'||k==='publishedDefinition'){out[k]=typeof val==='string'?val.slice(0,12)+'…':val;continue;}
      out[k]=depth<2?summarize(val,depth+1):(typeof val==='object'?Array.isArray(val)?`[${val.length}]`:'{…}':val);
    }
    return out;
  }
  return v;
};
const report={};
const loginResult=await login();
report.login={status:loginResult.status,setCookieCount:loginResult.setCookieCount,hasSession:loginResult.hasSession};
if(!loginResult.hasSession){console.log(JSON.stringify({login:report.login},null,2));process.exit(3);}
const probes=[
  ['GET','/metaontoos-platform/dsh-runtime'],
  ['GET','/metaontoos-platform/dsh-version'],
  ['GET','/metaontoos-platform/config'],
  ['GET','/metaontoos-platform/ontology-api/modeling/registration-context'],
  ['GET','/metaontoos-platform/ontology-kernel-api/models/active'],
  ['GET','/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50'],
  ['GET','/metaontoos-platform/semantic-data-api/status'],
  ['GET','/metaontoos-platform/semantic-data-api/catalog'],
  ['GET','/metaontoos-platform/ontology-api/drafts'],
  ['GET','/metaontoos-platform/ontology-api/archive/model'],
  ['GET','/metaontoos-platform/ontology-api/model'],
  ['GET','/metaontoos-platform/shared-api/state'],
  ['GET','/metaontoos-platform/shared-api/history?limit=5'],
  ['GET','/metaontoos-platform/knowledge-api/documents?page=1&pageSize=5'],
  ['POST','/metaontoos-platform/knowledge-api/search',{query:'设备'}],
  ['POST','/metaontoos-platform/knowledge-api/combined',{query:'设备'}],
  ['POST','/metaontoos-platform/application-api/apps/list',{limit:20}],
  ['POST','/metaontoos-platform/application-api/proposals/list',{limit:20}],
  ['GET','/metaontoos-platform/ai-api/resources'],
  ['GET','/metaontoos-platform/ai-api/employees'],
  ['GET','/metaontoos-platform/ai-api/runs?limit=5'],
  ['GET','/metaontoos-platform/ai-api/model-credentials'],
];
const results=[];
for(const [method,path,body] of probes){
  const r=await call(method,path,body);
  results.push({method,path,status:r.status,durationMs:r.durationMs,summary:r.json?summarize(r.json):r.text?.slice(0,300),error:r.error});
  if(r.json)writeFileSync(outDir+path.replace(/[^A-Za-z0-9]+/g,'_').slice(0,80)+'.json',JSON.stringify({method,path,status:r.status,body:r.json},null,2));
}
report.results=results;
writeFileSync(outDir+'discover.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
