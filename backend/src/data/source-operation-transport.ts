import http from 'node:http';
import https from 'node:https';
import {createHash} from 'node:crypto';
import type {LookupFunction} from 'node:net';
import {DomainError} from '../ontology/domain.ts';
import type {DataSourceOperation,DataSourceOperationValue,DataHttpAuth} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {boundResponsePreview,operationRequest,sourceOperationLimits} from './source-operations.ts';
import {resolveDataDestination,type DataNetworkPolicy} from './http-network.ts';

export interface OperationCall {
  /** The source origin; the declaration only supplies a fixed path under it. */
  origin:string;
  operation:DataSourceOperation;
  input:Record<string,DataSourceOperationValue>;
  requestId:string;
  auth:DataHttpAuth;
  policy?:DataNetworkPolicy;
  /** Only cancels before dispatch; once sent the call must finish so its receipt is recorded. */
  signal?:AbortSignal;
  timeoutMs?:number;
  secret?:string;
  beforeSend?:()=>Promise<string|undefined>;
}
export interface OperationCallResult {
  status:'succeeded'|'failed'|'unknown';
  code:string;message:string;
  statusCode:number|null;
  responseBytes:number;responseDigest:string;responseTruncated:boolean;
  previewType:'json'|'text'|'empty';
  preview:string;
  idempotencyHeader:boolean;
  startedAt:string;finishedAt:string;
}
const MAX_TIMEOUT_MS=15000,MIN_TIMEOUT_MS=1000;
const credentialInvalid=()=>new DomainError('数据源凭据不可用于此操作。',422,'DATA_OPERATION_CREDENTIAL_UNAVAILABLE');
const cancelled=()=>new DomainError('源操作在发出前已取消。',409,'DATA_OPERATION_CANCELLED');
const digest=(buffer:Buffer)=>createHash('sha256').update(buffer).digest('hex');
const jsonType=/^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)(?:\s*;|\s*$)/i;
function secretValue(auth:DataHttpAuth,secret:unknown):string|undefined{
 if(auth.kind==='none')return undefined;
 if(typeof secret!=='string'||!secret||Buffer.byteLength(secret)>16*1024||/[\u0000-\u001f\u007f-\u009fĀ-￿]/.test(secret))throw credentialInvalid();
 return secret;
}
function echoes(value:unknown,secret:string):boolean{
 const pending=[value];
 while(pending.length){
  const item=pending.pop();
  if(typeof item==='string'&&item.includes(secret))return true;
  if(item&&typeof item==='object')for(const [key,child] of Object.entries(item)){if(key.includes(secret))return true;pending.push(child);}
 }
 return false;
}
function withAbort<T>(operation:Promise<T>,signal:AbortSignal):Promise<T>{
 return new Promise<T>((resolve,reject)=>{
  if(signal.aborted){reject(cancelled());return;}
  const abort=()=>reject(cancelled());
  signal.addEventListener('abort',abort,{once:true});
  operation.then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
 });
}
function failure(status:OperationCallResult['status'],code:string,message:string,extra:Partial<OperationCallResult>={}):OperationCallResult{
 return {status,code,message,statusCode:null,responseBytes:0,responseDigest:digest(Buffer.alloc(0)),responseTruncated:false,previewType:'empty',preview:'',idempotencyHeader:false,startedAt:extra.startedAt??new Date().toISOString(),finishedAt:new Date().toISOString(),...extra};
}
function statusFailure(statusCode:number):{code:string;message:string}{
 if(statusCode>=300&&statusCode<400)return {code:'DATA_OPERATION_REDIRECT',message:'上游返回重定向；未跟随。'};
 if(statusCode===401||statusCode===403)return {code:'DATA_OPERATION_AUTH_REJECTED',message:'上游拒绝了认证或访问授权。'};
 if(statusCode===429)return {code:'DATA_OPERATION_RATE_LIMITED',message:'上游请求频率超过限制。'};
 if(statusCode>=500)return {code:'DATA_OPERATION_UPSTREAM_UNAVAILABLE',message:'上游暂时不可用。'};
 return {code:'DATA_OPERATION_UPSTREAM_REJECTED',message:'上游返回了未成功的响应状态。'};
}

/**
 * One controlled operation call. The destination and path are fixed by the declaration; the caller
 * can only fill declared input keys. Redirects are never followed, responses are bounded and the
 * credential is never copied into the receipt. Once the request has been dispatched every failure
 * is recorded as `unknown` where the side effect cannot be ruled out.
 */
export async function invokeSourceOperation(call:OperationCall):Promise<OperationCallResult>{
 const startedAt=new Date().toISOString(),timeoutMs=Math.min(Math.max(call.timeoutMs??MAX_TIMEOUT_MS,MIN_TIMEOUT_MS),MAX_TIMEOUT_MS);
 const request=operationRequest(call.operation,call.input),basePath=call.operation.path;
 const controller=new AbortController();let timedOut=false,dispatched=false,externalAborted=false;
 const external=()=>{externalAborted=true;controller.abort();};
 if(call.signal?.aborted)throw cancelled();
 call.signal?.addEventListener('abort',external,{once:true});
 const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
 try{
  const resolved=await withAbort(resolveDataDestination(call.origin+basePath,call.policy),controller.signal);
  if(controller.signal.aborted)throw cancelled();
  const secret=secretValue(call.auth,call.beforeSend?await withAbort(call.beforeSend(),controller.signal):call.secret);
  if(controller.signal.aborted)throw cancelled();
  const url=new URL(resolved.url.href),query=request.path.includes('?')?request.path.slice(request.path.indexOf('?')+1):'';
  if(query)url.search=query;
  const body=request.body??undefined;
  const headers:Record<string,string|number>={accept:'application/json, text/plain;q=0.9, */*;q=0.1','accept-encoding':'identity'};
  if(body!==undefined){headers['content-type']='application/json';headers['content-length']=Buffer.byteLength(body);}
  if(call.auth.kind==='bearer')headers.authorization='Bearer '+secret;
  if(call.auth.kind==='header')headers[call.auth.headerName]=secret!;
  const idempotencyHeader=call.operation.idempotency==='requestId';
  if(idempotencyHeader)headers['idempotency-key']=call.requestId;
  const maxBytes=call.operation.maxResponseBytes??sourceOperationLimits.responseBytes;

  return await new Promise<OperationCallResult>((resolve,reject)=>{
   let settled=false,responseStarted=false,clientRequest:http.ClientRequest|undefined;
   const finish=(result:OperationCallResult)=>{if(settled)return;settled=true;clearTimeout(timer);call.signal?.removeEventListener('abort',external);resolve({...result,idempotencyHeader,startedAt,finishedAt:new Date().toISOString()});};
   const rejectPreDispatch=(error:unknown)=>{if(settled)return;settled=true;clearTimeout(timer);call.signal?.removeEventListener('abort',external);reject(error);};
   const settleFailure=(code:string,message:string,statusCode:number|null=null,extra:Partial<OperationCallResult>={})=>finish(failure(dispatched?'unknown':'failed',code,message,{statusCode,...extra}));
   const client=url.protocol==='https:'?https:http,pinnedLookup:LookupFunction=(_host,options,callback)=>callback(null,options.all?[resolved.address]:resolved.address.address,resolved.address.family);
   try{
    clientRequest=client.request(url,{method:call.operation.method,agent:false,headers,lookup:pinnedLookup},response=>{
     responseStarted=true;
     const statusCode=response.statusCode??0;
     if(response.headers['content-encoding']!==undefined&&String(response.headers['content-encoding']).trim().toLowerCase()!=='identity'){response.destroy();settleFailure('DATA_OPERATION_CONTENT_ENCODING','上游返回了不支持的压缩编码。',statusCode);return;}
     const declared=response.headers['content-length'];
     if(declared!==undefined&&(!/^[0-9]+$/.test(declared)||Number(declared)>maxBytes)){response.destroy();settleFailure('DATA_OPERATION_RESPONSE_TOO_LARGE','上游响应超过本次操作允许的上限。',statusCode,{responseBytes:Number(declared)||0});return;}
     const chunks:Buffer[]=[];let bytes=0,overLimit=false;
     const interrupted=()=>{const prefix=Buffer.concat(chunks,bytes);if(overLimit)settleFailure('DATA_OPERATION_RESPONSE_TOO_LARGE','上游响应超过本次操作允许的上限，未保存完整正文。',statusCode,{responseBytes:bytes,responseDigest:digest(prefix),responseTruncated:true});else settleFailure('DATA_OPERATION_UNKNOWN_RESPONSE','上游响应在读取过程中中断，调用可能已产生副作用。',statusCode);};
     response.on('data',(chunk:Buffer)=>{if(settled)return;bytes+=chunk.length;if(bytes>maxBytes){overLimit=true;response.destroy();return;}chunks.push(chunk);});
     response.on('error',interrupted);
     response.on('aborted',interrupted);
     response.on('end',()=>{
      if(settled)return;
      if(overLimit){const prefix=Buffer.concat(chunks,bytes);settleFailure('DATA_OPERATION_RESPONSE_TOO_LARGE','上游响应超过本次操作允许的上限，未保存完整正文。',statusCode,{responseBytes:bytes,responseDigest:digest(prefix),responseTruncated:true});return;}
      const raw=Buffer.concat(chunks,bytes),failureInfo=statusFailure(statusCode),bounded=boundResponsePreview(raw.toString('utf8')),base={responseBytes:bytes,responseDigest:digest(raw),responseTruncated:bounded.truncated};
      if(statusCode<200||statusCode>=300){finish(failure('failed',failureInfo.code,failureInfo.message,{statusCode,previewType:bounded.preview?(jsonType.test(response.headers['content-type']??'')?'json':'text'):'empty',preview:bounded.preview,...base}));return;}
      let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(raw);}catch{finish(failure('unknown','DATA_OPERATION_INVALID_UTF8','上游响应不是有效 UTF-8，调用结果无法确认。',{statusCode,...base}));return;}
      if(secret&&text.includes(secret)){finish(failure('unknown','DATA_OPERATION_SECRET_ECHO','上游响应包含认证值，未保存回执正文；调用可能已产生副作用。',{statusCode,...base}));return;}
      const contentType=response.headers['content-type']??'',isJson=jsonType.test(contentType);
      if(text!==''&&isJson){
       let value:unknown;try{value=JSON.parse(text);}catch{finish(failure('unknown','DATA_OPERATION_INVALID_JSON','上游返回的内容无法解析为 JSON，调用结果无法确认。',{statusCode,previewType:'text',preview:bounded.preview,...base}));return;}
       if(secret&&echoes(value,secret)){finish(failure('unknown','DATA_OPERATION_SECRET_ECHO','上游响应包含认证值，未保存回执正文；调用可能已产生副作用。',{statusCode,...base}));return;}
       finish(failure('succeeded','DATA_OPERATION_SUCCEEDED','操作已成功返回。',{statusCode,previewType:'json',preview:bounded.preview,...base}));
       return;
      }
      if(text===''&&isJson){finish(failure('unknown','DATA_OPERATION_INVALID_JSON','上游声明了 JSON 但没有返回内容，调用结果无法确认。',{statusCode,...base}));return;}
      finish(failure('succeeded','DATA_OPERATION_SUCCEEDED','操作已成功返回。',{statusCode,previewType:bounded.preview?'text':'empty',preview:bounded.preview,...base}));
     });
    });
    clientRequest.on('error',(error:NodeJS.ErrnoException)=>{
     if(settled)return;
     const preConnect=['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ERR_INVALID_URL'].includes(error.code??'');
     if(!dispatched||!responseStarted&&preConnect)rejectPreDispatch(new DomainError('源操作请求无法连接上游。',502,'DATA_OPERATION_NETWORK_ERROR'));
     else settleFailure('DATA_OPERATION_UNKNOWN_NETWORK','上游连接中断，调用结果无法确认。');
    });
    // The timeout/external abort only becomes an unknown result once the request has left the process.
    controller.signal.addEventListener('abort',()=>{
     if(!dispatched||settled)return;
     clientRequest?.destroy();
     settleFailure(timedOut?'DATA_OPERATION_UNKNOWN_TIMEOUT':'DATA_OPERATION_UNKNOWN_CANCELLED',timedOut?'上游响应超时，调用结果无法确认。':'调用在发出后被取消，结果无法确认。');
    },{once:true});
    // Mark dispatch before end so an error raised during transmission is never reported as a clean failure.
    dispatched=true;
    clientRequest.end(body);
   }catch{settleFailure('DATA_OPERATION_REQUEST_INVALID','源操作请求无法发出。');}
  });
 }catch(error){
  if(timedOut)throw new DomainError('源操作在发出前超过十五秒。',504,'DATA_OPERATION_TIMEOUT');
  if(externalAborted)throw cancelled();
  if(error instanceof DomainError)throw error;
  throw new DomainError('源操作请求无法发出。',502,'DATA_OPERATION_NETWORK_ERROR');
 }finally{clearTimeout(timer);call.signal?.removeEventListener('abort',external);}
}
