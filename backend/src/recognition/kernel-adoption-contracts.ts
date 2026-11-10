import type {ModelDefinition,Receipt} from '../ontology-kernel/contracts.ts';
import type {InternalDraftInput,InternalDraftResult,InternalModelHead} from '../ontology-kernel/internal-model-writer.ts';
import type {AdoptRecognitionCandidatesPayload} from '../ontology-kernel/contracts.ts';
import type {OntologyModel} from '../ontology/domain.ts';
import type {CapturedLocalSource} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import type {RecognitionAdoptionInput,RecognitionAdoptionResult,RecognitionTask} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

/**
 * Ports shared by the kernel-first recognition adoption executor and its PostgreSQL store.
 *
 * The executor owns ordering and result handling; the store owns every PostgreSQL read/write. No
 * browser-provided principal, authorizer or model content crosses this boundary: the caller of the
 * kernel command is already authenticated and authorized, and the store is workspace-scoped by the
 * server-side `RuntimeConfig`.
 */

/** Minimal read capability for the published active pointer (parity with the legacy executor). */
export type ActiveModelHead={modelId:string;version:string;revision:number;digest:string};

/**
 * A `saveModel` operation the kernel already committed under the adoption command's operationId.
 * `version/revision/digest/definition` identify the exact revision that operation appended, read
 * back from the immutable kernel history rather than recomputed.
 */
export type CommittedInternalOperation={
  operationId:string;principalId:string;receipt:Receipt;commandDigest:string;
  version:string;revision:number;digest:string;definition:ModelDefinition;
};

export interface KernelInternalWriterPort{
  head(input:{workspaceId:string;modelId:string}):Promise<InternalModelHead>;
  active(input:{workspaceId:string;modelId:string}):Promise<ActiveModelHead|null>;
  saveInternalDraft(input:InternalDraftInput):Promise<InternalDraftResult>;
  /** Reads the kernel operation marker for a committed `saveModel`; `null` when absent. */
  committedOperation(input:{workspaceId:string;operationId:string;modelId:string;principalId:string}):Promise<CommittedInternalOperation|null>;
}

/** The adoption computed from a read-only base; it never contains PostgreSQL model content. */
export type RecognitionAdoptionPlan={
  task:RecognitionTask;
  taskRevision:number;
  workspaceRevision:number;
  payloadHash:string;
  selections:RecognitionAdoptionInput['selections'];
  adopted:RecognitionAdoptionResult['adopted'];
  localSources:CapturedLocalSource[];
  /** Full workbench model after the adoption; projected only in memory by the executor. */
  model:OntologyModel;
  /** Stable business timestamp so a replay produces the same kernel command digest. */
  adoptedAt:string;
};

export type StoredKernelAdoption={payloadHash:string;receipt:Receipt};

/** Kernel identity of the draft revision this adoption committed. */
export type KernelAdoptionReceipt={version:string;revision:number;digest:string;receipt:Receipt};

export interface RecognitionAdoptionReadStore{
  /** PG-applied adoption for this operationId, if any (fast idempotent replay). */
  findApplied(input:{taskId:string;operationId:string}):Promise<StoredKernelAdoption|null>;
  /** Read task/candidates/sources and compute the next model without writing anything. */
  plan(input:{operationId:string;payload:AdoptRecognitionCandidatesPayload;base:InternalModelHead}):Promise<RecognitionAdoptionPlan>;
  /**
   * Rebuild the business receipt after the kernel committed but the PG applied write failed. The
   * committed definition is used read-only; the model is never re-written or re-projected.
   */
  recover(input:{operationId:string;payload:AdoptRecognitionCandidatesPayload;committed:CommittedInternalOperation}):Promise<RecognitionAdoptionPlan>;
}

export interface RecognitionAdoptionWriteStore{
  /** Insert the immutable adoption receipt and advance the task. Called only after kernel commit. */
  recordApplied(input:{operationId:string;payloadHash:string;plan:RecognitionAdoptionPlan;kernel:KernelAdoptionReceipt}):Promise<{receipt:Receipt}>;
}
