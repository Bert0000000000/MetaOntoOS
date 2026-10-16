import http from 'node:http';
import https from 'node:https';
import type {LookupFunction} from 'node:net';
import type {ModelConfig} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import {hasModelExecution} from '../../../frontend/packages/workbench/src/contracts/model-config.ts';
import {preflightModelContext,type ModelContextInput} from './model-context.ts';
import {resolveModelDestination,type ModelNetworkPolicy} from './model-network.ts';
import {DomainError} from '../ontology/domain.ts';
export interface ModelAttemptMetadata {requestId:string|null;usage:{inputTokens:number;outputTokens:number}|null}
export class ProviderFailure extends Error{
 readonly requestId:string|null;readonly usage:ModelAttemptMetadata['usage'];
 constructor(readonly code:string,readonly retryable=false,readonly unknown=false,metadata?:ModelAttemptMetadata){super(code);this.requestId=metadata?.requestId??null;this.usage=metadata?.usage??null;}
}
export interface ModelResult extends ModelAttemptMetadata {text:string}
const safeRequestId=(value:unknown,key:string):string|null=>typeof value==='string'&&!value.includes(key)&&/^[\w.-]{1,200}$/.test(value)?value:null;
export function modelRequestBody(config:ModelConfig,input:ModelContextInput):Record<string,unknown>{
 preflightModelContext(config,input);if(!hasModelExecution(config))throw new DomainError('请先保存完整执行策略。',422,'MODEL_EXECUTION_NOT_CONFIGURED');
 if(input.messages.some(m=>m.role==='tool'))throw new DomainError('当前文本调用未开放工具结果回传。',422,'UNSUPPORTED_MODEL_INPUT');
 const tools=input.tools.map(t=>({name:t.name,description:t.description,parameters:t.inputSchema}));
 if(tools.some(t=>!/^[-a-zA-Z0-9_]{1,128}$/.test(t.name))||new Set(tools.map(t=>t.name)).size!==tools.length)throw new DomainError('工具名无效或重复。',422,'INVALID_MODEL_CONTEXT');
 const common={model:config.modelId,stream:false,...config.parameters};
 return config.protocol==='openai-completions'?{...common,max_tokens:config.maxOutputTokens,messages:[...(input.system?[{role:'system',content:input.system}]:[]),...input.messages],...(tools.length?{tools:tools.map(t=>({type:'function',function:t}))}:{})}:{...common,max_output_tokens:config.maxOutputTokens,instructions:input.system,input:input.messages.map(m=>({role:m.role,content:m.content})),...(tools.length?{tools:tools.map(t=>({type:'function',...t}))}:{})};
}
function parseResponse(config:ModelConfig,raw:Buffer,key:string,requestId:string|null):ModelResult{
 const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
 let body:unknown;try{body=JSON.parse(raw.toString('utf8'));}catch{throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');}
 if(!object(body))throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
 const u=object(body.usage)?body.usage:{},inputTokens=config.protocol==='openai-completions'?u.prompt_tokens:u.input_tokens,outputTokens=config.protocol==='openai-completions'?u.completion_tokens:u.output_tokens;
 const metadata:ModelAttemptMetadata={requestId,usage:typeof inputTokens==='number'&&Number.isSafeInteger(inputTokens)&&inputTokens>=0&&typeof outputTokens==='number'&&Number.isSafeInteger(outputTokens)&&outputTokens>=0?{inputTokens,outputTokens}:null};
 try{
 if(body.error)throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
 let text:unknown;
 if(config.protocol==='openai-completions'){
  const choice=Array.isArray(body.choices)?body.choices[0]:null;
  if(!object(choice)||!object(choice.message)||choice.message.role!=='assistant')throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
  // Text operations require a normally completed answer; partial or tool-call turns cannot replay.
  const tools=choice.message.tool_calls,fn=choice.message.function_call;
  if(choice.finish_reason!=='stop'||tools!=null&&(!Array.isArray(tools)||tools.length!==0)||fn!=null)throw new ProviderFailure('INCOMPLETE_PROVIDER_OUTPUT');
  text=choice.message.content;
 }else{
  if(body.status!=='completed')throw new ProviderFailure('INCOMPLETE_PROVIDER_OUTPUT');
  if(!Array.isArray(body.output))throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
  const parts:string[]=[];
  for(const message of body.output){
   if(!object(message))throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
   // Only passive reasoning may accompany the supported final text operation.
   // Tool/action items, including mixed text turns, are not completed text inference.
   if(message.type==='reasoning'){
    if(!Array.isArray(message.summary)||message.summary.some(item=>!object(item)||item.type!=='summary_text'||typeof item.text!=='string'))throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
    if(message.status!==undefined&&message.status!=='completed')throw new ProviderFailure('INCOMPLETE_PROVIDER_OUTPUT');
    continue;
   }
   if(message.type!=='message')throw new ProviderFailure('INCOMPLETE_PROVIDER_OUTPUT');
   if(message.role!=='assistant'||!Array.isArray(message.content))throw new ProviderFailure('INVALID_PROVIDER_RESPONSE');
   if(message.status!=='completed')throw new ProviderFailure('INCOMPLETE_PROVIDER_OUTPUT');
   for(const item of message.content)if(object(item)&&item.type==='output_text'&&typeof item.text==='string')parts.push(item.text);
  }
  text=parts.join('');
 }
 if(typeof text!=='string'||!text.trim())throw new ProviderFailure('EMPTY_PROVIDER_OUTPUT');
 if(Buffer.byteLength(text)>65536)throw new ProviderFailure('PROVIDER_OUTPUT_TOO_LARGE');
 const safeText=text.split(key).join('[REDACTED]');if(Buffer.byteLength(safeText)>65536)throw new ProviderFailure('PROVIDER_OUTPUT_TOO_LARGE');
 return {text:safeText,...metadata};
 }catch(error){if(error instanceof ProviderFailure)throw new ProviderFailure(error.code,error.retryable,error.unknown,metadata);throw error;}
}
/** DNS is resolved once and the exact address is supplied to lookup. URL hostname remains the TLS SNI/verification hostname. */
export async function prepareModelDestination(config:ModelConfig,policy:ModelNetworkPolicy|undefined,signal:AbortSignal){
 if(signal.aborted)throw new ProviderFailure('MODEL_CANCELLED');
 let timer:ReturnType<typeof setTimeout>|undefined,abort:()=>void=()=>{};
 try{return await Promise.race([resolveModelDestination(config.endpoint,config.protocol,policy),new Promise<never>((_,reject)=>{abort=()=>reject(new ProviderFailure('MODEL_CANCELLED'));signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>reject(new ProviderFailure('MODEL_DNS_TIMEOUT')),config.timeoutMs!);})]);}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
export async function invokeModel(config:ModelConfig,input:ModelContextInput,key:string,policy:ModelNetworkPolicy|undefined,signal:AbortSignal,prepared?:Awaited<ReturnType<typeof prepareModelDestination>>,deadline=Date.now()+config.timeoutMs!,onResponseMetadata?:(metadata:ModelAttemptMetadata)=>Promise<void>):Promise<ModelResult>{
 const body=JSON.stringify(modelRequestBody(config,input)),destination=prepared??await prepareModelDestination(config,policy,signal);
 if(signal.aborted)throw new ProviderFailure('MODEL_CANCELLED',false,true);
 if(Date.now()>=deadline)throw new ProviderFailure('MODEL_PRE_SEND_TIMEOUT');
 if(!key||/[\r\n\u0000]/.test(key))throw new DomainError('凭据不能用于此协议。',422,'CREDENTIAL_UNAVAILABLE');
 return new Promise((resolve,reject)=>{
  let settled=false,requestId:string|null=null,progress=Promise.resolve();
  // Even abort/timeout must drain already observed safe metadata before owner acknowledgement.
  const finish=(error?:Error,result?:ModelResult)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);void progress.then(()=>{if(error instanceof ProviderFailure)reject(new ProviderFailure(error.code,error.retryable,error.unknown,{requestId:error.requestId??requestId,usage:error.usage}));else if(error)reject(error);else resolve(result!);},()=>reject(new ProviderFailure('PERSISTENCE_OR_WORKER_UNKNOWN',false,true,{requestId,usage:null})));};
  const pinnedLookup:LookupFunction=(_host,options,callback)=>callback(null,options.all?[destination.address]:destination.address.address,destination.address.family);
  const request=(destination.url.protocol==='https:'?https:http).request(destination.url,{method:'POST',agent:false,headers:{authorization:'Bearer '+key,'content-type':'application/json',accept:'application/json','content-length':Buffer.byteLength(body)},lookup:pinnedLookup},response=>{
   const status=response.statusCode??0;requestId=safeRequestId(response.headers['x-request-id'],key);
   if(onResponseMetadata&&requestId)progress=onResponseMetadata({requestId,usage:null});
   void progress.catch(()=>{finish(new ProviderFailure('PERSISTENCE_OR_WORKER_UNKNOWN',false,true));request.destroy();});
   if(status!==200){response.resume();finish(new ProviderFailure(status>=300&&status<400?'PROVIDER_REDIRECT':status===429?'PROVIDER_RATE_LIMITED':status===503?'PROVIDER_UNAVAILABLE':status===401||status===403?'PROVIDER_AUTH_REJECTED':status===400?'PROVIDER_REQUEST_REJECTED':'PROVIDER_HTTP_ERROR',status===429||status===503));request.destroy();return;}
   if(!/^application\/json\b/i.test(response.headers['content-type']??'')){finish(new ProviderFailure('INVALID_PROVIDER_RESPONSE'));request.destroy();return;}
   let bytes=0;const chunks:Buffer[]=[];
   response.on('data',(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>1024*1024){finish(new ProviderFailure('PROVIDER_RESPONSE_TOO_LARGE'));request.destroy();}else chunks.push(chunk);});
   response.on('error',()=>finish(new ProviderFailure('PROVIDER_TRANSPORT_UNKNOWN',false,true)));
   response.on('end',()=>{try{finish(undefined,parseResponse(config,Buffer.concat(chunks),key,requestId));}catch(e){finish(e as Error);}});
  });
  const abort=()=>{finish(new ProviderFailure('MODEL_CANCELLED',false,true));request.destroy();};
  const timer=setTimeout(()=>{finish(new ProviderFailure('PROVIDER_TIMEOUT',false,true));request.destroy();},Math.max(1,deadline-Date.now()));
  signal.addEventListener('abort',abort,{once:true});request.on('error',()=>finish(new ProviderFailure('PROVIDER_TRANSPORT_UNKNOWN',false,true)));request.end(body);
 });
}
