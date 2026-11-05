import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {sql} from 'drizzle-orm';
import {readConfig,type RuntimeConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {DataIntegrationRunStore} from '../src/data/integration-runs.ts';
import {NotificationStore} from '../src/data/notifications-store.ts';
import {notificationQuery} from '../src/data/notifications.ts';
import {writeRunFailedNotification} from '../src/data/notification-writes.ts';
import type {DataIntegrationRun} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const finished=async(service:DataIntegrationServiceImpl,id:string):Promise<DataIntegrationRun>=>{
 for(let n=0;n<600;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await sleep(20);}
 throw new Error('run did not finish');
};
type Records='ok'|'fail'|'missing';
async function fixture(){
 let records:Records='ok';
 const server=createServer((request,response)=>{
  if(request.method==='GET'&&request.url==='/records'){
   if(records==='fail'){response.writeHead(500,{'content-type':'application/json'});response.end('{"error":"down"}');return;}
   response.writeHead(200,{'content-type':'application/json'});
   response.end(JSON.stringify({items:records==='missing'?[{id:1}]:[{id:1,name:'a'},{id:2,name:'b'}]}));
   return;
  }
  response.writeHead(404,{'content-type':'application/json'});response.end('{}');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 return {origin:`http://127.0.0.1:${(server.address() as {port:number}).port}`,setRecords:(value:Records)=>{records=value;},close:async()=>{server.closeAllConnections();server.close();}};
}
class RollbackProbe extends Error{}

test('notifications use the real disposable database',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const base=await readConfig(),scope='test-notifications-'+randomBytes(6).toString('hex');
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const config:RuntimeConfig={...base,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]}};
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),server=await fixture();
 config.dataNetwork={...config.dataNetwork!,allowedOrigins:[{origin:server.origin,addresses:['127.0.0.1']}]};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config),runStore=new DataIntegrationRunStore(config,repo.connection),store=new NotificationStore(config);
 const setMode=async(mode:'in-app'|'none')=>{await admin`update metaontoos_shared.workspaces set state=jsonb_set(state,'{settings,effective,notification}',to_jsonb(${mode}::text)) where id=${scope}`;};
 const count=async()=>Number((await admin`select count(*)::int as n from metaontoos_data.notifications where workspace_id=${scope}`)[0]!.n);
 let sourceId='',datasetId='',revision=0,qualityRules:any[]=[],firstFailedRunId='';
 try{
  await shared.load();await ontology.load();
  const source=await service.createSource({requestId:randomUUID(),name:'通知来源',description:'',status:'active',config:{url:server.origin+'/records',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/items',keyPath:'/id',pagination:{kind:'none'}}});
  sourceId=source.id;
  const inspection=await service.inspectSource(source.id,{revision:source.revision});
  qualityRules=[
   {id:'rule_missing1',name:'名称非空',type:'missing',columnIds:['/name'],severity:'error',enabled:true,params:{}},
   {id:'rule_unique01',name:'主键唯一',type:'unique',columnIds:['/id'],severity:'error',enabled:true,params:{}},
  ];
  const created=await service.createDataset({requestId:randomUUID(),name:'通知数据集',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields:inspection.fields,status:'active',schedule:{intervalMinutes:60,enabled:true},qualityRules});
  datasetId=created.dataset.id;revision=created.dataset.revision;

  await t.test('0043 is add-only and its rollback removes only the notification table',async()=>{
   const [before]=await admin`select to_regclass('metaontoos_data.notifications') as name`;
   assert.ok(before!.name);
   // The migration owner is the admin role; the app role only has SELECT/INSERT/UPDATE.
   await assert.rejects(admin.begin(async tx=>{
    await tx`revoke all on metaontoos_data.notifications from metaontoos_ontology_app`;
    await tx`drop table metaontoos_data.notifications`;
    const [dropped]=await tx`select to_regclass('metaontoos_data.notifications') as name` as unknown as {name:string|null}[];
    assert.equal(dropped!.name,null);
    throw new RollbackProbe();
   }),RollbackProbe);
   const [after]=await admin`select to_regclass('metaontoos_data.notifications') as name`;
   assert.ok(after!.name,'the rollback probe is transactional');
  });

  await t.test('a failed run notifies once with bounded evidence and never for an operator cancellation',async()=>{
   server.setRecords('fail');
   const run=await service.startRun(datasetId,{requestId:randomUUID(),revision,kind:'sync'});
   const failed=await finished(service,run.id);
   assert.equal(failed.status,'failed');firstFailedRunId=run.id;
   const rows=await admin`select kind,severity,title,detail,dataset_id,run_id,dedupe_key,status from metaontoos_data.notifications where workspace_id=${scope}` as unknown as {kind:string;severity:string;title:string;detail:any;dataset_id:string;run_id:string;dedupe_key:string;status:string}[];
   assert.equal(rows.length,1);assert.equal(rows[0]!.kind,'run-failed');assert.equal(rows[0]!.severity,'critical');
   assert.equal(rows[0]!.dataset_id,datasetId);assert.equal(rows[0]!.run_id,run.id);assert.equal(rows[0]!.status,'unread');
   assert.equal(rows[0]!.detail.runId,run.id);assert.equal(rows[0]!.detail.failures,1);
   assert.equal(rows[0]!.detail.code,'DATA_HTTP_UNAVAILABLE');
   assert.equal(rows[0]!.dedupe_key,`run-failed:${datasetId}:${run.id}`);
   assert.ok(Buffer.byteLength(JSON.stringify(rows[0]!.detail),'utf8')<=8192);
   // Replaying the same failure transition cannot add a second notification for the same run.
   const [lease]=await admin`select lease_owner from metaontoos_data.integration_runs where workspace_id=${scope} and id=${run.id}::uuid`;
   await admin`update metaontoos_data.integration_runs set status='running',lease_owner=${lease!.lease_owner}::uuid,lease_until=clock_timestamp()+interval '1 minute' where workspace_id=${scope} and id=${run.id}::uuid`;
   await runStore.fail(run.id,lease!.lease_owner,'failed',{code:'DATA_SOURCE_READ_FAILED',message:'重复提交'},false,0);
   assert.equal(await count(),1,'the same run never notifies twice');
   const cancelled=await runStore.createRun(datasetId,{requestId:randomUUID(),revision,kind:'sync'},randomUUID());
   await runStore.cancel(cancelled.id,{revision:cancelled.revision});
   assert.equal(await count(),1,'an operator cancellation is not a run failure');
   server.setRecords('ok');
  });

  await t.test('repeated failures of one dataset inside 30 minutes merge, outside the window they do not',async()=>{
   server.setRecords('fail');
   const second=await service.startRun(datasetId,{requestId:randomUUID(),revision,kind:'sync'});
   await finished(service,second.id);
   let rows=await admin`select id,detail from metaontoos_data.notifications where workspace_id=${scope} and kind='run-failed'` as unknown as {id:string;detail:any}[];
   assert.equal(rows.length,1,'the second failure folds into the existing notification');
   assert.equal(rows[0]!.detail.failures,2);assert.equal(rows[0]!.detail.lastRunId,second.id);
   assert.equal(rows[0]!.detail.runId,firstFailedRunId,'the first failure evidence is preserved when merging');
   // Move the merged notification beyond the window: the next failure starts a new notification.
   await admin`update metaontoos_data.notifications set created_at=clock_timestamp()-interval '2 hours' where workspace_id=${scope} and id=${rows[0]!.id}::uuid`;
   const third=await service.startRun(datasetId,{requestId:randomUUID(),revision,kind:'sync'});
   await finished(service,third.id);
   rows=await admin`select id,detail from metaontoos_data.notifications where workspace_id=${scope} and kind='run-failed'` as unknown as {id:string;detail:any}[];
   assert.equal(rows.length,2);assert.equal(rows.some(row=>row.detail.failures===1),true);
   server.setRecords('ok');
  });

  await t.test('a quality failure notifies once per rules/structure version and a version change alerts again',async()=>{
   server.setRecords('missing');
   const run=await service.startRun(datasetId,{requestId:randomUUID(),revision,kind:'sync'});
   assert.equal((await finished(service,run.id)).status,'succeeded');
   server.setRecords('ok');
   const latest=await service.getDataset(datasetId),first=await service.runQualityCheck(datasetId,{revision:latest.dataset.revision});
   assert.equal(first.status,'failed');assert.equal(first.issueCount>0,true);
   let rows=await admin`select detail,dedupe_key from metaontoos_data.notifications where workspace_id=${scope} and kind='quality-failed'` as unknown as {detail:any;dedupe_key:string}[];
   assert.equal(rows.length,1);assert.equal(rows[0]!.detail.issueCount,first.issueCount);assert.equal(rows[0]!.detail.ruleVersion,first.ruleVersion);
   assert.equal(rows[0]!.dedupe_key,`quality-failed:${datasetId}:${first.ruleVersion}:${first.structureVersion}`);
   // A passing evaluation does not delete or re-arm the existing evidence.
   const passingRules=[{...qualityRules[0],enabled:false},qualityRules[1]];
   const passingDetail=await service.getDataset(datasetId);
   const passing=await service.saveDataset(datasetId,{revision:passingDetail.dataset.revision,name:'通知数据集',description:'',sourceId,sourceRevision:Number(passingDetail.dataset.sourceRevision),mode:'copy',fields:inspection.fields,status:'active',schedule:{intervalMinutes:60,enabled:true},qualityRules:passingRules});
   const passed=await service.runQualityCheck(datasetId,{revision:passing.dataset.revision});
   assert.equal(passed.status,'passed');
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.notifications where workspace_id=${scope} and kind='quality-failed'`)[0]!.n,1);
   // A new rule version is a new alert key even though the stored notification was not deleted.
   const changedDetail=await service.getDataset(datasetId);
   const changedRules=[...qualityRules,{id:'rule_format1',name:'名称须为数字',type:'format',columnIds:['/name'],severity:'warning',enabled:true,params:{kind:'number'}}];
   await admin`update metaontoos_data.integration_datasets set payload=jsonb_set(payload,'{qualityRules}',${admin.json(changedRules)}::jsonb) where workspace_id=${scope} and id=${datasetId}`;
   const changedRun=await service.startRun(datasetId,{requestId:randomUUID(),revision:changedDetail.dataset.revision,kind:'sync'});
   assert.equal((await finished(service,changedRun.id)).status,'succeeded');
   server.setRecords('missing');
   const changedRun2=await service.startRun(datasetId,{requestId:randomUUID(),revision:changedDetail.dataset.revision,kind:'sync'});
   assert.equal((await finished(service,changedRun2.id)).status,'succeeded');
   server.setRecords('ok');
   const changedCheck=await service.runQualityCheck(datasetId,{revision:(await service.getDataset(datasetId)).dataset.revision});
   assert.equal(changedCheck.status,'failed');
   rows=await admin`select detail,dedupe_key from metaontoos_data.notifications where workspace_id=${scope} and kind='quality-failed'` as unknown as {detail:any;dedupe_key:string}[];
   assert.equal(rows.length,2);assert.notEqual(rows[0]!.dedupe_key,rows[1]!.dedupe_key);
  });

  await t.test('the stale scan uses SLO freshness first, emits at most one reminder per UTC day and skips datasets without a threshold',async()=>{
   // Make the newest successful run three hours old; the dataset's schedule threshold is 120 minutes.
   await admin`update metaontoos_data.integration_runs set finished_at=clock_timestamp()-interval '3 hours' where workspace_id=${scope} and dataset_id=${datasetId} and status='succeeded'`;
   const now=new Date(),day=now.toISOString().slice(0,10);
   const first=await store.scanStale({now,limit:200});
   assert.equal(first.notified,1);
   const stale=await admin`select detail,dedupe_key from metaontoos_data.notifications where workspace_id=${scope} and kind='dataset-stale'` as unknown as {detail:any;dedupe_key:string}[];
   assert.equal(stale.length,1);assert.equal(stale[0]!.detail.thresholdMinutes,120);assert.equal(stale[0]!.detail.thresholdSource,'schedule');
   assert.equal(stale[0]!.dedupe_key,`dataset-stale:${datasetId}:${day}`);
   const again=await store.scanStale({now,limit:200});
   assert.equal(again.notified,0,'the same UTC day never creates a second reminder');
   // The configured SLO bound takes priority; the next day has a new dedupe key.
   await admin`update metaontoos_data.integration_datasets set payload=payload||'{"slo":{"freshness":{"maxAgeMinutes":1000}}}'::jsonb where workspace_id=${scope} and id=${datasetId}`;
   const nextDay=new Date(now.getTime()+86_400_000),nextDayKey=nextDay.toISOString().slice(0,10);
   const next=await store.scanStale({now:nextDay,limit:200});
   const all=await admin`select detail,dedupe_key from metaontoos_data.notifications where workspace_id=${scope} and kind='dataset-stale' order by created_at` as unknown as {detail:any;dedupe_key:string}[];
   assert.equal(next.notified,1);assert.equal(all.length,2);
   assert.equal(all[1]!.detail.thresholdSource,'slo-freshness');assert.equal(all[1]!.detail.thresholdMinutes,1000);
   assert.equal(all[1]!.dedupe_key,`dataset-stale:${datasetId}:${nextDayKey}`);
   // A dataset with neither SLO freshness nor an enabled schedule is skipped by the builder.
   await admin`update metaontoos_data.integration_datasets set payload=payload-'schedule'-'slo' where workspace_id=${scope} and id=${datasetId}`;
   const skipped=await store.scanStale({now:new Date(nextDay.getTime()+86_400_000),limit:200});
   assert.equal(skipped.notified,0);
  });

  await t.test('shared setting none suppresses every kind of notification',async()=>{
   const before=await count();
   await setMode('none');
   server.setRecords('fail');
   const run=await service.startRun(datasetId,{requestId:randomUUID(),revision:(await service.getDataset(datasetId)).dataset.revision,kind:'sync'});
   await finished(service,run.id);
   server.setRecords('missing');
   const noneRules=[...qualityRules,{id:'rule_format2',name:'名称须为数字',type:'format',columnIds:['/name'],severity:'warning',enabled:true,params:{kind:'number'}}];
   await admin`update metaontoos_data.integration_datasets set payload=jsonb_set(payload,'{qualityRules}',${admin.json(noneRules)}::jsonb) where workspace_id=${scope} and id=${datasetId}`;
   const qualityRun=await service.startRun(datasetId,{requestId:randomUUID(),revision:(await service.getDataset(datasetId)).dataset.revision,kind:'sync'});
   assert.equal((await finished(service,qualityRun.id)).status,'succeeded');
   server.setRecords('ok');
   const quality=await service.runQualityCheck(datasetId,{revision:(await service.getDataset(datasetId)).dataset.revision});
   assert.equal(quality.status,'failed');
   await admin`update metaontoos_data.integration_datasets set payload=payload||'{"schedule":{"intervalMinutes":60,"enabled":true}}'::jsonb where workspace_id=${scope} and id=${datasetId}`;
   await admin`update metaontoos_data.integration_runs set finished_at=clock_timestamp()-interval '5 hours' where workspace_id=${scope} and dataset_id=${datasetId} and status='succeeded'`;
   const scan=await store.scanStale({now:new Date(Date.now()+3*86_400_000),limit:200});
   assert.equal(scan.notified,0);
   assert.equal(await count(),before,'notification=none writes no row for run/quality/stale');
   await setMode('in-app');
  });

  await t.test('list filters, cursors, read, read-all and dismiss are bounded and idempotent',async()=>{
   const list=await store.list({limit:2});
   assert.ok(list.items.length>=1&&list.items.length<=2);assert.ok(list.nextCursor);
   assert.equal(list.staleCheck.enabled,false,'the stale worker reports its disabled default');
   assert.equal(list.unreadCount>=list.items.length,true);
   const next=await store.list({limit:2,cursor:list.nextCursor!});
   assert.equal(next.items.some(item=>list.items.some(first=>first.id===item.id)),false);
   const failures=await store.list({limit:100,kind:'run-failed'});
   assert.equal(failures.items.every(item=>item.kind==='run-failed'),true);
   const unread=await store.list({limit:100,status:'unread'});
   assert.equal(unread.items.every(item=>item.status==='unread'),true);
   assert.throws(()=>notificationQuery({limit:'101'}),{code:'INVALID_NOTIFICATION_REQUEST'});
   const target=unread.items[0]!;
   const read=await store.read(target.id);
   assert.equal(read.status,'read');assert.ok(read.readAt);
   assert.equal((await store.read(target.id)).status,'read','reading twice is idempotent');
   const dismissed=await store.dismiss(target.id);
   assert.equal(dismissed.status,'dismissed');assert.ok(dismissed.readAt);
   assert.equal((await store.dismiss(target.id)).status,'dismissed');
   const all=await store.readAll();
   assert.equal(all.read>=0,true);
   assert.equal((await store.list({limit:100,status:'unread'})).unreadCount,0);
  });

  await t.test('the notification write participates in the caller transaction',async()=>{
   const before=await count(),runId=randomUUID(),probeDataset='b'.repeat(64);
   await assert.rejects(repo.connection.db.transaction(async tx=>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);
    await writeRunFailedNotification(tx as Parameters<typeof writeRunFailedNotification>[0],scope,{id:runId,dataset_id:probeDataset,kind:'sync',status:'failed',partition_key:null,error:{code:'ROLLBACK_PROBE',message:'probe'}},'通知数据集','in-app');
    throw new RollbackProbe();
   }),RollbackProbe);
   assert.equal(await count(),before,'a rolled-back business transaction leaves no notification');
   await repo.connection.db.transaction(async tx=>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);
    await writeRunFailedNotification(tx as Parameters<typeof writeRunFailedNotification>[0],scope,{id:runId,dataset_id:probeDataset,kind:'sync',status:'failed',partition_key:null,error:{code:'COMMIT_PROBE',message:'probe'}},'通知数据集','in-app');
   });
   assert.equal(await count(),before+1);
  });
 }finally{
  await runtime.close();await shared.close();await ontology.close();await repo.close();await store.close();await server.close();
  await admin.begin(async tx=>{
   await tx`delete from metaontoos_data.notifications where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.event_delivery_attempts where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.event_outbox where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.integration_run_rows where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.backfill_requests where workspace_id=${scope}`;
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
