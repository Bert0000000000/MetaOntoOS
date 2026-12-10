#!/usr/bin/env node
/**
 * ADR 0024 migration step 3: re-materialize mapped instances into type models.
 *
 * Existing committed mapping runs target the library model (`local-ontology 1.1`). This script
 * re-runs each plan against the object type's active model (`modelId = typeId`, version `1.1`),
 * which preserves kernel provenance (dataset, asset, row, mapping run, batch) because the write
 * goes through the mapping engine rather than `putObject` (sourced objects are read-only there).
 *
 * Usage:
 *   node tools/ontology-migration/remap-type-instances.mjs [--type <typeId>] [--limit N] [--delay 650] [--report file]
 *
 * The mapping endpoints are rate-limited together with the semantic API (120/min), so the script
 * paces requests and honours Retry-After.
 */
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const BASE='http://127.0.0.1:3103',API='http://127.0.0.1:3104';
const config=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const jar=new Map();
function absorb(response){for(const raw of response.headers.getSetCookie?.()??[]){const pair=raw.split(';')[0],i=pair.indexOf('=');if(i>0)jar.set(pair.slice(0,i).trim(),pair.slice(i+1).trim());}}
const cookie=()=>[...jar].map(([k,v])=>k+'='+v).join('; ');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function call(url,options={}){const response=await fetch(url,{...options,headers:{Accept:'application/json',Origin:config.webOrigin,...(jar.size?{Cookie:cookie()}:{}),...(options.headers??{})},redirect:'manual'});absorb(response);const text=await response.text();let json=null;try{json=JSON.parse(text);}catch{}return {status:response.status,json,text,headers:response.headers};}
let url=BASE+'/metaontoos-platform/auth/dev-login';
for(let hop=0;hop<6;hop++){const response=await fetch(url,{redirect:'manual',headers:{Accept:'text/html',...(jar.size?{Cookie:cookie()}:{})}});absorb(response);const location=response.headers.get('location');if(![301,302,303,307,308].includes(response.status))break;url=location.startsWith('http')?location:BASE+location;}
if(!jar.size)throw Error('dev-login did not issue a session');
const auth={Authorization:'Bearer '+config.apiToken};
const request=async(path,options={})=>{
 for(let attempt=0;attempt<6;attempt++){
  const result=await call(API+path,{...options,headers:{...auth,'Content-Type':'application/json',...(options.headers??{})}});
  if(result.status!==429)return result;
  const retry=Number(result.headers?.get?.('retry-after'));await sleep(Number.isFinite(retry)&&retry>0?retry*1000:15000);
 }
 return call(API+path,{...options,headers:{...auth,'Content-Type':'application/json',...(options.headers??{})}});
};

const [, , ...rest]=process.argv;
const option=(name,fallback)=>{const i=rest.indexOf('--'+name);return i>=0?rest[i+1]:fallback;};
const onlyType=option('type',null);
const limit=Number(option('limit',Infinity));
const delayMs=Number(option('delay',650));
const reportPath=option('report',null);

const list=await request('/api/data/semantic/mapping/runs?page=1&pageSize=50');
if(list.status!==200||!Array.isArray(list.json?.items))throw Error('mapping run list failed: '+list.status);
// Only re-run plans that still target the library model. A plan whose model already equals its
// typeId is a previous migration run and must not be replayed.
let runs=list.json.items.filter(item=>item.status==='committed'&&item.plan?.assetId&&item.plan.model.modelId!==item.plan.typeId);
const seen=new Set();runs=runs.filter(item=>{if(seen.has(item.plan.typeId))return false;seen.add(item.plan.typeId);return true;});
if(onlyType)runs=runs.filter(item=>item.plan.typeId===onlyType);

const report={startedAt:new Date().toISOString(),candidates:runs.length,processed:0,applied:0,failed:[],types:{}};
for(const run of runs.slice(0,limit)){
 const typeId=run.plan.typeId;
 try{
  const model=await request('/api/ontology/kernel/models/'+encodeURIComponent(typeId)+'/versions/1.1');
  if(model.status!==200||!model.json?.definition)throw Error('type 1.1 not readable: '+model.status);
  const plan={...run.plan,model:{modelId:typeId,version:'1.1',digest:model.json.digest}};
  const check=await request('/api/data/semantic/mapping/checks',{method:'POST',body:JSON.stringify({requestId:randomUUID(),plan})});
  if(check.status!==200){report.failed.push({typeId,stage:'check',status:check.status,body:check.json??check.text.slice(0,200)});continue;}
  const candidate=check.json;
  if(candidate?.status!=='ready'){report.failed.push({typeId,stage:'check',status:check.status,state:candidate?.status,issues:candidate?.issues?.slice(0,3)});continue;}
  const apply=await request('/api/data/semantic/mapping/runs/'+encodeURIComponent(candidate.id)+'/apply',{method:'POST',body:JSON.stringify({revision:candidate.revision})});
  if(apply.status!==200){report.failed.push({typeId,stage:'apply',status:apply.status,body:apply.json??apply.text.slice(0,200)});continue;}
  if(apply.json?.state!=='committed'){report.failed.push({typeId,stage:'apply',state:apply.json?.state,code:apply.json?.code});continue;}
  report.applied++;report.types[typeId]=(report.types[typeId]??0)+1;
 }catch(error){report.failed.push({typeId,message:String(error?.message??error).slice(0,200)});}
 report.processed++;
 await sleep(delayMs);
 if(report.processed%10===0)console.error(`progress ${report.processed}/${Math.min(runs.length,limit)} applied=${report.applied} failed=${report.failed.length}`);
}
report.finishedAt=new Date().toISOString();
const text=JSON.stringify(report,null,2);
if(reportPath)await writeFile(reportPath,text);
console.log(text);
if(report.failed.length)process.exitCode=1;
