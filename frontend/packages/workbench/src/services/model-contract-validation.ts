import type {ModelDefinition,ModelDirectory,ModelDirectoryQuery,ModelKey,ModelRecord,ModelCommandResult,ModelCommand,ModelRef} from '../contracts/ontology-kernel.ts';

export const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const shape=(v:unknown,keys:string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export const identifier=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v&&v!=='.'&&v!=='..'&&!/[\p{Cc}\p{Cs}%/\\]/u.test(v);
export const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const tag=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\p{Cc}\p{Cs}]/u.test(v);
export const dataRevision=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(v);
export const status=(v:unknown):v is ModelRecord['status']=>v==='draft'||v==='published';
export const modelRef=(v:unknown):v is ModelRef=>shape(v,['modelId','version','digest'])&&identifier(v.modelId)&&identifier(v.version)&&digest(v.digest);
export const sameKey=(a:ModelKey,b:ModelKey)=>a.modelId===b.modelId&&a.version===b.version;
const unique=(items:unknown[])=>new Set(items).size===items.length;

const KINDS=['string','number','boolean','date','enum','reference'];
const optional=(v:unknown,keys:string[])=>keys.filter(key=>record(v)&&Object.hasOwn(v,key));
const optionalText=(v:unknown,keys:string[])=>keys.every(key=>!record(v)||!Object.hasOwn(v,key)||typeof v[key]==='string');
const enumValuesOk=(v:unknown)=>Array.isArray(v)&&v.length>0&&v.every(item=>typeof item==='string'&&item.trim().length>0&&item.length<=200)&&unique(v);
/**
 * Mirrors the kernel's modeling constraints for canonical properties and relation properties.
 * `primaryKey` is independent from the workbench-facing `key` identifier: the former marks a
 * required business primary key, the latter remains the property's stable API name.
 */
const propertyOk=(p:unknown,typeModel:boolean,objectIds:Set<string>)=>{
 if(!shape(p,['id','kind','required',...optional(p,['name','key','origin','description','primaryKey','enumValues','targetObjectId'])])||!identifier(p.id)||typeof p.kind!=='string'||!KINDS.includes(p.kind)||typeof p.required!=='boolean'||!optionalText(p,['name','key','origin','description']))return false;
 if(p.primaryKey!==undefined&&typeof p.primaryKey!=='boolean'||p.primaryKey===true&&p.required!==true)return false;
 if(p.enumValues!==undefined&&(p.kind!=='enum'||!enumValuesOk(p.enumValues)))return false;
 if(p.targetObjectId!==undefined&&(p.kind!=='reference'||typeof p.targetObjectId!=='string'||!p.targetObjectId.trim()||p.targetObjectId.length>200||!typeModel&&!objectIds.has(p.targetObjectId)))return false;
 return true;
};
export function definition(v:unknown):v is ModelDefinition {
 // `sections` carries the lossless workbench snapshot (actions/flows/bindings/rules/semantics/
 // releases). It is validated by the kernel's own validateSections; the browser only proves the
 // envelope is structurally usable so a legacy-origin model can be opened and round-tripped here.
 if(!record(v))return false;
 const definitionKeys=['modelId','version','objectTypes','relationTypes',...(Object.hasOwn(v,'sections')?['sections']:[])];
 if(!shape(v,definitionKeys)||!identifier(v.modelId)||!identifier(v.version)||!Array.isArray(v.objectTypes)||!v.objectTypes.length||!Array.isArray(v.relationTypes))return false;
 if(Object.hasOwn(v,'sections')&&!record(v.sections))return false;
 const objectKeys=(t:unknown)=>['id','properties',...optional(t,['name','key','parentId','description'])];
 const relationKeys=(t:unknown)=>['id','roles',...optional(t,['properties','name','from','to','cardinality','direction','condition','description'])];
 const typeModel=!v.modelId.startsWith('ontology-')&&v.objectTypes.length===1&&record(v.objectTypes[0])&&v.objectTypes[0].id===v.modelId;
 const objectIds=new Set(v.objectTypes.map(t=>record(t)&&typeof t.id==='string'?t.id:''));
 return unique(v.objectTypes.map(t=>t?.id))&&unique(v.relationTypes.map(t=>t?.id))&&v.objectTypes.every(t=>shape(t,objectKeys(t))&&identifier(t.id)&&Array.isArray(t.properties)&&unique(t.properties.map(p=>p?.id))&&t.properties.every(p=>propertyOk(p,typeModel,objectIds)))&&v.relationTypes.every(t=>shape(t,relationKeys(t))&&identifier(t.id)&&Array.isArray(t.roles)&&t.roles.length>0&&unique(t.roles.map(r=>r?.id))&&t.roles.every(r=>shape(r,['id','objectTypeIds','min','max',...(record(r)&&Object.hasOwn(r,'maxRelationsPerObject')?['maxRelationsPerObject']:[])])&&identifier(r.id)&&Array.isArray(r.objectTypeIds)&&r.objectTypeIds.every(identifier)&&unique(r.objectTypeIds)&&count(r.min)&&count(r.max)&&r.max>=r.min&&(!Object.hasOwn(r,'maxRelationsPerObject')||count(r.maxRelationsPerObject)&&r.maxRelationsPerObject>=1))&&(!record(t)||!Object.hasOwn(t,'properties')||Array.isArray(t.properties)&&unique((t.properties as unknown[]).map(p=>record(p)?p.id:undefined))&&(t.properties as unknown[]).every(p=>propertyOk(p,typeModel,objectIds)))&&optionalText(t,['name','from','to','cardinality','direction','condition','description']));
}

/** Browser WebCrypto, matching the kernel's key-sorted JSON canonicalization. */
export async function canonicalModelDigest(value:ModelDefinition):Promise<string>{
 const canonical=(v:unknown):string=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':record(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
 const bytes=new TextEncoder().encode(canonical(value)),result=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function modelRecord(v:unknown,key:ModelKey,revision?:number):Promise<boolean>{
 return shape(v,['definition','revision','status','digest'])&&definition(v.definition)&&sameKey(v.definition,key)&&count(v.revision)&&v.revision>0&&(revision===undefined||revision===v.revision)&&status(v.status)&&digest(v.digest)&&await canonicalModelDigest(v.definition)===v.digest;
}
/** A directory summary is only trusted when each active definition still hashes to its pinned ref. */
export async function activeModelOverview(v:unknown):Promise<boolean>{
 if(!shape(v,['engine','dataRevision','authorizationRevision','models'])||v.engine!=='neo4j'||!dataRevision(v.dataRevision)||!tag(v.authorizationRevision)||!Array.isArray(v.models))return false;
 const seen=new Set<string>();
 for(const item of v.models){
  if(!shape(item,['model','revision','definition'])||!modelRef(item.model)||!count(item.revision)||item.revision<1||!definition(item.definition)||!sameKey(item.definition,item.model)||seen.has(item.model.modelId)||await canonicalModelDigest(item.definition)!==item.model.digest)return false;
  seen.add(item.model.modelId);
 }
 return true;
}
export function directory(v:unknown,q:ModelDirectoryQuery):v is ModelDirectory {
 if(!shape(v,['engine','dataRevision','authorizationRevision','items','pagination'])||v.engine!=='neo4j'||!dataRevision(v.dataRevision)||q.dataRevision!==undefined&&q.dataRevision!==v.dataRevision||!tag(v.authorizationRevision)||!Array.isArray(v.items)||!shape(v.pagination,['page','pageSize','total','totalPages']))return false;
 const p=v.pagination;if(!count(p.page)||p.page!==(q.page??1)||p.page>1000000||!count(p.pageSize)||p.pageSize!==(q.pageSize??20)||!count(p.total)||!count(p.totalPages)||p.totalPages!==Math.max(1,Math.ceil(p.total/p.pageSize))||p.page>p.totalPages||v.items.length!==Math.min(p.pageSize,Math.max(0,p.total-(p.page-1)*p.pageSize)))return false;
 const seen=new Set<string>(),active=new Set<string>();let workspaceActive=false;
 return v.items.every(m=>{if(!shape(m,['modelId','version','digest','revision','status','active',...(Object.hasOwn(m,'activeInModel')?['activeInModel']:[]),...(Object.hasOwn(m,'workspaceActive')?['workspaceActive']:[]),...(Object.hasOwn(m,'objectTypeId')?['objectTypeId']:[]),...(Object.hasOwn(m,'objectTypeName')?['objectTypeName']:[])])||!identifier(m.modelId)||!identifier(m.version)||!digest(m.digest)||!count(m.revision)||m.revision<1||!status(m.status)||typeof m.active!=='boolean'||m.active&&m.status!=='published')return false;
  // ADR 0024 adds the type identity/name to directory pages. They stay optional so an older kernel
  // response remains valid, but a present value must be a real identifier/text (never a guess).
  if(Object.hasOwn(m,'objectTypeId')&&!identifier(m.objectTypeId))return false;
  if(Object.hasOwn(m,'objectTypeName')&&!tag(m.objectTypeName))return false;
  // The fields are optional for older backends; when present they are strict booleans and must
  // agree with the kernel's per-model active pointer.
  if(Object.hasOwn(m,'activeInModel')&&(typeof m.activeInModel!=='boolean'||m.activeInModel!==m.active))return false;
  if(Object.hasOwn(m,'workspaceActive')&&typeof m.workspaceActive!=='boolean'||m.workspaceActive===true&&m.active!==true)return false;
  const key=JSON.stringify([m.modelId,m.version]);if(seen.has(key)||m.active&&active.has(m.modelId))return false;seen.add(key);if(m.active)active.add(m.modelId);
  if(m.workspaceActive===true){if(workspaceActive)return false;workspaceActive=true;}return true;});
}
const objectReleaseVersion=(v:unknown):v is string=>typeof v==='string'&&v.length<=32&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?$/.test(v);
const boundedText=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
/**
 * Object release is one object version plus one derived whole-model snapshot. The browser mirrors
 * the kernel's closed envelope so an invalid shape never becomes a pending reconciliation.
 */
export function objectReleaseCommand(v:unknown):boolean {
 if(!record(v)||!shape(v,['modelId','objectId','version','source','release'])||!identifier(v.modelId)||!identifier(v.objectId)||!objectReleaseVersion(v.version))return false;
 const source=v.source,release=v.release;
 if(!record(source)||!shape(source,['modelId','version','revision'])||source.modelId!==v.modelId||!identifier(source.version)||!count(source.revision))return false;
 if(!record(release)||!shape(release,['objectId','version','snapshot',...optional(release,['objectName','objectKey','note','scope','publication'])]))return false;
 if(release.objectId!==v.objectId||release.version!==v.version||!record(release.snapshot))return false;
 if(release.publication!==undefined&&release.publication!=='formal')return false;
 if(release.objectName!==undefined&&!identifier(release.objectName))return false;
 if(release.objectKey!==undefined&&!identifier(release.objectKey))return false;
 if(release.note!==undefined&&!boundedText(release.note,2000))return false;
 if(release.scope!==undefined&&!boundedText(release.scope,2000))return false;
 try{return JSON.stringify(release.snapshot)!==undefined;}catch{return false;}
}
export function commandResult(v:unknown,operationId:string,command?:ModelCommand):v is ModelCommandResult {
 if(!record(v)||v.operationId!==operationId)return false;
 if(v.state==='unknown')return shape(v,['state','operationId','reconciliationRequired'])&&v.reconciliationRequired===true;
 if(v.state==='rejected')return shape(v,['state','operationId','code'])&&tag(v.code);
 if(v.state==='conflict')return shape(v,['state','operationId','code',...(Object.hasOwn(v,'actualRevision')?['actualRevision']:[])])&&tag(v.code)&&(!Object.hasOwn(v,'actualRevision')||count(v.actualRevision));
 const already=Object.hasOwn(v,'already');
 if(v.state!=='committed'||!shape(v,['state','operationId','receipt',...(already?['already']:[])])||!shape(v.receipt,['kind','entityId','revision']))return false;
 if(already&&(v.already!==true||!command||command.kind!=='publishModel'))return false;
 const r=v.receipt;return typeof r.kind==='string'&&['saveModel','publishModel','activateModel','adoptRecognitionCandidates','publishObjectRelease'].includes(r.kind)&&identifier(r.entityId)&&count(r.revision)&&r.revision>0&&(!command||r.kind===command.kind&&r.entityId===(command.kind==='adoptRecognitionCandidates'?command.payload.taskId:command.payload.modelId)&&(already?r.revision===command.expectedRevision:command.kind==='activateModel'||command.kind==='adoptRecognitionCandidates'||r.revision===command.expectedRevision+1));
}

/**
 * Phase 3 adoption contract: closed decisions, unique candidate ids and a bounded request. The
 * server owns the model change and its digest; the browser only prepares the intent envelope.
 */
const bounded=(value:unknown,max:number):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/u.test(value);
/**
 * Phase 3 adoption contract: closed decisions, unique candidate ids and a bounded request. The
 * server owns the model change and its digest; the browser only prepares the intent envelope.
 * link-existing keeps the kernel envelope strict: create/skip never carry link fields and a link
 * plan needs 1–10 unique sources, 1–50 unique mappings per source and a mapped source key field.
 */
export function adoptionCommand(value:unknown):boolean {
 if(!shape(value,['modelId','taskId','expectedModelRevision','candidates'])||!identifier(value.modelId)||!identifier(value.taskId)||!count(value.expectedModelRevision)||!Array.isArray(value.candidates)||value.candidates.length<1||value.candidates.length>200)return false;
 const seen=new Set<string>(),linkTargets=new Set<string>();
 return value.candidates.every(item=>{
  if(!record(item))return false;
  const link=item.decision==='adopt'&&item.mode==='link-existing';
  const keys=['candidateId','decision',...optional(item,['mode']),...optional(item,['targetObjectId']),...optional(item,['sources'])];
  if(!shape(item,keys)||!identifier(item.candidateId)||seen.has(item.candidateId))return false;
  seen.add(item.candidateId);
  if(item.decision!=='adopt'&&item.decision!=='skip')return false;
  if(item.mode!==undefined&&item.mode!=='create'&&item.mode!=='link-existing')return false;
  if(!link){
   // Strict envelope: create/skip never carries link fields.
   return item.targetObjectId===undefined&&item.sources===undefined;
  }
  if(!identifier(item.targetObjectId)||!Array.isArray(item.sources)||item.sources.length<1||item.sources.length>10)return false;
  return item.sources.every(source=>{
   if(!record(source)||!shape(source,['fileId','sheet','sourceKey','mappings'])||!identifier(source.fileId)||!bounded(source.sheet,240)||!bounded(source.sourceKey,240))return false;
   if(!Array.isArray(source.mappings)||source.mappings.length<1||source.mappings.length>50)return false;
   const identity=JSON.stringify([item.targetObjectId,source.fileId,source.sheet]);
   if(linkTargets.has(identity))return false;linkTargets.add(identity);
   const candidateSeen=new Set<string>(),targetSeen=new Set<string>();
   return source.mappings.every(mapping=>{
    if(!record(mapping)||!shape(mapping,['candidatePropertyId','targetPropertyId','sourceField'])||!identifier(mapping.candidatePropertyId)||!identifier(mapping.targetPropertyId)||!bounded(mapping.sourceField,240))return false;
    if(candidateSeen.has(mapping.candidatePropertyId)||targetSeen.has(mapping.targetPropertyId))return false;
    candidateSeen.add(mapping.candidatePropertyId);targetSeen.add(mapping.targetPropertyId);
    return true;
   });
  });
 });
}

/**
 * Complete local preflight shared by UI and transport, before any command becomes pending.
 * `saveModel` gets the kernel's 4 MiB whole-model envelope; every other command stays within the
 * documented 256 KiB budget. A legacy-origin model carrying its sections snapshot is ~185 KB.
 */
export function prepareModelCommand(input:ModelCommand):ModelCommand {
 if(!shape(input,['operationId','expectedRevision','kind','payload'])||!identifier(input.operationId)||!count(input.expectedRevision)||!(input.kind==='saveModel'?definition(input.payload):input.kind==='adoptRecognitionCandidates'?adoptionCommand(input.payload):input.kind==='publishObjectRelease'?objectReleaseCommand(input.payload):(input.kind==='publishModel'||input.kind==='activateModel')&&shape(input.payload,['modelId','version'])&&identifier(input.payload.modelId)&&identifier(input.payload.version)))throw Error('请填写有效的模型标识、类型、属性和角色基数。');
 const frozen=structuredClone(input),limit=input.kind==='saveModel'?4*1024*1024:256*1024;
 if(new TextEncoder().encode(JSON.stringify(frozen)).byteLength>limit)throw Error(`模型命令超过 ${input.kind==='saveModel'?'4 MiB':'256 KiB'}，请减少定义后重试。`);return frozen;
}
