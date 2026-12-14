import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import {KernelError,StoreOutcomeUnknown,type AdoptRecognitionCandidatesPayload,type Receipt} from '../src/ontology-kernel/contracts.ts';
import type {InternalDraftInput,InternalDraftResult,InternalModelHead} from '../src/ontology-kernel/internal-model-writer.ts';
import type {ModelChangeLock} from '../src/ontology-kernel/model-change-lock.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {fingerprint} from '../src/recognition/domain.ts';
import {
  KernelFirstRecognitionAdoption,
  kernelAdoptionDraftVersion,
  projectAdoptionDefinition,
  recognitionAdoptionChannel,
  RECOGNITION_ADOPTION_CHANNEL_ENV,
} from '../src/recognition/kernel-first-adoption.ts';
import type {
  ActiveModelHead,
  CommittedInternalOperation,
  KernelAdoptionReceipt,
  KernelInternalWriterPort,
  RecognitionAdoptionPlan,
  RecognitionAdoptionReadStore,
  RecognitionAdoptionWriteStore,
  StoredKernelAdoption,
} from '../src/recognition/kernel-adoption-contracts.ts';

/**
 * Slice 2B isolation evidence: the kernel-first adoption executor unit-tested against fake writer,
 * read store and record store. No PostgreSQL, no Neo4j and no fixed workspace are touched.
 */
const payload=(override:Partial<AdoptRecognitionCandidatesPayload>={}):AdoptRecognitionCandidatesPayload=>({
  modelId:'w',taskId:'task-1',expectedModelRevision:22,
  candidates:[{candidateId:'c1',decision:'adopt',mode:'create'}],
  ...override,
});

function workbench(...ids:string[]):OntologyModel{
  const model=emptyModel();
  for(const id of ids)model.working.objects.push({id,name:id,key:id,parentId:'',description:'',identifier:'id',lifecycle:[],semanticRefs:[],properties:[]});
  return model;
}
const baseModel=()=>workbench('thing');
const baseDefinition=(version='22',modelId='w')=>{
  const definition=projectOntologyModel(baseModel(),{modelId,version},{revision:22,updatedAt:'2026-11-08T00:00:00.000Z'});
  return {...definition,sections:{...definition.sections,custom:{kept:true}}};
};
const nextModel=()=>workbench('thing','object-new');
const head=(source:'internal-draft'|'active-published'='active-published',version='22',revision=22,modelId='w'):InternalModelHead=>({
  source,modelId,version,revision,digest:canonicalDigest(baseDefinition(version,modelId)),definition:baseDefinition(version,modelId),
});
const active=(override:Partial<ActiveModelHead>={}):ActiveModelHead=>({modelId:'w',version:'22',revision:22,digest:head().digest,...override});
const committedReceipt=(revision=1):Receipt=>({kind:'saveModel',entityId:'w',revision});
const plan=(overrides:Partial<RecognitionAdoptionPlan>={}):RecognitionAdoptionPlan=>({
  task:{id:'task-1',revision:0,entry:'upload',createdAt:'2026-11-08T00:00:00.000Z',updatedAt:'2026-11-08T00:00:00.000Z',status:'ready',files:[],selections:[],runs:[],candidates:[],questions:[],targetModelRevision:22} as never,
  taskRevision:0,workspaceRevision:7,payloadHash:fingerprint({taskId:'task-1',candidates:payload().candidates}),
  selections:[{candidateId:'c1',mode:'create',definition:{id:'object-new',name:'object-new',key:'object_new',parentId:'',description:'',identifier:'id',lifecycle:[],semanticRefs:[],properties:[]}}],
  adopted:[{candidateId:'c1',kind:'object',id:'object-new'}],localSources:[],model:nextModel(),adoptedAt:'2026-11-08T00:00:00.000Z',
  ...overrides,
});
const committed=(version='auto-kf-1',revision=1):CommittedInternalOperation=>({
  operationId:'op-1',principalId:'alice',receipt:committedReceipt(revision),commandDigest:'d'.repeat(64),
  version,revision,digest:canonicalDigest(baseDefinition(version)),definition:baseDefinition(version),
});

type State={
  events:string[];
  head:InternalModelHead;
  headAfter?:InternalModelHead;
  active:ActiveModelHead|null;
  committed:CommittedInternalOperation|null;
  result:InternalDraftResult;
  prior:StoredKernelAdoption|null;
  priorAfterWait:StoredKernelAdoption|null;
  failApplied:number;
  applied:{operationId:string;payloadHash:string;plan:RecognitionAdoptionPlan;kernel:KernelAdoptionReceipt}[];
  saveInputs:InternalDraftInput[];
  saveCalls:number;
  planError?:Error;
  absent?:boolean;
  planResult?:RecognitionAdoptionPlan;
};

function fixture(overrides:Partial<State>={}){
  const state:State={
    events:[],head:head(),active:active(),committed:null,
    result:{state:'committed',operationId:'op-1',modelId:'w',version:'auto-kf-x',revision:1,digest:'e'.repeat(64),expectedRevision:0,receipt:committedReceipt()},
    prior:null,priorAfterWait:null,failApplied:0,applied:[],saveInputs:[],saveCalls:0,
    ...overrides,
  };
  let appliedReads=0;
  const writer:KernelInternalWriterPort={
    async head(){state.events.push('head');if(state.absent)throw new KernelError('MODEL_HEAD_UNAVAILABLE','no model head');return state.headAfter&&state.events.filter(event=>event==='head').length>1?state.headAfter:state.head;},
    async active(){state.events.push('active');return state.active;},
    async saveInternalDraft(input){
      state.events.push('save');state.saveCalls++;state.saveInputs.push(structuredClone(input));
      if(state.result.state==='committed'){
        // The real writer reports the version/digest of the definition it actually committed.
        state.result={...state.result,version:input.definition.version,digest:canonicalDigest(input.definition)};
        state.committed={...committed(state.result.version,state.result.revision),operationId:input.operationId,principalId:'alice',receipt:state.result.receipt,definition:structuredClone(input.definition),digest:state.result.digest};
      }
      return state.result;
    },
    async committedOperation(){state.events.push('committed-operation');return state.committed;},
  };
  const reader:RecognitionAdoptionReadStore={
    // Read layout per attempt: the fast-path read, then the re-check inside the lock. Index 1 is the
    // in-lock read, which is where a duplicate that finished while waiting becomes visible.
    async findApplied(){state.events.push('find-applied');const index=appliedReads++;return index===1?state.priorAfterWait:state.prior;},
    async plan(input){state.events.push('plan');if(state.planError)throw state.planError;assert.equal(input.base.version,state.head.version);return state.planResult??plan();},
    async recover(){state.events.push('recover');return plan();},
  };
  const lock:ModelChangeLock={async run(_scope,callback){state.events.push('lock-enter');try{return await callback();}finally{state.events.push('lock-exit');}}};
  const records:RecognitionAdoptionWriteStore={
    async recordApplied(input){
      state.events.push('record');
      if(state.failApplied>0){state.failApplied--;throw new Error('postgres unavailable');}
      state.applied.push(structuredClone(input));
      state.prior={payloadHash:input.payloadHash,receipt:input.kernel.receipt};
      return {receipt:input.kernel.receipt};
    },
  };
  const executor=new KernelFirstRecognitionAdoption({workspaceId:'w'} as never,{
    ontology:{close:async()=>{}} as never,writer:()=>writer,reader,records,lock,
  });
  return {executor,state};
}

test('commits one internal draft and records applied only after the kernel committed',async()=>{
  const {executor,state}=fixture();
  const result=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()});
  assert.deepEqual(result,{receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:1}});
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','active','head','plan','head','save','record','lock-exit']);
  assert.equal(state.saveCalls,1);
  const input=state.saveInputs[0]!;
  assert.equal(input.operationId,'op-1');
  assert.equal(input.expectedRevision,0);
  assert.equal(input.definition.version,kernelAdoptionDraftVersion('op-1'));
  assert.equal(input.definition.modelId,'w');
  assert.ok((input.definition.sections as Record<string,unknown>).source,'sections.source survives the write');
  assert.deepEqual((input.definition.sections as Record<string,unknown>).custom,{kept:true},'unedited sections survive');
  assert.equal(state.applied.length,1);
  assert.equal(state.applied[0]!.operationId,'op-1');
  assert.equal(state.applied[0]!.kernel.version,kernelAdoptionDraftVersion('op-1'));
  assert.equal(state.applied[0]!.kernel.revision,1);
});

test('appends to the unique internal draft and uses its revision as expectedRevision',async()=>{
  const draft=head('internal-draft','auto-1',3);
  const {executor,state}=fixture({head:draft,result:{state:'committed',operationId:'op-1',modelId:'w',version:'auto-1',revision:4,digest:'f'.repeat(64),expectedRevision:3,receipt:committedReceipt(4)}});
  const result=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()});
  assert.equal(result.receipt.revision,4);
  assert.equal(state.saveInputs[0]!.expectedRevision,3);
  assert.equal(state.saveInputs[0]!.definition.version,'auto-1');
});

test('kernel conflict, rejection and unknown never write an applied receipt',async()=>{
  const cases:[InternalDraftResult,KernelError|StoreOutcomeUnknown|string][]=[
    [{state:'conflict',operationId:'op-1',modelId:'w',version:'auto-kf-x',digest:'e'.repeat(64),expectedRevision:0,code:'REVISION_CONFLICT',actualRevision:9},'REVISION_CONFLICT'],
    [{state:'rejected',operationId:'op-1',modelId:'w',version:'auto-kf-x',digest:'e'.repeat(64),expectedRevision:0,code:'MODEL_IMMUTABLE'},'MODEL_IMMUTABLE'],
    [{state:'unknown',operationId:'op-1',modelId:'w',version:'auto-kf-x',digest:'e'.repeat(64),expectedRevision:0,reconciliationRequired:true},'unknown'],
  ];
  for(const [result,expected] of cases){
    const {executor,state}=fixture({result});
    await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()}),error=>{
      if(expected==='unknown'){assert.ok(error instanceof StoreOutcomeUnknown);return true;}
      assert.equal((error as KernelError).code,expected);
      return true;
    });
    assert.equal(state.applied.length,0,`${String(expected)} writes no applied receipt`);
  }
});

test('a PostgreSQL applied failure is unknown and the same operationId recovers without a second kernel write',async()=>{
  const {executor,state}=fixture({failApplied:1});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()}),error=>error instanceof StoreOutcomeUnknown);
  assert.equal(state.saveCalls,1);
  assert.equal(state.applied.length,0);
  // The kernel operation marker now exists; a replay reads it back and only writes PostgreSQL.
  state.events=[];
  const result=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()});
  assert.equal(result.receipt.revision,1);
  assert.equal(state.saveCalls,1,'replay never writes a second kernel revision');
  assert.deepEqual(state.events,['find-applied','committed-operation','recover','record']);
  assert.equal(state.applied.length,1);
  assert.equal(state.applied[0]!.kernel.revision,1);
});

test('a stored applied receipt replays idempotently without touching the kernel',async()=>{
  const {executor,state}=fixture();
  const first=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()});
  state.events=[];
  const replay=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()});
  assert.deepEqual(replay,first);
  assert.equal(state.saveCalls,1);
  assert.deepEqual(state.events,['find-applied']);
});

test('a duplicate that completed while waiting for the lock returns the stored receipt',async()=>{
  // The first fast-path read misses; the same operation finished while this caller waited for the
  // workspace/model lock, so the re-check inside the lock must return its receipt without writing.
  const {executor,state}=fixture({priorAfterWait:{payloadHash:fingerprint({taskId:'task-1',candidates:payload().candidates}),receipt:committedReceipt(1)}});
  const result=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()});
  assert.deepEqual(result,{receipt:committedReceipt(1)});
  assert.equal(state.saveCalls,0,'no second kernel write');
  assert.equal(state.applied.length,0,'the winner already wrote the receipt');
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','lock-exit']);
});

test('the same operationId with different candidates is an operation conflict',async()=>{
  const {executor,state}=fixture({prior:{payloadHash:'not-the-same',receipt:committedReceipt()}});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()}),{code:'OPERATION_CONFLICT'});
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
});

test('a head change between planning and commit conflicts without writing',async()=>{
  const {executor,state}=fixture({headAfter:head('active-published','23',23)});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()}),error=>{
    assert.equal((error as KernelError).code,'REVISION_CONFLICT');
    assert.equal((error as KernelError).actualRevision,23);
    return true;
  });
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
});

test('a moved active revision conflicts before any planning',async()=>{
  const {executor,state}=fixture({active:active({revision:23})});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()}),error=>{
    assert.equal((error as KernelError).code,'REVISION_CONFLICT');
    assert.equal((error as KernelError).actualRevision,23);
    return true;
  });
  assert.equal(state.events.includes('plan'),false);
  assert.equal(state.applied.length,0);
});

test('stable planning rejections become kernel rejection codes and write nothing',async()=>{
  const {DomainError}=await import('../src/ontology/domain.ts');
  const {executor,state}=fixture({planError:new DomainError('当前候选未就绪。',409,'TASK_STATE')});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload()}),{code:'TASK_STATE'});
  assert.equal(state.applied.length,0);
});

test('workspace/model mismatch is MODEL_NOT_ACTIVE before any read',async()=>{
  const {executor,state}=fixture();
  await assert.rejects(executor.adopt({workspaceId:'other',principalId:'alice',operationId:'op-1',payload:payload()}),{code:'MODEL_NOT_ACTIVE'});
  assert.deepEqual(state.events,[]);
});

test('the adoption channel defaults to kernel-first and keeps legacy as an explicit rollback',()=>{
  assert.equal(recognitionAdoptionChannel({}),'kernel-first','ADR 0024 type models have no workspace-level model for the legacy channel');
  assert.equal(recognitionAdoptionChannel({[RECOGNITION_ADOPTION_CHANNEL_ENV]:''}),'kernel-first');
  assert.equal(recognitionAdoptionChannel({[RECOGNITION_ADOPTION_CHANNEL_ENV]:'legacy'}),'legacy');
  assert.equal(recognitionAdoptionChannel({[RECOGNITION_ADOPTION_CHANNEL_ENV]:'kernel-first'}),'kernel-first');
  assert.throws(()=>recognitionAdoptionChannel({[RECOGNITION_ADOPTION_CHANNEL_ENV]:'on'}),/configuration invalid/);
});

test('the new draft version is deterministic, prefixed and URL-safe',()=>{
  const first=kernelAdoptionDraftVersion('op-1');
  assert.equal(first,first);
  assert.match(first,/^auto-kf-[a-f0-9]{24}$/);
  assert.notEqual(first,kernelAdoptionDraftVersion('op-2'));
});

test('projection preserves sections.source and every unedited section',()=>{
  const definition=projectAdoptionDefinition({model:nextModel(),modelId:'w',version:'auto-kf-1',base:baseDefinition(),workspaceRevision:7,adoptedAt:'2026-11-08T00:00:00.000Z'});
  assert.equal(definition.modelId,'w');
  assert.equal(definition.version,'auto-kf-1');
  assert.equal((definition.sections as Record<string,unknown>).custom && ((definition.sections as any).custom as any).kept,true);
  assert.ok((definition.sections as Record<string,any>).source.working.objects.some((object:{id:string})=>object.id==='object-new'));
  assert.equal((definition.sections as Record<string,any>).snapshot.revision,7);
});

test('adopts into a target object type whose id differs from the workspace id',async()=>{
  const typeId='ot-x-0001',definition=baseDefinition('1.1',typeId),published=active({modelId:typeId,version:'1.1',revision:9,digest:canonicalDigest(definition)});
  const {executor,state}=fixture({head:head('active-published','1.1',9,typeId),active:published});
  const result=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload({modelId:typeId,expectedModelRevision:9})});
  assert.equal(result.receipt.revision,1);
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','active','head','plan','head','save','record','lock-exit']);
  const saved=state.saveInputs[0]!;
  assert.equal(saved.workspaceId,'w','the workspace stays the server-owned scope');
  assert.equal(saved.modelId,typeId,'the target model is the object type id');
  assert.equal(saved.definition.modelId,typeId,'the adopted definition belongs to the type, not the workspace');
  assert.equal(saved.definition.version,kernelAdoptionDraftVersion('op-1'));
  assert.equal(saved.expectedRevision,0);
  assert.equal(state.applied.length,1);
  assert.equal(state.applied[0]!.kernel.version,saved.definition.version);
});

test('a target type without an active published version is MODEL_NOT_ACTIVE and writes nothing',async()=>{
  const typeId='ot-x-0002';
  const {executor,state}=fixture({head:head('active-published','1.1',9,typeId),active:null});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload({modelId:typeId,expectedModelRevision:9})}),{code:'MODEL_NOT_ACTIVE'});
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','active','lock-exit']);
});

test('a moved type revision conflicts before planning',async()=>{
  const typeId='ot-x-0003',definition=baseDefinition('1.1',typeId);
  const {executor,state}=fixture({head:head('active-published','1.1',9,typeId),active:active({modelId:typeId,version:'1.1',revision:10,digest:canonicalDigest(definition)})});
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-1',payload:payload({modelId:typeId,expectedModelRevision:9})}),error=>{
    assert.equal((error as KernelError).code,'REVISION_CONFLICT');
    assert.equal((error as KernelError).actualRevision,10);
    return true;
  });
  assert.equal(state.events.includes('plan'),false);
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
});

test('a reviewed new object candidate is adopted as its own single-type draft (ADR 0024)',async()=>{
  const typeId='ot-new-0001',single={...plan(),adopted:[{candidateId:'c1',kind:'object' as const,id:typeId}],model:workbench(typeId)};
  const {executor,state}=fixture({active:null,absent:true,head:head('active-published','0.0',0,typeId),planResult:single});
  const result=await executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-new-type',payload:payload({modelId:typeId,expectedModelRevision:0})});
  assert.equal(result.receipt.revision,1);
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','active','head','plan','active','head','save','record','lock-exit']);
  const saved=state.saveInputs[0]!;
  assert.equal(saved.modelId,typeId);
  assert.equal(saved.expectedRevision,0);
  assert.equal(saved.definition.modelId,typeId);
  assert.equal(saved.definition.version,kernelAdoptionDraftVersion('op-new-type'));
  assert.deepEqual(saved.definition.objectTypes.map(type=>type.id),[typeId],'the new type draft owns exactly its own candidate type');
  assert.equal((saved.definition.sections as Record<string,any>).source.working.objects.length,1);
  assert.equal(state.applied[0]!.kernel.version,saved.definition.version);
});

test('a new-type adoption refuses multiple, linked or non-object decisions before writing',async()=>{
  const typeId='ot-new-0002';
  const fixtureFor=(overrides:Partial<RecognitionAdoptionPlan>={})=>fixture({
    active:null,absent:true,head:head('active-published','0.0',0,typeId),
    planResult:{...plan(),adopted:[{candidateId:'c1',kind:'object' as const,id:typeId}],model:workbench(typeId),...overrides},
  });
  const linked=fixtureFor();
  await assert.rejects(linked.executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-new-link',payload:payload({
    modelId:typeId,expectedModelRevision:0,candidates:[{candidateId:'c1',decision:'adopt',mode:'link-existing',targetObjectId:typeId,sources:[]}],
  })}),{code:'NEW_TYPE_REQUIRES_SINGLE_OBJECT'});
  assert.equal(linked.state.saveCalls,0);
  const multi=fixtureFor({adopted:[{candidateId:'c1',kind:'object' as const,id:typeId},{candidateId:'c2',kind:'object' as const,id:'ot-other'}]});
  await assert.rejects(multi.executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-new-many',payload:payload({
    modelId:typeId,expectedModelRevision:0,candidates:[{candidateId:'c1',decision:'adopt',mode:'create'},{candidateId:'c2',decision:'adopt',mode:'create'}],
  })}),{code:'NEW_TYPE_REQUIRES_SINGLE_OBJECT'});
  assert.equal(multi.state.saveCalls,0);
  const relation=fixtureFor({adopted:[{candidateId:'c1',kind:'relation' as const,id:typeId}],model:workbench(typeId)});
  await assert.rejects(relation.executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-new-relation',payload:payload({modelId:typeId,expectedModelRevision:0})}),{code:'NEW_TYPE_REQUIRES_SINGLE_OBJECT'});
  assert.equal(relation.state.saveCalls,0);
});

test('creating a second object type inside an existing canonical type is rejected with a product-level code',async()=>{
  const typeId='ot-existing-0001',definition=projectAdoptionDefinition({model:workbench(typeId),modelId:typeId,version:'1.0',base:baseDefinition('1.0',typeId),workspaceRevision:5,adoptedAt:'2026-11-08T00:00:00.000Z'});
  const {executor,state}=fixture({
    head:{source:'active-published',modelId:typeId,version:'1.0',revision:5,digest:canonicalDigest(definition),definition},active:active({modelId:typeId,version:'1.0',revision:5,digest:canonicalDigest(definition)}),
    planResult:{...plan(),adopted:[{candidateId:'c1',kind:'object' as const,id:'object-new'}],model:workbench(typeId,'object-new')},
  });
  await assert.rejects(executor.adopt({workspaceId:'w',principalId:'alice',operationId:'op-mixed',payload:payload({modelId:typeId,expectedModelRevision:5})}),{code:'NEW_OBJECT_REQUIRES_OWN_TYPE'});
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
});

test('the kernel-first executor has no PostgreSQL snapshot, outbox or publish dependency',async()=>{
  const source=await readFile(new URL('../src/recognition/kernel-first-adoption.ts',import.meta.url),'utf8');
  const code=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  for(const forbidden of ['persistRecognitionModel','writeModel','flushModelSync','model_sync_intents','publishModel','activateModel','saveModel('])
    assert.equal(code.includes(forbidden),false,`${forbidden} must not appear in the kernel-first executor`);
  for(const required of ['saveInternalDraft','committedOperation','operationId','expectedRevision'])
    assert.equal(code.includes(required),true,`${required} must remain part of the executor contract`);
});
