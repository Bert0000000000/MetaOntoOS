import {createHash} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import {DomainError,type OntologyModel} from '../ontology/domain.ts';
import {KernelError,StoreOutcomeUnknown,type Authorizer,type ModelDefinition,type Receipt} from '../ontology-kernel/contracts.ts';
import {createInternalModelWriter} from '../ontology-kernel/internal-model-writer.ts';
import {PostgresModelChangeLock,type ModelChangeLock} from '../ontology-kernel/model-change-lock.ts';
import {projectOntologyModel} from '../ontology-kernel/model-projection.ts';
import {identifier} from '../ontology-kernel/validation.ts';
import {OntologyRepository} from '../ontology/repository.ts';
import {fingerprint} from '../recognition/domain.ts';
import {ParsedFileRegistrationRepository,registrationInput} from './registration.ts';
import type {
  KernelRegistrationPlan,
  RegistrationKernelReceipt,
  RegistrationReadStore,
  RegistrationWriteStore,
  RegistrationWriterPort,
} from './registration-contracts.ts';
import type {ParsedFilesRegistration,RegisterParsedFilesInput} from '../../../frontend/packages/workbench/src/contracts/data.ts';

/**
 * Phase 5 Slice 3B: kernel-first data-source registration.
 *
 * Order of operations:
 * 1. resolve an already-applied PostgreSQL registration receipt (fast idempotent replay);
 * 2. resolve a kernel `saveModel` operation this registration already committed (PG applied failed);
 * 3. take the workspace/model advisory lock, then read the kernel head (unique `auto-*` draft first,
 *    else active published);
 * 4. compare the caller's reviewed kernel revision + digest with that head (CAS);
 * 5. read task/files/datasets read-only and run the existing registration validations;
 * 6. compute `ensureRegisteredFileSources` and re-read the head to prove the baseline did not move;
 * 7. commit one `auto-*` draft through `InternalModelWriter` (kernel owns CAS + operation marker);
 * 8. only after `committed`, append the registration receipt and advance the task in PostgreSQL.
 *
 * It never writes the PostgreSQL model snapshot, never writes `model_sync_intents`, never flushes the
 * outbox and never publishes. PostgreSQL keeps only the business receipt (request id, kernel
 * version/revision/digest/receipt); the kernel remains the only model authority.
 *
 * The channel is selected by server-side environment only. Browser input cannot choose it; the
 * default is `legacy`, where `ParsedFileRegistrationRepository.register` is used unchanged.
 */
export const DATA_REGISTRATION_CHANNEL_ENV='METAONTOOS_DATA_REGISTRATION_CHANNEL';
export type DataRegistrationChannel='legacy'|'kernel-first';

/** The writer acts as a server-owned system principal so operation-marker recovery is repeatable. */
export const INTERNAL_REGISTRATION_PRINCIPAL='system:data-registration';

/**
 * Server-owned feature flag. ADR 0024 retires the workspace-wide model, so the kernel-first channel
 * is the default; the legacy synchronous PG channel must be selected explicitly for old deployments.
 */
export function dataRegistrationChannel(environment:NodeJS.ProcessEnv=process.env):DataRegistrationChannel{
  const value=environment[DATA_REGISTRATION_CHANNEL_ENV];
  if(value===undefined||value==='')return 'kernel-first';
  if(value==='legacy'||value==='kernel-first')return value;
  throw new Error('Private data registration channel configuration invalid.');
}

/**
 * Stable server-owned kernel operation id. The browser's `requestId` is only an idempotency input;
 * the command id is derived from workspace + task + request so a retry can never mint a new key.
 */
export function registrationOperationId(input:{workspaceId:string;modelId?:string;taskId:string;requestId:string}):string{
 return 'reg-'+createHash('sha256').update(`metaontoos:data-registration\0${input.workspaceId}\0${input.modelId??''}\0${input.taskId}\0${input.requestId}`).digest('hex').slice(0,40);
}

/** Deterministic, URL-safe version for a new internal draft started from an active published head. */
export function registrationDraftVersion(operationId:string):string{
  return 'auto-reg-'+createHash('sha256').update(operationId).digest('hex').slice(0,24);
}

/**
 * Server-trusted authorizer for the internal writer. The registration request already passed host
 * authentication, `model:write` + full data access and the PostgreSQL plan/record transactions; this
 * gate only proves the writer is the fixed internal principal and cannot be reached from a browser.
 */
function internalWriterAuthorizer():Authorizer{
  return async request=>{
    if(request.principalId!==INTERNAL_REGISTRATION_PRINCIPAL||!['model:read','model:write'].includes(request.action))throw new KernelError('FORBIDDEN','Internal writer identity mismatch');
    return {revision:'internal'};
  };
}

/**
 * Re-project the registered workbench model while preserving every unedited `sections` partition.
 * `sections.source`/`sections.snapshot` come from the new projection; other partitions are carried
 * over verbatim from the head definition so an internal write cannot silently drop them.
 */
export function projectRegistrationDefinition(input:{model:OntologyModel;modelId:string;version:string;base:ModelDefinition;workspaceRevision:number;registeredAt:string}):ModelDefinition{
 const projected=projectOntologyModel(input.model,{modelId:input.modelId,version:input.version},{revision:input.workspaceRevision,updatedAt:input.registeredAt});
  const extra=Object.fromEntries(Object.entries(input.base.sections??{}).filter(([key])=>key!=='source'&&key!=='snapshot'));
  return Object.keys(extra).length?{...projected,sections:{...extra,...projected.sections}}:projected;
}

/**
 * Map kernel/store failures onto the HTTP domain contract. `StoreOutcomeUnknown` is deliberately a
 * 503: the UI must keep the original request and replay the same `requestId` to reconcile the kernel
 * operation marker, never treat the registration as failed or create a new key.
 */
function registrationFailure(error:unknown):Error{
  if(error instanceof DomainError)return error;
  if(error instanceof StoreOutcomeUnknown)return new DomainError('登记结果未知；请使用同一登记请求重试，以核对内核回执。',503,'REGISTRATION_RESULT_UNKNOWN');
  if(error instanceof KernelError){
    const unavailable=['MODEL_HEAD_UNAVAILABLE','KERNEL_NOT_CONFIGURED','KERNEL_NOT_AVAILABLE','AUTHORIZATION_UNAVAILABLE'].includes(error.code)||error.code.startsWith('STORE_');
    const invalid=['INVALID_REQUEST','INVALID_IDENTIFIER','INVALID_SHAPE','UNKNOWN_FIELD','INVALID_REVISION','INVALID_DEFINITION','INTERNAL_DRAFT_REQUIRED','INVALID_WORKSPACE_MODEL'].includes(error.code);
    const status=error.code==='FORBIDDEN'?403:unavailable?503:invalid?422:409;
    return new DomainError(error.code==='REVISION_CONFLICT'?'模型修订已变化，请重新读取。':error.code==='OPERATION_CONFLICT'?'同一登记请求已用于不同内容。':'内核拒绝了本次登记。',status,error.code);
  }
  return error instanceof Error?error:new Error('登记失败。');
}

function kernelRejection(code:string):DomainError{
  const status=['REVISION_CONFLICT','OPERATION_CONFLICT','MODEL_IMMUTABLE'].includes(code)?409:422;
  const message=code==='REVISION_CONFLICT'?'模型修订已变化，请重新读取。':code==='OPERATION_CONFLICT'?'同一登记操作已用于不同内容。':'内核拒绝了本次登记。';
  return new DomainError(message,status,code);
}

type ProductionDeps={
  ontology?:OntologyRepository;
  writer?:RegistrationWriterPort;
  reader?:RegistrationReadStore;
  records?:RegistrationWriteStore;
  lock?:ModelChangeLock;
};

/** Adapts the existing registration repository to the executor ports; both stay workspace-scoped. */
class RepositoryRegistrationStore implements RegistrationReadStore,RegistrationWriteStore{
  constructor(private readonly repository:ParsedFileRegistrationRepository){}
  findApplied(input:{taskId:string;operationId:string}){return this.repository.findKernelRegistration(input);}
  plan(input:{operationId:string;request:RegisterParsedFilesInput;base:import('../ontology-kernel/internal-model-writer.ts').InternalModelHead}){return this.repository.planKernelRegistration(input);}
  recover(input:{operationId:string;request:RegisterParsedFilesInput;committed:import('../ontology-kernel/internal-model-writer.ts').InternalCommittedOperation}){return this.repository.recoverKernelRegistration(input);}
  recordApplied(input:{operationId:string;inputHash:string;plan:KernelRegistrationPlan;kernel:RegistrationKernelReceipt}){return this.repository.recordKernelRegistration(input);}
}

export class KernelFirstParsedFileRegistration{
  private readonly writer:RegistrationWriterPort;
  private readonly reader:RegistrationReadStore;private readonly records:RegistrationWriteStore;
  private readonly lock:ModelChangeLock;private readonly ownsLock:boolean;
  private readonly ontology:OntologyRepository;private readonly ownsOntology:boolean;
  constructor(private readonly config:RuntimeConfig,deps:ProductionDeps={}){
    const ontology=deps.ontology??new OntologyRepository(config);
    this.ontology=ontology;this.ownsOntology=deps.ontology===undefined;
    const store=deps.reader&&deps.records?null:new RepositoryRegistrationStore(new ParsedFileRegistrationRepository(ontology));
    this.reader=deps.reader??store!;
    this.records=deps.records??store!;
    this.writer=deps.writer??(()=>{
      if(!config.ontologyKernel)throw new KernelError('KERNEL_NOT_CONFIGURED','Semantic kernel is not configured');
      return createInternalModelWriter(config,internalWriterAuthorizer(),{principalId:INTERNAL_REGISTRATION_PRINCIPAL});
    })();
    // A dedicated PostgreSQL session, separate from the ontology read/write pool: the lock is held
    // while plan/record transactions open on that pool.
    this.lock=deps.lock??new PostgresModelChangeLock(config);
    this.ownsLock=deps.lock===undefined;
  }

  async register(value:unknown):Promise<ParsedFilesRegistration>{
    const input=registrationInput(value),workspaceId=this.config.workspaceId;
    identifier(workspaceId);
    // ADR 0024: a file registration targets one object type. The type id names the kernel model;
    // without it the legacy workspace model is used (and normally fails closed after retirement).
    const modelId=input.typeId??workspaceId;
    identifier(modelId);
    // The reviewed digest is mandatory on this channel: the kernel CAS must bind both revision and
    // content, and a bare revision could silently apply to a different model.
    if(input.modelDigest===undefined)throw new DomainError('内核优先登记必须携带模型摘要，请重新读取登记上下文。',422,'MODEL_DIGEST_REQUIRED');
    const operationId=registrationOperationId({workspaceId,modelId,taskId:input.taskId,requestId:input.requestId}),inputHash=fingerprint(input);
    try{
      const prior=await this.reader.findApplied({taskId:input.taskId,operationId:input.requestId});
      if(prior){
        if(prior.inputHash!==inputHash)throw new DomainError('同一登记请求标识不能用于不同内容。',409,'IDEMPOTENCY_CONFLICT');
        return prior.result;
      }
      // The kernel may already hold this operation from an attempt whose PostgreSQL write failed.
      // Read it back instead of recomputing (which could double-apply) or re-writing.
      const committed=await this.writer.committedOperation({workspaceId,operationId,modelId,principalId:INTERNAL_REGISTRATION_PRINCIPAL});
      if(committed){
        const plan=await this.reader.recover({operationId:input.requestId,request:input,committed});
        return (await this.recordApplied(input,plan,{version:committed.version,revision:committed.revision,digest:committed.digest,receipt:committed.receipt})).result;
      }
      // Serialize the read-modify-write per workspace/model so two registrations starting from the
      // active published head append to one `auto-*` draft instead of creating two versions.
      return await this.lock.run({workspaceId,modelId},async()=>{
        const waited=await this.reader.findApplied({taskId:input.taskId,operationId:input.requestId});
        if(waited){
          if(waited.inputHash!==inputHash)throw new DomainError('同一登记请求标识不能用于不同内容。',409,'IDEMPOTENCY_CONFLICT');
          return waited.result;
        }
        const head=await this.writer.head({workspaceId,modelId});
        if(head.revision!==input.modelRevision)throw new DomainError('模型修订已变化，请重新读取。',409,'REVISION_CONFLICT');
        if(head.digest!==input.modelDigest)throw new DomainError('模型摘要已变化，请重新读取。',409,'MODEL_DIGEST_CONFLICT');
        // Read-only plan: task/files/datasets plus the existing row/sha/sheet/source validations.
        const plan=await this.reader.plan({operationId:input.requestId,request:input,base:head});
        // A concurrent internal write or publish invalidates the baseline the plan was computed from.
        const verified=await this.writer.head({workspaceId,modelId});
        if(verified.source!==head.source||verified.version!==head.version||verified.revision!==head.revision||verified.digest!==head.digest)throw new DomainError('模型 head 在登记期间已变化，请重新读取。',409,'REVISION_CONFLICT');
        if(!plan.modelChanged){
          // Document-only or already-registered sources: no kernel draft and no second revision.
          return (await this.recordApplied(input,plan,{version:head.version,revision:head.revision,digest:head.digest})).result;
        }
        const version=head.source==='internal-draft'?head.version:registrationDraftVersion(operationId);
        const expectedRevision=head.source==='internal-draft'?head.revision:0;
        const definition=projectRegistrationDefinition({model:plan.model,modelId,version,base:head.definition,workspaceRevision:plan.workspaceRevision,registeredAt:plan.registeredAt});
        const result=await this.writer.saveInternalDraft({workspaceId,modelId,operationId,expectedRevision,definition});
        if(result.state==='conflict')throw kernelRejection(result.code);
        if(result.state==='rejected')throw kernelRejection(result.code);
        if(result.state==='unknown')throw new StoreOutcomeUnknown();
        return (await this.recordApplied(input,plan,{version:result.version,revision:result.revision,digest:result.digest,receipt:result.receipt})).result;
      });
    }catch(error){
      throw registrationFailure(error);
    }
  }

  /**
   * PostgreSQL bookkeeping happens strictly after the kernel commit. Any failure here is an unknown
   * outcome: the same request id replays through the kernel operation marker without a second write.
   */
  private async recordApplied(input:RegisterParsedFilesInput,plan:KernelRegistrationPlan,kernel:RegistrationKernelReceipt):Promise<{result:ParsedFilesRegistration}>{
    try{
      return await this.records.recordApplied({operationId:input.requestId,inputHash:plan.inputHash,plan,kernel});
    }catch(error){
      if(error instanceof DomainError||error instanceof StoreOutcomeUnknown)throw error;
      throw new StoreOutcomeUnknown();
    }
  }

  async close():Promise<void>{if(this.ownsOntology)await this.ontology.close();if(this.ownsLock)await this.lock.close?.();}
}
