import {readOntologyApiConfig,sessionCookieHeader} from './ontology-api-host.mjs';
import {readRequestBody,closeIncompleteRequest} from './recognition-body.mjs';
const prefix='/metaontoos-platform/personal-ai-api';
// A JSON string uses at most six bytes per UTF-16 unit, including escaped/lone surrogates.
// All 16 providers fit below 1.5 MiB: 16*(6*(80+120+2048+64*200+64)+2048)
// plus 6*(80+200)+2048 for defaults/global syntax. Round up while keeping a finite cap.
const maxResponseBytes=2*1024*1024;
const responseHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys)=>object(value)&&Object.keys(value).every(key=>keys.includes(key))&&keys.every(key=>Object.hasOwn(value,key));
const text=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&!/[\u0000-\u001f\u007f-\u009f]/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const media=value=>String(value??'').split(';',1)[0].trim().toLowerCase();

// Reconstruct the complete public contract. Neither secret fields nor arbitrary upstream errors pass through.
function project(value){
 if(!exact(value,['state','runtime'])||!exact(value.state,['revision','providers','defaultProviderId','defaultModel'])||!exact(value.runtime,['status','appliedRevision'])||value.runtime.status!=='not-connected'||value.runtime.appliedRevision!==null)throw Error('Invalid response');
 const state=value.state;if(!integer(state.revision)||!Array.isArray(state.providers)||state.providers.length>16)throw Error('Invalid response');
 const providers=state.providers.map(p=>{
  if(!exact(p,['id','name','kind','baseUrl','models','hasApiKey','credentialVersion','updatedAt'])||!id(p.id)||!text(p.name,120)||!['deepseek','openai-compatible'].includes(p.kind)||!text(p.baseUrl,2048)||!Array.isArray(p.models)||p.models.length<1||p.models.length>64||!p.models.every(m=>text(m,200))||new Set(p.models).size!==p.models.length||typeof p.hasApiKey!=='boolean'||!integer(p.credentialVersion)||p.hasApiKey&&p.credentialVersion<1||!text(p.updatedAt,64)||!Number.isFinite(Date.parse(p.updatedAt)))throw Error('Invalid response');
  const url=new URL(p.baseUrl);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||/[?#]/.test(p.baseUrl))throw Error('Invalid response');
  return {id:p.id,name:p.name,kind:p.kind,baseUrl:p.baseUrl,models:[...p.models],hasApiKey:p.hasApiKey,credentialVersion:p.credentialVersion,updatedAt:p.updatedAt};
 });
 if(new Set(providers.map(p=>p.id)).size!==providers.length)throw Error('Invalid response');
 if(!(state.defaultProviderId===null&&state.defaultModel===null)&&!providers.some(p=>p.id===state.defaultProviderId&&p.models.includes(state.defaultModel)))throw Error('Invalid response');
 return {state:{revision:state.revision,providers,defaultProviderId:state.defaultProviderId,defaultModel:state.defaultModel},runtime:{status:'not-connected',appliedRevision:null}};
}
const safeCodes=new Set(['UNAUTHORIZED','FORBIDDEN','ACCOUNT_MISMATCH','SESSION_EXPIRED','REVISION_CONFLICT','IDENTITY_UNAVAILABLE','VAULT_UNAVAILABLE','INVALID_REQUEST','PERSISTENCE_FAILED','RATE_LIMITED','CREDENTIAL_REQUIRED']);
function containsSecret(value,secret){return typeof value==='string'?value.includes(secret):Array.isArray(value)?value.some(v=>containsSecret(v,secret)):object(value)?Object.values(value).some(v=>containsSecret(v,secret)):false;}
export function createPersonalAiApiHandler({config,authorize,origin,maxBytes=256*1024,timeoutMs=15000}){
 return async(req,res)=>{
  const finish=(status,payload)=>{if(res.headersSent||res.writableEnded||res.destroyed)return;closeIncompleteRequest(req,res);res.writeHead(status,responseHeaders);res.end(JSON.stringify(payload));};
  const reject=(status,message='个人 AI 配置请求无效。',code='INVALID_REQUEST')=>finish(status,{message,code});
  const rejection=authorize(req);if(rejection!==undefined&&rejection!==401)return reject(rejection);
  const currentOrigin=typeof origin==='function'?origin():origin;
  if(req.headers.origin&&req.headers.origin!==currentOrigin||req.method!=='GET'&&req.headers.origin!==currentOrigin)return reject(403,'仅允许当前页面同源访问。','FORBIDDEN');
  if(Object.keys(req.headers).some(name=>/^(?:authorization|proxy-authorization|x-(?:account|identity|session|workspace|user|operator|principal|tenant|role)(?:-|$))/i.test(name)))return reject(400);
  const path=(req.url??'').slice(prefix.length);
  if(!req.url?.startsWith(prefix)||/[?%#]/.test(path)||path.includes('..'))return reject(400);
  const method=path==='/config'?'GET':path==='/commands'?'POST':undefined;
  if(!method)return reject(404);if(req.method!==method)return reject(405);
  if(config?.authMode!=='account')return reject(503,'账号服务尚未配置。','IDENTITY_UNAVAILABLE');
  const cookie=sessionCookieHeader(req);if(!cookie)return reject(401,'请先登录平台账号。','UNAUTHORIZED');
  // This is a stale-page assertion, never an owner selector or replacement identity.
  const accountMatch=req.headers['x-metaontoos-account-match'];
  if(typeof accountMatch!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(accountMatch))return reject(422);
  const abort=new AbortController(),disconnected=()=>{if(!res.writableEnded)abort.abort();};
  req.once('aborted',disconnected);res.once('close',disconnected);
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(timeoutMs)]);
  try{
   let body,submittedSecret;
   if(req.method==='POST'){
    if(media(req.headers['content-type'])!=='application/json')return reject(415);
    if(Number(req.headers['content-length'])>maxBytes)return reject(413);
    try{body=await readRequestBody(req,maxBytes,signal);}catch(error){return reject(signal.aborted?503:error.status??400);}
    try{const input=JSON.parse(body.toString('utf8'));if(!object(input))return reject(400);submittedSecret=typeof input.payload?.apiKey==='string'?input.payload.apiKey:undefined;}catch{return reject(400);}
   }
   const response=await fetch(config.origin+'/api/personal-ai'+path,{method,headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Cookie:cookie,'X-MetaOntoOS-Account-Match':accountMatch,...(method==='POST'?{'Content-Type':'application/json',Origin:currentOrigin}:{})},body,redirect:'error',signal});
   if(media(response.headers.get('content-type'))!=='application/json'){await response.body?.cancel();return reject(502,'个人 AI 服务响应无效。');}
   const parts=[];let bytes=0;
   for await(const part of response.body??[]){bytes+=part.length;if(bytes>maxResponseBytes){abort.abort();return reject(502,'个人 AI 服务响应无效。');}parts.push(part);}
   let payload;try{payload=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reject(502,'个人 AI 服务响应无效。');}
   if(response.status!==200){const code=safeCodes.has(payload?.code)?payload.code:'INVALID_REQUEST';return reject([401,403,409,413,422,429,503].includes(response.status)?response.status:502,'个人 AI 操作未完成，请重新读取或重试。',code);}
   let projected;try{projected=project(payload);if(submittedSecret&&containsSecret(projected,submittedSecret))throw Error();}catch{return reject(502,'个人 AI 服务响应无效。');}
   return finish(200,projected);
  }catch{return reject(503,'个人 AI 服务暂不可用，请重试。');}
  finally{req.off('aborted',disconnected);res.off('close',disconnected);}
 };
}
export async function registerPersonalAiApiHost(ctx,{packageRoot,config:providedConfig}){
 const config=providedConfig===undefined?await readOntologyApiConfig(packageRoot):providedConfig;
 const handler=createPersonalAiApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});
 ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler}));return config?.authMode==='account';
}
