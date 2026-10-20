import {APPLICATION_LIMITS,validateApplicationRequest,type ApplicationService} from '../contracts/application.mjs';
import {applicationUuid,validateApplicationResponse} from '../contracts/application-response.mjs';
const unknown=()=>Object.assign(Error('执行结果尚未确认。请读取提案；恢复执行只能使用原幂等键。'),{code:'APPLICATION_COMMIT_UNKNOWN',status:503});
async function json(response:Response,signal:AbortSignal):Promise<unknown>{
 if(Number(response.headers.get('content-length'))>APPLICATION_LIMITS.responseBytes){await response.body?.cancel();throw Error('应用响应过大。');}
 if(!response.body)return null;
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 let body='',size=0;
 try{
  while(true){signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;size+=value.byteLength;if(size>APPLICATION_LIMITS.responseBytes){await reader.cancel();throw Error('应用响应过大。');}body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();try{return JSON.parse(body);}catch{return null;}
 }finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
}
/** A service generation owns every fetch AND its body. Disposal cannot resurrect an old identity. */
export function createHttpApplicationService(options:{fetch?:typeof fetch;baseUrl?:string}={}):ApplicationService&{dispose:()=>void}{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/application-api').replace(/\/$/,'');
 if(!/^\/[A-Za-z0-9/_-]+$/.test(base)||base.startsWith('//'))throw Error('应用服务必须同源。');
 const lifetime=new AbortController();
 async function send(kind:'capability'|'list'|'create'|'read'|'confirm'|'execute',path:string,input:unknown,signal?:AbortSignal){
  const active=AbortSignal.any([lifetime.signal,...(signal?[signal]:[])]);active.throwIfAborted();
  let response:Response;
  try{response=await fetcher(base+path,{method:kind==='read'?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(kind==='read'?{}:{'Content-Type':'application/json'})},...(kind==='read'?{}:{body:JSON.stringify(input)}),signal:active});}
  catch(error){active.throwIfAborted();if(kind==='execute')throw unknown();throw Object.assign(Error('应用服务暂时不可用，请重试读取。'),{code:'APPLICATION_REQUEST_UNAVAILABLE'});}
  active.throwIfAborted();
  let value:unknown;
  try{value=await json(response,active);active.throwIfAborted();}catch(error){active.throwIfAborted();if(kind==='execute')throw unknown();throw error;}
  if(!response.ok){
   const error=value as {code?:string;message?:string}|null;
   if(error?.code==='APPLICATION_COMMIT_UNKNOWN'||kind==='execute'&&response.status>=500)throw unknown();
   throw Object.assign(Error(typeof error?.message==='string'?error.message:'当前应用操作不可用，请重新读取。'),{status:response.status,code:typeof error?.code==='string'?error.code:'APPLICATION_REQUEST_REJECTED'});
  }
  if(!response.headers.get('content-type')?.includes('application/json')){if(kind==='execute')throw unknown();throw Object.assign(Error('应用响应类型无效。'),{code:'INVALID_APPLICATION_RESPONSE'});}
  return value;
 }
 const checked=(kind:'create'|'capability'|'confirm'|'execute'|'list',input:unknown)=>{
  const value=validateApplicationRequest(kind as 'create',input);
  if(new TextEncoder().encode(JSON.stringify(value)).byteLength>APPLICATION_LIMITS.requestBytes)throw Error('应用请求过大。');return value;
 };
 const path=(id:string)=>{if(!applicationUuid(id))throw Error('提案标识无效。');return '/proposals/'+id;};
 return {
  dispose:()=>lifetime.abort(),
  async capability(input,signal){const request=checked('capability',input);return validateApplicationResponse('capability',await send('capability','/capability',request,signal),request);},
  async list(input,signal){const request=checked('list',input);return validateApplicationResponse('list',await send('list','/proposals/list',request,signal),request);},
  async create(input,signal){const request=checked('create',input);return validateApplicationResponse('create',await send('create','/proposals',request,signal),request);},
  async read(id,signal){return validateApplicationResponse('read',await send('read',path(id),undefined,signal),{id});},
  async confirm(id,input,signal){const request=checked('confirm',input);return validateApplicationResponse('confirm',await send('confirm',path(id)+'/confirm',request,signal),{id,input:request});},
  async execute(id,input,signal){const request=checked('execute',input),value=await send('execute',path(id)+'/execute',request,signal);try{return validateApplicationResponse('execute',value,{id,input:request});}catch{throw unknown();}},
 };
}
