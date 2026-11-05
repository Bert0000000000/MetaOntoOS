import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {readConfig} from '../src/config.ts';
import {DataRepository} from '../src/data/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
import * as schema from '../src/ontology/schema.ts';
import type {ComputeDefinition} from '../../frontend/packages/workbench/src/contracts/data.ts';

test('saved compute definitions execute bounded queries and joins, reuse results and refuse limits',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-compute-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),memory=memoryObjectStore();
  const client=postgres(config.databaseUrl,{max:2,onnotice:()=>{}}),db=drizzle(client,{schema});
  const data=new DataRepository(config,{client,db,objectStore:memory.store});
  const recognition=new RecognitionServiceImpl(new RecognitionRepository(ontology,memory.store));
  try{
    await shared.load();await ontology.load();
    const upload=async(name:string,rows:string[])=>recognition.create({entry:'upload',files:[{name,base64:Buffer.from(rows.join('\n')+'\n').toString('base64')}]});
    await upload('orders.csv',['编号,金额','A,10','B,20.5','C,30','A,40']);
    await upload('customers.csv',['编号,名称','A,甲','B,乙','A,甲二']);
    const catalog=await data.list({});
    const ordersAsset=catalog.items.find(item=>item.kind==='table'&&item.rowCount===4)!;
    const customersAsset=catalog.items.find(item=>item.kind==='table'&&item.rowCount===3)!;
    assert.ok(ordersAsset&&customersAsset,'both uploaded tables must be discoverable');

    const definition:ComputeDefinition={kind:'query',sources:[{kind:'asset',id:ordersAsset.id}],fields:['column-1','column-2'],filters:[{columnId:'column-2',op:'gt',value:'10'}],sort:[{columnId:'column-2',direction:'desc'}],limit:10};
    assert.deepEqual((await data.listComputeDefinitions()).items,[]);
    const saved=await data.createComputeDefinition({name:'订单查询',definition});
    assert.equal(saved.revision,1);assert.equal(saved.status,'active');assert.match(saved.digest,/^[a-f0-9]{64}$/);
    assert.deepEqual(saved.definition,definition);
    assert.equal((await data.getComputeDefinition(saved.id)).name,'订单查询');

    // Revision CAS: exactly one writer wins the next revision.
    const renamed=await data.updateComputeDefinition(saved.id,{revision:1,name:'订单查询 v2'});
    assert.equal(renamed.revision,2);assert.equal(renamed.name,'订单查询 v2');
    await assert.rejects(data.updateComputeDefinition(saved.id,{revision:1,name:'过期写入'}),{status:409,code:'REVISION_CONFLICT'});
    await assert.rejects(async()=>data.updateComputeDefinition(saved.id,{revision:2,name:'   '}),{status:422,code:'INVALID_COMPUTE_DEFINITION'});

    const run=await data.runComputeDefinition(saved.id,{requestId:'query-run-1'});
    assert.equal(run.status,'succeeded');assert.ok(run.resultSnapshotId);assert.equal(run.resultRowCount,3);
    assert.equal(run.evidence.sources[0]!.kind,'asset');assert.equal(run.evidence.sources[0]!.rowCount,4);
    assert.equal(run.evidence.output!.sha256.length,64);
    const result=await data.queryColumnar(run.resultSnapshotId!,{page:1,pageSize:10});
    assert.deepEqual(result.rows.map(row=>row.values),[['A','40'],['C','30'],['B','20.5']]);
    const listed=(await data.columnar({sourceKind:'compute-result'})).items.find(item=>item.id===run.resultSnapshotId)!;
    assert.equal(listed.sourceName,'订单查询 v2 · 计算结果');
    assert.equal((await data.verifyColumnar(run.resultSnapshotId!)).match,true);

    // requestId is the idempotency key, including a concurrent duplicate.
    const [same,concurrent]=await Promise.all([data.runComputeDefinition(saved.id,{requestId:'query-run-1'}),data.runComputeDefinition(saved.id,{requestId:'query-run-1'})]);
    assert.equal(same.id,run.id);assert.equal(concurrent.id,run.id);
    assert.equal((await data.listComputeRuns({definitionId:saved.id})).items.filter(item=>item.id===run.id).length,1);
    const second=await data.runComputeDefinition(saved.id,{requestId:'query-run-2'});
    assert.notEqual(second.id,run.id);assert.equal(second.status,'succeeded');
    assert.equal((await data.listComputeRuns({definitionId:saved.id})).items.length,2);

    const joinDefinition:ComputeDefinition={kind:'join',sources:[{kind:'asset',id:ordersAsset.id},{kind:'asset',id:customersAsset.id}],fields:['s0.column-1','s0.column-2','s1.column-2'],filters:[],sort:[{columnId:'s0.column-2',direction:'asc'}],joins:[{left:'s0.column-1',right:'s1.column-1'}],limit:100};
    const joined=await data.createComputeDefinition({name:'订单客户连接',definition:joinDefinition});
    const joinRun=await data.runComputeDefinition(joined.id,{requestId:'join-run-1'});
    assert.equal(joinRun.status,'succeeded');assert.equal(joinRun.resultRowCount,5);
    const joinResult=await data.queryColumnar(joinRun.resultSnapshotId!,{page:1,pageSize:10});
    assert.deepEqual(joinResult.columns.map(column=>column.id),['s0.column-1','s0.column-2','s1.column-2']);
    assert.deepEqual(joinResult.rows.map(row=>row.values),[['A','10','甲'],['A','10','甲二'],['B','20.5','乙'],['A','40','甲'],['A','40','甲二']]);

    // An integration dataset is a valid source and reads its committed run rows.
    const httpSourceId=randomUUID(),runId=randomUUID(),datasetId='c'.repeat(64);
    const datasetColumns=[{id:'column-1',column:1,name:'编号',types:{}},{id:'column-2',column:2,name:'金额',types:{}}];
    await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${httpSourceId}::uuid,${randomUUID()}::uuid,'source-fp',${admin.json({name:'接口来源',status:'active',config:{url:'https://erp.example.test',method:'GET',auth:{kind:'none'}}})}::jsonb)`;
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload,current_run_id,current_count,current_columns) values(${scope},${datasetId},${httpSourceId}::uuid,${randomUUID()}::uuid,'dataset-fp',${admin.json({name:'接口记录',description:'',mode:'copy',status:'active',fields:[{name:'编号'},{name:'金额'}]})}::jsonb,${runId}::uuid,2,${admin.json(datasetColumns)}::jsonb)`;
    await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,row_count,complete,lease_owner,lease_until,finished_at) values(${scope},${runId}::uuid,${datasetId},${randomUUID()}::uuid,'run-fp','sync','succeeded','owner',0,0,${admin.json({columns:datasetColumns})}::jsonb,${admin.json({index:1,cursor:null,seenCursors:[],columns:datasetColumns,done:true})}::jsonb,2,true,${randomUUID()}::uuid,now()+interval '1 hour',now())`;
    await admin`insert into metaontoos_data.integration_run_rows(workspace_id,run_id,row_index,values,raw_record) values(${scope},${runId}::uuid,1,'["X","10"]'::jsonb,'{}'::jsonb)`;
    await admin`insert into metaontoos_data.integration_run_rows(workspace_id,run_id,row_index,values,raw_record) values(${scope},${runId}::uuid,2,'["Y","20"]'::jsonb,'{}'::jsonb)`;
    const datasetDefinition:ComputeDefinition={kind:'query',sources:[{kind:'dataset',id:datasetId}],fields:['column-1','column-2'],filters:[],sort:[{columnId:'column-2',direction:'desc'}],limit:10};
    const datasetSaved=await data.createComputeDefinition({name:'接口查询',definition:datasetDefinition});
    const datasetRun=await data.runComputeDefinition(datasetSaved.id,{requestId:'dataset-run-1'});
    assert.equal(datasetRun.status,'succeeded');assert.equal(datasetRun.resultRowCount,2);
    assert.deepEqual((await data.queryColumnar(datasetRun.resultSnapshotId!,{page:1,pageSize:10})).rows.map(row=>row.values),[['Y','20'],['X','10']]);

    // A source that becomes unavailable fails the run without creating a result snapshot.
    const beforeFailure=(await data.columnar({sourceKind:'compute-result'})).items.length;
    await data.save(ordersAsset.id,{revision:0,name:ordersAsset.name,description:'',status:'disabled'});
    await assert.rejects(data.runComputeDefinition(saved.id,{requestId:'query-run-disabled-source'}),{code:'ASSET_DISABLED'});
    const failed=(await data.listComputeRuns({definitionId:saved.id})).items.find(item=>item.evidence.requestId==='query-run-disabled-source')!;
    assert.equal(failed.status,'failed');assert.equal(failed.resultSnapshotId,null);assert.equal(failed.errorCode,'ASSET_DISABLED');assert.ok(failed.evidence.error);
    assert.equal((await data.columnar({sourceKind:'compute-result'})).items.length,beforeFailure,'a failed run adds no snapshot');
    await data.save(ordersAsset.id,{revision:1,name:ordersAsset.name,description:'',status:'active'});

    // Disabled definitions cannot run; a definition with runs can only be disabled.
    const disabled=await data.updateComputeDefinition(saved.id,{revision:2,status:'disabled'});
    await assert.rejects(data.runComputeDefinition(saved.id,{requestId:'disabled-definition'}),{status:409,code:'COMPUTE_DEFINITION_DISABLED'});
    await data.updateComputeDefinition(saved.id,{revision:disabled.revision,status:'active'});
    await assert.rejects(data.deleteComputeDefinition(saved.id),{status:409,code:'COMPUTE_DEFINITION_IN_USE'});
    const removable=await data.createComputeDefinition({name:'可删除定义',definition:{...definition,limit:5}});
    assert.deepEqual(await data.deleteComputeDefinition(removable.id),{id:removable.id,deleted:true});
    await assert.rejects(data.getComputeDefinition(removable.id),{status:404,code:'COMPUTE_DEFINITION_NOT_FOUND'});

    // Two 250-row sources joined on one key produce 62,500 rows: the output ceiling refuses it.
    await upload('left.csv',['键,值',...Array.from({length:250},(_,index)=>`K,${index}`)]);
    await upload('right.csv',['键,值',...Array.from({length:250},(_,index)=>`K,r${index}`)]);
    const big=catalogItems(await data.list({})).filter(item=>item.rowCount===250);
    assert.equal(big.length,2,'both 250-row sources must be discoverable');
    const oversized:ComputeDefinition={kind:'join',sources:[{kind:'asset',id:big[0]!.id},{kind:'asset',id:big[1]!.id}],fields:['s0.column-1','s1.column-2'],filters:[],sort:[],joins:[{left:'s0.column-1',right:'s1.column-1'}],limit:50000};
    const oversizedDefinition=await data.createComputeDefinition({name:'超限连接',definition:oversized});
    await assert.rejects(data.runComputeDefinition(oversizedDefinition.id,{requestId:'oversized-join'}),{code:'COMPUTE_RESULT_TOO_LARGE'});
    const oversizedRun=(await data.listComputeRuns({definitionId:oversizedDefinition.id})).items[0]!;
    assert.equal(oversizedRun.status,'failed');assert.equal(oversizedRun.resultSnapshotId,null);assert.equal(oversizedRun.errorCode,'COMPUTE_RESULT_TOO_LARGE');
  }finally{
    await client.end();await shared.close();await ontology.close();
    await admin.begin(async tx=>{
      await tx`delete from metaontoos_data.compute_runs where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.compute_definitions where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.mapping_runs where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_run_rows where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_runs where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.columnar_snapshots where workspace_id=${scope}`;
      await tx`delete from metaontoos_storage.objects where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.asset_favorites where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.asset_views where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.asset_versions where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.recognition_attachments where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.recognition_adoptions where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.recognition_tasks where workspace_id=${scope}`;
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

function catalogItems(catalog:{items:Array<{kind:string;rowCount:number;id:string}>}){return catalog.items.filter(item=>item.kind==='table');}

test('0037 rollback restores the pre-compute schema transactionally',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  class RollbackProbe extends Error{}
  try{
    await assert.rejects(admin.begin(async tx=>{
      await tx.unsafe(`
        REVOKE ALL ON metaontoos_data.compute_runs FROM metaontoos_ontology_app;
        REVOKE ALL ON metaontoos_data.compute_definitions FROM metaontoos_ontology_app;
        DROP TABLE IF EXISTS metaontoos_data.compute_runs;
        DROP TABLE IF EXISTS metaontoos_data.compute_definitions;
        ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT IF EXISTS columnar_snapshots_source_kind_check;
        ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_source_kind_check
          CHECK(source_kind IN ('asset','dataset','mapping-result')) NOT VALID;
      `);
      const tables=await tx`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in ('compute_definitions','compute_runs')` as unknown as {count:number}[];
      assert.equal(tables[0]!.count,0,'rollback removes both compute tables');
      throw new RollbackProbe();
    }),RollbackProbe);
    const tables=await admin`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in ('compute_definitions','compute_runs')` as unknown as {count:number}[];
    assert.equal(tables[0]!.count,2,'rolled-back probe leaves the applied schema intact');
    const constraints=await admin`select pg_get_constraintdef(oid) as definition from pg_constraint where conname='columnar_snapshots_source_kind_check'` as unknown as {definition:string}[];
    assert.match(constraints[0]!.definition,/compute-result/);
  }finally{await admin.end();}
});
