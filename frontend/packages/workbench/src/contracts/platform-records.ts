/** Platform record maintenance over the semantic kernel write path. */
export interface PlatformRecordModelRef {modelId:string;version:string;digest:string}
export type PlatformRecordValues = Record<string,string|number|boolean>;
export interface PlatformRecordSource {
  kind:'http-snapshot'|'file-asset';
  datasetId:string;
  row:number;
  mappingRunId:string;
  assetId?:string;
  runId?:string;
}
export interface PlatformRecord {
  objectId:string;
  typeId:string;
  model:PlatformRecordModelRef;
  revision:number;
  values:PlatformRecordValues;
  source?:PlatformRecordSource;
}
export interface PlatformRecordRevision {
  revision:number;
  typeId:string;
  model:PlatformRecordModelRef;
  values:PlatformRecordValues;
  source?:PlatformRecordSource;
}
export interface PlatformRecordWriteInput {
  objectId:string;
  values:PlatformRecordValues;
  expectedRevision:number;
  operationId:string;
}
export interface PlatformRecordWriteResult {
  state:'committed';
  operationId:string;
  receipt:{kind:'putObject';entityId:string;revision:number};
  model:PlatformRecordModelRef;
  record:PlatformRecord;
  /** True when the kernel replayed an existing operation instead of creating another revision. */
  replayed:boolean;
}
export interface PlatformRecordHistory {
  objectId:string;
  typeId:string;
  limit:number;
  /** True when the response hit the requested limit; older revisions may exist. */
  truncated:boolean;
  revisions:PlatformRecordRevision[];
}
export interface PlatformRecordsService {
  write(typeId:string,input:PlatformRecordWriteInput,signal?:AbortSignal):Promise<PlatformRecordWriteResult>;
  read(typeId:string,objectId:string,signal?:AbortSignal):Promise<PlatformRecord|null>;
  history(typeId:string,objectId:string,signal?:AbortSignal):Promise<PlatformRecordHistory>;
  /** The kernel has no delete command yet; the implementation always rejects with an explicit code. */
  remove(typeId:string,objectId:string,signal?:AbortSignal):Promise<never>;
}
