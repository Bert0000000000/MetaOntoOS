import {OBJECT_QUERY_LIMITS,validateObjectQueryShape,type ObjectQuery,type ObjectQueryResult} from '../contracts/object-query.mjs';
export interface ObjectQueryService {query(input:ObjectQuery,signal?:AbortSignal):Promise<ObjectQueryResult>}
export function createHttpObjectQueryService(options:{fetch?:typeof fetch}={}):ObjectQueryService {
 const fetcher=options.fetch??globalThis.fetch;
 return {async query(input,signal){
  const request=validateObjectQueryShape(input);signal?.throwIfAborted();
  const response=await fetcher('/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',redirect:'error',signal,body:JSON.stringify({request:input})});
  if(Number(response.headers.get('content-length'))>OBJECT_QUERY_LIMITS.responseBytes){await response.body?.cancel();throw Error('查询响应过大。');}
  let size=0,bodyText='';const reader=response.body?.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  const cancel=()=>{void reader?.cancel().catch(()=>{});};signal?.addEventListener('abort',cancel,{once:true});
  try{if(reader)while(true){signal?.throwIfAborted();const {done,value}=await reader.read();signal?.throwIfAborted();if(done)break;size+=value.length;if(size>OBJECT_QUERY_LIMITS.responseBytes){await reader.cancel();throw Error('查询响应过大。');}bodyText+=decoder.decode(value,{stream:true});}bodyText+=decoder.decode();}finally{signal?.removeEventListener('abort',cancel);reader?.releaseLock();}
  signal?.throwIfAborted();let value:any;try{value=JSON.parse(bodyText);}catch{throw Error('查询响应无效。');}
  if(!response.ok)throw Object.assign(Error(typeof value?.message==='string'?value.message:'当前账号不能查询此对象。'),{code:value?.code,status:response.status});
  if(!response.headers.get('content-type')?.includes('application/json')||value?.complete!==true||value.evidence?.complete!==true||value.objectId!==request.objectId||value.mode!==request.mode||request.version!==undefined&&value.modelVersion!==request.version||value.page!==request.page||value.pageSize!==request.pageSize||!Number.isSafeInteger(value.totalRows)||value.totalRows<0||value.totalRows>OBJECT_QUERY_LIMITS.maxRows||!Number.isSafeInteger(value.matchingCount)||value.matchingCount<0||value.matchingCount>value.totalRows||!Array.isArray(value.rows)||value.rows.length>request.pageSize||!Array.isArray(value.fields)||!value.sums||request.aggregates.some(a=>typeof value.sums[a.propertyId]!=='string'||!/^[-]?\d+(?:\.\d+)?$/.test(value.sums[a.propertyId])))throw Error('查询响应与当前对象、版本或分页不一致。');
  const record=(x:any)=>x&&typeof x==='object'&&!Array.isArray(x),text=(x:any)=>typeof x==='string'&&x.length>0;
  if(!Number.isSafeInteger(value.revision)||value.revision<0||!Number.isFinite(Date.parse(value.readAt))||value.evidence.totalRows!==value.totalRows||value.evidence.scannedRows!==value.totalRows||!Array.isArray(value.evidence.sources)||!Array.isArray(value.evidence.duplicateRecordIds)||!Number.isSafeInteger(value.evidence.missingIdentityRows)||new Set(value.rows.map((r:any)=>r?.canonicalRowId)).size!==value.rows.length||value.rows.some((r:any)=>!record(r)||!text(r.recordId)||!text(r.canonicalRowId)||!record(r.values)||!record(r.rawValues)||!['present','missing'].includes(r.identityStatus)||!Array.isArray(r.missingFields)||!record(r.provenance)||!text(r.provenance.sourceId)||!Array.isArray(r.provenance.bindingIds))||value.fields.some((f:any)=>!record(f)||!text(f.id)||!text(f.name)||!text(f.key)||!text(f.type)||!['source','platform','derived'].includes(f.origin)))throw Error('查询行、字段或完整性证据无效。');
  return value as ObjectQueryResult;
 }};
}
