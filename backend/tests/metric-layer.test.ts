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
import type {MetricDefinition} from '../../frontend/packages/workbench/src/contracts/data.ts';

test('metric definitions version, query, diff and compare against a disposable database',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const source=await readConfig(),scope='test-metric-'+randomUUID(),config={...source,workspaceId:scope,auth:undefined};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),memory=memoryObjectStore();
  const client=postgres(config.databaseUrl,{max:2,onnotice:()=>{}}),db=drizzle(client,{schema});
  const data=new DataRepository(config,{client,db,objectStore:memory.store});
  const recognition=new RecognitionServiceImpl(new RecognitionRepository(ontology,memory.store));
  try{
    await shared.load();await ontology.load();
    const upload=async(name:string,rows:string[])=>recognition.create({entry:'upload',files:[{name,base64:Buffer.from(rows.join('\n')+'\n').toString('base64')}]});
    await upload('orders.csv',['日期,客户,金额,数量','2026-01-01,A,10,1','2026-01-15,A,20,2','2026-02-02,B,5,3','2026-02-02,B,30,4']);
    const asset=(await data.list({})).items.find(item=>item.kind==='table'&&item.rowCount===4)!;
    assert.ok(asset,'the uploaded table must be discoverable');

    const definition:MetricDefinition={
      source:{kind:'asset',id:asset.id},
      measures:[{id:'m1',name:'金额合计',type:'sum',columnId:'column-3'},{id:'m0',name:'行数',type:'count'}],
      dimensions:[{id:'d1',name:'客户',columnId:'column-2'}],
      filters:[],
      grain:{columnId:'column-1',unit:'day'},
    };
    assert.deepEqual((await data.metricDefinitions()).items,[]);
    const saved=await data.createMetricDefinition({name:'订单金额指标',definition});
    assert.equal(saved.revision,1);assert.equal(saved.status,'active');assert.match(saved.digest,/^[a-f0-9]{64}$/);
    assert.deepEqual(saved.definition,definition);
    const detail=await data.getMetricDefinition(saved.id);
    assert.equal(detail.name,'订单金额指标');
    assert.deepEqual(detail.recentVersions.map(version=>version.revision),[1]);
    assert.equal((await data.metricVersion(saved.id,1)).definition.filters.length,0);
    await assert.rejects(data.metricVersion(saved.id,9),{status:404,code:'METRIC_VERSION_NOT_FOUND'});

    // Revision CAS: exactly one writer wins the next revision.
    const filtered:MetricDefinition={...definition,filters:[{columnId:'column-3',op:'gt',value:5}]};
    const revised=await data.updateMetricDefinition(saved.id,{revision:1,definition:filtered});
    assert.equal(revised.revision,2);assert.notEqual(revised.digest,saved.digest);
    await assert.rejects(data.updateMetricDefinition(saved.id,{revision:1,name:'过期写入'}),{status:409,code:'REVISION_CONFLICT'});
    assert.deepEqual((await data.metricVersions(saved.id)).items.map(version=>version.revision),[2,1]);

    // The version table is append-only even for a role that owns the table.
    await assert.rejects(admin`update metaontoos_data.metric_definition_versions set digest=${'f'.repeat(64)} where workspace_id=${scope} and definition_id=${saved.id}::uuid and revision=1`,/append-only/);
    await assert.rejects(admin`delete from metaontoos_data.metric_definition_versions where workspace_id=${scope} and definition_id=${saved.id}::uuid and revision=1`,/append-only/);

    const diff=await data.diffMetricVersions(saved.id,1,2);
    assert.equal(diff.summary.breaking,1);assert.equal(diff.summary.compatible,0);
    assert.equal(diff.changes[0]!.kind,'filter');assert.equal(diff.changes[0]!.classification,'BREAKING');

    // Current revision filters out the small row; a pinned historical revision keeps the old口径.
    const current=await data.queryMetric(saved.id,{groupBy:['d1']});
    assert.deepEqual(current.rows.map(row=>[row.dimensions.d1,row.measures.m1,row.measures.m0]),[['A','30','2'],['B','30','1']]);
    assert.equal(current.totals.rowCount,3);assert.equal(current.totals.measures.m1,'60');
    assert.equal(current.evidence.definitionRevision,2);assert.equal(current.evidence.rowCount,4);
    assert.equal(current.evidence.matchedRowCount,3);assert.equal(current.evidence.truncated,false);
    assert.match(current.evidence.sourceDigest,/^[a-f0-9]{64}$/);

    const historical=await data.queryMetric(saved.id,{revision:1,groupBy:['d1']});
    assert.deepEqual(historical.rows.map(row=>[row.dimensions.d1,row.measures.m1,row.measures.m0]),[['A','30','2'],['B','35','2']]);
    assert.equal(historical.evidence.definitionRevision,1);

    const ranged=await data.queryMetric(saved.id,{revision:1,groupBy:['time'],timeRange:{from:'2026-02-01',to:'2026-03-01'}});
    assert.deepEqual(ranged.rows.map(row=>[row.dimensions.time,row.measures.m1,row.measures.m0]),[['2026-02-02','35','2']]);
    assert.equal(ranged.totals.rowCount,2);

    // Callers cannot filter undeclared columns, group by unknown ids or exceed the row limit.
    await assert.rejects(data.queryMetric(saved.id,{filters:[{columnId:'column-4',op:'gt',value:1}]}),{status:422,code:'METRIC_UNDECLARED_COLUMN'});
    await assert.rejects(data.queryMetric(saved.id,{groupBy:['d9']}),{status:422,code:'METRIC_UNKNOWN_DIMENSION'});
    await assert.rejects(data.queryMetric(saved.id,{limit:1001}),{status:422,code:'INVALID_METRIC_QUERY'});
    const truncated=await data.queryMetric(saved.id,{revision:1,groupBy:['time'],limit:1});
    assert.equal(truncated.rows.length,1);assert.equal(truncated.evidence.truncated,true);assert.equal(truncated.evidence.groupCount,3);

    // Two revisions on the same input either agree or expose exact differences.
    const consistent=await data.checkMetricConsistency(saved.id,{a:1,b:1,groupBy:['d1']});
    assert.equal(consistent.consistent,true);assert.deepEqual(consistent.differences.rows,[]);
    const inconsistent=await data.checkMetricConsistency(saved.id,{a:1,b:2,groupBy:['d1']});
    assert.equal(inconsistent.consistent,false);
    assert.deepEqual(inconsistent.differences.rows.map(row=>row.group),['d1=B']);
    assert.deepEqual(inconsistent.differences.rows[0]!.measures,{m1:{a:'35',b:'30'},m0:{a:'2',b:'1'}});
    assert.deepEqual(inconsistent.differences.totals.m1,{a:'65',b:'60'});

    // Disabled definitions cannot be queried, but history and diffs stay readable.
    const disabled=await data.updateMetricDefinition(saved.id,{revision:2,status:'disabled'});
    assert.equal(disabled.revision,3);assert.equal(disabled.status,'disabled');
    await assert.rejects(data.queryMetric(saved.id,{groupBy:['d1']}),{status:409,code:'METRIC_DEFINITION_DISABLED'});
    await assert.rejects(data.checkMetricConsistency(saved.id,{a:1,b:2}),{status:409,code:'METRIC_DEFINITION_DISABLED'});
    assert.deepEqual((await data.metricVersions(saved.id)).items.map(version=>version.revision),[3,2,1]);
    assert.equal((await data.diffMetricVersions(saved.id,1,2)).changes.length,1);
    await data.updateMetricDefinition(saved.id,{revision:3,status:'active'});

    // Edit with a name/status-only change still appends a revision so history stays contiguous.
    const renamed=await data.updateMetricDefinition(saved.id,{revision:4,name:'订单金额指标 v2'});
    assert.equal(renamed.revision,5);assert.equal(renamed.digest,revised.digest);
    assert.equal((await data.diffMetricVersions(saved.id,4,5)).changes.length,0);
  }finally{
    await client.end();await shared.close();await ontology.close();
    await admin.begin(async tx=>{
      await tx`alter table metaontoos_data.metric_definition_versions disable trigger metric_definition_versions_immutable`;
      await tx`delete from metaontoos_data.metric_definition_versions where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.metric_definitions where workspace_id=${scope}`;
      await tx`alter table metaontoos_data.metric_definition_versions enable trigger metric_definition_versions_immutable`;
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

test('0038 rollback removes metric tables and the immutability trigger transactionally',async()=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  class RollbackProbe extends Error{}
  try{
    await assert.rejects(admin.begin(async tx=>{
      await tx.unsafe(`
        REVOKE ALL ON metaontoos_data.metric_definition_versions FROM metaontoos_ontology_app;
        REVOKE ALL ON metaontoos_data.metric_definitions FROM metaontoos_ontology_app;
        DROP TRIGGER IF EXISTS metric_definition_versions_immutable ON metaontoos_data.metric_definition_versions;
        DROP TABLE IF EXISTS metaontoos_data.metric_definition_versions;
        DROP TABLE IF EXISTS metaontoos_data.metric_definitions;
        DROP FUNCTION IF EXISTS metaontoos_data.reject_metric_version_mutation();
      `);
      const tables=await tx`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in ('metric_definitions','metric_definition_versions')` as unknown as {count:number}[];
      assert.equal(tables[0]!.count,0,'rollback removes both metric tables');
      const functions=await tx`select count(*)::int as count from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='metaontoos_data' and p.proname='reject_metric_version_mutation'` as unknown as {count:number}[];
      assert.equal(functions[0]!.count,0,'rollback removes the trigger function');
      throw new RollbackProbe();
    }),RollbackProbe);
    const tables=await admin`select count(*)::int as count from information_schema.tables where table_schema='metaontoos_data' and table_name in ('metric_definitions','metric_definition_versions')` as unknown as {count:number}[];
    assert.equal(tables[0]!.count,2,'rolled-back probe leaves the applied schema intact');
    const triggers=await admin`select count(*)::int as count from pg_trigger where tgname='metric_definition_versions_immutable' and not tgisinternal` as unknown as {count:number}[];
    assert.equal(triggers[0]!.count,1,'the immutability trigger remains after the probe');
  }finally{await admin.end();}
});
