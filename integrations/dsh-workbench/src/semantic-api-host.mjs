import {readOntologyApiConfig,sessionCookieHeader} from './ontology-api-host.mjs';
import {readRequestBody,closeIncompleteRequest} from './recognition-body.mjs';
const semantic='/metaontoos-platform/semantic-data-api',kernel='/metaontoos-platform/ontology-kernel-api';
// The backend kernel route and the frontend command preparation both accept a 256 KiB envelope,
// except for a whole-model `saveModel` management write, which owns a larger envelope on both
// sides (this workspace's 41-object/40-binding model is 294,360 B). Keeping a smaller proxy limit
// here would make real sections-preserving models unsaveable through the product path (observed:
// ~235 KB save rejected with 413 before the backend saw it).
const maxCommandBytes=256*1024;
const modelSaveBytes=4*1024*1024,commandTooLarge='请求超过 256 KiB。',modelTooLarge='请求超过 4 MiB。';
// ADR 0024: a type's active version is one directory entry among per-type versions, so resolving a
// type means scanning the whole directory. The scan follows `pagination.totalPages` up to this bound
// (40 pages x 50 = 2000 versions, well past this workspace's 13 pages) instead of a fixed ten-page
// window that silently reported real types as missing.
const maxDirectoryPages=40,directoryLimitMessage='本体模型目录超过按类型解析上限（40 页），请缩小范围后重试。';
const commandLimit=value=>value?.kind==='saveModel'?modelSaveBytes:maxCommandBytes;
const identityHeader=/^(?:x-(?:metaontoos-)?(?:account|identity|user|workspace|operator|principal|tenant|role)(?:-|$)|x-forwarded-|forwarded$)/i;
const identities=new Set(['workspace','workspaceid','account','accountid','user','userid','operator','operatorid','principal','principalid','tenant','tenantid','role','roles','identity','capabilities']);
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v&&!/[\p{Cc}\p{Cs}/\\%]/u.test(v)&&v!=='.'&&v!=='..';
const revisionTag=v=>/^(?:0|[1-9][0-9]{0,19})$/.test(v);
const safeJson=(v,depth=0)=>depth<=32&&(v===null||['string','boolean'].includes(typeof v)||typeof v==='number'&&Number.isFinite(v)||Array.isArray(v)&&v.every(x=>safeJson(x,depth+1))||object(v)&&Object.values(v).every(x=>safeJson(x,depth+1)));
function segment(raw){try{const value=decodeURIComponent(raw);return id(value)&&encodeURIComponent(value)===raw?value:undefined;}catch{return undefined;}}
function route(path,isKernel){
 if(!isKernel&&path.startsWith('/mapping/')){
  if(path==='/mapping/context')return{kind:'static',method:'GET'};
  if(path==='/mapping/coverage')return{kind:'mapping-coverage',method:'GET'};
  if(path==='/mapping/runs')return{kind:'mapping-page',method:'GET'};
  if(path==='/mapping/checks')return{kind:'mapping-check',method:'POST'};
  const m=/^\/mapping\/runs\/([^/]+)(?:\/(apply|reconcile))?$/.exec(path);
  if(m&&uuid(m[1]))return{kind:m[2]?'mapping-action':'static',method:m[2]?'POST':'GET',runId:m[1]};return undefined;
 }
 if(!isKernel){if(path==='/status'||path==='/catalog')return{kind:'static',method:'GET'};if(path==='/table')return{kind:'table',method:'GET'};if(path==='/objects'||path==='/relations')return{kind:'page',method:'GET'};if(path==='/paths')return{kind:'paths',method:'GET'};const m=/^\/(objects|relations)\/([^/]+)$/.exec(path);if(m&&segment(m[2])!==undefined)return{kind:'detail',method:'GET'};}
 else{if(path==='/models')return{kind:'models',method:'GET'};if(path==='/models/active')return{kind:'active-model',method:'GET'};if(path==='/commands')return{kind:'command',method:'POST'};const m=/^\/models\/([^/]+)\/versions\/([^/]+)(\/check)?$/.exec(path);if(m&&segment(m[1])!==undefined&&segment(m[2])!==undefined)return{kind:m[3]?'model-check':'detail',method:m[3]?'POST':'GET'};const op=/^\/operations\/([^/]+)$/.exec(path);if(op&&segment(op[1])!==undefined)return{kind:'static',method:'GET'};}
 return undefined;
}
function validQuery(kind,raw){
 if(kind==='mapping-coverage'){
  const p=new URLSearchParams(raw);if(!raw||p.toString()!==raw)return false;
  for(const k of p.keys())if(k!=='assetIds'||p.getAll(k).length!==1)return false;
  const ids=(p.get('assetIds')??'').split(',');
  return ids.length>0&&ids.length<=50&&new Set(ids).size===ids.length&&ids.every(id=>/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(id));
 }
 if(kind==='mapping-page'){
  const p=new URLSearchParams(raw);if(!raw||p.toString()!==raw)return false;
  for(const [k,v]of p){
   if(!['page','pageSize','datasetId','assetId','status'].includes(k)||p.getAll(k).length!==1)return false;
   if(['page','pageSize'].includes(k)&&(!/^[1-9][0-9]*$/.test(v)||!count(Number(v))||Number(v)>(k==='page'?1000000:50)))return false;
   if(k==='datasetId'&&!digest(v))return false;
   if(k==='assetId'&&!/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(v))return false;
   if(k==='status'&&!['blocked','ready','committed','rejected','conflict','unknown','not_committed'].includes(v))return false;
  }
  return true;
 }
 if(kind==='paths'){
  const p=new URLSearchParams(raw);if(!raw||p.toString()!==raw)return false;
  for(const [k,v]of p){
   if(!['modelId','version','typeId','typeVersion','from','to','maxDepth','limit','dataRevision'].includes(k)||p.getAll(k).length!==1)return false;
   if(['modelId','version','typeId','typeVersion','from','to'].includes(k)&&!id(v))return false;
   if(k==='maxDepth'&&(!/^[1-9][0-9]*$/.test(v)||Number(v)<1||Number(v)>4))return false;
   if(k==='limit'&&(!/^[1-9][0-9]*$/.test(v)||Number(v)<1||Number(v)>20))return false;
   if(k==='dataRevision'&&!revisionTag(v))return false;
  }
  // ADR 0024: a type id may carry the identity instead of (modelId, version); typeVersion pins the
  // type version, and omitting it lets the host resolve the type's latest published version.
  const hasModel=p.has('modelId'),hasType=p.has('typeId');
  if(hasModel&&p.has('typeVersion')||!hasModel&&p.has('version')||!hasModel&&!hasType)return false;
  return p.has('from')&&p.has('to')&&p.get('from')!==p.get('to');
 }
 if(kind==='active-model'){
  const p=new URLSearchParams(raw);if(!raw||p.toString()!==raw)return false;
  const keys=[...p.keys()];if(keys.length!==1||keys[0]!=='typeId')return false;
  return id(p.get('typeId'));
 }
 if(kind==='table'){
  const p=new URLSearchParams(raw);if(!raw||p.toString()!==raw)return false;
  for(const [key,value]of p){
   if(!['modelId','version','typeId','typeVersion','limit','offset','dataRevision'].includes(key)||p.getAll(key).length!==1)return false;
   if(['modelId','version','typeId','typeVersion'].includes(key)&&!id(value))return false;
   if(key==='limit'&&(!/^[1-9][0-9]*$/.test(value)||!count(Number(value))||Number(value)>1000))return false;
   if(key==='offset'&&(!/^(?:0|[1-9][0-9]*)$/.test(value)||!count(Number(value))))return false;
   if(key==='dataRevision'&&!revisionTag(value))return false;
  }
  // Same identity rule as a page read: a model identity pins (modelId, version); a type identity
  // resolves the type's active version here and is rewritten to the backend's model contract.
  const hasModel=p.has('modelId'),hasType=p.has('typeId');
  if(hasModel&&p.has('typeVersion')||!hasModel&&p.has('version'))return false;
  return hasModel?p.has('version'):hasType;
 }
 if(!['page','detail','models'].includes(kind))return false;
  const params=new URLSearchParams(raw),allowed=kind==='page'?['modelId','version','typeId','typeVersion','page','pageSize','dataRevision','search']:kind==='models'?['page','pageSize','dataRevision']:['revision'];
  if(!raw||params.toString()!==raw)return false;
  for(const [key,value]of params){if(!allowed.includes(key)||params.getAll(key).length!==1)return false;
   if(['modelId','version','typeId','typeVersion'].includes(key)&&!id(value))return false;
   if(['page','pageSize','revision'].includes(key)&&(!/^(?:0|[1-9][0-9]*)$/.test(value)||!count(Number(value))||key!=='revision'&&(Number(value)<1||Number(value)>(key==='page'?1000000:50))))return false;
   if(key==='dataRevision'&&!revisionTag(value))return false;
   if(key==='search'&&(value.length<1||value.length>100||/[\u0000-\u001f\u007f]/.test(value)))return false;
  }
  if(kind!=='page')return true;
  const hasModel=params.has('modelId'),hasType=params.has('typeId');
  // A model identity keeps the historical (modelId, version, optional typeId filter) shape; a type
  // identity uses typeId (+ optional typeVersion) and must not carry the model-only version key.
  if(hasModel&&params.has('typeVersion')||!hasModel&&params.has('version'))return false;
  return hasModel?params.has('version'):hasType;
}
function validCommand(v){
 if(!object(v)||Object.keys(v).length!==4||!['operationId','expectedRevision','kind','payload'].every(k=>Object.hasOwn(v,k))||!id(v.operationId)||!count(v.expectedRevision)||!['saveModel','publishModel','activateModel','adoptRecognitionCandidates','putObject','putRelation','publishObjectRelease'].includes(v.kind)||!object(v.payload)||!safeJson(v))return false;
 // Payloads are business data, but authority cannot be attached to their envelope.
 if(Object.keys(v.payload).some(k=>identities.has(k.replaceAll(/[-_]/g,'').toLowerCase())))return false;
 return true;
}
const exact=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
function validMappingCheck(v){
 if(!exact(v,['requestId','plan',...(Object.hasOwn(v??{},'previousRunId')?['previousRunId']:[])])||!uuid(v.requestId)||v.previousRunId!==undefined&&!uuid(v.previousRunId))return false;
 const p=v.plan,asset=object(p)&&Object.hasOwn(p,'assetId'),composite=object(p)&&Object.hasOwn(p,'identityColumnIds');
 if(!exact(p,['datasetId','sourceRunId','model','typeId',composite?'identityColumnIds':'identityColumnId','fields',...(object(p)&&Object.hasOwn(p,'ruleIds')?['ruleIds']:[]),...(object(p)&&Object.hasOwn(p,'relations')?['relations']:[]),...(asset?['assetId','assetRevision']:[])]))return false;
 if(!digest(p.datasetId)||!uuid(p.sourceRunId)||!exact(p.model,['modelId','version','digest'])||!id(p.model.modelId)||!id(p.model.version)||!digest(p.model.digest)||!id(p.typeId))return false;
 const unique=(items,key)=>new Set(items.map(key)).size===items.length,convert=x=>['string','number','boolean','date','enum','reference'].includes(x);
 const identityOk=composite?Array.isArray(p.identityColumnIds)&&p.identityColumnIds.length>=1&&p.identityColumnIds.length<=8&&unique(p.identityColumnIds,x=>x)&&p.identityColumnIds.every(id):id(p.identityColumnId);
 if(!identityOk)return false;
 if(asset&&(!(typeof p.assetId==='string'&&/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(p.assetId))||!count(p.assetRevision)))return false;
 if(!Array.isArray(p.fields)||p.fields.length>200||!unique(p.fields,f=>f?.propertyId)||!p.fields.every(f=>exact(f,['propertyId','columnId','conversion'])&&id(f.propertyId)&&id(f.columnId)&&convert(f.conversion)))return false;
 if(Object.hasOwn(p,'ruleIds')&&(!Array.isArray(p.ruleIds)||p.ruleIds.length>50||!unique(p.ruleIds,x=>x)||!p.ruleIds.every(id)))return false;
 if(Object.hasOwn(p,'relations')){
  if(!Array.isArray(p.relations)||p.relations.length>50||!unique(p.relations,r=>r?.relationId))return false;
  for(const r of p.relations){
   if(!exact(r,['relationId','foreignKeyColumnId','targetTypeId','targetIdentityColumnId',...(object(r)&&Object.hasOwn(r,'values')?['values']:[])])||!id(r.relationId)||!id(r.foreignKeyColumnId)||!id(r.targetTypeId)||!id(r.targetIdentityColumnId))return false;
   if(Object.hasOwn(r,'values')&&(!Array.isArray(r.values)||r.values.length>50||!unique(r.values,x=>x?.propertyId)||!r.values.every(x=>exact(x,['propertyId','columnId','conversion'])&&id(x.propertyId)&&id(x.columnId)&&convert(x.conversion))))return false;
  }
 }
 return true;
}
const errorCode=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&!/\p{Cc}/u.test(value);
function validCommandResult(value,command){
 if(!object(value)||value.operationId!==command.operationId)return false;
 if(value.state==='unknown')return exact(value,['state','operationId','reconciliationRequired'])&&value.reconciliationRequired===true;
 if(value.state==='rejected')return exact(value,['state','operationId','code'])&&errorCode(value.code);
 if(value.state==='conflict')return exact(value,['state','operationId','code',...(Object.hasOwn(value,'actualRevision')?['actualRevision']:[])])&&errorCode(value.code)&&(!Object.hasOwn(value,'actualRevision')||count(value.actualRevision));
 const already=Object.hasOwn(value,'already');
 if(value.state!=='committed'||!exact(value,['state','operationId','receipt',...(already?['already']:[])])||!exact(value.receipt,['kind','entityId','revision']))return false;
 if(already&&(value.already!==true||command.kind!=='publishModel'))return false;
 // Adoption reports the recognition task and the internal-channel revision the intent enqueued;
 // it never publishes, so there is no expectedRevision+1 relation to check here.
 if(command.kind==='adoptRecognitionCandidates')return id(value.receipt.entityId)&&value.receipt.kind===command.kind&&value.receipt.entityId===command.payload.taskId&&count(value.receipt.revision)&&value.receipt.revision>0;
 const entityId=command.kind==='putObject'?command.payload.objectId:command.kind==='putRelation'?command.payload.relationId:command.payload.modelId;
 // activateModel is a pointer move: its receipt reports the target revision, which is unrelated to
 // expectedRevision+1 (that pin only guards the current active record on the server).
 const revisionOk=already?value.receipt.revision===command.expectedRevision:command.kind==='activateModel'?count(value.receipt.revision)&&value.receipt.revision>0:value.receipt.revision===command.expectedRevision+1;
 return id(entityId)&&value.receipt.kind===command.kind&&value.receipt.entityId===entityId&&count(value.receipt.revision)&&value.receipt.revision>0&&revisionOk;
}
function validMappingResult(value,runId){
 if(!object(value)||value.operationId!=='mapping-'+runId)return false;
 if(value.state==='committed')return exact(value,['state','operationId','receipt'])&&exact(value.receipt,['kind','entityId','revision'])&&value.receipt.kind==='materializeObjects'&&value.receipt.entityId===runId&&value.receipt.revision===1;
 return validCommandResult(value,{operationId:'mapping-'+runId});
}
/**
 * A directory entry the active-model adapter is willing to act on; anything else is ignored.
 * `workspaceActive` is optional for backward compatibility, but when present it must be a strict
 * boolean and a true flag may never disagree with the per-model `active` pointer.
 */
function activeModelEntry(value){
 if(!object(value)||!id(value.modelId)||!id(value.version)||!count(value.revision)||value.revision<1||!digest(value.digest)||typeof value.active!=='boolean'||!['draft','published'].includes(value.status))return null;
 if(value.workspaceActive!==undefined&&typeof value.workspaceActive!=='boolean')return null;
 if(value.workspaceActive===true&&value.active!==true)return null;
 return {modelId:value.modelId,version:value.version,revision:value.revision,digest:value.digest,status:value.status,active:value.active,...(value.workspaceActive===undefined?{}:{workspaceActive:value.workspaceActive})};
}
/**
 * The semantic catalog is forwarded as an opaque projection, but the additive workspace marker
 * must be truthful when a backend emits it. Catalogs that omit both fields keep working unchanged.
 * Strictly boolean, `activeInModel` agrees with `active`, a true marker implies `active`, and at
 * most one entry may be the workspace model.
 */
function catalogWorkspaceMarkers(value){
 if(!object(value)||!Array.isArray(value.models))return true;
 let marked=0;
 for(const item of value.models){
  if(!object(item))continue;
  if(item.activeInModel!==undefined&&(typeof item.activeInModel!=='boolean'||item.activeInModel!==item.active))return false;
  if(item.workspaceActive===undefined)continue;
  if(typeof item.workspaceActive!=='boolean')return false;
  if(item.workspaceActive===true){if(item.active!==true||++marked>1)return false;}
 }
 return true;
}
/** Strict published ModelRecord binding: definition identity, revision and digest must all agree. */
function activeModelRecord(value,expectedModelId,selected){
 if(!object(value)||!object(value.definition)||!count(value.revision)||value.revision<1||value.status!=='published'||!digest(value.digest))return false;
 const definition=value.definition;
 return object(definition)&&definition.modelId===expectedModelId&&id(definition.modelId)&&id(definition.version)&&Array.isArray(definition.objectTypes)&&Array.isArray(definition.relationTypes)
  &&selected.modelId===definition.modelId&&selected.version===definition.version&&selected.revision===value.revision&&selected.digest===value.digest;
}
/** Fixed account-only transport. Backend injects workspace and derives every permission. */
/**
 * Contract `docs/api/2026-10-30-semantic-service-contract.md` promises `X-MetaOntoOS-Api-Version: 1`
 * on every semantic/kernel response, including refusals. The host used to drop the backend marker,
 * so keep the upstream value when it is present and fall back to the contract version otherwise.
 */
const apiVersion=response=>{const value=response?.headers?.get?.('x-metaontoos-api-version');return typeof value==='string'&&/^[0-9]{1,4}$/.test(value)?value:'1';};
const jsonHeaders=version=>({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-MetaOntoOS-Api-Version':version});
const retryAfterHeaders=response=>{const value=response?.headers?.get?.('retry-after');return typeof value==='string'&&/^[0-9]{1,6}$/.test(value)?{'Retry-After':value}:{};};
export function createSemanticApiHandler({config,authorize,origin,timeoutMs=15000}){
 return async(req,res)=>{
  const finish=(status,message)=>{closeIncompleteRequest(req,res);if(res.destroyed||res.writableEnded||res.headersSent)return;res.writeHead(status,jsonHeaders('1'));res.end(JSON.stringify({message}));};
  const rejected=authorize(req);if(rejected!==undefined)return finish(rejected,'需要当前工作台授权。');
  if(!config||config.authMode!=='account')return finish(503,'本体数据入口需要平台账号服务。');
  const callerOrigin=typeof origin==='function'?origin():origin;
  if(req.headers['sec-fetch-site']==='cross-site'||req.headers.origin&&req.headers.origin!==callerOrigin||req.method!=='GET'&&req.headers.origin!==callerOrigin)return finish(403,'仅允许当前工作台的同源操作。');
  if(Object.keys(req.headers).some(k=>identityHeader.test(k)))return finish(400,'调用者不能指定工作区或人员身份。');
  const cookie=sessionCookieHeader(req);if(!cookie)return finish(401,'请重新登录平台账号。');
  const raw=req.url;if(typeof raw!=='string'||raw.length>8192||/[\\\u0000-\u0020\u007f#]/.test(raw))return finish(400,'请求路径无效。');
  const isKernel=raw.startsWith(kernel+'/'),prefix=isKernel?kernel:semantic;if(!raw.startsWith(prefix+'/'))return finish(400,'请求路径无效。');
  const suffix=raw.slice(prefix.length),separator=suffix.indexOf('?'),path=separator<0?suffix:suffix.slice(0,separator);
  if(path.split('/').some(s=>s==='.'||s==='..'))return finish(400,'请求路径无效。');
  const target=route(path,isKernel);if(!target)return finish(400,'本体数据接口路径无效。');if(req.method!==target.method)return finish(405,'此接口不支持该操作。');
  if(separator>=0&&!validQuery(target.kind,suffix.slice(separator+1))||separator<0&&['page','paths','table','mapping-coverage'].includes(target.kind))return finish(400,'本体数据查询参数无效。');
  const abort=new AbortController(),disconnected=()=>{if(!res.writableEnded)abort.abort();};req.once('aborted',disconnected);res.once('close',disconnected);
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(timeoutMs)]);
  let operationId,command,dispatched=false,knownHttpStatus;
  const unavailable=(status,message)=>{
   if(knownHttpStatus!==undefined)return finish(knownHttpStatus,message);
   if(!dispatched||operationId===undefined)return finish(status,message);
   if(res.destroyed||res.writableEnded||res.headersSent)return;
   res.writeHead(200,jsonHeaders('1'));
   res.end(JSON.stringify({state:'unknown',operationId,reconciliationRequired:true}));
  };
  const readKernel=async path=>{
   const response=await fetch(config.origin+path,{method:'GET',credentials:'omit',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Cookie:cookie,Origin:callerOrigin},redirect:'error',signal});
   const parts=[];let size=0;for await(const part of response.body??[]){size+=part.length;if(size>2*1024*1024){abort.abort();return null;}parts.push(part);}
   if(response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')return null;
   try{const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));return safeJson(value)?{status:response.status,value}:null;}catch{return null;}
  };
  /**
   * Read-only adapter for one active published model.
   *
   * No new backend kernel route is introduced: the adapter composes the existing model directory
   * (`GET /api/ontology/kernel/models`) with the immutable version read. ADR 0024: a type id may
   * name the model explicitly; without one the host keeps the private workspace binding. Every
   * permission is still derived by the backend from the forwarded session.
   */
  const readActiveModel=async(typeId)=>{
   const expected=typeId??config.workspaceId;
   if(!id(expected))return finish(503,'本体数据入口尚未绑定工作区模型。');
   let selected;
   // A directory may expose several active model ids; only the requested identity is selected, so no
   // active pointer is guessed from ordering. ADR 0024 directory growth: the walk follows
   // `pagination.totalPages` (this workspace listed 612 versions over 13 pages on 2026-12-11) and
   // refuses to pretend a type is missing when the directory exceeds the 40-page scan bound.
   for(let page=1;!selected;page++){
    if(page>maxDirectoryPages)return finish(503,directoryLimitMessage);
    const directory=await readKernel('/api/ontology/kernel/models?page='+page+'&pageSize=50');
    if(!directory)return finish(502,'本体数据服务响应无效。');
    if(directory.status!==200)return finish([401,403,404].includes(directory.status)?directory.status:502,'当前账号无法读取已发布模型目录。');
    const body=directory.value;
    if(!object(body)||body.engine!=='neo4j'||!Array.isArray(body.items)||!object(body.pagination)||!count(body.pagination.totalPages))return finish(502,'本体数据服务响应无效。');
    if(body.pagination.totalPages>maxDirectoryPages)return finish(503,directoryLimitMessage);
    for(const raw of body.items){
     const entry=activeModelEntry(raw);
     if(!entry||entry.modelId!==expected||!entry.active||entry.status!=='published')continue;
     // The workspace marker only applies to the legacy workspace path. A type identity is exhaustive.
     if(typeId===undefined&&entry.workspaceActive!==undefined&&entry.workspaceActive!==true)continue;
     selected=entry;break;
    }
    if(page>=body.pagination.totalPages)break;
   }
   if(!selected)return finish(404,typeId===undefined?'当前工作区没有可读取的已发布 active 模型。':'该对象类型没有可读取的已发布版本。');
   if(abort.signal.aborted)return;
   const detail=await readKernel('/api/ontology/kernel/models/'+encodeURIComponent(selected.modelId)+'/versions/'+encodeURIComponent(selected.version));
   if(!detail)return finish(502,'本体数据服务响应无效。');
   if(detail.status!==200)return finish([401,403,404].includes(detail.status)?detail.status:502,'active 本体版本不可读取。');
   if(!activeModelRecord(detail.value,expected,selected))return finish(502,'本体数据服务响应与工作区模型不一致。');
   return detail.value;
  };
  /**
   * Resolve one type's latest published version from the same whole-directory walk.
   *
   * The outcome is tagged so an unscannable or unreadable directory can never masquerade as "no
   * such type": `found`, `absent`, `limit` (beyond 40 pages / 2000 versions), `failed` (upstream
   * refused) and `invalid` (malformed directory). This workspace already lists 612 versions over
   * 13 pages, so the old fixed ten-page window reported real types as absent.
   */
  const resolveTypeVersion=async typeId=>{
   for(let page=1;page<=maxDirectoryPages;page++){
    const directory=await readKernel('/api/ontology/kernel/models?page='+page+'&pageSize=50');
    if(!directory)return {state:'invalid'};
    if(directory.status!==200)return {state:'failed',status:directory.status};
    const body=directory.value;
    if(!object(body)||!Array.isArray(body.items)||!object(body.pagination)||!count(body.pagination.totalPages))return {state:'invalid'};
    if(body.pagination.totalPages>maxDirectoryPages)return {state:'limit'};
    for(const raw of body.items){
     const entry=activeModelEntry(raw);
     if(entry&&entry.modelId===typeId&&entry.active&&entry.status==='published')return {state:'found',version:entry.version};
    }
    if(page>=body.pagination.totalPages)return {state:'absent'};
   }
   return {state:'limit'};
  };
  try{
   let body;if(['command','model-check','mapping-check','mapping-action'].includes(target.kind)){
    if(String(req.headers['content-type']??'').split(';',1)[0].trim().toLowerCase()!=='application/json')return finish(415,'请使用 JSON 业务请求。');
    // Only `/commands` may carry the wider envelope; `model-check`/`mapping-*` keep 256 KiB.
    const readLimit=target.kind==='command'?modelSaveBytes:maxCommandBytes,tooLarge=readLimit===modelSaveBytes?modelTooLarge:commandTooLarge;
    const declared=Number(req.headers['content-length']);
    if(Number.isFinite(declared)&&declared>readLimit)return finish(413,tooLarge);
    try{body=await readRequestBody(req,readLimit,signal);}catch(e){return finish(signal.aborted?503:e.status??400,e.status===413?tooLarge:'请求读取失败。');}
    let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch{const large=body.length>maxCommandBytes;return finish(large?413:400,large?commandTooLarge:'本体维护请求无效。');}
    // The kind is only knowable after parsing: saveModel alone may exceed the legacy envelope, so
    // every other command over 256 KiB is rejected here, before anything is forwarded upstream.
    if(body.length>commandLimit(value))return finish(413,commandTooLarge);
    if(target.kind==='command'){if(!validCommand(value))return finish(400,'本体维护请求字段无效。');command=value;operationId=value.operationId;}
    else if(target.kind==='model-check'){if(!exact(value,['expectedRevision'])||!count(value.expectedRevision))return finish(400,'模型校验字段无效。');}
    else if(target.kind==='mapping-check'){if(!validMappingCheck(value))return finish(400,'对象映射预检字段无效。');}
    else{if(!exact(value,['revision'])||!count(value.revision))return finish(400,'对象映射执行字段无效。');operationId='mapping-'+target.runId;}
   }
   const nextRejected=authorize(req);if(nextRejected!==undefined)return finish(nextRejected,'当前工作台授权已失效。');
   if(target.kind==='active-model'){
    const query=separator>=0?new URLSearchParams(suffix.slice(separator+1)):null;
    const value=await readActiveModel(query?.get('typeId')??undefined);
    if(value===undefined)return;
    // Recheck admission after the read, exactly like the generic read path below.
    const finalRejected=authorize(req);if(finalRejected!==undefined)return finish(finalRejected,'当前工作台授权已失效。');
    if(res.destroyed||res.writableEnded)return;
    res.writeHead(200,jsonHeaders('1'));
    res.end(JSON.stringify(value));return;
   }
   // ADR 0024: a page, path or table read may name its identity with typeId (+ optional typeVersion).
   // The legacy (modelId, version) shape is forwarded unchanged; a type identity is resolved against
   // the type's own active pointer and rewritten to the backend's model contract.
   let forwardSuffix=suffix;
   if(!isKernel&&(target.kind==='page'||target.kind==='paths'||target.kind==='table')&&separator>=0){
    const params=new URLSearchParams(suffix.slice(separator+1));
    if(!params.has('modelId')&&params.has('typeId')){
     const typeId=params.get('typeId'),pinned=params.has('typeVersion');
     const resolved=pinned?{state:'found',version:params.get('typeVersion')}:await resolveTypeVersion(typeId);
     if(resolved.state==='limit')return finish(503,directoryLimitMessage);
     if(resolved.state==='invalid')return finish(502,'本体数据服务响应无效。');
     if(resolved.state==='failed')return finish([401,403,404].includes(resolved.status)?resolved.status:502,'当前账号无法读取已发布模型目录。');
     if(!resolved.version)return finish(404,'该对象类型没有可读取的已发布版本。');
     params.delete('typeVersion');
     // A table names its type explicitly, so the rewritten model identity keeps it; page and path
     // reads keep their historical shape, where typeId was only a filter inside the model.
     if(target.kind!=='table')params.delete('typeId');
     const rewritten=new URLSearchParams();
     rewritten.set('modelId',typeId);rewritten.set('version',resolved.version);
     for(const [key,value]of params)rewritten.append(key,value);
     forwardSuffix=path+'?'+rewritten.toString();
    }
   }
   dispatched=target.kind==='command'||target.kind==='mapping-action';
   const response=await fetch(config.origin+(isKernel?'/api/ontology/kernel':'/api/data/semantic')+forwardSuffix,{method:req.method,credentials:'omit',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Cookie:cookie,...(body?{'Content-Type':'application/json',Origin:callerOrigin}:{})},body,redirect:'error',signal});
   if(!response.ok)knownHttpStatus=response.status;
   const parts=[];let size=0;for await(const part of response.body??[]){size+=part.length;if(size>2*1024*1024){abort.abort();return unavailable(502,'响应超过 2 MiB，请缩小页面后重试。');}parts.push(part);}
   if(response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')return unavailable(502,'本体数据服务响应无效。');
   let payload,value;try{payload=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts));value=JSON.parse(payload);if(!safeJson(value))throw Error();}catch{return unavailable(502,'本体数据服务响应无效。');}
   if(!isKernel&&path==='/catalog'&&!catalogWorkspaceMarkers(value))return unavailable(502,'本体数据服务响应无效。');
   if(dispatched&&response.ok&&!(target.kind==='mapping-action'?validMappingResult(value,target.runId):validCommandResult(value,command)))return unavailable(502,'本体维护回执与请求不一致。');
   // Never replace a known command receipt after dispatch; backend holds its authorization lease.
   if(!dispatched){const finalRejected=authorize(req);if(finalRejected!==undefined)return finish(finalRejected,'当前工作台授权已失效。');}
   if(res.destroyed||res.writableEnded)return;res.writeHead(response.status,{...jsonHeaders(apiVersion(response)),...retryAfterHeaders(response)});res.end(payload);
  }catch{if(!res.destroyed)unavailable(503,'本体数据服务暂不可用，请重试。');}finally{req.off('aborted',disconnected);res.off('close',disconnected);}
 };
}
export async function registerSemanticApiHost(ctx,{packageRoot,config:providedConfig}){
 const config=providedConfig===undefined?await readOntologyApiConfig(packageRoot):providedConfig;
 const handler=createSemanticApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});
 for(const prefix of [semantic,kernel])ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler}));return config?.authMode==='account';
}
