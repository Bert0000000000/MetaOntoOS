import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig,legacyModelingMode} from '../src/config.ts';
import {emptyModel,type OntologyModel,type OntologyObject} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';

/**
 * Phase 4 §6.2 rollback drill R1/R2/R3 (isolated evidence, opt-in):
 * - R1: switch to readonly/retired and prove reads/archive still work while user writes answer 410;
 * - R2: activateModel rolls the active pointer back to the previous published version and consumers
 *   read the old version again, without appending a model revision;
 * - R3: restoreSnapshotFromKernel() rebuilds the frozen PostgreSQL snapshot from the kernel, then a
 *   PostgreSQL-only repository loads the restored model (and the restore is idempotent).
 *
 * Runs only through `.local/scratch-db2.mjs` with:
 *   METAONTOOS_NEO4J_ORIGIN / _USER / _PASSWORD / _NAMESPACE pointing at an isolated namespace.
 * Never writes the fixed instance/workspace.
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const skip=!origin?'METAONTOOS_NEO4J_ORIGIN not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE??'p1-rollback-drill';
const object=(id:string,name:string):OntologyObject=>({id:`object-${id}`,name,key:`object_${id}`,parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties:[{id:`property-${id}-name`,name:'名称',key:'name',type:'string',origin:'source',required:true,description:''}]});
const modelWith=(...ids:string[]):OntologyModel=>{const model=emptyModel();for(const id of ids)model.working.objects.push(object(id,`对象${id.toUpperCase()}`));return model;};

test('Phase 4 rollback drill R1/R2/R3 restores reads, active pointer and the PostgreSQL snapshot',{skip,timeout:180_000},async t=>{
  if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
  const config=await readConfig();
  if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
  const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS};
  const workspace=`p1-rollback-${randomBytes(5).toString('hex')}`;
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
  const kernelConfig={...config,workspaceId:workspace,operatorId:'p1-rollback-probe',ontologyKernel:kernel};
  const repo=new OntologyRepository(kernelConfig);
  const service=new OntologyKernelService(store,async()=>({revision:'7'}));
  const definition22=projectOntologyModel(modelWith('a'),{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
  const definition23=projectOntologyModel(modelWith('a','b'),{modelId:workspace,version:'23'},{revision:23,updatedAt:new Date().toISOString()});
  const digest22=canonicalDigest(definition22),digest23=canonicalDigest(definition23);
  const execute=(command:unknown)=>service.execute({principalId:'rollback-drill'},command as never);
  try{
    await t.test('seed two published kernel versions with v22 active and a frozen PG snapshot',async()=>{
      validateModel(definition22,false);validateModel(definition23,false);
      await store.transaction(workspace,true,async tx=>{
        await tx.saveModel({definition:definition22,revision:22,status:'published',digest:digest22});
        await tx.saveModel({definition:definition23,revision:22,status:'published',digest:digest23});
        await tx.setActiveModel({modelId:workspace,version:'22',digest:digest22});
      });
      await repo.load();
      // Freeze PostgreSQL at the deployment cutover revision 22; the kernel active is v22.
      await admin`update metaontoos_ontology.workspaces set revision=22, snapshot=${admin.json({schemaVersion:1,revision:22,source:'database',updatedAt:new Date().toISOString(),model:modelWith('stale')} as never)} where id=${workspace}`;
      assert.equal((await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)))!.version,'22');
    });

    await t.test('R1 readonly/retired keeps archive reads and denies legacy user writes',async()=>{
      assert.equal(legacyModelingMode({}),'retired','the Phase 4 default is retired');
      for(const mode of ['readonly','retired'] as const){
        const archiveRepo=new OntologyRepository({...kernelConfig,legacyModeling:{mode}});
        try{
          const snapshot=await archiveRepo.load();
          assert.equal(snapshot.revision,22);
          assert.equal(snapshot.model.working.objects.length,1,'the archive still reads the active kernel model');
          await assert.throws(()=>archiveRepo.command({} as never,0),error=>(error as {code?:string;status?:number}).code==='LEGACY_MODELING_RETIRED'&&(error as {status?:number}).status===410);
        }finally{await archiveRepo.close();}
      }
    });

    await t.test('R2 activateModel moves the active pointer back to the previous published version',async()=>{
      // The seed already published both v22 (active) and v23; rolling back only moves the pointer.
      const v23Before=(await store.transaction(workspace,false,tx=>tx.getModel({modelId:workspace,version:'23'})))!;
      assert.equal(v23Before.status,'published');
      assert.equal((await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)))!.version,'22','the seed starts from an explicit v22 active pointer');
      // Simulate a produced state where a newer version was published/activated: point active at v23 first.
      const activateForward={workspaceId:workspace,operationId:'drill-activate-forward-v23',expectedRevision:22,kind:'activateModel' as const,payload:{modelId:workspace,version:'23'}};
      assert.equal((await execute(activateForward)).state,'committed');
      assert.equal((await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)))!.version,'23');
      const activate={workspaceId:workspace,operationId:'drill-activate-v22',expectedRevision:v23Before.revision,kind:'activateModel' as const,payload:{modelId:workspace,version:'22'}};
      const result=await execute(activate);
      assert.equal(result.state,'committed');
      const active=await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace));
      assert.equal(active!.version,'22');assert.equal(active!.digest,digest22);
      const v23After=(await store.transaction(workspace,false,tx=>tx.getModel({modelId:workspace,version:'23'})))!;
      assert.equal(v23After.revision,v23Before.revision,'the rollback does not append a model revision');
      const lease={workspaceId:workspace,principalId:'rollback-drill',authorizationRevision:'7',assertUnexpired:()=>{},authorizer:async()=>({revision:'7'})};
      const platform=new PlatformKernelService({...kernelConfig},{withLease:async(_evidence:any,run:any)=>run(lease),close:async()=>{}} as never,()=>store as never,()=>null as never);
      try{
        const catalog=await platform.catalog({id:'rollback-drill',principalId:'rollback-drill'} as never);
        const v22=catalog.models.find(entry=>entry.model.version==='22'),v23=catalog.models.find(entry=>entry.model.version==='23');
        assert.equal(v22?.active,true,'consumers read the restored active version');
        assert.equal(v23?.active,false);
        t.diagnostic(`R2 catalog active=v22 digest=${digest22.slice(0,12)}`);
      }finally{await platform.close();}
      const replay=await execute(activate);
      assert.deepEqual(replay,result,'the rollback command is idempotent');
    });

    await t.test('R3 restoreSnapshotFromKernel rebuilds the frozen snapshot and a PostgreSQL-only load reads it',async()=>{
      const restored=await repo.restoreSnapshotFromKernel();
      assert.equal(restored.revision,22);
      const second=await repo.restoreSnapshotFromKernel();
      assert.equal(second.revision,22,'the restore is idempotent');
      const [history]=await admin`select count(*)::int as n from metaontoos_ontology.model_history where workspace_id=${workspace} and revision=22`;
      assert.equal(history.n,1,'the restored revision is present in immutable PG history');
      const [row]=await admin`select snapshot from metaontoos_ontology.workspaces where id=${workspace}`;
      assert.equal(row.snapshot.revision,22);
      assert.equal(row.snapshot.model.working.objects.length,1,'the stale frozen model was replaced by the kernel model');
      const [activeRow]=await admin`select revision from metaontoos_ontology.workspaces where id=${workspace}`;
      assert.equal(Number(activeRow.revision),22);
      // A PostgreSQL-only deployment (rollback path) reads the restored snapshot without a kernel.
      const pgRepo=new OntologyRepository({...kernelConfig,ontologyKernel:undefined});
      try{
        const snapshot=await pgRepo.load();
        assert.equal(snapshot.revision,22);
        assert.equal(snapshot.model.working.objects[0]!.id,'object-a');
      }finally{await pgRepo.close();}
    });
  }finally{
    try{await admin.begin(async tx=>{
      await tx`DELETE FROM metaontoos_ontology.model_sync_intents WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${workspace}`;
    });}finally{await admin.end();}
    await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:workspace})).catch(()=>{});
    await repo.close();
  }
});
