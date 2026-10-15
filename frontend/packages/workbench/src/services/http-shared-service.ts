import type {SharedService,SharedSnapshot,SharedCommand,AccessRequest} from '../contracts/shared.ts';
export class SharedServiceError extends Error {
  readonly status:number;readonly code:string;
  constructor(message:string,status=503,code='UNAVAILABLE'){super(message);this.name='SharedServiceError';this.status=status;this.code=code;}
}
export function createHttpSharedService(options:{fetch?:typeof fetch}={}):SharedService {
  const transport=options.fetch??globalThis.fetch.bind(globalThis),base='/metaontoos-platform/shared-api';
  async function request<T>(path:string,input?:unknown,signal?:AbortSignal):Promise<T> {
    let response:Response;
    try{response=await transport(base+path,{method:input===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal,headers:input===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});}
    catch(error){if(signal?.aborted)throw error;throw new SharedServiceError('无法连接共享配置服务，当前输入仍保留。');}
    let value:unknown;try{value=await response.json();}catch{throw new SharedServiceError('共享配置服务响应无效，当前输入仍保留。',502);}
    if(!response.ok){const error=value as {message?:string;code?:string};throw new SharedServiceError(typeof error?.message==='string'?error.message:'配置操作失败，当前输入仍保留。',response.status,error?.code??'REQUEST_FAILED');}
    return value as T;
  }
  async function snapshot(path:string,command?:SharedCommand,signal?:AbortSignal):Promise<SharedSnapshot> {
    const result=await request<SharedSnapshot>(path,command,signal);
    if(!result?.state||result.state.schemaVersion!==1||!Number.isSafeInteger(result.state.revision)||!Array.isArray(result.state.members)||typeof result.canManage!=='boolean')throw new SharedServiceError('共享配置服务响应无效。',502);
    return result;
  }
  return {load:signal=>snapshot('/state',undefined,signal),command:command=>snapshot('/commands',command),evaluate:(input:AccessRequest)=>request('/evaluate',input),credentialCheck:input=>request('/credentials/check',input),history:signal=>request('/history',undefined,signal)};
}
