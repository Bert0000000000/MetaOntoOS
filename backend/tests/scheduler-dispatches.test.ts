import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig,type SchedulerConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {ScheduleDispatchStore} from '../src/data/scheduler-store.ts';
import {SchedulerWorker} from '../src/data/scheduler-worker.ts';

const workerConfig:SchedulerConfig={enabled:true,intervalMs:5000,concurrency:2,maxAttempts:3,leaseMs:60000,backoffMs:60000};
async function fixture(){
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-scheduler-dispatches-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined,scheduler:workerConfig};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),store=new ScheduleDispatchStore(config),runtime=new DataIntegrationRuntime();
  runtime.schedule=()=>{};
  const service=new DataIntegrationServiceImpl(repo,runtime,config);
  await shared.load();await ontology.load();
  const sourceId=randomUUID(),datasetId=randomBytes(32).toString('hex');
  const payload={name:'定时数据集',description:'',sourceId,sourceRevision:0,mode:'copy',fields:[{name:'id',path:'/id'}],status:'active',schedule:{intervalMinutes:10080,enabled:true}};
  await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${sourceId}::uuid,${randomUUID()}::uuid,'f',${admin.json({name:'来源',status:'active',config:{},check:{revision:0,credentialVersion:null}})}::jsonb)`;
  await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${scope},${datasetId},${sourceId}::uuid,${randomUUID()}::uuid,'f',${admin.json(payload)})`;
  const close=async()=>{
    await runtime.close();await shared.close();await ontology.close();await repo.close();await store.close();
    await admin.begin(async tx=>{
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
    await admin.end();
  };
  return {scope,config,admin,repo,store,runtime,service,sourceId,datasetId,close};
}

test('the worker enqueues a due slot, triggers the idempotent run once and reports worker state',async()=>{
  const f=await fixture();
  try{
    const dueItem=(await f.repo.schedules()).items.find(item=>item.datasetId===f.datasetId)!;
    assert.equal(dueItem.due,true);
    const first=await f.store.enqueue([{datasetId:dueItem.datasetId,slot:dueItem.slot,requestId:dueItem.requestId}],3);
    assert.equal(first,1);
    assert.equal(await f.store.enqueue([{datasetId:dueItem.datasetId,slot:dueItem.slot,requestId:dueItem.requestId}],3),0,'the same slot is enqueued once');
    const worker=new SchedulerWorker({port:f.store,schedules:()=>f.repo.schedules(),runner:{run:item=>f.service.runSchedule({datasetId:item.datasetId,expectedDueAt:item.slot})},config:workerConfig,owner:'worker-a'});
    await worker.tick();
    const list=await f.store.list({page:1,pageSize:20,datasetId:f.datasetId});
    const dispatch=list.items.find(item=>item.slot===dueItem.slot)!;
    assert.equal(list.worker.enabled,true);assert.equal(list.worker.maxAttempts,3);
    assert.equal(dispatch.state,'succeeded');assert.equal(dispatch.attempt,1);assert.ok(dispatch.runId);
    const runs=await f.admin`select id,request_id,status from metaontoos_data.integration_runs where workspace_id=${f.scope} and dataset_id=${f.datasetId}`;
    assert.equal(runs.length,1);assert.equal(runs[0]!.request_id,dueItem.requestId);assert.equal(runs[0]!.id,dispatch.runId);
    assert.equal(runs[0]!.status,'pending','the dispatch links the accepted run, whose outcome stays with the run center');
    await worker.tick();
    const again=await f.admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${f.scope} and dataset_id=${f.datasetId}`;
    assert.equal(again[0]!.n,1,'a repeated poll reuses the same request id and never creates a second run');
  }finally{await f.close();}
});

test('two workers racing one pending dispatch execute it exactly once',async()=>{
  const f=await fixture();
  try{
    const slot='2026-11-05T00:00:00.000Z',requestId=randomUUID();
    await f.store.enqueue([{datasetId:f.datasetId,slot,requestId}],3);
    const calls:string[]=[];
    const runner={run:async(item:{datasetId:string;slot:string;requestId:string})=>{calls.push(item.requestId);return {id:randomUUID()};}};
    const first=new SchedulerWorker({port:f.store,schedules:async()=>({items:[]}),runner,config:workerConfig,owner:'worker-a'});
    const second=new SchedulerWorker({port:f.store,schedules:async()=>({items:[]}),runner,config:workerConfig,owner:'worker-b'});
    await Promise.all([first.tick(),second.tick()]);
    assert.equal(calls.length,1,'SKIP LOCKED gives the dispatch to one owner');
    const rows=await f.admin`select state,attempt,run_id,lease_owner from metaontoos_data.schedule_dispatches where workspace_id=${f.scope} and dataset_id=${f.datasetId} and slot=${slot}::timestamptz`;
    assert.equal(rows[0]!.state,'succeeded');assert.equal(rows[0]!.attempt,1);assert.equal(rows[0]!.lease_owner,null);
  }finally{await f.close();}
});

test('the active index keeps one in-flight dispatch per dataset across worker instances',async()=>{
  const f=await fixture();
  try{
    const slots=['2026-11-05T00:00:00.000Z','2026-11-05T00:05:00.000Z'];
    await f.store.enqueue(slots.map(slot=>({datasetId:f.datasetId,slot,requestId:randomUUID()})),3);
    let release!:()=>void;const gate=new Promise<void>(done=>{release=done;});const started:string[]=[];
    const runner={run:async(item:{slot:string})=>{started.push(item.slot);await gate;return {id:randomUUID()};}};
    const first=new SchedulerWorker({port:f.store,schedules:async()=>({items:[]}),runner,config:{...workerConfig,concurrency:2},owner:'worker-a'});
    const second=new SchedulerWorker({port:f.store,schedules:async()=>({items:[]}),runner,config:{...workerConfig,concurrency:2},owner:'worker-b'});
    const passes=[first.tick(),second.tick()];
    for(let index=0;index<40&&started.length<1;index++)await new Promise(done=>setTimeout(done,10));
    await new Promise(done=>setTimeout(done,100));
    assert.equal(started.length,1,'the second instance cannot lock the same dataset while the lease is active');
    release();await Promise.all(passes);
    const states=(await f.admin`select state from metaontoos_data.schedule_dispatches where workspace_id=${f.scope} and dataset_id=${f.datasetId} order by slot`) as unknown as {state:string}[];
    assert.deepEqual(states.map(row=>row.state),['succeeded','pending']);
  }finally{await f.close();}
});

test('failures back off, cancellation only touches retryable rows and an explicit retry requeues a failed row',async()=>{
  const f=await fixture();
  try{
    const slot='2026-11-05T00:00:00.000Z',requestId=randomUUID();
    await f.store.enqueue([{datasetId:f.datasetId,slot,requestId}],3);
    const failing={run:async()=>{throw Object.assign(new Error('来源检查失败'),{code:'DATA_SOURCE_CHECK_REQUIRED'});}};
    const worker=new SchedulerWorker({port:f.store,schedules:async()=>({items:[]}),runner:failing,config:{...workerConfig,maxAttempts:3,backoffMs:60000,concurrency:1},owner:'worker-a'});
    await worker.tick();
    let [row]=await f.admin`select state,attempt,error_code,next_attempt_at from metaontoos_data.schedule_dispatches where workspace_id=${f.scope} and dataset_id=${f.datasetId}`;
    assert.equal(row!.state,'failed');assert.equal(row!.attempt,1);assert.equal(row!.error_code,'DATA_SOURCE_CHECK_REQUIRED');
    assert.ok(Date.parse(row!.next_attempt_at)-Date.now()>30_000,'the first retry is backed off');
    const cancelled=await f.store.cancel(f.datasetId,{slot});
    assert.equal(cancelled.cancelled,1);assert.equal(cancelled.skipped,0);assert.equal(cancelled.items[0]!.state,'cancelled');
    await assert.rejects(f.store.retry({datasetId:f.datasetId,slot}),{code:'SCHEDULE_DISPATCH_NOT_RETRYABLE'},'a cancelled row is not retryable');
    await f.admin`update metaontoos_data.schedule_dispatches set state='failed',attempt=3 where workspace_id=${f.scope} and dataset_id=${f.datasetId}`;
    const retried=await f.store.retry({datasetId:f.datasetId,slot});
    assert.equal(retried.state,'pending');assert.equal(retried.attempt,0);assert.equal(retried.errorCode,null);
    const blockedSlot='2026-11-06T00:00:00.000Z';
    await f.admin`insert into metaontoos_data.schedule_dispatches(workspace_id,dataset_id,slot,request_id,state,attempt,max_attempts,lease_owner,lease_expires_at,next_attempt_at) values(${f.scope},${f.datasetId},${blockedSlot}::timestamptz,${randomUUID()},'running',1,3,'worker-x',now()+interval '1 minute',now())`;
    await assert.rejects(f.store.cancel(f.datasetId,{slot:blockedSlot}),{code:'SCHEDULE_DISPATCH_NOT_CANCELLABLE'});
    const bulk=await f.store.cancel(f.datasetId,{});
    assert.equal(bulk.cancelled,1,'the bulk cancel takes the requeued pending row');
    assert.equal(bulk.skipped,1,'the running row is reported as not interruptible rather than silently cancelled');
  }finally{await f.close();}
});

test('lease recovery reuses the same request id and terminal expired leases fail closed',async()=>{
  const f=await fixture();
  try{
    const slot='2026-11-05T00:00:00.000Z',requestId=randomUUID();
    await f.store.enqueue([{datasetId:f.datasetId,slot,requestId}],3);
    await f.admin`update metaontoos_data.schedule_dispatches set state='running',attempt=1,lease_owner='crashed',lease_expires_at=now()-interval '1 second' where workspace_id=${f.scope} and dataset_id=${f.datasetId}`;
    const calls:string[]=[],worker=new SchedulerWorker({port:f.store,schedules:async()=>({items:[]}),runner:{run:async item=>{calls.push(item.requestId);return {id:randomUUID()};}},config:{...workerConfig,concurrency:1},owner:'worker-a'});
    await worker.tick();
    assert.deepEqual(calls,[requestId]);assert.equal((await f.store.list({datasetId:f.datasetId,page:1,pageSize:20})).items[0]!.state,'succeeded');
    const [recovered]=await f.admin`select attempt from metaontoos_data.schedule_dispatches where workspace_id=${f.scope} and dataset_id=${f.datasetId} and slot=${slot}::timestamptz`;
    assert.equal(recovered!.attempt,2);
    const terminalSlot='2026-11-07T00:00:00.000Z';
    await f.admin`insert into metaontoos_data.schedule_dispatches(workspace_id,dataset_id,slot,request_id,state,attempt,max_attempts,lease_owner,lease_expires_at,next_attempt_at) values(${f.scope},${f.datasetId},${terminalSlot}::timestamptz,${randomUUID()},'running',3,3,'worker-x',now()-interval '1 second',now())`;
    await worker.tick();
    assert.equal(calls.length,1,'a terminal expired lease is not executed again');
    const [terminal]=await f.admin`select state,error_code from metaontoos_data.schedule_dispatches where workspace_id=${f.scope} and dataset_id=${f.datasetId} and slot=${terminalSlot}::timestamptz`;
    assert.equal(terminal!.state,'failed');assert.equal(terminal!.error_code,'SCHEDULE_LEASE_EXPIRED');
  }finally{await f.close();}
});

test('0040 rollback drops the dispatch table atomically and leaves the applied schema intact',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  class RollbackProbe extends Error{}
  try{
    await assert.rejects(admin.begin(async tx=>{
      await tx.unsafe(`
        REVOKE ALL ON metaontoos_data.schedule_dispatches FROM metaontoos_ontology_app;
        DROP TABLE IF EXISTS metaontoos_data.schedule_dispatches;
      `);
      const tables=await tx`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name='schedule_dispatches'` as unknown as {count:number}[];
      assert.equal(tables[0]!.count,0,'rollback removes the dispatch table');
      const indexes=await tx`select count(*)::int as count from pg_indexes where schemaname='metaontoos_data' and tablename='schedule_dispatches'` as unknown as {count:number}[];
      assert.equal(indexes[0]!.count,0,'rollback removes its indexes with the table');
      throw new RollbackProbe();
    }),RollbackProbe);
    const tables=await admin`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name='schedule_dispatches'` as unknown as {count:number}[];
    assert.equal(tables[0]!.count,1,'the rolled-back probe leaves the applied schema intact');
  }finally{await admin.end();}
});
