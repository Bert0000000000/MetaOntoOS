/** A knowledge document always cites a Data Center source; direct manual upload is not supported. */
export type KnowledgeSourceKind = 'dataset' | 'asset';
export interface KnowledgeDataSource { kind: KnowledgeSourceKind; id: string }
export interface KnowledgeDocument {
  id: string;
  title: string;
  /** `dataset`/`asset` are current writes; the legacy kinds only describe documents ingested before this contract. */
  sourceKind: KnowledgeSourceKind | 'file' | 'http' | 'manual';
  sourceRef: string;
  /** Data Center identity of the source; null for legacy documents. */
  sourceId: string | null;
  /** Digest of the Data Center source snapshot taken at ingest; null for legacy documents. */
  sourceDigest: string | null;
  contentHash: string | null;
  chunkCount: number;
  createdAt: string;
}
export interface KnowledgePagination {page:number;pageSize:number;total:number;totalPages:number}
export interface KnowledgeDocumentPage {items:KnowledgeDocument[];pagination:KnowledgePagination;hiddenFields:string[]}
export interface KnowledgeHit {documentId:string;chunkId:string;title:string;text:string|null;hidden:boolean}
export interface KnowledgeSimilarHit extends KnowledgeHit {distance:number}
export interface KnowledgeCombinedHit extends KnowledgeHit {
  matchedBy:('lexical'|'semantic')[];distance:number|null;ordinal:number;startOffset:number|null;endOffset:number|null;
}
export interface KnowledgeCombinedResult {
  items:KnowledgeCombinedHit[];
  lexical:{configured:true};
  semantic:{configured:boolean;model:string|null;dimension:number|null;metric:string|null;reason:string|null};
  hiddenFields:string[];
}
export interface KnowledgeService {
  list(query?:{page?:number;pageSize?:number},signal?:AbortSignal):Promise<KnowledgeDocumentPage>;
  ingest(input:{title:string;content:string;source:KnowledgeDataSource},signal?:AbortSignal):Promise<{document:KnowledgeDocument;reused:boolean}>;
  search(query:string,signal?:AbortSignal):Promise<{items:KnowledgeHit[];hiddenFields:string[]}>;
  similar(query:string,signal?:AbortSignal):Promise<{items:KnowledgeSimilarHit[];model:string;dimension:number;metric:string;hiddenFields:string[]}>;
  combined(query:string,signal?:AbortSignal):Promise<KnowledgeCombinedResult>;
}
