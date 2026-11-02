import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {DataRepository} from '../src/data/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';

test('the run centre merges mapping and integration runs with attempts and receipts',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-operations-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config);let data:DataRepository|undefined;
  try{
    await shared.load();await ontology.load();
    const sourceId=randomUUID(),datasetId='a'.repeat(64),runId=randomUUID(),mappingId=randomUUID();
    await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${sourceId}::uuid,${randomUUID()}::uuid,'f','{"name":"接口来源"}'::jsonb)`;
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${scope},${datasetId},${sourceId}::uuid,${randomUUID()}::uuid,'f','{"name":"接口数据"}'::jsonb)`;
    await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,attempt,row_count,error,lease_owner,lease_until)
      values(${scope},${runId}::uuid,${datasetId},${randomUUID()}::uuid,'f','sync','failed','operator',1,0,'{}'::jsonb,'{}'::jsonb,2,12,'{"message":"来源超时"}'::jsonb,${randomUUID()}::uuid,now()+interval '1 minute')`;
    const outcome=admin.json({state:'rejected',operationId:'mapping-'+mappingId,code:'RULE_IDENTITY_KEY'});
    await admin`insert into metaontoos_data.mapping_runs(workspace_id,id,actor_id,fingerprint,status,input,outcome,created_at) values(${scope},${mappingId}::uuid,'operator','f','rejected','{"plan":{"typeId":"partner"},"summary":{}}'::jsonb,${outcome},now()-interval '1 minute')`;
    data=new DataRepository(config);const page=await data.operations({limit:10});
    assert.equal(page.limit,10);assert.equal(page.items.length,2);
    const [integration,mapping]=page.items;
    assert.deepEqual({source:integration.source,kind:integration.kind,status:integration.status,label:integration.label,attempt:integration.attempt,rowCount:integration.rowCount,problem:integration.problem,operationId:integration.operationId},{source:'integration',kind:'sync',status:'failed',label:'接口数据',attempt:2,rowCount:12,problem:'来源超时',operationId:null});
    assert.equal(mapping.source,'mapping');assert.equal(mapping.label,'partner');assert.equal(mapping.problem,'RULE_IDENTITY_KEY');assert.equal(mapping.operationId,'mapping-'+mappingId);assert.equal(mapping.attempt,1);
    assert.ok(Date.parse(integration.at)>Date.parse(mapping.at),'newest run first');
    assert.deepEqual((await data.operations({limit:1})).items.map(item=>item.id),[runId]);
    for(const bad of [{limit:0},{limit:51},{limit:'05'},{page:1},{limit:5,extra:true}])assert.throws(()=>data!.operations(bad),{status:422});
  }finally{
    await admin.begin(async tx=>{
      await tx`delete from metaontoos_data.integration_runs where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.mapping_runs where workspace_id=${scope}`;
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
