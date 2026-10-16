import type {RecognitionTable} from './recognition.ts';
import type {OntologyProperty} from './ontology.ts';

/** Saved source evidence is separate from executable data mappings and business records. */
export interface LocalFileSource {
  taskId:string;fileId:string;name:string;sha256:string;size:number;format:string;
  entry:'upload'|'conversation';adoptedAt:string;available:boolean;
  previewStatus:'saved'|'unavailable';tables:RecognitionTable[];excerpts:{label:string;text:string}[];
  tableSheets?:string[];textBlockIds?:string[];
}
export interface CapturedLocalSource {objectId:string;files:LocalFileSource[]}
export interface LocalOntologyStorage {
  table:string;objectKey:string;status:'available'|'unavailable';definitionRecords:number;businessRecords:null;
  columns:{name:string;type:string;nullable:boolean}[];fields:OntologyProperty[];
}
export interface LocalObjectSource extends CapturedLocalSource {
  objectId:string;objectName:string;propertyCount:number;origin:'file'|'system'|'unknown';
  createdAt?:string;storage:LocalOntologyStorage;
}
export interface LocalSourceResult {revision:number;objectId:string|null;objects:LocalObjectSource[]}
export interface LocalPreviewFile extends LocalFileSource {retrieval:'adoption-snapshot'|'original-attachment'|'unavailable';message:string}
export interface LocalDataPreview extends Omit<LocalObjectSource,'files'> {files:LocalPreviewFile[];omittedFiles:number}
