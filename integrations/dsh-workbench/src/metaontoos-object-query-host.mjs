import {OBJECT_QUERY_LIMITS,objectQueryParameters,validateObjectQueryShape} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';
import {boundedJson} from './recognition-inference.mjs';
const failure=(code='OBJECT_QUERY_UNAVAILABLE',status=503)=>Object.assign(new Error('对象查询未完成，请核对当前账号、属性标识及来源状态。'),{code,status});
const safeCodes=new Set(['PERSONAL_RUNTIME_UNAVAILABLE','PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_FORBIDDEN','INVALID_OBJECT_QUERY','QUERY_PROPERTY_INVALID','QUERY_VALUE_MISSING','QUERY_VALUE_INVALID','QUERY_DECIMAL_INVALID','QUERY_DECIMAL_OVERFLOW','QUERY_RESPONSE_LIMIT','BOUND_SCAN_LIMIT','BOUND_OBJECT_UNBOUND','BOUND_SOURCE_UNAVAILABLE','BOUND_FIELD_MISSING','BOUND_MAPPING_CONFLICT','BOUND_OVERLAP_AMBIGUOUS','BOUND_VALUE_INVALID','DATA_INCOMPLETE','DATA_FULL_READ_REQUIRED','ASSET_DISABLED']);
/** Exact read tool, mounted alongside chart tools in both desktop and personal runtimes. */
export function registerMetaOntoOSObjectQuery(ctx,{config,origin,bindings}){
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_object_query',
  description:'读取当前账号获授权对象的完整绑定行集，返回分页明细、全部匹配行数与精确十进制 sum 字符串。最多 10 个 AND 筛选、100 行/页、完整扫描 50000 行。先从授权 schema 或无筛选查询返回的 fields 获取真实 propertyId，禁止凭标签猜 ID。总数与 sum 不受分页影响；失败或来源不完整不可当作 0。',
  parameters:objectQueryParameters,timeoutMs:30000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  async execute(args,exec){
   const query=validateObjectQueryShape(args);
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal,AbortSignal.timeout(25000)]);
   const live=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);signal.throwIfAborted();if(!bindings.valid(exec.agent,binding))throw failure('OBJECT_QUERY_BINDING_REVOKED',403);};
   await live();
   const body=JSON.stringify({request:args});
   if(Buffer.byteLength(body)>OBJECT_QUERY_LIMITS.requestBytes)throw failure('INVALID_OBJECT_QUERY',422);
   const response=await fetch(config.origin+'/api/ontology/objects/query',{method:'POST',headers:{Authorization:`Bearer ${config.token}`,Origin:origin,Accept:'application/json','Content-Type':'application/json',...(binding.cookie?{Cookie:binding.cookie}:{})},body,redirect:'error',signal});
   await live();
   if(!response.ok){
    let error;try{if(response.headers.get('content-type')?.includes('application/json'))error=await boundedJson(response.body,65536,signal);else await response.body?.cancel();}catch(cause){if(signal.aborted)throw cause;}
    await live();throw failure(safeCodes.has(error?.code)?error.code:[401,403].includes(response.status)?'OBJECT_QUERY_BUSINESS_READ_REJECTED':'OBJECT_QUERY_UNAVAILABLE',response.status);
   }
   if(!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();throw failure();}
   const value=await boundedJson(response.body,OBJECT_QUERY_LIMITS.responseBytes,signal);await live();
   if(value?.complete!==true||value.evidence?.complete!==true||value.objectId!==query.objectId||value.mode!==query.mode||query.version!==undefined&&value.modelVersion!==query.version||!Number.isSafeInteger(value.totalRows)||value.totalRows<0||value.totalRows>50000||!Number.isSafeInteger(value.matchingCount)||value.matchingCount<0||value.matchingCount>value.totalRows||!Array.isArray(value.rows)||value.rows.length>query.pageSize||!Array.isArray(value.fields)||!value.sums||query.aggregates.some(a=>typeof value.sums[a.propertyId]!=='string'||!/^[-]?\d+(?:\.\d+)?$/.test(value.sums[a.propertyId])))throw failure('OBJECT_QUERY_RESPONSE_INVALID',502);
   return value;
  },
 }));
}
