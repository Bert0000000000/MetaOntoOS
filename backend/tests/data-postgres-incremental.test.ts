import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';

const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
const finished=async(service:DataIntegrationServiceImpl,id:string)=>{
 for(let n=0;n<500;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await new Promise(resolve=>setTimeout(resolve,20));}
 throw new Error('PostgreSQL incremental run did not finish');
};
const sync=async(service:DataIntegrationServiceImpl,datasetId:string,revision:number,extra:Record<string,unknown>={})=>{
 const started=await service.startRun(datasetId,{requestId:randomUUID(),revision,kind:'sync',...extra});
 return finished(service,started.id);
};

test('a real PostgreSQL watermark advances only on success and a structure drift blocks or is reported',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable database mutation opt-in required.');
 const base=await readConfig(),scope='test-incremental-'+randomBytes(8).toString('hex');
 const adminConfig=JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const suffix=randomBytes(6).toString('hex'),schema='r2c_service_'+suffix,role='r2c_reader_'+suffix,password=randomBytes(18).toString('base64url');
 const config={...base,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 try{
  await shared.load();await ontology.load();
  let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await admin.unsafe(`create schema ${quote(schema)}`);
  await admin.unsafe(`create table ${quote(schema)}.items(id integer primary key,name text not null,note text,updated_at timestamptz not null)`);
  await admin.unsafe(`insert into ${quote(schema)}.items values (1,'A','a','2026-01-02T00:00:00Z'),(2,'B','b','2026-01-03T00:00:00Z'),(3,'C','c','2026-01-04T00:00:00Z')`);
  await admin.unsafe(`create role ${quote(role)} login password '${password}'`);
  await admin.unsafe(`grant connect on database ${quote('postgres')} to ${quote(role)}`);
  await admin.unsafe(`grant usage on schema ${quote(schema)} to ${quote(role)}`);
  await admin.unsafe(`grant select on ${quote(schema)}.items to ${quote(role)}`);
  await command('credential-save',{id:'pg-key',name:'R2c acceptance',subjectIds:[config.operatorId],resourceIds:['data'],secret:password});

  const sourceInput={name:'PG 增量订单',description:'只读数据库来源',status:'active' as const,connector:{type:'postgresql' as const,version:1},config:{host:'127.0.0.1',port:56422,database:'postgres',schema,user:role,auth:{kind:'password' as const,credentialRef:'pg-key'},tls:{mode:'disable' as const}}};
  const source=await service.createPostgresSource!({...sourceInput,requestId:randomUUID()});
  assert.equal(source.capabilities.operations.incremental,true);
  const check=await service.checkPostgresSource!(source.id,{revision:source.revision});
  assert.deepEqual(check.tables!.find(table=>table.name==='items')!.primaryKey,['id']);
  const fields=[{name:'编号',path:'/id'},{name:'名称',path:'/name'},{name:'更新',path:'/updated_at'}];
  const created=await service.createDataset({requestId:randomUUID(),name:'PG 增量副本',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields,status:'active',postgres:{schema,table:'items',keyColumns:['id'],pageSize:2},incremental:{column:'updated_at',kind:'date',initialValue:'2026-01-01T00:00:00Z',tieBreaker:'id'}});
  assert.deepEqual(created.dataset.incremental,{column:'updated_at',kind:'date',initialValue:'2026-01-01T00:00:00Z',tieBreaker:'id'});
  assert.deepEqual(created.dataset.schema!.primaryKey,['id']);
  assert.equal(created.dataset.checkpoint,undefined);
  // This suite keeps covering the R2c legacy path: a dataset created before contracts existed.
  // R3a contract gating is covered by data-integration-contract.test.ts.
  await admin`update metaontoos_data.integration_datasets set payload=payload-'contract'-'contractHistory'-'contractCheck' where workspace_id=${scope} and id=${created.dataset.id}`;

  await t.test('the first run reads from the configured initial value and commits one checkpoint',async()=>{
   const done=await sync(service,created.dataset.id,created.dataset.revision);
   assert.equal(done.status,'succeeded');assert.equal(done.complete,true);assert.equal(done.rowCount,3);assert.equal(done.pageCount,2);
   assert.equal(done.incremental!.rows,3);assert.equal(done.incremental!.from.lastValue,'2026-01-01T00:00:00Z');assert.equal(done.incremental!.from.lastKey,null);
   assert.equal(Date.parse(String(done.incremental!.to!.lastValue)),Date.parse('2026-01-04T00:00:00Z'));assert.deepEqual(done.incremental!.to!.lastKey,['3']);
   const stored=(await service.getDataset(created.dataset.id)).dataset.checkpoint!;
   assert.equal(Date.parse(String(stored.lastValue)),Date.parse('2026-01-04T00:00:00Z'));assert.deepEqual(stored.lastKey,['3']);
   const page=await service.rows(created.dataset.id,{pageSize:10});assert.equal(page.pagination.total,3);assert.deepEqual(page.rows.map(row=>row.row),[1,2,3]);
  });

  await t.test('a second run reads only new rows, a third run reads none, and a duplicate request never accumulates',async()=>{
   await admin.unsafe(`insert into ${quote(schema)}.items values (4,'D','d','2026-01-05T00:00:00Z'),(5,'E','e','2026-01-06T00:00:00Z')`);
   const second=await sync(service,created.dataset.id,created.dataset.revision);
   assert.equal(second.status,'succeeded');assert.equal(second.incremental!.rows,2);assert.equal(second.rowCount,5);
   assert.equal(Date.parse(String(second.incremental!.to!.lastValue)),Date.parse('2026-01-06T00:00:00Z'));assert.deepEqual(second.incremental!.to!.lastKey,['5']);
   const repeated=await service.startRun(created.dataset.id,{requestId:second.requestId,revision:created.dataset.revision,kind:'sync'});
   assert.equal(repeated.id,second.id,'the same requestId returns the same run');
   const third=await sync(service,created.dataset.id,created.dataset.revision);
   assert.equal(third.status,'succeeded');assert.equal(third.incremental!.rows,0);assert.equal(third.rowCount,5);
   assert.equal(third.incremental!.checkpoint,null,'a zero-row run does not fabricate a checkpoint');
   const page=await service.rows(created.dataset.id,{pageSize:10});assert.equal(page.pagination.total,5);assert.deepEqual(page.rows.map(row=>row.values[0]),['1','2','3','4','5']);
  });

  await t.test('an updated source row is rejected as a duplicate instead of applying an unsupported upsert',async()=>{
   const before=(await service.getDataset(created.dataset.id)).dataset;
   await admin.unsafe(`update ${quote(schema)}.items set name='A2',updated_at='2026-01-07T00:00:00Z' where id=1`);
   const failed=await sync(service,created.dataset.id,before.revision);
   assert.equal(failed.status,'failed');assert.equal(failed.error?.code,'DATA_SOURCE_KEY_DUPLICATE');assert.equal(failed.complete,false);
   const after=(await service.getDataset(created.dataset.id)).dataset;
   assert.equal(after.currentRunId,before.currentRunId);assert.deepEqual(after.checkpoint,before.checkpoint);
   await admin.unsafe(`update ${quote(schema)}.items set name='A',updated_at='2026-01-02T00:00:00Z' where id=1`);
   assert.equal((await service.rows(created.dataset.id,{pageSize:10})).pagination.total,5);
  });

  await t.test('an added nullable column is reported without blocking and becomes the new baseline',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items add column extra text`);
   const done=await sync(service,created.dataset.id,(await service.getDataset(created.dataset.id)).dataset.revision);
   assert.equal(done.status,'succeeded');assert.deepEqual(done.drift!.added,['extra']);assert.equal(done.drift!.blocking,false);assert.equal(done.drift!.deleteDetection,'none');
   assert.ok((await service.getDataset(created.dataset.id)).dataset.schema!.columns.some(column=>column.name==='extra'));
   assert.equal((await service.getRun(done.id)).drift!.added[0],'extra');
  });

  await t.test('a required added column blocks until the request explicitly acknowledges the drift',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items add column required text not null default 'x'`);
   const current=(await service.getDataset(created.dataset.id)).dataset;
   const blocked=await sync(service,created.dataset.id,current.revision);
   assert.equal(blocked.status,'failed');assert.equal(blocked.error?.code,'SCHEMA_DRIFT_BLOCKING');assert.equal(blocked.drift!.blocking,true);
   assert.equal(blocked.incremental!.rows,0);
   assert.equal((await service.getDataset(created.dataset.id)).dataset.checkpoint!.lastValue,current.checkpoint!.lastValue);
   const accepted=await sync(service,created.dataset.id,current.revision,{acknowledgeDrift:true});
   assert.equal(accepted.status,'succeeded');assert.equal(accepted.drift!.acknowledged,true);assert.equal(accepted.drift!.blocking,false);
  });

  await t.test('a removed non-selected column blocks without acknowledgement',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items drop column note`);
   const current=(await service.getDataset(created.dataset.id)).dataset;
   const blocked=await sync(service,created.dataset.id,current.revision);
   assert.equal(blocked.status,'failed');assert.equal(blocked.error?.code,'SCHEMA_DRIFT_BLOCKING');assert.deepEqual(blocked.drift!.removed,['note']);
   const accepted=await sync(service,created.dataset.id,current.revision,{acknowledgeDrift:true});
   assert.equal(accepted.status,'succeeded');assert.equal(accepted.drift!.acknowledged,true);
  });

  await t.test('a selected column type change blocks without acknowledgement',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items alter column name type varchar(100)`);
   const current=(await service.getDataset(created.dataset.id)).dataset;
   const blocked=await sync(service,created.dataset.id,current.revision);
   assert.equal(blocked.status,'failed');assert.equal(blocked.error?.code,'SCHEMA_DRIFT_BLOCKING');
   assert.deepEqual(blocked.drift!.typeChanged,[{column:'name',from:'text',to:'varchar'}]);
   const accepted=await sync(service,created.dataset.id,current.revision,{acknowledgeDrift:true});
   assert.equal(accepted.status,'succeeded');
  });

  await t.test('source-side deletion is not detected and never removes a materialized row',async()=>{
   await admin.unsafe(`delete from ${quote(schema)}.items where id=5`);
   const current=(await service.getDataset(created.dataset.id)).dataset;
   const done=await sync(service,created.dataset.id,current.revision);
   assert.equal(done.status,'succeeded');assert.equal(done.incremental!.rows,0);
   const page=await service.rows(created.dataset.id,{pageSize:10});
   assert.equal(page.pagination.total,5);assert.deepEqual(page.rows.map(row=>row.values[0]),['1','2','3','4','5']);
  });

  await t.test('a watermark type change or primary-key change stays blocked even when acknowledged',async()=>{
   const current=(await service.getDataset(created.dataset.id)).dataset;
   await admin.unsafe(`alter table ${quote(schema)}.items alter column updated_at type timestamp`);
   const watermark=await sync(service,created.dataset.id,current.revision,{acknowledgeDrift:true});
   assert.equal(watermark.status,'failed');assert.equal(watermark.error?.code,'SCHEMA_DRIFT_BLOCKING');
   assert.ok(watermark.drift!.reasons.includes('critical:key-or-watermark-type-changed:updated_at'));
   await admin.unsafe(`alter table ${quote(schema)}.items drop constraint ${quote('items_pkey')}`);
   const key=await sync(service,created.dataset.id,current.revision,{acknowledgeDrift:true});
   assert.equal(key.status,'failed');assert.equal(key.error?.code,'SCHEMA_DRIFT_BLOCKING');
   assert.ok(key.drift!.reasons.includes('critical:row-key-changed'));
   assert.deepEqual(key.drift!.keyChanged,{from:['id'],to:[]});
  });
 }finally{
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  await admin.unsafe(`drop schema if exists ${quote(schema)} cascade`).catch(()=>{});
  await admin.unsafe(`drop role if exists ${quote(role)}`).catch(()=>{});
  try{
   await admin.begin(async tx=>{
    for(const table of ['metaontoos_data.integration_run_rows','metaontoos_data.integration_runs','metaontoos_data.integration_datasets','metaontoos_data.http_sources','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id=${scope}`;
    await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
   });
  }finally{await admin.end({timeout:1});}
 }
});
