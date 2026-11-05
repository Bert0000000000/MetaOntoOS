import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import {KernelError,type AdoptRecognitionCandidatesPayload,type Receipt,type RecognitionAdoptionExecutor} from '../ontology-kernel/contracts.ts';
import {Neo4jKernelStore} from '../ontology-kernel/neo4j/store.ts';
import {OntologyRepository} from '../ontology/repository.ts';
import {RecognitionRepository} from './repository.ts';

type KernelStoreLike={transaction<T>(workspaceId:string,write:boolean,run:(tx:any)=>Promise<T>):Promise<T>};

/**
 * Production executor for the `adoptRecognitionCandidates` kernel command (Phase 3 §5.3).
 *
 * Responsibility split:
 * - the kernel authority decides *whether the command is valid now* (`MODEL_NOT_ACTIVE` when there
 *   is no active published model, `REVISION_CONFLICT` when `expectedModelRevision` no longer matches);
 * - the recognition repository applies the adoption to the workbench model and writes it through the
 *   ontology internal model-change channel (PG outbox → kernel `saveModel` draft on `auto-*`);
 * - this class never publishes and never writes the graph. Publication stays an explicit
 *   `publishModel` command.
 *
 * The executor owns a dedicated, system-scoped ontology repository: the kernel command already
 * passed host authentication and `model:write` authorization, and the internal outbox channel is
 * not a browser data path.
 */
export class RecognitionKernelAdoption implements RecognitionAdoptionExecutor {
  private readonly ontology:OntologyRepository;private readonly recognition:RecognitionRepository;private readonly store:KernelStoreLike|null;
  constructor(private readonly config:RuntimeConfig,deps:{ontology?:OntologyRepository;recognition?:RecognitionRepository;store?:KernelStoreLike}={}){
    this.ontology=deps.ontology??new OntologyRepository(config);
    this.recognition=deps.recognition??new RecognitionRepository(this.ontology);
    this.store=deps.store??(config.ontologyKernel?new Neo4jKernelStore(config.ontologyKernel):null);
  }
  async adopt(input:{workspaceId:string;principalId:string;operationId:string;payload:AdoptRecognitionCandidatesPayload}):Promise<{receipt:Receipt}>{
    const payload=structuredClone(input.payload);
    if(input.workspaceId!==this.config.workspaceId)throw new KernelError('MODEL_NOT_ACTIVE','Workspace has no active model');
    if(!this.store)throw new KernelError('MODEL_NOT_ACTIVE','Semantic kernel is not configured');
    // Read-only authority check. The graph is never written by this executor; the outbox flush is
    // what mirrors the resulting PostgreSQL revision into a draft version.
    const active=await this.store.transaction<{modelId:string;version:string;digest:string}|null>(input.workspaceId,false,tx=>tx.getActiveModel(payload.modelId));
    if(!active||active.modelId!==payload.modelId)throw new KernelError('MODEL_NOT_ACTIVE','Workspace has no active model');
    const record=await this.store.transaction<{revision:number;status:string}|null>(input.workspaceId,false,tx=>tx.getModel({modelId:active.modelId,version:active.version}));
    if(!record||record.status!=='published')throw new KernelError('MODEL_NOT_ACTIVE','Active model is not published');
    if(record.revision!==payload.expectedModelRevision)throw new KernelError('REVISION_CONFLICT','Active model revision changed',record.revision);
    try{
      const written=await this.recognition.adoptForKernel(input.operationId,payload);
      // The command receipt is only truthful once the internal outbox intent has actually been
      // mirrored into the kernel draft: the workbench shows "已写入内核 draft", so the executor must
      // not return before that mirror step. A failed flush stays retryable via the same operationId.
      try{
        const flush=await this.ontology.flushModelSync();
        if(flush.failed>0)throw new KernelError('SEMANTIC_UNAVAILABLE','内核镜像同步失败，请核对原操作后重试。');
      }catch(error){
        if(error instanceof KernelError)throw error;
        throw new KernelError('SEMANTIC_UNAVAILABLE',error instanceof Error?error.message:'内核镜像同步失败，请核对原操作后重试。');
      }
      return {receipt:{kind:'adoptRecognitionCandidates',entityId:payload.taskId,revision:written.revision}};
    }catch(error){
      // Known adoption rejections travel as kernel rejections (stable command codes) instead of
      // being rethrown as generic domain failures.
      if(error instanceof DomainError&&[
        // create-path / envelope-level rejections
        'CANDIDATE_NOT_FOUND','INVALID_CANDIDATE','TASK_STATE','OPERATION_CONFLICT',
        // legacy link-existing planning/data rejections (stable codes surfaced to the command)
        'LINK_INVALID','LINK_TYPE_MISMATCH','LINK_TYPE_UNSUPPORTED','LINK_REQUIRED_MAPPING','LINK_BINDING_CONFLICT',
        'LINK_SOURCE_UNAVAILABLE','LINK_SOURCE_CHANGED','LINK_IDENTITY_INVALID','LINK_REQUIRED_VALUE','LINK_DEPENDENCY_REVIEW',
        'SOURCE_REGISTRATION_REQUIRED','ENGINE_RESULT_INVALID','CANDIDATE_CONFLICT','REVIEW_CHANGED',
      ].includes(error.code))throw new KernelError(error.code,error.message);
      throw error;
    }
  }
  /** Closes the dedicated system repository; an injected repository belongs to the caller. */
  async close():Promise<void>{if(this.ontology)await this.ontology.close();}
}
