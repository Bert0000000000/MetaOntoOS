import {isIP} from 'node:net';
import {DomainError} from '../ontology/domain.ts';
import type {DataColumn} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {DataDatasetContractRequest,DataDatasetInput,DataDatasetPartitioning,DataHttpAuth,DataHttpConfig,DataHttpField,DataHttpPagination,DataHttpSourceInput,DataIncrementalConfig,DataJson,DataPostgresSelection} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {validatePostgresSelectionShape} from './postgres-domain.ts';
import {validateIncrementalShape} from './postgres-incremental.ts';
import {validateQualityPolicy,validateQualityRulesShape} from './dataset-quality.ts';
import {validateSloConfig} from './dataset-slo.ts';
import {validateSourceOperations} from './source-operations.ts';

const MAX_FIELDS=50,MAX_CELL_BYTES=16*1024,MAX_CONFIG_BYTES=16*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(code:string,message:string):never{throw new DomainError(message,422,code);}
function object(value:unknown,code:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail(code,'数据配置格式无效。');
  return value as Record<string,unknown>;
}
function keys(input:Record<string,unknown>,required:string[],optional:string[]=[],code='INVALID_DATA_HTTP_CONFIG'):void{
  if(required.some(key=>!Object.hasOwn(input,key))||Reflect.ownKeys(input).some(key=>typeof key!=='string'||![...required,...optional].includes(key)))fail(code,'数据配置包含缺失或不支持的参数。');
}
function text(value:unknown,min:number,max:number,trim=false):value is string{
  return typeof value==='string'&&value.length>=min&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value)&&(!trim||value===value.trim());
}
function pointer(path:unknown,code='INVALID_DATA_POINTER'):asserts path is string{
  if(typeof path!=='string'||path.length>1024||/[\u0000-\u001f\u007f]/.test(path)||path!==''&&!path.startsWith('/')||/~(?:[^01]|$)/.test(path))fail(code,'请填写有效的 JSON Pointer 路径。');
}

/** Reject URL parser aliases before origin approval; resource parameters live in query. */
export function dataHttpUrl(value:unknown):URL{
  function invalid():never{return fail('INVALID_DATA_HTTP_CONFIG','请填写不含凭据、查询串或片段的 HTTP 资源地址。');}
  if(!text(value,1,2048,true)||/[\\\s?#]/.test(value))invalid();
  let url:URL;try{url=new URL(value as string);}catch{return invalid();}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)invalid();
  const authority=/^https?:\/\/([^/]+)/i.exec(value as string)?.[1];
  if(!authority||authority.includes('@')||authority.includes('%'))invalid();
  const rawHost=authority.startsWith('[')?authority.slice(1,authority.indexOf(']')):authority.split(':')[0]!;
  const host=url.hostname.replace(/^\[|\]$/g,'');
  if(isIP(host)===4&&rawHost!==host||isIP(host)===6&&isIP(rawHost)!==6||!isIP(host)&&(!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(rawHost)||rawHost.toLowerCase()!==host))invalid();
  return url;
}

/** Empty path selects the root. Missing paths return undefined, never inherited properties. */
export function dataPointer(value:unknown,path:string):unknown{
  pointer(path);
  if(path==='')return value;
  let current=value;
  for(const raw of path.slice(1).split('/')){
    const key=raw.replace(/~1/g,'/').replace(/~0/g,'~');
    if(current===null||typeof current!=='object'||!Object.hasOwn(current,key))return undefined;
    if(Array.isArray(current)&&(!/^(0|[1-9][0-9]*)$/.test(key)||!Number.isSafeInteger(Number(key))))return undefined;
    current=(current as Record<string,unknown>)[key];
  }
  return current;
}

function json(value:unknown,code:string):DataJson{
  const active=new Set<object>();let count=0;
  function visit(item:unknown,depth:number):void{
    if(++count>20000||depth>32)fail(code,'固定 JSON 请求体过大或嵌套过深。');
    if(item===null||typeof item==='string'||typeof item==='boolean'||typeof item==='number'&&Number.isFinite(item))return;
    if(typeof item!=='object'||!item||active.has(item))fail(code,'固定请求体必须是有效 JSON。');
    if(!Array.isArray(item))object(item,code);
    active.add(item);
    if(Array.isArray(item)){for(let index=0;index<item.length;index++){if(!Object.hasOwn(item,index))fail(code,'固定请求体必须是有效 JSON。');visit(item[index],depth+1);}}
    else for(const key of Reflect.ownKeys(item)){if(typeof key!=='string')fail(code,'固定请求体必须是有效 JSON。');visit((item as Record<string,unknown>)[key],depth+1);}
    active.delete(item);
  }
  visit(value,0);
  return value as DataJson;
}

const safeParameter=(value:unknown):value is string=>text(value,1,128,true)&&/^[a-zA-Z0-9_.~\[\]-]+$/.test(value);
function authentication(value:unknown):DataHttpAuth{
  const code='INVALID_DATA_HTTP_CONFIG',input=object(value,code);
  if(input.kind==='none'){keys(input,['kind']);return {kind:'none'};}
  if(input.kind!=='bearer'&&input.kind!=='header')fail(code,'数据源认证方式无效。');
  keys(input,input.kind==='bearer'?['kind','credentialRef']:['kind','credentialRef','headerName']);
  if(!text(input.credentialRef,1,100,true))fail(code,'请选择有效的数据凭据引用。');
  if(input.kind==='bearer')return {kind:'bearer',credentialRef:input.credentialRef};
  if(!text(input.headerName,1,100,true)||!/^[-!#$%&'*+.^_`|~0-9a-z]+$/i.test(input.headerName))fail(code,'API Key 请求头无效。');
  const name=input.headerName.toLowerCase();
  if(['host','cookie','set-cookie','connection','keep-alive','te','trailer','transfer-encoding','upgrade','expect','accept','origin','referer','forwarded','x-real-ip'].includes(name)||/^(?:content-|proxy-|sec-|x-forwarded-)/.test(name))fail(code,'此请求头不能用于数据源认证。');
  return {kind:'header',credentialRef:input.credentialRef,headerName:input.headerName};
}
function pagination(value:unknown,query:Record<string,string>):DataHttpPagination{
  const code='INVALID_DATA_HTTP_CONFIG',input=object(value,code);
  if(input.kind==='none'){keys(input,['kind']);return {kind:'none'};}
  if(!['page','offset','cursor'].includes(String(input.kind)))fail(code,'数据源分页方式无效。');
  keys(input,input.kind==='cursor'?['kind','parameter','sizeParameter','size','nextCursorPath']:['kind','parameter','sizeParameter','size','start']);
  if(!safeParameter(input.parameter)||!safeParameter(input.sizeParameter)||input.parameter===input.sizeParameter||Object.hasOwn(query,input.parameter)||Object.hasOwn(query,input.sizeParameter)||!Number.isSafeInteger(input.size)||Number(input.size)<1||Number(input.size)>100)fail(code,'分页参数、页大小或固定查询参数冲突。');
  if(input.kind==='cursor'){
    pointer(input.nextCursorPath,code);
    return {kind:'cursor',parameter:input.parameter,sizeParameter:input.sizeParameter,size:Number(input.size),nextCursorPath:input.nextCursorPath};
  }
  if(input.kind==='page'&&input.start!==0&&input.start!==1||input.kind==='offset'&&input.start!==0)fail(code,'页码起点必须为零或一，偏移起点必须为零。');
  return {kind:input.kind as 'page'|'offset',parameter:input.parameter,sizeParameter:input.sizeParameter,size:Number(input.size),start:Number(input.start)};
}

export function validateHttpConfig(value:unknown):DataHttpConfig{
  const code='INVALID_DATA_HTTP_CONFIG',input=object(value,code);
  keys(input,['url','method','query','body','auth','recordsPath','keyPath','pagination']);
  const url=dataHttpUrl(input.url);
  if(input.method!=='GET'&&input.method!=='POST'||input.method==='GET'&&input.body!==null)fail(code,'仅支持 GET 或固定 JSON 请求体的只读 POST。');
  const rawQuery=object(input.query,code),query:Record<string,string>=Object.fromEntries([]);
  if(Reflect.ownKeys(rawQuery).length>50)fail(code,'固定查询参数最多五十项。');
  for(const key of Reflect.ownKeys(rawQuery)){
    if(typeof key!=='string'||!safeParameter(key)||!text(rawQuery[key],0,2000))fail(code,'固定查询参数必须是有效的字符串。');
    Object.defineProperty(query,key,{value:rawQuery[key],enumerable:true,writable:true,configurable:true});
  }
  pointer(input.recordsPath,code);pointer(input.keyPath,code);
  const result:DataHttpConfig={url:url.href,method:input.method as 'GET'|'POST',query,body:json(input.body,code),auth:authentication(input.auth),recordsPath:input.recordsPath,keyPath:input.keyPath,pagination:pagination(input.pagination,query)};
  if(Buffer.byteLength(JSON.stringify(result))>MAX_CONFIG_BYTES)fail(code,'数据源配置超过允许大小。');
  // Return a detached JSON value so later caller mutation cannot bypass validation.
  return JSON.parse(JSON.stringify(result)) as DataHttpConfig;
}

function metadata(input:Record<string,unknown>,code:string):void{
  if(input.requestId!==undefined&&(typeof input.requestId!=='string'||!uuid.test(input.requestId))||input.revision!==undefined&&(!Number.isSafeInteger(input.revision)||Number(input.revision)<0))fail(code,'请求标识或修订号无效。');
}
function label(input:Record<string,unknown>,code:string):{name:string;description:string;status:'active'|'disabled'}{
  if(typeof input.name!=='string'||!text(input.name.trim(),1,120)||typeof input.description!=='string'||input.description.length>2000||/[\u0000\u007f]/.test(input.description)||!['active','disabled'].includes(String(input.status)))fail(code,'请填写有效的名称、说明和状态。');
  return {name:(input.name as string).trim(),description:input.description as string,status:input.status as 'active'|'disabled'};
}
export function validateSourceInput(value:unknown):DataHttpSourceInput{
  const code='INVALID_DATA_SOURCE_INPUT',input=object(value,code);
  keys(input,['name','description','status','config'],['requestId','revision','operations'],code);metadata(input,code);
  const fields=label(input,code),operations=input.operations===undefined?undefined:validateSourceOperations(input.operations);
  try{return {...fields,config:validateHttpConfig(input.config),...(operations!==undefined?{operations}:{})};}catch(error){if(error instanceof DomainError)fail(code,'HTTP 数据源配置无效。');throw error;}
}
function fields(value:unknown,code:string):DataHttpField[]{
  if(!Array.isArray(value)||!value.length||value.length>MAX_FIELDS)fail(code,'请选择一至五十个字段。');
  const names=new Set<string>(),paths=new Set<string>();
  return (value as unknown[]).map(item=>{
    const field=object(item,code);keys(field,['name','path'],[],code);pointer(field.path,code);
    if(typeof field.name!=='string'||!text(field.name.trim(),1,120)||names.has(field.name.trim())||paths.has(field.path))fail(code,'字段名称或路径无效、重复。');
    const name=(field.name as string).trim();names.add(name);paths.add(field.path);
    return {name,path:field.path};
  });
}
/** The request may choose the policy only; the structural baseline is always server-derived. */
function contractRequest(value:unknown):DataDatasetContractRequest|undefined{
  const code='INVALID_DATA_DATASET_INPUT';if(value===undefined)return undefined;
  const input=object(value,code);keys(input,[],['compatPolicy'],code);
  if(input.compatPolicy!==undefined&&input.compatPolicy!=='strict'&&input.compatPolicy!=='additive')fail(code,'契约兼容策略须为 strict 或 additive。');
  return input.compatPolicy===undefined?{}:{compatPolicy:input.compatPolicy as 'strict'|'additive'};
}
/** Shape only; column existence and date/time type are checked against the source structure on save. */
function partitioningRequest(value:unknown,fieldCount:number):DataDatasetPartitioning|undefined{
  const code='INVALID_DATA_DATASET_INPUT';if(value===undefined)return undefined;
  const input=object(value,code);keys(input,['columnId','unit'],[],code);
  if(input.unit!=='day')fail(code,'分区单位当前仅支持 day。');
  const match=typeof input.columnId==='string'?/^column-([1-9]\d{0,2})$/.exec(input.columnId):null;
  if(!match||Number(match[1])>fieldCount)fail('PARTITION_COLUMN_UNKNOWN','分区列不在当前字段投影中。');
  return {columnId:input.columnId as string,unit:'day'};
}
export function validateDatasetInput(value:unknown):DataDatasetInput{
  const code='INVALID_DATA_DATASET_INPUT',input=object(value,code);
  keys(input,['name','description','sourceId','sourceRevision','mode','fields','status'],['requestId','revision','schedule','postgres','incremental','partitioning','qualityRules','qualityPolicy','slo','contract','acknowledgeBreakingContract','contractApprovalReason'],code);metadata(input,code);
  const contract=contractRequest(input.contract);
  if(input.acknowledgeBreakingContract!==undefined&&typeof input.acknowledgeBreakingContract!=='boolean')fail(code,'破坏性变更确认参数无效。');
  if(input.contractApprovalReason!==undefined&&!text(input.contractApprovalReason,1,240,true))fail(code,'契约批准原因须为一至二百四十个不含首尾空白或控制字符的字符。');
  if(input.acknowledgeBreakingContract===true&&input.contractApprovalReason===undefined)fail('CONTRACT_APPROVAL_REASON_REQUIRED','确认破坏性变更时必须填写批准原因（不超过 240 字）。');
  if(input.contractApprovalReason!==undefined&&input.acknowledgeBreakingContract!==true)fail(code,'批准原因只能与确认破坏性变更同时提交。');
  const labels=label(input,code);
  if(typeof input.sourceId!=='string'||!uuid.test(input.sourceId)||!Number.isSafeInteger(input.sourceRevision)||Number(input.sourceRevision)<0||input.mode!=='copy'&&input.mode!=='live')fail(code,'数据源、检查修订或获取模式无效。');
  let schedule:{intervalMinutes:number;enabled:boolean}|undefined;
  if(input.schedule!==undefined){
    const value=object(input.schedule,code);keys(value,['intervalMinutes','enabled'],[],code);
    if(!Number.isSafeInteger(value.intervalMinutes)||Number(value.intervalMinutes)<5||Number(value.intervalMinutes)>10080||typeof value.enabled!=='boolean')fail(code,'定时同步间隔须为 5 至 10080 分钟。');
    schedule={intervalMinutes:Number(value.intervalMinutes),enabled:value.enabled};
  }
  let postgres:DataPostgresSelection|undefined;
  try{postgres=input.postgres===undefined?undefined:validatePostgresSelectionShape(input.postgres);}catch(error){if(error instanceof DomainError)fail(code,'数据库读取范围无效。');throw error;}
  let incremental:DataIncrementalConfig|undefined;
  try{incremental=input.incremental===undefined?undefined:validateIncrementalShape(input.incremental);}catch(error){if(error instanceof DomainError)fail(code,'增量同步配置无效。');throw error;}
  if(incremental&&(postgres===undefined||input.mode!=='copy'))fail(code,'增量同步只适用于数据库同步副本数据集。');
  const parsedFields=fields(input.fields,code),partitioning=partitioningRequest(input.partitioning,parsedFields.length);
  if(partitioning&&incremental)fail('PARTITION_INCREMENTAL_UNSUPPORTED','分区运行与增量同步不能同时启用；请使用非增量数据集。');
  const qualityRules=input.qualityRules===undefined?undefined:validateQualityRulesShape(input.qualityRules),qualityPolicy=validateQualityPolicy(input.qualityPolicy),slo=validateSloConfig(input.slo);
  return {...labels,sourceId:input.sourceId as string,sourceRevision:Number(input.sourceRevision),mode:input.mode as 'copy'|'live',fields:parsedFields,...(schedule?{schedule}:{}),...(postgres?{postgres}:{}),...(incremental?{incremental}:{}),...(partitioning?{partitioning}:{}),...(qualityRules!==undefined?{qualityRules}:{}),...(qualityPolicy!==undefined?{qualityPolicy}:{}),...(slo!==undefined?{slo}:{}),...(contract!==undefined?{contract}:{}),...(input.acknowledgeBreakingContract!==undefined?{acknowledgeBreakingContract:input.acknowledgeBreakingContract as boolean}:{}),...(input.contractApprovalReason!==undefined?{contractApprovalReason:input.contractApprovalReason as string}:{})};
}

export function discoverHttpFields(records:unknown[]):DataHttpField[]{
  const discovered:DataHttpField[]=[],seen=new Set<string>();
  for(const item of records.slice(0,20)){
    if(!item||typeof item!=='object'||Array.isArray(item))continue;
    for(const key of Object.keys(item)){
      if(seen.has(key))continue;seen.add(key);
      const path='/'+key.replace(/~/g,'~0').replace(/\//g,'~1');
      if(!text(key,1,120)||path.length>1024)continue;
      discovered.push({name:key,path});if(discovered.length===MAX_FIELDS)return discovered;
    }
  }
  return discovered.length||!records.length?discovered:[{name:'值',path:''}];
}
export function projectHttpRecords(records:unknown[],selected:DataHttpField[],startRow=1):{columns:DataColumn[];rows:{row:number;values:string[]}[]}{
  const checked=fields(selected,'INVALID_DATA_FIELDS');
  if(!Array.isArray(records)||!Number.isSafeInteger(startRow)||startRow<1||!Number.isSafeInteger(startRow+records.length))fail('INVALID_DATA_FIELDS','原始行号无效。');
  const columns:DataColumn[]=checked.map((field,index)=>({id:'column-'+(index+1),column:index+1,name:field.name,types:{}}));
  const rows=records.map((record,index)=>({row:startRow+index,values:checked.map((field,column)=>{
    const value=dataPointer(record,field.path),type=value===undefined?'missing':value===null?'null':Array.isArray(value)?'array':typeof value;
    let rendered:string;
    try{rendered=value===undefined?'':typeof value==='string'?value:JSON.stringify(value);}catch{fail('INVALID_DATA_FIELDS','字段值不能转换为 JSON。');}
    if(rendered===undefined)fail('INVALID_DATA_FIELDS','字段值不能转换为 JSON。');
    if(Buffer.byteLength(rendered!)>MAX_CELL_BYTES)fail('DATA_CELL_TOO_LARGE','单元格超过十六 KiB，无法保存完整结果。');
    const types=columns[column]!.types;types[type]=(types[type]??0)+1;
    return rendered!;
  })}));
  return {columns,rows};
}
