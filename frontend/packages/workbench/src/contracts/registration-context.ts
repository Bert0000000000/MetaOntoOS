import type {OntologyModel} from './ontology.ts';

/**
 * Read-only registration context for the data center "上传与登记文件来源" panel.
 *
 * `revision` is the PostgreSQL workspace revision the registration CAS compares against; `model` is
 * the current internal working-model head (reserved `auto-*` draft first, else the active published
 * model). The panel must never read the legacy frozen snapshot or invent a revision.
 */
export type RegistrationContextSource='internal-draft'|'active-published';
export interface RegistrationContext {
  revision:number;
  modelId:string;
  version:string;
  digest:string;
  source:RegistrationContextSource;
  model:OntologyModel;
  readAt:string;
}
export interface RegistrationContextService {
  load(signal?:AbortSignal):Promise<RegistrationContext>;
}
