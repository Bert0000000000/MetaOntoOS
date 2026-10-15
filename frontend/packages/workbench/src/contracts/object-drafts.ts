import type { OntologyObject, OntologySnapshot } from './ontology.ts';

export interface ObjectCreationDraft {
  id: string; revision: number; status: 'draft' | 'removed' | 'completed';
  step: number; maxStep: number; createdAt: string; updatedAt: string;
  completionRequested: boolean; data: OntologyObject; objectId?: string;
}
export interface DraftSaveInput { data: OntologyObject; revision: number; step?: number }
export interface DraftCompletion { draft: ObjectCreationDraft; snapshot: OntologySnapshot; objectId: string }
export interface ObjectDraftService {
  list(signal?: AbortSignal): Promise<ObjectCreationDraft[]>;
  create(parentId?: string, signal?: AbortSignal): Promise<ObjectCreationDraft>;
  save(id: string, input: DraftSaveInput, signal?: AbortSignal): Promise<ObjectCreationDraft>;
  remove(id: string, revision: number, signal?: AbortSignal): Promise<ObjectCreationDraft>;
  restore(id: string, revision: number, signal?: AbortSignal): Promise<ObjectCreationDraft>;
  copy(data: OntologyObject, signal?: AbortSignal): Promise<ObjectCreationDraft>;
  complete(id: string, revision: number, signal?: AbortSignal): Promise<DraftCompletion>;
}
export const OBJECT_CREATION_STEPS = ['基本信息', '层级与身份', '生命周期与语义', '核对完成'] as const;
