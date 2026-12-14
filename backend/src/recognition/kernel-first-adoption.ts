import {createHash} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import {DomainError,emptyModel,type OntologyModel} from '../ontology/domain.ts';
import {KernelError,StoreOutcomeUnknown,type AdoptRecognitionCandidatesPayload,type Authorizer,type ModelDefinition,type Receipt,type RecognitionAdoptionExecutor} from '../ontology-kernel/contracts.ts';
import {createInternalModelWriter,type InternalModelHead} from '../ontology-kernel/internal-model-writer.ts';
import {PostgresModelChangeLock,type ModelChangeLock} from '../ontology-kernel/model-change-lock.ts';
import {projectOntologyModel} from '../ontology-kernel/model-projection.ts';
import {canonicalDigest,identifier} from '../ontology-kernel/validation.ts';
import {OntologyRepository} from '../ontology/repository.ts';
import {fingerprint} from './domain.ts';
import {RecognitionRepository} from './repository.ts';
import type {
  CommittedInternalOperation,
  KernelAdoptionReceipt,
  KernelInternalWriterPort,
  RecognitionAdoptionPlan,
  RecognitionAdoptionReadStore,
  RecognitionAdoptionWriteStore,
} from './kernel-adoption-contracts.ts';

/**
 * Phase 5 Slice 2B: kernel-first recognition adoption.
 *
 * Order of operations:
 * 1. resolve an already-applied PostgreSQL receipt (fast idempotent replay);
 * 2. resolve a kernel `saveModel` operation this adoption already committed (PG applied failed);
 * 3. check the reviewed active revision and the current kernel head (read-only);
 * 4. read task/candidates/sources from PostgreSQL read-only and compute the next model;
 * 5. re-read the head and require it to equal the planning baseline;
 * 6. commit one `auto-*` draft through `InternalModelWriter` (kernel owns CAS + operation marker);
 * 7. only after `committed`, write the immutable adoption receipt and advance the task in PostgreSQL.
 *
 * It never writes the PostgreSQL model snapshot or `model_sync_intents`, never flushes the outbox and
 * never publishes. PostgreSQL keeps the business receipt (operationId, kernel version/revision/digest
 * and receipt); the kernel remains the only model authority.
 *
 * The channel is selected by server-side environment only. Browser input cannot choose it.
 *
 * ADR 0024 retires the workspace model: the legacy `RecognitionKernelAdoption` projects the
 * PostgreSQL workbench model into `modelId===workspaceId`, which no longer exists (and would adopt
 * into the wrong model even if it did). `kernel-first` is therefore the default; `legacy` remains an
 * explicit rollback switch for deployments that still run a workspace-level model.
 */
export const RECOGNITION_ADOPTION_CHANNEL_ENV='METAONTOOS_RECOGNITION_ADOPTION_CHANNEL';
export type RecognitionAdoptionChannel='legacy'|'kernel-first';

/**
 * Server-owned feature flag.
 *
 * Absent/empty selects `kernel-first` (ADR 0024 type models). `legacy` must be explicit and keeps the
 * old PostgreSQL outbox channel; no production environment change is implied by this default.
 */
export function recognitionAdoptionChannel(environment:NodeJS.ProcessEnv=process.env):RecognitionAdoptionChannel{
  const value=environment[RECOGNITION_ADOPTION_CHANNEL_ENV];
  if(value===undefined||value==='')return 'kernel-first';
  if(value==='legacy'||value==='kernel-first')return value;
  throw new Error('Private recognition adoption channel configuration invalid.');
}

/** Deterministic, URL-safe version for a new internal draft started from an active published head. */
export function kernelAdoptionDraftVersion(operationId:string):string{
  return 'auto-kf-'+createHash('sha256').update(operationId).digest('hex').slice(0,24);
}

/**
 * Server-trusted authorizer for the internal writer. The adoption command already passed host
 * authentication, `model:write` authorization and the post-execution recheck; this gate only proves
 * the writer is acting for that same principal and cannot be reached with a browser-supplied actor.
 */
function internalWriterAuthorizer(principalId:string):Authorizer{
  return async request=>{
    if(request.principalId!==principalId||!['model:read','model:write'].includes(request.action))throw new KernelError('FORBIDDEN','Internal writer identity mismatch');
    return {revision:'internal'};
  };
}

/**
 * Re-project the adopted workbench model while preserving every unedited `sections` partition.
 * `sections.source`/`sections.snapshot` come from the new projection; other partitions are carried
 * over verbatim from the head definition so an internal write cannot silently drop them.
 */
export function projectAdoptionDefinition(input:{model:OntologyModel;modelId:string;version:string;base:ModelDefinition;workspaceRevision:number;adoptedAt:string}):ModelDefinition{
  // ADR 0024: the adopted draft belongs to the target object type, not to the workspace container.
  const projected=projectOntologyModel(input.model,{modelId:input.modelId,version:input.version},{revision:input.workspaceRevision,updatedAt:input.adoptedAt});
  const extra=Object.fromEntries(Object.entries(input.base.sections??{}).filter(([key])=>key!=='source'&&key!=='snapshot'));
  return Object.keys(extra).length?{...projected,sections:{...extra,...projected.sections}}:projected;
}

/**
 * Planning-only empty base for adopting a new object candidate as its own type model.
 *
 * ADR 0024 has no workspace library model: a new object type does not exist in the kernel until
 * the reviewed candidate is adopted. The base is never persisted; only the projected definition
 * from the adoption plan is written. A conventional model id is deliberately absent, so callers
 * cannot use this path to append a second object type to an existing type model.
 */
export function syntheticNewTypeHead(modelId:string):InternalModelHead{
  const definition:ModelDefinition={modelId,version:'0.0',objectTypes:[],relationTypes:[],sections:{source:emptyModel()}};
  return {source:'active-published',modelId,version:'0.0',revision:0,digest:canonicalDigest(definition),definition};
}

/** Stable command-level codes from the legacy executor: they become kernel `rejected` results. */
const stableDomainCodes=new Set([
  'CANDIDATE_NOT_FOUND','INVALID_CANDIDATE','TASK_STATE','OPERATION_CONFLICT','MODEL_DEFINITION_INVALID',
  'LINK_INVALID','LINK_TYPE_MISMATCH','LINK_TYPE_UNSUPPORTED','LINK_REQUIRED_MAPPING','LINK_BINDING_CONFLICT',
  'LINK_SOURCE_UNAVAILABLE','LINK_SOURCE_CHANGED','LINK_IDENTITY_INVALID','LINK_REQUIRED_VALUE','LINK_DEPENDENCY_REVIEW',
  'SOURCE_REGISTRATION_REQUIRED','ENGINE_RESULT_INVALID','CANDIDATE_CONFLICT','REVIEW_CHANGED',
]);

type ProductionDeps={
  ontology?:OntologyRepository;
  writer?:(principalId:string)=>KernelInternalWriterPort;
  reader?:RecognitionAdoptionReadStore;
  records?:RecognitionAdoptionWriteStore;
  lock?:ModelChangeLock;
};

/** Adapts the repository methods to the executor ports; both stay workspace-scoped server-side. */
class RepositoryAdoptionStore implements RecognitionAdoptionReadStore,RecognitionAdoptionWriteStore{
  constructor(private readonly repository:RecognitionRepository){}
  findApplied(input:{taskId:string;operationId:string}){return this.repository.findKernelAdoption(input);}
  plan(input:{operationId:string;payload:AdoptRecognitionCandidatesPayload;base:InternalModelHead}){return this.repository.planKernelAdoption(input);}
  recover(input:{operationId:string;payload:AdoptRecognitionCandidatesPayload;committed:CommittedInternalOperation}){return this.repository.recoverKernelAdoption(input);}
  recordApplied(input:{operationId:string;payloadHash:string;plan:RecognitionAdoptionPlan;kernel:KernelAdoptionReceipt}){return this.repository.recordKernelAdoption(input);}
}

export class KernelFirstRecognitionAdoption implements RecognitionAdoptionExecutor{
  private readonly ontology:OntologyRepository;private readonly ownsOntology:boolean;
  private readonly writer:(principalId:string)=>KernelInternalWriterPort;
  private readonly reader:RecognitionAdoptionReadStore;private readonly records:RecognitionAdoptionWriteStore;
  private readonly lock:ModelChangeLock;private readonly ownsLock:boolean;
  constructor(private readonly config:RuntimeConfig,deps:ProductionDeps={}){
    this.ontology=deps.ontology??new OntologyRepository(config);
    this.ownsOntology=deps.ontology===undefined;
    const store=deps.reader&&deps.records?null:new RepositoryAdoptionStore(new RecognitionRepository(this.ontology));
    this.reader=deps.reader??store!;
    this.records=deps.records??store!;
    // A dedicated PostgreSQL session, not the recognition read/write pool: the lock is held while
    // planning transactions open, and sharing one pool would let lock holders starve themselves.
    this.lock=deps.lock??new PostgresModelChangeLock(config);
    this.ownsLock=deps.lock===undefined;
    this.writer=deps.writer??(principalId=>{
      if(!config.ontologyKernel)throw new KernelError('MODEL_NOT_ACTIVE','Semantic kernel is not configured');
      return createInternalModelWriter(config,internalWriterAuthorizer(principalId),{principalId});
    });
  }

  async adopt(input:{workspaceId:string;principalId:string;operationId:string;payload:AdoptRecognitionCandidatesPayload}):Promise<{receipt:Receipt}>{
    const payload=structuredClone(input.payload);
    identifier(input.workspaceId);identifier(input.principalId);identifier(input.operationId);
    if(!payload||typeof payload!=='object')throw new KernelError('INVALID_CANDIDATE','Adoption payload is invalid');
    // `payload.modelId` is the target object type id; the workspace stays the server-owned scope and
    // the two are different identities under ADR 0024.
    if(input.workspaceId!==this.config.workspaceId)throw new KernelError('MODEL_NOT_ACTIVE','Workspace has no active model');
    identifier(payload.modelId);
    const writer=this.writer(input.principalId),payloadHash=fingerprint({taskId:payload.taskId,candidates:payload.candidates});
    try{
      const prior=await this.reader.findApplied({taskId:payload.taskId,operationId:input.operationId});
      if(prior){
        if(prior.payloadHash!==payloadHash)throw new KernelError('OPERATION_CONFLICT','Operation id was used for different candidates');
        return {receipt:prior.receipt};
      }
      // The kernel may already hold this operation from a previous attempt whose PostgreSQL receipt
      // write failed. Read it back instead of recomputing (which would double-apply) or re-writing.
      const committed=await writer.committedOperation({workspaceId:input.workspaceId,operationId:input.operationId,modelId:payload.modelId,principalId:input.principalId});
      if(committed){
        let recovered:RecognitionAdoptionPlan;
        try{recovered=await this.reader.recover({operationId:input.operationId,payload,committed});}
        catch(error){
          if(error instanceof KernelError)throw error;
          // The kernel write exists, so a local reconstruction failure is an unknown outcome, never a rejection.
          throw new StoreOutcomeUnknown();
        }
        return this.recordApplied(input.operationId,recovered,{version:committed.version,revision:committed.revision,digest:committed.digest,receipt:committed.receipt});
      }
      // Serialize the whole read-modify-write per workspace/model. Without this, two adoptions that
      // start from the active published head choose two `auto-kf-*` versions and both pass the
      // `(modelId, version)` CAS at revision 0, producing two drafts (`INTERNAL_DRAFT_AMBIGUOUS`).
      // PostgreSQL advisory locks coordinate processes; the kernel still owns every model revision.
      return await this.lock.run({workspaceId:input.workspaceId,modelId:payload.modelId},async()=>{
        // A duplicate of this operation may have completed while we waited for the lock.
        const waited=await this.reader.findApplied({taskId:payload.taskId,operationId:input.operationId});
        if(waited){
          if(waited.payloadHash!==payloadHash)throw new KernelError('OPERATION_CONFLICT','Operation id was used for different candidates');
          return {receipt:waited.receipt};
        }
        const scope={workspaceId:input.workspaceId,modelId:payload.modelId};
        // A reviewed active revision must not have moved. ADR 0024 also allows one explicit path
        // for a brand-new object type: there is no active model yet, the command pins revision 0,
        // and only one object candidate may be adopted under its own id. Other "create" targets
        // must never append a second object type to an existing type version.
        const active=await writer.active(scope);
        let creatingNewType=false;
        let head:InternalModelHead;
        if(active){
          if(active.modelId!==payload.modelId)throw new KernelError('MODEL_NOT_ACTIVE','Workspace has no active model');
          if(active.revision!==payload.expectedModelRevision)throw new KernelError('REVISION_CONFLICT','Active model revision changed',active.revision);
          head=await writer.head(scope);
          if(head.modelId!==payload.modelId)throw new KernelError('MODEL_NOT_ACTIVE','Workspace has no active model');
        }else{
          if(payload.expectedModelRevision!==0)throw new KernelError('MODEL_NOT_ACTIVE','Workspace has no active model');
          let existing:InternalModelHead|null=null;
          try{existing=await writer.head(scope);}catch(error){if(!(error instanceof KernelError&&error.code==='MODEL_HEAD_UNAVAILABLE'))throw error;}
          if(existing)throw new KernelError('MODEL_NOT_ACTIVE',existing.source==='internal-draft'?'A pending draft already exists for the new object type':'Workspace has no active model');
          head=syntheticNewTypeHead(payload.modelId);
          creatingNewType=true;
        }
        // Read-only plan: task/candidates/sources plus the pure adoption/link validators. Nothing is written.
        const plan=await this.reader.plan({operationId:input.operationId,payload,base:head});
        if(creatingNewType){
          const adopted=payload.candidates.filter(decision=>decision.decision==='adopt');
          if(adopted.length!==1||adopted[0]?.mode==='link-existing'||plan.adopted.length!==1||plan.adopted[0]?.kind!=='object'||plan.adopted[0]?.id!==payload.modelId)
            throw new KernelError('NEW_TYPE_REQUIRES_SINGLE_OBJECT','A new object type must be adopted as the single create-mode object candidate under its own id');
          // A concurrent writer could have created a draft or published the type while planning.
          const appearedActive=await writer.active(scope);
          if(appearedActive)throw new KernelError('REVISION_CONFLICT','A model appeared while planning the new object type',appearedActive.revision);
          let appearedDraft:InternalModelHead|null=null;
          try{appearedDraft=await writer.head(scope);}catch(error){if(!(error instanceof KernelError&&error.code==='MODEL_HEAD_UNAVAILABLE'))throw error;}
          if(appearedDraft)throw new KernelError('REVISION_CONFLICT','A draft appeared while planning the new object type',appearedDraft.revision);
        }else{
          // A concurrent internal write or publish invalidates the baseline the plan was computed from.
          const verified=await writer.head(scope);
          if(verified.source!==head.source||verified.version!==head.version||verified.revision!==head.revision||verified.digest!==head.digest)throw new KernelError('REVISION_CONFLICT','Model head changed while planning the adoption',verified.revision);
        }
        const version=!creatingNewType&&head.source==='internal-draft'?head.version:kernelAdoptionDraftVersion(input.operationId);
        const expectedRevision=!creatingNewType&&head.source==='internal-draft'?head.revision:0;
        const definition=projectAdoptionDefinition({model:plan.model,modelId:payload.modelId,version,base:head.definition,workspaceRevision:plan.workspaceRevision,adoptedAt:plan.adoptedAt});
        const canonical=definition.objectTypes.length===1&&definition.objectTypes[0]?.id===payload.modelId;
        if(creatingNewType&&!canonical)throw new KernelError('NEW_TYPE_REQUIRES_SINGLE_OBJECT','The new object type draft must contain exactly the adopted candidate type');
        if(!creatingNewType&&head.definition.objectTypes.some(type=>type.id===payload.modelId)&&!canonical)
          throw new KernelError('NEW_OBJECT_REQUIRES_OWN_TYPE','An object candidate cannot be added to an existing object type version; adopt it as its own new object type or link it to an existing object');
        const result=await writer.saveInternalDraft({workspaceId:input.workspaceId,modelId:payload.modelId,operationId:input.operationId,expectedRevision,definition});
        if(result.state==='conflict')throw new KernelError(result.code,'Kernel model revision changed',result.actualRevision);
        if(result.state==='rejected')throw new KernelError(result.code,'Kernel rejected the internal draft');
        if(result.state==='unknown')throw new StoreOutcomeUnknown();
        return await this.recordApplied(input.operationId,plan,{version:result.version,revision:result.revision,digest:result.digest,receipt:{kind:'adoptRecognitionCandidates',entityId:payload.taskId,revision:result.revision}});
      });
    }catch(error){
      // Known adoption rejections travel as kernel rejections (stable command codes), not HTTP failures.
      if(error instanceof DomainError&&stableDomainCodes.has(error.code))throw new KernelError(error.code,error.message);
      throw error;
    }
  }

  /**
   * PostgreSQL bookkeeping happens strictly after kernel commit. Any failure here must not be
   * reported as a rejection: the command outcome is unknown and the same operationId can reconcile
   * from the kernel operation marker without a second write.
   */
  private async recordApplied(operationId:string,plan:RecognitionAdoptionPlan,kernel:KernelAdoptionReceipt):Promise<{receipt:Receipt}>{
    try{
      return await this.records.recordApplied({operationId,payloadHash:plan.payloadHash,plan,kernel});
    }catch(error){
      if(error instanceof StoreOutcomeUnknown)throw error;
      throw new StoreOutcomeUnknown();
    }
  }

  /** Closes the dedicated system repository and lock client; injected dependencies stay owned by the caller. */
  async close():Promise<void>{if(this.ownsOntology)await this.ontology.close();if(this.ownsLock)await this.lock.close?.();}
}
