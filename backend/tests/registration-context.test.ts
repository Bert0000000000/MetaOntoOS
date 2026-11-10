import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';

/**
 * Task 30 isolation evidence for the read-only registration context.
 *
 * Proves the panel's new head contract against a real disposable PostgreSQL database and an isolated
 * Neo4j namespace: active-published head when no internal draft exists, internal `auto-*` draft head
 * after one production internal-channel write, the returned `revision` equals the PostgreSQL workspace
 * revision the registration CAS compares against, and reading the context writes nothing. Also proves
 * the explicit no-kernel / no-head errors. Runs only through `.local/scratch-db2.mjs`.
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE;
const skip=!origin||!NS?'METAONTOOS_NEO4J_* not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const object=(id:string)=>({id,name:id,key:id,parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]});
const baseModel=():OntologyModel=>{const model=emptyModel();(model.working.objects as unknown[])=[object('orders')];return model;};

test('registration context reads the internal draft head first, else active published, without writing',{skip,timeout:180_000},async t=>{
 if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
 const config=await readConfig();
 if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
 const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS!};
 const workspace=`p4-reg-context-${randomBytes(5).toString('hex')}`,operatorId='p4-reg-context-operator',noHeadWorkspace=`p4-reg-nohead-${randomBytes(5).toString('hex')}`;
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')) as {databaseUrl:string};
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
 const repo=new OntologyRepository({...config,workspaceId:workspace,operatorId,ontologyKernel:kernel,legacyModeling:{mode:'writable'}});
 const noHeadRepo=new OntologyRepository({...config,workspaceId:noHeadWorkspace,operatorId,ontologyKernel:kernel,legacyModeling:{mode:'writable'}});
 const revision=async (id:string)=>Number((await admin`select revision from metaontoos_ontology.workspaces where id=${id}`)[0]?.revision);
 const kernelCount=async()=>{const [row]=await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId RETURN count(n) AS n',{namespace:NS,workspaceId:workspace}));return Number(row?.n??0);};
 const autoDrafts=async()=>{const page=await store.transaction(workspace,false,tx=>{if(!tx.listModels)throw new Error('listModels unavailable');return tx.listModels({offset:0,limit:50});});return page.items.filter(record=>record.definition.modelId===workspace&&record.definition.version.startsWith('auto-'));};
 try{
  await t.test('seeded active published model yields an active-published head at the CAS revision',async()=>{
   const definition=projectOntologyModel(baseModel(),{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
   validateModel(definition,false);const digest=canonicalDigest(definition);
   await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition,revision:22,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'22',digest});});
   await repo.load();
   const beforeKernel=await kernelCount(),beforeRevision=await revision(workspace);
   const head=await repo.registrationContext();
   assert.equal(head.source,'active-published');
   assert.equal(head.version,'22');assert.equal(head.digest,digest);assert.equal(head.modelId,workspace);
   assert.equal(head.revision,beforeRevision,'legacy revision alias is the PostgreSQL workspace revision');
   assert.equal(head.workspaceRevision,beforeRevision,'workspaceRevision is the PostgreSQL workspace revision');
   assert.equal(head.modelRevision,22,'modelRevision is the kernel active revision, not the PG counter');
   assert.equal(head.modelVersion,'22');
   assert.equal(head.modelDigest,digest);
   assert.deepEqual(head.model.working.objects.map(item=>item.id),['orders']);
   assert.equal(Number.isNaN(Date.parse(head.readAt)),false);
   assert.equal(await revision(workspace),beforeRevision,'reading the context does not advance the revision');
   assert.equal(await kernelCount(),beforeKernel,'reading the context does not write the graph');
   t.diagnostic(`active head v${head.version} revision ${head.revision} digest ${head.digest.slice(0,12)}`);
  });
  await t.test('one internal-channel write moves the head to the reserved auto draft and advances the CAS revision',async()=>{
   const next=baseModel();(next.working.objects as unknown[])=[object('orders'),object('shipments')];
   const written=await repo.withRecognitionTransaction((tx,current)=>repo.persistRecognitionModel(tx,next,current));
   assert.equal(written.revision,1,'first internal write advances PostgreSQL revision');
   await repo.flushModelSync();
   const drafts=await autoDrafts();assert.equal(drafts.length,1);
   const currentRevision=await revision(workspace);
   assert.equal(currentRevision,1);
   const head=await repo.registrationContext();
   assert.equal(head.source,'internal-draft');
   assert.equal(head.version,drafts[0]!.definition.version);
   assert.match(head.version,/^auto-/);
   assert.equal(head.digest,drafts[0]!.digest);
   assert.equal(head.revision,currentRevision,'legacy revision alias stays the PostgreSQL counter');
   assert.equal(head.workspaceRevision,currentRevision,'workspaceRevision stays the PostgreSQL counter');
   assert.equal(head.modelRevision,drafts[0]!.revision,'modelRevision is the kernel draft revision');
   assert.equal(head.modelVersion,drafts[0]!.definition.version);
   assert.equal(head.modelDigest,drafts[0]!.digest);
   assert.deepEqual(head.model.working.objects.map(item=>item.id),['orders','shipments'],'head keeps the un-published internal change');
   // CAS probe: the same revision guard the registration command uses rejects a stale revision.
   let staleCode:string|undefined;try{await repo.saveModel(baseModel(),0);}catch(error){staleCode=(error as {code?:string}).code;}
   assert.equal(staleCode,'REVISION_CONFLICT','stale revision is rejected by the same assertRevision guard registration uses');
   const fresh=await repo.saveModel(next,1);assert.equal(fresh.revision,2);
   t.diagnostic(`draft head ${head.version} revision ${head.revision} objects ${head.model.working.objects.length}`);
  });
  await t.test('no semantic kernel and no resolvable head are explicit errors, never a legacy snapshot fallback',async()=>{
   const noKernel=new OntologyRepository({...config,workspaceId:workspace,operatorId,ontologyKernel:undefined});
   try{await assert.rejects(noKernel.registrationContext(),error=>(error as {code?:string}).code==='KERNEL_NOT_CONFIGURED');}finally{await noKernel.close();}
   const shared={schemaVersion:1,revision:0,updatedAt:new Date().toISOString()};const noHeadSnapshot={schemaVersion:1,revision:0,source:'database',updatedAt:new Date().toISOString(),model:emptyModel()};
   await admin.begin(async tx=>{
    await tx`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${noHeadWorkspace},${operatorId},0,${shared as never}) on conflict (id) do nothing`;
    await tx`insert into metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) values(${noHeadWorkspace},${operatorId},0,${noHeadSnapshot as never}) on conflict (id) do nothing`;
   });
   await assert.rejects(noHeadRepo.registrationContext(),error=>(error as {code?:string}).code==='MODEL_HEAD_UNAVAILABLE');
  });
 }finally{
  try{await admin.begin(async tx=>{
   for(const id of [workspace,noHeadWorkspace]){
    await tx`delete from metaontoos_ontology.recognition_data_rows where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.recognition_data_sets where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.recognition_tasks where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.draft_history where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.model_history where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.objects where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.drafts where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.model_sync_intents where workspace_id=${id}`;
    await tx`delete from metaontoos_ontology.workspaces where id=${id}`;
    await tx`delete from metaontoos_shared.secrets where workspace_id=${id}`;
    await tx`delete from metaontoos_shared.history where workspace_id=${id}`;
    await tx`delete from metaontoos_shared.workspaces where id=${id}`;
   }
  });}catch(error){console.error('postgres cleanup:',error instanceof Error?error.message:error);}
  finally{await admin.end({timeout:5}).catch(()=>{});}
  for(const id of [workspace,noHeadWorkspace]){
   try{await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:id}));}catch(error){console.error('kernel cleanup:',error instanceof Error?error.message:error);}
  }
  await repo.close();await noHeadRepo.close();
 }
});
