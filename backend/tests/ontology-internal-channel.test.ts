import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel,type OntologyModel,type OntologyObject} from '../src/ontology/domain.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {INTERNAL_DRAFT_PREFIX} from '../src/ontology/write-model-channel.ts';

/**
 * Phase 1 Task 1.4 acceptance (D7): the internal model-change channel reads its baseline from the
 * current active published model, appends every PostgreSQL revision to one reserved `auto-*` draft
 * version, and starts a new internal version from the new active model once the user published the
 * previous draft. Digest evidence stays the reconciliation proof.
 *
 * Opt-in and deliberately isolated:
 * - needs METAONTOOS_NEO4J_ORIGIN plus the isolated namespace from METAONTOOS_NEO4J_NAMESPACE;
 * - needs a disposable PostgreSQL database, i.e. it is meant to run through
 *   `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/ontology-internal-channel.test.ts"`.
 * It refuses the fixed kernel namespace/workspace instead of writing the local instance.
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const skip=!origin?'METAONTOOS_NEO4J_ORIGIN not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE??'p1-internal-channel';

const object=(id:string,name:string):OntologyObject=>({id:`object-${id}`,name,key:`object_${id}`,parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties:[{id:`property-${id}-name`,name:'名称',key:'name',type:'string',origin:'source',required:true,description:''}]});
const modelWith=(...ids:string[]):OntologyModel=>{const model=emptyModel();for(const id of ids)model.working.objects.push(object(id,`对象${id.toUpperCase()}`));return model;};

test('internal channel appends to one auto draft and re-derives from the published active model', {skip,timeout:180_000}, async t=>{
  if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
  const config=await readConfig();
  if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
  const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS};
  const workspace=`p1-channel-${randomBytes(5).toString('hex')}`;
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
  const repo=new OntologyRepository({...config,workspaceId:workspace,operatorId:'p1-channel-probe',ontologyKernel:kernel});
  const models=async()=>{
    const page=await store.transaction(workspace,false,tx=>typeof tx.listModels==='function'?tx.listModels({offset:0,limit:50}):Promise.resolve(null));
    return (page?.items??[]).filter(record=>record.definition.modelId===workspace);
  };
  const autoRecords=async()=>(await models()).filter(record=>record.definition.version.startsWith(INTERNAL_DRAFT_PREFIX));
  const adopt=async(id:string)=>{
    const snapshot=await repo.withRecognitionTransaction(async(tx,current)=>{
      const next=structuredClone(current.model);next.working.objects.push(object(id,`对象${id.toUpperCase()}`));
      return repo.persistRecognitionModel(tx,next,current);
    });
    await repo.flushModelSync();
    return snapshot;
  };
  try{
    await t.test('a published baseline v22 is active before the internal channel runs',async()=>{
      const definition=projectOntologyModel(modelWith('a'),{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
      validateModel(definition,false);
      const digest=canonicalDigest(definition);
      await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition,revision:22,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'22',digest});});
      assert.deepEqual(await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)),{modelId:workspace,version:'22',digest});
    });
    await t.test('the first adoption creates one auto draft from the active model and reconciles by digest',async()=>{
      const saved=await adopt('b');
      assert.equal(saved.revision,1);
      assert.equal(saved.model.working.objects.length,2);
      const autos=await autoRecords();
      assert.equal(autos.length,1,'exactly one reserved internal draft version');
      const draft=autos[0]!;
      assert.match(draft.definition.version,/^auto-/);
      assert.equal(draft.revision,1);
      assert.equal(draft.status,'draft');
      assert.equal(draft.definition.objectTypes.length,2,'baseline came from the active published model');
      assert.equal(canonicalDigest(draft.definition),draft.digest);
      const [intent]=await admin`select revision,status,digest from metaontoos_ontology.model_sync_intents where workspace_id=${workspace} and revision=1`;
      assert.equal(intent.status,'applied');
      assert.equal(intent.digest,draft.digest,'the applied intent keeps the final digest evidence');
      assert.equal((await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)))!.version,'22');
      assert.deepEqual(await repo.reconcileModelSync(),{pending:0,inSync:true});
      const status=await repo.kernelMirrorStatus();
      assert.equal(status.configured,true);assert.equal(status.revision,1);assert.equal(status.digest,intent.digest);
      assert.equal(status.inSync,true);assert.equal(status.hasRevision,true);assert.equal(status.source,'neo4j');
      const loaded=await repo.load();
      assert.equal(loaded.revision,1);assert.equal(loaded.model.working.objects.length,2);
      t.diagnostic(`internal draft ${draft.definition.version}@${draft.revision} digest ${draft.digest.slice(0,12)}`);
    });
    await t.test('a second adoption reuses the same draft version and appends a revision',async()=>{
      const saved=await adopt('c');
      assert.equal(saved.revision,2);
      assert.equal(saved.model.working.objects.length,3);
      const autos=await autoRecords();
      assert.equal(autos.length,1,'no second internal version is created');
      assert.equal(autos[0]!.revision,2);
      assert.equal(autos[0]!.definition.objectTypes.length,3);
      assert.deepEqual(await repo.reconcileModelSync(),{pending:0,inSync:true});
      assert.equal((await repo.load()).model.working.objects.length,3);
    });
    await t.test('publishing the internal draft moves the active pointer and the read path follows it',async()=>{
      const draft=(await autoRecords())[0]!;
      await store.transaction(workspace,true,async tx=>{
        await tx.saveModel({...draft,status:'published',revision:draft.revision+1});
        await tx.setActiveModel({modelId:workspace,version:draft.definition.version,digest:draft.digest});
      });
      const active=await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace));
      assert.equal(active!.version,draft.definition.version);
      const loaded=await repo.load();
      assert.equal(loaded.revision,2,'PostgreSQL revision is unchanged by the publish');
      assert.equal(loaded.model.working.objects.length,3,'GET /api/ontology/model reads the new active version');
      const draftAfterPublish=(await autoRecords()).filter(record=>record.status==='draft');
      assert.equal(draftAfterPublish.length,0,'a published internal version is no longer a draft target');
    });
    await t.test('the next adoption derives a new auto version from the new active model',async()=>{
      const saved=await adopt('d');
      assert.equal(saved.revision,3);
      assert.equal(saved.model.working.objects.length,4);
      const autos=await autoRecords();
      assert.equal(autos.length,2,'one published internal version plus the new draft');
      const drafts=autos.filter(record=>record.status==='draft');
      assert.equal(drafts.length,1);
      assert.notEqual(drafts[0]!.definition.version,autos.find(record=>record.status==='published')!.definition.version);
      assert.equal(drafts[0]!.revision,3);
      assert.equal(drafts[0]!.definition.objectTypes.length,4,'content derives from the newly active model');
      assert.equal((await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)))!.version,autos.find(record=>record.status==='published')!.definition.version);
      assert.deepEqual(await repo.reconcileModelSync(),{pending:0,inSync:true});
      const [intent]=await admin`select digest from metaontoos_ontology.model_sync_intents where workspace_id=${workspace} and revision=3`;
      const status=await repo.kernelMirrorStatus();
      assert.equal(status.revision,3);assert.equal(status.digest,intent.digest);assert.equal(status.inSync,true);assert.equal(status.hasRevision,true);
      const [row]=await admin`select revision,(snapshot->>'revision')::int as snapshot_revision from metaontoos_ontology.workspaces where id=${workspace}`;
      assert.equal(Number(row.revision),3);
      assert.equal(row.snapshot_revision,0,'I1c snapshot freeze is preserved by the internal channel');
      t.diagnostic(`versions=${autos.map(record=>`${record.definition.version}:${record.status}@${record.revision}`).join(',')}`);
    });
  }finally{
    try{await admin.begin(async tx=>{
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.model_sync_intents WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${workspace}`;
    });}finally{await admin.end();}
    // The isolated namespace is scrubbed for this probe workspace only; never touch another workspace.
    await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:workspace})).catch(()=>{});
    await repo.close();
  }
});
