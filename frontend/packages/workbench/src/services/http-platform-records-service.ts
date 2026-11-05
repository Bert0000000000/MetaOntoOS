import type {PlatformRecord,PlatformRecordHistory,PlatformRecordModelRef,PlatformRecordRevision,PlatformRecordValues,PlatformRecordWriteInput,PlatformRecordWriteResult,PlatformRecordsService} from '../contracts/platform-records.ts';

const LIMIT=2*1024*1024;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v&&v!=='.'&&v!=='..'&&!/[\p{Cc}\p{Cs}%\\]/u.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=200&&v.trim()===v&&v!=='.'&&v!=='..'&&!/[\p{Cc}\p{Cs}%\\]/u.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const modelRef=(v:unknown):v is PlatformRecordModelRef=>shape(v,['modelId','version','digest'])&&id(v.modelId)&&id(v.version)&&digest(v.digest);
const values=(v:unknown):v is PlatformRecordValues=>record(v)&&Object.keys(v).length<=200&&Object.entries(v).every(([field,value])=>key(field)&&(typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)));
const source=(v:unknown)=>record(v)&&v.kind!==undefined&&(v.kind==='http-snapshot'||v.kind==='file-asset')&&digest(v.datasetId)&&count(v.row)&&v.row>=1&&typeof v.mappingRunId==='string'&&v.mappingRunId.length>0
 &&(v.assetId===undefined||typeof v.assetId==='string'&&v.assetId.length>0&&v.assetId.length<=1500)
 &&(v.runId===undefined||typeof v.runId==='string'&&v.runId.length>0);
const invalid=()=>Object.assign(Error('平台记录响应无效或与请求不一致，请重新读取。'),{code:'INVALID_PLATFORM_RECORD_RESPONSE'});
const errorOf=(value:unknown,status:number)=>Object.assign(Error(record(value)&&typeof value.message==='string'&&value.message.length<=1000?value.message:`平台记录请求失败（${status}）。`),{status,code:record(value)&&typeof value.code==='string'?value.code:'PLATFORM_RECORD_API_UNAVAILABLE'});

function objectRecord(v:unknown,objectId?:string,typeId?:string):v is PlatformRecord{
 const keys=['objectId','typeId','model','revision','values',...(record(v)&&Object.hasOwn(v,'source')?['source']:[])];
 return shape(v,keys)&&id(v.objectId)&&id(v.typeId)&&modelRef(v.model)&&count(v.revision)&&v.revision>0&&values(v.values)&&(!Object.hasOwn(v,'source')||source(v.source))
  &&(objectId===undefined||v.objectId===objectId)&&(typeId===undefined||v.typeId===typeId);
}
function revisionRecord(v:unknown):v is PlatformRecordRevision{
 return shape(v,['revision','typeId','model','values',...(record(v)&&Object.hasOwn(v,'source')?['source']:[])])&&count(v.revision)&&v.revision>0&&id(v.typeId)&&modelRef(v.model)&&values(v.values)&&(!Object.hasOwn(v,'source')||source(v.source));
}
function history(v:unknown,objectId:string,typeId:string):v is PlatformRecordHistory{
 if(!shape(v,['objectId','typeId','limit','truncated','revisions'])||v.objectId!==objectId||v.typeId!==typeId||!count(v.limit)||v.limit<1||v.limit>20||typeof v.truncated!=='boolean'||!Array.isArray(v.revisions)||v.revisions.length===0||v.revisions.length>v.limit)return false;
 let previous=Number.MAX_SAFE_INTEGER;const seen=new Set<number>();
 return v.revisions.every(item=>{if(!revisionRecord(item)||seen.has(item.revision)||item.revision>=previous)return false;seen.add(item.revision);previous=item.revision;return true;});
}
function result(v:unknown,input:PlatformRecordWriteInput,typeId:string):v is PlatformRecordWriteResult{
 if(!shape(v,['state','operationId','receipt','model','record','replayed'])||v.state!=='committed'||v.operationId!==input.operationId||!modelRef(v.model)||typeof v.replayed!=='boolean'||!objectRecord(v.record,input.objectId,typeId))return false;
 if(!shape(v.receipt,['kind','entityId','revision'])||v.receipt.kind!=='putObject'||v.receipt.entityId!==input.objectId||!count(v.receipt.revision)||v.receipt.revision!==input.expectedRevision+1)return false;
 return true;
}
function input(value:PlatformRecordWriteInput):PlatformRecordWriteInput{
 if(!record(value)||Object.keys(value).length!==4||Object.keys(value).some(k=>!['objectId','values','expectedRevision','operationId'].includes(k))||!id(value.objectId)||!id(value.operationId)||!count(value.expectedRevision)||!values(value.values))throw Error('平台记录写入参数无效。');
 return {objectId:value.objectId,values:{...value.values},expectedRevision:value.expectedRevision,operationId:value.operationId};
}
async function boundedJson(response:Response,signal?:AbortSignal):Promise<unknown>{
 const large=()=>Object.assign(Error('平台记录响应超过 2 MiB，请缩小内容后重试。'),{code:'PLATFORM_RECORD_RESPONSE_TOO_LARGE'});
 if(Number(response.headers.get('Content-Length'))>LIMIT){await response.body?.cancel();throw large();}if(!response.body)return null;
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),abort=()=>{void reader.cancel().catch(()=>{});};
 signal?.addEventListener('abort',abort,{once:true});let size=0,body='';
 try{while(true){signal?.throwIfAborted();const {done,value}=await reader.read();signal?.throwIfAborted();if(done)break;size+=value.byteLength;if(size>LIMIT){await reader.cancel();throw large();}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();try{return JSON.parse(body);}catch{return undefined;}}
 finally{signal?.removeEventListener('abort',abort);reader.releaseLock();}
}
/** The verified platform session is the only caller authority; platform records are never cached. */
export function createHttpPlatformRecordsService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):PlatformRecordsService{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/data-api').replace(/\/$/,'');
 if(!/^\/(?!\/)[A-Za-z0-9_/-]+$/.test(base)||base.split('/').some(part=>part==='.'||part==='..')||base.includes('//'))throw Error('平台记录服务必须使用同源规范路径。');
 async function request(path:string,method:'GET'|'POST'|'DELETE',signal?:AbortSignal,body?:unknown):Promise<unknown>{
  signal?.throwIfAborted();const response=await fetcher(base+path,{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},redirect:'error',signal,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await boundedJson(response,signal);signal?.throwIfAborted();
  if(!response.ok)throw errorOf(value,response.status);
  if(response.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')throw invalid();return value;
 }
 const path=(typeId:string,objectId?:string)=>'/records/'+encodeURIComponent(typeId)+(objectId===undefined?'':'/'+encodeURIComponent(objectId));
 return {
  async write(typeId,inputValue,signal){if(!id(typeId))throw Error('平台记录类型无效。');const frozen=input(inputValue);const value=await request(path(typeId),'POST',signal,frozen);if(!result(value,frozen,typeId))throw invalid();return value;},
  async read(typeId,objectId,signal){if(!id(typeId)||!id(objectId))throw Error('平台记录标识无效。');try{const value=await request(path(typeId,objectId),'GET',signal);if(!objectRecord(value,objectId,typeId))throw invalid();return value;}catch(error){if((error as {status?:number;code?:string}).status===404&&(error as {code?:string}).code==='PLATFORM_RECORD_NOT_FOUND')return null;throw error;}},
  async history(typeId,objectId,signal){if(!id(typeId)||!id(objectId))throw Error('平台记录标识无效。');const value=await request(path(typeId,objectId)+'/history','GET',signal);if(!history(value,objectId,typeId))throw invalid();return value;},
  async remove(typeId,objectId,signal){if(!id(typeId)||!id(objectId))throw Error('平台记录标识无效。');await request(path(typeId,objectId),'DELETE',signal);throw invalid();},
 };
}
