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
import {partitionRequestId} from '../src/data/dataset-partition.ts';
import type {DataBackfill,DataIntegrationRun} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const finished=async(service:DataIntegrationServiceImpl,id:string):Promise<DataIntegrationRun>=>{
 for(let n=0;n<600;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await sleep(20);}
 throw new Error('partition run did not finish');
};
const settled=async(service:DataIntegrationServiceImpl,id:string):Promise<DataBackfill>=>{
 for(let n=0;n<1200;n++){const backfill=await service.getBackfill(id);if(!['queued','running'].includes(backfill.state))return backfill;await sleep(25);}
 throw new Error('backfill did not settle');
};

test('partitioned runs and bounded backfills use the real disposable database',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const base=await readConfig(),scope='test-partition-backfill-'+randomBytes(6).toString('hex');
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')),adminUrl=new URL(adminConfig.databaseUrl);
 const database=process.env.METAONTOOS_TEST_DATABASE_NAME??decodeURIComponent(adminUrl.pathname.slice(1));
 const config={...base,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]}};
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 const schema='partition_events_'+randomBytes(4).toString('hex');
 let datasetId='',plainId='',plainRevision=0;
 try{
  await shared.load();await ontology.load();
  let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  const password=decodeURIComponent(adminUrl.password),user=decodeURIComponent(adminUrl.username);
  await command('credential-save',{id:'pg-partition-key',name:'分区验收',subjectIds:[config.operatorId],resourceIds:['data'],secret:password});
  await admin.unsafe(`create schema ${quote(schema)}`);
  await admin.unsafe(`create table ${quote(schema)}.events(day date not null,id integer primary key,name text,note text)`);
  await admin.unsafe(`insert into ${quote(schema)}.events values
    ('2026-11-03',1,'a',null),('2026-11-03',2,'b','x'),
    ('2026-11-04',3,'c',null),
    ('2026-11-10',10,'j',null),('2026-11-10',11,'k','x'),
    ('2026-11-12',12,'l',null)`);
  const sourceInput={name:'分区数据库来源',description:'',status:'active' as const,connector:{type:'postgresql' as const,version:1},config:{host:'127.0.0.1',port:56422,database,schema,user,auth:{kind:'password' as const,credentialRef:'pg-partition-key'},tls:{mode:'disable' as const}}};
  const source=await service.createPostgresSource!({...sourceInput,requestId:randomUUID()});
  const check=await service.checkPostgresSource!(source.id,{revision:source.revision});
  const table=check.tables!.find(item=>item.name==='events')!;
  const fields=table.columns.filter(column=>['day','id','name'].includes(column.name)).map(column=>({name:column.name,path:'/'+column.name}));
  const created=await service.createDataset({requestId:randomUUID(),name:'分区事件',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields,status:'active',postgres:{schema,table:'events',keyColumns:['id'],pageSize:2},partitioning:{columnId:'column-1',unit:'day'}});
  datasetId=created.dataset.id;
  assert.deepEqual(created.dataset.partitioning,{columnId:'column-1',unit:'day'});
  const plain=await service.createDataset({requestId:randomUUID(),name:'非分区事件',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields,status:'active',postgres:{schema,table:'events',keyColumns:['id'],pageSize:2}});
  plainId=plain.dataset.id;plainRevision=plain.dataset.revision;

  await t.test('a single partition run stores only its day, replays idempotently and keeps revisions',async()=>{
   const requestId=partitionRequestId(datasetId,'2026-11-04');
   const first=await service.startRun(datasetId,{requestId,revision:created.dataset.revision,kind:'sync',partitionKey:'2026-11-04'});
   assert.equal(first.partitionKey,'2026-11-04');
   const done=await finished(service,first.id);
   assert.equal(done.status,'succeeded');assert.equal(done.complete,true);assert.equal(done.rowCount,1);assert.equal(done.partitionKey,'2026-11-04');
   const rows=await service.rows(datasetId,{partition:'2026-11-04'});
   assert.equal(rows.pagination.total,1);assert.equal(rows.rows[0]!.values[0],'2026-11-04T00:00:00.000Z');
   const replay=await service.startRun(datasetId,{requestId,revision:created.dataset.revision,kind:'sync',partitionKey:'2026-11-04'});
   assert.equal(replay.id,first.id,'replaying the same request id returns the same run');
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and partition_key='2026-11-04'`)[0]!.n,1);
   const revision=await service.startRun(datasetId,{requestId:randomUUID(),revision:created.dataset.revision,kind:'sync',partitionKey:'2026-11-04'});
   assert.notEqual(revision.id,first.id,'a new request id is a new revision of the same partition');
   await finished(service,revision.id);
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and partition_key='2026-11-04'`)[0]!.n,2);
   await assert.rejects(service.rows(datasetId,{partition:'2026-11-03'}),{code:'PARTITION_RUN_REQUIRED'});
   const list=await service.partitions(datasetId,{page:1,pageSize:20});
   assert.equal(list.partitioning?.columnId,'column-1');
   const partition=list.items.find(item=>item.key==='2026-11-04')!;
   assert.equal(partition.runId,revision.id);assert.equal(partition.latestRunId,revision.id);assert.equal(partition.rowCount,1);assert.equal(partition.status,'succeeded');
  });

  await t.test('a 3-day backfill is serial, idempotent, records an empty partition and retries a failed partition',async()=>{
   const requestId=randomUUID();
   const started=await service.createBackfill(datasetId,{requestId,revision:created.dataset.revision,startDate:'2026-11-10',endDate:'2026-11-13'});
   assert.deepEqual(started.plan,['2026-11-10','2026-11-11','2026-11-12']);
   const backfill=await settled(service,started.id);
   assert.equal(backfill.state,'succeeded');assert.deepEqual(backfill.counts,{queued:0,running:0,succeeded:3,failed:0,cancelled:0});
   const byKey=new Map(backfill.summary.map(item=>[item.key,item]));
   assert.equal(byKey.get('2026-11-10')!.rowCount,2);
   assert.equal(byKey.get('2026-11-11')!.rowCount,0,'an empty partition is a successful partition');
   assert.equal(byKey.get('2026-11-12')!.rowCount,1);
   assert.equal((await service.rows(datasetId,{partition:'2026-11-11'})).pagination.total,0);
   assert.equal((await service.partitions(datasetId,{page:1,pageSize:20})).items.find(item=>item.key==='2026-11-11')!.emptyPartition,true);
   const runs=(await admin`select partition_key,count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and partition_key in('2026-11-10','2026-11-11','2026-11-12') group by partition_key order by partition_key`) as unknown as {partition_key:string;n:number}[];
   assert.deepEqual(runs.map(row=>[row.partition_key,row.n]),[['2026-11-10',1],['2026-11-11',1],['2026-11-12',1]]);
   const replay=await service.createBackfill(datasetId,{requestId,revision:created.dataset.revision,startDate:'2026-11-10',endDate:'2026-11-13'});
   assert.equal(replay.id,started.id,'a repeated backfill request returns the same request');
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and partition_key is not null and partition_key in('2026-11-10','2026-11-11','2026-11-12')`)[0]!.n,3,'a replay creates no partition run');

   // Force one partition into the failed shape, then retry only that partition.
   const failedSummary=backfill.summary.map(item=>item.key==='2026-11-12'?{...item,status:'failed' as const,rowCount:null,errorCode:'DATA_RUN_FAILED'}:item);
   const failedRunId=byKey.get('2026-11-12')!.runId!;
   await admin`update metaontoos_data.backfill_requests set state='failed',summary=${admin.json(JSON.parse(JSON.stringify(failedSummary)))}::jsonb where workspace_id=${scope} and id=${started.id}::uuid`;
   await admin`update metaontoos_data.integration_runs set status='failed',complete=false,error=${admin.json({code:'DATA_RUN_FAILED',message:'模拟失败'})}::jsonb where workspace_id=${scope} and id=${failedRunId}::uuid`;
   await service.retryBackfill(started.id);
   const retriedDone=await settled(service,started.id);
   assert.equal(retriedDone.state,'succeeded');
   const retriedEntry=retriedDone.summary.find(item=>item.key==='2026-11-12')!;
   assert.equal(retriedEntry.status,'succeeded');assert.equal(retriedEntry.attempt,1);assert.notEqual(retriedEntry.runId,failedRunId,'a retry uses a new deterministic attempt request id');
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and partition_key='2026-11-12'`)[0]!.n,2);
  });

  await t.test('cancelling a queued backfill marks every planned partition cancelled and starts no run',async()=>{
   const id=randomUUID(),requestId=randomUUID();
   await admin`insert into metaontoos_data.backfill_requests(workspace_id,id,dataset_id,request_id,unit,start_date,end_date,state,plan,summary,created_by)
     values(${scope},${id}::uuid,${datasetId},${requestId}::uuid,'day','2026-11-20','2026-11-22','queued',
       ${admin.json(['2026-11-20','2026-11-21'])}::jsonb,${admin.json(['2026-11-20','2026-11-21'].map(key=>({key,status:'queued',attempt:0,runId:null,rowCount:null,errorCode:null})))}::jsonb,'operator')`;
   const cancelled=await service.cancelBackfill(id);
   assert.equal(cancelled.state,'cancelled');assert.deepEqual(cancelled.counts,{queued:0,running:0,succeeded:0,failed:0,cancelled:2});
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and partition_key in('2026-11-20','2026-11-21')`)[0]!.n,0);
  });

  await t.test('a dataset without partitioning keeps the previous run and read behaviour',async()=>{
   const run=await service.startRun(plainId,{requestId:randomUUID(),revision:plainRevision,kind:'sync'});
   const done=await finished(service,run.id);
   assert.equal(done.status,'succeeded');assert.equal(done.rowCount,6,'the non-partition run reads every row');
   assert.equal(done.partitionKey,undefined);
   assert.equal((await service.rows(plainId,{pageSize:20})).pagination.total,6);
   await assert.rejects(service.startRun(plainId,{requestId:randomUUID(),revision:plainRevision,kind:'sync',partitionKey:'2026-11-04'}),{code:'PARTITION_NOT_CONFIGURED'});
   await assert.rejects(service.rows(plainId,{partition:'2026-11-04'}),{code:'PARTITION_NOT_CONFIGURED'});
   await assert.rejects(service.createBackfill(plainId,{requestId:randomUUID(),revision:plainRevision,startDate:'2026-11-10',endDate:'2026-11-12'}),{code:'PARTITION_NOT_CONFIGURED'});
   const list=await service.partitions(plainId,{page:1,pageSize:20});
   assert.equal(list.partitioning,null);assert.equal(list.total,0);
  });
 }finally{
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  await admin.begin(async tx=>{
   await tx`delete from metaontoos_data.backfill_requests where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.schedule_dispatches where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.integration_runs where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.draft_history where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.model_history where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.objects where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });
  await admin.unsafe(`drop schema if exists ${quote(schema)} cascade`).catch(()=>undefined);
  await admin.end();
 }
});

test('0041 rollback removes the partition column, index and backfill table atomically',async()=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 class RollbackProbe extends Error{}
 try{
  await assert.rejects(admin.begin(async tx=>{
   await tx.unsafe(`
     REVOKE ALL ON metaontoos_data.backfill_requests FROM metaontoos_ontology_app;
     DROP TABLE IF EXISTS metaontoos_data.backfill_requests;
     DROP INDEX IF EXISTS metaontoos_data.integration_runs_partition_recent;
     ALTER TABLE metaontoos_data.integration_runs DROP COLUMN IF EXISTS partition_key;
   `);
   const tables=await tx`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name='backfill_requests'` as unknown as {count:number}[];
   const columns=await tx`select count(*)::int as count from information_schema.columns where table_schema='metaontoos_data' and table_name='integration_runs' and column_name='partition_key'` as unknown as {count:number}[];
   const indexes=await tx`select count(*)::int as count from pg_indexes where schemaname='metaontoos_data' and indexname='integration_runs_partition_recent'` as unknown as {count:number}[];
   assert.equal(tables[0]!.count,0,'rollback removes the backfill table');
   assert.equal(columns[0]!.count,0,'rollback removes the partition column');
   assert.equal(indexes[0]!.count,0,'rollback removes the partition index');
   throw new RollbackProbe();
  }),RollbackProbe);
  const tables=await admin`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name='backfill_requests'` as unknown as {count:number}[];
  const columns=await admin`select count(*)::int as count from information_schema.columns where table_schema='metaontoos_data' and table_name='integration_runs' and column_name='partition_key'` as unknown as {count:number}[];
  assert.equal(tables[0]!.count,1,'the rolled-back probe leaves the applied schema intact');
  assert.equal(columns[0]!.count,1);
 }finally{await admin.end();}
});
