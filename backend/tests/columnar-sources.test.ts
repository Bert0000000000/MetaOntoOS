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
import {assetIdentity} from '../src/data/domain.ts';
import type {DataColumnarSnapshot,DataQueryInput} from '../../frontend/packages/workbench/src/contracts/data.ts';

type KernelObject={objectId:string;model:{modelId:string;version:string;digest:string};typeId:string;values:Record<string,string|number|boolean>;revision:number};

test('columnar sources export asset, dataset and mapping-result rows consistently, then verify and delete the manifest',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-columnar-sources-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),memory=memoryObjectStore();
  const client=postgres(config.databaseUrl,{max:2,onnotice:()=>{}}),db=drizzle(client,{schema});
  const kernelObjects=new Map<string,KernelObject>();
  const fakeStore={initialize:async()=>{},transaction:async<T>(_workspace:string,_write:boolean,run:(tx:unknown)=>Promise<T>)=>run({getObjects:async(ids:string[])=>ids.map(id=>kernelObjects.get(id)).filter((value):value is KernelObject=>Boolean(value))})};
  const kernelConfig={provider:'neo4j' as const,origin:'http://127.0.0.1:1',username:'test',password:'test',namespace:'test'};
  const data=new DataRepository({...config,ontologyKernel:kernelConfig},{client,db,objectStore:memory.store},undefined,()=>fakeStore as never);
  const noKernel=new DataRepository({...config,ontologyKernel:undefined},{client,db,objectStore:memory.store},undefined,()=>fakeStore as never);
  const recognition=new RecognitionServiceImpl(new RecognitionRepository(ontology,memory.store));
  const sourceId=randomUUID(),runId=randomUUID(),datasetId='c'.repeat(64),emptyDatasetId='d'.repeat(64),shortDatasetId='e'.repeat(64),mappingRunId=randomUUID(),blockedMappingRunId=randomUUID();
  const columns=[{id:'column-1',column:1,name:'编号',types:{}},{id:'column-2',column:2,name:'金额',types:{}},{id:'column-3',column:3,name:'已付',types:{}}];
  try{
    await shared.load();await ontology.load();
    const csv='编号,金额,已付\nA,10,true\nB,20.5,false\nC,30,true\nD,,true\n';
    await recognition.create({entry:'upload',files:[{name:'orders.csv',base64:Buffer.from(csv).toString('base64')}]});
    const catalog=await data.list({}),asset=catalog.items.find(item=>item.kind==='table'&&item.rowCount===4);
    assert.ok(asset,'the uploaded table must be discoverable');
    const assetSnapshot=await data.exportColumnar(asset.id);
    const sourceQuery:DataQueryInput={filters:[{columnId:'column-1',op:'contains',value:'B'}],sort:{columnId:'column-1',direction:'asc'},aggregate:{kind:'sum',columnId:'column-2'},page:1,pageSize:10};
    const fromAsset=await data.query(asset.id,sourceQuery),fromColumnar=await data.queryColumnar(assetSnapshot.id,sourceQuery);
    assert.deepEqual(fromColumnar.columns.map(column=>[column.id,column.name]),fromAsset.columns.map(column=>[column.id,column.name]));
    assert.deepEqual(fromColumnar.rows.map(row=>row.values),fromAsset.rows.map(row=>row.values));
    assert.equal(fromColumnar.pagination.total,fromAsset.pagination.total);
    assert.equal(fromColumnar.aggregate!.value,fromAsset.aggregate!.value);
    assert.equal(fromColumnar.aggregate!.invalidRows,fromAsset.aggregate!.invalidRows);

    // One committed integration dataset, including its accepted checkpoint columns and rows.
    const sourcePayload={name:'接口来源',status:'active',config:{url:'https://erp.example.test',method:'GET',auth:{kind:'none'}}};
    await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${sourceId}::uuid,${randomUUID()}::uuid,'source-fp',${admin.json(sourcePayload)}::jsonb)`;
    const datasetPayload={name:'接口记录',description:'',mode:'copy',status:'active',fields:[{name:'编号'},{name:'金额'},{name:'已付'}]};
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload,current_run_id,current_count,current_columns) values(${scope},${datasetId},${sourceId}::uuid,${randomUUID()}::uuid,'dataset-fp',${admin.json(datasetPayload)}::jsonb,${runId}::uuid,3,${admin.json(columns)}::jsonb)`;
    const runSnapshot={fields:[{name:'编号'},{name:'金额'},{name:'已付'}],columns,mode:'copy'};
    const checkpoint={index:1,cursor:null,seenCursors:[],columns,done:true};
    await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,row_count,complete,lease_owner,lease_until,finished_at) values(${scope},${runId}::uuid,${datasetId},${randomUUID()}::uuid,'run-fp','sync','succeeded','owner',0,0,${admin.json(runSnapshot)}::jsonb,${admin.json(checkpoint)}::jsonb,3,true,${randomUUID()}::uuid,now()+interval '1 hour',now())`;
    const datasetRows=[{row:1,values:['X','10','true']},{row:2,values:['Y','20.5','false']},{row:3,values:['Z','30','true']}];
    for(const row of datasetRows)await admin`insert into metaontoos_data.integration_run_rows(workspace_id,run_id,row_index,values,raw_record) values(${scope},${runId}::uuid,${row.row},${admin.json(row.values)}::jsonb,'{}'::jsonb)`;

    const datasetSnapshot=await data.exportColumnarSource({sourceKind:'dataset',datasetId});
    assert.equal(datasetSnapshot.sourceKind,'dataset');assert.equal(datasetSnapshot.sourceId,datasetId);assert.equal(datasetSnapshot.sourceName,'接口记录');
    assert.deepEqual(datasetSnapshot.columns.map(column=>[column.id,column.name,column.type]),[['column-1','编号','string'],['column-2','金额','number'],['column-3','已付','boolean']]);
    const datasetAssetId=assetIdentity(datasetId,'table','接口记录'),datasetQuery:DataQueryInput={aggregate:{kind:'sum',columnId:'column-2'},page:1,pageSize:10};
    const fromDataset=await data.query(datasetAssetId,datasetQuery),datasetColumnar=await data.queryColumnar(datasetSnapshot.id,datasetQuery);
    assert.deepEqual(datasetColumnar.columns.map(column=>[column.id,column.name]),fromDataset.columns.map(column=>[column.id,column.name]));
    assert.equal(datasetColumnar.aggregate!.value,fromDataset.aggregate!.value);
    assert.equal((await data.exportColumnarSource({sourceKind:'dataset',datasetId})).id,datasetSnapshot.id,'the same dataset content reuses its snapshot');

    const datasetVerified=await data.verifyColumnar(datasetSnapshot.id);
    assert.equal(datasetVerified.match,true);
    const verifiedList=(await data.columnar({sourceKind:'dataset'})).items.find(item=>item.id===datasetSnapshot.id)!;
    assert.equal(verifiedList.sourceName,'接口记录');assert.ok(verifiedList.verifiedAt);assert.equal(verifiedList.verifiedSha256,datasetSnapshot.sha256);
    await admin`update metaontoos_data.integration_run_rows set values='["X","99","true"]'::jsonb where workspace_id=${scope} and run_id=${runId}::uuid and row_index=1`;
    const changed=await data.verifyColumnar(datasetSnapshot.id);
    assert.equal(changed.match,false);assert.notEqual(changed.recomputedSha,datasetSnapshot.sha256);assert.equal(changed.rowCount,3);

    // Missing run and a row-count mismatch are explicit refusals, never a partial snapshot.
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload,current_count,current_columns) values(${scope},${emptyDatasetId},${sourceId}::uuid,${randomUUID()}::uuid,'empty-fp',${admin.json({...datasetPayload,name:'空数据集'})}::jsonb,0,'[]'::jsonb)`;
    await assert.rejects(data.exportColumnarSource({sourceKind:'dataset',datasetId:emptyDatasetId}),{status:409,code:'COLUMNAR_SOURCE_UNAVAILABLE'});
    const shortRunId=randomUUID();
    await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload,current_run_id,current_count,current_columns) values(${scope},${shortDatasetId},${sourceId}::uuid,${randomUUID()}::uuid,'short-fp',${admin.json({...datasetPayload,name:'不完整数据集'})}::jsonb,${shortRunId}::uuid,3,${admin.json(columns)}::jsonb)`;
    await admin`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,row_count,complete,lease_owner,lease_until,finished_at) values(${scope},${shortRunId}::uuid,${shortDatasetId},${randomUUID()}::uuid,'short-run-fp','sync','succeeded','owner',0,0,${admin.json(runSnapshot)}::jsonb,${admin.json(checkpoint)}::jsonb,3,true,${randomUUID()}::uuid,now()+interval '1 hour',now())`;
    await admin`insert into metaontoos_data.integration_run_rows(workspace_id,run_id,row_index,values,raw_record) values(${scope},${shortRunId}::uuid,1,'["only"]'::jsonb,'{}'::jsonb)`;
    await assert.rejects(data.exportColumnarSource({sourceKind:'dataset',datasetId:shortDatasetId}),{status:409,code:'COLUMNAR_SOURCE_UNAVAILABLE'});

    // A committed mapping run reads its frozen expected object ids through the kernel.
    const mappingInput={plan:{datasetId,sourceRunId:runId,model:{modelId:'Order',version:'1',digest:'a'.repeat(64)},typeId:'Order',fields:[{propertyId:'code',columnId:'column-1',conversion:'string'},{propertyId:'amount',columnId:'column-2',conversion:'number'}]},source:{sourceId,datasetRevision:0,sourceRevision:0,rowCount:3,inputDigest:'digest'},graphRevision:'1',summary:{totalRows:3,validRows:2,issueCount:0,createCount:2,updateCount:1},issues:[],expected:[{objectId:'o1',revision:1,fields:['code','amount']},{objectId:'o2',revision:1,fields:['code','amount']}],relations:[],comparison:null,planDigest:'digest'};
    const outcome={state:'committed',operationId:'mapping-'+mappingRunId,receipt:{kind:'materializeObjects',entityId:'o1',revision:1}};
    await admin`insert into metaontoos_data.mapping_runs(workspace_id,id,actor_id,fingerprint,status,input,outcome) values(${scope},${mappingRunId}::uuid,'owner','mapping-fp','committed',${admin.json(mappingInput)}::jsonb,${admin.json(outcome)}::jsonb)`;
    await admin`insert into metaontoos_data.mapping_runs(workspace_id,id,actor_id,fingerprint,status,input,outcome) values(${scope},${blockedMappingRunId}::uuid,'owner','blocked-fp','ready',${admin.json(mappingInput)}::jsonb,'{}'::jsonb)`;
    kernelObjects.set('o1',{objectId:'o1',model:{modelId:'Order',version:'1',digest:'a'.repeat(64)},typeId:'Order',values:{code:'A',amount:10},revision:1});
    kernelObjects.set('o2',{objectId:'o2',model:{modelId:'Order',version:'1',digest:'a'.repeat(64)},typeId:'Order',values:{code:'B',amount:20.5},revision:1});
    const mappingSnapshot=await data.exportColumnarSource({sourceKind:'mapping-result',mappingRunId});
    assert.equal(mappingSnapshot.sourceKind,'mapping-result');assert.equal(mappingSnapshot.sourceId,mappingRunId);assert.equal(mappingSnapshot.sourceName,'Order');
    assert.deepEqual(mappingSnapshot.columns.map(column=>[column.id,column.type]),[['code','string'],['amount','number']]);
    const mappingSum=await data.queryColumnar(mappingSnapshot.id,{aggregate:{kind:'sum',columnId:'amount'},page:1,pageSize:10});
    assert.deepEqual(mappingSum.rows.map(row=>row.values),[['A','10'],['B','20.5']]);
    assert.equal(mappingSum.aggregate!.value,30.5);
    assert.equal((await data.verifyColumnar(mappingSnapshot.id)).match,true);
    await assert.rejects(noKernel.exportColumnarSource({sourceKind:'mapping-result',mappingRunId}),{status:503,code:'COLUMNAR_SOURCE_UNAVAILABLE'});
    await assert.rejects(data.exportColumnarSource({sourceKind:'mapping-result',mappingRunId:blockedMappingRunId}),{status:409,code:'COLUMNAR_SOURCE_UNAVAILABLE'});
    kernelObjects.delete('o2');
    await assert.rejects(data.exportColumnarSource({sourceKind:'mapping-result',mappingRunId}),{status:503,code:'COLUMNAR_SOURCE_UNAVAILABLE'});
    kernelObjects.set('o2',{objectId:'o2',model:{modelId:'Order',version:'1',digest:'a'.repeat(64)},typeId:'Order',values:{code:'B',amount:20.5},revision:1});

    const all=(await data.columnar()).items;
    assert.ok(all.some(item=>item.sourceKind==='asset'&&item.id===assetSnapshot.id&&item.sourceName.length>0));
    assert.ok(all.some(item=>item.sourceKind==='mapping-result'&&item.id===mappingSnapshot.id&&item.sourceName==='Order'));
    assert.ok((await data.columnar({sourceKind:'mapping-result'})).items.every(item=>item.sourceKind==='mapping-result'));
    await assert.rejects(data.columnar({sourceKind:'other'}),{status:422});

    // Deletion removes only the manifest; the content-addressed object stays in the store.
    const objectsBefore=memory.memory.size;
    assert.deepEqual(await data.deleteColumnar(datasetSnapshot.id),{id:datasetSnapshot.id,deleted:true,objectRetained:true});
    assert.equal(memory.memory.size,objectsBefore);
    assert.equal((await data.columnar()).items.some(item=>item.id===datasetSnapshot.id),false);
    await assert.rejects(data.queryColumnar(datasetSnapshot.id,{page:1,pageSize:10}),{status:404,code:'COLUMNAR_NOT_FOUND'});
    await assert.rejects(data.deleteColumnar(datasetSnapshot.id),{status:404,code:'COLUMNAR_NOT_FOUND'});
  }finally{
    await client.end();await shared.close();await ontology.close();
    await admin.begin(async tx=>{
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

test('0036 rollback restores the asset-only manifest shape transactionally',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  class RollbackProbe extends Error{}
  try{
    await assert.rejects(admin.begin(async tx=>{
      await tx.unsafe(`
        REVOKE DELETE ON metaontoos_data.columnar_snapshots FROM metaontoos_ontology_app;
        REVOKE UPDATE(verified_at,verified_sha256) ON metaontoos_data.columnar_snapshots FROM metaontoos_ontology_app;
        ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT IF EXISTS columnar_snapshots_verified_sha256_check;
        ALTER TABLE metaontoos_data.columnar_snapshots DROP COLUMN IF EXISTS verified_sha256;
        ALTER TABLE metaontoos_data.columnar_snapshots DROP COLUMN IF EXISTS verified_at;
        ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT IF EXISTS columnar_snapshots_source_kind_check;
        ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_source_kind_check CHECK(source_kind IN ('asset')) NOT VALID;
      `);
      const rows=await tx`select count(*)::int as count from information_schema.columns where table_schema='metaontoos_data' and table_name='columnar_snapshots' and column_name in ('verified_at','verified_sha256')` as unknown as {count:number}[];
      assert.equal(rows[0]!.count,0,'rollback drops the verification columns');
      throw new RollbackProbe();
    }),RollbackProbe);
    const columns=await admin`select count(*)::int as count from information_schema.columns where table_schema='metaontoos_data' and table_name='columnar_snapshots' and column_name in ('verified_at','verified_sha256')` as unknown as {count:number}[];
    assert.equal(columns[0]!.count,2,'rolled-back probe leaves the applied schema intact');
    const constraints=await admin`select pg_get_constraintdef(oid) as definition from pg_constraint where conname='columnar_snapshots_source_kind_check'` as unknown as {definition:string}[];
    assert.match(constraints[0]!.definition,/mapping-result/);
  }finally{await admin.end();}
});
