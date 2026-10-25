import {KernelError,StoreOutcomeUnknown,type KernelStore,type ObjectRecord,type ModelRef,type KernelTransaction} from './contracts.ts';
import {canonicalDigest,fail,validateObject} from './validation.ts';
import type {AuthorizationLease} from './platform-authority.ts';
import type {MappingOutcome} from '../data-mapping/contracts.ts';
export type SourceBatch={id:string;actorId:string;graphRevision:string;planDigest:string;inputDigest:string;model:ModelRef;expected:{objectId:string;revision:number;fields:string[]}[];objects:ObjectRecord[];digest:string};
export async function mappingAccess(lease:AuthorizationLease,batch?:Pick<SourceBatch,'actorId'|'expected'>){
 if(batch&&batch.actorId!==lease.principalId)fail('FORBIDDEN');
 const check=async(action:'model:read'|'object:read'|'object:write',resourceId?:string,field?:string)=>{const result=await lease.authorizer({principalId:lease.principalId,workspaceId:lease.workspaceId,action,...(resourceId?{resourceId}:{}),...(field?{field}:{})});if(result.revision!==lease.authorizationRevision)fail('AUTHORIZATION_CHANGED');};
 await check('model:read');await check('object:read');await check('object:write');
 if(batch)for(const object of batch.expected){await check('object:read',object.objectId);await check('object:write',object.objectId);for(const field of object.fields){await check('object:read',object.objectId,field);await check('object:write',object.objectId,field);}}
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
 async apply(lease:AuthorizationLease,batch:SourceBatch):Promise<MappingOutcome>{const operationId='mapping-'+batch.id;try{
  await mappingAccess(lease,batch);
  return await this.store.transaction(lease.workspaceId,true,async tx=>{
   const prior=await this.marker(tx,lease,batch);if(prior)return prior;
   if(!tx.getDataRevision||!tx.getObjects||!tx.appendObjects)fail('BULK_STORE_REQUIRED');
   // Neo4j's workspace write lock increments N on admission. The frozen check saw N, this transaction sees N+1.
   if(!/^\d+$/.test(batch.graphRevision)||BigInt(await tx.getDataRevision())!==BigInt(batch.graphRevision)+1n)fail('REVISION_CONFLICT');
   const model=await tx.getModel(batch.model),active=await tx.getActiveModel(batch.model.modelId);if(!model||model.status!=='published'||model.digest!==batch.model.digest||canonicalDigest(active)!==canonicalDigest(batch.model))fail('MODEL_NOT_ACTIVE');
   const current=new Map((await tx.getObjects(batch.expected.map(e=>e.objectId))).map(o=>[o.objectId,o]));
   if(batch.expected.length!==batch.objects.length||new Set(batch.objects.map(o=>o.objectId)).size!==batch.objects.length||Buffer.byteLength(JSON.stringify(batch.objects))>2*1024*1024)fail('INVALID_BATCH');
   for(const object of batch.objects){const expected=batch.expected.find(e=>e.objectId===object.objectId),old=current.get(object.objectId);if(!expected||expected.revision!==(old?.revision??0)||object.revision!==expected.revision+1)fail('REVISION_CONFLICT');
    if(!object.source||object.source.mappingRunId!==batch.id||object.source.inputDigest!==batch.inputDigest||object.source.planDigest!==batch.planDigest)fail('INVALID_SOURCE');
    if(old&&(!old.source||old.source.datasetId!==object.source.datasetId||old.typeId!==object.typeId||old.source.keyDigest!==object.source.keyDigest))fail('SOURCE_OWNERSHIP_CONFLICT');
    const {source:_source,revision:_revision,...input}=object;validateObject(input,model.definition);
   }
   await tx.appendObjects(batch.objects);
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
