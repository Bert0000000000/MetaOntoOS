import {createHash,randomBytes} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {DataConnectorCapability,DataConnectorRef,DataContractComparison,DataDataset,DataDatasetContract,DataDatasetInput,DataDatasetSchema,DataHttpSource,DataHttpSourceInput,DataHttpField,DataIncrementalCheckpoint,DataIncrementalConfig,DataIntegrationRun,DataPostgresCheck,DataPostgresSelection,DataPostgresSource,DataPostgresSourceInput,DataQualityCheck,DataQualityPolicy,DataQualityRule,DataSchemaDriftReport,DataSourceCheck,DataSourceOperation,DataSourceOperationReceipt,DataSloEvaluation} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import type {DataColumn} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import {connectorRef,sourceCapability,sourceConnectorType} from './connector-capabilities.ts';
import {summarizeQualityCheck} from './dataset-quality.ts';
import {summarizeSloEvaluation} from './dataset-slo.ts';

export const integrationLimits={pages:20,rows:2000,bytes:8*1024*1024,runMs:60000,active:2,attempts:3};
export const integrationRecords=<T>(result:unknown)=>result as T[];
const canonicalInput=(value:unknown):unknown=>Array.isArray(value)?value.map(canonicalInput):value!==null&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonicalInput(item)])):value;
export const integrationHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(canonicalInput(value))).digest('hex');
export const newDatasetId=()=>randomBytes(32).toString('hex');
export const integrationConflict=():never=>{throw new DomainError('配置或运行已变化，请重新读取并核对。',409,'REVISION_CONFLICT');};
export const integrationInvalid=(message='数据集成请求格式无效。'):never=>{throw new DomainError(message,422,'INVALID_DATA_INTEGRATION_REQUEST');};
export function integrationObject(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))integrationInvalid();return value as Record<string,unknown>;}
export function integrationUuid(value:unknown):string{if(typeof value!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value))integrationInvalid('请求或来源标识格式无效。');return value as string;}
export function integrationDatasetId(value:unknown):string{if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))integrationInvalid('数据集标识格式无效。');return value as string;}
export function integrationRevision(value:unknown):number{if(!Number.isSafeInteger(value)||Number(value)<0)integrationInvalid('修订号格式无效。');return Number(value);}
export type SourcePayload=(DataHttpSourceInput|DataPostgresSourceInput)&{check?:DataSourceCheck|DataPostgresCheck|null;connector?:DataConnectorRef;capabilities?:DataConnectorCapability;operations?:DataSourceOperation[];operationReceipts?:DataSourceOperationReceipt[];operationReceiptsEvicted?:number};
export interface SourceRow {id:string;revision:string|number;payload:SourcePayload;created_at:Date|string;updated_at:Date|string;creation_fingerprint?:string}
/** Request-only control keys never enter the stored payload; the derived contract does. */
export type DatasetStoredInput=Omit<DataDatasetInput,'contract'|'acknowledgeBreakingContract'|'contractApprovalReason'>;
export function storedDatasetInput(input:DataDatasetInput):DatasetStoredInput{
  const {contract:_contract,acknowledgeBreakingContract:_acknowledge,contractApprovalReason:_reason,...stored}=input;return stored;
}
/** Server-owned `schema`, `checkpoint`, contract and quality evidence live in the same payload JSON (no migration). */
export type DatasetPayload=DatasetStoredInput&{schema?:DataDatasetSchema;checkpoint?:DataIncrementalCheckpoint;contract?:DataDatasetContract;contractHistory?:DataDatasetContract[];contractCheck?:DataContractComparison;qualityRules?:DataQualityRule[];qualityPolicy?:DataQualityPolicy;qualityCheck?:DataQualityCheck;sloEvaluation?:DataSloEvaluation;sloHistory?:DataSloEvaluation[]};
export interface DatasetRow {id:string;source_id:string;revision:string|number;payload:DatasetPayload;current_run_id:string|null;last_query_run_id:string|null;current_count:number;current_columns:DataColumn[];created_at:Date|string;updated_at:Date|string;source_name?:string;creation_fingerprint?:string}
export interface RunIncremental {
  config:DataIncrementalConfig;
  watermark:{name:string;udtName:string};
  orderKeys:{name:string;udtName:string}[];
  from:DataIncrementalCheckpoint;
  baseRunId:string|null;
  baseRows:number;
}
export interface RunPartition {key:string;columnId:string;start:string;endExclusive:string}
export interface RunPartitionEvidence extends RunPartition {kept:number;dropped:number;emptyPartition?:boolean}
export interface RunSnapshot {source:DataHttpSource|DataPostgresSource;fields:DataHttpField[];mode:'copy'|'live';columns:DataColumn[];actorId:string;postgres?:DataPostgresSelection;incremental?:RunIncremental;postgresSchema?:DataDatasetSchema;acknowledgeDrift?:boolean;contract?:DataDatasetContract;partition?:RunPartition}
export interface RunIncrementalEvidence {from:DataIncrementalCheckpoint;to:DataIncrementalCheckpoint|null;rows:number;checkpoint:DataIncrementalCheckpoint|null;cursor:string|null}
export interface RunCheckpoint {index:number;cursor:string|null;seenCursors:string[];columns:DataColumn[];done?:boolean;baseRunId?:string|null;baseRows?:number;createdAgainstRunId?:string|null;incremental?:RunIncrementalEvidence;drift?:DataSchemaDriftReport;contract?:DataContractComparison;partition?:RunPartitionEvidence}
export interface RunRow {id:string;dataset_id:string;request_id:string;request_fingerprint:string;revision:string|number;kind:'sync'|'query';status:DataIntegrationRun['status'];actor_id:string;source_revision:string|number;dataset_revision:string|number;credential_version:string|number|null;partition_key?:string|null;snapshot:RunSnapshot;checkpoint:RunCheckpoint;attempt:number;page_count:number;row_count:number;total_bytes:number;response_bytes:number;elapsed_ms:number;complete:boolean;error:DataIntegrationRun['error'];resumable:boolean;cancel_requested:boolean;started_at:Date|string;finished_at:Date|string|null;lease_owner:string;lease_until:Date|string;attempt_deadline:Date|string}
/** Bounded counts only; receipt bodies never enter the list/detail view. */
function operationSummary(payload:SourcePayload):DataHttpSource['operationSummary']{
 const operations=Array.isArray(payload.operations)?payload.operations.length:0,receipts=Array.isArray(payload.operationReceipts)?payload.operationReceipts:[];
 if(!operations&&!receipts.length)return undefined;
 const unknown=receipts.filter(receipt=>receipt?.status==='unknown').length;
 const times=receipts.map(receipt=>Date.parse(String(receipt?.finishedAt??''))).filter(Number.isFinite);
 return {operations,receipts:receipts.length,unknownReceipts:unknown,lastReceiptAt:times.length?new Date(Math.max(...times)).toISOString():null,receiptsEvicted:Number(payload.operationReceiptsEvicted??0)};
}
export function sourceView(row:SourceRow):DataHttpSource|DataPostgresSource{
  const {operationReceipts:_receipts,operationReceiptsEvicted:_evicted,...stored}=row.payload;
  const connector=connectorRef(stored),capabilities=sourceCapability(stored),base={...stored,id:row.id,revision:Number(row.revision),createdAt:new Date(row.created_at).toISOString(),updatedAt:new Date(row.updated_at).toISOString(),connector,capabilities,check:stored.check??null};
  const summary=operationSummary(row.payload),withSummary={...base,...(summary?{operationSummary:summary}:{})};
  return (sourceConnectorType(stored)==='postgresql'?withSummary:{...withSummary,connector:{type:'http-json',version:connector.version},check:stored.check??null}) as DataHttpSource|DataPostgresSource;
}
/**
 * List and detail views share the head contract and bounded quality/SLO summaries; the histories
 * and evidence lists are detail-only and come from dedicated endpoints.
 */
export const datasetView=(row:DatasetRow):DataDataset=>{
  const {contractHistory:_history,qualityCheck,sloEvaluation:_sloEvaluation,sloHistory:_sloHistory,...payload}=row.payload;
  const summary=summarizeQualityCheck(qualityCheck,payload.qualityRules??[],payload.contract?.version??0);
  // A dataset without SLO configuration omits the key entirely instead of reporting a status.
  const sloSummary=payload.slo?summarizeSloEvaluation(_sloEvaluation,payload.slo)??null:undefined;
  return {...payload,qualityCheck:summary??null,...(sloSummary!==undefined?{sloEvaluation:sloSummary}:{}),id:row.id,revision:Number(row.revision),sourceName:row.source_name??'',currentRunId:row.current_run_id,lastQueryRunId:row.last_query_run_id,createdAt:new Date(row.created_at).toISOString(),updatedAt:new Date(row.updated_at).toISOString()};
};
export const runView=(row:RunRow):DataIntegrationRun=>({
 id:row.id,datasetId:row.dataset_id,requestId:row.request_id,revision:Number(row.revision),kind:row.kind,status:row.status,attempt:row.attempt,batchId:row.request_id,
 sourceRevision:Number(row.source_revision),datasetRevision:Number(row.dataset_revision),credentialVersion:row.credential_version===null?null:Number(row.credential_version),
 startedAt:new Date(row.started_at).toISOString(),finishedAt:row.finished_at?new Date(row.finished_at).toISOString():null,pageCount:row.page_count,rowCount:row.row_count,durationMs:Number(row.elapsed_ms),
 sourceSnapshot:{sourceId:row.snapshot.source.id,sourceRevision:Number(row.source_revision),datasetRevision:Number(row.dataset_revision),mode:row.snapshot.mode,digest:integrationHash(row.snapshot.source),fieldCount:row.snapshot.fields.length,columnCount:row.snapshot.columns.length},
 complete:row.complete,error:row.error,
 canResume:row.resumable&&['failed','interrupted'].includes(row.status)&&row.attempt<integrationLimits.attempts,
 ...(row.partition_key?{partitionKey:row.partition_key}:row.snapshot.partition?{partitionKey:row.snapshot.partition.key}:{}),
 ...(row.checkpoint.incremental?{incremental:{from:row.checkpoint.incremental.from,to:row.checkpoint.incremental.to,rows:row.checkpoint.incremental.rows,checkpoint:row.checkpoint.incremental.checkpoint}}:{}),
 ...(row.checkpoint.drift?{drift:row.checkpoint.drift}:{}),
 ...(row.checkpoint.contract?{contract:row.checkpoint.contract}:{}),
});

export interface ScheduleDataset {id:string;name:string;intervalMinutes:number;lastSuccessAt:string|null}
export interface ScheduleState {datasetId:string;name:string;revision:number;enabled:boolean;intervalMinutes:number;lastSuccessAt:string|null}
export interface DatasetScheduleItem {datasetId:string;name:string;intervalMinutes:number;lastSuccessAt:string|null;nextDueAt:string|null;due:boolean;slot:string;dueAt:string|null;requestId:string}
/** A UUID-shaped but reproducible request id: one due slot maps to exactly one run request. */
export function scheduleRequestId(datasetId:string,slot:string):string{const digest=integrationHash([datasetId,slot]);return `${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-8${digest.slice(17,20)}-${digest.slice(20,32)}`;}
/**
 * Pure due-time computation: the scheduler itself is external and calls the idempotent startRun.
 * A schedule that has succeeded once stays on `lastSuccessAt + interval` until another success
 * advances it, so repeated polls of the same missed slot keep the same requestId.
 */
export function datasetSchedules(datasets:ScheduleDataset[],now:Date):{now:string;items:DatasetScheduleItem[]}{
 const items=datasets.map(dataset=>{
  const interval=dataset.intervalMinutes*60_000,last=dataset.lastSuccessAt===null?NaN:Date.parse(dataset.lastSuccessAt),valid=Number.isFinite(interval)&&interval>0;
  const next=valid&&Number.isFinite(last)?new Date(last+interval).toISOString():null;
  // A schedule that never succeeded has no anchor; use the interval-aligned clock slot instead.
  const slot=!valid?'':next??new Date(Math.floor(now.getTime()/interval)*interval).toISOString();
  const due=valid&&(next===null||Date.parse(next)<=now.getTime());
  return {datasetId:dataset.id,name:dataset.name,intervalMinutes:dataset.intervalMinutes,lastSuccessAt:dataset.lastSuccessAt,nextDueAt:next,due,slot,dueAt:due?slot:null,requestId:scheduleRequestId(dataset.id,slot)};
 });
 return {now:now.toISOString(),items};
}
