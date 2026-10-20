import {randomBytes,createHash} from 'node:crypto';
import {APPLICATION_INGRESS_HEADER,APPLICATION_LIMITS,validateApplicationRequest} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {requestAccountApi,sessionProjection} from './account-auth-host.mjs';
import {sessionCookieHeader} from './ontology-api-host.mjs';
import recognitionPolicy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
import {OBJECT_QUERY_LIMITS,validateObjectQueryEnvelope} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';
const failure=(status=401,code='PERSONAL_RUNTIME_UNAVAILABLE')=>Object.assign(new Error('Personal runtime authorization unavailable.'),{status,code});
const accountRejection=code=>['PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_FORBIDDEN'].includes(code);
const digest=value=>createHash('sha256').update(value).digest('hex');
const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
async function readBody(req,limit){const chunks=[];let bytes=0;if(Number(req.headers['content-length'])>limit)throw failure(413);for await(const part of req){bytes+=part.length;if(bytes>limit)throw failure(413);chunks.push(part);}return Buffer.concat(chunks);}
async function jsonResponse(response,limit=1024*1024){const chunks=[];let size=0;for await(const part of response.body??[]){size+=part.length;if(size>limit)throw failure(502);chunks.push(part);}if(!response.headers.get('content-type')?.includes('application/json'))throw failure(502);return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
const businessPath=path=>/^\/api\/ontology\/(?:model|recognition\/tasks(?:\/[A-Za-z0-9_-]{1,100}(?:\/(?:draft|prepare|start|analyze|candidates|cancel|adopt))?)?)$/.test(path);
/** Runtime-facing AI reads are exact, query-free, and limited to published employees. */
const runtimeEmployeePath=path=>path==='/api/ai/employees'||/^\/api\/ai\/employees\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/versions\/[1-9][0-9]*$/i.test(path);
const runtimeRunEventPath=path=>path==='/api/ai/runs/events';
const runtimePreviewPath=path=>path==='/api/ontology/modeling/preview';
const runtimeQueryPath=path=>path==='/api/ontology/objects/query';
const applicationRoute=path=>path==='/api/application/proposals'?'create':path==='/api/application/capability'?'capability':/^\/api\/application\/proposals\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(path)?'read':null;
const exactObject=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
/** Bounded read contract only: no identities, arbitrary URLs, or write commands. */
function validatePreviewBody(body){
 let value;try{value=JSON.parse(body.toString('utf8'));}catch{throw failure(422);}
 if(!exactObject(value,['request'])||!exactObject(value.request,['objectId','mode','version','limit','pagination']))throw failure(422);
 const request=value.request,mode=request.mode===undefined?'published':request.mode;
 if(typeof request.objectId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(request.objectId)||!['local','published','draft'].includes(mode))throw failure(422);
 if(request.version!==undefined&&(mode!=='published'||typeof request.version!=='string'||!request.version.trim()||request.version.length>100))throw failure(422);
 if(request.limit!==undefined&&(!Number.isSafeInteger(request.limit)||request.limit<1||request.limit>100))throw failure(422);
 if(request.pagination!==undefined){
  const page=request.pagination;
  if(mode==='draft'||request.limit!==undefined||!exactObject(page,['page','pageSize','target'])||!Number.isSafeInteger(page.page)||page.page<1||page.page>10000||!Number.isSafeInteger(page.pageSize)||page.pageSize<1||page.pageSize>100)throw failure(422);
  if(page.target!==undefined&&(!exactObject(page.target,['taskId','fileId','sheet'])||['taskId','fileId','sheet'].some(key=>typeof page.target[key]!=='string'||!page.target[key].trim()||page.target[key].length>240)))throw failure(422);
 }
}

/** Trusted process only. Capabilities never select an owner supplied in a request. */
export function createRuntimeBroker({config,origin,workspaceId,verify,onEmpty=async()=>{}}){
 const entries=new Map(),capabilities=new Map(),revoked=new Set(),suspended=new Set(),epochs=new Map(),checks=new Map();let closed=false;
 verify??=async cookie=>{const result=await requestAccountApi(config,'/session',{cookie,timeoutMs:5000});if(result.status!==200)throw failure([401,403].includes(result.status)?result.status:503);return sessionProjection(result.payload);};
 async function verified(cookie){
  if(closed||!cookie||revoked.has(cookie)||suspended.has(cookie))throw failure();
  const epoch=epochs.get(cookie)??0;let check=checks.get(cookie);
  if(!check){check=Promise.resolve().then(()=>verify(cookie)).catch(error=>{throw failure([401,403].includes(error.status)?error.status:503,error.status===401?'PERSONAL_ACCOUNT_UNAUTHORIZED':error.status===403?'PERSONAL_ACCOUNT_FORBIDDEN':'PERSONAL_RUNTIME_UNAVAILABLE');}).finally(()=>{if(checks.get(cookie)===check)checks.delete(cookie);});checks.set(cookie,check);}
  const value=await check;
  if(closed||revoked.has(cookie)||suspended.has(cookie)||(epochs.get(cookie)??0)!==epoch)throw failure();
  if(!value?.user?.id||!Number.isFinite(Date.parse(value.expiresAt)))throw failure(503);
  if(Date.parse(value.expiresAt)<=Date.now())throw failure(401,'PERSONAL_ACCOUNT_UNAUTHORIZED');
  return value;
 }
 function entryFor(identity){let entry=entries.get(identity.user.id);if(!entry){const owner={workspaceId,accountId:identity.user.id,administration:true,capability:randomBytes(32).toString('base64url')};entry={owner,grants:new Map(),empty:true};entries.set(owner.accountId,entry);capabilities.set(digest(owner.capability),entry);}return entry;}
 // An activation belongs to live login grants, independently of platform roles.
 // Retire its capability before awaiting container shutdown, so an already
 // admitted private request cannot inherit a later login of the same account.
 async function emptied(entry){
  if(entry.grants.size||entry.empty)return entry.stopping;
  entry.empty=true;const previous=entry.owner;capabilities.delete(digest(previous.capability));
  entry.owner={...previous,capability:randomBytes(32).toString('base64url')};
  const stopping=Promise.resolve().then(()=>onEmpty(previous));entry.stopping=stopping;
  try{await stopping;}finally{if(entry.stopping===stopping)entry.stopping=undefined;}
 }
 async function suspend(cookie){suspended.add(cookie);epochs.set(cookie,(epochs.get(cookie)??0)+1);for(const entry of entries.values())if(entry.grants.delete(cookie))await emptied(entry);}
 async function revoke(cookie){revoked.add(cookie);await suspend(cookie);}
 async function resolve(cookie){
  let identity=await verified(cookie);const entry=entryFor(identity);
  if(entry.stopping){await entry.stopping;identity=await verified(cookie);if(identity.user.id!==entry.owner.accountId)throw failure();}
  entry.grants.set(cookie,identity);entry.empty=false;capabilities.set(digest(entry.owner.capability),entry);
  return {identity,owner:{...entry.owner}};
 }
 // High-frequency stream forwarding uses the already verified grant and the
 // locally rotated capability. The gateway's periodic recheck remains the
 // backend-authoritative path, so session switching does not turn every frame
 // into another identity round trip.
 function current(cookie){
  if(closed||!cookie||revoked.has(cookie)||suspended.has(cookie))throw failure();
  const entry=[...entries.values()].find(item=>item.grants.has(cookie));
  if(!entry||entry.stopping)throw failure();
  const identity=entry.grants.get(cookie);
  if(!identity?.user?.id||!Number.isFinite(Date.parse(identity.expiresAt))||Date.parse(identity.expiresAt)<=Date.now())throw failure();
  return {identity,owner:{...entry.owner}};
 }
 // An admitted request retains its original capability across every await.
 function currentCapability(entry,capability){if(closed||entry.owner.capability!==capability||capabilities.get(digest(capability))!==entry)throw failure(403);}
 async function grant(entry,requested,capability=entry.owner.capability){
  currentCapability(entry,capability);
  if(requested&&!entry.grants.has(requested))throw failure(403);
  for(const cookie of requested?[requested]:[...entry.grants.keys()]){
   try{const identity=await verified(cookie);currentCapability(entry,capability);if(identity.user.id!==entry.owner.accountId)throw failure(403);entry.grants.set(cookie,identity);return {cookie,identity};}
   catch(error){
    currentCapability(entry,capability);if(![401,403].includes(error.status))throw error;
    entry.grants.delete(cookie);await emptied(entry);
    // Preserve proven denial of this exact cookie after retiring its capability.
    // Runtime rotation/membership failures never gain account authority here.
    if(requested&&accountRejection(error.code))throw error;
    currentCapability(entry,capability);if(requested)throw error;
   }
  }
  throw failure();
 }
 async function handler(req,res){
  try{
   const bearer=req.headers.authorization;
   if(typeof bearer!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(bearer))throw failure();
   const capability=bearer.slice(7),entry=capabilities.get(digest(capability));if(!entry||closed)throw failure();
   const url=new URL(req.url||'/','http://broker.invalid');if(url.search||url.hash||url.pathname.includes('%'))throw failure(400);
   if(req.headers.origin&&req.headers.origin!==origin)throw failure(403);
   const path=url.pathname;
   const application=applicationRoute(path);
   if(path.startsWith('/api/application')&&(req.url!==path||Object.keys(req.headers).some(k=>k===APPLICATION_INGRESS_HEADER||/^x-(?:account|identity|workspace|user|operator|principal|tenant|role|channel)(?:-|$)/i.test(k))))throw failure(403);
   if((runtimePreviewPath(path)||runtimeQueryPath(path))&&req.url!==path)throw failure(400);
   if(path!=='/credentials'&&path!=='/api/auth/session'&&path!=='/api/internal/dsh/config'&&path!=='/api/internal/dsh/version'&&path!=='/api/internal/dsh/feature'&&!businessPath(path)&&!runtimeEmployeePath(path)&&!runtimeRunEventPath(path)&&!runtimePreviewPath(path)&&!runtimeQueryPath(path)&&!application)throw failure(404);
   if(application&&req.method!==(application==='read'?'GET':'POST'))throw failure(405);
   if(path==='/credentials'&&req.method!=='POST'||['/api/auth/session','/api/internal/dsh/config'].includes(path)&&req.method!=='GET'||path==='/api/internal/dsh/version'&&!['GET','POST'].includes(req.method)||path==='/api/internal/dsh/feature'&&req.method!=='POST'||businessPath(path)&&!['GET','POST'].includes(req.method)||runtimeEmployeePath(path)&&req.method!=='GET'||runtimeRunEventPath(path)&&req.method!=='POST'||(runtimePreviewPath(path)||runtimeQueryPath(path))&&req.method!=='POST')throw failure(405);
   const requestedCookie=sessionCookieHeader(req);
   let cookie=requestedCookie;
   const hosted=path==='/api/internal/dsh/config'||path==='/api/internal/dsh/version';
   let identity;
   if(!hosted){const granted=await grant(entry,requestedCookie,capability);cookie=granted.cookie;identity=granted.identity;}
   currentCapability(entry,capability);
   if(path==='/api/auth/session')return send(res,200,identity);
   const limit=application?APPLICATION_LIMITS.requestBytes:runtimeQueryPath(path)?OBJECT_QUERY_LIMITS.requestBytes:runtimePreviewPath(path)?16*1024:path==='/credentials'||path==='/api/internal/dsh/version'||path==='/api/internal/dsh/feature'?128*1024:24*1024*1024;
   let body;
   if(req.method==='POST'){
    if(String(req.headers['content-type']||'').split(';')[0]!=='application/json')throw failure(415);
    body=await readBody(req,limit);
    if(application)try{validateApplicationRequest(application,JSON.parse(body.toString('utf8')));}catch{throw failure(422);}
    if(runtimePreviewPath(path))validatePreviewBody(body);
    if(runtimeQueryPath(path))try{validateObjectQueryEnvelope(JSON.parse(body.toString('utf8')));}catch{throw failure(422);}
    if(path==='/credentials'){
     const command=JSON.parse(body.toString('utf8'));
     if(!command||typeof command!=='object'||Array.isArray(command)||Object.keys(command).some(k=>!['operation','key','value','expectedVersion'].includes(k)))throw failure(422);
    }
   }
   // Verify again after reading an upload. A revoked cookie cannot reuse an earlier grant.
   if(!hosted)await grant(entry,cookie,capability);
   currentCapability(entry,capability);
   const response=await fetch(config.origin+(path==='/credentials'?'/api/internal/personal-runtime/credentials':path),{method:req.method,headers:{Authorization:`Bearer ${config.token}`,...(cookie?{Cookie:cookie}:{}),Accept:'application/json',Origin:origin,...(application?{[APPLICATION_INGRESS_HEADER]:'agent'}:{}),...(identity?{'X-MetaOntoOS-Account-Match':identity.user.id}:{}),...(body?{'Content-Type':'application/json'}:{})},body,redirect:'error',signal:AbortSignal.timeout(path.endsWith('/analyze')?recognitionPolicy.analysisTimeoutMs+15000:15000)});
   const payload=await jsonResponse(response,application?APPLICATION_LIMITS.responseBytes:runtimeQueryPath(path)?OBJECT_QUERY_LIMITS.responseBytes:path==='/credentials'||path==='/api/internal/dsh/version'?256*1024:24*1024*1024);
   if(!hosted)await grant(entry,cookie,capability);
   currentCapability(entry,capability);
   return send(res,response.status,payload);
  }catch(error){return send(res,[400,401,403,404,405,413,415,422,502].includes(error.status)?error.status:503,{code:accountRejection(error.code)?error.code:'PERSONAL_RUNTIME_UNAVAILABLE',message:'当前个人运行环境或登录授权不可用。'});}
 }
 return {handler,resolve,current,revoke,suspend,resume(cookie){suspended.delete(cookie);},async recheck(){for(const entry of entries.values())for(const cookie of [...entry.grants.keys()]){try{await grant(entry,cookie);}catch{}}},async close(){closed=true;for(const entry of entries.values()){entry.grants.clear();await emptied(entry);}entries.clear();capabilities.clear();},owners:()=>[...entries.values()].filter(e=>e.grants.size).map(e=>({...e.owner}))};
}
