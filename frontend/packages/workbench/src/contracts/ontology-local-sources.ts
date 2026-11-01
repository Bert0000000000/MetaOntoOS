import type {RecognitionTable,RecognitionSelection,RecognitionResolvedSource} from './recognition.ts';
import type {OntologyProperty} from './ontology.ts';

/** Saved source evidence is separate from executable data mappings and business records. */
export interface LocalFileSource {
  /** Explicit link receipts must never be repaired by inferring mappings from target names. */
  bindingPolicy?:'explicit-only';
  reviewedBindings?:RecognitionResolvedSource[];
  dataSetId?:string;
  dataStatus?:'saved'|'unavailable';storedTables?:{sheet:string;rowCount:number;columnCount:number}[];
  taskId:string;fileId:string;name:string;sha256:string;size:number;format:string;
  entry:'upload'|'conversation';adoptedAt:string;available:boolean;
  previewStatus:'saved'|'unavailable';tables:RecognitionTable[];excerpts:{label:string;text:string}[];
  tableSheets?:string[];textBlockIds?:string[];
  tableSelections?:Omit<RecognitionSelection,'fileId'>[];
}
export interface CapturedLocalSource {objectId:string;files:LocalFileSource[]}
export interface LocalOntologyStorage {
  table:string;objectKey:string;status:'available'|'unavailable';definitionRecords:number;businessRecords:null;
  columns:{name:string;type:string;nullable:boolean}[];fields:OntologyProperty[];
}
export interface LocalObjectSource extends CapturedLocalSource {
  /** False when bound source coverage or a union of file ranges cannot be proven by this preview. */
  boundDataComplete?:boolean;
  objectId:string;objectName:string;propertyCount:number;origin:'file'|'system'|'unknown';
  createdAt?:string;storage:LocalOntologyStorage;
}
export interface LocalSourceResult {revision:number;objectId:string|null;objects:LocalObjectSource[]}
export interface LocalPreviewFile extends LocalFileSource {retrieval:'database'|'adoption-snapshot'|'original-attachment'|'unavailable';message:string}
export interface LocalDataPreview extends Omit<LocalObjectSource,'files'> {files:LocalPreviewFile[];omittedFiles:number}
export interface LocalPreviewPageTarget {taskId:string;fileId:string;sheet:string}
export interface LocalPreviewPageRequest {page:number;pageSize:number;target?:LocalPreviewPageTarget;search?:string}
