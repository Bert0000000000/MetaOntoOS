import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel,type OntologyObject} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {KernelFirstRecognitionAdoption,kernelAdoptionDraftVersion} from '../src/recognition/kernel-first-adoption.ts';
import {PostgresModelChangeLock,type ModelChangeLock} from '../src/ontology-kernel/model-change-lock.ts';
import type {RecognitionAdoptionReadStore,RecognitionAdoptionWriteStore} from '../src/recognition/kernel-adoption-contracts.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import type {Command,CommandResult} from '../src/ontology-kernel/contracts.ts';
import {InternalModelWriter} from '../src/ontology-kernel/internal-model-writer.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';

/**
 * Phase 5 Slice 2C: kernel-first recognition adoption against a REAL isolated Neo4j namespace and
 * the disposable PostgreSQL database created by `.local/scratch-db2.mjs`.
 *
 * Every scenario seeds a published active v22 (with `sections`) in its own random workspace inside a
 * non-fixed namespace, inserts ready recognition tasks into PostgreSQL, and drives the production
 * `KernelFirstRecognitionAdoption` through `OntologyKernelService.execute`. It proves:
 * - one adoption commits one `auto-kf-*` draft, active does not move, PostgreSQL keeps no model
 *   snapshot and no `model_sync_intents`;
 * - the adoption receipt carries the kernel version/revision/digest/receipt;
 * - the same operationId replays without a second kernel revision; a different payload conflicts;
 * - concurrent different operationIds are serialized by the workspace/model advisory lock: both
 *   append to the unique draft (from a draft head) and, from the active published head, both create
 *   exactly one `auto-kf-*` draft instead of two;
 * - a publish/activate that moves the head during planning makes the adoption conflict and never
 *   lets the adoption move the active pointer;
 * - a PostgreSQL applied failure leaves one kernel revision and the same operationId backfills the
 *   receipt without rewriting the kernel, preserving `sections.source`.
 *
 * Opt-in: needs `METAONTOOS_NEO4J_ORIGIN` (plus `_USER`/`_PASSWORD`) and the disposable database
 * from the runner. Reproduce (the connection values come from the private development config):
 *
 *   eval "$(node -e '...read D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json...')"
 *   node .local/scratch-db2.mjs "npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-first-adoption-channel.test.ts"
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const skip=!origin?'METAONTOOS_NEO4J_ORIGIN not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE??'p5-kf-adoption';

const object=(id:string,name:string):OntologyObject=>({id:`object-${id}`,name,key:`object_${id}`,parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties:[{id:`property-${id}-name`,name:'名称',key:'name',type:'string',origin:'source',required:true,description:''}]});
const modelWith=(...ids:string[]):OntologyModel=>{const model=emptyModel();for(const id of ids)model.working.objects.push(object(id,`对象${id.toUpperCase()}`));return model;};
/** An object candidate whose id is a real object-type id, not the helper's generic object-* form. */
const typeObject=(id:string,name:string):OntologyObject=>{const safe=id.replace(/[^A-Za-z0-9_]/g,'_');return {...object(safe,name),id,key:`object_${safe}`};};
const hex=()=>randomBytes(5).toString('hex');

type Rig={
  workspace:string;
  config:Awaited<ReturnType<typeof readConfig>>;
  admin:ReturnType<typeof postgres>;
  store:Neo4jKernelStore;
  client:Neo4jClient;
  ontology:OntologyRepository;
  repository:RecognitionRepository;
  locks:PostgresModelChangeLock[];
};

type Hooks={plan?:{run?:()=>Promise<void>};beforeLock?:{arrive:()=>Promise<void>};failApplied?:{remaining:number}};

/** Releases every caller only after `total` arrivals, so concurrent executions overlap deterministically. */
function createGate(total:number){let arrived=0;let release!:()=>void;const released=new Promise<void>((resolve,reject)=>{release=resolve;setTimeout(()=>reject(new Error(`plan gate timed out after ${arrived}/${total} arrivals`)),30_000).unref();});return {arrive:async()=>{arrived+=1;if(arrived>=total)release();await released;}};}

async function createRig(label:string):Promise<Rig>{
  if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
  const base=await readConfig();
  if(base.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
  const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS};
  const workspace=`p5-kf-${label}-${hex()}`;
  const config={...base,workspaceId:workspace,operatorId:'p5-kf-probe',ontologyKernel:kernel};
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
  const ontology=new OntologyRepository(config),repository=new RecognitionRepository(ontology);
  return {workspace,config,admin,store,client,ontology,repository,locks:[]};
}

async function destroy(rig:Rig):Promise<void>{
  await Promise.all(rig.locks.map(lock=>lock.close().catch(()=>{})));
  await rig.ontology.close().catch(()=>{});
  try{
    await rig.admin.begin(async tx=>{
      await tx`delete from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace}`;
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

async function seedCanonicalType(rig:Rig,typeId:string,version='1.0',revision=1){
  const model=emptyModel();model.working.objects.push(typeObject(typeId,`对象${typeId}`));
  const definition=projectOntologyModel(model,{modelId:typeId,version},{revision,updatedAt:new Date().toISOString()});
  validateModel(definition,false);
  const digest=canonicalDigest(definition);
  await rig.store.transaction(rig.workspace,true,async tx=>{
    await tx.saveModel({definition,revision,status:'published',digest});
    await tx.setActiveModel({modelId:typeId,version,digest});
  });
  return {definition,digest};
}

async function insertReadyTask(rig:Rig,taskId:string,objectSuffix:string,expectedModelRevision:number){
  const now=new Date().toISOString();
  const task={id:taskId,revision:0,entry:'upload',files:[],selections:[],runs:[],candidates:[{id:'candidate-1',kind:'object',confidence:0.9,definition:object(objectSuffix,`对象${objectSuffix.toUpperCase()}`),evidence:[]}],questions:[],createdAt:now,updatedAt:now,status:'ready',targetModelRevision:expectedModelRevision};
  await rig.admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${rig.workspace},${taskId},0,${rig.admin.json(task as never)})`;
  return task;
}

async function insertReadyTaskForObject(rig:Rig,taskId:string,objectId:string,expectedModelRevision:number){
  const now=new Date().toISOString();
  const task={id:taskId,revision:0,entry:'upload',files:[],selections:[],runs:[],candidates:[{id:'candidate-1',kind:'object',confidence:0.9,definition:typeObject(objectId,`对象${objectId}`),evidence:[]}],questions:[],createdAt:now,updatedAt:now,status:'ready',targetModelRevision:expectedModelRevision};
  await rig.admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${rig.workspace},${taskId},0,${rig.admin.json(task as never)})`;
  return task;
}

function adoptCommand(workspaceId:string,operationId:string,taskId:string,expectedModelRevision:number):Command{
  return {workspaceId,operationId,expectedRevision:expectedModelRevision,kind:'adoptRecognitionCandidates',payload:{modelId:workspaceId,taskId,expectedModelRevision,candidates:[{candidateId:'candidate-1',decision:'adopt',mode:'create'}]}};
}

function adoptTypeCommand(workspaceId:string,modelId:string,operationId:string,taskId:string,expectedModelRevision:number):Command{
  return {workspaceId,operationId,expectedRevision:expectedModelRevision,kind:'adoptRecognitionCandidates',payload:{modelId,taskId,expectedModelRevision,candidates:[{candidateId:'candidate-1',decision:'adopt',mode:'create'}]}};
}

/** Shell of an adoption executor wired to the real PostgreSQL repository ports and the real kernel. */
function buildExecutor(rig:Rig,hooks:Hooks={}){
  const findApplied=(input:{taskId:string;operationId:string})=>rig.repository.findKernelAdoption(input);
  const reader:RecognitionAdoptionReadStore={
    findApplied,
    async plan(input){const planned=await rig.repository.planKernelAdoption(input);const run=hooks.plan?.run;if(run){hooks.plan!.run=undefined;await run();}return planned;},
    recover:input=>rig.repository.recoverKernelAdoption(input),
  };
  const records:RecognitionAdoptionWriteStore={
    async recordApplied(input){
      if(hooks.failApplied&&hooks.failApplied.remaining>0){hooks.failApplied.remaining--;throw new Error('injected PostgreSQL applied failure');}
      return rig.repository.recordKernelAdoption(input);
    },
  };
  // A real advisory-lock client per executor (its own PostgreSQL session), so two executors behave
  // like two processes: the gate lets both reach the lock before either takes it.
  const realLock=new PostgresModelChangeLock(rig.config);rig.locks.push(realLock);
  const lock:ModelChangeLock={run:async(scope,run)=>{if(hooks.beforeLock)await hooks.beforeLock.arrive();return realLock.run(scope,run);},close:()=>realLock.close()};
  const executor=new KernelFirstRecognitionAdoption(rig.config,{ontology:rig.ontology,reader,records,lock});
  const service=new OntologyKernelService(rig.store,async()=>({revision:'7'}),executor);
  return {executor,service};
}

async function kernelModels(rig:Rig){
  const page=await rig.store.transaction(rig.workspace,false,tx=>tx.listModels!({offset:0,limit:50}));
  return page.items.filter(record=>record.definition.modelId===rig.workspace);
}
async function allKernelModels(rig:Rig){
  const page=await rig.store.transaction(rig.workspace,false,tx=>tx.listModels!({offset:0,limit:50}));
  return page.items;
}
async function autoRecords(rig:Rig){return (await kernelModels(rig)).filter(record=>record.definition.version.startsWith('auto-'));}
function activeRef(rig:Rig){return rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(rig.workspace));}
function operation(rig:Rig,operationId:string){return rig.store.transaction(rig.workspace,false,tx=>tx.getOperation(operationId));}

test('kernel-first adoption commits one auto draft and keeps PostgreSQL free of model content',{skip,timeout:180_000},async()=>{
  const rig=await createRig('primary');
  const operationId=`op-${hex()}`,taskId=`task-${hex()}`;
  try{
    await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    const [baseline]=await rig.admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${rig.workspace}`;
    assert.ok(baseline,'workspace row exists before the adoption');
    await insertReadyTask(rig,taskId,'recognized',22);
    const {service}=buildExecutor(rig);
    const command=adoptCommand(rig.workspace,operationId,taskId,22);

    const result=await service.execute({principalId:'alice'},command);
    assert.equal(result.state,'committed');
    const committed=result as Extract<CommandResult,{state:'committed'}>;
    assert.equal(committed.receipt.entityId,taskId);
    assert.equal(committed.receipt.revision,1);

    const autos=await autoRecords(rig);
    assert.equal(autos.length,1,'exactly one auto draft');
    const draft=autos[0]!;
    assert.equal(draft.definition.version,kernelAdoptionDraftVersion(operationId));
    assert.match(draft.definition.version,/^auto-kf-[a-f0-9]{24}$/);
    assert.equal(draft.status,'draft');
    assert.equal(draft.revision,1);
    assert.equal(draft.definition.objectTypes.length,2,'baseline + adopted candidate');
    const sections=(draft.definition.sections??{}) as Record<string,any>;
    assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id==='object-a'),'baseline object survives');
    assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id==='object-recognized'),'adopted object survives');

    const active=await activeRef(rig);
    assert.equal(active!.version,'22','adoption never publishes or moves the active pointer');

    const marker=await operation(rig,operationId);
    assert.equal(marker!.principalId,'alice');
    assert.equal(marker!.result.receipt.kind,'saveModel');
    assert.equal(marker!.result.receipt.revision,1);

    const [after]=await rig.admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${rig.workspace}`;
    assert.deepEqual(after,baseline,'PostgreSQL snapshot/revision are untouched');
    assert.equal(after.snapshot.model.working.objects.length,0,'PostgreSQL never stores the adopted model');
    const [counts]=await rig.admin`select (select count(*)::int from metaontoos_ontology.model_sync_intents where workspace_id=${rig.workspace}) as intents,(select count(*)::int from metaontoos_ontology.objects where workspace_id=${rig.workspace}) as objects,(select count(*)::int from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace}) as adoptions`;
    assert.deepEqual(counts,{intents:0,objects:0,adoptions:1},'no outbox intent, no objects, one receipt');

    const [adoption]=await rig.admin`select result from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and task_id=${taskId} and request_id=${operationId}`;
    assert.equal(adoption.result.kernel.version,draft.definition.version);
    assert.equal(adoption.result.kernel.revision,1);
    assert.equal(adoption.result.kernel.digest,draft.digest);
    assert.deepEqual(adoption.result.kernel.receipt,committed.receipt);
    assert.equal(adoption.result.snapshot.model,undefined,'receipt contains no model content');
    assert.equal(typeof adoption.result.snapshot.updatedAt,'string');

    const [taskRow]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(taskRow.payload.workflow.step,4);
    assert.equal(taskRow.payload.workflow.status,'completed');
    assert.deepEqual(taskRow.payload.workflow.adoptedCandidateIds,['candidate-1']);
    assert.equal(taskRow.payload.targetModelRevision,1,'target revision is the kernel revision');

    const replay=await service.execute({principalId:'alice'},command);
    assert.deepEqual(replay,result,'same operationId returns the same receipt');
    assert.equal((await autoRecords(rig))[0]!.revision,1,'replay appends no kernel revision');
    assert.equal(await rig.store.transaction(rig.workspace,false,tx=>tx.getModel({modelId:rig.workspace,version:draft.definition.version},2)),null);
    const [afterReplay]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace}`;
    assert.equal(afterReplay.n,1);

    const adopt=command as Extract<Command,{kind:'adoptRecognitionCandidates'}>;
    const different:Command={...adopt,payload:{...adopt.payload,candidates:[{candidateId:'candidate-2',decision:'adopt' as const,mode:'create' as const}]}};
    const conflict=await service.execute({principalId:'alice'},different);
    assert.equal(conflict.state,'conflict');
    assert.equal((conflict as Extract<CommandResult,{state:'conflict'}>).code,'OPERATION_CONFLICT');
    assert.equal((await autoRecords(rig))[0]!.revision,1,'operation conflict writes nothing');
    const [afterConflict]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace}`;
    assert.equal(afterConflict.n,1);
  }finally{await destroy(rig);}
});

test('concurrent different operationIds serialize onto the unique draft',{skip,timeout:180_000},async()=>{
  const rig=await createRig('concurrent');
  const firstTask=`task-${hex()}`,firstOperation=`op-first-${hex()}`,taskA=`task-${hex()}`,taskB=`task-${hex()}`,operationA=`op-a-${hex()}`,operationB=`op-b-${hex()}`;
  try{
    await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    const hooks:Hooks={};
    const {service}=buildExecutor(rig,hooks);
    await insertReadyTask(rig,firstTask,'first',22);
    assert.equal((await service.execute({principalId:'alice'},adoptCommand(rig.workspace,firstOperation,firstTask,22))).state,'committed');
    assert.equal((await autoRecords(rig))[0]!.revision,1);

    await insertReadyTask(rig,taskA,'concurrent-a',22);
    await insertReadyTask(rig,taskB,'concurrent-b',22);
    // Both reach the workspace/model lock before either proceeds. Serially they are two ordinary
    // appends to the unique draft; the second plan reads the head the first one committed.
    hooks.beforeLock=createGate(2);
    const run=(operationId:string,taskId:string)=>service.execute({principalId:'alice'},adoptCommand(rig.workspace,operationId,taskId,22));
    const settled=await Promise.allSettled([run(operationA,taskA),run(operationB,taskB)]);
    for(const item of settled)if(item.status==='rejected')throw item.reason;
    const results=settled.map(item=>(item as PromiseFulfilledResult<CommandResult>).value);
    const shape=results.map(result=>({state:result.state,code:'code' in result?result.code:undefined,actualRevision:'actualRevision' in result?result.actualRevision:undefined}));
    assert.equal(results.filter(result=>result.state==='committed').length,2,`both serialized adoptions commit: ${JSON.stringify(shape)}`);

    const autos=await autoRecords(rig);
    assert.equal(autos.length,1,'the unique draft is the only internal version');
    assert.equal(autos[0]!.revision,3,'each serialized adoption appended one revision');
    const sections=(autos[0]!.definition.sections??{}) as Record<string,any>;
    for(const id of ['object-first','object-concurrent-a','object-concurrent-b'])
      assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id===id),`${id} survives the serialized appends`);
    assert.equal((await activeRef(rig))!.version,'22','adoption never moves the active pointer');
    const [adopted]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id in (${operationA},${operationB})`;
    assert.equal(adopted.n,2,'each serialized adoption writes its own receipt');
    const tasks=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id in (${taskA},${taskB})`;
    assert.equal(tasks.filter((row:any)=>row.payload.workflow?.step===4).length,2,'both tasks complete');
    assert.ok(await operation(rig,operationA));assert.ok(await operation(rig,operationB));
  }finally{await destroy(rig);}
});

test('concurrent adoptions starting from active published create exactly one auto draft',{skip,timeout:180_000},async()=>{
  const rig=await createRig('active-race');
  const taskA=`task-${hex()}`,taskB=`task-${hex()}`,operationA=`op-a-${hex()}`,operationB=`op-b-${hex()}`;
  try{
    await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    await insertReadyTask(rig,taskA,'active-a',22);
    await insertReadyTask(rig,taskB,'active-b',22);
    // Slice 2C used this window to produce two `auto-kf-*` drafts (different versions derived from
    // two operationIds, both passing `(modelId, version)` CAS at revision 0). The workspace/model
    // lock must turn it into one draft with two appends, with no INTERNAL_DRAFT_AMBIGUOUS head.
    const hooks:Hooks={beforeLock:createGate(2)};
    const {service}=buildExecutor(rig,hooks);
    const run=(operationId:string,taskId:string)=>service.execute({principalId:'alice'},adoptCommand(rig.workspace,operationId,taskId,22));
    const settled=await Promise.allSettled([run(operationA,taskA),run(operationB,taskB)]);
    for(const item of settled)if(item.status==='rejected')throw item.reason;
    const results=settled.map(item=>(item as PromiseFulfilledResult<CommandResult>).value);
    const shape=results.map(result=>({state:result.state,code:'code' in result?result.code:undefined}));
    assert.equal(results.filter(result=>result.state==='committed').length,2,`both adoptions commit: ${JSON.stringify(shape)}`);
    assert.equal(results.some(result=>'code' in result&&result.code==='INTERNAL_DRAFT_AMBIGUOUS'),false,'no ambiguous draft head');

    const autos=await autoRecords(rig);
    assert.equal(autos.length,1,'exactly one auto draft exists');
    const draft=autos[0]!;
    assert.ok([kernelAdoptionDraftVersion(operationA),kernelAdoptionDraftVersion(operationB)].includes(draft.definition.version),'the draft version is derived from one of the serialized operations');
    assert.equal(draft.revision,2,'the second adoption appended to the first draft instead of creating another');
    assert.equal(draft.definition.objectTypes.length,3,'baseline + both adopted candidates');
    const sections=(draft.definition.sections??{}) as Record<string,any>;
    for(const id of ['object-a','object-active-a','object-active-b'])
      assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id===id),`${id} survives the serialized appends`);
    assert.equal((await activeRef(rig))!.version,'22','the active pointer does not move');
    const [receipts]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id in (${operationA},${operationB})`;
    assert.equal(receipts.n,2,'both operationIds have an applied receipt');
    const tasks=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id in (${taskA},${taskB})`;
    assert.equal(tasks.filter((row:any)=>row.payload.workflow?.step===4).length,2,'both tasks complete');
    assert.ok(await operation(rig,operationA));assert.ok(await operation(rig,operationB));
  }finally{await destroy(rig);}
});

test('a concurrent publish moves the head and the adoption conflicts without touching active',{skip,timeout:180_000},async()=>{
  const rig=await createRig('publish');
  const firstTask=`task-${hex()}`,firstOperation=`op-first-${hex()}`,taskId=`task-${hex()}`,operationId=`op-${hex()}`,publishId=`publish-${hex()}`;
  try{
    await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    const base=buildExecutor(rig);
    await insertReadyTask(rig,firstTask,'first',22);
    assert.equal((await base.service.execute({principalId:'alice'},adoptCommand(rig.workspace,firstOperation,firstTask,22))).state,'committed');
    const draft=(await autoRecords(rig))[0]!;
    assert.equal(draft.revision,1);

    await insertReadyTask(rig,taskId,'published',22);
    const hooks:Hooks={plan:{}};
    const holder:{service?:OntologyKernelService}={};
    let published:CommandResult|undefined;
    hooks.plan!.run=async()=>{
      published=await holder.service!.execute({principalId:'alice'},{workspaceId:rig.workspace,operationId:publishId,expectedRevision:draft.revision,kind:'publishModel',payload:{modelId:rig.workspace,version:draft.definition.version}});
    };
    const {service}=buildExecutor(rig,hooks);holder.service=service;

    const result=await service.execute({principalId:'alice'},adoptCommand(rig.workspace,operationId,taskId,22));
    assert.equal(published?.state,'committed','the interleaved publish committed');
    assert.equal(result.state,'conflict');
    assert.equal((result as Extract<CommandResult,{state:'conflict'}>).code,'REVISION_CONFLICT','the adoption observed the changed head');
    const active=await activeRef(rig);
    assert.equal(active!.version,draft.definition.version,'active was moved by the explicit publish only');
    const record=(await kernelModels(rig)).find(item=>item.definition.version===draft.definition.version)!;
    assert.equal(record.status,'published');
    assert.equal(record.revision,2,'publish incremented its own revision');
    assert.equal(record.digest,active!.digest);
    assert.equal(await operation(rig,operationId),null,'the adoption wrote no kernel operation');
    const [row]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(row.n,0,'the adoption wrote no receipt');
    const [taskRow]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(taskRow.payload.workflow,undefined,'the task was not advanced');
    assert.equal((await autoRecords(rig)).length,1,'the adoption created no second draft');
  }finally{await destroy(rig);}
});

test('a concurrent activate moves the head and the adoption conflicts without touching active',{skip,timeout:180_000},async()=>{
  const rig=await createRig('activate');
  const taskId=`task-${hex()}`,operationId=`op-${hex()}`,activateId=`activate-${hex()}`;
  try{
    await seedPublished(rig,'22',22,true);
    const previous=await seedPublished(rig,'21',21,false);
    await rig.ontology.load();

    await insertReadyTask(rig,taskId,'activated',22);
    const hooks:Hooks={plan:{}};
    const holder:{service?:OntologyKernelService}={};
    let activated:CommandResult|undefined;
    hooks.plan!.run=async()=>{
      activated=await holder.service!.execute({principalId:'alice'},{workspaceId:rig.workspace,operationId:activateId,expectedRevision:22,kind:'activateModel',payload:{modelId:rig.workspace,version:'21'}});
    };
    const {service}=buildExecutor(rig,hooks);holder.service=service;

    const result=await service.execute({principalId:'alice'},adoptCommand(rig.workspace,operationId,taskId,22));
    assert.equal(activated?.state,'committed','the interleaved activate committed');
    assert.equal(result.state,'conflict');
    const conflict=result as Extract<CommandResult,{state:'conflict'}>;
    assert.equal(conflict.code,'REVISION_CONFLICT');
    assert.equal(conflict.actualRevision,21,'conflict reports the new active revision');
    const active=await activeRef(rig);
    assert.equal(active!.version,'21','active was moved by the explicit activate only');
    assert.equal(active!.digest,previous.digest);
    assert.equal((await autoRecords(rig)).length,0,'the adoption created no draft');
    assert.equal(await operation(rig,operationId),null,'the adoption wrote no kernel operation');
    const [row]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(row.n,0);
    const [taskRow]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(taskRow.payload.workflow,undefined);
  }finally{await destroy(rig);}
});

test('a PostgreSQL applied failure leaves one kernel revision and the same operationId backfills it',{skip,timeout:180_000},async()=>{
  const rig=await createRig('recovery');
  const taskId=`task-${hex()}`,operationId=`op-${hex()}`;
  try{
    await seedPublished(rig,'22',22,true);
    await rig.ontology.load();
    await insertReadyTask(rig,taskId,'recovery',22);
    const failure={remaining:1};
    const {service}=buildExecutor(rig,{failApplied:failure});
    const command=adoptCommand(rig.workspace,operationId,taskId,22);

    const first=await service.execute({principalId:'alice'},command);
    assert.equal(first.state,'unknown');
    assert.equal((first as Extract<CommandResult,{state:'unknown'}>).reconciliationRequired,true);
    let autos=await autoRecords(rig);
    assert.equal(autos.length,1,'the kernel committed exactly one draft');
    assert.equal(autos[0]!.revision,1);
    const version=autos[0]!.definition.version;
    assert.equal(await rig.store.transaction(rig.workspace,false,tx=>tx.getModel({modelId:rig.workspace,version},2)),null);
    const [noReceipt]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(noReceipt.n,0,'the failed PostgreSQL write left no receipt');
    const [pendingTask]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(pendingTask.payload.workflow,undefined,'the task was not advanced before applied');

    const replay=await service.execute({principalId:'alice'},command);
    assert.equal(replay.state,'committed');
    const committed=replay as Extract<CommandResult,{state:'committed'}>;
    assert.equal(committed.receipt.revision,1,'the replay returns the original kernel revision');
    autos=await autoRecords(rig);
    assert.equal(autos.length,1);
    assert.equal(autos[0]!.revision,1,'the replay appended no second kernel revision');
    assert.equal(await rig.store.transaction(rig.workspace,false,tx=>tx.getModel({modelId:rig.workspace,version},2)),null);
    const [receipt]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(receipt.n,1,'the replay backfilled the applied receipt');
    const [stored]=await rig.admin`select result from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(stored.result.kernel.version,version);
    assert.equal(stored.result.kernel.revision,1);
    assert.equal(stored.result.kernel.digest,autos[0]!.digest);
    assert.deepEqual(stored.result.kernel.receipt,committed.receipt);
    const sections=(autos[0]!.definition.sections??{}) as Record<string,any>;
    assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id==='object-a'),'sections.source keeps the baseline');
    assert.ok(sections.source?.working?.objects?.some((item:{id:string})=>item.id==='object-recovery'),'sections.source keeps the adopted object');
    const [taskRow]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(taskRow.payload.workflow.step,4);
    assert.equal(taskRow.payload.targetModelRevision,1);
  }finally{await destroy(rig);}
});

test('a new object candidate is adopted as its own canonical type draft, and a marked promoted draft stops shadowing the published head',{skip,timeout:180_000},async()=>{
  const rig=await createRig('new-type');
  const typeId=`ot-new-${hex()}`,operationId=`op-${hex()}`,taskId=`task-${hex()}`;
  try{
    await rig.ontology.load();
    await insertReadyTaskForObject(rig,taskId,typeId,0);
    const {service}=buildExecutor(rig);
    const result=await service.execute({principalId:'alice'},adoptTypeCommand(rig.workspace,typeId,operationId,taskId,0));
    assert.equal(result.state,'committed');
    const committed=result as Extract<CommandResult,{state:'committed'}>;
    assert.equal(committed.receipt.entityId,taskId);
    assert.equal(committed.receipt.revision,1);

    const records=(await allKernelModels(rig)).filter(record=>record.definition.modelId===typeId);
    assert.equal(records.length,1,'only the new type draft exists in this workspace');
    const draft=records[0]!;
    assert.equal(draft.status,'draft');
    assert.equal(draft.revision,1);
    assert.equal(draft.definition.version,kernelAdoptionDraftVersion(operationId));
    assert.match(draft.definition.version,/^auto-kf-[a-f0-9]{24}$/);
    assert.deepEqual(draft.definition.objectTypes.map(type=>type.id),[typeId],'the draft owns exactly its own candidate type');
    const sections=(draft.definition.sections??{}) as Record<string,any>;
    assert.deepEqual(sections.source?.working?.objects?.map((item:{id:string})=>item.id),[typeId]);
    assert.equal(await rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(typeId)),null,'no active pointer is created by adoption');
    assert.equal(await rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(rig.workspace)),null,'no workspace library model is created');
    const marker=await operation(rig,operationId);
    assert.equal(marker!.result.receipt.kind,'saveModel');
    assert.equal(marker!.result.receipt.revision,1);
    const [adoption]=await rig.admin`select result from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(adoption.result.kernel.version,draft.definition.version);
    assert.equal(adoption.result.kernel.revision,1);
    assert.equal(adoption.result.kernel.digest,draft.digest);

    // Promote the internal draft through the ordinary type-version path, then mark that retained
    // auto-* draft promoted (the repair path writes this marker through saveModel). With the marker
    // the head resolver must ignore the historical draft and resolve the published active version.
    const saved=await service.execute({principalId:'alice'},{workspaceId:rig.workspace,operationId:`save-${hex()}`,expectedRevision:0,kind:'saveModel',payload:{...draft.definition,version:'1.0'}});
    assert.equal(saved.state,'committed');
    const savedRevision=(saved as Extract<CommandResult,{state:'committed'}>).receipt.revision;
    const published=await service.execute({principalId:'alice'},{workspaceId:rig.workspace,operationId:`publish-${hex()}`,expectedRevision:savedRevision,kind:'publishModel',payload:{modelId:typeId,version:'1.0'}});
    assert.equal(published.state,'committed');
    assert.equal((await rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(typeId)))!.version,'1.0');
    const marked=await service.execute({principalId:'alice'},{workspaceId:rig.workspace,operationId:`promote-${hex()}`,expectedRevision:1,kind:'saveModel',payload:{...draft.definition,sections:{...sections,internalDraft:{status:'promoted',promotedVersion:'1.0'}}}});
    assert.equal(marked.state,'committed');
    assert.equal((marked as Extract<CommandResult,{state:'committed'}>).receipt.revision,2);
    const markedDraft=await rig.store.transaction(rig.workspace,false,tx=>tx.getModel({modelId:typeId,version:draft.definition.version}));
    assert.equal(markedDraft!.status,'draft');
    assert.equal((markedDraft!.definition.sections as Record<string,any>)?.internalDraft?.status,'promoted');
    const writer=new InternalModelWriter(rig.store,async()=>({revision:'7'}));
    const head=await writer.head({workspaceId:rig.workspace,modelId:typeId});
    assert.equal(head.source,'active-published','the promoted draft no longer shadows the active published head');
    assert.equal(head.version,'1.0');
    assert.equal(head.revision,savedRevision+1);
    assert.equal(head.digest,(await rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(typeId)))!.digest);
  }finally{await destroy(rig);}
});

test('an existing canonical type refuses a second create-mode object candidate and leaves active unchanged',{skip,timeout:180_000},async()=>{
  const rig=await createRig('canonical-reject');
  const typeId=`ot-type-${hex()}`,operationId=`op-${hex()}`,taskId=`task-${hex()}`,candidateId=`object-second-${hex()}`;
  try{
    const seeded=await seedCanonicalType(rig,typeId,'1.0',1);
    await rig.ontology.load();
    const [beforeSnapshot]=await rig.admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${rig.workspace}`;
    await insertReadyTaskForObject(rig,taskId,candidateId,1);
    const {service}=buildExecutor(rig);
    const result=await service.execute({principalId:'alice'},adoptTypeCommand(rig.workspace,typeId,operationId,taskId,1));
    assert.equal(result.state,'rejected');
    assert.equal((result as Extract<CommandResult,{state:'rejected'}>).code,'NEW_OBJECT_REQUIRES_OWN_TYPE');
    const records=(await allKernelModels(rig)).filter(record=>record.definition.modelId===typeId);
    assert.equal(records.length,1,'the rejected adoption writes no new model revision or draft');
    assert.equal(records[0]!.status,'published');
    assert.equal(records[0]!.revision,1);
    assert.deepEqual(await rig.store.transaction(rig.workspace,false,tx=>tx.getActiveModel(typeId)),{modelId:typeId,version:'1.0',digest:seeded.digest});
    assert.equal(await operation(rig,operationId),null,'no kernel operation marker is written');
    const [adoptions]=await rig.admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${rig.workspace} and request_id=${operationId}`;
    assert.equal(adoptions.n,0,'no applied adoption receipt is written');
    const [taskRow]=await rig.admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${rig.workspace} and id=${taskId}`;
    assert.equal(taskRow.payload.workflow,undefined,'the task is not advanced');
    const [afterSnapshot]=await rig.admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${rig.workspace}`;
    assert.deepEqual(afterSnapshot,beforeSnapshot,'PostgreSQL snapshot/revision are untouched');
  }finally{await destroy(rig);}
});
