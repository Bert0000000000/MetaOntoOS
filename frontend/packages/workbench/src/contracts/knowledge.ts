export interface KnowledgeDocument {
  id: string;
  title: string;
  sourceKind: 'file' | 'http' | 'manual';
  sourceRef: string;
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
  ingest(input:{title:string;content:string;sourceKind?:'manual'|'file';sourceRef?:string},signal?:AbortSignal):Promise<{document:KnowledgeDocument;reused:boolean}>;
  search(query:string,signal?:AbortSignal):Promise<{items:KnowledgeHit[];hiddenFields:string[]}>;
  similar(query:string,signal?:AbortSignal):Promise<{items:KnowledgeSimilarHit[];model:string;dimension:number;metric:string;hiddenFields:string[]}>;
  combined(query:string,signal?:AbortSignal):Promise<KnowledgeCombinedResult>;
}
