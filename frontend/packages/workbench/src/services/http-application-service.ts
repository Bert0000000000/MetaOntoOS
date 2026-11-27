import {APPLICATION_LIMITS,validateApplicationRequest,type ApplicationService,type ApplicationAuthoringService,type ApplicationSelection,type ApplicationListInput,type ApplicationAppListInput,type ApplicationAppSaveInput,type ApplicationAppDecision,type ProposalDecision,type ProposalInput} from '../contracts/application.mjs';
import {applicationUuid,validateApplicationResponse} from '../contracts/application-response.mjs';
const unknown=()=>Object.assign(Error('执行结果尚未确认。请读取提案；恢复执行只能使用原幂等键。'),{code:'APPLICATION_COMMIT_UNKNOWN',status:503});
const compensationUnknown=()=>Object.assign(Error('补偿结果尚未确认。请读取提案；恢复补偿只能使用原幂等键。'),{code:'APPLICATION_COMPENSATION_UNKNOWN',status:503});
type Kind='capability'|'list'|'create'|'read'|'confirm'|'execute'|'compensate'|'apps-list'|'app-read'|'app-save'|'app-publish'|'app-retire';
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
export function createHttpApplicationService(options:{fetch?:typeof fetch;baseUrl?:string}={}):ApplicationService&ApplicationAuthoringService&{dispose:()=>void}{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/application-api').replace(/\/$/,'');
 if(!/^\/[A-Za-z0-9/_-]+$/.test(base)||base.startsWith('//'))throw Error('应用服务必须同源。');
 const lifetime=new AbortController();
 async function send(kind:Kind,path:string,input:unknown,signal?:AbortSignal){
  const active=AbortSignal.any([lifetime.signal,...(signal?[signal]:[])]);active.throwIfAborted();
  const read=kind==='read'||kind==='app-read';
  let response:Response;
  try{response=await fetcher(base+path,{method:read?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(read?{}:{'Content-Type':'application/json'})},...(read?{}:{body:JSON.stringify(input)}),signal:active});}
  catch(error){active.throwIfAborted();if(kind==='execute')throw unknown();if(kind==='compensate')throw compensationUnknown();throw Object.assign(Error('应用服务暂时不可用，请重试读取。'),{code:'APPLICATION_REQUEST_UNAVAILABLE'});}
  active.throwIfAborted();
  let value:unknown;
  try{value=await json(response,active);active.throwIfAborted();}catch(error){active.throwIfAborted();if(kind==='execute')throw unknown();if(kind==='compensate')throw compensationUnknown();throw error;}
  if(!response.ok){
   const error=value as {code?:string;message?:string}|null;
   if(error?.code==='APPLICATION_COMMIT_UNKNOWN'||kind==='execute'&&response.status>=500)throw unknown();
   if(error?.code==='APPLICATION_COMPENSATION_UNKNOWN'||kind==='compensate'&&response.status>=500)throw compensationUnknown();
   throw Object.assign(Error(typeof error?.message==='string'?error.message:'当前应用操作不可用，请重新读取。'),{status:response.status,code:typeof error?.code==='string'?error.code:'APPLICATION_REQUEST_REJECTED'});
  }
  if(!response.headers.get('content-type')?.includes('application/json')){if(kind==='execute')throw unknown();if(kind==='compensate')throw compensationUnknown();throw Object.assign(Error('应用响应类型无效。'),{code:'INVALID_APPLICATION_RESPONSE'});}
  return value;
 }
 function checked(kind:'create',input:unknown):ProposalInput;
 function checked(kind:'capability',input:unknown):ApplicationSelection&{appId?:string};
 function checked(kind:'confirm'|'execute'|'compensate',input:unknown):ProposalDecision;
 function checked(kind:'list',input:unknown):ApplicationListInput;
 function checked(kind:'apps-list',input:unknown):ApplicationAppListInput;
 function checked(kind:'app-save',input:unknown):ApplicationAppSaveInput;
 function checked(kind:'app-publish'|'app-retire',input:unknown):ApplicationAppDecision;
 function checked(kind:'create'|'capability'|'confirm'|'execute'|'compensate'|'list'|'apps-list'|'app-save'|'app-publish'|'app-retire',input:unknown):unknown{
  const value=validateApplicationRequest(kind as 'create',input);
  if(new TextEncoder().encode(JSON.stringify(value)).byteLength>APPLICATION_LIMITS.requestBytes)throw Error('应用请求过大。');return value;
 }
 const path=(id:string)=>{if(!applicationUuid(id))throw Error('提案标识无效。');return '/proposals/'+id;};
 const appPath=(id:string)=>{if(!applicationUuid(id))throw Error('应用标识无效。');return '/apps/'+id;};
 return {
  dispose:()=>lifetime.abort(),
  async capability(input,signal){const request=checked('capability',input);return validateApplicationResponse('capability',await send('capability','/capability',request,signal),request);},
  async list(input,signal){const request=checked('list',input);return validateApplicationResponse('list',await send('list','/proposals/list',request,signal),request);},
  async create(input,signal){const request=checked('create',input);return validateApplicationResponse('create',await send('create','/proposals',request,signal),request);},
  async read(id,signal){return validateApplicationResponse('read',await send('read',path(id),undefined,signal),{id});},
  async confirm(id,input,signal){const request=checked('confirm',input);return validateApplicationResponse('confirm',await send('confirm',path(id)+'/confirm',request,signal),{id,input:request});},
  async execute(id,input,signal){const request=checked('execute',input),value=await send('execute',path(id)+'/execute',request,signal);try{return validateApplicationResponse('execute',value,{id,input:request});}catch{throw unknown();}},
  async compensate(id,input,signal){const request=checked('compensate',input),value=await send('compensate',path(id)+'/compensate',request,signal);try{return validateApplicationResponse('compensate',value,{id,input:request});}catch{throw compensationUnknown();}},
  async appsList(input,signal){const request=checked('apps-list',input);return validateApplicationResponse('apps-list',await send('apps-list','/apps/list',request,signal),request);},
  async appGet(id,signal){return validateApplicationResponse('app-read',await send('app-read',appPath(id),undefined,signal),{id});},
  async appSave(input,signal){const request=checked('app-save',input);return validateApplicationResponse('app-save',await send('app-save','/apps/save',request,signal),request);},
  async appPublish(id,input,signal){const request=checked('app-publish',input);return validateApplicationResponse('app-publish',await send('app-publish',appPath(id)+'/publish',request,signal),{id,input:request});},
  async appRetire(id,input,signal){const request=checked('app-retire',input);return validateApplicationResponse('app-retire',await send('app-retire',appPath(id)+'/retire',request,signal),{id,input:request});},
 };
}
