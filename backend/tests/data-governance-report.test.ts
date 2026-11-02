import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {DataRepository} from '../src/data/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';

test('governance reports uncovered external properties and stale datasets',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-governance-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config);let data:DataRepository|undefined;
  try{
    await shared.load();let baseline=await ontology.load();
    const model={working:{
      objects:[{id:'partner',name:'业务伙伴',properties:[
        {id:'name',name:'名称',origin:'source',required:true},
        {id:'status',name:'状态',origin:'source',required:false},
        {id:'local',name:'本地字段',origin:'platform',required:false},
      ]}],
      bindings:[{objectId:'partner',mappings:[{propertyId:'name'}]}],
      valueRules:[{objectId:'partner',propertyId:'status',authoritativeSourceId:'source-a'}],
    }};
    await admin`update metaontoos_ontology.workspaces set revision=1, snapshot=${admin.json({revision:1,updatedAt:new Date().toISOString(),model})} where id=${scope}`;
    const sourceId=randomUUID(),datasetId='b'.repeat(64),runId=randomUUID();
    await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${sourceId}::uuid,${randomUUID()}::uuid,'f','{"name":"接口来源"}'::jsonb)`;
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${scope},${datasetId},${sourceId}::uuid,${randomUUID()}::uuid,'f','{"name":"接口数据"}'::jsonb)`;
    await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,attempt,row_count,lease_owner,lease_until,started_at,finished_at)
      values(${scope},${runId}::uuid,${datasetId},${randomUUID()}::uuid,'f','sync','succeeded','operator',1,0,'{}'::jsonb,'{}'::jsonb,1,3,${randomUUID()}::uuid,now()+interval '1 minute',now()-interval '48 hours',now()-interval '48 hours')`;
    data=new DataRepository(config);
    const report=await data.governance({staleAfterHours:24});
    assert.equal(report.modelSource,'pg-snapshot');assert.equal(report.modelRevision,1);assert.equal(report.coverageReason,null);
    assert.deepEqual(report.coverage!.summary,{objects:1,externalProperties:2,covered:2,uncovered:0});
    assert.equal(report.freshness.stale,1);assert.equal(report.freshness.staleAfterHours,24);
    assert.equal(report.freshness.items[0].id,datasetId);assert.ok(Math.abs(report.freshness.items[0].ageHours!-48)<1);assert.equal(report.freshness.items[0].stale,true);
    const relaxed=await data.governance({staleAfterHours:72});assert.equal(relaxed.freshness.stale,0);
    for(const bad of [{staleAfterHours:0},{staleAfterHours:721},{staleAfterHours:'x'},{page:1}])assert.throws(()=>data!.governance(bad),{status:422});
  }finally{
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
    await admin.end();await data?.close();await shared.close();await ontology.close();
  }
});
