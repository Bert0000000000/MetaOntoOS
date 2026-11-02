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
export interface DataService {
  register(input:RegisterParsedFilesInput,signal?:AbortSignal):Promise<ParsedFilesRegistration>;
  list(query?:DataCatalogQuery,signal?:AbortSignal):Promise<DataCatalog>;
  get(id:string,signal?:AbortSignal):Promise<DataAssetDetail>;
  rows(id:string,query?:DataRowsQuery,signal?:AbortSignal):Promise<DataRowPage>;
  query(id:string,input?:DataQueryInput,signal?:AbortSignal):Promise<DataQueryResult>;
  save(id:string,input:DataAssetUpdate,signal?:AbortSignal):Promise<DataAssetDetail>;
  favorite(id:string,favorite:boolean,signal?:AbortSignal):Promise<{favorite:boolean}>;
  versions(id:string,signal?:AbortSignal):Promise<{items:AssetVersion[]}>;
}
