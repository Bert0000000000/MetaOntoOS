import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {sql} from 'drizzle-orm';
import {readConfig,resolveEventRelayConfig,type RuntimeConfig} from '../src/config.ts';
import type {DataNetworkPolicy} from '../src/data/http-network.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {DataIntegrationRunStore} from '../src/data/integration-runs.ts';
import {EventOutboxStore,eventExportQuery,eventListQuery} from '../src/data/event-store.ts';
import {EventRelay} from '../src/data/event-relay.ts';
import {createHttpEventSink} from '../src/data/event-sink.ts';
import {appendLineageEvent} from '../src/data/lineage-outbox.ts';
import {datasetLineageEvent,lineageEventId} from '../src/data/lineage-events.ts';
import type {DataIntegrationRun} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const finished=async(service:DataIntegrationServiceImpl,id:string):Promise<DataIntegrationRun>=>{
 for(let n=0;n<600;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await sleep(20);}
 throw new Error('run did not finish');
};
interface SinkCall {idempotencyKey:string|undefined;body:string}
type Fixture={origin:string;setRecords:(value:'ok'|'fail')=>void;setEvents:(value:'ok'|'fail')=>void;calls:SinkCall[];close:()=>Promise<void>};
async function fixture():Promise<Fixture>{
 let records:'ok'|'fail'='ok',events:'ok'|'fail'='ok';const calls:SinkCall[]=[];
 const server=createServer(async(request,response)=>{
  if(request.method==='GET'&&request.url==='/records'){
   if(records==='fail'){response.writeHead(500,{'content-type':'application/json'});response.end('{"error":"down"}');return;}
   response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify({items:[{id:1,name:'a'},{id:2,name:'b'}]}));return;
  }
  if(request.method==='POST'&&request.url==='/events'){
   let body='';for await(const part of request)body+=part;
   calls.push({idempotencyKey:request.headers['idempotency-key'] as string|undefined,body});
   if(events==='fail'){response.writeHead(503,{'content-type':'application/json'});response.end('{"error":"sink down"}');return;}
   response.writeHead(202,{'content-type':'application/json'});response.end('{"accepted":true}');return;
  }
  response.writeHead(404,{'content-type':'application/json'});response.end('{}');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
 return {origin,setRecords:value=>{records=value;},setEvents:value=>{events=value;},calls,close:async()=>{server.closeAllConnections();server.close();}};
}

test('the OpenLineage outbox uses the real disposable database',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const base=await readConfig(),scope='test-openlineage-'+randomBytes(6).toString('hex');
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')),adminUrl=new URL(adminConfig.databaseUrl);
 const config:RuntimeConfig={...base,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]}};
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),server=await fixture();
 const dataNetwork:DataNetworkPolicy={...config.dataNetwork!,allowedOrigins:[{origin:server.origin,addresses:['127.0.0.1']}]};
 config.dataNetwork=dataNetwork;
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config),runStore=new DataIntegrationRunStore(config,repo.connection),events=new EventOutboxStore(config,repo.connection);
 let sourceId='',datasetId='';
 try{
  await shared.load();await ontology.load();
  const source=await service.createSource({requestId:randomUUID(),name:'事件来源',description:'',status:'active',config:{url:server.origin+'/records',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/items',keyPath:'/id',pagination:{kind:'none'}}});
  sourceId=source.id;
  const inspection=await service.inspectSource(source.id,{revision:source.revision});
  const created=await service.createDataset({requestId:randomUUID(),name:'事件数据集',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields:inspection.fields,status:'active'});
  datasetId=created.dataset.id;
  // Metadata-change evidence (0044) writes its own DATASET events; schema lineage assertions
  // deliberately ignore those `_metaontoos` events.
  const datasetEvents=async()=>admin`select * from metaontoos_data.event_outbox where workspace_id=${scope} and aggregate_kind='dataset' and not (payload ? '_metaontoos') order by occurred_at,id`;

  await t.test('dataset creation writes a DATASET event in the same transaction and a run emits START/RUNNING/COMPLETE',async()=>{
   const initial=await datasetEvents();
   assert.equal(initial.length,1);assert.equal(initial[0]!.event_type,'DATASET');
   const payload=initial[0]!.payload as any;
   assert.equal(payload.eventType,'DATASET');assert.equal(payload.dataset.name,`dataset:${datasetId}`);assert.equal(payload.dataset.facets.metaontoos_contract.version,1);
   assert.deepEqual(payload.dataset.facets.schema.fields.map((field:any)=>field.name),inspection.fields.map(field=>field.name));
   const run=await service.startRun(datasetId,{requestId:randomUUID(),revision:created.dataset.revision,kind:'sync'});
   const done=await finished(service,run.id);
   assert.equal(done.status,'succeeded');assert.equal(done.rowCount,2);
   const rows=(await admin`select event_type,payload from metaontoos_data.event_outbox where workspace_id=${scope} and aggregate_id=${run.id} order by occurred_at,id`) as unknown as {event_type:string;payload:any}[];
   assert.deepEqual(rows.map(row=>row.event_type).sort(),['COMPLETE','RUNNING','START']);
   for(const row of rows)assert.equal(row.payload.run.runId,run.id);
   const complete=rows.find(row=>row.event_type==='COMPLETE')!.payload;
   assert.equal(complete.run.facets.metaontoos_run.rowCount,2);assert.equal(complete.job.name,`dataset:${datasetId}`);
  });

  await t.test('a source failure emits FAIL, a cancelled pending run emits ABORT, and events are idempotent per transition',async()=>{
   server.setRecords('fail');
   const run=await service.startRun(datasetId,{requestId:randomUUID(),revision:created.dataset.revision,kind:'sync'});
   const failed=await finished(service,run.id);
   assert.equal(failed.status,'failed');
   server.setRecords('ok');
   const failEvents=(await admin`select event_type,payload from metaontoos_data.event_outbox where workspace_id=${scope} and aggregate_id=${run.id}`) as unknown as {event_type:string;payload:any}[];
   assert.deepEqual(failEvents.map(row=>row.event_type).sort(),['FAIL','RUNNING','START']);
   assert.equal(failEvents.find(row=>row.event_type==='FAIL')!.payload.run.facets.errorMessage.message,failed.error!.code);
   const pending=await runStore.createRun(datasetId,{requestId:randomUUID(),revision:created.dataset.revision,kind:'sync'},randomUUID());
   await runStore.cancel(pending.id,{revision:pending.revision});
   const abortEvents=(await admin`select event_type from metaontoos_data.event_outbox where workspace_id=${scope} and aggregate_id=${pending.id}`) as unknown as {event_type:string}[];
   assert.deepEqual(abortEvents.map(row=>row.event_type).sort(),['ABORT','START']);
   // Replaying the same transition is a no-op, not a second event.
   const before=(await admin`select count(*)::int as n from metaontoos_data.event_outbox where workspace_id=${scope}`)[0]!.n;
   await runStore.cancel(pending.id,{revision:Number(await runStore.getRun(pending.id).then(view=>view.revision))});
   const after=(await admin`select count(*)::int as n from metaontoos_data.event_outbox where workspace_id=${scope}`)[0]!.n;
   assert.equal(after,before);
  });

  await t.test('a dataset event is produced only when the structure or contract version changes',async()=>{
   const initial=(await datasetEvents()).length,revision=Number(created.dataset.revision);
   const unchanged={name:'事件数据集',description:'',sourceId:sourceId,sourceRevision:Number(source.revision),mode:'copy' as const,fields:inspection.fields,status:'active' as const};
   const saved=await service.saveDataset(datasetId,{...unchanged,revision});
   assert.equal(saved.dataset.revision,revision+1);assert.equal((await datasetEvents()).length,initial,'an unchanged save emits no dataset event');
   const changed=await service.saveDataset(datasetId,{...unchanged,fields:[...inspection.fields,{name:'备注',path:'/note'}],revision:saved.dataset.revision});
   const rows=await datasetEvents();
   assert.equal(rows.length,initial+1);assert.equal(changed.dataset.contract!.version,2);
   const event=rows.at(-1)!.payload as any;
   assert.equal(event.dataset.facets.metaontoos_contract.version,2);assert.ok(event.dataset.facets.schema.fields.some((field:any)=>field.name==='备注'));
  });

  await t.test('list/detail/export use newest-first cursors, bounded limits and omit payloads from the list',async()=>{
   const list=await events.list({limit:3});
   assert.equal(list.items.length,3);assert.ok(list.nextCursor);assert.equal(list.relay.enabled,false);
   assert.equal((list.items[0] as any).payload,undefined,'the list never carries the payload');
   const second=await events.list({limit:3,cursor:list.nextCursor!});
   assert.equal(second.items.some(item=>list.items.some(first=>first.id===item.id)),false,'the cursor advances');
   const complete=await events.list({limit:100,type:'COMPLETE'});
   assert.ok(complete.items.length>0&&complete.items.every(item=>item.eventType==='COMPLETE'));
   const runOnly=await events.list({limit:100,aggregateKind:'run'});
   assert.ok(runOnly.items.every(item=>item.aggregateKind==='run'));
   const detail=await events.read(complete.items[0]!.id);
   assert.equal(detail.id,complete.items[0]!.id);assert.equal(typeof detail.payload.eventType,'string');
   assert.throws(()=>eventListQuery({limit:'101'}),{code:'INVALID_DATA_INTEGRATION_REQUEST'});
   assert.throws(()=>eventExportQuery({limit:'501'}),{code:'INVALID_DATA_INTEGRATION_REQUEST'});
   const page=await events.export({limit:2});
   assert.equal(page.events.length,2);assert.ok(page.nextCursor);assert.equal((page.events[0] as any).eventType===undefined,false,'export returns OpenLineage payloads');
   const nextPage=await events.export({limit:2,cursor:page.nextCursor!});
   assert.notEqual(JSON.stringify(nextPage.events[0]),JSON.stringify(page.events[0]));
  });

  await t.test('transaction rollback removes both the business row and its outbox event',async()=>{
   class RollbackProbe extends Error{}
   const backfillId=randomUUID(),requestId=randomUUID(),event=datasetLineageEvent({workspaceId:scope,eventTime:new Date().toISOString(),datasetId,revision:777,source:{id:sourceId,connector:'http-json'},columns:[{name:'id',type:'unknown'}],contract:{version:9,compatPolicy:'strict',primaryKey:[]}});
   await assert.rejects(repo.connection.db.transaction(async tx=>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);
    await tx.execute(sql`insert into metaontoos_data.backfill_requests(workspace_id,id,dataset_id,request_id,unit,start_date,end_date,state,plan,summary,created_by) values(${scope},${backfillId}::uuid,${datasetId},${requestId}::uuid,'day','2026-11-10','2026-11-11','queued','[]'::jsonb,'[]'::jsonb,'test')`);
    await appendLineageEvent(tx as Parameters<typeof appendLineageEvent>[0],scope,event);
    throw new RollbackProbe();
   }),RollbackProbe);
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.backfill_requests where workspace_id=${scope} and id=${backfillId}::uuid`)[0]!.n,0);
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.event_outbox where workspace_id=${scope} and id=${event.id}::uuid`)[0]!.n,0);
   await repo.connection.db.transaction(async tx=>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);
    await tx.execute(sql`insert into metaontoos_data.backfill_requests(workspace_id,id,dataset_id,request_id,unit,start_date,end_date,state,plan,summary,created_by) values(${scope},${backfillId}::uuid,${datasetId},${requestId}::uuid,'day','2026-11-10','2026-11-11','queued','[]'::jsonb,'[]'::jsonb,'test')`);
    await appendLineageEvent(tx as Parameters<typeof appendLineageEvent>[0],scope,event);
   });
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.backfill_requests where workspace_id=${scope} and id=${backfillId}::uuid`)[0]!.n,1);
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.event_outbox where workspace_id=${scope} and id=${event.id}::uuid`)[0]!.n,1);
  });

  await t.test('the relay delivers with Idempotency-Key, records attempts, backs off, stops at maxAttempts and replays',async()=>{
   // Isolate the relay from the lifecycle events already written.
   await admin`update metaontoos_data.event_outbox set status='delivered',delivered_at=clock_timestamp() where workspace_id=${scope} and status='pending'`;
   const enqueue=async(revision:number)=>{const event=datasetLineageEvent({workspaceId:scope,eventTime:new Date().toISOString(),datasetId,revision,source:{id:sourceId,connector:'http-json'},columns:[{name:'id',type:'unknown'}],contract:{version:revision,compatPolicy:'strict',primaryKey:[]}});
    await repo.connection.db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);await appendLineageEvent(tx as Parameters<typeof appendLineageEvent>[0],scope,event);});return event;};
   const relayConfig=(value:Partial<Parameters<typeof resolveEventRelayConfig>[0]>={})=>resolveEventRelayConfig({enabled:true,intervalMs:1000,concurrency:1,maxAttempts:2,backoffMs:1000,sinkUrl:server.origin+'/events',...value});
   const relay=(configValue:ReturnType<typeof relayConfig>)=>new EventRelay({port:events,config:configValue,sink:createHttpEventSink({url:server.origin+'/events',policy:config.dataNetwork,timeoutMs:2000})});

   const first=await enqueue(101),start=server.calls.length;
   await relay(relayConfig()).tick();
   const delivered=(await admin`select status,attempts,delivered_at,replays from metaontoos_data.event_outbox where workspace_id=${scope} and id=${first.id}::uuid`)[0]!;
   assert.equal(delivered.status,'delivered');assert.equal(delivered.attempts,1);assert.ok(delivered.delivered_at);
   const call=server.calls.at(-1)!;assert.equal(server.calls.length,start+1);assert.equal(call.idempotencyKey,first.id);
   assert.equal((JSON.parse(call.body) as {eventType:string}).eventType,'DATASET');
   const attempts=(await admin`select attempt,status,error_code from metaontoos_data.event_delivery_attempts where workspace_id=${scope} and outbox_id=${first.id}::uuid order by attempt`) as unknown as {attempt:number;status:string;error_code:string|null}[];
   assert.deepEqual(attempts.map(row=>[row.attempt,row.status]),[[1,'delivered']]);

   const failed=await enqueue(102);server.setEvents('fail');
   await relay(relayConfig()).tick();
   const failedRow=(await admin`select status,attempts,last_error from metaontoos_data.event_outbox where workspace_id=${scope} and id=${failed.id}::uuid`)[0]!;
   assert.equal(failedRow.status,'pending');assert.equal(failedRow.attempts,1);assert.equal(failedRow.last_error,'EVENT_SINK_STATUS');
   const failedAttempt=(await admin`select status,error_code from metaontoos_data.event_delivery_attempts where workspace_id=${scope} and outbox_id=${failed.id}::uuid and attempt=1`)[0]!;
   assert.equal(failedAttempt.status,'failed');assert.equal(failedAttempt.error_code,'EVENT_SINK_STATUS');
   await admin`update metaontoos_data.event_outbox set available_at=clock_timestamp() where workspace_id=${scope} and id=${failed.id}::uuid`;
   server.setEvents('ok');await relay(relayConfig()).tick();
   assert.equal((await admin`select status,attempts from metaontoos_data.event_outbox where workspace_id=${scope} and id=${failed.id}::uuid`)[0]!.status,'delivered');
   assert.equal((await admin`select attempts from metaontoos_data.event_outbox where workspace_id=${scope} and id=${failed.id}::uuid`)[0]!.attempts,2);

   const terminal=await enqueue(103);server.setEvents('fail');
   await relay(relayConfig({maxAttempts:2})).tick();
   await admin`update metaontoos_data.event_outbox set available_at=clock_timestamp() where workspace_id=${scope} and id=${terminal.id}::uuid`;
   await relay(relayConfig({maxAttempts:2})).tick();
   assert.equal((await admin`select status,attempts,last_error from metaontoos_data.event_outbox where workspace_id=${scope} and id=${terminal.id}::uuid`)[0]!.status,'failed');
   const terminalCalls=server.calls.length;
   await admin`update metaontoos_data.event_outbox set available_at=clock_timestamp() where workspace_id=${scope} and id=${terminal.id}::uuid`;
   await relay(relayConfig({maxAttempts:2})).tick();
   assert.equal(server.calls.length,terminalCalls,'a terminal failure is not retried');

   server.setEvents('ok');
   const replay1=await events.replay(first.id);
   assert.equal(replay1.status,'pending');assert.equal(replay1.replays,1);
   const replayCall=server.calls.length;await relay(relayConfig()).tick();
   assert.equal(server.calls.length,replayCall+1);assert.equal(server.calls.at(-1)!.idempotencyKey,first.id);
   assert.equal((await admin`select status,attempts,replays from metaontoos_data.event_outbox where workspace_id=${scope} and id=${first.id}::uuid`)[0]!.attempts,2);
   await events.replay(first.id);await relay(relayConfig()).tick();
   await events.replay(first.id);await relay(relayConfig()).tick();
   assert.equal((await admin`select replays from metaontoos_data.event_outbox where workspace_id=${scope} and id=${first.id}::uuid`)[0]!.replays,3);
   await assert.rejects(events.replay(first.id),{code:'EVENT_REPLAY_LIMIT'});
  });

  await t.test('the relay claims an event at most once per lease across concurrent workers',async()=>{
   await admin`update metaontoos_data.event_outbox set status='delivered',delivered_at=clock_timestamp() where workspace_id=${scope} and status='pending'`;
   const event=datasetLineageEvent({workspaceId:scope,eventTime:new Date().toISOString(),datasetId,revision:201,source:{id:sourceId,connector:'http-json'},columns:[],contract:{version:201,compatPolicy:'strict',primaryKey:[]}});
   await repo.connection.db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);await appendLineageEvent(tx as Parameters<typeof appendLineageEvent>[0],scope,event);});
   const first=await events.claim('worker-a',60000,2),second=await events.claim('worker-b',60000,2);
   assert.ok(first);assert.equal(second,null,'an in-flight lease is not claimable by another owner');
   assert.equal(first.id,event.id);assert.equal(first.attempt,1);
  });

  await t.test('0042 rollback removes both event tables atomically',async()=>{
   class RollbackProbe extends Error{}
   await assert.rejects(admin.begin(async tx=>{
    await tx.unsafe(`
      REVOKE ALL ON metaontoos_data.event_delivery_attempts FROM metaontoos_ontology_app;
      REVOKE ALL ON metaontoos_data.event_outbox FROM metaontoos_ontology_app;
      DROP TABLE IF EXISTS metaontoos_data.event_delivery_attempts;
      DROP TABLE IF EXISTS metaontoos_data.event_outbox;
    `);
    const tables=await tx`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in('event_outbox','event_delivery_attempts')` as unknown as {count:number}[];
    assert.equal(tables[0]!.count,0,'rollback removes both tables');
    throw new RollbackProbe();
   }),RollbackProbe);
   const tables=await admin`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in('event_outbox','event_delivery_attempts')` as unknown as {count:number}[];
   assert.equal(tables[0]!.count,2,'the rolled-back probe leaves the applied schema intact');
  });
 }finally{
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  await server.close();
  await admin.begin(async tx=>{
   // The metadata-change log is append-only (0044): a test workspace can only be removed by
   // disabling its immutability trigger for this bounded cleanup transaction.
   await tx`alter table metaontoos_data.metadata_change_log disable trigger metadata_change_log_immutable`;
   await tx`delete from metaontoos_data.metadata_change_log where workspace_id=${scope}`;
   await tx`alter table metaontoos_data.metadata_change_log enable trigger metadata_change_log_immutable`;
   await tx`delete from metaontoos_data.metadata_change_projection where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.metadata_change_proposals where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.event_delivery_attempts where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.event_outbox where workspace_id=${scope}`;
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
  await admin.end();
 }
});
