import type {InternalCommittedOperation,InternalDraftInput,InternalDraftResult,InternalModelHead} from '../ontology-kernel/internal-model-writer.ts';
import type {ModelDefinition,Receipt} from '../ontology-kernel/contracts.ts';
import type {OntologyModel} from '../ontology/domain.ts';
import type {RegisteredFileMetadata} from '../ontology/file-bindings.ts';
import type {RegisterParsedFilesInput,ParsedFilesRegistration} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {RecognitionTask} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

/**
 * Ports shared by the Phase 5 Slice 3B kernel-first data-registration executor and its PostgreSQL
 * store. The executor owns ordering and result handling; the store owns every PostgreSQL read/write.
 * No browser-provided principal, authorizer or model content crosses this boundary: the caller is
 * already authenticated/authorized, and the store is workspace-scoped by server configuration.
 */

/** Recognition task as stored in PostgreSQL, including the append-only legacy registration receipts. */
export type RegistrationTask=RecognitionTask&{registrations?:{fingerprint:string;result:ParsedFilesRegistration}[]};

/** `asset_versions` bookkeeping collected during the read-only plan and written after the kernel commit. */
export type RegistrationAssetVersionWrite={assetId:string;previousAssetId:string;createdBy:string};

/**
 * The registration computed from a read-only base. `model` is the next workbench model derived from
 * `ensureRegisteredFileSources`; it never contains PostgreSQL-sourced model content as authority.
 */
export type KernelRegistrationPlan={
  task:RegistrationTask;
  taskRevision:number;
  /** PostgreSQL workspace revision (business metadata, never the kernel model revision). */
  workspaceRevision:number;
  inputHash:string;
  metadata:RegisteredFileMetadata[];
  registered:ParsedFilesRegistration['registered'];
  assetVersionWrites:RegistrationAssetVersionWrite[];
  model:OntologyModel;
  /** False for a document-only/no-op registration; no kernel draft is written then. */
  modelChanged:boolean;
  /** Head the plan was computed from, for replay and diagnostics. */
  base:InternalModelHead;
  /** Deterministic business timestamp so a replay reproduces the same kernel command digest. */
  registeredAt:string;
};

/** Kernel identity of the draft revision this registration committed, if it changed the model. */
export type RegistrationKernelReceipt={version:string;revision:number;digest:string;receipt?:Receipt};

export type StoredKernelRegistration={inputHash:string;result:ParsedFilesRegistration};

/** Structural subset of `InternalModelWriter` used by the executor; production passes the real writer. */
export interface RegistrationWriterPort{
  head(input:{workspaceId:string;modelId:string}):Promise<InternalModelHead>;
  saveInternalDraft(input:InternalDraftInput):Promise<InternalDraftResult>;
  committedOperation(input:{workspaceId:string;operationId:string;modelId:string;principalId:string}):Promise<InternalCommittedOperation|null>;
}

export interface RegistrationReadStore{
  /** PostgreSQL applied receipt for this request, if any (fast idempotent replay). */
  findApplied(input:{taskId:string;operationId:string}):Promise<StoredKernelRegistration|null>;
  /** Read task/files/datasets and compute the next model without writing anything. */
  plan(input:{operationId:string;request:RegisterParsedFilesInput;base:InternalModelHead}):Promise<KernelRegistrationPlan>;
  /** Rebuild the applied receipt after the kernel committed but the PostgreSQL write failed. */
  recover(input:{operationId:string;request:RegisterParsedFilesInput;committed:InternalCommittedOperation}):Promise<KernelRegistrationPlan>;
}

export interface RegistrationWriteStore{
  /** Write the registration receipt, asset versions and task revision. Called only after kernel commit. */
  recordApplied(input:{operationId:string;inputHash:string;plan:KernelRegistrationPlan;kernel:RegistrationKernelReceipt}):Promise<{result:ParsedFilesRegistration}>;
}

/** Re-exported so the executor and repository share one definition. */
export type RegistrationModelDefinition=ModelDefinition;
