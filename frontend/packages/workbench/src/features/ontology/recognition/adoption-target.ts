import type {AdoptRecognitionCandidatesPayload,AdoptionCandidateDecision,AdoptionLinkSource,ModelCommand,ModelDefinition,ModelDirectoryItem} from '../../../contracts/ontology-kernel.ts';
import type {RecognitionCandidate,RecognitionTask} from '../../../contracts/recognition.ts';
import {identifier} from '../../../services/model-contract-validation.ts';

/**
 * ADR 0024: one ontology is one object type (`modelId === objectTypes[0].id`).
 *
 * A recognition object candidate can become its own independent type, or an object candidate can be
 * linked onto an existing published type. It may never be appended as a second object of an
 * existing type. Relations and semantic candidates can still be added to an existing type.
 */

/**
 * Selector value for "new independent ontology from one object candidate". The `%` is rejected by
 * the kernel model-id contract, so this sentinel can never collide with a real type model id.
 */
export const NEW_TYPE_DESTINATION='new:%object-type%';
export const NEW_TYPE_FIRST_VERSION='1.0';

/** Where an accepted adoption must be published. Existing types carry the reviewed active revision. */
export type AdoptionDestination=
 |{kind:'new-type';modelId:string;name:string;baseVersion:string}
 |{kind:'existing-type';modelId:string;name:string;baseVersion:string;revision:number};

/** Candidate display title (same fallback order as the review card). */
export function candidateTitle(candidate:RecognitionCandidate):string{
 const definition=candidate.definition as Record<string,unknown>;
 return String(definition.name||definition.key||definition.id||candidate.id);
}

/** The candidate's own object definition id; the new type's model id must equal it exactly. */
export function candidateDefinitionId(candidate:RecognitionCandidate):string{
 const id=(candidate.definition as {id?:unknown}).id;
 return typeof id==='string'?id:'';
}

/** The ADR 0024 identity of a new type: a reviewed object candidate becomes its own model. */
export function newTypeDestination(candidate:RecognitionCandidate):AdoptionDestination{
 return {kind:'new-type',modelId:candidateDefinitionId(candidate),name:candidateTitle(candidate),baseVersion:NEW_TYPE_FIRST_VERSION};
}

/** Existing published type destination: the reviewed active revision is both CAS precondition and payload. */
export function existingTypeDestination(target:{modelId:string;name:string;version:string;revision:number}):AdoptionDestination{
 return {kind:'existing-type',modelId:target.modelId,name:target.name,baseVersion:target.version,revision:target.revision};
}

/** Kernel rejection codes get readable, actionable Chinese guidance; unknown codes keep the generic message. */
export function adoptionError(code:string):string{
 if(code==='INVALID_CANDIDATE')return '服务以 INVALID_CANDIDATE 拒绝了本次采纳。常见原因是重复采纳，或候选/对象/属性的定义标识与已有定义或同批候选冲突，或关联映射重复、引用缺失。请重新读取识别任务与目标类型，核对所选候选、标识和映射后再试。';
 if(code==='CANDIDATE_NOT_FOUND')return '候选已不存在（CANDIDATE_NOT_FOUND）：任务可能已重新分析或被更新，请重新读取识别任务后再采纳。';
 if(code==='NEW_TYPE_REQUIRES_SINGLE_OBJECT')return '新建独立本体只能采纳 1 个“新建对象”对象候选：不能同时选择多个候选、关系或语义口径候选，也不能关联已有对象。请只保留 1 个对象候选并按“新建对象”采纳，其余候选请改选已有类型或稍后单独处理。';
 if(code==='NEW_OBJECT_REQUIRES_OWN_TYPE')return '一个本体只对应一个对象类型，新建对象候选不能追加到已有类型。请把“采纳去向”改为“新建为独立本体（来自单个对象候选）”，或把该对象候选改为“采纳并关联已有对象”。';
 if(code==='LINK_TYPE_MISMATCH')return '候选与目标属性类型不同，请先在本体编辑器审核模型差异。';
 if(code==='LINK_TYPE_UNSUPPORTED')return '目标属性类型暂不支持文件关联转换，请先审核模型差异。';
 if(code==='LINK_REQUIRED_MAPPING')return '目标对象的必填来源属性缺少映射，请补全映射。';
 if(code==='LINK_REQUIRED_VALUE')return '必填来源属性存在空值，请核对完整来源数据。';
 if(code==='LINK_BINDING_CONFLICT')return '该对象对同一来源已有不同映射，请先在数据源绑定中核对冲突。';
 if(code==='LINK_SOURCE_UNAVAILABLE'||code==='LINK_SOURCE_CHANGED'||code==='SOURCE_REGISTRATION_REQUIRED')return '来源尚未在数据中心登记为可用本体来源，或精确范围已变化，请先在数据中心登记/重新准备。';
 if(code==='LINK_IDENTITY_INVALID')return '来源标识有重复或缺失，请核对来源文件的对象标识列。';
 if(code==='ENGINE_RESULT_INVALID')return '字段映射与候选原始发现来源不一致，请按识别证据选择字段。';
 if(code==='LINK_INVALID')return '关联计划与当前任务/模型不一致（来源不在任务已保存的工作表、来源标识列不存在或同一文件工作表重复），请重新核对来源与映射。';
 return '';
}

/** Next minor user version for a type (1.0 → 1.1); an occupied version moves forward while publishing. */
export function nextVersion(base:string):string{
 const match=/^(\d+)\.(\d+)$/.exec(base);
 if(!match)return base+'.1';
 return `${match[1]}.${Number(match[2])+1}`;
}

/** The first user version of a newly adopted type is 1.0; existing types increment their current version. */
export function publishVersion(destination:AdoptionDestination):string{
 return destination.kind==='new-type'?destination.baseVersion:nextVersion(destination.baseVersion);
}

export type RecognitionLinkPlan={targetObjectId:string;sources:AdoptionLinkSource[]};

/** True when an internal auto-* draft was consumed by a published version and must never be reused as head. */
export function isPromotedInternalDraft(definition:Pick<ModelDefinition,'sections'>|null|undefined):boolean{
 const marker=definition?.sections?.internalDraft;
 return Boolean(marker&&typeof marker==='object'&&!Array.isArray(marker)&&(marker as Record<string,unknown>).status==='promoted');
}

/** Every auto-* draft directory entry for one modelId, in directory order (promoted history and live drafts alike). */
export function autoDraftEntriesForModel(items:readonly ModelDirectoryItem[],modelId:string):ModelDirectoryItem[]{
 return items.filter(item=>item.modelId===modelId&&item.status==='draft'&&item.version.startsWith('auto-'));
}

export type LiveAutoDraftSelection<T extends {version:string;definition:ModelDefinition}>=
 |{ok:true;draft:T}
 |{ok:false;reason:'none'|'ambiguous';versions:string[]};

/** Picks the one unconsumed auto-* draft; never falls back to a promoted draft or guesses among several live drafts. */
export function selectLiveAutoDraft<T extends {version:string;definition:ModelDefinition}>(drafts:readonly T[]):LiveAutoDraftSelection<T>{
 const live=drafts.filter(draft=>!isPromotedInternalDraft(draft.definition));
 if(live.length===1)return {ok:true,draft:live[0]!};
 return {ok:false,reason:live.length===0?'none':'ambiguous',versions:live.map(draft=>draft.version)};
}

/**
 * Builds the exact `adoptRecognitionCandidates` envelope for a reviewed destination.
 *
 * - new type: `payload.modelId === candidate.definition.id`, `expectedModelRevision === 0`,
 *   `command.expectedRevision === 0`, and exactly one adopt decision (create-mode object candidate);
 *   every other candidate is recorded as skip.
 * - existing type: the reviewed active revision is both `expectedModelRevision` and the command
 *   precondition. Object candidates may only use link-existing (a create-mode object is refused);
 *   relation/semantic candidates keep the create/skip envelope without link fields.
 *
 * Returns `null` instead of inventing a command when the selection cannot satisfy the contract.
 */
export function buildRecognitionAdoptionCommand(input:{
 task:RecognitionTask;
 destination:AdoptionDestination;
 selected:ReadonlySet<string>;
 modes:Record<string,'create'|'link-existing'>;
 links:Record<string,RecognitionLinkPlan|undefined>;
 operationId?:string;
}):ModelCommand|null{
 const {task,destination,selected,modes,links}=input;
 const adopted=task.candidates.filter(candidate=>selected.has(candidate.id));
 if(!adopted.length)return null;
 const operationId=input.operationId??crypto.randomUUID();
 const candidates:AdoptionCandidateDecision[]=[];
 if(destination.kind==='new-type'){
  if(adopted.length!==1)return null;
  const chosen=adopted[0];
  if(chosen.kind!=='object'||modes[chosen.id]==='link-existing')return null;
  if(!identifier(destination.modelId)||candidateDefinitionId(chosen)!==destination.modelId)return null;
  for(const candidate of task.candidates){
   candidates.push(candidate.id===chosen.id?{candidateId:candidate.id,decision:'adopt',mode:'create'}:{candidateId:candidate.id,decision:'skip'});
  }
  const payload:AdoptRecognitionCandidatesPayload={modelId:destination.modelId,taskId:task.id,expectedModelRevision:0,candidates};
  return {operationId,expectedRevision:0,kind:'adoptRecognitionCandidates',payload};
 }
 for(const candidate of task.candidates){
  if(!selected.has(candidate.id)){candidates.push({candidateId:candidate.id,decision:'skip'});continue;}
  if(candidate.kind==='object'){
   if(modes[candidate.id]!=='link-existing')return null;
   const link=links[candidate.id];
   if(!link||!link.targetObjectId||!link.sources.length)return null;
   candidates.push({candidateId:candidate.id,decision:'adopt',mode:'link-existing',targetObjectId:link.targetObjectId,sources:link.sources.map(source=>({fileId:source.fileId,sheet:source.sheet,sourceKey:source.sourceKey,mappings:source.mappings.map(mapping=>({candidatePropertyId:mapping.candidatePropertyId,targetPropertyId:mapping.targetPropertyId,sourceField:mapping.sourceField}))}))});
  } else {
   candidates.push({candidateId:candidate.id,decision:'adopt'});
  }
 }
 const payload:AdoptRecognitionCandidatesPayload={modelId:destination.modelId,taskId:task.id,expectedModelRevision:destination.revision,candidates};
 return {operationId,expectedRevision:destination.revision,kind:'adoptRecognitionCandidates',payload};
}
