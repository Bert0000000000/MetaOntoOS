import type {DataImpactAnalysis,DataImpactQuery} from './data-impact.ts';
import type {DataIntegrationAssetInfo} from './data-integration.ts';
export type DataAssetKind='table'|'document';
export type DataAssetStatus='active'|'disabled';
export interface DataAsset {
  id:string;datasetId:string;kind:DataAssetKind;sheet:string;name:string;description:string;
  sourceName:string;rowCount:number;columnCount:number;status:DataAssetStatus;revision:number;
  createdAt:string;updatedAt:string|null;scope:'original'|'saved-sample';category:string;owner:string;favorite:boolean;
}
export interface DataColumn {id:string;column:number;name:string;types:Record<string,number>}
export interface DataPagination {page:number;pageSize:number;total:number;totalPages:number}
export interface DataCatalogQuery {page?:number;pageSize?:number;search?:string;kind?:DataAssetKind;status?:DataAssetStatus;category?:string;favorite?:boolean;history?:'current'|'all';recent?:boolean;mine?:boolean}
export interface DataCatalog {items:DataAsset[];pagination:DataPagination;summary:{datasets:number;assets:number;storedRows:number};categories:string[]}
export interface DataSourceReference {taskId:string;fileId:string;name:string;entry:'upload'|'conversation'|'data-import';taskStatus:string;fileStatus:string;createdAt:string;originalAvailable:boolean}
export interface DataConsumer {objectId:string;name:string;version:string|null;bindingCount:number}
export interface DataAssetDetail {
  asset:DataAsset;columns:DataColumn[];hiddenColumnCount:number;canEdit:boolean;
  sources:DataSourceReference[];omittedSources:number;consumers:DataConsumer[];consumersRestricted:boolean;omittedConsumers:number;
  indexBuilds:{status:string;count:number}[];
  integration?:DataIntegrationAssetInfo;
}
export interface DataRowsQuery {page?:number;pageSize?:number;search?:string}
export interface DataRowPage {assetId:string;columns:DataColumn[];rows:{row:number;values:string[]}[];pagination:DataPagination;scope:'original'|'saved-sample'}
export type DataQueryOperator='eq'|'contains'|'gt'|'gte'|'lt'|'lte'|'notEmpty';
export interface DataQueryFilter {columnId:string;op:DataQueryOperator;value?:string}
export interface DataQueryInput {filters?:DataQueryFilter[];sort?:{columnId:string;direction:'asc'|'desc'};aggregate?:{kind:'count'|'sum'|'avg'|'min'|'max';columnId?:string};page?:number;pageSize?:number}
export interface DataQueryResult {assetId:string;columns:DataColumn[];rows:{row:number;values:string[]}[];pagination:DataPagination;aggregate:{kind:string;columnId:string|null;value:number|null;invalidRows:number}|null;scope:'original'|'saved-sample';complete:boolean}
export interface DataAssetUpdate {revision:number;name:string;description:string;status:DataAssetStatus;category:string}
/** Only task selections are caller supplied; dataset identity and coordinates are server resolved. */
export interface RegisterParsedFilesInput {
  requestId:string;taskId:string;taskRevision:number;modelRevision:number;
  files:{fileId:string;sheets:string[];includeDocument:boolean}[];previousAssetId?:string;
}
export interface ParsedFilesRegistration {
  requestId:string;taskId:string;taskRevision:number;modelRevision:number;
  registered:{fileId:string;sourceId:string|null;dataSetId:string;assetIds:string[];entities:{id:string;sheet:string;fields:string[]}[]}[];
}
export interface AssetVersion {assetId:string;name:string;rowCount:number;createdAt:string;current:boolean}
export interface DataCoverageItem {objectId:string;objectName:string;propertyId:string;propertyName:string;required:boolean;coveredBy:'binding'|'value-rule'|null}
export interface DataCoverageReport {items:DataCoverageItem[];summary:{objects:number;externalProperties:number;covered:number;uncovered:number}}
export interface DataFreshnessItem {id:string;name:string;lastSuccessAt:string|null;ageHours:number|null;stale:boolean}
export interface DataFreshnessReport {items:DataFreshnessItem[];stale:number;staleAfterHours:number}
export interface DataGovernanceReport {
  generatedAt:string;modelSource:'pg-snapshot'|'kernel';modelRevision:number|null;
  coverage:DataCoverageReport|null;coverageReason:string|null;
  freshness:DataFreshnessReport;
}
export type DataOperationSource='mapping'|'integration';
/** One row in the unified run centre: definition, run, attempt and receipt in a single shape. */
export interface DataOperation {
  source:DataOperationSource;id:string;kind:string;status:string;label:string;attempt:number;
  operationId:string|null;at:string;rowCount:number|null;problem:string|null;
}
export interface DataOperationList {items:DataOperation[];limit:number}
export interface DataServiceCall {id:string;at:string;principalId:string;surface:'semantic'|'kernel';method:string;path:string;status:number;durationMs:number;operationId:string|null}
export interface DataServiceCallList {items:DataServiceCall[];limit:number}
export interface DataColumnarColumn {id:string;name:string;type:'string'|'number'|'boolean'}
export type DataColumnarSourceKind='asset'|'dataset'|'mapping-result';
/** Snapshot creation sources: a table asset, an integration dataset's committed rows, or a committed mapping run. */
export type DataColumnarCreateInput=
  |{sourceKind:'asset';assetId:string}
  |{sourceKind:'dataset';datasetId:string}
  |{sourceKind:'mapping-result';mappingRunId:string};
export interface DataColumnarSnapshot {
  id:string;sourceKind:DataColumnarSourceKind;sourceId:string;sourceName:string;
  sha256:string;storageKey:string;rowCount:number;columns:DataColumnarColumn[];
  createdAt:string;verifiedAt:string|null;verifiedSha256:string|null;
}
export interface DataColumnarList {items:DataColumnarSnapshot[]}
export interface DataColumnarVerification {match:boolean;storedSha:string;recomputedSha:string;rowCount:number;checkedAt:string}
/** The Parquet object is content-addressed and deliberately retained; only the manifest row is removed. */
export interface DataColumnarDeleteReceipt {id:string;deleted:true;objectRetained:true}
export interface DataColumnarListQuery {sourceKind?:DataColumnarSourceKind}
export interface DataColumnarQueryResult {
  snapshotId:string;columns:DataColumnarColumn[];rows:{row:number;values:string[]}[];
  pagination:DataPagination;aggregate:{kind:string;columnId:string|null;value:number|null;invalidRows:number}|null;complete:boolean;
}
export interface DataService {
  register(input:RegisterParsedFilesInput,signal?:AbortSignal):Promise<ParsedFilesRegistration>;
  list(query?:DataCatalogQuery,signal?:AbortSignal):Promise<DataCatalog>;
  get(id:string,signal?:AbortSignal):Promise<DataAssetDetail>;
  /** Read-only asset -> mapping -> object/relation -> consumer traversal (HTTP data service only). */
  impact?(id:string,query?:DataImpactQuery,signal?:AbortSignal):Promise<DataImpactAnalysis>;
  rows(id:string,query?:DataRowsQuery,signal?:AbortSignal):Promise<DataRowPage>;
  query(id:string,input?:DataQueryInput,signal?:AbortSignal):Promise<DataQueryResult>;
  save(id:string,input:DataAssetUpdate,signal?:AbortSignal):Promise<DataAssetDetail>;
  favorite(id:string,favorite:boolean,signal?:AbortSignal):Promise<{favorite:boolean}>;
  versions(id:string,signal?:AbortSignal):Promise<{items:AssetVersion[]}>;
  operations(query?:{limit?:number},signal?:AbortSignal):Promise<DataOperationList>;
  governance(query?:{staleAfterHours?:number},signal?:AbortSignal):Promise<DataGovernanceReport>;
  serviceCalls(query?:{limit?:number},signal?:AbortSignal):Promise<DataServiceCallList>;
  exportColumnar(assetId:string,signal?:AbortSignal):Promise<DataColumnarSnapshot>;
  /** Create a snapshot from any supported source; `exportColumnar` stays as the asset-only alias. */
  createColumnar?(input:DataColumnarCreateInput,signal?:AbortSignal):Promise<DataColumnarSnapshot>;
  columnar(query?:DataColumnarListQuery,signal?:AbortSignal):Promise<DataColumnarList>;
  queryColumnar(id:string,input?:DataQueryInput,signal?:AbortSignal):Promise<DataColumnarQueryResult>;
  deleteColumnar?(id:string,signal?:AbortSignal):Promise<DataColumnarDeleteReceipt>;
  verifyColumnar?(id:string,signal?:AbortSignal):Promise<DataColumnarVerification>;
}
