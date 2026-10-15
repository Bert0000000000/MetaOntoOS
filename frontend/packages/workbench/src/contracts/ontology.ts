export interface OntologyProperty {
  id: string; name: string; key: string; type: string; origin: string;
  required: boolean; description: string; example?: string; expression?: string;
  semanticId?: string; semanticIdVersion?: string;
  unitSemanticId?: string; unitSemanticIdVersion?: string;
  enumSemanticId?: string; enumSemanticIdVersion?: string;
  [key: string]: unknown;
}
export interface OntologyObject {
  id: string; name: string; key: string; parentId: string; description: string;
  identifier: string; lifecycle: string[];
  semanticRefs: { semanticId: string; version: string }[];
  properties: OntologyProperty[]; example?: string; [key: string]: unknown;
}
export interface OntologyModel {
  schemaVersion: 2;
  working: {
    objects: OntologyObject[]; relations: Record<string, unknown>[];
    actions: Record<string, unknown>[]; flows: Record<string, unknown>[];
    bindings: Record<string, unknown>[]; rules: Record<string, unknown>[];
    identityRules: Record<string, unknown>[]; valueRules: Record<string, unknown>[];
    [key: string]: unknown;
  };
  semantics: { items: { id: string; versions: { version: string; snapshot: Record<string, unknown> }[]; [key: string]: unknown }[]; [key: string]: unknown };
  releases: { version: string; snapshot: Record<string, unknown>; [key: string]: unknown }[];
  [key: string]: unknown;
}
export interface OntologySnapshot {
  schemaVersion: 1; revision: number; updatedAt: string;
  source: 'seed' | 'local' | 'imported' | 'database'; model: OntologyModel;
}
export interface OntologyService {
  load(signal?: AbortSignal): Promise<OntologySnapshot>;
  save(model: OntologyModel, expectedRevision: number, signal?: AbortSignal): Promise<OntologySnapshot>;
  importPrototype(expectedRevision: number, signal?: AbortSignal): Promise<OntologySnapshot>;
}
