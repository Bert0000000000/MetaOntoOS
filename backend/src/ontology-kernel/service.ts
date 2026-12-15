import {KernelError,StoreOutcomeUnknown,type Actor,type Authorizer,type AuthorizationRequest,type Command,type CommandResult,type KernelStore,type KernelTransaction,type ModelKey,type ModelRef,type ObjectRecord,type ObjectRelease,type Receipt,type RecognitionAdoptionExecutor} from './contracts.ts';
import {activeReleaseLog,applyObjectRelease,mergeOwnedObjectProjection,nextSnapshotVersion,normalizeObjectVersion,objectReleaseDigest,ownedObjectProjection} from './object-release.ts';
import {adoptionCandidates,canonicalDigest,fail,identifier,revision,shape,sourceBatchId,validateModel,validateObject,validateRelation,publishObjectRelease} from './validation.ts';
import {readPublishBase} from './publish-baseline.ts';

/** Trusted server code supplies both the actor and authorizer; this class is not an HTTP authentication layer. */
export class OntologyKernelService {
  constructor(private readonly store:KernelStore,private readonly authorizer:Authorizer,private readonly adoptionExecutor?:RecognitionAdoptionExecutor){if(typeof authorizer!=='function')fail('AUTHORIZER_REQUIRED');}
  private authorization(actor:Actor,workspaceId:string){
    identifier(actor?.principalId);identifier(workspaceId);
    const requests:AuthorizationRequest[]=[];let revision:string|undefined;
    const authorize=async(request:AuthorizationRequest)=>{
      let decision:{revision:string};
      try{decision=await this.authorizer(request);}catch(error){if(error instanceof KernelError&&error.code==='FORBIDDEN')fail('FORBIDDEN');fail('AUTHORIZATION_UNAVAILABLE');}
      if(!decision||typeof decision.revision!=='string'||!decision.revision)fail('AUTHORIZATION_UNAVAILABLE');
      if(revision!==undefined&&revision!==decision.revision)fail('AUTHORIZATION_CHANGED');revision=decision.revision;
    };
    return {check:async(action:AuthorizationRequest['action'],resourceId?:string,field?:string)=>{
      const request={principalId:actor.principalId,workspaceId,action,...(resourceId===undefined?{}:{resourceId}),...(field===undefined?{}:{field})};
      await authorize(request);requests.push(request);
    },recheck:async()=>{for(const request of requests)await authorize(request);}};
  }
  private expected(expected:number,actual:number){if(expected!==actual)throw new KernelError('REVISION_CONFLICT','Revision conflict',actual);}
  private async published(tx:KernelTransaction,ref:ModelRef){
    identifier(ref?.modelId);identifier(ref?.version);identifier(ref?.digest);
    const model=await tx.getModel({modelId:ref.modelId,version:ref.version}),active=await tx.getActiveModel(ref.modelId);
    if(!model||model.status!=='published'||!active||canonicalDigest(active)!==canonicalDigest(ref)||model.digest!==ref.digest)fail('MODEL_NOT_ACTIVE');
    return model.definition;
  }
  async execute(actor:Actor,input:Command):Promise<CommandResult>{
    const operationId=typeof input?.operationId==='string'?input.operationId:'';
    try{
      canonicalDigest(input);shape(input,['workspaceId','operationId','expectedRevision','kind','payload']);const command=structuredClone(input);identifier(command.operationId);revision(command.expectedRevision);
      const releasePayload=command.kind==='publishObjectRelease'?publishObjectRelease(command.payload):undefined;
      const principal={...actor},auth=this.authorization(principal,command.workspaceId);
      const actions={saveModel:'model:write',publishModel:'model:publish',activateModel:'model:publish',adoptRecognitionCandidates:'model:write',putObject:'object:write',putRelation:'relation:write',publishObjectRelease:'model:publish'} as const;
      // Adoption only enqueues a draft model change, so `model:write` is the correct authority;
      // publication remains a separate `publishModel` action requiring `model:publish`.
      if(!Object.hasOwn(actions,command.kind))fail('INVALID_COMMAND');
      const entityId=command.kind==='putObject'?command.payload.objectId:command.kind==='putRelation'?command.payload.relationId:command.kind==='adoptRecognitionCandidates'?command.payload.taskId:releasePayload?.modelId??command.payload.modelId;
      identifier(entityId);await auth.check(actions[command.kind],command.kind==='adoptRecognitionCandidates'?command.payload.modelId:entityId);
      if(command.kind==='putObject'){for(const field of Object.keys(command.payload.values??{}))await auth.check('object:write',entityId,field);}
      if(command.kind==='putRelation'){if(!Array.isArray(command.payload.participants))fail('INVALID_PARTICIPANTS');for(const p of command.payload.participants){identifier(p.objectId);await auth.check('object:read',p.objectId);}}
      const digest=canonicalDigest(command);
      if(command.kind==='adoptRecognitionCandidates'){
        // The external executor owns the cross-store write (PostgreSQL outbox → kernel saveModel
        // draft) and its operationId deduplication, so the kernel graph is never written here.
        // Without a configured executor the command is rejected: there is no legacy fallback.
        const payload=adoptionCandidates(command.payload);
        if(!this.adoptionExecutor)throw new KernelError('RECOGNITION_ADOPTION_UNAVAILABLE','Adoption executor unavailable');
        await auth.recheck();
        const {receipt}=await this.adoptionExecutor.adopt({workspaceId:command.workspaceId,principalId:principal.principalId,operationId:command.operationId,payload});
        return {state:'committed',operationId:command.operationId,receipt};
      }
      return await this.store.transaction(command.workspaceId,true,async tx=>{
        const prior=await tx.getOperation(command.operationId);
        if(prior){
          if(prior.principalId!==principal.principalId)fail('FORBIDDEN');
          if(prior.digest!==digest)fail('OPERATION_CONFLICT');
          // The original previous revision, rather than current state, defines removed fields/participants.
          // Derive this server-internal scope from immutable history; do not expose it in operation records.
          const previousRevision=prior.result.receipt.revision-1;
          if(command.kind==='putObject'&&previousRevision>0){
            const previous=await tx.getObject(entityId,previousRevision);if(!previous)fail('HISTORY_UNAVAILABLE');
            for(const field of Object.keys(previous.values)){if(!Object.hasOwn(command.payload.values,field))await auth.check('object:write',entityId,field);}
          }else if(command.kind==='putRelation'){
            const previous=previousRevision>0?await tx.getRelation(entityId,previousRevision):null;
            if(previousRevision>0&&!previous)fail('HISTORY_UNAVAILABLE');
            const objectIds=new Set([...command.payload.participants,...(previous?.participants??[])].map(p=>p.objectId));
            for(const objectId of objectIds)await auth.check('object:read',objectId);
          }
          await auth.recheck();return prior.result;
        }
        let receipt:Receipt,already:true|undefined;
        if(command.kind==='saveModel'){
          validateModel(command.payload,false);const previous=await tx.getModel({modelId:command.payload.modelId,version:command.payload.version});
          this.expected(command.expectedRevision,previous?.revision??0);if(previous?.status==='published')fail('MODEL_IMMUTABLE');
          const next={definition:command.payload,revision:(previous?.revision??0)+1,status:'draft' as const,digest:canonicalDigest(command.payload)};
          await tx.saveModel(next);receipt={kind:command.kind,entityId,revision:next.revision};
        }else if(command.kind==='publishModel'){
          shape(command.payload,['modelId','version']);identifier(command.payload.version);const previous=await tx.getModel(command.payload);this.expected(command.expectedRevision,previous?.revision??0);
          if(!previous)fail('MODEL_NOT_FOUND');validateModel(previous.definition,true);
          if(previous.status==='draft'){
            const base=readPublishBase(previous.definition);
            if(base){
              const active=await tx.getActiveModel(command.payload.modelId);
              if(active){
                const activeRecord=await tx.getModel({modelId:active.modelId,version:active.version});
                if(!activeRecord||activeRecord.status!=='published'||activeRecord.revision!==base.revision||active.version!==base.version||active.digest!==base.digest||activeRecord.digest!==base.digest)fail('PUBLISH_BASE_CONFLICT');
              }
            }
          }
          if(previous.status==='published'){receipt={kind:command.kind,entityId,revision:previous.revision};already=true;}
          else{const next={...previous,status:'published' as const,revision:previous.revision+1};await tx.saveModel(next);await tx.setActiveModel({...command.payload,digest:next.digest});receipt={kind:command.kind,entityId,revision:next.revision};}
        }else if(command.kind==='activateModel'){
          // Rollback is a pointer move, not a new model revision: the published target stays immutable.
          // `expectedRevision` pins the current active record so a concurrent publish cannot be
          // silently overwritten; the operation marker keeps a repeated request idempotent.
          shape(command.payload,['modelId','version']);identifier(command.payload.version);
          const target=await tx.getModel(command.payload);if(!target)fail('MODEL_NOT_FOUND');
          if(target.status!=='published')fail('MODEL_NOT_PUBLISHED');
          const active=await tx.getActiveModel(command.payload.modelId);if(!active)fail('MODEL_NOT_ACTIVE');
          const activeRecord=await tx.getModel({modelId:active.modelId,version:active.version});if(!activeRecord)fail('MODEL_NOT_ACTIVE');
          this.expected(command.expectedRevision,activeRecord.revision);
          await tx.setActiveModel({modelId:target.definition.modelId,version:target.definition.version,digest:target.digest});
          receipt={kind:command.kind,entityId,revision:target.revision};
        }else if(command.kind==='publishObjectRelease'){
          // One object version is published on top of the active whole-model snapshot. The source
          // draft may be far ahead of that snapshot (a normal edit changes several objects), so the
          // new revision is composed from the active publication plus only the target object's
          // projection; other unpublished edits stay in the draft and never reach the published
          // model. A merge that makes the target refer to something the active publication lacks is
          // refused by validateModel below with its specific code rather than dropping the edit.
          const payload=releasePayload!;
          const activeRef=await tx.getActiveModel(payload.modelId);if(!activeRef)fail('MODEL_NOT_ACTIVE');
          const activeRecord=await tx.getModel({modelId:activeRef.modelId,version:activeRef.version});
          if(!activeRecord||activeRecord.status!=='published'||activeRecord.digest!==activeRef.digest)fail('MODEL_NOT_ACTIVE');
          this.expected(command.expectedRevision,activeRecord.revision);
          const sourceRecord=await tx.getModel({modelId:payload.modelId,version:payload.source.version});if(!sourceRecord)fail('SOURCE_NOT_FOUND');
          if(sourceRecord.status!=='draft')fail('SOURCE_NOT_DRAFT');
          if(sourceRecord.definition.modelId!==payload.modelId||sourceRecord.revision!==payload.source.revision)fail('SOURCE_OUTDATED');
          const sourceSections=sourceRecord.definition.sections;
          if(!sourceSections||typeof sourceSections!=='object'||Array.isArray(sourceSections)||!sourceSections.source||typeof sourceSections.source!=='object'||Array.isArray(sourceSections.source))fail('SOURCE_SECTIONS_MISSING');
          if(!sourceRecord.definition.objectTypes.some(object=>object.id===payload.objectId))fail('OBJECT_NOT_FOUND');
          if(canonicalDigest(ownedObjectProjection(sourceRecord.definition,payload.objectId))===canonicalDigest(ownedObjectProjection(activeRecord.definition,payload.objectId)))fail('NO_OBJECT_CHANGES');
          const releases=activeReleaseLog(activeRecord.definition);
          if(releases.some(release=>typeof release.objectId==='string'&&release.objectId===payload.objectId&&typeof release.version==='string'&&normalizeObjectVersion(release.version)===normalizeObjectVersion(payload.version)))fail('OBJECT_VERSION_EXISTS');
          const nextVersion=await nextSnapshotVersion(tx,payload.modelId,activeRecord.definition.version,payload.source.version,releases.length);
          const nextRevision=activeRecord.revision+1,publishedAt=new Date().toISOString();
          const release:ObjectRelease={
            objectId:payload.objectId,version:payload.version,...(payload.release.objectName===undefined?{}:{objectName:payload.release.objectName}),
            ...(payload.release.objectKey===undefined?{}:{objectKey:payload.release.objectKey}),...(payload.release.note===undefined?{}:{note:payload.release.note}),
            ...(payload.release.scope===undefined?{}:{scope:payload.release.scope}),publication:'formal',simulated:false,publishedAt,
            publishedBy:principal.principalId,snapshotVersion:nextVersion,snapshotRevision:nextRevision,
            snapshotDigest:canonicalDigest(payload.release.snapshot),snapshot:payload.release.snapshot,
          };
          const merged=mergeOwnedObjectProjection(activeRecord.definition,sourceRecord.definition,payload.objectId);
          const definition=applyObjectRelease({source:merged,releases,release,nextVersion,nextRevision});
          validateModel(definition,true);
          const next={definition,revision:nextRevision,status:'published' as const,digest:objectReleaseDigest(definition)};
          await tx.saveModel(next);
          await tx.setActiveModel({modelId:definition.modelId,version:definition.version,digest:next.digest});
          receipt={kind:command.kind,entityId,revision:nextRevision};
        }else if(command.kind==='putObject'){
          const model=await this.published(tx,command.payload.model);validateObject(command.payload,model);
          const previous=await tx.getObject(entityId);if(previous?.source)fail('SOURCE_OBJECT_READ_ONLY');this.expected(command.expectedRevision,previous?.revision??0);
          // Object identifiers are workspace-scoped in the current kernel key layout. Refuse to let
          // a write under another type silently overwrite that object and change its typeId.
          if(previous&&previous.typeId!==command.payload.typeId)fail('OBJECT_TYPE_CONFLICT');
          for(const field of Object.keys(previous?.values??{})){if(!Object.hasOwn(command.payload.values,field))await auth.check('object:write',entityId,field);}
          const next={...command.payload,revision:(previous?.revision??0)+1};await tx.appendObject(next);receipt={kind:command.kind,entityId,revision:next.revision};
        }else{
          const model=await this.published(tx,command.payload.model),previous=await tx.getRelation(entityId);this.expected(command.expectedRevision,previous?.revision??0);
          const affectedObjects=new Set([...command.payload.participants,...(previous?.participants??[])].map(p=>p.objectId));
          for(const objectId of affectedObjects)await auth.check('object:read',objectId);
          const objects:ObjectRecord[]=[];for(const id of new Set(command.payload.participants.map(p=>p.objectId))){const object=await tx.getObject(id);if(object)objects.push(object);}
          const participants=validateRelation(command.payload,model,objects,await tx.listRelations());
          if(previous&&previous.typeId!==command.payload.typeId)fail('RELATION_TYPE_CONFLICT');
          const next={...command.payload,participants,revision:(previous?.revision??0)+1};await tx.appendRelation(next);receipt={kind:command.kind,entityId,revision:next.revision};
        }
        const result:Extract<CommandResult,{state:'committed'}>={state:'committed',operationId:command.operationId,receipt,...(already?{already}:{})};
        await tx.saveOperation({operationId:command.operationId,principalId:principal.principalId,digest,result});
        await auth.recheck();return result;
      });
    }catch(error){
      if(error instanceof StoreOutcomeUnknown)return {state:'unknown',operationId,reconciliationRequired:true};
      if(error instanceof KernelError){
        if(error.code==='OPERATION_CONFLICT'||error.code==='REVISION_CONFLICT')return {state:'conflict',operationId,code:error.code,...(error.actualRevision===undefined?{}:{actualRevision:error.actualRevision})};
        return {state:'rejected',operationId,code:error.code};
      }
      throw new KernelError('KERNEL_UNAVAILABLE','Semantic service unavailable');
    }
  }
  async readModel(actor:Actor,input:{workspaceId:string;key:ModelKey;revision?:number}){
    const scope=structuredClone(input),auth=this.authorization({...actor},scope.workspaceId);identifier(scope.key.modelId);identifier(scope.key.version);if(scope.revision!==undefined)revision(scope.revision);
    await auth.check('model:read',scope.key.modelId);
    return this.store.transaction(scope.workspaceId,false,async tx=>{const result=await tx.getModel(scope.key,scope.revision);await auth.recheck();return result;});
  }
  async readObject(actor:Actor,input:{workspaceId:string;objectId:string;revision?:number}){
    const scope=structuredClone(input),auth=this.authorization({...actor},scope.workspaceId);identifier(scope.objectId);if(scope.revision!==undefined)revision(scope.revision);await auth.check('object:read',scope.objectId);
    return this.store.transaction(scope.workspaceId,false,async tx=>{
      const object=await tx.getObject(scope.objectId,scope.revision);if(!object){await auth.recheck();return null;}
      const values:ObjectRecord['values']={};for(const [field,value] of Object.entries(object.values)){
        try{await auth.check('object:read',scope.objectId,field);Object.defineProperty(values,field,{value,enumerable:true,writable:true,configurable:true});}
        catch(error){if(!(error instanceof KernelError&&error.code==='FORBIDDEN'))throw error;}
      }
      await auth.recheck();const {source,...publicObject}=object;
      const publicSource=source?((({keyDigest:_private,...rest})=>({...rest,batchId:source.batchId??sourceBatchId(rest)}))(source)):undefined;
      return {...publicObject,values,...(publicSource?{source:publicSource}:{})};
    });
  }
  async readRelation(actor:Actor,input:{workspaceId:string;relationId:string;revision?:number}){
    const scope=structuredClone(input),auth=this.authorization({...actor},scope.workspaceId);identifier(scope.relationId);if(scope.revision!==undefined)revision(scope.revision);await auth.check('relation:read',scope.relationId);
    return this.store.transaction(scope.workspaceId,false,async tx=>{const result=await tx.getRelation(scope.relationId,scope.revision);if(result)for(const p of result.participants)await auth.check('object:read',p.objectId);await auth.recheck();return result;});
  }
  async readOperation(actor:Actor,input:{workspaceId:string;operationId:string}){
    const scope=structuredClone(input),principal={...actor},auth=this.authorization(principal,scope.workspaceId);identifier(scope.operationId);await auth.check('operation:read',scope.operationId);
    return this.store.transaction(scope.workspaceId,false,async tx=>{const result=await tx.getOperation(scope.operationId);if(result&&result.principalId!==principal.principalId)fail('FORBIDDEN');if(result?.result.receipt.kind==='materializeObjects')fail('MAPPING_RECONCILE_REQUIRED');await auth.recheck();return result;});
  }
}
