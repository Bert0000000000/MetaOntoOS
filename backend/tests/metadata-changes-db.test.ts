import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig,type RuntimeConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {MetadataChangeStore} from '../src/data/metadata-change-store.ts';
import {metadataChangeEventId} from '../src/data/metadata-changes.ts';
import type {DataDatasetDetail,DataMetadataChange} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const codeOf=(expected:string)=>(error:unknown)=>(error as {code?:string}).code===expected;
const saveInput=(detail:DataDatasetDetail,overrides:Record<string,unknown>={})=>({
  name:detail.dataset.name,description:detail.dataset.description,sourceId:detail.dataset.sourceId,
  sourceRevision:detail.dataset.sourceRevision,mode:detail.dataset.mode,fields:detail.dataset.fields,status:detail.dataset.status,
  ...(detail.dataset.schedule?{schedule:detail.dataset.schedule}:{}),
  ...(detail.dataset.partitioning?{partitioning:detail.dataset.partitioning}:{}),
  ...(detail.dataset.qualityRules!==undefined?{qualityRules:detail.dataset.qualityRules}:{}),
  ...(detail.dataset.qualityPolicy!==undefined?{qualityPolicy:detail.dataset.qualityPolicy}:{}),
  ...(detail.dataset.slo?{slo:detail.dataset.slo}:{}),
  revision:detail.dataset.revision,...overrides,
});
class RollbackProbe extends Error{}

test('metadata change governance uses the real disposable database',async t=>{
  if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
  const base=await readConfig(),scope='test-metadata-'+randomBytes(6).toString('hex');
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const config:RuntimeConfig={...base,workspaceId:scope,auth:undefined};
  const admin=postgres(adminConfig.databaseUrl,{max:2,onnotice:()=>{}});
  const server=createServer((_request,response)=>{
    response.writeHead(200,{'content-type':'application/json'});
    response.end(JSON.stringify({items:[{id:1,name:'a'},{id:2,name:'b'}]}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  config.dataNetwork={allowedOrigins:[{origin,addresses:['127.0.0.1']}],allowedPostgresTargets:[]};
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config);
  const repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
  const service=new DataIntegrationServiceImpl(repo,runtime,config),store=new MetadataChangeStore(config,repo);
  let datasetId='';
  const countLog=async()=>Number((await admin`select count(*)::int as n from metaontoos_data.metadata_change_log where workspace_id=${scope}`)[0]!.n);
  const countOutbox=async(logId:string)=>Number((await admin`select count(*)::int as n from metaontoos_data.event_outbox where workspace_id=${scope} and payload->'_metaontoos'->>'logId'=${logId}`)[0]!.n);
  try{
    await shared.load();await ontology.load();
    const source=await service.createSource({requestId:randomUUID(),name:'元数据来源',description:'',status:'active',config:{url:origin+'/records',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/items',keyPath:'/id',pagination:{kind:'none'}}});
    const inspection=await service.inspectSource(source.id,{revision:source.revision});
    const created=await service.createDataset({requestId:randomUUID(),name:'订单数据集',description:'初始说明',sourceId:source.id,sourceRevision:source.revision,mode:'live',fields:inspection.fields,status:'active'});
    datasetId=created.dataset.id;

    await t.test('0044 is add-only, grants append-only log access and rolls back transactionally',async()=>{
      const tables=await admin`select to_regclass('metaontoos_data.metadata_change_proposals') as a,to_regclass('metaontoos_data.metadata_change_log') as b,to_regclass('metaontoos_data.metadata_change_projection') as c`;
      assert.ok(tables[0]!.a&&tables[0]!.b&&tables[0]!.c);
      const grants=await admin`select table_name,string_agg(privilege_type,',' order by privilege_type) as privs from information_schema.role_table_grants where table_schema='metaontoos_data' and grantee='metaontoos_ontology_app' and table_name in('metadata_change_proposals','metadata_change_log','metadata_change_projection','event_outbox') group by table_name` as unknown as {table_name:string;privs:string}[];
      const byTable=Object.fromEntries(grants.map(row=>[row.table_name,row.privs]));
      assert.equal(byTable.metadata_change_log,'INSERT,SELECT');
      assert.equal(byTable.metadata_change_proposals,'INSERT,SELECT,UPDATE');
      assert.equal(byTable.metadata_change_projection,'DELETE,INSERT,SELECT,UPDATE');
      await assert.rejects(admin.begin(async tx=>{
        await tx`revoke all on metaontoos_data.metadata_change_projection from metaontoos_ontology_app`;
        await tx`revoke all on metaontoos_data.metadata_change_log from metaontoos_ontology_app`;
        await tx`revoke all on metaontoos_data.metadata_change_proposals from metaontoos_ontology_app`;
        await tx`drop trigger if exists metadata_change_log_immutable on metaontoos_data.metadata_change_log`;
        await tx`drop function if exists metaontoos_data.reject_metadata_change_log_mutation()`;
        await tx`drop table metaontoos_data.metadata_change_projection`;
        await tx`drop table metaontoos_data.metadata_change_log`;
        await tx`drop table metaontoos_data.metadata_change_proposals`;
        const [dropped]=await tx`select to_regclass('metaontoos_data.metadata_change_log') as name` as unknown as {name:string|null}[];
        assert.equal(dropped!.name,null);
        throw new RollbackProbe();
      }),RollbackProbe);
      const [after]=await admin`select to_regclass('metaontoos_data.metadata_change_log') as name`;
      assert.ok(after!.name,'the rollback probe is transactional');
    });

    await t.test('a proposal is created, approved, applied once and logged with an event',async()=>{
      const proposal=await store.create({targetKind:'dataset',targetId:datasetId,baseRevision:created.dataset.revision,change:{name:'订单数据集（治理）'},status:'submitted'});
      assert.equal(proposal.status,'submitted');
      assert.match(proposal.digest,/^[a-f0-9]{64}$/);
      const approved=await store.approve(proposal.id);
      assert.equal(approved.status,'approved');assert.equal(approved.reviewedBy,config.operatorId);
      const applied=await store.apply(proposal.id,{});
      assert.equal(applied.proposal.status,'applied');
      assert.equal(applied.datasetRevision,created.dataset.revision+1);
      assert.equal(applied.proposal.appliedRevision,applied.datasetRevision);
      const detail=await service.getDataset(datasetId);
      assert.equal(detail.dataset.name,'订单数据集（治理）');

      const log=await store.log({targetKind:'dataset',targetId:datasetId});
      assert.equal(log.items.length,1);assert.equal(log.items[0]!.version,1);assert.equal(log.items[0]!.changeKind,'proposal-apply');
      assert.equal(log.items[0]!.proposalId,proposal.id);
      const projection=await store.projection({targetKind:'dataset',targetId:datasetId});
      assert.equal(projection.items.length,1);assert.equal(projection.items[0]!.version,1);assert.equal(projection.items[0]!.digest,log.items[0]!.afterDigest);
      assert.equal(projection.items[0]!.summary.name,'订单数据集（治理）');
      assert.equal(await countOutbox(log.items[0]!.id),1);
      const [event]=await admin`select event_type,aggregate_kind,aggregate_id,payload from metaontoos_data.event_outbox where workspace_id=${scope} and payload->'_metaontoos'->>'logId'=${log.items[0]!.id}` as unknown as {event_type:string;aggregate_kind:string;aggregate_id:string;payload:any}[];
      assert.equal(event!.event_type,'DATASET');assert.equal(event!.aggregate_kind,'dataset');assert.equal(event!.aggregate_id,datasetId);
      assert.equal(event!.payload._metaontoos.changeKind,'proposal-apply');assert.equal(event!.payload._metaontoos.version,1);

      // The proposal id is the idempotency key: a retried apply writes nothing new.
      const again=await store.apply(proposal.id,{operationId:randomUUID()});
      assert.equal(again.datasetRevision,applied.datasetRevision);
      assert.equal(await countLog(),1,'a repeated apply never appends a second version');
      assert.equal(await countOutbox(log.items[0]!.id),1);
    });

    await t.test('a direct save logs only a real metadata change and shares the version sequence',async()=>{
      const before=await service.getDataset(datasetId);
      const saved=await service.saveDataset(datasetId,saveInput(before,{description:'直接保存的新说明'}));
      assert.equal(saved.dataset.description,'直接保存的新说明');
      const log=await store.log({targetKind:'dataset',targetId:datasetId});
      assert.equal(log.items.length,2);assert.equal(log.items[0]!.version,2);assert.equal(log.items[0]!.changeKind,'direct-save');
      const projection=await store.projection({targetKind:'dataset',targetId:datasetId});
      assert.equal(projection.items[0]!.version,2);assert.equal(projection.items[0]!.summary.description,'直接保存的新说明');

      // Toggling status is not a metadata change under the declared digest keys.
      const disabled=await service.saveDataset(datasetId,saveInput(await service.getDataset(datasetId),{status:'disabled'}));
      assert.equal(disabled.dataset.status,'disabled');
      assert.equal(await countLog(),2,'a status-only save appends no metadata version');
      const enabled=await service.saveDataset(datasetId,saveInput(await service.getDataset(datasetId),{status:'active'}));
      assert.equal(enabled.dataset.status,'active');
      assert.equal(await countLog(),2);
    });

    await t.test('apply is a compare-and-swap against the proposal base revision',async()=>{
      const current=await service.getDataset(datasetId);
      const stale=await store.create({targetKind:'dataset',targetId:datasetId,baseRevision:current.dataset.revision,change:{description:'过期基线'},status:'submitted'});
      await assert.rejects(store.create({targetKind:'dataset',targetId:datasetId,baseRevision:current.dataset.revision-1,change:{description:'过期'}}),codeOf('METADATA_BASE_REVISION_CONFLICT'));
      await store.approve(stale.id);
      // A direct save advances the dataset revision after the proposal was authored.
      await service.saveDataset(datasetId,saveInput(current,{name:'并发保存后的名称'}));
      await assert.rejects(store.apply(stale.id,{}),codeOf('METADATA_BASE_REVISION_CONFLICT'));
      const proposal=await store.proposal(stale.id);
      assert.equal(proposal.status,'approved','a conflicting apply leaves the proposal approved');
    });

    await t.test('two approved proposals at the same base serialize and only one applies',async()=>{
      const current=await service.getDataset(datasetId),baseRevision=current.dataset.revision;
      const left=await store.create({targetKind:'dataset',targetId:datasetId,baseRevision,change:{description:'左'},status:'submitted'});
      const right=await store.create({targetKind:'dataset',targetId:datasetId,baseRevision,change:{description:'右'},status:'submitted'});
      await store.approve(left.id);await store.approve(right.id);
      const before=await countLog();
      const results=await Promise.allSettled([store.apply(left.id,{}),store.apply(right.id,{})]);
      const fulfilled=results.filter(result=>result.status==='fulfilled');
      const rejected=results.filter((result):result is PromiseRejectedResult=>result.status==='rejected');
      assert.equal(fulfilled.length,1);
      assert.equal(rejected.length,1);
      assert.equal((rejected[0]!.reason as {code?:string}).code,'METADATA_BASE_REVISION_CONFLICT');
      assert.equal(await countLog(),before+1,'the concurrent apply appended exactly one version');
      const versions=(await store.log({targetKind:'dataset',targetId:datasetId})).items.map(item=>item.version);
      assert.equal(new Set(versions).size,versions.length,'no duplicate version for the same target');
    });

    await t.test('a rejected proposal records the reason and cannot be applied',async()=>{
      const current=await service.getDataset(datasetId);
      const proposal=await store.create({targetKind:'dataset',targetId:datasetId,baseRevision:current.dataset.revision,change:{name:'不应生效'},status:'submitted'});
      const rejected=await store.reject(proposal.id,{reason:'命名不符合规范'});
      assert.equal(rejected.status,'rejected');assert.equal(rejected.rejectionReason,'命名不符合规范');assert.ok(rejected.reviewedAt);
      await assert.rejects(store.apply(proposal.id,{}),codeOf('METADATA_PROPOSAL_NOT_APPROVED'));
      assert.equal((await service.getDataset(datasetId)).dataset.name,current.dataset.name);
    });

    await t.test('the log is immutable even for the migration owner',async()=>{
      const [row]=await admin`select id from metaontoos_data.metadata_change_log where workspace_id=${scope} order by version limit 1`;
      await assert.rejects(admin`update metaontoos_data.metadata_change_log set actor_id='tamper' where workspace_id=${scope} and id=${row!.id}::uuid`,/append-only/);
      await assert.rejects(admin`delete from metaontoos_data.metadata_change_log where workspace_id=${scope} and id=${row!.id}::uuid`,/append-only/);
      const [state]=await admin`select actor_id from metaontoos_data.metadata_change_log where workspace_id=${scope} and id=${row!.id}::uuid`;
      assert.equal(state!.actor_id,config.operatorId);
    });

    await t.test('the projection can be dry-run and rebuilt from the log with a stable checksum',async()=>{
      const dry=await store.rebuild({dryRun:true});
      assert.equal(dry.dryRun,true);assert.equal(dry.consistent,true);assert.ok(dry.targets>=1);
      const rebuilt=await store.rebuild({});
      assert.equal(rebuilt.dryRun,false);assert.equal(rebuilt.checksum,dry.checksum);
      assert.equal(rebuilt.targets,dry.targets);
      // Corrupt only the derived index, then observe the mismatch and repair it.
      await admin`update metaontoos_data.metadata_change_projection set version=999,digest=${'f'.repeat(64)} where workspace_id=${scope} and target_id=${datasetId}`;
      const corrupted=await store.rebuild({dryRun:true});
      assert.equal(corrupted.consistent,false);
      const repaired=await store.rebuild({});
      assert.equal(repaired.checksum,dry.checksum);
      const again=await store.rebuild({});
      assert.equal(again.checksum,repaired.checksum,'rebuild is idempotent');
      assert.equal(again.rebuilt,repaired.rebuilt);
    });

    await t.test('replaying a log entry is bounded to three deterministic outbox events',async()=>{
      const first=(await store.log({targetKind:'dataset',targetId:datasetId})).items[0]!;
      const beforeLog=await countLog(),beforeProjection=await store.projection({targetKind:'dataset',targetId:datasetId});
      const replays=[];for(let n=1;n<=3;n++)replays.push(await store.replay(first.id));
      assert.deepEqual(replays.map(item=>item.replay),[1,2,3]);
      assert.equal(new Set(replays.map(item=>item.eventId)).size,3);
      await assert.rejects(store.replay(first.id),codeOf('METADATA_REPLAY_LIMIT'));
      const events=await admin`select id,payload from metaontoos_data.event_outbox where workspace_id=${scope} and payload->>'_sourceEventId'=${metadataChangeEventId(scope,first.id)}` as unknown as {id:string;payload:any}[];
      assert.equal(events.length,3);
      assert.deepEqual(events.map(row=>row.payload._replay).sort((a,b)=>a-b),[1,2,3]);
      assert.equal(await countLog(),beforeLog,'replay never appends a log version');
      assert.deepEqual(await store.projection({targetKind:'dataset',targetId:datasetId}),beforeProjection,'replay never touches the projection');
    });

    await t.test('rebuild refuses more than 5000 targets',async()=>{
      await admin`insert into metaontoos_data.metadata_change_log(workspace_id,id,proposal_id,target_kind,target_id,version,change_kind,before_digest,after_digest,actor_id,at,event)
        select ${scope},gen_random_uuid(),null,'dataset','limit-'||g,1,'direct-save',${'a'.repeat(64)},${'b'.repeat(64)},'admin',now(),'{"changedKeys":[],"summary":{}}'::jsonb from generate_series(1,5001) g`;
      await assert.rejects(store.rebuild({}),codeOf('METADATA_REBUILD_TOO_LARGE'));
      assert.equal((await store.rebuild({dryRun:true})).consistent,false,'dry-run reports the over-limit index without writing');
    });
  }finally{
    server.closeAllConnections();server.close();
    try{await admin.begin(async tx=>{
      await tx`alter table metaontoos_data.metadata_change_log disable trigger metadata_change_log_immutable`;
      await tx`delete from metaontoos_data.metadata_change_projection where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.metadata_change_log where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.metadata_change_proposals where workspace_id=${scope}`;
      await tx`alter table metaontoos_data.metadata_change_log enable trigger metadata_change_log_immutable`;
      await tx`delete from metaontoos_data.event_delivery_attempts where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.event_outbox where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.notifications where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_run_rows where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_runs where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
      await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.model_history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.draft_history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.objects where workspace_id=${scope}`;
      await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
      await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
      await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
    });}catch(error){console.error('cleanup:',error instanceof Error?error.message:error);}
    await admin.end({timeout:5});
    await runtime.close();
    await Promise.allSettled([repo.close(),shared.close(),ontology.close()]);
  }
});

