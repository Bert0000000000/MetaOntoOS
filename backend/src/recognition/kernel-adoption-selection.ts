import {DomainError,type OntologyModel} from '../ontology/domain.ts';
import type {AdoptionCandidateDecision,AdoptRecognitionCandidatesPayload} from '../ontology-kernel/contracts.ts';
import type {RecognitionAdoptionInput,RecognitionTask} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

/**
 * Translates the kernel adoption decisions into the legacy adoption selection shape (Phase 3 +
 * link-existing extension). The client owns the review; the server owns the candidate definitions
 * and re-checks the link target before the legacy planner runs.
 *
 * - `create` keeps the v1 behavior: the candidate definition read from the task is used as-is.
 * - `link-existing` binds the candidate onto an object that already exists: the target must exist in
 *   the current working model, the candidate must be an object candidate, and every mapping must
 *   reference declared properties with matching kinds. The reviewed file/sheet/field plan is passed
 *   through to the legacy planner, which then enforces source registration, evidence and binding
 *   conflicts.
 */
export function kernelAdoptionSelections(payload:AdoptRecognitionCandidatesPayload,task:RecognitionTask,model:OntologyModel):RecognitionAdoptionInput['selections']{
  const selections:RecognitionAdoptionInput['selections']=[];
  for(const decision of payload.candidates){
    const candidate=task.candidates.find(item=>item.id===decision.candidateId);
    if(!candidate)throw new DomainError('候选不存在。',404,'CANDIDATE_NOT_FOUND');
    if(decision.decision==='skip')continue;
    const mode=decision.mode??'create';
    if(mode==='create'){
      selections.push({candidateId:decision.candidateId,mode:'create',definition:structuredClone(candidate.definition)});
      continue;
    }
    if(candidate.kind!=='object')throw new DomainError('只有对象候选可以关联已有对象。',422,'INVALID_CANDIDATE');
    const target=model.working.objects.find(object=>object.id===decision.targetObjectId);
    if(!target)throw new DomainError('目标对象不存在，请重新读取模型并选择目标。',422,'INVALID_CANDIDATE');
    const sources=(decision.sources??[]).map(source=>({
      fileId:source.fileId,sheet:source.sheet,sourceKey:source.sourceKey,
      mappings:source.mappings.map(mapping=>({
        candidatePropertyId:mapping.candidatePropertyId,targetPropertyId:mapping.targetPropertyId,sourceField:mapping.sourceField,
      })),
    }));
    for(const source of sources)for(const mapping of source.mappings){
      const proposed=(candidate.definition as {properties?:Array<{id:string;type?:string}>}).properties?.find(property=>property.id===mapping.candidatePropertyId);
      const existing=target.properties.find(property=>property.id===mapping.targetPropertyId);
      if(!proposed||!existing)throw new DomainError('映射引用的属性不存在，请重新核对。',422,'INVALID_CANDIDATE');
      if(proposed.type!==existing.type)throw new DomainError('候选与目标属性类型不同，请先审核模型差异。',422,'INVALID_CANDIDATE');
    }
    selections.push({candidateId:decision.candidateId,mode:'link-existing',targetObjectId:decision.targetObjectId!,sources});
  }
  return selections;
}

/** Whether any decision links onto an existing object (the legacy planner then needs dataset aliases). */
export function hasLinkExisting(payload:Pick<AdoptRecognitionCandidatesPayload,'candidates'>):boolean{
  return payload.candidates.some((decision:AdoptionCandidateDecision)=>decision.decision==='adopt'&&decision.mode==='link-existing');
}
