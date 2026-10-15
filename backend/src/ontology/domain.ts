import { randomUUID } from 'node:crypto';
import type { OntologyModel, OntologyObject } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type { DraftSaveInput, ObjectCreationDraft } from '../../../frontend/packages/workbench/src/contracts/object-drafts.ts';
import { checkTransition, validateOntologyModel } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import { resolveSemanticDefinition } from '../../../frontend/packages/workbench/src/services/object-publication.ts';
export type { OntologyModel, OntologyObject, ObjectCreationDraft };
export class DomainError extends Error {
  constructor(message: string, public readonly status = 422, public readonly code = 'VALIDATION') { super(message); }
}
export function conflict(message = '修订冲突，请重新读取后核对。'): never { throw new DomainError(message,409,'REVISION_CONFLICT'); }
export function emptyModel(): OntologyModel {
  return { schemaVersion:2, working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[]},semantics:{items:[]},releases:[] };
}
export function assertRevision(actual: number, expected: number): void {
  if (!Number.isSafeInteger(expected) || expected < 0 || expected !== actual) conflict();
  if(actual===Number.MAX_SAFE_INTEGER) throw new DomainError('修订号超出范围。');
}
export function validateModel(model: OntologyModel): void {
  const errors=validateOntologyModel(model); if(errors.length) throw new DomainError(errors.join('\n'));
}
function canonical(value:unknown):unknown {
  if(Array.isArray(value)) return value.map(canonical);
  if(value!==null&&typeof value==='object') return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
  return value;
}
export function validateTransition(before: OntologyModel,after: OntologyModel): void {
  validateModel(after);
  for(const object of before.working.objects) if(after.working.objects.some(next=>next.key===object.key&&next.id!==object.id)) throw new DomainError('现有对象标识不可替换。');
  // JSONB may reorder record keys; array order and publication values stay immutable.
  try { checkTransition(canonical(before) as OntologyModel,canonical(after) as OntologyModel); } catch(error) { throw new DomainError((error as Error).message); }
}
export function makeDraft(parentId=''): ObjectCreationDraft {
  if(typeof parentId!=='string') throw new DomainError('上级对象标识格式无效。');
  const time=new Date().toISOString();
  return {id:`object-draft-${randomUUID()}`,revision:0,status:'draft',step:1,maxStep:1,createdAt:time,updatedAt:time,completionRequested:false,
    data:{id:`object-create-${randomUUID()}`,name:'',key:'',parentId:parentId.trim(),description:'',identifier:'统一对象标识',lifecycle:['有效','停用'],semanticRefs:[],properties:[]}};
}
function shape(data: OntologyObject,id: string): void {
  if(!data || typeof data!=='object' || Array.isArray(data) || data.id!==id) throw new DomainError('对象标识不可修改。');
  for(const key of ['name','key','parentId','description','identifier'] as const) if(typeof data[key]!=='string') throw new DomainError(`${key}格式无效。`);
  if(!Array.isArray(data.lifecycle) || data.lifecycle.some(x=>typeof x!=='string' || !x.trim())) throw new DomainError('生命周期格式无效。');
  if(!Array.isArray(data.semanticRefs) || data.semanticRefs.some(x=>!x || typeof x.semanticId!=='string' || typeof x.version!=='string')) throw new DomainError('固定发布版本格式无效。');
  if(!Array.isArray(data.properties) || data.properties.length) throw new DomainError('创建草稿不能携带属性；父子归属不继承定义。');
  if(data.example!==undefined && typeof data.example!=='string') throw new DomainError('示例格式无效。');
}
function issues(data: OntologyObject, model: OntologyModel, through: number): void {
  const errors: string[]=[];
  if(through>=1) {
    if(!data.name.trim()) errors.push('第一步：请填写对象名称。');
    if(!data.key.trim() || data.key!==data.key.trim()) errors.push('第一步：请填写对象标识，不能包含首尾空白。');
    if(model.working.objects.some(x=>x.key===data.key)) errors.push('第一步：对象标识已存在。');
  }
  if(through>=2) {
    if(!data.identifier.trim()) errors.push('第二步：请填写对象身份说明。');
    if(data.parentId===data.id || data.parentId && !model.working.objects.some(x=>x.id===data.parentId)) errors.push('第二步：上级对象已不可用。');
  }
  if(through>=3) {
    if(new Set(data.lifecycle).size!==data.lifecycle.length) errors.push('第三步：生命周期状态不能重复。');
    for(const ref of data.semanticRefs) if(!resolveSemanticDefinition(model,ref.semanticId,ref.version)) errors.push('第三步：关联语义的固定发布版本或已保存草稿不可用。');
  }
  if(errors.length) throw new DomainError(errors.join('\n'));
}
function active(draft:ObjectCreationDraft,revision:number):void {
  assertRevision(draft.revision,revision);
  if(draft.status!=='draft') throw new DomainError('草稿状态不允许此操作。',409,'DRAFT_STATE');
}
export function saveDraft(draft:ObjectCreationDraft,input:DraftSaveInput,model:OntologyModel):ObjectCreationDraft {
  active(draft,input.revision); shape(input.data,draft.data.id);
  const step=input.step??draft.step;
  if(!Number.isInteger(step)||step<1||step>4||step>draft.maxStep+1) throw new DomainError('请按顺序完成前一步。');
  if(step>draft.step) issues(input.data,model,step-1);
  return {...structuredClone(draft),data:structuredClone(input.data),step,maxStep:Math.max(step,draft.maxStep),revision:draft.revision+1,updatedAt:new Date().toISOString()};
}
export function changeStatus(draft:ObjectCreationDraft,revision:number,action:'remove'|'restore'):ObjectCreationDraft {
  assertRevision(draft.revision,revision);
  if(draft.status!==(action==='remove'?'draft':'removed')) throw new DomainError('草稿状态不允许此操作。',409,'DRAFT_STATE');
  return {...structuredClone(draft),status:action==='remove'?'removed':'draft',completionRequested:false,revision:draft.revision+1,updatedAt:new Date().toISOString()};
}
export function copyDraft(data:OntologyObject):ObjectCreationDraft {
  const draft=makeDraft(); shape({...data,id:draft.data.id},draft.data.id);
  return {...draft,data:{...structuredClone(data),id:draft.data.id}};
}
export function completeDraft(draft:ObjectCreationDraft,revision:number,model:OntologyModel):{draft:ObjectCreationDraft;model:OntologyModel} {
  active(draft,revision);
  if(draft.step!==4||draft.maxStep!==4) throw new DomainError('请先完成前三步并进入第四步核对。');
  shape(draft.data,draft.data.id); issues(draft.data,model,3);
  if(model.working.objects.some(x=>x.id===draft.data.id)) conflict('该对象标识已经存在。');
  const next=structuredClone(model),data=structuredClone(draft.data); data.name=data.name.trim(); data.identifier=data.identifier.trim();
  next.working.objects.push(data); validateTransition(model,next);
  return {model:next,draft:{...structuredClone(draft),data,status:'completed',completionRequested:true,objectId:data.id,revision:draft.revision+1,updatedAt:new Date().toISOString()}};
}
