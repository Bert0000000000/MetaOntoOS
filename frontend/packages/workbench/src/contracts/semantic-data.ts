export interface SemanticModelRef {modelId:string;version:string;digest:string}
export interface SemanticSourceRef {kind:'http-snapshot';datasetId:string;sourceId:string;runId:string;row:number;inputDigest:string;mappingRunId:string;batchId?:string;planDigest:string}
export interface SemanticAssetSourceRef {kind:'file-asset';datasetId:string;assetId:string;row:number;inputDigest:string;mappingRunId:string;batchId?:string;planDigest:string}
export type SemanticProvenance = SemanticSourceRef | SemanticAssetSourceRef;
export interface SemanticObject {source?:SemanticProvenance;objectId:string;typeId:string;model:SemanticModelRef;revision:number;values:Record<string,string|number|boolean>}
export interface SemanticRelation {relationId:string;typeId:string;model:SemanticModelRef;revision:number;authority:{kind:'platform'};participants:Array<{roleId:string;objectId:string;objectRevision:number}>;values?:Record<string,string|number|boolean>}
export interface SemanticStatus {engine:'neo4j';state:'ready'|'unconfigured'|'unavailable'}
/**
 * One published catalog entry. `active` is the kernel's per-`modelId` active pointer, so several
 * entries may be active in a workspace that exposes several model ids. `workspaceActive` is the
 * additive platform-wide marker: at most one entry, and only for the bound workspace model.
 * Both explicit fields are optional so a consumer can still read an older backend response;
 * when they are absent, consumers fall back to the legacy `active` selection.
 */
export interface SemanticCatalogModel {model:SemanticModelRef;active:boolean;activeInModel?:boolean;workspaceActive?:boolean;objectTypes:Array<{id:string;propertyCount:number}>;relationTypes:Array<{id:string;from?:string;roles:Array<{id:string;objectTypeIds:string[];min:number;max:number}>}>}
export interface SemanticCatalog {engine:'neo4j';dataRevision:string;authorizationRevision:string;models:SemanticCatalogModel[]}
/** Detail reads may name the object type or relation owner when an ID is not unique across types. */
export interface SemanticObjectReadScope {typeId?:string}
export interface SemanticRelationReadScope {ownerTypeId?:string}
export interface SemanticQuery {modelId:string;version:string;typeId?:string;page?:number;pageSize?:number;dataRevision?:string;search?:string}
export interface SemanticPage<T> {items:T[];model:SemanticModelRef;dataRevision:string;authorizationRevision:string;pagination:{page:number;pageSize:number;total:number;totalPages:number}}
/** Depth is measured in relations; `limit` caps returned paths, not the search space. */
export interface SemanticPathQuery {modelId:string;version:string;from:string;to:string;maxDepth?:number;limit?:number;dataRevision?:string}
export interface SemanticPath {objects:SemanticObject[];relations:SemanticRelation[]}
export interface SemanticPaths {engine:'neo4j';model:SemanticModelRef;dataRevision:string;authorizationRevision:string;paths:SemanticPath[];truncated:boolean;limits:{maxDepth:number;limit:number}}
export interface SemanticDataService {
 status(signal?:AbortSignal):Promise<SemanticStatus>;
 catalog(signal?:AbortSignal):Promise<SemanticCatalog>;
 objects(query:SemanticQuery,signal?:AbortSignal):Promise<SemanticPage<SemanticObject>>;
 relations(query:SemanticQuery,signal?:AbortSignal):Promise<SemanticPage<SemanticRelation>>;
 object(id:string,revision?:number,signal?:AbortSignal,scope?:SemanticObjectReadScope):Promise<SemanticObject|null>;
 relation(id:string,revision?:number,signal?:AbortSignal,scope?:SemanticRelationReadScope):Promise<SemanticRelation|null>;
 paths(query:SemanticPathQuery,signal?:AbortSignal):Promise<SemanticPaths>;
}
