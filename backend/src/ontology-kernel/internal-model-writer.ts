import type {RuntimeConfig} from '../config.ts';
import {INTERNAL_DRAFT_PREFIX,INTERNAL_DRAFT_SCAN_LIMIT,INTERNAL_DRAFT_SCAN_PAGE_SIZE,isPromotedInternalDraft} from '../ontology/write-model-channel.ts';
import {KernelError,type Actor,type Authorizer,type KernelStore,type KernelTransaction,type ModelDefinition,type ModelRecord,type Receipt} from './contracts.ts';
import {Neo4jKernelStore} from './neo4j/store.ts';
import {OntologyKernelService} from './service.ts';
import {canonicalDigest,fail,identifier,revision,shape,validateModel} from './validation.ts';

/**
 * Slice 2A: kernel-first internal model-change writer.
 *
 * This is deliberately a narrow base abstraction, not a migration of recognition adoption or data
 * registration. It only writes an `auto-*` draft through the kernel `saveModel` command, so the
 * kernel transaction owns validation, `expectedRevision` CAS, revision append and `operationId`
 * idempotency. It never writes PostgreSQL, never writes `model_sync_intents`, and never publishes.
 *
 * The actor and authorizer are supplied by trusted server code. Nothing in this module is reachable
 * from a browser request; callers must not pass request-controlled principals or authorizers.
 */
export const INTERNAL_MODEL_WRITER_PRINCIPAL='system:internal-model-writer';

export type InternalModelHead={
  source:'internal-draft'|'active-published';
  modelId:string;
  version:string;
  revision:number;
  digest:string;
  definition:ModelDefinition;
};

export type InternalDraftInput={
  workspaceId:string;
  modelId:string;
  operationId:string;
  expectedRevision:number;
  definition:ModelDefinition;
};

export type InternalDraftResult=
  |{state:'committed';operationId:string;modelId:string;version:string;revision:number;digest:string;expectedRevision:number;receipt:Receipt}
  |{state:'conflict';operationId:string;modelId:string;version:string;digest:string;expectedRevision:number;code:string;actualRevision?:number}
  |{state:'rejected';operationId:string;modelId:string;version?:string;digest?:string;expectedRevision?:number;code:string}
  |{state:'unknown';operationId:string;modelId:string;version:string;digest:string;expectedRevision:number;reconciliationRequired:true};

/** Published active pointer plus the immutable revision it names. */
export type InternalActiveModel={modelId:string;version:string;revision:number;digest:string};

/**
 * A `saveModel` operation marker written by this writer under the caller's operationId. The exact
 * revision is read from kernel history (not recomputed), so a caller that lost its PostgreSQL write
 * after a successful commit can recover version/revision/digest/definition without a second write.
 */
export type InternalCommittedOperation={
  operationId:string;principalId:string;receipt:Receipt;commandDigest:string;
  version:string;revision:number;digest:string;definition:ModelDefinition;
};

function unsafeOperationId(input:unknown):string{
  return input&&typeof input==='object'&&typeof (input as {operationId?:unknown}).operationId==='string'?(input as {operationId:string}).operationId:'';
}
function unsafeModelId(input:unknown):string{
  return input&&typeof input==='object'&&typeof (input as {modelId?:unknown}).modelId==='string'?(input as {modelId:string}).modelId:'';
}

export class InternalModelWriter{
  private readonly kernel:OntologyKernelService;
  constructor(private readonly store:KernelStore,private readonly authorizer:Authorizer,private readonly actor:Actor={principalId:INTERNAL_MODEL_WRITER_PRINCIPAL}){
    this.kernel=new OntologyKernelService(store,authorizer);
  }

  /**
   * Read-only head resolution scoped to one workspace and one model.
   *
   * `modelId` is the model identity inside `workspaceId`; since ADR 0024 it is normally an object type
   * id and need not equal the workspace id. The head is the unique internal draft for that model when
   * one exists, otherwise that model's active published model. More than one internal draft is an
   * explicit ambiguity, not a reason to pick the newest; no draft and no active pointer is an
   * explicit absence, never a PG fallback.
   */
  async head(input:{workspaceId:string;modelId:string}):Promise<InternalModelHead>{
    const scope=structuredClone(input);
    shape(scope,['workspaceId','modelId']);
    identifier(scope.workspaceId);identifier(scope.modelId);
    await this.authorizeRead(scope.workspaceId,scope.modelId);
    const head=await this.store.transaction(scope.workspaceId,false,async tx=>this.resolveHead(tx,scope.modelId));
    await this.authorizeRead(scope.workspaceId,scope.modelId);
    return head;
  }

  /**
   * Write one immutable kernel draft revision. The caller owns the business intent and supplies the
   * stable operationId; the kernel owns validation, CAS and the operation marker. A replay with the
   * same operationId and identical command returns the original receipt.
   */
  async saveInternalDraft(input:InternalDraftInput):Promise<InternalDraftResult>{
    const operationId=unsafeOperationId(input),modelId=unsafeModelId(input);
    let definition:ModelDefinition;
    try{
      shape(input,['workspaceId','modelId','operationId','expectedRevision','definition']);
      identifier(input.workspaceId);identifier(input.modelId);identifier(input.operationId);revision(input.expectedRevision);
      definition=structuredClone(input.definition);
      // Validate before the kernel call so a malformed definition is rejected without opening a
      // transaction. The kernel validates again inside its own transaction.
      validateModel(definition,false);
      if(definition.modelId!==input.modelId)fail('INVALID_DEFINITION');
      if(!definition.version.startsWith(INTERNAL_DRAFT_PREFIX))fail('INTERNAL_DRAFT_REQUIRED');
      canonicalDigest(definition);
    }catch(error){
      return {state:'rejected',operationId,modelId,code:error instanceof KernelError?error.code:'INVALID_REQUEST'};
    }
    const digest=canonicalDigest(definition);
    const result=await this.kernel.execute(this.actor,{
      workspaceId:input.workspaceId,
      operationId:input.operationId,
      expectedRevision:input.expectedRevision,
      kind:'saveModel',
      payload:definition,
    });
    if(result.state==='committed')return {state:'committed',operationId:result.operationId,modelId:input.modelId,version:definition.version,revision:result.receipt.revision,digest,expectedRevision:input.expectedRevision,receipt:result.receipt};
    if(result.state==='conflict')return {state:'conflict',operationId:result.operationId,modelId:input.modelId,version:definition.version,digest,expectedRevision:input.expectedRevision,code:result.code,...(result.actualRevision===undefined?{}:{actualRevision:result.actualRevision})};
    if(result.state==='rejected')return {state:'rejected',operationId:result.operationId,modelId:input.modelId,version:definition.version,digest,expectedRevision:input.expectedRevision,code:result.code};
    return {state:'unknown',operationId:result.operationId,modelId:input.modelId,version:definition.version,digest,expectedRevision:input.expectedRevision,reconciliationRequired:true};
  }

  /**
   * Read-only published active pointer for `modelId` inside `workspaceId` (a type id under ADR 0024).
   * Recognition adoption keeps the legacy guard that the active revision named by the reviewed
   * command has not moved; the draft head is resolved separately.
   */
  async active(input:{workspaceId:string;modelId:string}):Promise<InternalActiveModel|null>{
    const scope=structuredClone(input);
    shape(scope,['workspaceId','modelId']);
    identifier(scope.workspaceId);identifier(scope.modelId);
    await this.authorizeRead(scope.workspaceId,scope.modelId);
    const result=await this.store.transaction(scope.workspaceId,false,async tx=>{
      const active=await tx.getActiveModel(scope.modelId);
      if(!active)return null;
      const record=await tx.getModel({modelId:active.modelId,version:active.version});
      if(!record||record.status!=='published'||record.digest!==active.digest||record.definition.modelId!==scope.modelId)throw new KernelError('MODEL_NOT_ACTIVE','Active model is missing or not published');
      return {modelId:record.definition.modelId,version:record.definition.version,revision:record.revision,digest:record.digest};
    });
    await this.authorizeRead(scope.workspaceId,scope.modelId);
    return result;
  }

  /**
   * Reads back a `saveModel` operation this writer committed under `operationId`.
   *
   * Used by callers whose PostgreSQL bookkeeping failed after the kernel commit: replaying the same
   * kernel command would return the original receipt, but recomputing the business model could not
   * reproduce it (and would double-apply). The exact immutable revision is located by scanning the
   * kernel directory for a record at the receipt's revision whose reconstructed command digest equals
   * the operation marker's digest; anything else is `RECONCILIATION_REQUIRED`, never a guessed head.
   */
  async committedOperation(input:{workspaceId:string;operationId:string;modelId:string;principalId:string}):Promise<InternalCommittedOperation|null>{
    const scope=structuredClone(input);
    shape(scope,['workspaceId','operationId','modelId','principalId']);
    identifier(scope.workspaceId);identifier(scope.operationId);identifier(scope.modelId);identifier(scope.principalId);
    await this.authorizeRead(scope.workspaceId,scope.modelId);
    const result=await this.store.transaction(scope.workspaceId,false,async tx=>{
      const operation=await tx.getOperation(scope.operationId);
      if(!operation)return null;
      if(operation.principalId!==scope.principalId)throw new KernelError('FORBIDDEN','Operation belongs to a different principal');
      if(operation.result.state!=='committed'||operation.result.receipt.kind!=='saveModel')throw new KernelError('OPERATION_CONFLICT','Operation id was used by a different command');
      const revision=operation.result.receipt.revision;
      const records=await this.directory(tx),versions=[...new Set(records.filter(record=>record.definition?.modelId===scope.modelId).map(record=>record.definition.version))],matches:ModelRecord[]=[];
      for(const version of versions){
        const record=await tx.getModel({modelId:scope.modelId,version},revision);
        if(record&&this.matchesOperation(scope,operation,record))matches.push(record);
      }
      if(matches.length!==1)throw new KernelError('RECONCILIATION_REQUIRED','Committed revision cannot be uniquely identified from the operation marker');
      const record=matches[0]!;
      return {
        operationId:operation.operationId,principalId:operation.principalId,receipt:operation.result.receipt,commandDigest:operation.digest,
        version:record.definition.version,revision:record.revision,digest:record.digest,definition:structuredClone(record.definition),
      };
    });
    await this.authorizeRead(scope.workspaceId,scope.modelId);
    return result;
  }

  /** Reconstructs the kernel command digest for a candidate revision and compares it to the marker. */
  private matchesOperation(scope:{workspaceId:string;operationId:string},operation:{digest:string},record:ModelRecord):boolean{
    // A new version expects revision 0; an append expects the previous revision of that version.
    for(const expectedRevision of new Set([0,record.revision-1])){
      try{
        if(canonicalDigest({workspaceId:scope.workspaceId,operationId:scope.operationId,expectedRevision,kind:'saveModel',payload:record.definition})===operation.digest)return true;
      }catch{return false;}
    }
    return false;
  }

  private async resolveHead(tx:KernelTransaction,modelId:string):Promise<InternalModelHead>{
    // Exact draft lookup when the store supports it: the catalog-wide directory carries every
    // definition and made the first type registration take more than the host timeout.
    const exact=typeof tx.listInternalDrafts==='function'?await tx.listInternalDrafts(modelId):null;
    if(exact!==null){
      const live:{version:string;record:ModelRecord}[]=[];
      for(const version of exact){
        const record=await tx.getModel({modelId,version});
        if(!record||record.status!=='draft'||record.definition?.modelId!==modelId||!version.startsWith(INTERNAL_DRAFT_PREFIX))throw new KernelError('MODEL_HEAD_UNAVAILABLE','Internal draft is missing or not writable');
        if(isPromotedInternalDraft(record.definition))continue;
        live.push({version,record});
      }
      if(live.length>1)throw new KernelError('INTERNAL_DRAFT_AMBIGUOUS','More than one internal draft exists; audit the kernel directory before writing');
      if(live.length===1){
        const {version,record}=live[0]!;
        return {source:'internal-draft',modelId,version,revision:record.revision,digest:record.digest,definition:structuredClone(record.definition)};
      }
    }else{
      const directory=await this.directory(tx);
      const drafts=directory.filter(record=>record.status==='draft'&&record.definition?.modelId===modelId&&record.definition.version?.startsWith(INTERNAL_DRAFT_PREFIX)&&!isPromotedInternalDraft(record.definition));
      if(drafts.length>1)throw new KernelError('INTERNAL_DRAFT_AMBIGUOUS','More than one internal draft exists; audit the kernel directory before writing');
      if(drafts.length===1){
        const record=drafts[0]!;
        return {source:'internal-draft',modelId,version:record.definition.version,revision:record.revision,digest:record.digest,definition:structuredClone(record.definition)};
      }
    }
    const active=await tx.getActiveModel(modelId);
    if(!active)throw new KernelError('MODEL_HEAD_UNAVAILABLE','No internal draft or active published model');
    const record=await tx.getModel({modelId:active.modelId,version:active.version});
    if(!record||record.status!=='published'||record.digest!==active.digest||record.definition.modelId!==modelId)throw new KernelError('MODEL_HEAD_UNAVAILABLE','Active model is missing or not published');
    return {source:'active-published',modelId,version:record.definition.version,revision:record.revision,digest:record.digest,definition:structuredClone(record.definition)};
  }

  /**
   * Bounded directory read.
   *
   * ADR 0024 holds hundreds of type versions, so the scan pages to the directory total instead of
   * refusing the size. A directory above the (high) audit ceiling, or a page gap before the
   * reported total, is still an explicit refusal: a partial directory could resolve the wrong head.
   */
  private async directory(tx:KernelTransaction):Promise<ModelRecord[]>{
    if(typeof tx.listModels!=='function')throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');
    const records:ModelRecord[]=[];
    for(;;){
      const page=await tx.listModels({offset:records.length,limit:INTERNAL_DRAFT_SCAN_PAGE_SIZE});
      if(!Number.isSafeInteger(page.total)||page.total<0)throw new KernelError('STORE_PROTOCOL_FAILED','Invalid model count');
      if(page.total>INTERNAL_DRAFT_SCAN_LIMIT)throw new KernelError('INTERNAL_DRAFT_SCAN_LIMIT',`Kernel model directory holds ${page.total} versions, over the internal channel scan limit ${INTERNAL_DRAFT_SCAN_LIMIT}; audit the directory`);
      if(records.length>=page.total)return records;
      if(!page.items.length)throw new KernelError('STORE_PROTOCOL_FAILED','Incomplete model directory');
      records.push(...page.items);
      if(records.length>=page.total)return records;
    }
  }

  private async authorizeRead(workspaceId:string,modelId:string):Promise<void>{
    let decision:{revision:string};
    try{decision=await this.authorizer({workspaceId,principalId:this.actor.principalId,action:'model:read',resourceId:modelId});}
    catch(error){if(error instanceof KernelError&&error.code==='FORBIDDEN')throw error;throw new KernelError('AUTHORIZATION_UNAVAILABLE','Authorization unavailable');}
    if(!decision||typeof decision.revision!=='string'||!decision.revision)throw new KernelError('AUTHORIZATION_UNAVAILABLE','Authorization unavailable');
  }
}

/** Production factory: mirrors the platform's store construction without opening a connection yet. */
export function createInternalModelWriter(config:Pick<RuntimeConfig,'ontologyKernel'>,authorizer:Authorizer,actor?:Actor):InternalModelWriter{
  if(!config.ontologyKernel)throw new KernelError('KERNEL_NOT_CONFIGURED','Semantic kernel is not configured');
  return new InternalModelWriter(new Neo4jKernelStore(config.ontologyKernel),authorizer,actor);
}
