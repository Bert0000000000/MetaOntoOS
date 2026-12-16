import {KernelError,StoreOutcomeUnknown,type KernelStore,type ObjectRecord,type ModelRef,type KernelTransaction,type RelationInput,type RelationRecord,type ModelDefinition,type RelationScope} from './contracts.ts';
import {canonicalDigest,fail,validateObject,validateRelation} from './validation.ts';
import type {AuthorizationLease} from './platform-authority.ts';
import type {MappingOutcome} from '../data-mapping/contracts.ts';
import {relationOwnerTypeId} from './type-keys.ts';
export type SourceBatch={id:string;actorId:string;graphRevision:string;planDigest:string;inputDigest:string;batchId?:string;model:ModelRef;expected:{objectId:string;revision:number;fields:string[]}[];objects:ObjectRecord[];relations?:RelationInput[];digest:string};
export async function mappingAccess(lease:AuthorizationLease,batch?:Pick<SourceBatch,'actorId'|'expected'|'relations'>){
 if(batch&&batch.actorId!==lease.principalId)fail('FORBIDDEN');
 const check=async(action:'model:read'|'object:read'|'object:write'|'relation:write',resourceId?:string,field?:string)=>{const result=await lease.authorizer({principalId:lease.principalId,workspaceId:lease.workspaceId,action,...(resourceId?{resourceId}:{}),...(field?{field}:{})});if(result.revision!==lease.authorizationRevision)fail('AUTHORIZATION_CHANGED');};
 await check('model:read');await check('object:read');await check('object:write');
 if(batch)for(const object of batch.expected){await check('object:read',object.objectId);await check('object:write',object.objectId);for(const field of object.fields){await check('object:read',object.objectId,field);await check('object:write',object.objectId,field);}}
 if(batch)for(const relation of batch.relations??[]){await check('relation:write',relation.relationId);for(const participant of relation.participants){await check('object:read',participant.objectId);await check('object:write',participant.objectId);}}
 lease.assertUnexpired();
}
/** Read-only mapping surfaces (context/runs/coverage/run): no object or relation write authority. */
export async function mappingReadAccess(lease:AuthorizationLease){
 const check=async(action:'model:read'|'object:read'|'object:write'|'relation:write',resourceId?:string,field?:string)=>{const result=await lease.authorizer({principalId:lease.principalId,workspaceId:lease.workspaceId,action,...(resourceId?{resourceId}:{}),...(field?{field}:{})});if(result.revision!==lease.authorizationRevision)fail('AUTHORIZATION_CHANGED');};
 await check('model:read');await check('object:read');
 lease.assertUnexpired();
}
export class SourceImportService {
 constructor(private readonly store:KernelStore){}
 private async marker(tx:KernelTransaction,lease:AuthorizationLease,batch:SourceBatch){
  const marker=await tx.getOperation('mapping-'+batch.id);if(!marker)return null;
  if(marker.principalId!==lease.principalId)fail('FORBIDDEN');if(marker.digest!==batch.digest||marker.result.receipt.kind!=='materializeObjects'||marker.result.receipt.entityId!==batch.id||marker.result.receipt.revision!==1)fail('OPERATION_CONFLICT');
  await mappingAccess(lease,batch);return marker.result as Extract<MappingOutcome,{state:'committed'}>;
 }
 async findCommitted(lease:AuthorizationLease,batch:SourceBatch){await mappingAccess(lease,batch);return this.store.transaction(lease.workspaceId,false,tx=>this.marker(tx,lease,batch));}
 private result(error:unknown,operationId:string):MappingOutcome {
  if(error instanceof StoreOutcomeUnknown)return {state:'unknown',operationId,reconciliationRequired:true};
  if(error instanceof KernelError)return error.code==='REVISION_CONFLICT'||error.code==='OPERATION_CONFLICT'?{state:'conflict',operationId,code:error.code,...(error.actualRevision===undefined?{}:{actualRevision:error.actualRevision})}:{state:'rejected',operationId,code:error.code};throw error;
 }
  private async appendRelations(tx:KernelTransaction,relations:RelationInput[],definition:ModelDefinition){
    if(!tx.appendRelations||!tx.getObjects)fail('BULK_STORE_REQUIRED');
    const ids=[...new Set(relations.flatMap(relation=>relation.participants.map(participant=>participant.objectId)))];
    const candidates=new Map<string,ObjectRecord[]>();
    for(const id of ids){
      if(tx.getObjectCandidates)candidates.set(id,await tx.getObjectCandidates(id));
      else{const object=await tx.getObject(id);candidates.set(id,object?[object]:[]);}
    }
    const records:RelationRecord[]=[],scopes:RelationScope[]=[];
    for(const relation of relations){
      const type=definition.relationTypes.find(item=>item.id===relation.typeId);if(!type)fail('UNKNOWN_RELATION_TYPE');
      const ownerTypeId=relationOwnerTypeId(type),existing=await tx.listRelations(ownerTypeId);
      // A deterministic relation id plus this check makes replays and re-runs of the same mapping
      // no-ops instead of stacking revisions of the same edge.
      if(await tx.getRelation(relation.relationId,undefined,ownerTypeId))continue;
      const participants=validateRelation(relation,definition,[...candidates.values()].flat(),existing);
      const participantTypeIds=participants.map(p=>{
        const role=type.roles.find(item=>item.id===p.roleId);if(!role)fail('UNKNOWN_ROLE');
        const allowed=(candidates.get(p.objectId)??[]).filter(o=>role.objectTypeIds.includes(o.typeId));
        if(allowed.length>1)fail('OBJECT_ID_AMBIGUOUS');if(allowed.length!==1)fail('PARTICIPANT_TYPE');
        return allowed[0]!.typeId;
      });
      records.push({relationId:relation.relationId,model:relation.model,typeId:relation.typeId,...(relation.values?{values:relation.values}:{}),authority:relation.authority,revision:1,participants});
      scopes.push({ownerTypeId,participantTypeIds});
    }
    if(records.length)await tx.appendRelations(records,scopes);
 }
 async apply(lease:AuthorizationLease,batch:SourceBatch):Promise<MappingOutcome>{const operationId='mapping-'+batch.id;try{
  await mappingAccess(lease,batch);
  return await this.store.transaction(lease.workspaceId,true,async tx=>{
   const prior=await this.marker(tx,lease,batch);if(prior)return prior;
   if(!tx.getDataRevision||!tx.getObjects||!tx.appendObjects)fail('BULK_STORE_REQUIRED');
   // Neo4j's workspace write lock increments N on admission. The frozen check saw N, this transaction sees N+1.
   if(!/^\d+$/.test(batch.graphRevision)||BigInt(await tx.getDataRevision())!==BigInt(batch.graphRevision)+1n)fail('REVISION_CONFLICT');
   const model=await tx.getModel(batch.model),active=await tx.getActiveModel(batch.model.modelId);if(!model||model.status!=='published'||model.digest!==batch.model.digest||canonicalDigest(active)!==canonicalDigest(batch.model))fail('MODEL_NOT_ACTIVE');
    const current=new Map<string,ObjectRecord>();
    const byType=new Map<string,string[]>();
    const requestedType=new Map(batch.objects.map(object=>[object.objectId,object.typeId]));
    for(const expected of batch.expected){const typeId=requestedType.get(expected.objectId);if(typeId)byType.set(typeId,[...(byType.get(typeId)??[]),expected.objectId]);}
    for(const [typeId,ids] of byType)for(const object of await tx.getObjects(ids,typeId))current.set(typeId+'|'+object.objectId,object);
   if(batch.expected.length!==batch.objects.length||new Set(batch.objects.map(o=>o.objectId)).size!==batch.objects.length||Buffer.byteLength(JSON.stringify(batch.objects))>2*1024*1024)fail('INVALID_BATCH');
    for(const object of batch.objects){const expected=batch.expected.find(e=>e.objectId===object.objectId),old=current.get(object.typeId+'|'+object.objectId);if(!expected||expected.revision!==(old?.revision??0)||object.revision!==expected.revision+1)fail('REVISION_CONFLICT');
    if(!object.source||object.source.mappingRunId!==batch.id||object.source.inputDigest!==batch.inputDigest||object.source.planDigest!==batch.planDigest)fail('INVALID_SOURCE');
    if(batch.batchId!==undefined&&object.source.batchId!==batch.batchId)fail('INVALID_SOURCE');
    if(old&&(!old.source||old.source.datasetId!==object.source.datasetId||old.typeId!==object.typeId||old.source.keyDigest!==object.source.keyDigest))fail('SOURCE_OWNERSHIP_CONFLICT');
    const {source:_source,revision:_revision,...input}=object;validateObject(input,model.definition);
   }
   await tx.appendObjects(batch.objects);
   const relations=batch.relations??[];
   if(relations.length)await this.appendRelations(tx,relations,model.definition);
   const result:Extract<MappingOutcome,{state:'committed'}>={state:'committed',operationId,receipt:{kind:'materializeObjects',entityId:batch.id,revision:1}};
   await tx.saveOperation({operationId,principalId:lease.principalId,digest:batch.digest,result});await mappingAccess(lease,batch);return result;
  });
 }catch(error){return this.result(error,operationId);}}
 async reconcile(lease:AuthorizationLease,batch:SourceBatch):Promise<MappingOutcome>{const operationId='mapping-'+batch.id;try{
  await mappingAccess(lease,batch);
  // A write transaction is the serialization barrier. An unlocked absent marker is never proof of rollback.
  return await this.store.transaction(lease.workspaceId,true,async tx=>{const prior=await this.marker(tx,lease,batch);if(prior)return prior;await mappingAccess(lease,batch);return {state:'rejected',operationId,code:'NOT_COMMITTED'};});
 }catch(error){if(error instanceof KernelError&&(error.code==='FORBIDDEN'||error.code==='AUTHORIZATION_CHANGED'||error.code==='OPERATION_CONFLICT'))return this.result(error,operationId);return {state:'unknown',operationId,reconciliationRequired:true};}}
}
