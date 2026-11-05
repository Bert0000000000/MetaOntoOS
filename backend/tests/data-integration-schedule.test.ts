import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';

test('a due schedule slot is idempotent, a new slot creates a new run, and disabled or early slots are refused',async()=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const source=await readConfig(),scope='test-schedule-run-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 // The executor is deliberately a no-op here: this test proves slot/request-id semantics, not transport.
 runtime.schedule=()=>{};
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 try{
  await shared.load();await ontology.load();
  const sourceId=randomUUID(),datasetId='c'.repeat(64),baselineRunId=randomUUID();
  const payload=(enabled:boolean)=>({name:'定时副本',description:'',sourceId,sourceRevision:0,mode:'copy',fields:[{name:'id',path:'/id'}],status:'active',schedule:{intervalMinutes:5,enabled}});
  await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${sourceId}::uuid,${randomUUID()}::uuid,'f',${admin.json({name:'来源',status:'active',config:{},check:{revision:0,credentialVersion:null}})}::jsonb)`;
  await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${scope},${datasetId},${sourceId}::uuid,${randomUUID()}::uuid,'f',${admin.json(payload(true))})`;
  await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,attempt,row_count,lease_owner,lease_until,started_at,finished_at)
    values(${scope},${baselineRunId}::uuid,${datasetId},${randomUUID()}::uuid,'f','sync','succeeded','operator',0,0,'{}'::jsonb,'{}'::jsonb,1,1,${randomUUID()}::uuid,now()+interval '1 minute',now()-interval '2 hours',now()-interval '2 hours')`;
  const initial=(await repo.schedules()).items.find(item=>item.datasetId===datasetId)!;
  assert.equal(initial.due,true);
  const first=await service.runSchedule({datasetId,expectedDueAt:initial.slot});
  assert.equal(first.requestId,initial.requestId);assert.equal(first.datasetId,datasetId);assert.equal(first.kind,'sync');
  await admin`update metaontoos_data.integration_runs set status='failed',finished_at=now() where workspace_id=${scope} and id=${first.id}::uuid`;
  const retried=await service.runSchedule({datasetId,expectedDueAt:initial.slot});
  assert.equal(retried.id,first.id,'a retry of the same slot returns the same run');
  assert.equal((await admin`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${scope} and request_id=${initial.requestId}::uuid`)[0]!.n,1);
  await assert.rejects(service.runSchedule({datasetId,expectedDueAt:'2026-01-01T00:00:00.000Z'}),{code:'SCHEDULE_SLOT_STALE'});
  const currentSuccess=randomUUID();
  await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,attempt,row_count,lease_owner,lease_until,started_at,finished_at)
    values(${scope},${currentSuccess}::uuid,${datasetId},${randomUUID()}::uuid,'f','sync','succeeded','operator',0,0,'{}'::jsonb,'{}'::jsonb,1,1,${randomUUID()}::uuid,now()+interval '1 minute',now(),now())`;
  await assert.rejects(service.runSchedule({datasetId}),{code:'SCHEDULE_NOT_DUE'});
  await admin`delete from metaontoos_data.integration_runs where workspace_id=${scope} and id=${currentSuccess}::uuid`;
  await admin`update metaontoos_data.integration_runs set finished_at=now()-interval '6 minutes' where workspace_id=${scope} and id=${baselineRunId}::uuid`;
  const next=(await repo.schedules()).items.find(item=>item.datasetId===datasetId)!;
  assert.equal(next.due,true);assert.notEqual(next.requestId,initial.requestId);
  const second=await service.runSchedule({datasetId,expectedDueAt:next.slot});
  assert.notEqual(second.id,first.id,'a new due slot creates a new run');assert.equal(second.requestId,next.requestId);
  await admin`update metaontoos_data.integration_datasets set payload=${admin.json(payload(false))}::jsonb where workspace_id=${scope} and id=${datasetId}`;
  await assert.rejects(service.runSchedule({datasetId}),{code:'SCHEDULE_DISABLED'});
  const created=await admin`select request_id from metaontoos_data.integration_runs where workspace_id=${scope} and request_id in(${initial.requestId}::uuid,${next.requestId}::uuid) order by request_id`;
  assert.deepEqual(created.map((row:any)=>row.request_id),[initial.requestId,next.requestId].sort(),'each slot owns exactly one run request');
 }finally{
  runtime.close();await shared.close();await ontology.close();await repo.close();
  await admin.begin(async tx=>{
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
