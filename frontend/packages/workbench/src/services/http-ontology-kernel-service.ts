import type {OntologyKernelService,ModelCommand,ModelCommandResult,ModelCheck,ModelRecord,ModelDirectoryQuery,ModelOperation,ActiveModelOverview} from '../contracts/ontology-kernel.ts';
import {record,shape,count,identifier,tag,digest,dataRevision,modelRef,status,modelRecord,activeModelOverview,directory,commandResult,prepareModelCommand} from './model-contract-validation.ts';

const invalid=()=>Object.assign(Error('模型响应无效或与请求不一致，请重新读取。'),{code:'INVALID_MODEL_RESPONSE'});
const unknown=(operationId:string):ModelCommandResult=>({state:'unknown',operationId,reconciliationRequired:true});
// Definitive admission/validation refusals: the server answered with a structured client error, so no
// command was committed. Ambiguous timeouts (408/425), rate/transport failures (5xx), network errors
// and malformed 2xx bodies remain unknown. This keeps a known 4xx from freezing the editor forever.
const definitiveCommandRejections=new Set([400,401,403,404,405,409,411,413,414,415,422,429]);
const definiteCommandRejection=(error:unknown):string|undefined=>{
 const candidate=error as {status?:unknown;code?:unknown};
 if(typeof candidate?.status!=='number'||!definitiveCommandRejections.has(candidate.status))return undefined;
 return typeof candidate.code==='string'&&tag(candidate.code)?candidate.code:undefined;
};
const LIMIT=2*1024*1024;
async function boundedJson(response:Response,signal?:AbortSignal):Promise<unknown>{
 const large=()=>Object.assign(Error('模型响应超过 2 MiB，请缩小页面后重试。'),{code:'MODEL_RESPONSE_TOO_LARGE'});
 if(Number(response.headers.get('Content-Length'))>LIMIT){await response.body?.cancel();throw large();}if(!response.body)return null;
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),abort=()=>{void reader.cancel().catch(()=>{});};
 signal?.addEventListener('abort',abort,{once:true});let size=0,body='';
 try{while(true){signal?.throwIfAborted();const {done,value}=await reader.read();signal?.throwIfAborted();if(done)break;size+=value.byteLength;if(size>LIMIT){await reader.cancel();throw large();}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();try{return JSON.parse(body);}catch{throw invalid();}}
 finally{signal?.removeEventListener('abort',abort);reader.releaseLock();}
}
function query(input:ModelDirectoryQuery):ModelDirectoryQuery {
 if(!record(input)||Object.keys(input).some(k=>!['page','pageSize','dataRevision','modelId'].includes(k))||input.page!==undefined&&(!count(input.page)||input.page<1||input.page>1000000)||input.pageSize!==undefined&&(!count(input.pageSize)||input.pageSize<1||input.pageSize>50)||input.dataRevision!==undefined&&!dataRevision(input.dataRevision)||input.modelId!==undefined&&!identifier(input.modelId))throw Error('模型目录参数无效。');return {...input};
}

/** Current platform account fetch is the only authority. No local model or credential storage. */
export function createHttpOntologyKernelService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):OntologyKernelService {
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/ontology-kernel-api').replace(/\/$/,'');
 if(!/^\/(?!\/)[A-Za-z0-9_/-]+$/.test(base)||base.includes('//')||base.split('/').some(p=>p==='.'||p==='..'))throw Error('模型服务必须使用同源规范路径。');
 // This account-generation instance retains exact commands only for in-session reconciliation.
 const commands=new Map<string,ModelCommand>();
 async function request(path:string,signal?:AbortSignal,body?:unknown):Promise<unknown>{
  signal?.throwIfAborted();const response=await fetcher(base+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},redirect:'error',signal,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await boundedJson(response,signal);signal?.throwIfAborted();
  if(!response.ok)throw Object.assign(Error(record(value)&&typeof value.message==='string'&&value.message.length<=1000?value.message:`模型服务读取失败（${response.status}）。`),{status:response.status,code:record(value)&&tag(value.code)?value.code:'MODEL_API_UNAVAILABLE'});
  if(response.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')throw invalid();return value;
 }
 function path(modelId:string,version:string){if(!identifier(modelId)||!identifier(version))throw Error('模型标识或版本无效。');return '/models/'+encodeURIComponent(modelId)+'/versions/'+encodeURIComponent(version);}
 return {
  async activeModel(signal){
   let value:unknown;
   try{value=await request('/models/active',signal);}
   catch(error){if((error as {status?:number}).status===404)return null;throw error;}
   if(value===null)return null;
   if(!record(value)||value.status!=='published'||!record(value.definition)||!identifier(value.definition.modelId)||!identifier(value.definition.version)||!await modelRecord(value,{modelId:value.definition.modelId,version:value.definition.version}))throw invalid();
   signal?.throwIfAborted();return value as ModelRecord;
  },
  async activeModelOverview(signal){
   const value=await request('/models/active-overview',signal);
   if(!await activeModelOverview(value))throw invalid();
   signal?.throwIfAborted();return value as ActiveModelOverview;
  },
  async models(input,signal){const q=query(input),params=new URLSearchParams();for(const k of ['page','pageSize','dataRevision','modelId'] as const)if(q[k]!==undefined)params.set(k,String(q[k]));const value=await request('/models'+(params.size?'?'+params.toString():''),signal);if(!directory(value,q))throw invalid();return value;},
  async model(modelId,version,revision,signal){const url=path(modelId,version);if(revision!==undefined&&!count(revision))throw Error('本体修订无效。');const value=await request(url+(revision===undefined?'':'?revision='+revision),signal);if(value===null)return null;if(!await modelRecord(value,{modelId,version},revision))throw invalid();signal?.throwIfAborted();return value as ModelRecord;},
  async checkModel(modelId,version,expectedRevision,signal){const url=path(modelId,version);if(!count(expectedRevision))throw Error('本体修订无效。');const value=await request(url+'/check',signal,{expectedRevision});
   if(!shape(value,['model','revision','status','valid','issues'])||!modelRef(value.model)||value.model.modelId!==modelId||value.model.version!==version||value.revision!==expectedRevision||!status(value.status)||typeof value.valid!=='boolean'||!Array.isArray(value.issues)||!value.issues.every(i=>shape(i,['code'])&&tag(i.code))||value.valid!==(value.issues.length===0))throw invalid();return value as ModelCheck;},
  async command(input,signal){const frozen=prepareModelCommand(input),previous=commands.get(frozen.operationId);if(previous&&JSON.stringify(previous)!==JSON.stringify(frozen))throw Error('同一操作标识不能更换命令内容，请核对原操作。');commands.set(frozen.operationId,frozen);
   try{const value=await request('/commands',signal,frozen);return commandResult(value,frozen.operationId,frozen)?value:unknown(frozen.operationId);}catch(error){const code=definiteCommandRejection(error);if(code)return {state:'rejected',operationId:frozen.operationId,code};return unknown(frozen.operationId);}},
  async operation(operationId,signal){if(!identifier(operationId))throw Error('操作标识无效。');let value:unknown;try{value=await request('/operations/'+encodeURIComponent(operationId),signal);}catch(error){// An absent operation is a 404 on the wire (A-F-10); the contract keeps `null` for "not present".
   if((error as {status?:unknown}).status===404)return null;throw error;}if(value===null)return null;
   if(!shape(value,['operationId','principalId','digest','result'])||value.operationId!==operationId||!identifier(value.principalId)||!digest(value.digest)||!commandResult(value.result,operationId,commands.get(operationId))||value.result.state!=='committed')throw invalid();return value as ModelOperation;},
 };
}
