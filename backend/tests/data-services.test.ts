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
import type {DataServiceDefinition,MetricDefinition} from '../../frontend/packages/workbench/src/contracts/data.ts';

test('published data services issue immutable contracts, gate consumers, enforce quotas and keep invocation evidence',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-services-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),memory=memoryObjectStore();
  const client=postgres(config.databaseUrl,{max:3,onnotice:()=>{}}),db=drizzle(client,{schema});
  const data=new DataRepository(config,{client,db,objectStore:memory.store});
  const recognition=new RecognitionServiceImpl(new RecognitionRepository(ontology,memory.store));
  try{
    await shared.load();await ontology.load();
    const upload=async(name:string,rows:string[])=>recognition.create({entry:'upload',files:[{name,base64:Buffer.from(rows.join('\n')+'\n').toString('base64')}]});
    await upload('orders.csv',['日期,客户,金额,数量','2026-01-01,A,10,1','2026-01-15,A,20,2','2026-02-02,B,5,3','2026-02-02,B,30,4']);
    const asset=(await data.list({})).items.find(item=>item.kind==='table'&&item.rowCount===4)!;
    assert.ok(asset,'the uploaded table must be discoverable');
    const assetColumns=(await data.get(asset.id)).columns.map(column=>column.id);
    assert.deepEqual(assetColumns,['column-1','column-2','column-3','column-4']);

    const definition:DataServiceDefinition={
      source:{kind:'asset',id:asset.id},columns:['column-2','column-3'],
      filters:[{columnId:'column-3',op:'gt',value:'5'}],maxRows:10,description:'订单金额只读服务',
    };
    assert.deepEqual((await data.listDataServices()).items,[]);
    const draft=await data.createDataService({name:'订单服务',definition});
    assert.equal(draft.revision,1);assert.equal(draft.status,'draft');assert.equal(draft.publishedAt,null);assert.equal(draft.invocationCount,0);
    assert.match(draft.digest,/^[a-f0-9]{64}$/);assert.deepEqual(draft.definition,definition);
    assert.deepEqual((await data.dataService(draft.id)).recentVersions,[]);

    // Draft CAS: exactly one writer wins the next revision.
    const renamed=await data.updateDataService(draft.id,{revision:1,name:'订单服务 v2'});
    assert.equal(renamed.revision,2);assert.equal(renamed.name,'订单服务 v2');assert.equal(renamed.status,'draft');
    await assert.rejects(data.updateDataService(draft.id,{revision:1,name:'过期写入'}),{status:409,code:'REVISION_CONFLICT'});
    await assert.rejects(data.updateDataService(draft.id,{revision:2,definition:{...definition,columns:['column-9']}}),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});

    const published=await data.publishDataService(draft.id);
    assert.equal(published.status,'published');assert.equal(published.revision,2);assert.ok(published.publishedAt);
    assert.deepEqual(published.recentVersions.map(version=>version.revision),[2]);
    await assert.rejects(data.publishDataService(draft.id),{status:409,code:'SERVICE_ALREADY_PUBLISHED'});

    // Editing a published contract creates the next draft revision and requires a new publish.
    const nextDraft=await data.updateDataService(draft.id,{revision:2,name:'订单服务 v3'});
    assert.equal(nextDraft.revision,3);assert.equal(nextDraft.status,'draft');assert.equal(nextDraft.publishedAt,null);
    const republished=await data.publishDataService(draft.id);
    assert.equal(republished.revision,3);assert.equal(republished.status,'published');
    assert.deepEqual(republished.recentVersions.map(version=>version.revision),[3,2]);

    // Published versions are append-only even for a role that owns the table.
    await assert.rejects(admin`update metaontoos_data.data_service_versions set digest=${'f'.repeat(64)} where workspace_id=${scope} and service_id=${draft.id}::uuid and revision=2`,/append-only/);
    await assert.rejects(admin`delete from metaontoos_data.data_service_versions where workspace_id=${scope} and service_id=${draft.id}::uuid and revision=2`,/append-only/);

    // An unapproved consumer cannot invoke; approval is owner-only and idempotent.
    const selfConsumer=await data.registerServiceConsumer(draft.id,{label:'本工作区'});
    assert.equal(selfConsumer.status,'pending');
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'before-approval'}),{status:403,code:'CONSUMER_NOT_APPROVED'});
    const approvedSelf=await data.approveServiceConsumer(draft.id,selfConsumer.consumerId);
    assert.equal(approvedSelf.status,'active');assert.ok(approvedSelf.approvedBy);assert.ok(approvedSelf.approvedAt);
    assert.equal((await data.approveServiceConsumer(draft.id,selfConsumer.consumerId)).status,'active');
    await assert.rejects(data.registerServiceConsumer(draft.id,{}),{status:409,code:'CONSUMER_ALREADY_REGISTERED'});

    // A successful invocation is bounded, attributed and replayable without counting twice.
    const invoked=await data.invokeDataService(draft.id,{requestId:'req-1',limit:1});
    assert.equal(invoked.invocation.status,'succeeded');assert.equal(invoked.replayed,false);
    assert.equal(invoked.rows.length,1);assert.deepEqual(invoked.columns.map(column=>column.id),['column-2','column-3']);
    assert.equal(invoked.invocation.serviceRevision,3);
    assert.equal(invoked.invocation.evidence.service.digest,republished.digest);
    assert.match(invoked.invocation.evidence.source.digest,/^[a-f0-9]{64}$/);
    assert.deepEqual(invoked.invocation.evidence.columns,['column-2','column-3']);
    assert.ok(Array.isArray(invoked.invocation.evidence.maskedColumns));
    const replay=await data.invokeDataService(draft.id,{requestId:'req-1',limit:10});
    assert.equal(replay.replayed,true);assert.equal(replay.rows.length,1);
    const afterReplay=await data.serviceInvocations(draft.id,{pageSize:50});
    assert.equal(afterReplay.items.filter(item=>item.requestId==='req-1').length,1,'a repeated request id stores one invocation');

    const filtered=await data.invokeDataService(draft.id,{requestId:'req-filter',filters:[{columnId:'column-2',op:'eq',value:'A'}],limit:10});
    assert.equal(filtered.rows.length,2);
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'req-filter-oracle',filters:[{columnId:'column-1',op:'eq',value:'A'}]}),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
    const paged=await data.invokeDataService(draft.id,{requestId:'req-page-2',page:2,pageSize:1});
    assert.equal(paged.rows.length,1);assert.equal(paged.pagination?.page,2);assert.equal(paged.pagination?.pageSize,1);assert.equal(paged.pagination?.total,3);assert.equal(paged.pagination?.totalPages,3);
    assert.equal(paged.rows[0]?.row,2);
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'req-page-out',page:4,pageSize:1}),{status:422,code:'SERVICE_PAGE_OUT_OF_RANGE'});
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'req-page-size-over',page:1,pageSize:11}),{status:422,code:'SERVICE_PAGE_SIZE_EXCEEDED'});

    // A failed invocation is recorded as failed evidence, never disguised as success.
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'req-bad',filters:[{columnId:'column-9',op:'eq',value:'x'}]}),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
    const failed=(await data.serviceInvocations(draft.id,{pageSize:50})).items.find(item=>item.requestId==='req-bad');
    assert.ok(failed);assert.equal(failed.status,'failed');assert.equal(failed.errorCode,'SERVICE_UNKNOWN_COLUMN');assert.equal(failed.rowCount,null);
    assert.equal(failed.evidence.error?.code,'SERVICE_UNKNOWN_COLUMN');
    assert.equal(failed.evidence.result,undefined);

    // A consumer without approval is refused before any invocation row is written.
    const analyst=await data.registerServiceConsumer(draft.id,{consumerId:'analyst',label:'分析组',quotaPerHour:2});
    assert.equal(analyst.status,'pending');
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'analyst-pending',consumerId:'analyst'}),{status:403,code:'CONSUMER_NOT_APPROVED'});
    assert.equal((await data.serviceInvocations(draft.id,{pageSize:50})).items.some(item=>item.requestId==='analyst-pending'),false);
    await data.approveServiceConsumer(draft.id,'analyst');
    await data.invokeDataService(draft.id,{requestId:'quota-1',consumerId:'analyst'});
    await data.invokeDataService(draft.id,{requestId:'quota-2',consumerId:'analyst'});
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'quota-3',consumerId:'analyst'}),{status:429,code:'QUOTA_EXCEEDED',retryAfter:3600});
    const quotaRow=(await data.serviceInvocations(draft.id,{consumerId:'analyst',status:'quota_exceeded'})).items.find(item=>item.requestId==='quota-3');
    assert.ok(quotaRow);assert.equal(quotaRow.status,'quota_exceeded');assert.equal(quotaRow.rowCount,null);
    // Replaying an earlier request does not consume quota; replaying quota-3 keeps the same refusal.
    assert.equal((await data.invokeDataService(draft.id,{requestId:'quota-1',consumerId:'analyst'})).replayed,true);
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'quota-3',consumerId:'analyst'}),{status:429,code:'QUOTA_EXCEEDED',retryAfter:3600});
    const consumers=await data.serviceConsumers(draft.id);
    assert.equal(consumers.items.find(item=>item.consumerId==='analyst')!.usedLastHour,2);
    assert.equal(consumers.items.find(item=>item.consumerId==='analyst')!.quotaPerHour,2);

    // Revocation blocks new calls; re-registration requires a new approval (quota 0 = unlimited).
    assert.equal((await data.revokeServiceConsumer(draft.id,'analyst')).status,'revoked');
    await assert.rejects(data.invokeDataService(draft.id,{requestId:'quota-4',consumerId:'analyst'}),{status:403,code:'CONSUMER_NOT_APPROVED'});
    assert.equal((await data.registerServiceConsumer(draft.id,{consumerId:'analyst',quotaPerHour:0})).status,'pending');
    await data.approveServiceConsumer(draft.id,'analyst');
    assert.equal((await data.invokeDataService(draft.id,{requestId:'quota-4',consumerId:'analyst'})).rows.length,3);

    // Concurrent duplicate request ids resolve to one invocation; quota races never exceed the cap.
    const [concurrentA,concurrentB]=await Promise.all([
      data.invokeDataService(draft.id,{requestId:'concurrent-1'}),
      data.invokeDataService(draft.id,{requestId:'concurrent-1'}),
    ]);
    assert.equal(concurrentA.invocation.id,concurrentB.invocation.id);
    assert.equal((await data.serviceInvocations(draft.id,{pageSize:50})).items.filter(item=>item.requestId==='concurrent-1').length,1);
    await data.registerServiceConsumer(draft.id,{consumerId:'race',quotaPerHour:1});
    await data.approveServiceConsumer(draft.id,'race');
    const raced=await Promise.allSettled([
      data.invokeDataService(draft.id,{requestId:'race-1',consumerId:'race'}),
      data.invokeDataService(draft.id,{requestId:'race-2',consumerId:'race'}),
    ]);
    assert.equal(raced.filter(item=>item.status==='fulfilled').length,1);
    const refused=raced.find(item=>item.status==='rejected') as PromiseRejectedResult|undefined;
    assert.equal((refused?.reason as {code?:string}|undefined)?.code,'QUOTA_EXCEEDED');
    const raceRows=(await data.serviceInvocations(draft.id,{consumerId:'race',pageSize:20})).items;
    assert.equal(raceRows.filter(item=>item.status==='succeeded').length,1);
    assert.equal(raceRows.filter(item=>item.status==='quota_exceeded').length,1);

    // Owner-only mutations and consumer-scoped history: another identity owns a second contract.
    const ownerId=published.createdBy;
    const roleService=await data.createDataService({name:'角色测试服务',definition});
    await admin`update metaontoos_data.data_services set created_by=${'another-owner'} where workspace_id=${scope} and id=${roleService.id}::uuid`;
    assert.equal((await data.registerServiceConsumer(roleService.id,{})).status,'pending','a non-owner may register itself');
    await assert.rejects(data.registerServiceConsumer(roleService.id,{consumerId:'someone-else'}),{status:403,code:'SERVICE_FORBIDDEN'});
    await assert.rejects(data.approveServiceConsumer(roleService.id,selfConsumer.consumerId),{status:403,code:'SERVICE_FORBIDDEN'});
    await assert.rejects(data.updateDataService(roleService.id,{revision:1,name:'越权改名'}),{status:403,code:'SERVICE_FORBIDDEN'});
    await assert.rejects(data.publishDataService(roleService.id),{status:403,code:'SERVICE_FORBIDDEN'});
    assert.equal((await data.serviceConsumers(roleService.id)).items.length,1,'a consumer only lists its own registration');
    await admin`update metaontoos_data.data_services set created_by=${'another-owner'} where workspace_id=${scope} and id=${draft.id}::uuid`;
    const ownHistory=await data.serviceInvocations(draft.id);
    assert.ok(ownHistory.items.length>=1);assert.ok(ownHistory.items.every(item=>item.consumerId===selfConsumer.consumerId));
    await assert.rejects(data.serviceInvocations(draft.id,{consumerId:'analyst'}),{status:403,code:'SERVICE_FORBIDDEN'});
    assert.equal((await data.serviceConsumers(draft.id)).items.length,1);
    await admin`update metaontoos_data.data_services set created_by=${ownerId} where workspace_id=${scope} and id=${draft.id}::uuid`;

    // Pagination and time filtering are stable (newest first).
    const pageOne=await data.serviceInvocations(draft.id,{page:1,pageSize:2});
    const pageTwo=await data.serviceInvocations(draft.id,{page:2,pageSize:2});
    assert.equal(pageOne.pagination.pageSize,2);assert.ok(pageOne.items.length<=2);
    assert.equal(pageOne.pagination.total,pageTwo.pagination.total);
    assert.equal(pageOne.items.length,2);assert.equal(pageTwo.items.length,2);
    const pageOneIds=new Set(pageOne.items.map(item=>item.id));
    assert.ok(pageTwo.items.every(item=>!pageOneIds.has(item.id)));
    const future=await data.serviceInvocations(draft.id,{from:'2999-01-01T00:00:00.000Z'});
    assert.equal(future.items.length,0);assert.equal(future.pagination.total,0);
    await assert.rejects(async()=>data.serviceInvocations(draft.id,{pageSize:101}),{status:422,code:'INVALID_DATA_SERVICE'});

    // A draft service cannot be invoked even by an approved consumer.
    const draftOnly=await data.createDataService({name:'草稿服务',definition});
    await data.registerServiceConsumer(draftOnly.id,{});
    await data.approveServiceConsumer(draftOnly.id,selfConsumer.consumerId);
    await assert.rejects(data.invokeDataService(draftOnly.id,{requestId:'draft-call'}),{status:409,code:'SERVICE_NOT_PUBLISHED'});
    assert.equal((await data.serviceInvocations(draftOnly.id)).items.length,0);

    // Metric source: contract columns are declared measure/dimension ids; definition filters are applied once.
    const metricDefinition:MetricDefinition={
      source:{kind:'asset',id:asset.id},
      measures:[{id:'m1',name:'金额合计',type:'sum',columnId:'column-3'}],
      dimensions:[{id:'d1',name:'客户',columnId:'column-2'}],
      filters:[{columnId:'column-3',op:'gt',value:'5'}],grain:{columnId:'column-1',unit:'day'},
    };
    const metric=await data.createMetricDefinition({name:'订单指标',definition:metricDefinition});
    await assert.rejects(data.createDataService({name:'坏指标服务',definition:{...definition,source:{kind:'metric',id:metric.id,version:1},columns:['m9']}}),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
    const metricService=await data.createDataService({name:'指标服务',definition:{...definition,source:{kind:'metric',id:metric.id,version:1},columns:['d1','m1'],filters:[],maxRows:10}});
    await data.publishDataService(metricService.id);
    await data.registerServiceConsumer(metricService.id,{});
    await data.approveServiceConsumer(metricService.id,selfConsumer.consumerId);
    const metricCall=await data.invokeDataService(metricService.id,{requestId:'metric-1'});
    assert.deepEqual(metricCall.columns.map(column=>column.id),['d1','m1']);
    assert.deepEqual(metricCall.rows.map(row=>row.values), [['A','30'],['B','30']]);
    const metricFiltered=await data.invokeDataService(metricService.id,{requestId:'metric-2',filters:[{columnId:'d1',op:'eq',value:'A'}]});
    assert.deepEqual(metricFiltered.rows.map(row=>row.values),[['A','30']]);
    // Invocation filters may only name contract output columns; source columns are not an oracle.
    await assert.rejects(data.invokeDataService(metricService.id,{requestId:'metric-source-column',filters:[{columnId:'column-2',op:'eq',value:'A'}]}),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
    await data.updateMetricDefinition(metric.id,{revision:1,status:'disabled'});
    await assert.rejects(data.invokeDataService(metricService.id,{requestId:'metric-disabled'}),{status:409,code:'SERVICE_SOURCE_DISABLED'});
    const disabled=(await data.serviceInvocations(metricService.id)).items.find(item=>item.requestId==='metric-disabled');
    assert.ok(disabled);assert.equal(disabled.status,'failed');assert.equal(disabled.errorCode,'SERVICE_SOURCE_DISABLED');

    // Compute source: output columns are the compiled compute ids and the row cap is applied.
    const compute=await data.createComputeDefinition({name:'订单计算',definition:{kind:'query',sources:[{kind:'asset',id:asset.id}],fields:['column-2','column-3'],filters:[],sort:[{columnId:'column-3',direction:'desc'}],limit:10}});
    await assert.rejects(data.createDataService({name:'版本不符',definition:{...definition,source:{kind:'compute',id:compute.id,version:99},columns:['column-2']}}),{status:409,code:'SERVICE_SOURCE_VERSION_UNAVAILABLE'});
    const computeService=await data.createDataService({name:'计算服务',definition:{...definition,source:{kind:'compute',id:compute.id,version:1},columns:['column-2','column-3'],filters:[],maxRows:2}});
    await data.publishDataService(computeService.id);
    await data.registerServiceConsumer(computeService.id,{});
    await data.approveServiceConsumer(computeService.id,selfConsumer.consumerId);
    const computeCall=await data.invokeDataService(computeService.id,{requestId:'compute-1'});
    assert.deepEqual(computeCall.columns.map(column=>column.id),['column-2','column-3']);
    assert.equal(computeCall.rows.length,2);
    assert.deepEqual(computeCall.rows.map(row=>row.values[1]),['30','20']);

    // Retiring stops new calls with an explicit termination code; history stays readable.
    assert.equal((await data.retireDataService(computeService.id)).status,'retired');
    assert.equal((await data.retireDataService(computeService.id)).status,'retired');
    await assert.rejects(data.invokeDataService(computeService.id,{requestId:'compute-after-retire'}),{status:410,code:'SERVICE_RETIRED'});
    await assert.rejects(data.updateDataService(computeService.id,{revision:1,name:'计算服务（改）'}),{status:409,code:'SERVICE_RETIRED'});
    const retiredInvocations=(await data.serviceInvocations(computeService.id)).items;
    assert.ok(!retiredInvocations.some(item=>item.requestId==='compute-after-retire'));
    assert.ok(retiredInvocations.some(item=>item.requestId==='compute-1'));

    // Recovery: the frozen definition of a retired service can be published as a new service.
    const retiredDefinition=(await data.dataService(computeService.id)).definition;
    assert.equal(retiredDefinition.source.kind,'compute');
    const recovered=await data.createDataService({name:'计算服务（恢复）',definition:retiredDefinition});
    await data.publishDataService(recovered.id);
    await data.registerServiceConsumer(recovered.id,{});
    await data.approveServiceConsumer(recovered.id,selfConsumer.consumerId);
    const recoveredCall=await data.invokeDataService(recovered.id,{requestId:'compute-recovered-1'});
    assert.equal(recoveredCall.rows.length,2);
    assert.deepEqual(recoveredCall.rows.map(row=>row.values[1]),['30','20']);
    assert.equal((await data.dataService(computeService.id)).status,'retired');
  }finally{
    try{
      await admin.begin(async tx=>{
        await tx`delete from metaontoos_data.data_service_invocations where workspace_id=${scope}`;
        await tx`delete from metaontoos_data.data_service_consumers where workspace_id=${scope}`;
        await tx`alter table metaontoos_data.data_service_versions disable trigger data_service_versions_immutable`;
        await tx`delete from metaontoos_data.data_service_versions where workspace_id=${scope}`;
        await tx`alter table metaontoos_data.data_service_versions enable trigger data_service_versions_immutable`;
        await tx`delete from metaontoos_data.data_services where workspace_id=${scope}`;
        await tx`delete from metaontoos_data.compute_runs where workspace_id=${scope}`;
        await tx`delete from metaontoos_data.compute_definitions where workspace_id=${scope}`;
        await tx`alter table metaontoos_data.metric_definition_versions disable trigger metric_definition_versions_immutable`;
        await tx`delete from metaontoos_data.metric_definition_versions where workspace_id=${scope}`;
        await tx`alter table metaontoos_data.metric_definition_versions enable trigger metric_definition_versions_immutable`;
        await tx`delete from metaontoos_data.metric_definitions where workspace_id=${scope}`;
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
    }finally{
      await data.close();await shared.close();await ontology.close();await admin.end();
    }
  }
});

test('0039 rollback removes service tables and the immutability trigger transactionally',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  class RollbackProbe extends Error{}
  try{
    await assert.rejects(admin.begin(async tx=>{
      await tx.unsafe(`
        REVOKE ALL ON metaontoos_data.data_service_invocations FROM metaontoos_ontology_app;
        REVOKE ALL ON metaontoos_data.data_service_consumers FROM metaontoos_ontology_app;
        REVOKE ALL ON metaontoos_data.data_service_versions FROM metaontoos_ontology_app;
        REVOKE ALL ON metaontoos_data.data_services FROM metaontoos_ontology_app;
        DROP TRIGGER IF EXISTS data_service_versions_immutable ON metaontoos_data.data_service_versions;
        DROP FUNCTION IF EXISTS metaontoos_data.reject_data_service_version_mutation();
        DROP TABLE IF EXISTS metaontoos_data.data_service_invocations;
        DROP TABLE IF EXISTS metaontoos_data.data_service_consumers;
        DROP TABLE IF EXISTS metaontoos_data.data_service_versions;
        DROP TABLE IF EXISTS metaontoos_data.data_services;
      `);
      const tables=await tx`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in ('data_services','data_service_versions','data_service_consumers','data_service_invocations')` as unknown as {count:number}[];
      assert.equal(tables[0]!.count,0,'rollback removes all four service tables');
      const functions=await tx`select count(*)::int as count from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='metaontoos_data' and p.proname='reject_data_service_version_mutation'` as unknown as {count:number}[];
      assert.equal(functions[0]!.count,0,'rollback removes the trigger function');
      throw new RollbackProbe();
    }),RollbackProbe);
    const tables=await admin`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in ('data_services','data_service_versions','data_service_consumers','data_service_invocations')` as unknown as {count:number}[];
    assert.equal(tables[0]!.count,4,'rolled-back probe leaves the applied schema intact');
    const triggers=await admin`select count(*)::int as count from pg_trigger where tgname='data_service_versions_immutable' and not tgisinternal` as unknown as {count:number}[];
    assert.equal(triggers[0]!.count,1,'the immutability trigger remains after the probe');
  }finally{await admin.end();}
});
