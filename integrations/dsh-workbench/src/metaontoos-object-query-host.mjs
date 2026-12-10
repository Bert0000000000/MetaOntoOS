import {OBJECT_QUERY_LIMITS,objectQueryParameters,validateObjectQueryShape} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';
import {boundedJson} from './recognition-inference.mjs';

/**
 * ADR 0024 object-type data plane. `objectId` keeps its historical name but now names an object
 * type: the tool resolves that type's active published version and then reads the semantic table
 * projection (`/api/data/semantic/table`). The retired PostgreSQL release surface
 * (`POST /api/ontology/objects/query`) is never read, not even as a fallback.
 *
 * One query scans at most five 1000-row pages (5000 rows). When `total` is larger, the result is a
 * partial scan: `complete:false`, and `matchingCount` plus the aggregates cover only `scannedRows`.
 */
export const OBJECT_QUERY_SCAN_LIMITS=Object.freeze({pageSize:1000,maxPages:5,maxRows:5000,directoryPageSize:50,directoryMaxPages:40});
const scan=OBJECT_QUERY_SCAN_LIMITS;
const queryLimits=Object.freeze({...OBJECT_QUERY_LIMITS,maxRows:scan.maxRows,tablePageSize:scan.pageSize,tableMaxPages:scan.maxPages});
const failureText='对象查询未完成，请核对当前账号、对象类型、属性标识及数据面状态。';
/** Stable, actionable categories only; backend prose never reaches the agent. */
const failureReasons=Object.freeze({
 INVALID_OBJECT_QUERY:'查询参数无效。',
 QUERY_PROPERTY_INVALID:'属性标识无效，请使用返回 fields 中的真实 propertyId（来自语义表 columns）。',
 QUERY_VALUE_MISSING:'筛选值缺失。',
 QUERY_VALUE_INVALID:'筛选值无效。',
 QUERY_DECIMAL_INVALID:'数值格式无效。',
 QUERY_DECIMAL_OVERFLOW:'数值超出精度范围。',
 QUERY_RESPONSE_LIMIT:'结果超出响应上限，请缩小查询范围。',
 OBJECT_QUERY_BUSINESS_READ_REJECTED:'当前账号无业务数据读取权限。',
 OBJECT_QUERY_BINDING_REVOKED:'账号绑定已失效，请重新登录。',
 OBJECT_QUERY_TYPE_NOT_FOUND:'当前对象类型不存在或没有可读取的已发布版本；请核对 objectId 是否为对象类型 id。',
 OBJECT_QUERY_DATA_PLANE_UNAVAILABLE:'对象类型数据面暂不可用（语义表接口未提供或版本不支持），请稍后重试。',
 OBJECT_QUERY_REVISION_CHANGED:'对象类型数据在读取期间发生变化，请重试。',
 OBJECT_QUERY_RESPONSE_INVALID:'对象类型数据面响应无效，请稍后重试。',
 OBJECT_QUERY_UNAVAILABLE:'对象查询暂不可用，请稍后重试。'
});
const failure=(code='OBJECT_QUERY_UNAVAILABLE',status=503,reason=failureReasons[code])=>{
 const message=reason?`${failureText} 原因：${reason}`:failureText;
 return Object.assign(new Error(message),{code,status,...(reason?{reason}:{})});
};
const invalidResponse=()=>failure('OBJECT_QUERY_RESPONSE_INVALID',502);

/* -------------------------------------------------------------------------------------------------
 * Exact decimal arithmetic (pure functions, exported for unit tests).
 *
 * Mirrors `backend/src/ontology/object-query.ts`: a canonical base-ten integer coefficient plus a
 * scale, so comparison, summation and averaging never touch IEEE arithmetic. Parsing accepts at
 * most 100 significant digits / 100 fractional digits / exponent 100; an accumulated value may use
 * up to 110 digits before it is declared an overflow.
 * ---------------------------------------------------------------------------------------------- */
const decimalDigits=OBJECT_QUERY_LIMITS.decimalDigits,decimalScaleLimit=OBJECT_QUERY_LIMITS.decimalScale,decimalExponentLimit=OBJECT_QUERY_LIMITS.decimalExponent,decimalAccumulatedDigits=OBJECT_QUERY_LIMITS.sumDigits;
const zeroDecimal=Object.freeze({coefficient:0n,scale:0});
const decimalFail=(code,message)=>Object.assign(new Error(message),{code,status:422});
function normalizeDecimal(coefficient,scale){
 if(coefficient===0n)return {coefficient:0n,scale:0};
 while(scale>0&&coefficient%10n===0n){coefficient/=10n;scale-=1;}
 if(coefficient.toString().replace('-','').length>decimalAccumulatedDigits)throw decimalFail('QUERY_DECIMAL_OVERFLOW','十进制累计超出精度上限。');
 return {coefficient,scale};
}
export function parseExactDecimal(value){
 // JSON numbers already lost precision. Only integers that are exactly representable are accepted;
 // callers should pass decimal strings for anything else.
 if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value)))throw decimalFail('QUERY_DECIMAL_INVALID','数值必须使用可精确表达的十进制字符串。');
 if(typeof value!=='string'&&typeof value!=='number')throw decimalFail('QUERY_DECIMAL_INVALID','无效十进制值。');
 const raw=String(value).trim();
 if(raw.length>220)throw decimalFail('QUERY_DECIMAL_OVERFLOW','十进制值超过长度上限。');
 const match=/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw);
 if(!match)throw decimalFail('QUERY_DECIMAL_INVALID','无效十进制值。');
 const fraction=match[3]??match[4]??'',digits=(match[2]??'0')+fraction,exponent=Number(match[5]??0);
 if(digits.replace(/^0+/,'').length>decimalDigits||fraction.length>decimalDigits||!Number.isSafeInteger(exponent)||Math.abs(exponent)>decimalExponentLimit)throw decimalFail('QUERY_DECIMAL_OVERFLOW','十进制值超出精度上限。');
 let coefficient=BigInt(digits)*(match[1]==='-'?-1n:1n),scale=fraction.length-exponent;
 if(scale<0){coefficient*=10n**BigInt(-scale);scale=0;}
 if(scale>decimalScaleLimit||coefficient.toString().replace('-','').length>decimalDigits)throw decimalFail('QUERY_DECIMAL_OVERFLOW','十进制值超出精度上限。');
 return normalizeDecimal(coefficient,scale);
}
export function compareExactDecimal(left,right){
 const scale=Math.max(left.scale,right.scale),a=left.coefficient*10n**BigInt(scale-left.scale),b=right.coefficient*10n**BigInt(scale-right.scale);
 return a<b?-1:a>b?1:0;
}
export function addExactDecimal(left,right){
 const scale=Math.max(left.scale,right.scale);
 return normalizeDecimal(left.coefficient*10n**BigInt(scale-left.scale)+right.coefficient*10n**BigInt(scale-right.scale),scale);
}
/** Rounded long division to at most 100 extra places, half away from zero; the denominator is a row count. */
export function divideExactDecimal(numerator,denominator){
 if(denominator===0n)return {coefficient:0n,scale:0};
 const sign=numerator.coefficient<0n?-1n:1n,absolute=numerator.coefficient<0n?-numerator.coefficient:numerator.coefficient;
 const integer=absolute/denominator,integerDigits=integer===0n?0:integer.toString().length,wholeDigits=Math.max(0,integerDigits-numerator.scale);
 if(wholeDigits>decimalAccumulatedDigits)throw decimalFail('QUERY_DECIMAL_OVERFLOW','十进制累计超出精度上限。');
 const extra=Math.min(decimalScaleLimit,Math.max(0,decimalAccumulatedDigits-integerDigits-1));
 const shifted=absolute*10n**BigInt(extra);
 let quotient=shifted/denominator;const remainder=shifted%denominator;
 if(remainder*2n>=denominator)quotient+=1n;
 return normalizeDecimal(sign*quotient,numerator.scale+extra);
}
export function formatExactDecimal(value){
 const {coefficient,scale}=value,sign=coefficient<0n?'-':'',digits=(coefficient<0n?-coefficient:coefficient).toString().padStart(scale+1,'0');
 return sign+(scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits);
}

/* -------------------------------------------------------------------------------------------------
 * Contract shapes and small validators.
 * ---------------------------------------------------------------------------------------------- */
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const typeIdPattern=/^[A-Za-z0-9_-]{1,128}$/,versionPattern=/^[A-Za-z0-9_.-]{1,128}$/,digestPattern=/^[a-f0-9]{64}$/;
const columnTypes=new Set(['string','number','boolean']);
const decimalText=/^-?\d+(?:\.\d+)?$/;
const propertyIdOk=value=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\x00-\x1f\x7f]/.test(value);
const labelOk=value=>typeof value==='string'&&value.trim().length>0&&value.length<=200&&!/[\x00-\x1f\x7f]/.test(value);

/** One semantic-table page, strictly validated against the type identity resolved before the scan. */
function tablePage(value,model){
 if(!object(value)||!object(value.model))return null;
 const pageModel=value.model;
 if(pageModel.modelId!==model.modelId||pageModel.version!==model.version||pageModel.digest!==model.digest)return null;
 if(!Number.isSafeInteger(value.total)||value.total<0||value.total>10000000)return null;
 if(!Array.isArray(value.columns)||value.columns.length<1||value.columns.length>400)return null;
 const columns=[],seen=new Set();
 for(const column of value.columns){
  if(!object(column)||!propertyIdOk(column.id)||seen.has(column.id)||!columnTypes.has(column.type))return null;
  seen.add(column.id);columns.push({id:column.id,type:column.type,name:labelOk(column.name)?column.name.trim():column.id});
 }
 if(!Array.isArray(value.rows)||value.rows.length>scan.pageSize)return null;
 const rows=[];
 for(const row of value.rows){
  if(!object(row)||!Array.isArray(row.values)||row.values.length!==columns.length||row.values.some(cell=>typeof cell!=='string'))return null;
  rows.push(row.values);
 }
 return {columns,rows,total:value.total,...(typeof value.dataRevision==='string'?{dataRevision:value.dataRevision}:{})};
}
const sameColumns=(left,right)=>left.length===right.length&&left.every((column,index)=>column.id===right[index].id&&column.type===right[index].type&&column.name===right[index].name);
/** A published ModelRecord that really declares the requested object type. */
function modelRecord(value,typeId,version){
 if(!object(value)||!object(value.definition))return null;
 const definition=value.definition;
 if(definition.modelId!==typeId||definition.version!==version)return null;
 if(value.status!=='published'||!Number.isSafeInteger(value.revision)||value.revision<1||typeof value.digest!=='string'||!digestPattern.test(value.digest))return null;
 if(!Array.isArray(definition.objectTypes)||!definition.objectTypes.some(item=>object(item)&&item.id===typeId))return null;
 return {modelId:typeId,version,digest:value.digest,revision:value.revision};
}
function requireModelRecord(value,typeId,version){
 const model=modelRecord(value,typeId,version);
 if(!model)throw invalidResponse();
 return model;
}
const denied=result=>[401,403].includes(result.status);
/** Type resolution failures: a 404 is a missing/unreadable type, not a missing data plane. */
function resolveFailure(result,{notFound='OBJECT_QUERY_TYPE_NOT_FOUND'}={}){
 if(result.network)return failure('OBJECT_QUERY_UNAVAILABLE',503);
 if(denied(result))return failure('OBJECT_QUERY_BUSINESS_READ_REJECTED',result.status);
 if(result.invalid)return invalidResponse();
 if(result.status===404)return failure(notFound,404);
 if(result.status===409)return failure('OBJECT_QUERY_REVISION_CHANGED',409);
 if([400,405,415,422,501].includes(result.status))return failure('OBJECT_QUERY_DATA_PLANE_UNAVAILABLE',503);
 return failure('OBJECT_QUERY_UNAVAILABLE',503);
}
/** Table failures: a 404/400/405 on the table route means the data plane is not available here. */
function tableFailure(result){
 if(result.network)return failure('OBJECT_QUERY_UNAVAILABLE',503);
 if(denied(result))return failure('OBJECT_QUERY_BUSINESS_READ_REJECTED',result.status);
 if(result.invalid)return invalidResponse();
 if(result.status===409)return failure('OBJECT_QUERY_REVISION_CHANGED',409);
 if([400,404,405,415,422,501].includes(result.status))return failure('OBJECT_QUERY_DATA_PLANE_UNAVAILABLE',503);
 return failure('OBJECT_QUERY_UNAVAILABLE',503);
}

/* -------------------------------------------------------------------------------------------------
 * Query compilation and row semantics.
 * ---------------------------------------------------------------------------------------------- */
function compileFilters(query,columns){
 return query.filters.map(filter=>{
  const column=columns.get(filter.propertyId);
  // Fields must come from the table columns: an unknown id is never guessed from a label.
  if(!column)throw failure('QUERY_PROPERTY_INVALID',422);
  if(column.type==='number'){
   if(typeof filter.value!=='string'&&typeof filter.value!=='number')throw failure('INVALID_OBJECT_QUERY',422);
   return {id:column.id,type:'number',op:filter.op,value:parseExactDecimal(filter.value)};
  }
  if(filter.op!=='eq')throw failure('INVALID_OBJECT_QUERY',422,'非数值属性只支持 eq 筛选。');
  if(column.type==='boolean'){
   if(typeof filter.value!=='boolean')throw failure('QUERY_VALUE_INVALID',422);
   return {id:column.id,type:'boolean',op:'eq',value:filter.value};
  }
  if(typeof filter.value!=='string')throw failure('QUERY_VALUE_INVALID',422);
  return {id:column.id,type:'string',op:'eq',value:filter.value};
 });
}
function compileAggregates(query,columns){
 return query.aggregates.map(aggregate=>{
  const column=columns.get(aggregate.propertyId);
  if(!column)throw failure('QUERY_PROPERTY_INVALID',422);
  if(aggregate.op!=='count'&&column.type!=='number')throw failure('QUERY_PROPERTY_INVALID',422);
  return {key:`${aggregate.op}:${aggregate.propertyId}`,op:aggregate.op,id:aggregate.propertyId,count:0,values:0,sum:zeroDecimal,min:undefined,max:undefined};
 });
}
function rowValues(columns,cells){
 const rawValues={};
 for(let index=0;index<columns.length;index++)rawValues[columns[index].id]=cells[index];
 return rawValues;
}
/** SQL-like null handling: an empty table cell means the property is absent for this row. */
function matchesPredicates(raw,predicates){
 for(const predicate of predicates){
  const cell=raw[predicate.id]??'';
  if(cell==='')return false;
  if(predicate.type==='number'){
   const compared=compareExactDecimal(parseExactDecimal(cell),predicate.value);
   const matched=predicate.op==='eq'?compared===0:predicate.op==='gt'?compared>0:predicate.op==='gte'?compared>=0:predicate.op==='lt'?compared<0:compared<=0;
   if(!matched)return false;
  }else if(predicate.type==='boolean'){
   if((cell==='true')!==predicate.value)return false;
  }else if(cell!==predicate.value)return false;
 }
 return true;
}
function accumulate(aggregate,raw){
 const cell=raw[aggregate.id]??'';
 if(aggregate.op==='count'){if(cell!=='')aggregate.count++;return;}
 if(cell==='')return;
 const value=parseExactDecimal(cell);
 aggregate.values++;
 if(aggregate.op==='sum'||aggregate.op==='avg')aggregate.sum=addExactDecimal(aggregate.sum,value);
 else if(aggregate.op==='min')aggregate.min=aggregate.min===undefined||compareExactDecimal(value,aggregate.min)<0?value:aggregate.min;
 else aggregate.max=aggregate.max===undefined||compareExactDecimal(value,aggregate.max)>0?value:aggregate.max;
}
function typedValue(type,cell){
 if(cell==='')return null;
 if(type==='number'){const value=Number(cell);return Number.isFinite(value)?value:cell;}
 if(type==='boolean')return cell==='true'?true:cell==='false'?false:cell;
 return cell;
}
function outputRow(columns,cells){
 const rawValues={},values={};
 for(let index=0;index<columns.length;index++){
  const column=columns[index],cell=cells[index];
  rawValues[column.id]=cell;values[column.id]=typedValue(column.type,cell);
 }
 const objectIndex=columns.findIndex(column=>column.id==='objectId');
 return {...(objectIndex>=0&&cells[objectIndex]?{recordId:cells[objectIndex]}:{}),values,rawValues};
}
function aggregateOutputs(aggregates){
 const sums={},output={};
 for(const aggregate of aggregates){
  if(aggregate.op==='count')output[aggregate.key]=String(aggregate.count);
  else if(aggregate.op==='sum'){const formatted=formatExactDecimal(aggregate.sum);sums[aggregate.id]=formatted;output[aggregate.key]=formatted;}
  else if(aggregate.op==='min')output[aggregate.key]=formatExactDecimal(aggregate.min??zeroDecimal);
  else if(aggregate.op==='max')output[aggregate.key]=formatExactDecimal(aggregate.max??zeroDecimal);
  else output[aggregate.key]=formatExactDecimal(aggregate.values?divideExactDecimal(aggregate.sum,BigInt(aggregate.values)):zeroDecimal);
 }
 return {sums,aggregates:output};
}

/* -------------------------------------------------------------------------------------------------
 * Transport. The platform host exposes the type-aware adapter at
 * `/metaontoos-platform/{ontology-kernel-api,semantic-data-api}`; an account-bound tool reaches it
 * with the live session cookie. The personal runtime only reaches the backend contract through its
 * broker (`/api/ontology/kernel`, `/api/data/semantic`), and a token-mode local host reads the
 * backend directly. Both paths carry the same type/version identity and never the retired route.
 * ---------------------------------------------------------------------------------------------- */
function tablePath(viaHost,model,offset){
 const params=viaHost
  ?new URLSearchParams({typeId:model.modelId,typeVersion:model.version,limit:String(scan.pageSize),offset:String(offset)})
  :new URLSearchParams({modelId:model.modelId,version:model.version,typeId:model.modelId,limit:String(scan.pageSize),offset:String(offset)});
 return (viaHost?'/metaontoos-platform/semantic-data-api/table':'/api/data/semantic/table')+'?'+params.toString();
}
/** Resolve the type's active published version through the host adapter (bounded directory scan). */
async function resolveHostType(read,typeId,version){
 if(version!==undefined){
  const result=await read('/metaontoos-platform/ontology-kernel-api/models/'+encodeURIComponent(typeId)+'/versions/'+encodeURIComponent(version));
  if(!result.ok)throw resolveFailure(result);
  return requireModelRecord(result.value,typeId,version);
 }
 const result=await read('/metaontoos-platform/ontology-kernel-api/models/active?typeId='+encodeURIComponent(typeId));
 if(!result.ok)throw resolveFailure(result);
 const value=result.value,selected=value?.definition?.version;
 if(typeof selected!=='string'||!versionPattern.test(selected))throw invalidResponse();
 return requireModelRecord(value,typeId,selected);
}
/** Resolve the same identity from the kernel directory when only the backend contract is reachable. */
async function resolveBackendType(read,typeId,version){
 if(version!==undefined){
  const result=await read('/api/ontology/kernel/models/'+encodeURIComponent(typeId)+'/versions/'+encodeURIComponent(version));
  if(!result.ok)throw resolveFailure(result);
  return requireModelRecord(result.value,typeId,version);
 }
 for(let page=1;page<=scan.directoryMaxPages;page++){
  const result=await read('/api/ontology/kernel/models?page='+page+'&pageSize='+scan.directoryPageSize);
  if(!result.ok)throw resolveFailure(result);
  const body=result.value;
  if(!object(body)||!Array.isArray(body.items)||!object(body.pagination)||!Number.isSafeInteger(body.pagination.totalPages)||body.pagination.totalPages<1)throw invalidResponse();
  if(body.pagination.totalPages>scan.directoryMaxPages)throw failure('OBJECT_QUERY_DATA_PLANE_UNAVAILABLE',503,'对象类型目录超过 40 页扫描上限，请用 version 指定对象类型版本后重试。');
  const entry=body.items.find(item=>object(item)&&item.modelId===typeId&&item.active===true&&item.status==='published');
  if(entry){
   if(typeof entry.version!=='string'||!versionPattern.test(entry.version))throw invalidResponse();
   const detail=await read('/api/ontology/kernel/models/'+encodeURIComponent(typeId)+'/versions/'+encodeURIComponent(entry.version));
   if(!detail.ok)throw resolveFailure(detail);
   const model=requireModelRecord(detail.value,typeId,entry.version);
   // The reused directory projection must still describe the immutable record that was read.
   if(model.revision!==entry.revision||model.digest!==entry.digest)throw invalidResponse();
   return model;
  }
  if(page>=body.pagination.totalPages)break;
 }
 throw failure('OBJECT_QUERY_TYPE_NOT_FOUND',404);
}
/** Scan the bounded table window, filter, aggregate and slice the requested page. */
async function scanTable(read,query,model,viaHost){
 let columns=null,total=null,dataRevision=null,scanned=0,matchingCount=0,predicates=null,aggregates=null;
 const rows=[],offsetStart=(query.page-1)*query.pageSize;
 for(let page=0;page<scan.maxPages;page++){
  const offset=page*scan.pageSize;
  if(total!==null&&offset>=total)break;
  const result=await read(tablePath(viaHost,model,offset));
  if(!result.ok)throw tableFailure(result);
  const parsed=tablePage(result.value,model);
  if(!parsed)throw invalidResponse();
  if(columns===null){
   columns=parsed.columns;
   const byId=new Map(columns.map(column=>[column.id,column]));
   predicates=compileFilters(query,byId);aggregates=compileAggregates(query,byId);
  }else if(!sameColumns(columns,parsed.columns))throw invalidResponse();
  if(total===null)total=parsed.total;
  else if(total!==parsed.total)throw failure('OBJECT_QUERY_REVISION_CHANGED',409);
  if(parsed.dataRevision!==undefined){
   if(dataRevision!==null&&parsed.dataRevision!==dataRevision)throw failure('OBJECT_QUERY_REVISION_CHANGED',409);
   dataRevision=parsed.dataRevision;
  }
  for(const cells of parsed.rows){
   const raw=rowValues(columns,cells);
   if(!matchesPredicates(raw,predicates))continue;
   if(matchingCount>=offsetStart&&rows.length<query.pageSize)rows.push(outputRow(columns,cells));
   matchingCount++;
   for(const aggregate of aggregates)accumulate(aggregate,raw);
  }
  scanned+=parsed.rows.length;
  if(scanned>total)throw failure('OBJECT_QUERY_REVISION_CHANGED',409);
  if(scanned>=total)break;
  if(parsed.rows.length<scan.pageSize)break;
 }
 const {sums,aggregates:aggregateValues}=aggregateOutputs(aggregates??[]);
 return {columns:columns??[],total:total??0,scanned,complete:scanned>=total,matchingCount,rows,sums,aggregates:aggregateValues};
}
/** Re-validate the result against the same contract before it reaches the agent. */
function verifyResult(value,query){
 if(!object(value)||!object(value.evidence))throw invalidResponse();
 const evidence=value.evidence;
 if(value.objectId!==query.objectId||value.mode!==query.mode||value.page!==query.page||value.pageSize!==query.pageSize)throw invalidResponse();
 if(typeof value.modelVersion!=='string'||!versionPattern.test(value.modelVersion)||query.version!==undefined&&value.modelVersion!==query.version)throw invalidResponse();
 if(!Number.isSafeInteger(value.revision)||value.revision<1)throw invalidResponse();
 if(typeof value.readAt!=='string'||!Number.isFinite(Date.parse(value.readAt)))throw invalidResponse();
 if(typeof value.complete!=='boolean'||evidence.complete!==value.complete)throw invalidResponse();
 if(!Number.isSafeInteger(value.totalRows)||value.totalRows<0||value.totalRows>10000000||evidence.totalRows!==value.totalRows)throw invalidResponse();
 if(!Number.isSafeInteger(evidence.scannedRows)||evidence.scannedRows<0||evidence.scannedRows>scan.maxRows||evidence.scannedRows>value.totalRows)throw invalidResponse();
 if(!Array.isArray(evidence.sources)||evidence.sources.length!==0)throw invalidResponse();
 if(value.complete&&(value.totalRows>scan.maxRows||evidence.scannedRows!==value.totalRows))throw invalidResponse();
 if(!Number.isSafeInteger(value.matchingCount)||value.matchingCount<0||value.matchingCount>evidence.scannedRows)throw invalidResponse();
 if(!Array.isArray(value.rows)||value.rows.length>query.pageSize)throw invalidResponse();
 if(!Array.isArray(value.fields)||value.fields.length<1||value.fields.length>400)throw invalidResponse();
 const fieldIds=new Set();
 for(const field of value.fields){
  if(!object(field)||!propertyIdOk(field.id)||!columnTypes.has(field.type)||typeof field.name!=='string'||field.name.length<1||field.name.length>200||fieldIds.has(field.id))throw invalidResponse();
  fieldIds.add(field.id);
 }
 for(const item of [...query.filters,...query.aggregates])if(!fieldIds.has(item.propertyId))throw invalidResponse();
 for(const row of value.rows){
  if(!object(row)||!object(row.values))throw invalidResponse();
  if(Object.keys(row.values).some(key=>!fieldIds.has(key)))throw invalidResponse();
  if(row.rawValues!==undefined&&!object(row.rawValues))throw invalidResponse();
  if(row.recordId!==undefined&&(typeof row.recordId!=='string'||row.recordId.length<1||row.recordId.length>200))throw invalidResponse();
 }
 if(!object(value.sums)||!object(value.aggregates)||!object(value.limits))throw invalidResponse();
 for(const aggregate of query.aggregates){
  const key=`${aggregate.op}:${aggregate.propertyId}`;
  if(typeof value.aggregates[key]!=='string'||!decimalText.test(value.aggregates[key]))throw invalidResponse();
  if(aggregate.op==='sum'&&(typeof value.sums[aggregate.propertyId]!=='string'||!decimalText.test(value.sums[aggregate.propertyId])))throw invalidResponse();
 }
 return value;
}

/**
 * Exact read tool over the ADR 0024 object-type data plane. Mounted alongside chart tools in both
 * desktop and personal runtimes.
 */
export function registerMetaOntoOSObjectQuery(ctx,{config,origin,bindings}){
 if(!config||!bindings)throw failure('OBJECT_QUERY_BINDING_UNAVAILABLE',503);
 // An account-bound platform host has the type-aware adapter; a personal runtime only reaches the
 // backend contract through its broker. A token-mode local host reads the backend directly.
 const viaHost=config.authMode==='account'&&config.applicationTransport!=='personal-broker';
 if(viaHost&&(typeof origin!=='string'||!origin))throw failure('OBJECT_QUERY_DATA_PLANE_UNAVAILABLE',503);
 const readOrigin=viaHost?origin:config.origin;
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_object_query',
  description:'按对象类型读取当前账号获授权的实体行：objectId 是对象类型 id（历史字段名保留以兼容预设），先解析该类型的 active 已发布版本，再从语义表数据面分页读取，最多扫描 5000 行（5×1000）。返回分页明细、匹配行数 matchingCount、精确十进制聚合 aggregates[\'op:propertyId\'] 与 sums[propertyId]，以及显式 complete/scannedRows/totalRows。complete=false 时 matchingCount 与聚合只覆盖已扫描行，不是全量，不得当作完整结果。最多 10 个 AND 筛选、100 行/页；propertyId 必须来自返回 fields（语义表 columns），禁止凭标签猜 ID。数据始终来自该对象类型的已发布版本；旧 PostgreSQL release 查询面不再读取。',
  parameters:objectQueryParameters,timeoutMs:30000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  async execute(args,exec){
   const query=validateObjectQueryShape(args);
   if(!typeIdPattern.test(query.objectId))throw failure('INVALID_OBJECT_QUERY',422,'objectId 必须是对象类型 id（字母、数字、- 或 _，最长 128 字符）。');
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal,AbortSignal.timeout(25000)]);
   const live=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);signal.throwIfAborted();if(!bindings.valid(exec.agent,binding))throw failure('OBJECT_QUERY_BINDING_REVOKED',403);};
   await live();
   const read=async path=>{
    let response;
    try{
     // The host adapter is same-origin internal traffic: omit Origin (its GET admission only checks
     // a supplied Origin). The broker contract requires the public Origin it was configured with.
     response=await fetch(readOrigin+path,{method:'GET',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',...(viaHost?{}:{Origin:origin}),...(binding.cookie?{Cookie:binding.cookie}:{})},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
    }catch(error){if(signal.aborted)throw error;await live();return {ok:false,network:true,status:503};}
    await live();
    if(!response.ok){
     let payload;try{if(response.headers.get('content-type')?.includes('application/json'))payload=await boundedJson(response.body,65536,signal);else await response.body?.cancel();}catch(error){if(signal.aborted)throw error;}
     await live();return {ok:false,status:response.status,payload};
    }
    await live();
    if(!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();return {ok:false,status:response.status,invalid:true};}
    let value;try{value=await boundedJson(response.body,2*1024*1024,signal);}catch(error){if(signal.aborted)throw error;return {ok:false,status:response.status,invalid:true};}
    await live();return {ok:true,status:response.status,value};
   };
   const model=viaHost?await resolveHostType(read,query.objectId,query.version):await resolveBackendType(read,query.objectId,query.version);
   const table=await scanTable(read,query,model,viaHost);
   await live();
   if(table.total>0&&table.scanned===0)throw invalidResponse();
   const value={
    objectId:query.objectId,mode:query.mode,modelVersion:model.version,revision:model.revision,readAt:new Date().toISOString(),
    complete:table.complete,page:query.page,pageSize:query.pageSize,totalRows:table.total,matchingCount:table.matchingCount,
    rows:table.rows,sums:table.sums,aggregates:table.aggregates,
    fields:table.columns.map(({id,name,type})=>({id,name,type})),
    evidence:{complete:table.complete,totalRows:table.total,scannedRows:table.scanned,sources:[]},
    limits:queryLimits
   };
   const verified=verifyResult(value,query);
   if(Buffer.byteLength(JSON.stringify(verified),'utf8')>OBJECT_QUERY_LIMITS.responseBytes)throw failure('QUERY_RESPONSE_LIMIT',422);
   return verified;
  }
 }));
}
