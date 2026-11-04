import type {DataColumn,DataRowPage} from './data.ts';

export type DataJson = null|boolean|number|string|DataJson[]|{[key:string]:DataJson};
export type DataConnectorType = 'file'|'http-json'|'postgresql';
export type DataConnectorOperation = 'spec'|'check'|'discover'|'read'|'incremental'|'delete'|'upsert'|'write';
/** A connector operation is supported only when its declaration says true. */
export interface DataConnectorCapability {
  type:DataConnectorType;version:number;
  operations:Record<DataConnectorOperation,boolean>;
  pagination:'none'|'configurable'|'keyset';
  limits:Record<string,number>;
}
export interface DataConnectorRef {type:'http-json'|'postgresql';version:number}
export type DataHttpAuth = {kind:'none'}|{kind:'bearer';credentialRef:string}|{kind:'header';credentialRef:string;headerName:string};
export type DataHttpPagination = {kind:'none'}
  |{kind:'page'|'offset';parameter:string;sizeParameter:string;size:number;start:number}
  |{kind:'cursor';parameter:string;sizeParameter:string;size:number;nextCursorPath:string};
/** Paths use JSON Pointer, with an empty path selecting the response root. */
export interface DataHttpConfig {
  url:string;method:'GET'|'POST';query:Record<string,string>;body:DataJson;
  auth:DataHttpAuth;recordsPath:string;keyPath:string;
  pagination:DataHttpPagination;
}
export interface DataHttpField {name:string;path:string}
export interface DataHttpSourceInput {name:string;description:string;status:'active'|'disabled';config:DataHttpConfig}
export interface DataSourceCheck {
  revision:number;credentialVersion:number|null;checkedAt:string;
  fields:DataHttpField[];sampleCount:number;
}
export interface DataHttpSource extends DataHttpSourceInput {
  id:string;revision:number;createdAt:string;updatedAt:string;check:DataSourceCheck|null;
  connector:DataConnectorRef;capabilities:DataConnectorCapability;
}
export interface DataSourceList {
  items:DataHttpSource[];canManage:boolean;
  credentials:{id:string;name:string;version:number}[];
  allowedOrigins:string[];
  connectors:DataConnectorCapability[];
  allowedPostgresTargets:string[];
}
export interface DataSourceInspection extends DataSourceCheck {
  sourceId:string;columns:DataColumn[];rows:{row:number;values:string[]}[];
}
export interface DataSchedule {intervalMinutes:number;enabled:boolean}
export interface DataDatasetInput {
  name:string;description:string;sourceId:string;sourceRevision:number;
  mode:'copy'|'live';fields:DataHttpField[];status:'active'|'disabled';schedule?:DataSchedule;
}
export interface DataDatasetSchedule {datasetId:string;name:string;intervalMinutes:number;lastSuccessAt:string|null;nextDueAt:string|null;due:boolean}
export interface DataScheduleList {now:string;items:DataDatasetSchedule[]}
export interface DataDataset extends DataDatasetInput {
  id:string;revision:number;createdAt:string;updatedAt:string;
  currentRunId:string|null;lastQueryRunId:string|null;sourceName:string;
}
export type DataRunStatus='pending'|'running'|'succeeded'|'failed'|'cancelled'|'interrupted';
export interface DataIntegrationRun {
  id:string;datasetId:string;requestId:string;revision:number;
  kind:'sync'|'query';status:DataRunStatus;attempt:number;
  sourceRevision:number;datasetRevision:number;credentialVersion:number|null;
  startedAt:string;finishedAt:string|null;pageCount:number;rowCount:number;
  complete:boolean;error:{code:string;message:string}|null;canResume:boolean;
}
export interface DataIntegrationRunListItem extends DataIntegrationRun {datasetName:string}
export interface DataDatasetDetail {
  dataset:DataDataset;source:DataHttpSource;columns:DataColumn[];
  runs:DataIntegrationRun[];canManage:boolean;
}
export interface DataFileImportInput {requestId:string;files:{name:string;base64:string}[]}
export interface DataFileImportResult {requestId:string;assetIds:string[];reusedAssets:number}
export interface DataIntegrationService {
  schedules(signal?:AbortSignal):Promise<DataScheduleList>;
  sources(signal?:AbortSignal):Promise<DataSourceList>;
  createSource(input:DataHttpSourceInput&{requestId:string},signal?:AbortSignal):Promise<DataHttpSource>;
  saveSource(id:string,input:DataHttpSourceInput&{revision:number},signal?:AbortSignal):Promise<DataHttpSource>;
  inspectSource(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataSourceInspection>;
  datasets(signal?:AbortSignal):Promise<{items:DataDataset[];canManage:boolean}>;
  runs(query?:{page?:number;pageSize?:number;datasetId?:string;status?:DataRunStatus},signal?:AbortSignal):Promise<{items:DataIntegrationRunListItem[];page:number;pageSize:number;total:number}>;
  createDataset(input:DataDatasetInput&{requestId:string},signal?:AbortSignal):Promise<DataDatasetDetail>;
  saveDataset(id:string,input:DataDatasetInput&{revision:number},signal?:AbortSignal):Promise<DataDatasetDetail>;
  getDataset(id:string,signal?:AbortSignal):Promise<DataDatasetDetail>;
  startRun(id:string,input:{requestId:string;revision:number;kind:'sync'|'query'},signal?:AbortSignal):Promise<DataIntegrationRun>;
  getRun(id:string,signal?:AbortSignal):Promise<DataIntegrationRun>;
  cancelRun(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataIntegrationRun>;
  resumeRun(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataIntegrationRun>;
  rows(id:string,input?:{runId?:string;page?:number;pageSize?:number},signal?:AbortSignal):Promise<DataRowPage>;
  importFiles(input:DataFileImportInput,signal?:AbortSignal):Promise<DataFileImportResult>;
  connectors?(signal?:AbortSignal):Promise<{items:DataConnectorCapability[]}>;
}

/** Stable integration metadata attached to an asset, separate from file recognition evidence. */
export interface DataIntegrationAssetInfo {
  datasetId:string;sourceId:string;sourceName:string;mode:'copy'|'live';
  sourceRevision:number;currentRunId:string|null;lastQueryRunId:string|null;
}
