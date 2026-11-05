import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {RunRow} from './integration-records.ts';
import {sourceConnectorType} from './connector-capabilities.ts';
import {backfillLineageEvent,datasetLineageEvent,runLineageEvent,type BackfillLineageInput,type DatasetLineageInput,type LineageColumn,type LineageOutboxRecord,type LineageRunEventType} from './lineage-events.ts';

/**
 * Transactional outbox writer. Every call happens inside the same transaction as the business
 * change, so a rolled-back run/save/backfill leaves no event. The deterministic event id turns a
 * retried business write into `ON CONFLICT DO NOTHING`.
 */
export async function appendLineageEvent(tx:OntologyTransaction,workspaceId:string,event:LineageOutboxRecord):Promise<void>{
  const occurredAt=typeof event.payload.eventTime==='string'&&Number.isFinite(Date.parse(event.payload.eventTime))?event.payload.eventTime:new Date().toISOString();
  await tx.execute(sql`
    insert into metaontoos_data.event_outbox(workspace_id,id,occurred_at,event_type,aggregate_kind,aggregate_id,payload,status,attempts,available_at,created_at)
    values(${workspaceId},${event.id}::uuid,${occurredAt}::timestamptz,${event.eventType},${event.aggregateKind},${event.aggregateId},${JSON.stringify(event.payload)}::jsonb,'pending',0,now(),now())
    on conflict (workspace_id,id) do nothing`);
}

function runColumns(row:RunRow):LineageColumn[]{
  const columns=Array.isArray(row.checkpoint?.columns)&&row.checkpoint.columns.length
    ?row.checkpoint.columns
    :row.snapshot.fields.map((field,index)=>({id:'column-'+(index+1),column:index+1,name:field.name,types:{}}));
  return columns.map(column=>({name:column.name,types:column.types??{}}));
}

/** Map the immutable run evidence to an OpenLineage RunEvent. */
export function runEventRecord(workspaceId:string,row:RunRow,eventType:LineageRunEventType,eventTime=new Date().toISOString()):LineageOutboxRecord{
  const contract=row.checkpoint.contract,drift=row.checkpoint.drift,partition=row.snapshot.partition;
  return runLineageEvent({
    workspaceId,eventType,eventTime,
    runId:row.id,requestId:row.request_id,attempt:Number(row.attempt),kind:row.kind,datasetId:row.dataset_id,
    rowCount:Number(row.row_count),bytes:Number(row.total_bytes),
    source:{id:row.snapshot.source.id,connector:sourceConnectorType(row.snapshot.source)},
    columns:runColumns(row),
    ...(partition?{partition:{key:partition.key,columnId:partition.columnId,start:partition.start,endExclusive:partition.endExclusive}}:{}),
    ...(contract||drift?{quality:{...(contract?{contractResult:contract.result,changeCount:contract.changes.length}:{}),...(drift?{driftBlocking:drift.blocking}:{})}}:{}),
    errorCode:row.error?.code??null,
  });
}
export function appendRunEvent(tx:OntologyTransaction,workspaceId:string,row:RunRow,eventType:LineageRunEventType,eventTime?:string):Promise<void>{
  return appendLineageEvent(tx,workspaceId,runEventRecord(workspaceId,row,eventType,eventTime));
}

export function datasetEventRecord(input:DatasetLineageInput):LineageOutboxRecord{return datasetLineageEvent(input);}
export function appendDatasetEvent(tx:OntologyTransaction,input:DatasetLineageInput):Promise<void>{
  return appendLineageEvent(tx,input.workspaceId,datasetLineageEvent(input));
}

export function appendBackfillEvent(tx:OntologyTransaction,input:BackfillLineageInput):Promise<void>{
  return appendLineageEvent(tx,input.workspaceId,backfillLineageEvent(input));
}
