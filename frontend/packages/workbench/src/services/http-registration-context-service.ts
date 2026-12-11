import type {OntologyModel} from '../contracts/ontology.ts';
import type {RegistrationContext,RegistrationContextService} from '../contracts/registration-context.ts';

const invalid=()=>Object.assign(Error('注册上下文响应无效，请重新读取。'),{code:'INVALID_REGISTRATION_CONTEXT'});
const text=(value:unknown,max=128)=>typeof value==='string'&&value.length>0&&value.length<=max&&value.trim()===value;
const iso=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
function model(value:unknown):value is OntologyModel{
 const m=value as Partial<OntologyModel>|null;
 if(!m||typeof m!=='object'||Array.isArray(m)||m.schemaVersion!==2)return false;
 const working=m.working as unknown as Record<string,unknown>|undefined;
 if(!working||typeof working!=='object')return false;
 for(const key of ['objects','relations','actions','flows','bindings','rules','identityRules','valueRules','measures'])if(!Array.isArray(working[key]))return false;
 return Boolean(m.semantics&&Array.isArray(m.semantics.items)&&Array.isArray(m.releases));
}
/** Strict envelope for the read-only registration head; no legacy snapshot shape is accepted. */
export function registrationContext(value:unknown):RegistrationContext{
 const v=value as Partial<RegistrationContext>|null;
 if(!v||typeof v!=='object'||Array.isArray(v)||!Number.isSafeInteger(v.revision)||Number(v.revision)<0||!(v.source==='internal-draft'||v.source==='active-published')
  ||!text(v.modelId)||!text(v.version)||typeof v.digest!=='string'||!/^[a-f0-9]{64}$/.test(v.digest)||!iso(v.readAt)||!model(v.model))throw invalid();
 // Additive kernel/PG revision fields: old backends omit them, new backends must keep the two
 // counters distinct and the kernel aliases consistent with `version`/`digest`.
 if(v.workspaceRevision!==undefined&&(!Number.isSafeInteger(v.workspaceRevision)||Number(v.workspaceRevision)<0||v.workspaceRevision!==v.revision))throw invalid();
 const kernelFields=[v.modelRevision,v.modelVersion,v.modelDigest];
 if(kernelFields.some(field=>field!==undefined)){
  if(!Number.isSafeInteger(v.modelRevision)||Number(v.modelRevision)<0||!text(v.modelVersion)||typeof v.modelDigest!=='string'||!/^[a-f0-9]{64}$/.test(v.modelDigest))throw invalid();
  if(v.modelVersion!==v.version||v.modelDigest!==v.digest)throw invalid();
 }
 return v as RegistrationContext;
}
/** Read-only registration head. The same-origin platform account fetch is the only authority. */
export function createHttpRegistrationContextService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):RegistrationContextService{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/ontology-api').replace(/\/$/,'');
 if(!/^\/(?!\/)[A-Za-z0-9_/-]+$/.test(base)||base.includes('//')||base.split('/').some(part=>part==='.'||part==='..'))throw Error('注册上下文服务必须使用同源规范路径。');
  return {
  async load(typeId, signal){
   signal?.throwIfAborted();
   if(typeId!==undefined&&(typeof typeId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(typeId)))throw Object.assign(Error('目标对象类型标识无效。'),{code:'INVALID_REGISTRATION_CONTEXT'});
   const query=typeId===undefined?'':'?typeId='+encodeURIComponent(typeId);
   const response=await fetcher(base+'/modeling/registration-context'+query,{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},redirect:'error',signal});
   let value:unknown;
   try{value=await response.json();}catch{if(!response.ok)throw Object.assign(Error('注册上下文暂不可用。'),{status:response.status,code:'REGISTRATION_CONTEXT_UNAVAILABLE'});throw invalid();}
   signal?.throwIfAborted();
   if(!response.ok)throw Object.assign(Error(value&&typeof value==='object'&&typeof (value as {message?:unknown}).message==='string'?(value as {message:string}).message:'注册上下文暂不可用。'),{status:response.status,code:'REGISTRATION_CONTEXT_UNAVAILABLE'});
   return registrationContext(value);
  },
 };
}
