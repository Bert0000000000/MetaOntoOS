import {createHash} from 'node:crypto';

/**
 * OpenLineage-compatible event construction. This module is pure: it never reads the database and
 * never includes credentials or raw row values. The outbox row is written by `lineage-outbox.ts`
 * in the same transaction as the business change.
 *
 * Mapping choices (documented in docs/development/2026-11-05-r6c-openlineage.md):
 * - run lifecycle (create/execute/succeed/fail/cancel) -> RunEvent START/RUNNING/COMPLETE/FAIL/ABORT
 * - dataset save that changes the structure or the contract version -> DatasetEvent (DATASET)
 * - backfill request create/finish/cancel -> RunEvent whose job is `backfill:<datasetId>` and whose
 *   run id is the deterministic backfill request id. Partition runs do not carry a parent facet;
 *   the backfill event is the independent orchestration record.
 * - scheduler dispatch success/failure is not mapped to a RunEvent: it is a trigger ledger and the
 *   run it creates already emits the real lifecycle event.
 */
export type LineageEventType='START'|'RUNNING'|'COMPLETE'|'FAIL'|'ABORT'|'DATASET';
export type LineageRunEventType=Exclude<LineageEventType,'DATASET'>;
export type LineageAggregateKind='run'|'dataset'|'backfill';

export const LINEAGE_PRODUCER=`metaontoos/${process.env.METAONTOOS_VERSION??'0.1.0'}`;
export const RUN_EVENT_SCHEMA_URL='https://openlineage.io/spec/2-0-1/OpenLineage.json#/$defs/RunEvent';
export const DATASET_EVENT_SCHEMA_URL='https://openlineage.io/spec/2-0-1/OpenLineage.json#/$defs/DatasetEvent';
/** Hard bound enforced again by migration 0042 (`octet_length(payload::text) <= 65536`). */
export const LINEAGE_PAYLOAD_LIMIT=64*1024;

const SCHEMA_FACET='https://openlineage.io/spec/facets/1-0-0/SchemaDatasetFacet.json';
const DATASOURCE_FACET='https://openlineage.io/spec/facets/1-0-0/DatasourceDatasetFacet.json';
const QUALITY_FACET='https://openlineage.io/spec/facets/1-0-1/DataQualityMetricsInputDatasetFacet.json';
const ERROR_FACET='https://openlineage.io/spec/facets/1-0-0/ErrorMessageRunFacet.json';
const PARTITION_FACET='https://metaontoos.dev/facets/PartitionDatasetFacet.json';
const RUN_FACET='https://metaontoos.dev/facets/MetaOntoOSRunFacet.json';
const CONTRACT_FACET='https://metaontoos.dev/facets/MetaOntoOSContractFacet.json';

export interface LineageOutboxRecord {
  id:string;
  eventType:LineageEventType;
  aggregateKind:LineageAggregateKind;
  aggregateId:string;
  payload:Record<string,unknown>;
}
export interface LineageColumn {name:string;type?:string;types?:Record<string,number>}
export interface LineageSourceRef {id:string;connector:'http-json'|'postgresql'}
export interface LineagePartition {key:string;columnId?:string;start?:string;endExclusive?:string}
export interface LineageQuality {contractResult?:string;changeCount?:number;driftBlocking?:boolean}

export interface RunLineageInput {
  workspaceId:string;
  eventType:LineageRunEventType;
  eventTime:string;
  runId:string;
  requestId:string;
  attempt:number;
  kind:'sync'|'query';
  datasetId:string;
  rowCount:number;
  bytes:number;
  source:LineageSourceRef;
  columns:LineageColumn[];
  partition?:LineagePartition;
  quality?:LineageQuality;
  errorCode?:string|null;
}
export interface DatasetLineageInput {
  workspaceId:string;
  eventTime:string;
  datasetId:string;
  revision:number;
  source:LineageSourceRef;
  columns:LineageColumn[];
  contract:{version:number;compatPolicy:string;primaryKey:string[]};
  historyVersions?:number;
}
export interface BackfillLineageInput {
  workspaceId:string;
  eventType:'START'|'COMPLETE'|'FAIL'|'ABORT';
  eventTime:string;
  backfillId:string;
  requestId:string;
  datasetId:string;
  startDate:string;
  endDate:string;
  counts:Record<string,number>;
}

/** UUID-shaped but reproducible: the same business transition always yields the same event id. */
export function lineageEventId(parts:(string|number)[]):string{
  const digest=createHash('sha256').update(JSON.stringify(['metaontoos-lineage',...parts])).digest('hex');
  return `${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-8${digest.slice(17,20)}-${digest.slice(20,32)}`;
}
const size=(value:unknown):number=>Buffer.byteLength(JSON.stringify(value),'utf8');
const bound=(value:string,limit:number):string=>value.length<=limit?value:value.slice(0,Math.max(0,limit-1))+'…';
const count=(value:number):number=>Number.isFinite(value)?Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.trunc(value))):0;

function columnType(column:LineageColumn):string{
  if(column.type)return bound(column.type,60);
  const entries=Object.entries(column.types??{}).filter(([,value])=>Number.isFinite(value)&&value>0).sort((left,right)=>right[1]-left[1]||left[0].localeCompare(right[0]));
  return entries.length?bound(entries[0]![0],60):'unknown';
}
function schemaFacet(columns:LineageColumn[],capacity:number):Record<string,unknown>{
  const fields=columns.slice(0,capacity).map(column=>({name:bound(column.name,200),type:columnType(column)}));
  return {_producer:LINEAGE_PRODUCER,_schemaURL:SCHEMA_FACET,fields,...(fields.length<columns.length?{_truncated:true}:{})};
}
const dataSourceFacet=(source:LineageSourceRef):Record<string,unknown>=>({_producer:LINEAGE_PRODUCER,_schemaURL:DATASOURCE_FACET,name:source.connector,uri:`metaontoos://data-source/${bound(source.id,200)}`});

function runFacets(input:RunLineageInput,includeQuality:boolean):Record<string,unknown>{
  const run:Record<string,unknown>={
    _producer:LINEAGE_PRODUCER,
    _schemaURL:RUN_FACET,
    kind:input.kind,
    attempt:count(input.attempt),
    rowCount:count(input.rowCount),
    bytes:count(input.bytes),
    ...(input.partition?{partitionKey:input.partition.key}:{}),
    ...(input.quality?.contractResult?{contractResult:input.quality.contractResult,changeCount:count(input.quality.changeCount??0)}:{}),
    ...(input.quality?.driftBlocking!==undefined?{driftBlocking:input.quality.driftBlocking}:{}),
  };
  const facets:Record<string,unknown>={metaontoos_run:run};
  if(includeQuality&&input.quality)facets.dataQualityMetrics={_producer:LINEAGE_PRODUCER,_schemaURL:QUALITY_FACET,rowCount:count(input.rowCount),bytes:count(input.bytes)};
  if(input.errorCode)facets.errorMessage={_producer:LINEAGE_PRODUCER,_schemaURL:ERROR_FACET,message:bound(input.errorCode,80),programmingLanguage:'TypeScript'};
  return facets;
}
function runPayload(input:RunLineageInput,capacity:number,quality:boolean):{payload:Record<string,unknown>;truncated:boolean}{
  const namespace=`metaontoos:${bound(input.workspaceId,100)}`,name=`dataset:${bound(input.datasetId,64)}`;
  const schema=schemaFacet(input.columns,capacity),truncated=capacity<input.columns.length||(!quality&&Boolean(input.quality));
  const inputFacets:Record<string,unknown>={schema,dataSource:dataSourceFacet(input.source)};
  const outputFacets:Record<string,unknown>={schema};
  if(input.partition)outputFacets.partition={_producer:LINEAGE_PRODUCER,_schemaURL:PARTITION_FACET,unit:'day',key:input.partition.key,...(input.partition.columnId?{columnId:input.partition.columnId}:{}),...(input.partition.start?{start:input.partition.start}:{}),...(input.partition.endExclusive?{endExclusive:input.partition.endExclusive}:{})};
  return {payload:{eventTime:input.eventTime,eventType:input.eventType,run:{runId:input.runId,facets:runFacets(input,quality)},job:{namespace,name,facets:{metaontoos_job:{_producer:LINEAGE_PRODUCER,kind:input.kind,discriminator:'run'}}},inputs:[{namespace,name,facets:inputFacets}],outputs:[{namespace,name,facets:outputFacets}],producer:LINEAGE_PRODUCER,schemaURL:RUN_EVENT_SCHEMA_URL},truncated};
}
/** Progressively drop optional facets/columns; the final shape is always far below the bound. */
const capacities:[number,boolean][]=[[1000,true],[200,false],[50,false],[10,false],[0,false]];
export function runLineageEvent(input:RunLineageInput):LineageOutboxRecord{
  let last:{payload:Record<string,unknown>;truncated:boolean}|null=null;
  for(const [capacity,quality]of capacities){
    last=runPayload(input,capacity,quality);
    if(size(last.payload)<=LINEAGE_PAYLOAD_LIMIT)break;
  }
  const payload=last!.truncated?{...last!.payload,_truncated:true}:last!.payload;
  return {id:lineageEventId(['run',input.workspaceId,input.requestId,count(input.attempt),input.eventType]),eventType:input.eventType,aggregateKind:'run',aggregateId:input.runId,payload};
}

function datasetPayload(input:DatasetLineageInput,capacity:number):{payload:Record<string,unknown>;truncated:boolean}{
  const namespace=`metaontoos:${bound(input.workspaceId,100)}`,name=`dataset:${bound(input.datasetId,64)}`,schema=schemaFacet(input.columns,capacity);
  return {payload:{eventTime:input.eventTime,eventType:'DATASET',producer:LINEAGE_PRODUCER,schemaURL:DATASET_EVENT_SCHEMA_URL,dataset:{namespace,name,facets:{schema,dataSource:dataSourceFacet(input.source),metaontoos_contract:{_producer:LINEAGE_PRODUCER,_schemaURL:CONTRACT_FACET,version:count(input.contract.version),compatPolicy:bound(input.contract.compatPolicy,40),columnCount:input.columns.length,primaryKey:[...input.contract.primaryKey].slice(0,64).map(value=>bound(value,200)),...(input.historyVersions!==undefined?{historyVersions:count(input.historyVersions)}:{})}}}},truncated:capacity<input.columns.length};
}
export function datasetLineageEvent(input:DatasetLineageInput):LineageOutboxRecord{
  let last:{payload:Record<string,unknown>;truncated:boolean}|null=null;
  for(const capacity of [1000,200,50,10,0]){
    last=datasetPayload(input,capacity);
    if(size(last.payload)<=LINEAGE_PAYLOAD_LIMIT)break;
  }
  const payload=last!.truncated?{...last!.payload,_truncated:true}:last!.payload;
  return {id:lineageEventId(['dataset',input.workspaceId,input.datasetId,count(input.revision),count(input.contract.version)]),eventType:'DATASET',aggregateKind:'dataset',aggregateId:input.datasetId,payload};
}

export function backfillLineageEvent(input:BackfillLineageInput):LineageOutboxRecord{
  const namespace=`metaontoos:${bound(input.workspaceId,100)}`,name=`dataset:${bound(input.datasetId,64)}`;
  const payload:Record<string,unknown>={eventTime:input.eventTime,eventType:input.eventType,producer:LINEAGE_PRODUCER,schemaURL:RUN_EVENT_SCHEMA_URL,run:{runId:input.requestId,facets:{metaontoos_backfill:{_producer:LINEAGE_PRODUCER,startDate:input.startDate,endDate:input.endDate,counts:Object.fromEntries(Object.entries(input.counts).map(([key,value])=>[bound(key,40),count(value)]))}}},job:{namespace,name,facets:{metaontoos_job:{_producer:LINEAGE_PRODUCER,kind:'backfill',discriminator:'backfill'}}},inputs:[{namespace,name,facets:{}}],outputs:[]};
  return {id:lineageEventId(['backfill',input.workspaceId,input.requestId,input.eventType]),eventType:input.eventType,aggregateKind:'backfill',aggregateId:input.backfillId,payload};
}
