import type {AiCatalog,AiMethodResource,AiService,AiMethodVersion} from '../contracts/ai.ts';
import {parseMethodConfig} from '../contracts/method-config.ts';
export class AiServiceError extends Error{readonly status:number;readonly code:string;constructor(message:string,status=503,code='UNAVAILABLE'){super(message);this.name='AiServiceError';this.status=status;this.code=code;}}
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
function record(v:unknown):v is AiMethodResource{
 const text=(x:unknown,max:number,min=1)=>typeof x==='string'&&x.trim().length>=min&&x.length<=max;
 if(!object(v)||typeof v.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v.id)||typeof v.key!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(v.key)||v.kind!=='method'||!text(v.name,100)||!Number.isSafeInteger(v.revision)||Number(v.revision)<0||!['active','disabled'].includes(String(v.status))||(v.publishedVersion!==null&&(!Number.isSafeInteger(v.publishedVersion)||Number(v.publishedVersion)<1))||!object(v.draft))return false;
 const config=parseMethodConfig(v.draft);if(!config)return false;v.draft=config;
 return ['createdAt','updatedAt'].every(k=>typeof v[k]==='string'&&Number.isFinite(Date.parse(v[k] as string)))&&['createdBy','updatedBy'].every(k=>text(v[k],100));
}
export function createHttpAiService(options:{fetch?:typeof fetch}={}):AiService{
 const transport=options.fetch??globalThis.fetch.bind(globalThis),base='/metaontoos-platform/ai-api';
 async function request(path:string,method:string,input?:unknown,signal?:AbortSignal):Promise<unknown>{let response:Response;
  try{response=await transport(base+path,{method,credentials:'same-origin',cache:'no-store',signal,headers:input===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});}catch(e){if(signal?.aborted)throw e;throw new AiServiceError('无法连接 AI 资源服务，当前输入仍保留。');}
  let value:unknown;try{value=await response.json();}catch{throw new AiServiceError('AI 服务响应无效，当前输入仍保留。',502);}
  if(!response.ok){const e=object(value)?value:{};throw new AiServiceError(typeof e.message==='string'?e.message:'AI 操作失败，当前输入仍保留。',response.status,typeof e.code==='string'?e.code:'REQUEST_FAILED');}return value;
 }
 async function resource(path:string,method:string,input?:unknown,signal?:AbortSignal,id?:string){const value=await request(path,method,input,signal);if(!record(value)||(id!==undefined&&value.id!==id))throw new AiServiceError('AI 服务响应无效，当前输入仍保留。',502);return value;}
 const path=(id:string)=>'/resources/'+encodeURIComponent(id);
 return {async list(signal){const v=await request('/resources','GET',undefined,signal);if(!object(v)||!Array.isArray(v.resources)||!v.resources.every(record)||typeof v.principalId!=='string'||typeof v.canWrite!=='boolean'||typeof v.canPublish!=='boolean'||typeof v.canManage!=='boolean')throw new AiServiceError('AI 服务响应无效。',502);return v as unknown as AiCatalog;},get:(id,signal)=>resource(path(id),'GET',undefined,signal,id),create:input=>resource('/resources','POST',input),save:(id,input)=>resource(path(id),'PUT',input,undefined,id),publish:(id,input)=>resource(path(id)+'/publish','POST',input,undefined,id),setStatus:(id,input)=>resource(path(id)+'/status','POST',input,undefined,id),async versions(id,signal){const values=await request(path(id)+'/versions','GET',undefined,signal);if(!Array.isArray(values)||values.some(v=>!object(v)||v.resourceId!==id||!Number.isSafeInteger(v.version)||Number(v.version)<1||typeof v.name!=='string'||!v.name.trim()||v.name.length>100||typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||typeof v.actorId!=='string'||!v.actorId.trim()||!parseMethodConfig(v.config)))throw new AiServiceError('AI 版本响应无效。',502);return values.map(v=>({...v,config:parseMethodConfig(v.config)!})) as AiMethodVersion[];}};
}
