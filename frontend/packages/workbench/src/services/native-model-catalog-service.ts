import {projectNativeModelCatalog,type NativeModelCatalogService} from '../contracts/native-model-catalog.ts';
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
/** A new service belongs to exactly one login generation. It stores no catalog or account ID. */
export function createNativeModelCatalogService(options:{fetch:typeof fetch;isCurrent:()=>boolean}):NativeModelCatalogService {
 function guard(signal?:AbortSignal){if(signal?.aborted||!options.isCurrent())throw new DOMException('账号或读取请求已失效，请重新读取。','AbortError');}
 return {async load(signal){
  guard(signal);const rpcId=crypto.randomUUID();let response:Response;
  try{response=await options.fetch('/api/session/modelCatalog',{method:'POST',credentials:'same-origin',cache:'no-store',signal,headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId,method:'session/modelCatalog',payload:{args:{}}})});}
  catch{guard(signal);throw new Error('原生模型目录读取失败，请刷新重试。');}
  guard(signal);let value:unknown;
  try{value=await response.json();}catch{guard(signal);throw new Error('原生模型目录响应无效，请刷新重试。');}
  // Headers can arrive before a logout/switch; parsing is an independent async boundary.
  guard(signal);
  if(!response.ok||!object(value)||value.type!=='server-response'||value.rpcId!==rpcId||!object(value.result)||value.result.ok!==true)throw new Error('原生模型目录读取失败，请刷新重试。');
  return projectNativeModelCatalog(value.result.value);
 }};
}
