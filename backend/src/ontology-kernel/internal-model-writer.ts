import type {RuntimeConfig} from '../config.ts';
import {INTERNAL_DRAFT_PREFIX,INTERNAL_DRAFT_SCAN_LIMIT} from '../ontology/write-model-channel.ts';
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
   * Read-only head resolution. The head is the unique internal draft when one exists, otherwise the
   * active published model. More than one internal draft is an explicit ambiguity, not a reason to
   * pick the newest; no draft and no active pointer is an explicit absence, never a PG fallback.
   */
  async head(input:{workspaceId:string;modelId:string}):Promise<InternalModelHead>{
    const scope=structuredClone(input);
    shape(scope,['workspaceId','modelId']);
    identifier(scope.workspaceId);identifier(scope.modelId);
    if(scope.workspaceId!==scope.modelId)fail('INVALID_WORKSPACE_MODEL');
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
      if(input.workspaceId!==input.modelId)fail('INVALID_WORKSPACE_MODEL');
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

  private async resolveHead(tx:KernelTransaction,modelId:string):Promise<InternalModelHead>{
    const directory=await this.directory(tx);
    const drafts=directory.filter(record=>record.status==='draft'&&record.definition?.modelId===modelId&&record.definition.version?.startsWith(INTERNAL_DRAFT_PREFIX));
    if(drafts.length>1)throw new KernelError('INTERNAL_DRAFT_AMBIGUOUS','More than one internal draft exists; audit the kernel directory before writing');
    if(drafts.length===1){
      const record=drafts[0]!;
      return {source:'internal-draft',modelId,version:record.definition.version,revision:record.revision,digest:record.digest,definition:structuredClone(record.definition)};
    }
    const active=await tx.getActiveModel(modelId);
    if(!active)throw new KernelError('MODEL_HEAD_UNAVAILABLE','No internal draft or active published model');
    const record=await tx.getModel({modelId:active.modelId,version:active.version});
    if(!record||record.status!=='published'||record.digest!==active.digest||record.definition.modelId!==modelId)throw new KernelError('MODEL_HEAD_UNAVAILABLE','Active model is missing or not published');
    return {source:'active-published',modelId,version:record.definition.version,revision:record.revision,digest:record.digest,definition:structuredClone(record.definition)};
  }

  /** Bounded directory read; a directory too large to resolve a unique head is an explicit refusal. */
  private async directory(tx:KernelTransaction):Promise<ModelRecord[]>{
    if(typeof tx.listModels!=='function')throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');
    const first=await tx.listModels({offset:0,limit:50});
    if(!Number.isSafeInteger(first.total)||first.total<0)throw new KernelError('STORE_PROTOCOL_FAILED','Invalid model count');
    if(first.total>INTERNAL_DRAFT_SCAN_LIMIT)throw new KernelError('INTERNAL_DRAFT_SCAN_LIMIT','Kernel model directory is too large to resolve a unique head');
    const records=[...first.items];
    while(records.length<first.total){
      const page=await tx.listModels({offset:records.length,limit:50});
      if(!page.items.length)throw new KernelError('STORE_PROTOCOL_FAILED','Incomplete model directory');
      records.push(...page.items);
    }
    return records;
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
