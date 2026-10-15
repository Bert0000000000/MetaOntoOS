import {dshFeatures,type SharedService,type SharedSnapshot,type SharedCommand,type AccessRequest,type DshRuntimeStatus} from '../contracts/shared.ts';
export class SharedServiceError extends Error {
  readonly status:number;readonly code:string;
  constructor(message:string,status=503,code='UNAVAILABLE'){super(message);this.name='SharedServiceError';this.status=status;this.code=code;}
}
export function createHttpSharedService(options:{fetch?:typeof fetch}={}):SharedService {
  const transport=options.fetch??globalThis.fetch.bind(globalThis),base='/metaontoos-platform/shared-api';
  async function request<T>(path:string,input?:unknown,signal?:AbortSignal,root=base):Promise<T> {
    let response:Response;
    try{response=await transport(root+path,{method:input===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal,headers:input===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});}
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
  async function dshRuntime(signal?:AbortSignal):Promise<DshRuntimeStatus> {
    const value=await request<DshRuntimeStatus>('/dsh-runtime',undefined,signal,'/metaontoos-platform');
    const version=(v:unknown)=>v===null||(Number.isSafeInteger(v)&&Number(v)>=0);
    const time=(v:unknown)=>v===null||(typeof v==='string'&&Number.isFinite(Date.parse(v)));
    if(!value||!['not-connected','applying','applied','error'].includes(value.status)||value.scope!=='new-sessions'
      ||!version(value.publishedVersion)||!version(value.appliedVersion)||!time(value.checkedAt)||!time(value.appliedAt)||typeof value.message!=='string'
      ||(value.flags!==null&&(!value.flags||!dshFeatures.every(f=>typeof value.flags?.[f.id]==='boolean')))
      ||!Array.isArray(value.features)||!value.features.every(f=>f&&dshFeatures.some(x=>x.id===f.id)&&value.features.filter(x=>x?.id===f.id).length===1&&Array.isArray(f.availableIn)&&f.availableIn.every(id=>typeof id==='string')&&typeof f.detail==='string')
      ||(value.status==='applied'&&(value.flags===null||value.appliedVersion===null||value.appliedVersion!==value.publishedVersion||value.features.length!==dshFeatures.length)))throw new SharedServiceError('dsh 运行状态响应无效，草稿仍保留。',502);
    return value;
  }
  return {dshRuntime,load:signal=>snapshot('/state',undefined,signal),command:command=>snapshot('/commands',command),evaluate:(input:AccessRequest)=>request('/evaluate',input),credentialCheck:input=>request('/credentials/check',input),history:signal=>request('/history',undefined,signal)};
}
