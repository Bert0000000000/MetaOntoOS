import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PARTITION_MAX_DAYS,filterPartitionRows,partitionColumnOrdinal,partitionKey,partitionPlan,partitionRequestId,partitionValueInstant,partitionWindow,validatePartitioningStructure} from '../src/data/dataset-partition.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';

const fields=[{name:'day',path:'/day'},{name:'id',path:'/id'},{name:'name',path:'/name'}];
const table=(type:string)=>({schema:'public',name:'events',primaryKey:['id'],columns:[
  {name:'day',dataType:type,udtName:type,nullable:false,ordinal:1,primaryKey:false,comparable:true},
  {name:'id',dataType:'integer',udtName:'int4',nullable:false,ordinal:2,primaryKey:true,comparable:true},
  {name:'name',dataType:'text',udtName:'text',nullable:true,ordinal:3,primaryKey:false,comparable:true},
]});
const datasetInput=(extra:Record<string,unknown>={})=>({name:'订单',description:'',sourceId:randomUUID(),sourceRevision:0,mode:'copy',fields,status:'active',...extra});

test('partition keys are strict real calendar days',()=>{
  assert.equal(partitionKey('2026-11-05'),'2026-11-05');
  for(const value of ['2026-02-30','2026-13-01','2026-1-05','20261105','2026-11-05T00:00:00Z','',null,42])assert.throws(()=>partitionKey(value),{code:'INVALID_PARTITION_KEY'},String(value));
  assert.deepEqual(partitionWindow('2026-12-31'),{key:'2026-12-31',start:'2026-12-31T00:00:00.000Z',endExclusive:'2027-01-01T00:00:00.000Z'});
});

test('a backfill plan is ordered, half-open and bounded to 31 days',()=>{
  assert.deepEqual(partitionPlan('2026-11-03','2026-11-06').map(item=>item.key),['2026-11-03','2026-11-04','2026-11-05']);
  const month=partitionPlan('2026-11-01','2026-12-02');
  assert.equal(month.length,PARTITION_MAX_DAYS);assert.equal(month.at(-1)!.key,'2026-12-01');
  assert.throws(()=>partitionPlan('2026-11-01','2026-12-03'),{code:'PARTITION_RANGE_TOO_LARGE'});
  assert.throws(()=>partitionPlan('2026-11-05','2026-11-05'),{code:'INVALID_PARTITION_RANGE'});
  assert.throws(()=>partitionPlan('2026-11-06','2026-11-05'),{code:'INVALID_PARTITION_RANGE'});
});

test('partition request ids are deterministic UUIDs per dataset, day and attempt',()=>{
  const id='a'.repeat(64),first=partitionRequestId(id,'2026-11-05');
  assert.match(first,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(partitionRequestId(id,'2026-11-05'),first,'a replay of the same partition reuses the request');
  assert.notEqual(partitionRequestId(id,'2026-11-06'),first);
  assert.notEqual(partitionRequestId(id,'2026-11-05',1),first,'a retry attempt is a new run revision');
  assert.notEqual(partitionRequestId('b'.repeat(64),'2026-11-05'),first);
  assert.throws(()=>partitionRequestId('not-a-dataset','2026-11-05'),{code:'INVALID_DATA_INTEGRATION_REQUEST'});
});

test('partition filtering keeps the window, reports indices and never silently drops bad dates',()=>{
  const rows=[{row:1,values:['2026-11-04','1','a']},{row:2,values:['2026-11-05T00:00:00.000Z','2','b']},{row:3,values:['2026-11-05T23:59:59.999Z','3','c']},{row:4,values:['2026-11-06','4','d']}];
  const result=filterPartitionRows(rows,partitionColumnOrdinal('column-1'),partitionWindow('2026-11-05'));
  assert.deepEqual(result.indices,[1,2]);assert.deepEqual(result.rows.map(row=>row.row),[2,3]);
  assert.equal(result.kept,2);assert.equal(result.dropped,2);
  assert.equal(partitionValueInstant('2026-11-05 12:00:00'),Date.parse('2026-11-05T12:00:00Z'),'a zoned-less timestamp is read as UTC');
  assert.equal(partitionValueInstant('2026-11-05T12:00:00+08:00'),Date.parse('2026-11-05T04:00:00Z'));
  assert.throws(()=>filterPartitionRows([{row:7,values:['','1','a']}],1,partitionWindow('2026-11-05')),{code:'DATA_PARTITION_VALUE_INVALID'});
  assert.throws(()=>filterPartitionRows([{row:8,values:['yesterday','1','a']}],1,partitionWindow('2026-11-05')),{code:'DATA_PARTITION_VALUE_INVALID'});
  assert.equal(filterPartitionRows([],1,partitionWindow('2026-11-05')).kept,0,'an empty page is a valid, empty partition page');
});

test('only a declared date/time column of a PostgreSQL structure may be a partition key',()=>{
  const partition={columnId:'column-1',unit:'day' as const};
  for(const type of ['date','timestamp','timestamptz'])validatePartitioningStructure(partition,{connector:'postgresql',fields,table:table(type)});
  assert.throws(()=>validatePartitioningStructure(partition,{connector:'postgresql',fields,table:table('int4')}),{code:'PARTITION_COLUMN_TYPE_UNSUPPORTED'});
  assert.throws(()=>validatePartitioningStructure(partition,{connector:'http-json',fields}),{code:'PARTITION_COLUMN_TYPE_UNSUPPORTED'});
  assert.throws(()=>validatePartitioningStructure({columnId:'column-9',unit:'day'},{connector:'postgresql',fields,table:table('date')}),{code:'PARTITION_COLUMN_UNKNOWN'});
  const renamed=[{name:'day',path:'/missing'},...fields.slice(1)];
  assert.throws(()=>validatePartitioningStructure(partition,{connector:'postgresql',fields:renamed,table:table('date')}),{code:'PARTITION_COLUMN_UNKNOWN'});
});

test('dataset request shape accepts a bounded partition config and rejects unsafe combinations',()=>{
  assert.deepEqual(validateDatasetInput(datasetInput({partitioning:{columnId:'column-1',unit:'day'}})).partitioning,{columnId:'column-1',unit:'day'});
  assert.equal(validateDatasetInput(datasetInput()).partitioning,undefined);
  assert.throws(()=>validateDatasetInput(datasetInput({partitioning:{columnId:'column-4',unit:'day'}})),{code:'PARTITION_COLUMN_UNKNOWN'});
  assert.throws(()=>validateDatasetInput(datasetInput({partitioning:{columnId:'day',unit:'day'}})),{code:'PARTITION_COLUMN_UNKNOWN'});
  assert.throws(()=>validateDatasetInput(datasetInput({partitioning:{columnId:'column-1',unit:'week'}})),{code:'INVALID_DATA_DATASET_INPUT'});
  const incremental={column:'id',kind:'number',initialValue:0,tieBreaker:'id'};
  assert.throws(()=>validateDatasetInput(datasetInput({postgres:{schema:'public',table:'events',keyColumns:['id']},incremental,partitioning:{columnId:'column-1',unit:'day'}})),{code:'PARTITION_INCREMENTAL_UNSUPPORTED'});
});
