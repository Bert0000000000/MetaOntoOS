import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DATASET_EVENT_SCHEMA_URL,LINEAGE_PAYLOAD_LIMIT,LINEAGE_PRODUCER,RUN_EVENT_SCHEMA_URL,backfillLineageEvent,datasetLineageEvent,lineageEventId,runLineageEvent,type LineageColumn,type RunLineageInput} from '../src/data/lineage-events.ts';

const workspace='workspace-openlineage',datasetId='a'.repeat(64),runId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222',eventTime='2026-11-05T12:00:00.000Z';
const columns:LineageColumn[]=[{name:'id',types:{integer:2}},{name:'name',types:{text:1,varchar:1}}];
const base:RunLineageInput={
  workspaceId:workspace,eventType:'START',eventTime,runId,requestId,attempt:0,kind:'sync',datasetId,rowCount:0,bytes:0,
  source:{id:'33333333-3333-4333-8333-333333333333',connector:'postgresql'},columns,
};
const payload=(value:unknown)=>JSON.stringify(value);

test('a run START event carries the OpenLineage run/job/dataset skeleton and declared schema/dataSource facets',()=>{
  const event=runLineageEvent(base),value=event.payload as any,namespace=`metaontoos:${workspace}`,name=`dataset:${datasetId}`;
  assert.equal(event.aggregateKind,'run');assert.equal(event.aggregateId,runId);assert.equal(event.eventType,'START');
  assert.equal(value.eventType,'START');assert.equal(value.eventTime,eventTime);assert.equal(value.producer,LINEAGE_PRODUCER);assert.match(value.producer,/^metaontoos\//);assert.equal(value.schemaURL,RUN_EVENT_SCHEMA_URL);
  assert.equal(value.run.runId,runId);assert.equal(value.job.namespace,namespace);assert.equal(value.job.name,name);
  assert.equal(value.inputs.length,1);assert.equal(value.outputs.length,1);assert.equal(value.inputs[0].namespace,namespace);assert.equal(value.inputs[0].name,name);
  const schema=value.inputs[0].facets.schema,source=value.inputs[0].facets.dataSource;
  assert.equal(schema._producer,LINEAGE_PRODUCER);assert.deepEqual(schema.fields,[{name:'id',type:'integer'},{name:'name',type:'text'}]);
  assert.equal(source.name,'postgresql');assert.equal(source.uri,'metaontoos://data-source/33333333-3333-4333-8333-333333333333');
  assert.equal(value._truncated,undefined);
});

test('COMPLETE/FAIL carry counts, contract evidence and only the error code, never a raw message or credential',()=>{
  const complete=runLineageEvent({...base,eventType:'COMPLETE',rowCount:42,bytes:900,quality:{contractResult:'ADDITIVE',changeCount:2},partition:{key:'2026-11-04',columnId:'column-1',start:'2026-11-04T00:00:00.000Z',endExclusive:'2026-11-05T00:00:00.000Z'}});
  const value=complete.payload as any,quality=value.run.facets.dataQualityMetrics,partition=value.outputs[0].facets.partition;
  assert.equal(quality.rowCount,42);assert.equal(quality.bytes,900);assert.equal(value.run.facets.metaontoos_run.contractResult,'ADDITIVE');assert.equal(value.run.facets.metaontoos_run.changeCount,2);
  assert.equal(partition.key,'2026-11-04');assert.equal(partition.unit,'day');assert.equal(partition.columnId,'column-1');
  const failed=runLineageEvent({...base,eventType:'FAIL',errorCode:'DATA_SOURCE_CHECK_REQUIRED',quality:{driftBlocking:true}});
  const failedValue=failed.payload as any;
  assert.equal(failedValue.run.facets.errorMessage.message,'DATA_SOURCE_CHECK_REQUIRED');assert.equal(failedValue.run.facets.metaontoos_run.driftBlocking,true);
  assert.equal(value.run.facets.errorMessage,undefined);
  assert.doesNotMatch(payload(complete),/secret|password|credential/i);
});

test('event ids are deterministic per business transition and differ across attempts/types',()=>{
  assert.equal(runLineageEvent(base).id,runLineageEvent({...base}).id);
  assert.notEqual(runLineageEvent(base).id,runLineageEvent({...base,eventType:'RUNNING'}).id);
  assert.notEqual(runLineageEvent(base).id,runLineageEvent({...base,attempt:1}).id);
  assert.match(lineageEventId(['run',workspace]),/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
});

test('oversized runs are truncated to bounded facets and explicitly marked',()=>{
  const wide=Array.from({length:1000},(_,index)=>({name:'column-'+index+'-'+'x'.repeat(80),types:{'character varying':index+1}}));
  const event=runLineageEvent({...base,columns:wide}),raw=payload(event.payload),value=event.payload as any;
  assert.ok(Buffer.byteLength(raw,'utf8')<=LINEAGE_PAYLOAD_LIMIT,`payload is ${Buffer.byteLength(raw,'utf8')} bytes`);
  assert.equal(value._truncated,true);
  assert.equal(value.inputs[0].facets.schema._truncated,true);
  assert.ok(value.inputs[0].facets.schema.fields.length<wide.length);
  assert.equal(value.run.runId,runId);assert.equal(value.job.name,`dataset:${datasetId}`);assert.equal(value.eventType,base.eventType);
  assert.equal(value.eventTime,eventTime);
});

test('a dataset save event carries the schema and contract version facets',()=>{
  const event=datasetLineageEvent({workspaceId:workspace,eventTime,datasetId,revision:3,source:{id:'33333333-3333-4333-8333-333333333333',connector:'http-json'},columns:[{name:'编号',type:'unknown'}],contract:{version:2,compatPolicy:'strict',primaryKey:[]},historyVersions:1});
  const value=event.payload as any;
  assert.equal(event.eventType,'DATASET');assert.equal(event.aggregateKind,'dataset');assert.equal(event.aggregateId,datasetId);
  assert.equal(value.eventType,'DATASET');assert.equal(value.schemaURL,DATASET_EVENT_SCHEMA_URL);assert.equal(value.dataset.namespace,`metaontoos:${workspace}`);assert.equal(value.dataset.name,`dataset:${datasetId}`);
  assert.equal(value.dataset.facets.metaontoos_contract.version,2);assert.equal(value.dataset.facets.metaontoos_contract.historyVersions,1);
  assert.deepEqual(value.dataset.facets.schema.fields,[{name:'编号',type:'unknown'}]);
  assert.equal(value.dataset.facets.dataSource.name,'http-json');
  assert.equal(datasetLineageEvent({workspaceId:workspace,eventTime,datasetId,revision:3,source:{id:'33333333-3333-4333-8333-333333333333',connector:'http-json'},columns:[],contract:{version:2,compatPolicy:'strict',primaryKey:[]}}).id,datasetLineageEvent({workspaceId:workspace,eventTime:'2026-11-05T13:00:00.000Z',datasetId,revision:3,source:{id:'33333333-3333-4333-8333-333333333333',connector:'http-json'},columns:[],contract:{version:2,compatPolicy:'strict',primaryKey:[]}}).id,'the same dataset revision/version is one event');
});

test('a backfill event uses the deterministic backfill request id as its run and records bounded counts',()=>{
  const event=backfillLineageEvent({workspaceId:workspace,eventType:'COMPLETE',eventTime,backfillId:'44444444-4444-4444-8444-444444444444',requestId,datasetId,startDate:'2026-11-10',endDate:'2026-11-13',counts:{queued:0,running:0,succeeded:3,failed:0,cancelled:0}});
  const value=event.payload as any;
  assert.equal(event.aggregateKind,'backfill');assert.equal(event.aggregateId,'44444444-4444-4444-8444-444444444444');assert.equal(value.run.runId,requestId);
  assert.equal(value.job.name,`dataset:${datasetId}`);assert.equal(value.job.facets.metaontoos_job.kind,'backfill');
  assert.deepEqual(value.run.facets.metaontoos_backfill.counts,{queued:0,running:0,succeeded:3,failed:0,cancelled:0});
  assert.equal(event.id,backfillLineageEvent({workspaceId:workspace,eventType:'COMPLETE',eventTime:'2026-11-05T14:00:00.000Z',backfillId:'44444444-4444-4444-8444-444444444444',requestId,datasetId,startDate:'2026-11-10',endDate:'2026-11-13',counts:{queued:0,running:0,succeeded:3,failed:0,cancelled:0}}).id);
});
