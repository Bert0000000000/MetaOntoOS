import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';
import {
  buildPostgresIncrementalQuery, datasetSchemaSnapshot, detectPostgresDrift,
  incrementalOrderKeys, validateIncrementalConfig, validateIncrementalShape,
} from '../src/data/postgres-incremental.ts';
import type {DataDatasetSchema, DataPostgresTable} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const column=(name:string,udtName:string,options:{nullable?:boolean;primaryKey?:boolean;comparable?:boolean;ordinal:number}) => ({
  name,dataType:udtName,udtName,nullable:options.nullable??false,ordinal:options.ordinal,primaryKey:options.primaryKey??false,comparable:options.comparable??true,
});
const table:DataPostgresTable={schema:'public',name:'items',primaryKey:['id'],columns:[
  column('id','int4',{primaryKey:true,ordinal:1}),
  column('name','text',{ordinal:2}),
  column('updated_at','timestamptz',{ordinal:3}),
  column('note','text',{nullable:true,ordinal:4}),
]};
const baseline=datasetSchemaSnapshot(table,'2026-11-05T00:00:00.000Z');
const config={column:'updated_at',kind:'date' as const,initialValue:'2026-01-01T00:00:00Z',tieBreaker:'id'};
const snapshot=(change:(value:DataDatasetSchema)=>void):DataDatasetSchema=>{const value=JSON.parse(JSON.stringify(baseline)) as DataDatasetSchema;change(value);return value;};

test('incremental shapes require one watermark, a bounded initial value and a key tie breaker',()=>{
  assert.deepEqual(validateIncrementalShape(config),config);
  assert.deepEqual(validateIncrementalShape({column:'sequence',kind:'number',initialValue:0,tieBreaker:'id'}),{column:'sequence',kind:'number',initialValue:0,tieBreaker:'id'});
  for(const value of [
    {...config,kind:'bool'},{...config,initialValue:true},{column:'sequence',kind:'number',initialValue:'0',tieBreaker:'id'},
    {...config,initialValue:'not-a-date'},{...config,extra:true},{...config,column:''},{...config,column:'x'.repeat(64)},
  ])assert.throws(()=>validateIncrementalShape(value),code('INVALID_DATA_INCREMENTAL_CONFIG'),JSON.stringify(value));
});

test('incremental config is admitted only against a discovered non-null column of the declared kind',()=>{
  assert.deepEqual(validateIncrementalConfig(config,table),config);
  const nullable=snapshot(value=>{value.columns[2]!.nullable=true;});
  assert.throws(()=>validateIncrementalConfig(config,{schema:nullable.schema,name:nullable.table,columns:nullable.columns,primaryKey:nullable.primaryKey}),code('INVALID_DATA_INCREMENTAL_CONFIG'));
  assert.throws(()=>validateIncrementalConfig({...config,column:'missing'},table),code('INVALID_DATA_INCREMENTAL_CONFIG'));
  assert.throws(()=>validateIncrementalConfig({...config,column:'name'},table),code('INVALID_DATA_INCREMENTAL_CONFIG'),'text is not a date');
  assert.throws(()=>validateIncrementalConfig({...config,tieBreaker:'name'},table),code('INVALID_DATA_INCREMENTAL_CONFIG'),'tie breaker must be a primary key');
  assert.throws(()=>validateIncrementalConfig({...config,tieBreaker:'missing'},table),code('INVALID_DATA_INCREMENTAL_CONFIG'));
  assert.throws(()=>validateIncrementalConfig({column:'name',kind:'number',initialValue:0,tieBreaker:'id'},table),code('INVALID_DATA_INCREMENTAL_CONFIG'));
});

test('the order tuple starts at the tie breaker and never repeats the watermark',()=>{
  assert.deepEqual(incrementalOrderKeys(config,table),['id']);
  const composite:DataPostgresTable={...table,primaryKey:['a','b'],columns:[
    column('a','int4',{primaryKey:true,ordinal:1}),column('b','int4',{primaryKey:true,ordinal:2}),
    column('updated_at','timestamptz',{ordinal:3}),
  ]};
  assert.deepEqual(incrementalOrderKeys({...config,tieBreaker:'b'},composite),['b','a']);
  assert.deepEqual(incrementalOrderKeys({...config,column:'b',tieBreaker:'b'},composite),['a'],'the watermark is the leading ORDER BY term and is never repeated in the key tail');
  const single:DataPostgresTable={...table,primaryKey:['updated_at'],columns:[column('updated_at','timestamptz',{primaryKey:true,ordinal:1})]};
  assert.deepEqual(incrementalOrderKeys({...config,column:'updated_at',tieBreaker:'updated_at'},single),[]);
});

test('the incremental query is one internal SELECT with text-cast parameters and quoted identifiers',()=>{
  const start=buildPostgresIncrementalQuery({schema:'public',table:'items',columns:['id','updated_at'],watermark:{name:'updated_at',udtName:'timestamptz'},orderKeys:[{name:'id',udtName:'int4'}],position:{mode:'start',value:'2026-01-01T00:00:00Z'},limit:3});
  assert.deepEqual(start.params,['2026-01-01T00:00:00Z','3']);
  assert.equal(start.text,'SELECT "id", "updated_at", "updated_at"::text AS "__metaontoos_inc_wm", "id"::text AS "__metaontoos_inc_k1" FROM "public"."items" WHERE "updated_at" >= $1::text::timestamptz ORDER BY "updated_at", "id" LIMIT $2::int');
  const after=buildPostgresIncrementalQuery({schema:'public',table:'items',columns:['id','updated_at'],watermark:{name:'updated_at',udtName:'timestamptz'},orderKeys:[{name:'id',udtName:'int4'}],position:{mode:'after',values:['2026-11-05 00:00:00+00','7']},limit:2});
  assert.deepEqual(after.params,['2026-11-05 00:00:00+00','7','2']);
  assert.equal(after.text,'SELECT "id", "updated_at", "updated_at"::text AS "__metaontoos_inc_wm", "id"::text AS "__metaontoos_inc_k1" FROM "public"."items" WHERE ("updated_at", "id") > ($1::text::timestamptz, $2::text::int4) ORDER BY "updated_at", "id" LIMIT $3::int');
  const single=buildPostgresIncrementalQuery({schema:'public',table:'items',columns:['updated_at'],watermark:{name:'updated_at',udtName:'timestamptz'},orderKeys:[],position:{mode:'after',values:['2026-11-05 00:00:00+00']},limit:1});
  assert.equal(single.text,'SELECT "updated_at", "updated_at"::text AS "__metaontoos_inc_wm" FROM "public"."items" WHERE "updated_at" > $1::text::timestamptz ORDER BY "updated_at" LIMIT $2::int');
  const injected=buildPostgresIncrementalQuery({schema:'public',table:'x"; DROP TABLE y; --',columns:['id'],watermark:{name:'id',udtName:'int4'},orderKeys:[],position:{mode:'start',value:0},limit:1});
  assert.ok(injected.text.includes('FROM "public"."x""; DROP TABLE y; --"'));
  assert.throws(()=>buildPostgresIncrementalQuery({schema:'public',table:'items',columns:['id'],watermark:{name:'id',udtName:'int4'},orderKeys:[],position:{mode:'after',values:[null]},limit:1}),code('INVALID_DATA_POSTGRES_POSITION'));
  assert.throws(()=>buildPostgresIncrementalQuery({schema:'public',table:'items',columns:['id'],watermark:{name:'id',udtName:'jsonb'},orderKeys:[],position:{mode:'start',value:0},limit:1}),code('INVALID_DATA_POSTGRES_IDENTIFIER'));
  assert.throws(()=>buildPostgresIncrementalQuery({schema:'public',table:'items',columns:[],watermark:{name:'id',udtName:'int4'},orderKeys:[],position:{mode:'start',value:0},limit:1}),code('DATA_POSTGRES_QUERY'));
});

test('added nullable columns never block; removals, type changes and required additions need acknowledgement',()=>{
  const clean=detectPostgresDrift(baseline,snapshot(()=>{}));
  assert.deepEqual([clean.added,clean.removed,clean.typeChanged,clean.keyChanged,clean.blocking,clean.deleteDetection],[[],[],[],null,false,'none']);

  const addedNullable=detectPostgresDrift(baseline,snapshot(value=>value.columns.push(column('extra','text',{nullable:true,ordinal:5}))));
  assert.deepEqual(addedNullable.added,['extra']);assert.equal(addedNullable.blocking,false);

  const addedRequired=detectPostgresDrift(baseline,snapshot(value=>value.columns.push(column('required','text',{ordinal:5}))));
  assert.equal(addedRequired.blocking,true);
  assert.equal(detectPostgresDrift(baseline,snapshot(value=>value.columns.push(column('required','text',{ordinal:5}))),{acknowledgeDrift:true}).blocking,false);

  const removed=detectPostgresDrift(baseline,snapshot(value=>{value.columns=value.columns.filter(item=>item.name!=='note');}),{selectedColumns:['id','name','updated_at']});
  assert.deepEqual(removed.removed,['note']);assert.equal(removed.blocking,true);
  assert.equal(detectPostgresDrift(baseline,snapshot(value=>{value.columns=value.columns.filter(item=>item.name!=='note');}),{selectedColumns:['id','name','updated_at'],acknowledgeDrift:true}).blocking,false);

  const removedSelected=detectPostgresDrift(baseline,snapshot(value=>{value.columns=value.columns.filter(item=>item.name!=='name');}),{selectedColumns:['id','name','updated_at'],acknowledgeDrift:true});
  assert.equal(removedSelected.blocking,true);assert.ok(removedSelected.reasons.includes('critical:selected-column-removed:name'));

  const removedWatermark=detectPostgresDrift(baseline,snapshot(value=>{value.columns=value.columns.filter(item=>item.name!=='updated_at');}),{incrementalColumn:'updated_at',acknowledgeDrift:true});
  assert.equal(removedWatermark.blocking,true);assert.ok(removedWatermark.reasons.includes('critical:key-or-watermark-column-removed:updated_at'));

  const changed=detectPostgresDrift(baseline,snapshot(value=>{value.columns.find(item=>item.name==='name')!.udtName='varchar';}),{selectedColumns:['id','name','updated_at']});
  assert.deepEqual(changed.typeChanged,[{column:'name',from:'text',to:'varchar'}]);assert.equal(changed.blocking,true);
  assert.equal(detectPostgresDrift(baseline,snapshot(value=>{value.columns.find(item=>item.name==='name')!.udtName='varchar';}),{selectedColumns:['id','name','updated_at'],acknowledgeDrift:true}).blocking,false);

  const changedWatermark=detectPostgresDrift(baseline,snapshot(value=>{value.columns.find(item=>item.name==='updated_at')!.udtName='timestamp';}),{incrementalColumn:'updated_at',acknowledgeDrift:true});
  assert.equal(changedWatermark.blocking,true);assert.ok(changedWatermark.reasons.includes('critical:key-or-watermark-type-changed:updated_at'));

  const keyChanged=detectPostgresDrift(baseline,snapshot(value=>{value.primaryKey=['name'];}),{acknowledgeDrift:true});
  assert.deepEqual(keyChanged.keyChanged,{from:['id'],to:['name']});assert.equal(keyChanged.blocking,true);

  const missing=detectPostgresDrift(baseline,null,{acknowledgeDrift:true});
  assert.equal(missing.blocking,true);assert.equal(missing.observed,null);assert.deepEqual(missing.reasons,['critical:source-table-missing']);
});

test('the dataset validator accepts an incremental watermark only for a database copy dataset',()=>{
  const dataset={name:'订单',description:'',sourceId:'11111111-1111-4111-8111-111111111111',sourceRevision:0,mode:'copy' as const,fields:[{name:'编号',path:'/id'}],status:'active' as const,postgres:{schema:'public',table:'items',keyColumns:['id'],pageSize:100}};
  assert.deepEqual(validateDatasetInput({...dataset,incremental:config}).incremental,config);
  assert.throws(()=>validateDatasetInput({...dataset,mode:'live',incremental:config}),code('INVALID_DATA_DATASET_INPUT'));
  assert.throws(()=>validateDatasetInput({...dataset,postgres:undefined,incremental:config}),code('INVALID_DATA_DATASET_INPUT'));
  assert.throws(()=>validateDatasetInput({...dataset,incremental:{...config,kind:'bool'}}),code('INVALID_DATA_DATASET_INPUT'));
});
