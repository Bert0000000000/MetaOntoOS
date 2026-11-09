import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel,type OntologyObject} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {ParsedFileRegistrationRepository} from '../src/data/registration.ts';
import {
  INTERNAL_REGISTRATION_PRINCIPAL,
  KernelFirstParsedFileRegistration,
  registrationDraftVersion,
  registrationOperationId,
} from '../src/data/kernel-first-registration.ts';
import {PostgresModelChangeLock,type ModelChangeLock} from '../src/ontology-kernel/model-change-lock.ts';
import type {RegistrationReadStore,RegistrationWriteStore} from '../src/data/registration-contracts.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import type {RegisterParsedFilesInput} from '../../frontend/packages/workbench/src/contracts/data.ts';

/**
 * Phase 5 Slice 3B: kernel-first data registration against a REAL isolated Neo4j namespace and the
 * disposable PostgreSQL database created by `.local/scratch-db2.mjs`.
 *
 * Each scenario seeds a published active v22 in its own random workspace inside a non-fixed
 * namespace, inserts a parsed recognition task + saved dataset into PostgreSQL, and drives the
 * production `KernelFirstParsedFileRegistration` through the real repository ports. It proves:
 * - one registration commits one `auto-reg-*` draft, active does not move, PostgreSQL keeps no model
 *   snapshot, no `objects` and no `model_sync_intents`;
 * - the receipt carries the kernel version/revision/digest/receipt and the PostgreSQL workspace
 *   revision separately; the task revision advances once;
 * - the same request id replays without a second kernel revision; different content conflicts;
 * - stale kernel revision/digest conflicts before any write;
 * - a no-op (already-registered source) writes no draft and only records the receipt;
 * - a PostgreSQL applied failure leaves one kernel revision and the same request id backfills the
 *   receipt without rewriting the kernel.
 *
 * Opt-in: needs `METAONTOOS_NEO4J_ORIGIN` (plus `_USER`/`_PASSWORD`) and the disposable database
 * from the runner. Reproduce:
 *
 *   METAONTOOS_NEO4J_ORIGIN=... METAONTOOS_NEO4J_USER=... METAONTOOS_NEO4J_PASSWORD=... \
 *   METAONTOOS_NEO4J_NAMESPACE=p5-registration \
 *   node .local/scratch-db2.mjs "npx --prefix backend tsx --test --test-concurrency=1 backend/tests/data-registration-kernel-first-channel.test.ts"
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const skip=!origin?'METAONTOOS_NEO4J_ORIGIN not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE??'p5-registration';

const object=(id:string,name:string):OntologyObject=>({id:`object-${id}`,name,key:`object_${id}`,parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties:[]});
const modelWith=(...ids:string[]):OntologyModel=>{const model=emptyModel();for(const id of ids)model.working.objects.push(object(id,`对象${id.toUpperCase()}`));return model;};
const hex=()=>randomBytes(5).toString('hex');

type Rig={
  workspace:string;
  config:Awaited<ReturnType<typeof readConfig>>;
  admin:ReturnType<typeof postgres>;
  store:Neo4jKernelStore;
  client:Neo4jClient;
  ontology:OntologyRepository;
  locks:PostgresModelChangeLock[];
};

async function createRig(label:string):Promise<Rig>{
  if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
  const base=await readConfig();
  if(base.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
  const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS};
  const workspace=`p5-reg-${label}-${hex()}`;
  const config={...base,workspaceId:workspace,operatorId:'p5-reg-probe',ontologyKernel:kernel};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
  const ontology=new OntologyRepository(config);
  return {workspace,config,admin,store,client,ontology,locks:[]};
}

async function destroy(rig:Rig):Promise<void>{
  await Promise.all(rig.locks.map(lock=>lock.close().catch(()=>{})));
  await rig.ontology.close().catch(()=>{});
  try{
    await rig.admin.begin(async tx=>{
      await tx`delete from metaontoos_ontology.recognition_data_rows where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.recognition_data_sets where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.draft_history where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.model_history where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.objects where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.drafts where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.model_sync_intents where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_ontology.workspaces where id=${rig.workspace}`;
      await tx`delete from metaontoos_shared.secrets where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_shared.history where workspace_id=${rig.workspace}`;
      await tx`delete from metaontoos_shared.workspaces where id=${rig.workspace}`;
    });
  }finally{await rig.admin.end({timeout:5}).catch(()=>{});}
  await rig.client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:rig.workspace})).catch(()=>{});
}

async function seedPublished(rig:Rig,version:string,revision:number,active:boolean){
  const definition=projectOntologyModel(modelWith('a'),{modelId:rig.workspace,version},{revision,updatedAt:new Date().toISOString()});
  validateModel(definition,false);
  const digest=canonicalDigest(definition);
  await rig.store.transaction(rig.workspace,true,async tx=>{
    await tx.saveModel({definition,revision,status:'published',digest});
    if(active)await tx.setActiveModel({modelId:rig.workspace,version,digest});
  });
  return {definition,digest};
}

/** Seeds one original-scope dataset (2 data rows) and a parsed task selecting the whole sheet. */
async function seedTask(rig:Rig,taskId:string):Promise<{dataset:string;sha256:string}>{
  const sha256='c'.repeat(64),dataset=hex().padEnd(64,'d');
  const columns=[{name:'id'},{name:'amount'}],rows=[{row:2,values:['001','120']},{row:3,values:['002','80']}];
  const metadata={scope:'original' as const,blocks:[],tables:[{sheet:'CSV',headerRow:1,columnStart:1,columnCount:2,dataRowCount:rows.length,scope:'original' as const,columns,rows:[{row:1,values:['id','amount']}]}]};
  await rig.admin`insert into metaontoos_ontology.recognition_data_sets(workspace_id,id,sha256,metadata) values(${rig.workspace},${dataset},${sha256},${rig.admin.json(metadata as never)})`;
  for(const [index,row] of rows.entries())await rig.admin`insert into metaontoos_ontology.recognition_data_rows(workspace_id,dataset_id,sheet,row_index,original_row,values) values(${rig.workspace},${dataset},'CSV',${index+1},${row.row},${rig.admin.json(row.values)})`;
  const now=new Date().toISOString(),task={
    id:taskId,revision:0,entry:'upload',
    files:[{id:'file-1',name:'orders.csv',status:'parsed',sha256,dataSetId:dataset,tables:[{sheet:'CSV',headerRow:1,columnStart:1,columnCount:2,dataRowCount:rows.length,columns,rows:[{row:1,values:['id','amount']}],availableSheets:[]}],blocks:[]}],
    selections:[{fileId:'file-1',sheet:'CSV',headerRow:1,rowStart:2,rowEnd:3,columnStart:1,columnEnd:2}],
    runs:[],candidates:[],questions:[],createdAt:now,updatedAt:now,status:'parsed',targetModelRevision:22,
  };
  await rig.admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${rig.workspace},${taskId},0,${rig.admin.json(task as never)})`;
  return {dataset,sha256};
}

function registrationInput(taskId:string,requestId:string,modelRevision:number,modelDigest:string):RegisterParsedFilesInput{
  return {requestId,taskId,taskRevision:0,modelRevision,modelDigest,files:[{fileId:'file-1',sheets:['CSV'],includeDocument:false}]};
}

function buildExecutor(rig:Rig,hooks:{failApplied?:{remaining:number}}={}){
  const repository=new ParsedFileRegistrationRepository(rig.ontology);
  const reader:RegistrationReadStore={
    findApplied:input=>repository.findKernelRegistration(input),
    plan:input=>repository.planKernelRegistration(input),
    recover:input=>repository.recoverKernelRegistration(input),
  };
  const records:RegistrationWriteStore={
    async recordApplied(input){
      if(hooks.failApplied&&hooks.failApplied.remaining>0){hooks.failApplied.remaining--;throw new Error('injected PostgreSQL applied failure');}
      return repository.recordKernelRegistration(input);
    },
  };
  const realLock=new PostgresModelChangeLock(rig.config);rig.locks.push(realLock);
  const lock:ModelChangeLock={run:(scope,run)=>realLock.run(scope,run),close:()=>realLock.close()};
  return new KernelFirstParsedFileRegistration(rig.config,{ontology:rig.ontology,reader,records,lock});
}

async function kernelModels(rig:Rig){
  const page=await rig.store.transaction(rig.workspace,false,tx=>tx.listModels!({offset:0,limit:50}));
  return page.items.filter(record=>record.definition.modelId===rig.workspace);
}
async function autoRecords(rig:Rig){return (await kernelModels(rig)).filter(record=>record.definition.version.startsWith('auto-'));}
function activeRef(rig:Rig){return rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(rig.workspace));}

test('kernel-first registration commits one auto draft and keeps PostgreSQL free of model content',{skip,timeout:180_000},async()=>{
  const rig=await createRig('primary');
  const taskId=`task-${hex()}`,requestId=`request-${hex()}`,operationId=registrationOperationId({workspaceId:rig.workspace,taskId,requestId});
  try{
    await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    const {dataset}=await seedTask(rig,taskId);
    const [baseline]=await rig.admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${rig.workspace}`;
    const executor=buildExecutor(rig);
    const input=registrationInput(taskId,requestId,22,canonicalDigest((await rig.store.transaction(rig.workspace,false,tx=>tx.getModel({modelId:rig.workspace,version:'22'})))!.definition));

    const result=await executor.register(input);
    assert.equal(result.channel,'kernel-first');
    assert.equal(result.requestId,requestId);
    assert.equal(result.workspaceRevision,Number(baseline.revision),'workspaceRevision is the PostgreSQL counter');
    assert.equal(result.modelRevision,1,'modelRevision is the kernel draft revision');
    assert.equal(result.registered[0]!.dataSetId,dataset);
    assert.deepEqual(result.registered[0]!.entities[0]!.fields,['id','amount']);

    const autos=await autoRecords(rig);
    assert.equal(autos.length,1,'exactly one auto draft');
    const draft=autos[0]!;
    assert.equal(draft.definition.version,registrationDraftVersion(operationId));
    assert.match(draft.definition.version,/^auto-reg-[a-f0-9]{24}$/);
    assert.equal(draft.status,'draft');
    assert.equal(draft.revision,1);
    assert.equal(result.modelVersion,draft.definition.version);
    assert.equal(result.modelDigest,draft.digest);
    assert.equal(result.kernel!.version,draft.definition.version);
    assert.equal(result.kernel!.revision,1);
    assert.equal(result.kernel!.digest,draft.digest);
    const sections=(draft.definition.sections??{}) as Record<string,any>;
    assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id==='object-a'),'baseline object survives');
    assert.ok((sections.source?.sources??[]).some((source:{id:string})=>source.id===result.registered[0]!.sourceId),'registered source survives');
    assert.equal(sections.custom,undefined);

    assert.equal((await activeRef(rig))!.version,'22','registration never publishes or moves the active pointer');
    const [after]=await rig.admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${rig.workspace}`;
    assert.deepEqual(after,baseline,'PostgreSQL snapshot/revision are untouched');
    assert.equal(after.snapshot.model.working.objects.length,0,'PostgreSQL never stores the registered model');
    const [counts]=await rig.admin`select (select count(*)::int from metaontoos_ontology.model_sync_intents where workspace_id=${rig.workspace}) as intents,(select count(*)::int from metaontoos_ontology.objects where workspace_id=${rig.workspace}) as objects,(select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}) as task`;
    assert.equal(counts.intents,0,'no outbox intent');
    assert.equal(counts.objects,0,'no PostgreSQL objects');
    assert.equal(counts.task.revision,1,'the task revision advanced once');
    assert.equal(counts.task.registrations.length,1);
    assert.equal(counts.task.registrations[0].result.requestId,requestId);
    assert.equal(counts.task.registrations[0].result.channel,'kernel-first');
    assert.equal(counts.task.registrations[0].result.modelRevision,1);

    const replay=await executor.register(input);
    assert.deepEqual(replay,result,'same request id returns the same receipt');
    assert.equal((await autoRecords(rig))[0]!.revision,1,'replay appends no kernel revision');
    const [replayed]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(replayed.payload.registrations.length,1,'replay appends no second receipt');
    assert.equal(replayed.payload.revision,1,'replay does not advance the task again');

    await assert.rejects(executor.register({...input,files:[{fileId:'file-1',sheets:['CSV'],includeDocument:true}]}),{code:'IDEMPOTENCY_CONFLICT'});
    await assert.rejects(executor.register({...input,requestId:`request-${hex()}`,modelRevision:23}),{code:'REVISION_CONFLICT'});
    await assert.rejects(executor.register({...input,requestId:`request-${hex()}`,modelRevision:1,modelDigest:'f'.repeat(64)}),{code:'MODEL_DIGEST_CONFLICT'});
    assert.equal((await autoRecords(rig))[0]!.revision,1,'rejected registrations write nothing');
  }finally{await destroy(rig);}
});

test('an already-registered source is a no-op receipt without a kernel draft',{skip,timeout:180_000},async()=>{
  const rig=await createRig('noop');
  const taskId=`task-${hex()}`,firstRequest=`request-${hex()}`,secondRequest=`request-${hex()}`;
  try{
    const published=await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    await seedTask(rig,taskId);
    const executor=buildExecutor(rig);
    const first=await executor.register(registrationInput(taskId,firstRequest,22,published.digest));
    assert.equal(first.modelRevision,1);

    // Registering the same task/file/source again with a new request id recomputes an identical
    // model (same provenance), so the executor must not write a second kernel revision.
    const second=await executor.register({...registrationInput(taskId,secondRequest,1,first.modelDigest!),taskRevision:1});
    assert.equal(second.requestId,secondRequest);
    assert.equal(second.modelRevision,1,'the no-op points at the current draft head revision');
    assert.equal(second.modelVersion,first.modelVersion);
    assert.equal(second.modelDigest,first.modelDigest);
    assert.equal(second.kernel,undefined,'no kernel receipt for a no-op');
    assert.equal((await autoRecords(rig))[0]!.revision,1,'no second kernel revision');
    const [task]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(task.payload.revision,2,'the no-op still advances the task revision');
    assert.equal(task.payload.registrations.length,2);
    assert.equal(task.payload.registrations[1].result.kernel,undefined);
  }finally{await destroy(rig);}
});

test('a PostgreSQL applied failure leaves one kernel revision and the same request backfills it',{skip,timeout:180_000},async()=>{
  const rig=await createRig('recovery');
  const taskId=`task-${hex()}`,requestId=`request-${hex()}`;
  try{
    const published=await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    await seedTask(rig,taskId);
    const failure={remaining:1},executor=buildExecutor(rig,{failApplied:failure});
    const input=registrationInput(taskId,requestId,22,published.digest);

    await assert.rejects(executor.register(input),{code:'REGISTRATION_RESULT_UNKNOWN'});
    let autos=await autoRecords(rig);
    assert.equal(autos.length,1,'the kernel committed exactly one draft');
    assert.equal(autos[0]!.revision,1);
    const version=autos[0]!.definition.version;
    const [noReceipt]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(noReceipt.payload.registrations,undefined,'the failed PostgreSQL write left no receipt');
    assert.equal(noReceipt.payload.revision,0,'the task was not advanced before applied');

    const replay=await executor.register(input);
    assert.equal(replay.modelRevision,1,'the replay returns the original kernel revision');
    autos=await autoRecords(rig);
    assert.equal(autos.length,1);
    assert.equal(autos[0]!.revision,1,'the replay appended no second kernel revision');
    const [applied]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(applied.payload.revision,1);
    assert.equal(applied.payload.registrations.length,1,'the replay backfilled the receipt');
    const receipt=applied.payload.registrations[0].result;
    assert.equal(receipt.modelVersion,version);
    assert.equal(receipt.modelRevision,1);
    assert.equal(receipt.modelDigest,autos[0]!.digest);
    assert.equal(receipt.kernel.revision,1);
    const sections=(autos[0]!.definition.sections??{}) as Record<string,any>;
    assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id==='object-a'),'sections.source keeps the baseline');
    assert.ok((sections.source?.sources??[]).some((source:{id:string})=>source.id===receipt.registered[0].sourceId),'sections.source keeps the registered source');
  }finally{await destroy(rig);}
});
