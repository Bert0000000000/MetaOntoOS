import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {datasetSchedules,scheduleRequestId} from '../src/data/integration-records.ts';

test('schedule due-times depend on the last success and the declared interval',()=>{
  const now=new Date('2026-11-02T12:00:00.000Z');
  const report=datasetSchedules([
    {id:'a',name:'每小时',intervalMinutes:60,lastSuccessAt:'2026-11-02T10:30:00.000Z'},
    {id:'b',name:'从未成功',intervalMinutes:60,lastSuccessAt:null},
    {id:'c',name:'刚成功',intervalMinutes:30,lastSuccessAt:'2026-11-02T11:45:00.000Z'},
  ],now);
  assert.deepEqual(report.items.map(item=>[item.datasetId,item.due]),[['a',true],['b',true],['c',false]]);
  assert.equal(report.items[0].nextDueAt,'2026-11-02T11:30:00.000Z');
  assert.equal(report.items[1].nextDueAt,null);
  assert.equal(report.now,'2026-11-02T12:00:00.000Z');
});

test('each due slot has a stable request id and a later slot gets a new one',()=>{
 const now=new Date('2026-11-02T12:00:00.000Z'),dataset={id:'a'.repeat(64),name:'每小时',intervalMinutes:60,lastSuccessAt:'2026-11-02T10:30:00.000Z'};
 const first=datasetSchedules([dataset],now).items[0],again=datasetSchedules([dataset],new Date('2026-11-02T12:30:00.000Z')).items[0];
 assert.equal(first.slot,'2026-11-02T11:30:00.000Z');
 assert.equal(first.dueAt,first.slot);
 assert.equal(first.requestId,scheduleRequestId(dataset.id,first.slot));
 assert.equal(first.requestId,again.requestId,'the same missed slot keeps its request id while waiting');
 assert.match(first.requestId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
 const advanced=datasetSchedules([{...dataset,lastSuccessAt:'2026-11-02T12:00:00.000Z'}],now).items[0];
 assert.equal(advanced.due,false);assert.equal(advanced.dueAt,null);
 assert.notEqual(advanced.requestId,first.requestId,'a different slot must not collide with the previous run');
 const never=datasetSchedules([{id:'b'.repeat(64),name:'从未成功',intervalMinutes:60,lastSuccessAt:null}],now).items[0];
 const neverSame=datasetSchedules([{id:'b'.repeat(64),name:'从未成功',intervalMinutes:60,lastSuccessAt:null}],new Date('2026-11-02T12:59:00.000Z')).items[0];
 assert.equal(never.slot,'2026-11-02T12:00:00.000Z','an unanchored schedule uses the interval-aligned clock slot');
 assert.equal(never.requestId,neverSame.requestId,'the same aligned slot is stable across polls');
 assert.notEqual(datasetSchedules([{id:'b'.repeat(64),name:'从未成功',intervalMinutes:60,lastSuccessAt:null}],new Date('2026-11-02T13:00:00.000Z')).items[0].requestId,never.requestId);
});

test('only enabled schedules are listed and their last success comes from a real run',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-schedules-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config);
  try{
    await shared.load();await ontology.load();
    const sourceId=randomUUID(),scheduled='a'.repeat(64),disabled='b'.repeat(64),runId=randomUUID();
    const payload=(name:string,schedule:{intervalMinutes:number;enabled:boolean}):any=>({name,description:'',sourceId,sourceRevision:1,mode:'copy',fields:[{name:'id',path:'/id'}],status:'active',schedule});
    await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${sourceId}::uuid,${randomUUID()}::uuid,'f','{"name":"来源"}'::jsonb)`;
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${scope},${scheduled},${sourceId}::uuid,${randomUUID()}::uuid,'f',${admin.json(payload('定时数据',{intervalMinutes:30,enabled:true}))})`;
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${scope},${disabled},${sourceId}::uuid,${randomUUID()}::uuid,'f',${admin.json(payload('停用数据',{intervalMinutes:30,enabled:false}))})`;
    await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,attempt,row_count,lease_owner,lease_until,started_at,finished_at)
      values(${scope},${runId}::uuid,${scheduled},${randomUUID()}::uuid,'f','sync','succeeded','operator',1,0,'{}'::jsonb,'{}'::jsonb,1,2,${randomUUID()}::uuid,now()+interval '1 minute',now()-interval '2 hours',now()-interval '2 hours')`;
    const report=await repo.schedules();
    assert.equal(report.items.length,1,'disabled schedules stay out of the due list');
    const [item]=report.items;
    assert.equal(item.datasetId,scheduled);assert.equal(item.name,'定时数据');assert.equal(item.intervalMinutes,30);assert.equal(item.due,true);
    assert.ok(Math.abs(Date.parse(report.now)-Date.parse(item.lastSuccessAt!)-2*3_600_000)<60_000);
    assert.equal(Date.parse(item.nextDueAt!),Date.parse(item.lastSuccessAt!)+30*60_000);
  }finally{
    await shared.close();await ontology.close();await repo.close();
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
