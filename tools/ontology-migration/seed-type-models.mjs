#!/usr/bin/env node
/**
 * ADR 0024 migration step: create one published kernel model per object type.
 *
 * The running backend (1ebc1c4d) still rejects relation roles that point outside the model, so
 * this step seeds each type model with its single object type and no relation types. Relations are
 * added later as the type's next version once the ADR 0024 backend is running.
 *
 * Usage:
 *   node tools/ontology-migration/seed-type-models.mjs <type-models.json> [--limit N] [--report file]
 *
 * The script is idempotent: existing published `typeId@1.0` models are skipped, existing drafts are
 * published, and missing ones are saved then published.
 */
import {readFile,writeFile} from 'node:fs/promises';

const BASE='http://127.0.0.1:3103',API='http://127.0.0.1:3104';
const config=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const jar=new Map();
function absorb(response){for(const raw of response.headers.getSetCookie?.()??[]){const pair=raw.split(';')[0],i=pair.indexOf('=');if(i>0)jar.set(pair.slice(0,i).trim(),pair.slice(i+1).trim());}}
const cookie=()=>[...jar].map(([k,v])=>k+'='+v).join('; ');
async function call(url,options={}){const response=await fetch(url,{...options,headers:{Accept:'application/json',...(jar.size?{Cookie:cookie()}:{}),...(options.headers??{})},redirect:'manual'});absorb(response);const text=await response.text();let json=null;try{json=JSON.parse(text);}catch{}return {status:response.status,json,text,headers:response.headers};}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// Follow dev-login redirects manually; the final page issues the session cookie.
let url=BASE+'/metaontoos-platform/auth/dev-login';
for(let hop=0;hop<6;hop++){
 const response=await fetch(url,{redirect:'manual',headers:{Accept:'text/html',...(jar.size?{Cookie:cookie()}:{})}});
 absorb(response);
 const location=response.headers.get('location');
 if(![301,302,303,307,308].includes(response.status))break;
 url=location.startsWith('http')?location:BASE+location;
}
if(!jar.size)throw Error('dev-login did not issue a session');

const command=async payload=>{
 // The backend rate-limits /api/ontology/kernel/* to 120 requests per minute. Respect Retry-After
 // instead of dropping the model; the caller also paces commands with --delay.
 for(let attempt=0;attempt<6;attempt++){
  const result=await call(API+'/api/ontology/kernel/commands',{method:'POST',headers:{Authorization:'Bearer '+config.apiToken,'Content-Type':'application/json',Origin:config.webOrigin},body:JSON.stringify(payload)});
  if(result.status!==429)return result;
  const retry=Number(result.headers?.get?.('retry-after'));
  await sleep(Number.isFinite(retry)&&retry>0?retry*1000:15000);
 }
 return call(API+'/api/ontology/kernel/commands',{method:'POST',headers:{Authorization:'Bearer '+config.apiToken,'Content-Type':'application/json',Origin:config.webOrigin},body:JSON.stringify(payload)});
};
const listAll=async()=>{
 const models=[];
 for(let page=1;page<=20;page++){
  const result=await call(API+`/api/ontology/kernel/models?page=${page}&pageSize=50`,{headers:{Authorization:'Bearer '+config.apiToken}});
  if(result.status!==200||!Array.isArray(result.json?.items))throw Error('model directory read failed: '+result.status);
  models.push(...result.json.items);
  if(page>=(result.json.pagination?.totalPages??1))break;
 }
 return models;
};

const [, , inputPath, ...rest]=process.argv;
if(!inputPath){console.error('usage: node tools/ontology-migration/seed-type-models.mjs <type-models.json> [--limit N] [--report file]');process.exit(2);}
const limitIndex=rest.indexOf('--limit');
const limit=limitIndex>=0?Number(rest[limitIndex+1]):Infinity;
const reportIndex=rest.indexOf('--report');
const reportPath=reportIndex>=0?rest[reportIndex+1]:null;
const delayIndex=rest.indexOf('--delay');
const delayMs=delayIndex>=0?Number(rest[delayIndex+1]):600;
const definitions=JSON.parse(await readFile(inputPath,'utf8'));
const existing=new Map((await listAll()).map(item=>[item.modelId+'@'+item.version,item]));
const report={startedAt:new Date().toISOString(),input:inputPath,total:definitions.length,processed:0,skipped:0,saved:0,published:0,failed:[],relationsDeferred:definitions.reduce((sum,item)=>sum+(item.relationTypes?.length??0),0)};

for(const definition of definitions.slice(0,limit)){
 const modelId=definition.modelId,version=definition.version;
 const current=existing.get(modelId+'@'+version);
 if(current?.status==='published'){report.skipped++;continue;}
 const payload={modelId,version,objectTypes:definition.objectTypes,relationTypes:[]};
 let revision;
 if(current){
  revision=current.revision;
 }else{
  const saved=await command({operationId:`seed:${modelId}:${version}:save`,expectedRevision:0,kind:'saveModel',payload});
  if(saved.json?.state!=='committed'){report.failed.push({modelId,stage:'save',status:saved.status,body:saved.json??saved.text.slice(0,200)});continue;}
  revision=saved.json.receipt?.revision??1;report.saved++;
 }
 const published=await command({operationId:`seed:${modelId}:${version}:publish`,expectedRevision:revision,kind:'publishModel',payload:{modelId,version}});
 if(published.json?.state==='committed'){report.published++;}
 else if(published.json?.already){report.skipped++;}
 else report.failed.push({modelId,stage:'publish',status:published.status,body:published.json??published.text.slice(0,200)});
 report.processed++;
 if(delayMs>0)await sleep(delayMs);
 if(report.processed%25===0)console.error(`progress ${report.processed}/${Math.min(definitions.length,limit)} published=${report.published} failed=${report.failed.length}`);
}

report.finishedAt=new Date().toISOString();
const text=JSON.stringify(report,null,2);
if(reportPath)await writeFile(reportPath,text);
console.log(text);
if(report.failed.length)process.exitCode=1;
