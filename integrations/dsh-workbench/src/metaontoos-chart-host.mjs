import {ontologyChart,providedChart,validateAgentChart} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
import {ontologyPath,validateAgentPath} from '../../../frontend/packages/workbench/src/contracts/agent-path.mjs';
import {boundedJson} from './recognition-inference.mjs';
import {registerMetaOntoOSObjectQuery} from './metaontoos-object-query-host.mjs';
import {registerMetaOntoOSApplication} from './metaontoos-application-host.mjs';

const fail=(message='图表请求无效。',code='INVALID_CHART',status=422)=>Object.assign(new Error(message),{code,status});
const pathFail=(message='图谱路径请求无效。',code='INVALID_PATH',status=422)=>Object.assign(new Error(message),{code,status});
const instanceFail=(message='对象数据查询无效。',code='INVALID_OBJECT_DATA',status=422)=>Object.assign(new Error(message),{code,status});
const objectChartFail=(message='对象实体数据图表请求无效。',code='INVALID_OBJECT_CHART',status=422)=>Object.assign(new Error(message),{code,status});
const typeReadError=(message,code,status)=>Object.assign(new Error(message),{code,...(status===undefined?{}:{status})});
const objectValue=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const objectReadCodes=['PERSONAL_RUNTIME_UNAVAILABLE','PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_FORBIDDEN'];
/** A runtime outage is not a business-permission denial; keep the two messages distinguishable to the agent. */
const readDenied=error=>['MODEL_READ_DENIED','PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_FORBIDDEN','FORBIDDEN'].includes(error?.code)||[401,403].includes(error?.status);
const readDeniedMessage='当前账号无法读取内核已发布的本体模型，请核对登录、业务权限与 active 版本。';
const typeReadDeniedMessage='当前账号无法读取对象类型定义或其实体数据，请核对登录与业务权限。';
const readUnavailableMessage='本体或数据服务暂时不可用，请稍后重试。';
const typeUnavailableMessage='对象类型不存在或没有已发布版本。';
const typeFirstMessage='当前按对象类型读取：请先用 metaontoos_list_object_types 选择对象类型，再用 metaontoos_object_chart 读取实体数据。';
const directoryTooLargeMessage='对象类型版本目录超过可扫描的 40 页（2000 个版本），请用 typeVersion 指定对象类型版本后重试。';
const invalidResponseMessage='内核对象类型响应无效，请稍后重试。';
const incompleteDataMessage='实体数据在读取过程中中断，不能作为完整结果，请缩小范围后重试。';
const exactArgs=(args,names)=>{if(!objectValue(args)||Object.keys(args).some(key=>!names.includes(key)))throw fail();};
const modelIdPattern=/^[A-Za-z0-9_-]{1,128}$/,typeIdPattern=/^[A-Za-z0-9_-]{1,160}$/,typeVersionPattern=/^[A-Za-z0-9_.-]{1,128}$/,propertyIdPattern=/^[A-Za-z0-9_.:-]{1,200}$/,digestPattern=/^[a-f0-9]{64}$/;
const propertyKinds=new Set(['string','number','boolean','date','enum','reference']);
const safeCount=value=>Number.isSafeInteger(value)&&value>=0&&value<=10000000;
const semanticSafeCodes=new Set([...objectReadCodes,'SEMANTIC_REVISION_CHANGED','MODEL_NOT_FOUND','SEMANTIC_UNCONFIGURED']);
const directoryPageSize=50,directoryMaxPages=40;
const tablePageSize=1000,tableMaxPages=5,objectPageSize=50,objectMaxPages=20;
const listTypesLimit=200;
const kernelReadTimeoutMs=15000,dataReadTimeoutMs=20000;
// A route that predates the table projection (or the personal-runtime broker before it admits the
// route) answers 404/405/501/503; the bounded object page is the compatible read path then.
const tableFallbackStatuses=new Set([400,404,405,501,503]);
/**
 * Stable failure categories for one kernel/data read. The backend message never reaches the agent:
 * only a whitelisted machine code survives, so no debug text or credential fragment is forwarded.
 */
function httpFailure(result,{notFoundMessage=readUnavailableMessage,notFoundCode='MODEL_READ_UNAVAILABLE'}={}){
 const payload=result.payload;
 if(objectReadCodes.includes(payload?.code))return typeReadError('对象类型读取被拒绝。',payload.code,result.status);
 if(result.status===401||result.status===403)return typeReadError(typeReadDeniedMessage,'MODEL_READ_DENIED',result.status);
 if(result.invalid)return typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
 if(result.status===404)return typeReadError(notFoundMessage,notFoundCode,404);
 if(result.status===409)return typeReadError('数据在读取期间发生变化，请重试。','SEMANTIC_REVISION_CHANGED',409);
 return typeReadError(readUnavailableMessage,'MODEL_READ_UNAVAILABLE',result.status===503?503:502);
}
/**
 * Bounded JSON transport for the kernel and semantic data routes. A timeout is reported as an
 * outage, never as a permission denial, and every request carries the session binding cookie only
 * through the caller-supplied binding (never through arguments or the tool response).
 */
function createApiReader({config,origin},binding,signal,base,{timeoutMs=kernelReadTimeoutMs}={}){
 return async path=>{
  let response;
  try{
   response=await fetch(config.origin+base+path,{method:'GET',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Origin:origin,...(binding.cookie?{Cookie:binding.cookie}:{})},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)])});
  }catch(error){
   if(signal.aborted)throw error;
   throw typeReadError(readUnavailableMessage,'MODEL_READ_UNAVAILABLE',503);
  }
  signal.throwIfAborted();
  if(!response.ok){
   let payload;
   try{if(response.headers.get('content-type')?.includes('application/json'))payload=await boundedJson(response.body,64*1024,signal);else await response.body?.cancel();}catch(error){if(signal.aborted)throw error;}
   return {ok:false,status:response.status,payload};
  }
  if(!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();return {ok:false,status:response.status,invalid:true};}
  let value;
  try{value=await boundedJson(response.body,24*1024*1024,signal);}catch(error){if(signal.aborted)throw error;return {ok:false,status:response.status,invalid:true};}
  signal.throwIfAborted();
  return {ok:true,status:response.status,value};
 };
}
const typeNameOk=value=>typeof value==='string'&&value.trim().length>0&&value.length<=200&&!/[\x00-\x1f\x7f]/.test(value);
/** One directory entry, normalized to the fields the type-first reader relies on. */
function directoryEntry(value){
 if(!objectValue(value))return null;
 const {modelId,version,digest,revision,status,active}=value;
 if(typeof modelId!=='string'||!modelIdPattern.test(modelId)||typeof version!=='string'||!typeVersionPattern.test(version)||typeof digest!=='string'||!digestPattern.test(digest)||!Number.isSafeInteger(revision)||revision<1||!['draft','published'].includes(status)||typeof active!=='boolean')return null;
 return {modelId,version,digest,revision,status,active,...(typeNameOk(value.objectTypeName)?{objectTypeName:value.objectTypeName.trim()}:{})};
}
/**
 * ADR 0024: the kernel directory lists one entry per published/draft version and keeps the active
 * pointer per modelId (the object type), not per workspace. The directory is paged by its own
 * `pagination.totalPages` up to a fixed bound, and pages are cached so several type lookups in one
 * tool call share the same reads.
 */
function createTypeDirectory(read){
 const pages=new Map();let totalPages=null,total=null;
 const load=async page=>{
  const cached=pages.get(page);if(cached)return cached;
  const result=await read('/models?page='+page+'&pageSize='+directoryPageSize);
  if(!result.ok)throw httpFailure(result);
  const body=result.value;
  if(!objectValue(body)||!Array.isArray(body.items)||!objectValue(body.pagination)||!Number.isSafeInteger(body.pagination.totalPages)||body.pagination.totalPages<1||!Number.isSafeInteger(body.pagination.total)||body.pagination.total<1||!safeCount(body.pagination.total))throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
  if(body.engine!==undefined&&body.engine!=='neo4j')throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
  const items=body.items.map(directoryEntry);
  // A malformed entry is a broken response, not a missing type: never silently shrink the catalog.
  if(items.some(item=>item===null))throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
  const value={items,totalPages:body.pagination.totalPages,total:body.pagination.total};
  pages.set(page,value);
  if(totalPages===null){totalPages=value.totalPages;total=value.total;}
  return value;
 };
 return {
  /** Resolve the first entry matching `predicate`, or null when the whole catalog was scanned. */
  async find(predicate){
   for(let page=1;page<=directoryMaxPages;page++){
    if(totalPages!==null&&page>totalPages)break;
    const {items}=await load(page);
    const found=items.find(predicate);
    if(found)return found;
    if(totalPages!==null&&page>=totalPages)break;
   }
   // A catalog larger than the scan bound cannot prove absence; say so instead of returning a 404.
   if(totalPages!==null&&totalPages>directoryMaxPages)throw typeReadError(directoryTooLargeMessage,'MODEL_DIRECTORY_TOO_LARGE',502);
   return null;
  },
  async scan(visit){
   let scannedPages=0;
   for(let page=1;page<=directoryMaxPages;page++){
    if(totalPages!==null&&page>totalPages)break;
    const {items}=await load(page);scannedPages++;
    for(const item of items)visit(item);
    if(totalPages!==null&&page>=totalPages)break;
   }
   return {scannedPages,complete:totalPages!==null&&scannedPages>=totalPages,totalPages,total};
  },
  info(){return {scannedPages:pages.size,totalPages,total};}
 };
}
/**
 * Validate one immutable published ModelRecord as an ADR 0024 type model: the definition must name
 * exactly one object type whose id is the model id. The returned type carries only properties the
 * chart tools can reason about, so malformed entries cannot smuggle arbitrary values into a chart.
 */
function typeRecord(record,expected){
 if(!objectValue(record)||record.status!=='published')return null;
 const definition=record.definition;
 if(!objectValue(definition)||definition.modelId!==expected.typeId||definition.version!==expected.version)return null;
 if(!Array.isArray(definition.objectTypes)||definition.objectTypes.length!==1)return null;
 const type=definition.objectTypes[0];
 if(!objectValue(type)||type.id!==expected.typeId)return null;
 if(!Number.isSafeInteger(record.revision)||record.revision<1||typeof record.digest!=='string'||!digestPattern.test(record.digest))return null;
 if(expected.revision!==undefined&&record.revision!==expected.revision)return null;
 if(expected.digest!==undefined&&record.digest!==expected.digest)return null;
 const properties=Array.isArray(type.properties)?type.properties.filter(property=>objectValue(property)&&typeof property.id==='string'&&propertyIdPattern.test(property.id)&&propertyKinds.has(property.kind)).map(property=>({id:property.id,kind:property.kind,name:typeNameOk(property.name)?property.name.trim():property.id})):[];
 const relationTypes=Array.isArray(definition.relationTypes)?definition.relationTypes.filter(relation=>objectValue(relation)&&typeof relation.id==='string'&&modelIdPattern.test(relation.id)).map(relation=>({id:relation.id,from:typeof relation.from==='string'&&typeIdPattern.test(relation.from)?relation.from:undefined,to:typeof relation.to==='string'&&typeIdPattern.test(relation.to)?relation.to:undefined,roles:Array.isArray(relation.roles)?relation.roles:[]})):[];
 return {id:type.id,name:typeNameOk(type.name)?type.name.trim():type.id,key:typeof type.key==='string'&&type.key.length>0&&type.key.length<=200?type.key:undefined,properties,relationTypes};
}
/** Resolve the type's active published version first, then read that immutable revision. */
async function readTypeModel(read,directory,typeId,typeVersion){
 if(typeVersion!==undefined){
  if(!typeIdPattern.test(typeId)||!typeVersionPattern.test(typeVersion))throw typeReadError('对象类型或版本标识无效。','INVALID_TYPE_IDENTITY',422);
  const result=await read('/models/'+encodeURIComponent(typeId)+'/versions/'+encodeURIComponent(typeVersion));
  if(!result.ok)throw httpFailure(result,{notFoundMessage:typeUnavailableMessage,notFoundCode:'OBJECT_TYPE_NOT_FOUND'});
  // An explicit version is only usable when it is the published type revision; a draft is "not
  // published yet" (404), not a malformed response.
  if(!objectValue(result.value)||result.value.status!=='published')throw typeReadError(typeUnavailableMessage,'OBJECT_TYPE_NOT_FOUND',404);
  const type=typeRecord(result.value,{typeId,version:typeVersion});
  if(!type)throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
  const record=result.value;
  return {record,modelRef:{modelId:typeId,version:typeVersion,digest:record.digest,revision:record.revision},type,name:type.name};
 }
 // ADR 0024: read the kernel's exact per-type active pointer. A directory scan could take 13 page
 // requests per tool call and race with the semantic rate limit; one pointer read cannot select a
 // neighbouring type either.
 const result=await read('/models/active?typeId='+encodeURIComponent(typeId));
 if(!result.ok)throw httpFailure(result,{notFoundMessage:typeUnavailableMessage,notFoundCode:'OBJECT_TYPE_NOT_FOUND'});
 const record=result.value;
 if(record===null||record===undefined||!objectValue(record)||record.status!=='published')throw typeReadError(typeUnavailableMessage,'OBJECT_TYPE_NOT_FOUND',404);
 const version=record.definition?.version;
 if(typeof version!=='string'||!typeVersionPattern.test(version))throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
 const type=typeRecord(record,{typeId,version,revision:record.revision,digest:record.digest});
 if(!type)throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
 return {record,modelRef:{modelId:typeId,version,digest:record.digest,revision:record.revision},type,name:type.name};
}
/**
 * Validate one `GET /api/data/semantic/objects` page before any number reaches the agent. The item
 * sample is bounded per caller: instance summaries need 3–5 rows, the entity chart needs a full page.
 */
function semanticPage(value,maxItems=5){
 if(!objectValue(value)||!Array.isArray(value.items))return null;
 const model=value.model,pagination=value.pagination;
 if(!objectValue(model)||!modelIdPattern.test(String(model.modelId??''))||!typeVersionPattern.test(String(model.version??''))||!digestPattern.test(String(model.digest??'')))return null;
 if(!objectValue(pagination)||!safeCount(pagination.total)||!Number.isSafeInteger(pagination.page)||pagination.page<1||!Number.isSafeInteger(pagination.pageSize)||pagination.pageSize<1||pagination.pageSize>50)return null;
 if(typeof value.dataRevision!=='string'||typeof value.authorizationRevision!=='string')return null;
 const items=value.items.slice(0,maxItems).map(item=>{
  if(!objectValue(item)||typeof item.objectId!=='string'||!item.objectId||item.objectId.length>160||typeof item.typeId!=='string'||!item.typeId||item.typeId.length>160||!Number.isSafeInteger(item.revision)||!objectValue(item.values))return null;
  const values={};for(const [key,raw] of Object.entries(item.values).slice(0,200)){if(typeof key!=='string'||!propertyIdPattern.test(key))continue;if(typeof raw==='string'||typeof raw==='number'||typeof raw==='boolean'||raw===null)values[key]=raw;}
  const source=objectValue(item.source)?item.source:null;
  return {objectId:item.objectId,revision:item.revision,typeId:item.typeId,values,source:source?{kind:source.kind,assetId:source.assetId,datasetId:source.datasetId,row:source.row,inputDigest:source.inputDigest,mappingRunId:source.mappingRunId,batchId:source.batchId}:null};
 }).filter(Boolean);
 return {model:{modelId:String(model.modelId),version:String(model.version),digest:String(model.digest)},total:pagination.total,page:pagination.page,pageSize:pagination.pageSize,totalPages:Number.isSafeInteger(pagination.totalPages)?pagination.totalPages:null,dataRevision:value.dataRevision,authorizationRevision:value.authorizationRevision,items};
}
/** Validate one semantic table page; every cell is a string and must line up with the columns. */
function semanticTablePage(value,modelRef){
 if(!objectValue(value))return null;
 const model=value.model;
 if(!objectValue(model)||model.modelId!==modelRef.modelId||model.version!==modelRef.version||model.digest!==modelRef.digest)return null;
 if(!safeCount(value.total))return null;
 if(!Array.isArray(value.columns)||value.columns.length<1||value.columns.length>400)return null;
 const columns=[],seen=new Set();
 for(const column of value.columns){
  if(!objectValue(column)||typeof column.id!=='string'||!propertyIdPattern.test(column.id)||seen.has(column.id)||!['string','number','boolean'].includes(column.type))return null;
  seen.add(column.id);columns.push({id:column.id,type:column.type,name:typeNameOk(column.name)?column.name.trim():column.id});
 }
 if(!Array.isArray(value.rows)||value.rows.length>tablePageSize)return null;
 const rows=[];
 for(const row of value.rows){
  if(!objectValue(row)||!Array.isArray(row.values)||row.values.length!==columns.length||row.values.some(cell=>typeof cell!=='string'))return null;
  rows.push(row.values);
 }
 return {columns,rows,total:value.total};
}
/** Semantic instances already carry their source row; expose a bounded sample and its file provenance. */
function instanceData(instances){
 const items=Array.isArray(instances?.items)?instances.items:[];
 const files=[];const seen=new Set();
 for(const item of items){const source=item?.source;if(!source||!source.assetId)continue;
  const key=[source.assetId,source.datasetId,source.row].join('|');if(seen.has(key))continue;seen.add(key);
  files.push({assetId:source.assetId,datasetId:source.datasetId??null,row:Number.isSafeInteger(source.row)?source.row:null,batchId:source.batchId??null});
 }
 return {totalRows:instances?instances.total:null,files,filesAvailable:files.length>0,samples:items,mode:'semantic-object',modeLabel:'数据中心语义对象契约',...(instances?{instances}:{})};
}
/** Read the type's workbench definition partition for source bindings and its display name. */
function definitionSource(record,typeId){
 const sections=objectValue(record?.definition?.sections)?record.definition.sections:null;
 const source=objectValue(sections?.source)?sections.source:null;
 if(!source)return {object:null,bindings:[],sources:[]};
 const working=objectValue(source.working)?source.working:{};
 const objects=Array.isArray(working.objects)?working.objects:Array.isArray(source.objects)?source.objects:[];
 const bindings=Array.isArray(working.bindings)?working.bindings:Array.isArray(source.bindings)?source.bindings:[];
 const sources=Array.isArray(source.sources)?source.sources:[];
 const object=objects.find(item=>objectValue(item)&&item.id===typeId)??null;
 return {object,bindings:bindings.filter(item=>objectValue(item)&&item.objectId===typeId),sources};
}
function objectBindings(bindings,sources){
 return bindings.map(item=>{
  const source=sources.find(value=>value?.id===item.sourceId);
  return {id:item.id,name:item.name,sourceId:item.sourceId,sourceName:source?.name||item.sourceId,sourceMode:source?.mode||item.assetRef?.provider||'unknown',sourceEntity:item.sourceEntity,mappings:Array.isArray(item.mappings)?item.mappings.length:0};
 });
}
const numberValue=value=>{
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value==='string'&&value.trim()!==''&&/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value.trim())){const parsed=Number(value);return Number.isFinite(parsed)?parsed:null;}
 return null;
};
const textValue=value=>typeof value==='string'||typeof value==='number'||typeof value==='boolean'?String(value):undefined;
const sanitize=text=>text.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim();
const clipLabel=(text,max)=>{const value=sanitize(String(text));return value.length>max?value.slice(0,max-1)+'…':value;};
const cleanLabel=(value,fallback)=>{
 const text=textValue(value);
 if(text===undefined)return fallback;
 const cleaned=sanitize(text);
 if(!cleaned)return fallback;
 return cleaned.length>120?cleaned.slice(0,119)+'…':cleaned;
};
const clipTitle=text=>{const value=sanitize(String(text));return value.length>200?value.slice(0,199)+'…':value||'对象实体数据图表';};
const objectIdTarget=value=>typeof value==='string'&&typeIdPattern.test(value)?value:undefined;
/**
 * Read entity rows type-first. The semantic table route is preferred because it projects exactly one
 * type version and reports `total`; an older backend (or the personal-runtime broker before it admits
 * the route) answers 404 and the paged object contract takes over. Both paths are bounded and state
 * `totalRows/scannedRows/complete` so a capped scan is never presented as the full set.
 */
function tableUnavailable(){return typeReadError('语义表读取暂不可用。','SEMANTIC_TABLE_UNAVAILABLE',404);}
async function readTableRows(read,modelRef){
 const rows=[];let total=null;
 for(let page=0;page<tableMaxPages;page++){
  const offset=page*tablePageSize;
  if(total!==null&&offset>=total)break;
  const query='?modelId='+encodeURIComponent(modelRef.modelId)+'&version='+encodeURIComponent(modelRef.version)+'&typeId='+encodeURIComponent(modelRef.modelId)+'&limit='+tablePageSize+'&offset='+offset;
  const result=await read('/table'+query);
  if(!result.ok){
   if(rows.length===0&&(result.invalid||tableFallbackStatuses.has(result.status)))throw tableUnavailable();
   if(result.status===401||result.status===403)throw typeReadError(typeReadDeniedMessage,'MODEL_READ_DENIED',result.status);
   if(rows.length===0)throw httpFailure(result);
   throw typeReadError(incompleteDataMessage,'OBJECT_DATA_INCOMPLETE',502);
  }
  const pageValue=semanticTablePage(result.value,modelRef);
  if(!pageValue)throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
  if(total===null)total=pageValue.total;
  else if(total!==pageValue.total)throw typeReadError('实体数据在读取期间发生变化，请重试。','SEMANTIC_REVISION_CHANGED',409);
  const byId=pageValue.columns.reduce((map,column,index)=>{map[column.id]=pageValue.rows.map(row=>row[index]);return map;},Object.create(null));
  for(let index=0;index<pageValue.rows.length;index++){
   const objectId=byId.objectId?.[index];
   const values={};for(const column of pageValue.columns)values[column.id]=byId[column.id][index];
   rows.push({objectId:typeof objectId==='string'?objectId:undefined,values});
  }
  if(rows.length>=total)break;
  if(pageValue.rows.length<tablePageSize)break;
 }
 const scanned=Math.min(rows.length,total??rows.length);
 return {rows:rows.slice(0,scanned),total:total??rows.length,scanned,complete:scanned>=total,readMode:'table'};
}
async function readObjectRows(read,modelRef){
 const rows=[];let total=null;
 for(let page=1;page<=objectMaxPages;page++){
  const query='?modelId='+encodeURIComponent(modelRef.modelId)+'&version='+encodeURIComponent(modelRef.version)+'&typeId='+encodeURIComponent(modelRef.modelId)+'&page='+page+'&pageSize='+objectPageSize;
  const result=await read('/objects'+query);
  if(!result.ok){
   if(result.status===401||result.status===403)throw typeReadError(typeReadDeniedMessage,'MODEL_READ_DENIED',result.status);
   if(rows.length===0)throw httpFailure(result,{notFoundMessage:typeUnavailableMessage,notFoundCode:'OBJECT_TYPE_NOT_FOUND'});
   throw typeReadError(incompleteDataMessage,'OBJECT_DATA_INCOMPLETE',502);
  }
  const pageValue=semanticPage(result.value,objectPageSize);
  if(!pageValue)throw typeReadError(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
  if(pageValue.model.modelId!==modelRef.modelId||pageValue.model.version!==modelRef.version||pageValue.model.digest!==modelRef.digest)throw typeReadError('语义对象页与解析出的对象类型版本不一致。','OBJECT_DATA_MODEL_MISMATCH',502);
  if(total===null)total=pageValue.total;
  else if(total!==pageValue.total)throw typeReadError('实体数据在读取期间发生变化，请重试。','SEMANTIC_REVISION_CHANGED',409);
  for(const item of pageValue.items)rows.push({objectId:item.objectId,values:item.values});
  if(rows.length>=total)break;
  if(pageValue.items.length<objectPageSize)break;
 }
 const scanned=Math.min(rows.length,total??rows.length);
 return {rows:rows.slice(0,scanned),total:total??rows.length,scanned,complete:scanned>=total,readMode:'objects'};
}
async function readEntityRows(read,modelRef){
 try{return await readTableRows(read,modelRef);}
 catch(error){if(error?.code!=='SEMANTIC_TABLE_UNAVAILABLE')throw error;return readObjectRows(read,modelRef);}
}
/**
 * Resolve the charted property from the type definition before any entity row is fetched: a wrong
 * property id or kind is an argument error, not a reason to scan the semantic store.
 */
function resolveChartSelection(type,request){
 const requestedId=request.mode==='entities'?request.propertyId:request.groupBy;
 const property=type.properties.find(item=>item.id===requestedId);
 if(!property)throw objectChartFail(`对象类型 ${type.id} 不包含属性 ${requestedId}。`,'OBJECT_CHART_PROPERTY_INVALID');
 if(request.mode==='entities'&&property.kind!=='number')throw objectChartFail(`属性 ${requestedId} 不是数值属性，无法按数值排序。`,'OBJECT_CHART_PROPERTY_INVALID');
 // A name-like string property is the human label; otherwise the first string property, otherwise
 // the object id. Nothing from the row is trusted as HTML or as a navigation target.
 const labelProperty=request.mode==='entities'?type.properties.find(item=>item.kind==='string'&&/名称|name/i.test(item.name+' '+item.id))??type.properties.find(item=>item.kind==='string')??null:null;
 return {property,labelProperty};
}
/** Turn a verified entity row set into the strict agent-chart contract. */
function buildObjectChart({resolved,request,selection,dataSet,readAt}){
 const {modelRef,name}=resolved;
 const {property,labelProperty}=selection;
 const totalRows=dataSet.total,scannedRows=dataSet.scanned,complete=dataSet.complete;
 let points,title,unit;
 if(request.mode==='entities'){
  const ranked=[];
  for(const row of dataSet.rows){
   const value=numberValue(row.values[request.propertyId]);
   if(value===null)continue;
   ranked.push({objectId:objectIdTarget(row.objectId),label:labelProperty?row.values[labelProperty.id]:undefined,value});
  }
  ranked.sort((left,right)=>request.order==='asc'?left.value-right.value||(left.objectId??'').localeCompare(right.objectId??''):right.value-left.value||(left.objectId??'').localeCompare(right.objectId??''));
  points=ranked.slice(0,request.limit).map(item=>({label:cleanLabel(item.label,item.objectId??'（无对象ID）'),value:item.value,...(item.objectId?{target:{kind:'object-instance',objectId:item.objectId,typeId:modelRef.modelId}}:{})}));
  title=request.title??(totalRows===0?`${name} · 暂无可读取的实体数据`:`${name} · 按${property.name}${request.order==='asc'?'升序':'降序'}前${request.limit}项`);
  unit='';
 }else{
  const counts=new Map();
  for(const row of dataSet.rows){const label=cleanLabel(row.values[request.groupBy],'（未填写）');counts.set(label,(counts.get(label)??0)+1);}
  points=[...counts.entries()].map(([label,value])=>({label,value})).sort((left,right)=>right.value-left.value||left.label.localeCompare(right.label,'zh-Hans-CN')).slice(0,request.limit);
  title=request.title??(totalRows===0?`${name} · 暂无可读取的实体数据`:`${name} · 按${property.name}分组计数（前${request.limit}组）`);
  unit='条';
 }
 // A capped scan must announce itself in the title as well as in the source envelope.
 if(!complete){
  const suffix=`（样本：已扫描 ${scannedRows}/${totalRows} 条）`;
  title=clipTitle(title.slice(0,Math.max(1,200-suffix.length))+suffix);
 }else title=clipTitle(title);
 return {schemaVersion:1,kind:'metaontoos-chart',chart:request.chart,title,unit,
  points,
  source:{kind:'object-type',label:clipLabel(`对象类型 · ${name}${complete?'':'（样本）'}`,500),typeId:modelRef.modelId,typeVersion:modelRef.version,digest:modelRef.digest,revision:modelRef.revision,readAt,totalRows,scannedRows,complete}};
}
/** Strict argument grammar for `metaontoos_object_chart` (the JSON schema stays additionalProperties:false). */
function objectChartArguments(args){
 if(!objectValue(args))throw objectChartFail();
 const allowed=['typeId','typeVersion','chart','mode','propertyId','groupBy','limit','order','title'];
 if(Object.keys(args).some(key=>!allowed.includes(key)))throw objectChartFail('不接受身份、路径或 URL 等额外参数。');
 if(typeof args.typeId!=='string'||!typeIdPattern.test(args.typeId))throw objectChartFail('typeId 必须是对象类型 ID，可先用 metaontoos_list_object_types 查询。');
 if(args.typeVersion!==undefined&&(typeof args.typeVersion!=='string'||!typeVersionPattern.test(args.typeVersion)))throw objectChartFail('typeVersion 格式无效。');
 if(!['bar','line','pie'].includes(args.chart))throw objectChartFail('chart 只支持 bar、line 或 pie。');
 if(!['entities','group'].includes(args.mode))throw objectChartFail('mode 只支持 entities 或 group。');
 const limit=args.limit??12;
 if(!Number.isSafeInteger(limit)||limit<1||limit>30)throw objectChartFail('limit 必须是 1–30 的整数。');
 const order=args.order??'desc';
 if(!['desc','asc'].includes(order))throw objectChartFail('order 只支持 desc 或 asc。');
 let title;
 if(args.title!==undefined){
  if(typeof args.title!=='string'||!args.title.trim()||args.title.length>200||/[\x00-\x1f\x7f]/.test(args.title))throw objectChartFail('title 必须是 1–200 字的文本。');
  title=args.title;
 }
 if(args.mode==='entities'){
  if(typeof args.propertyId!=='string'||!propertyIdPattern.test(args.propertyId))throw objectChartFail('mode=entities 需要 propertyId（该类型的数值属性 ID）。');
  if(args.groupBy!==undefined)throw objectChartFail('mode=entities 不接受 groupBy。');
  return {typeId:args.typeId,typeVersion:args.typeVersion,chart:args.chart,mode:'entities',propertyId:args.propertyId,limit,order,title};
 }
 if(typeof args.groupBy!=='string'||!propertyIdPattern.test(args.groupBy))throw objectChartFail('mode=group 需要 groupBy（该类型的分组属性 ID）。');
 if(args.propertyId!==undefined)throw objectChartFail('mode=group 不接受 propertyId。');
 return {typeId:args.typeId,typeVersion:args.typeVersion,chart:args.chart,mode:'group',groupBy:args.groupBy,limit,order,title};
}
function objectChartFailure(error){
 const code=error?.code;
 if(code==='INVALID_OBJECT_CHART'||code==='OBJECT_CHART_PROPERTY_INVALID')return error;
 if(code==='MODEL_READ_DENIED')return objectChartFail(typeReadDeniedMessage,'OBJECT_CHART_BUSINESS_READ_REJECTED',error?.status);
 if(code==='OBJECT_TYPE_NOT_FOUND')return objectChartFail(typeUnavailableMessage,'OBJECT_TYPE_NOT_FOUND',404);
 if(code==='MODEL_DIRECTORY_TOO_LARGE')return objectChartFail(directoryTooLargeMessage,'MODEL_DIRECTORY_TOO_LARGE',error?.status);
 if(code==='MODEL_RESPONSE_INVALID')return objectChartFail(invalidResponseMessage,'MODEL_RESPONSE_INVALID',502);
 if(code==='SEMANTIC_REVISION_CHANGED')return objectChartFail('实体数据在读取期间发生变化，请重试。','SEMANTIC_REVISION_CHANGED',409);
 if(code==='OBJECT_DATA_INCOMPLETE')return objectChartFail(incompleteDataMessage,'OBJECT_DATA_INCOMPLETE',502);
 if(code==='OBJECT_DATA_MODEL_MISMATCH')return objectChartFail('语义数据返回的版本与对象类型版本不一致。','OBJECT_DATA_MODEL_MISMATCH',502);
 if(objectReadCodes.includes(code))return objectChartFail(readUnavailableMessage,code,error?.status);
 return objectChartFail(readUnavailableMessage,'OBJECT_CHART_UNAVAILABLE',error?.status);
}
const modelReadError=(code='MODEL_READ_UNAVAILABLE',status=503)=>Object.assign(new Error('内核已发布本体模型读取失败。'),{code,status});
/** Classification shared by the legacy workspace tools; keeps business denials distinct from outages. */
function modelReadFailure(status,payload){
 if(objectReadCodes.includes(payload?.code))return Object.assign(new Error('本体模型读取被拒绝。'),{code:payload.code,status});
 if(status===401||status===403)return modelReadError('MODEL_READ_DENIED',status);
 if(status===404)return modelReadError('MODEL_NOT_ACTIVE',404);
 return modelReadError('MODEL_READ_UNAVAILABLE',502);
}
/**
 * Rebuild the read-only snapshot shape the legacy chart/path contracts consume from a workspace
 * library model. ADR 0024 removed that model from normal deployments, so this path is kept only for
 * a workspace that still publishes one; the type-first tools below never depend on it.
 */
async function readActiveSnapshot({config,origin,workspaceId},binding,signal){
 const deadline=AbortSignal.timeout(kernelReadTimeoutMs);
 const readKernel=async path=>{
  const response=await fetch(config.origin+'/api/ontology/kernel'+path,{method:'GET',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Origin:origin,...(binding.cookie?{Cookie:binding.cookie}:{})},redirect:'error',signal:AbortSignal.any([signal,deadline])});
  if(!response.ok){
   let payload;try{if(response.headers.get('content-type')?.includes('application/json'))payload=await boundedJson(response.body,64*1024,signal);else await response.body?.cancel();}catch(error){if(signal.aborted)throw error;}
   throw modelReadFailure(response.status,payload);
  }
  if(!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();throw modelReadError('MODEL_RESPONSE_INVALID',502);}
  return boundedJson(response.body,24*1024*1024,signal);
 };
 if(!workspaceId)throw modelReadError('WORKSPACE_MODEL_UNBOUND',503);
 let selected;
 for(let page=1;page<=10&&!selected;page++){
  const directory=await readKernel('/models?page='+page+'&pageSize=50');
  const items=Array.isArray(directory?.items)?directory.items:[];
  if(!directory||!Array.isArray(directory.items)||!directory.pagination||!Number.isSafeInteger(directory.pagination.totalPages)||directory.pagination.totalPages<1)throw modelReadError('MODEL_RESPONSE_INVALID',502);
  if(items.some(item=>item&&item.workspaceActive!==undefined&&typeof item.workspaceActive!=='boolean'))throw modelReadError('MODEL_RESPONSE_INVALID',502);
  const declaredWorkspace=items.some(item=>item&&typeof item.workspaceActive==='boolean');
  selected=items.find(item=>item&&item.modelId===workspaceId&&item.active===true&&item.status==='published'&&(!declaredWorkspace||item.workspaceActive===true)&&typeof item.version==='string'&&typeVersionPattern.test(item.version)&&Number.isSafeInteger(item.revision)&&typeof item.digest==='string'&&digestPattern.test(item.digest));
  if(page>=directory.pagination.totalPages)break;
 }
 if(!selected)throw modelReadError('MODEL_NOT_ACTIVE',404);
 const record=await readKernel('/models/'+encodeURIComponent(selected.modelId)+'/versions/'+encodeURIComponent(selected.version));
 const definition=record?.definition;
 if(!record||record.status!=='published'||record.revision!==selected.revision||record.digest!==selected.digest||!objectValue(definition)||definition.modelId!==workspaceId||!Array.isArray(definition.objectTypes)||!Array.isArray(definition.relationTypes))throw modelReadError('MODEL_RESPONSE_INVALID',502);
 const sections=objectValue(definition.sections)?definition.sections:{};
 const source=sections.source;
 if(!objectValue(source))throw modelReadError('MODEL_DEFINITION_INCOMPLETE',503);
 const updatedAt=typeof sections.snapshot?.updatedAt==='string'&&Number.isFinite(Date.parse(sections.snapshot.updatedAt))?sections.snapshot.updatedAt:new Date(0).toISOString();
 return {snapshot:{schemaVersion:1,revision:record.revision,updatedAt,source:'database',model:source},modelRef:{modelId:selected.modelId,version:selected.version,digest:selected.digest},revision:record.revision};
}
/** Map one type-first read failure onto the legacy chart's public categories. */
function legacyTypeFailure(error){
 if(error?.code==='MODEL_READ_DENIED')return fail(typeReadDeniedMessage,'CHART_BUSINESS_READ_REJECTED');
 if(error?.code==='OBJECT_TYPE_NOT_FOUND')return fail(typeUnavailableMessage,'CHART_TYPE_NOT_FOUND',404);
 if(error?.code==='MODEL_DIRECTORY_TOO_LARGE')return fail(directoryTooLargeMessage,'MODEL_DIRECTORY_TOO_LARGE');
 if(error?.code==='MODEL_RESPONSE_INVALID')return fail(invalidResponseMessage,'CHART_MODEL_INVALID',502);
 return fail(readUnavailableMessage,'CHART_MODEL_UNAVAILABLE',error?.status);
}
const chart={type:'string',enum:['bar','line','pie']};
/** Tools borrow the current native session's existing account binding, never model-supplied identity. */
export function registerMetaOntoOSCharts(ctx,{config,origin,bindings,entryPath='/'}){
 if(!config||!bindings)throw fail('图表服务的账号绑定尚未就绪。','CHART_BINDING_UNAVAILABLE');
 registerMetaOntoOSObjectQuery(ctx,{config,origin,bindings});
 registerMetaOntoOSApplication(ctx,{config,origin,bindings,entryPath});
 const configured=typeof config.workspaceId==='string'?config.workspaceId:undefined;
 // Platform instances carry the workspace in the private host config; the personal runtime container
 // exposes the same binding through its entrypoint environment. It is only used by the legacy path.
 const bound=configured??(typeof process!=='undefined'&&typeof process.env?.METAONTOOS_WORKSPACE_ID==='string'?process.env.METAONTOOS_WORKSPACE_ID:undefined);
 const workspaceId=typeof bound==='string'&&modelIdPattern.test(bound)?bound:undefined;
 const reader={config,origin,workspaceId};
 function register(name,description,properties,required,run,{timeoutMs=20000}={}){
  ctx.effect(()=>ctx.tools.register({name,description,parameters:{type:'object',properties,required,additionalProperties:false},timeoutMs,
   output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}],presentationMeta:(_args,value)=>({metaontoosChart:validateAgentChart(value)})},
   async execute(args,exec){
    exactArgs(args,Object.keys(properties));exec.signal.throwIfAborted();
    const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
    const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw fail('当前会话授权已失效。','CHART_BINDING_REVOKED',403);};
    await requireLive();
    const readModel=async()=>{
     try{return (await readActiveSnapshot(reader,binding,signal)).snapshot;}
     catch(error){
      if(signal.aborted)throw error;
      console.error('[metaontoos-chart] workspace model read failed',{code:error?.code??null,status:error?.status??null});
      if(readDenied(error))throw fail(readDeniedMessage,'CHART_BUSINESS_READ_REJECTED');
      if(error?.code==='MODEL_NOT_ACTIVE'||error?.code==='WORKSPACE_MODEL_UNBOUND')throw fail(typeFirstMessage,'CHART_TYPE_FIRST_REQUIRED');
      if(error?.code==='MODEL_DEFINITION_INCOMPLETE'||error?.code==='MODEL_RESPONSE_INVALID')throw fail(invalidResponseMessage,'CHART_MODEL_INVALID');
      throw fail(readUnavailableMessage,'CHART_MODEL_UNAVAILABLE');
     }
    };
    const value=validateAgentChart(await run(args,{readModel,signal,binding,exec}));await requireLive();return value;
   }}));
 }
 register('metaontoos_ontology_chart','按旧 workspace 整库模型统计建模数量（属性或关系个数），不是业务实例或销售数据。ADR 0024 后内核按对象类型建模，通常没有 workspace 整库模型：此时请先用 metaontoos_list_object_types 选择对象类型，再用 metaontoos_object_chart 读取实体数据；若只关心单个类型的建模计数，可传 typeIds=[该类型]（图表契约一次只能标注一个模型修订，因此只接受一个类型）。不接受身份、路径或 URL。',{
  chart,metric:{type:'string',enum:['properties','relations']},objectIds:{type:'array',description:'只统计这些旧 workspace 模型中的本体对象；当用户问题指向特定对象时必填。',items:{type:'string',pattern:'^[A-Za-z0-9_-]{1,160}$'},minItems:1,maxItems:50,uniqueItems:true},typeIds:{type:'array',description:'按对象类型建模定义统计（无需 workspace 整库模型）。当前图表契约一次只能标注一个模型修订，只接受 1 个类型。',items:{type:'string',pattern:'^[A-Za-z0-9_-]{1,160}$'},minItems:1,maxItems:20,uniqueItems:true}
 },['chart','metric'],async(args,{readModel,signal,binding})=>{
  const readAt=new Date().toISOString();
  if(args.typeIds!==undefined){
   if(args.objectIds!==undefined)throw fail('typeIds 与 objectIds 不能同时使用：前者按对象类型读取，后者针对旧 workspace 模型。','INVALID_CHART');
   if(!Array.isArray(args.typeIds)||args.typeIds.length<1||args.typeIds.length>20||new Set(args.typeIds).size!==args.typeIds.length||args.typeIds.some(id=>typeof id!=='string'||!typeIdPattern.test(id)))throw fail('typeIds 必须是 1–20 个不同的对象类型 ID。','INVALID_CHART');
   if(args.typeIds.length>1)throw fail('旧图表契约只能标注一个模型修订，不能把多个对象类型的建模计数混在一张图里。请分别按类型生成，或用 metaontoos_object_chart 展示单类型实体数据。','CHART_MULTI_TYPE_UNSUPPORTED');
   const kernelRead=createApiReader(reader,binding,signal,'/api/ontology/kernel');
   const directory=createTypeDirectory(kernelRead);
   let resolved;
   try{resolved=await readTypeModel(kernelRead,directory,args.typeIds[0]);}
   catch(error){if(signal.aborted)throw error;console.error('[metaontoos-chart] type definition read failed',{code:error?.code??null,status:error?.status??null});throw legacyTypeFailure(error);}
   // The immutable type revision is the single source revision this chart can honestly attribute.
   const relations=resolved.type.relationTypes.map(relation=>({id:relation.id,from:relation.from??relation.roles?.[0]?.objectTypeIds?.[0],to:relation.to??relation.roles?.[1]?.objectTypeIds?.[0]})).filter(relation=>typeof relation.from==='string'&&typeof relation.to==='string');
   const snapshot={schemaVersion:1,revision:resolved.modelRef.revision,updatedAt:readAt,source:'database',model:{working:{objects:[{id:resolved.type.id,name:resolved.name,properties:resolved.type.properties}],relations}}};
   const value=ontologyChart(snapshot,{chart:args.chart,metric:args.metric},readAt);
   value.source.label=value.source.label.replace('本体草稿',`对象类型 ${resolved.name} v${resolved.modelRef.version}`);
   // A type definition has no instance identity, so a dead ontology-object target is not emitted.
   value.points=value.points.map(point=>({label:point.label,value:point.value}));
   return value;
  }
  const snapshot=await readModel();
  const value=ontologyChart(snapshot,args,readAt);
  value.source.label=value.source.label.replace('本体草稿','内核已发布模型');
  return validateAgentChart(value);
 });
 register('metaontoos_show_chart','将用户提供或 Agent 整理的数据展示为柱状、折线或饼图。必须填写诚实来源；界面标注未经平台取数核验。无业务详情跳转。不接受 HTML、脚本、URL 或对象目标。',{
  chart,title:{type:'string',maxLength:200,minLength:1},unit:{type:'string',maxLength:40},source:{type:'string',maxLength:500,minLength:1},points:{type:'array',maxItems:50,items:{type:'object',properties:{label:{type:'string',minLength:1,maxLength:120},value:{type:'number',minimum:-1e15,maximum:1e15}},required:['label','value'],additionalProperties:false}}
 },['chart','title','unit','source','points'],async args=>providedChart(args));
 register('metaontoos_object_chart','读取一个对象类型的真实实体数据并生成柱状、折线或饼图（服务端取数与来源标注）。先用 metaontoos_list_object_types 得到 typeId。mode=entities：按数值属性 propertyId 排序取前 limit 个实体，标签取名称属性，可点击打开实体详情；mode=group：按 groupBy 属性值分组计数。source 会带 typeVersion、revision 与 totalRows/scannedRows/complete；complete=false 表示只扫描了部分实体，必须如实说明是样本，不能声称全量。不接受身份、URL 或任意页面目标。',{
  typeId:{type:'string',description:'对象类型 ID（来自 metaontoos_list_object_types）。',pattern:'^[A-Za-z0-9_-]{1,160}$'},
  typeVersion:{type:'string',description:'可选：固定对象类型版本；缺省取该类型 active 已发布版本。',pattern:'^[A-Za-z0-9_.-]{1,128}$'},
  chart,
  mode:{type:'string',enum:['entities','group'],description:'entities=按数值属性取实体；group=按属性值分组计数。'},
  propertyId:{type:'string',description:'mode=entities 必填：该类型的数值属性 ID，用于排序与取数值。',pattern:'^[A-Za-z0-9_.:-]{1,200}$'},
  groupBy:{type:'string',description:'mode=group 必填：该类型的分组属性 ID。',pattern:'^[A-Za-z0-9_.:-]{1,200}$'},
  limit:{type:'integer',minimum:1,maximum:30,default:12,description:'最多返回的数据点数量。'},
  order:{type:'string',enum:['desc','asc'],default:'desc',description:'mode=entities 的排序方向。'},
  title:{type:'string',minLength:1,maxLength:200,description:'可选标题；不完整时工具会自动追加样本说明。'}
 },['typeId','chart','mode'],async(args,{signal,binding,exec})=>{
  const request=objectChartArguments(args);
  exec.signal.throwIfAborted();
  const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw objectChartFail('当前会话授权已失效。','OBJECT_CHART_BINDING_REVOKED',403);};
  await requireLive();
  const kernelRead=createApiReader(reader,binding,signal,'/api/ontology/kernel');
  const dataRead=createApiReader(reader,binding,signal,'/api/data/semantic',{timeoutMs:dataReadTimeoutMs});
  const directory=createTypeDirectory(kernelRead);
 let resolved,selection,dataSet;
 try{
  resolved=await readTypeModel(kernelRead,directory,request.typeId,request.typeVersion);
  selection=resolveChartSelection(resolved.type,request);
  dataSet=await readEntityRows(dataRead,resolved.modelRef);
  }catch(error){
   if(signal.aborted)throw error;
   console.error('[metaontoos-chart] object chart read failed',{code:error?.code??null,status:error?.status??null});
   throw objectChartFailure(error);
 }
 await requireLive();
  return validateAgentChart(buildObjectChart({resolved,request,selection,dataSet,readAt:new Date().toISOString()}));
 },{timeoutMs:30000});
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_list_object_types',
  description:'列出当前账号可读的对象类型（内核中已发布且 active 的对象类型版本），返回 typeId、typeVersion、name、revision。可用 query 按 typeId 或名称做不区分大小写的子串过滤。需要查看某类型实体数据或画实体图时，先用本工具选择 typeId。目录最多扫描 40 页（2000 个版本），最多返回 200 项；truncated=true 表示结果不完整。',
  parameters:{type:'object',properties:{query:{type:'string',minLength:1,maxLength:100,description:'可选的 typeId 或名称子串（不区分大小写）。'}},required:[],additionalProperties:false},
  timeoutMs:20000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  async execute(args,exec){
   if(!objectValue(args)||Object.keys(args).some(key=>key!=='query')||args.query!==undefined&&(typeof args.query!=='string'||args.query.length<1||args.query.length>100||/[\x00-\x1f\x7f]/.test(args.query)))throw fail('query 必须是 1–100 字的文本。','INVALID_OBJECT_TYPE_QUERY');
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
   const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw fail('当前会话授权已失效。','OBJECT_TYPES_BINDING_REVOKED',403);};
   await requireLive();
   const kernelRead=createApiReader(reader,binding,signal,'/api/ontology/kernel');
   const directory=createTypeDirectory(kernelRead);
   const needle=args.query?.toLowerCase();
   const types=[],seen=new Set();let total=0;
   let scan;
   try{
    scan=await directory.scan(entry=>{
     if(entry.status!=='published'||entry.active!==true)return;
     if(seen.has(entry.modelId))return;
     seen.add(entry.modelId);
     const name=entry.objectTypeName??entry.modelId;
     if(needle!==undefined&&!entry.modelId.toLowerCase().includes(needle)&&!name.toLowerCase().includes(needle))return;
     total++;
     if(types.length<listTypesLimit)types.push({typeId:entry.modelId,typeVersion:entry.version,name,revision:entry.revision});
    });
   }catch(error){
    if(signal.aborted)throw error;
    console.error('[metaontoos-chart] type directory read failed',{code:error?.code??null,status:error?.status??null});
    if(error?.code==='MODEL_READ_DENIED')throw fail(typeReadDeniedMessage,'OBJECT_TYPES_BUSINESS_READ_REJECTED',error?.status);
    if(error?.code==='MODEL_RESPONSE_INVALID')throw fail(invalidResponseMessage,'OBJECT_TYPES_RESPONSE_INVALID',502);
    throw fail(readUnavailableMessage,'OBJECT_TYPES_UNAVAILABLE',error?.status);
   }
   await requireLive();
   return {types,total,truncated:total>listTypesLimit||!scan.complete,directory:{scannedPages:scan.scannedPages,totalPages:scan.totalPages,versions:scan.total,complete:scan.complete},readAt:new Date().toISOString(),provenance:{definition:'ontology-kernel:model-directory',filter:'status=published,active=true'}};
  }
 }));
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_object_instances',
  description:'查询一个或多个对象类型的实际数据实例：来源绑定、数据状态、可读实例总数、最多 5 条样例值及来源资产/行号。objectIds 是对象类型 ID（来自 metaontoos_list_object_types），定义与版本按每个对象类型自身的已发布 active 版本解析；明细由数据中心语义对象契约只读提供。类型不存在或没有已发布版本时明确说明，不等于无数据。若 object_query 返回 BOUND_SOURCE_UNAVAILABLE，用本工具的样例与来源证据，不要判定为 0 行。',
  parameters:{type:'object',properties:{objectIds:{type:'array',description:'对象类型 ID（来自 metaontoos_list_object_types）。',items:{type:'string',pattern:'^[A-Za-z0-9_-]{1,160}$'},minItems:1,maxItems:20,uniqueItems:true}},required:['objectIds'],additionalProperties:false},
  timeoutMs:30000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  async execute(args,exec){
   if(!objectValue(args)||Object.keys(args).some(key=>key!=='objectIds')||!Array.isArray(args.objectIds)||!args.objectIds.length||args.objectIds.length>20||new Set(args.objectIds).size!==args.objectIds.length||args.objectIds.some(id=>typeof id!=='string'||!typeIdPattern.test(id)))throw instanceFail();
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
   const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw instanceFail('当前会话授权已失效。','OBJECT_DATA_BINDING_REVOKED',403);};
   await requireLive();
   const kernelRead=createApiReader(reader,binding,signal,'/api/ontology/kernel');
   const dataRead=createApiReader(reader,binding,signal,'/api/data/semantic',{timeoutMs:dataReadTimeoutMs});
   const directory=createTypeDirectory(kernelRead);
   const readInstances=async modelRef=>{
    const query='?modelId='+encodeURIComponent(modelRef.modelId)+'&version='+encodeURIComponent(modelRef.version)+'&typeId='+encodeURIComponent(modelRef.modelId)+'&page=1&pageSize=3';
    let result;
    try{result=await dataRead('/objects'+query);}
    catch(error){if(signal.aborted)throw error;return {status:'unavailable',message:'数据中心语义对象契约暂时不可用。',error:{code:'OBJECT_DATA_UNAVAILABLE'}};}
    if(!result.ok){
     if(result.invalid)return {status:'unavailable',message:'数据中心语义对象契约响应无效。',error:{code:'OBJECT_DATA_RESPONSE_INVALID'}};
     const payloadCode=typeof result.payload?.code==='string'?result.payload.code:undefined;
     if(result.status===401||result.status===403)return {status:'unavailable',message:'数据中心语义对象契约请求被拒绝或暂不可用。',error:{code:semanticSafeCodes.has(payloadCode)?payloadCode:'OBJECT_DATA_BUSINESS_READ_REJECTED',status:result.status}};
     if(result.status===404)return {status:'unavailable',message:typeUnavailableMessage,error:{code:'OBJECT_TYPE_NOT_FOUND',status:404}};
     return {status:'unavailable',message:'数据中心语义对象契约请求被拒绝或暂不可用。',error:{code:semanticSafeCodes.has(payloadCode)?payloadCode:'OBJECT_DATA_UNAVAILABLE',status:result.status}};
    }
    const page=semanticPage(result.value);
    if(!page)return {status:'unavailable',message:'数据中心语义对象契约响应无效。',error:{code:'OBJECT_DATA_RESPONSE_INVALID'}};
    if(page.model.modelId!==modelRef.modelId||page.model.version!==modelRef.version||page.model.digest!==modelRef.digest)return {status:'unavailable',message:'数据中心语义对象契约返回的对象类型版本与解析结果不一致。',error:{code:'OBJECT_DATA_MODEL_MISMATCH'}};
    return {status:page.total===0?'empty':'available',message:page.total===0?'数据中心语义对象契约：当前对象类型版本下没有可读实例。':`数据中心语义对象契约：共 ${page.total} 条可读实例。`,instances:page};
   };
   const values=[];
   for(const typeId of args.objectIds){
    let resolved;
    try{resolved=await readTypeModel(kernelRead,directory,typeId);}
    catch(error){
     if(signal.aborted)throw error;
     console.error('[metaontoos-chart] object type read failed',{code:error?.code??null,status:error?.status??null});
     if(error?.code==='MODEL_READ_DENIED')throw instanceFail(typeReadDeniedMessage,'OBJECT_DATA_BUSINESS_READ_REJECTED',error?.status);
     if(error?.code==='MODEL_DIRECTORY_TOO_LARGE')throw instanceFail(directoryTooLargeMessage,'MODEL_DIRECTORY_TOO_LARGE',error?.status);
     if(error?.code==='MODEL_RESPONSE_INVALID')throw instanceFail(invalidResponseMessage,'OBJECT_DATA_RESPONSE_INVALID',502);
     if(error?.code==='OBJECT_TYPE_NOT_FOUND'){values.push({objectId:typeId,typeId,status:'missing',message:typeUnavailableMessage,bindings:[],data:null,error:{code:'OBJECT_TYPE_NOT_FOUND',status:404}});continue;}
     throw instanceFail(readUnavailableMessage,'OBJECT_DATA_UNAVAILABLE',error?.status);
    }
    const sections=definitionSource(resolved.record,typeId);
    const name=typeof sections.object?.name==='string'&&sections.object.name.trim()?sections.object.name.trim():resolved.name;
    const data=await readInstances(resolved.modelRef);
    values.push({objectId:typeId,typeId,name,key:typeof sections.object?.key==='string'?sections.object.key:resolved.type.key,typeVersion:resolved.modelRef.version,digest:resolved.modelRef.digest,modelRevision:resolved.modelRef.revision,status:data.status,message:data.message,bindings:objectBindings(sections.bindings,sections.sources),data:instanceData(data.instances),...(data.error?{error:data.error}:{})});
   }
   await requireLive();
   return {readAt:new Date().toISOString(),provenance:{definition:'ontology-kernel:published-object-type',instances:'data-center:semantic-object-contract'},objects:values};
  }
 }));
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_ontology_path',
  description:'读取旧 workspace 整库模型的两个本体对象间最短关系路径，供解释“为什么相关”或展示图谱证据链。ADR 0024 后内核按对象类型建模，通常没有 workspace 整库模型：此时请用 metaontoos_list_object_types 选择对象类型，再用 metaontoos_object_instances 查看实例、metaontoos_object_chart 查看实体数据。返回的是本体关系定义路径，不是业务实例证据；不接受身份、URL 或任意页面目标。',
  parameters:{type:'object',properties:{from:{type:'string',minLength:1,maxLength:160},to:{type:'string',minLength:1,maxLength:160},maxDepth:{type:'integer',minimum:1,maximum:5}},required:['from','to'],additionalProperties:false},
  timeoutMs:20000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}],presentationMeta:(_args,value)=>({metaontoosPath:validateAgentPath(value)})},
  async execute(args,exec){
   if(!objectValue(args)||Object.keys(args).some(key=>!['from','to','maxDepth'].includes(key)))throw pathFail();
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
   const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw pathFail('当前会话授权已失效。','PATH_BINDING_REVOKED',403);};
   await requireLive();
   let snapshot;
   try{snapshot=(await readActiveSnapshot(reader,binding,signal)).snapshot;}
   catch(error){
    if(signal.aborted)throw error;
    console.error('[metaontoos-chart] workspace path model read failed',{code:error?.code??null,status:error?.status??null});
    if(readDenied(error))throw pathFail(readDeniedMessage,'PATH_BUSINESS_READ_REJECTED');
    if(error?.code==='MODEL_NOT_ACTIVE'||error?.code==='WORKSPACE_MODEL_UNBOUND')throw pathFail(typeFirstMessage,'PATH_TYPE_FIRST_REQUIRED');
    if(error?.code==='MODEL_DEFINITION_INCOMPLETE'||error?.code==='MODEL_RESPONSE_INVALID')throw pathFail(invalidResponseMessage,'PATH_MODEL_INVALID');
    throw pathFail(readUnavailableMessage,'PATH_MODEL_UNAVAILABLE');
   }
   const value=validateAgentPath(ontologyPath(snapshot,args));await requireLive();return value;
  }
 }));
}
