import type {LocalObjectSource} from './ontology-local-sources.ts';
/** Supported business property types shared by the editor and save validation. */
export const ontologyPropertyTypeNames: Readonly<Record<string, string>> = Object.freeze({
  string: '文本', number: '数值', boolean: '布尔', date: '日期', enum: '枚举', reference: '对象引用',
});

export interface OntologyProperty {
  defaultRule?:import('./object-state.ts').PlatformDefaultRule;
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
export interface OntologySemanticVersion {
  version:string;snapshot:Record<string,unknown>;publishedAt?:string;publication?:'formal';objectId?:string;objectVersion?:string;[key:string]:unknown;
}
export interface OntologySemanticItem {
  id:string;versions:OntologySemanticVersion[];draft?:Record<string,unknown>|null;deprecated?:boolean;[key:string]:unknown;
}
export interface OntologyFileBindingPin {
  bindingId:string;sourceId:string;sourceEntity:string;
  assetRef:{provider:'local-file';taskId:string;fileId:string;dataSetId:string;sha256:string;sheet:string;adoptedAt:string;
    range:{sheet:string;headerRow:number;rowStart:number;rowEnd:number;columnStart?:number;columnEnd?:number}};
}
export interface OntologyRelease {
  /** Server-resolved read pins are separate from the user definition snapshot and its diff. */
  boundFilePins?:OntologyFileBindingPin[];
  /** Frozen server-owned dataset references; rows live once in the parsed-data store. */
  localSource?:LocalObjectSource;
  version:string;snapshot:Record<string,unknown>;publishedAt?:string;publication?:'formal'|'imported';simulated?:boolean;scope?:string;note?:string;
  /** Missing objectId denotes retained legacy whole-model history, never a new object release. */
  objectId?:string;objectName?:string;objectKey?:string;deleted?:boolean;
  importProvenance?:{kind:'browser-import';importedAt:string;originalRecord:Record<string,unknown>};[key:string]:unknown;
}
export interface OntologyModel {
  schemaVersion: 2;
  working: {
    objects: OntologyObject[]; relations: Record<string, unknown>[];
    actions: Record<string, unknown>[]; flows: Record<string, unknown>[];
    bindings: Record<string, unknown>[]; rules: Record<string, unknown>[];
    identityRules: Record<string, unknown>[]; valueRules: Record<string, unknown>[]; measures: Record<string, unknown>[];
    [key: string]: unknown;
  };
  semantics: { items: OntologySemanticItem[]; [key: string]: unknown };
  releases: OntologyRelease[];
  [key: string]: unknown;
}
export interface OntologyObjectReference {id:string;name:string;key:string}
export type OntologyObjectReleaseSnapshot=OntologyModel['working']&{
  references:OntologyObjectReference[];semantics:OntologyModel['semantics'];sources?:Record<string,unknown>[];
};
export interface OntologyLineageSource {sourceName:string;sourceEntity:string;sourceField:string}
export interface OntologyLineageMeasure {measureId:string;name:string;aggregation:string}
export interface OntologyLineageProperty {propertyId:string;name:string;type:string;origin:string;sources:OntologyLineageSource[];measures:OntologyLineageMeasure[]}
export interface OntologyLineage {objectId:string;objectName:string;mode:'draft'|'published';modelVersion:string|null;revision:number;properties:OntologyLineageProperty[]}
export interface OntologySnapshot {
  schemaVersion: 1; revision: number; updatedAt: string;
  source: 'seed' | 'local' | 'imported' | 'database'; model: OntologyModel;
}
/**
 * The only legacy ontology read still consumed after the modelling page retired: the explicit
 * read-only archive. It reads the frozen snapshot from `GET /api/ontology/archive/model`, never the
 * retired ordinary model read; data/application centers use the semantic kernel instead. All writes
 * go through the semantic kernel or the data center contracts, so no legacy write/mirror/preview
 * member exists.
 */
export interface OntologyService {
  load(signal?: AbortSignal): Promise<OntologySnapshot>;
}
