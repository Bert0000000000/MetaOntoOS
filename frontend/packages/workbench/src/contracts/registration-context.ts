import type {OntologyModel} from './ontology.ts';

/**
 * Read-only registration context for the data center "上传与登记文件来源" panel.
 *
 * Two different counters are exposed and must never be substituted:
 * - `revision` (legacy alias) / `workspaceRevision`: PostgreSQL workspace revision (business
 *   metadata, unchanged by kernel-first model writes);
 * - `modelRevision` / `modelVersion` / `modelDigest`: the kernel model head the registration CAS
 *   compares against. `version`/`digest` are the same kernel head values, kept for old consumers.
 *
 * `model` is the current internal working-model head (reserved `auto-*` draft first, else the active
 * published model). The panel must never read the legacy frozen snapshot or invent a revision.
 */
export type RegistrationContextSource='internal-draft'|'active-published';
export interface RegistrationContext {
  revision:number;
  /** PostgreSQL workspace revision; present on new backends. */
  workspaceRevision?:number;
  /** Kernel model revision of the current head; present on new backends. */
  modelRevision?:number;
  /** Kernel head version/digest, identical to `version`/`digest` when present. */
  modelVersion?:string;
  modelDigest?:string;
  modelId:string;
  version:string;
  digest:string;
  source:RegistrationContextSource;
  model:OntologyModel;
  readAt:string;
}
export interface RegistrationContextService {
  /** ADR 0024: load the head of one object type; without an id the legacy workspace head is read. */
  load(typeId?:string,signal?:AbortSignal):Promise<RegistrationContext>;
}
