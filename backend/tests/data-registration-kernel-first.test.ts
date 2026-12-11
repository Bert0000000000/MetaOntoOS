import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import type {InternalDraftInput,InternalDraftResult,InternalModelHead} from '../src/ontology-kernel/internal-model-writer.ts';
import type {ModelChangeLock} from '../src/ontology-kernel/model-change-lock.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {fingerprint} from '../src/recognition/domain.ts';
import {
  DATA_REGISTRATION_CHANNEL_ENV,
  INTERNAL_REGISTRATION_PRINCIPAL,
  KernelFirstParsedFileRegistration,
  dataRegistrationChannel,
  projectRegistrationDefinition,
  registrationDraftVersion,
  registrationOperationId,
} from '../src/data/kernel-first-registration.ts';
import type {InternalCommittedOperation} from '../src/ontology-kernel/internal-model-writer.ts';
import type {
  KernelRegistrationPlan,
  RegistrationKernelReceipt,
  RegistrationReadStore,
  RegistrationWriteStore,
  RegistrationWriterPort,
} from '../src/data/registration-contracts.ts';
import type {ParsedFilesRegistration,RegisterParsedFilesInput} from '../../frontend/packages/workbench/src/contracts/data.ts';

/**
 * Slice 3B isolation evidence: the kernel-first registration executor unit-tested against a fake
 * writer, read store and record store. No PostgreSQL, no Neo4j and no fixed workspace are touched.
 */
const dataset='a'.repeat(64),sourceId='file-'+dataset.slice(0,24);
const input=(overrides:Partial<RegisterParsedFilesInput>={}):RegisterParsedFilesInput=>({
  requestId:'request-1',taskId:'task-1',taskRevision:4,modelRevision:22,modelDigest:canonicalDigest(baseDefinition('22')),
  files:[{fileId:'file-1',sheets:['CSV'],includeDocument:false}],
  ...overrides,
});

function workbench(...ids:string[]):OntologyModel{
  const model=emptyModel();
  for(const id of ids)model.working.objects.push({id,name:id,key:id,parentId:'',description:'',identifier:'id',lifecycle:[],semanticRefs:[],properties:[]});
  return model;
}
const baseDefinition=(version='22')=>{
  const definition=projectOntologyModel(workbench('thing'),{modelId:'w',version},{revision:22,updatedAt:'2026-11-10T00:00:00.000Z'});
  return {...definition,sections:{...definition.sections,custom:{kept:true}}};
};
const nextModel=()=>workbench('thing','object-new');
const nextDefinition=()=>({...baseDefinition(),objectTypes:[...baseDefinition().objectTypes],sections:{...baseDefinition().sections,source:nextModel()}});
const head=(source:'internal-draft'|'active-published'='active-published',version='22',revision=22):InternalModelHead=>({
  source,modelId:'w',version,revision,digest:canonicalDigest(baseDefinition(version)),definition:baseDefinition(version),
});
const registered=()=>[{fileId:'file-1',sourceId,dataSetId:dataset,assetIds:[dataset+'.t.Q1NW'],entities:[{id:'CSV',sheet:'CSV',fields:['id','amount']}]}];
const plan=(base:InternalModelHead,overrides:Partial<KernelRegistrationPlan>={}):KernelRegistrationPlan=>({
  task:{id:'task-1',revision:4,entry:'upload',createdAt:'2026-11-10T00:00:00.000Z',updatedAt:'2026-11-10T00:00:00.000Z',status:'parsed',files:[],selections:[],runs:[],candidates:[],questions:[],targetModelRevision:22} as never,
  taskRevision:4,workspaceRevision:7,inputHash:'h'.repeat(64),
  metadata:[],registered:registered(),assetVersionWrites:[],model:nextModel(),modelChanged:true,base,registeredAt:'2026-11-10T00:00:00.000Z',
  ...overrides,
});
const committed=(operationId='request-1',version='auto-reg-1',revision=1):InternalCommittedOperation=>({
  operationId,principalId:INTERNAL_REGISTRATION_PRINCIPAL,receipt:{kind:'saveModel',entityId:'w',revision},commandDigest:'d'.repeat(64),
  version,revision,digest:canonicalDigest(baseDefinition(version)),definition:baseDefinition(version),
});

type State={
  events:string[];
  head:InternalModelHead;
  headAfter?:InternalModelHead;
  committed:InternalCommittedOperation|null;
  result:InternalDraftResult;
  prior:{inputHash:string;result:ParsedFilesRegistration}|null;
  priorAfterWait:{inputHash:string;result:ParsedFilesRegistration}|null;
  failApplied:number;
  applied:{operationId:string;inputHash:string;plan:KernelRegistrationPlan;kernel:RegistrationKernelReceipt}[];
  saveInputs:InternalDraftInput[];
  saveCalls:number;
  planError?:Error;
};

function receipt(kernel:RegistrationKernelReceipt):ParsedFilesRegistration{
  return {requestId:'request-1',taskId:'task-1',taskRevision:5,modelRevision:kernel.revision,workspaceRevision:7,channel:'kernel-first',modelVersion:kernel.version,modelDigest:kernel.digest,...(kernel.receipt?{kernel:{version:kernel.version,revision:kernel.revision,digest:kernel.digest,receipt:kernel.receipt}}:{}),registered:registered()};
}

function fixture(overrides:Partial<State>={}){
  const state:State={
    events:[],head:head(),committed:null,
    result:{state:'committed',operationId:'op',modelId:'w',version:'auto-reg-x',revision:1,digest:'e'.repeat(64),expectedRevision:0,receipt:{kind:'saveModel',entityId:'w',revision:1}},
    prior:null,priorAfterWait:null,failApplied:0,applied:[],saveInputs:[],saveCalls:0,
    ...overrides,
  };
  let appliedReads=0;
  const writer:RegistrationWriterPort={
    async head(){state.events.push('head');return state.headAfter&&state.events.filter(event=>event==='head').length>1?state.headAfter:state.head;},
    async saveInternalDraft(value){
      state.events.push('save');state.saveCalls++;state.saveInputs.push(structuredClone(value));
      if(state.result.state==='committed'){
        state.result={...state.result,version:value.definition.version,digest:canonicalDigest(value.definition)};
        state.committed={...committed(value.operationId,state.result.version,state.result.revision),definition:structuredClone(value.definition),digest:state.result.digest};
      }
      return state.result;
    },
    async committedOperation(){state.events.push('committed-operation');return state.committed;},
  };
  const reader:RegistrationReadStore={
    // Index 0 is the fast-path read; index 1 is the in-lock read where a waited duplicate appears.
    async findApplied(){state.events.push('find-applied');const index=appliedReads++;return index===1?state.priorAfterWait:state.prior;},
    async plan(value){state.events.push('plan');if(state.planError)throw state.planError;assert.equal(value.base.version,state.head.version);return plan(value.base,{inputHash:fingerprint(input())});},
    async recover(){state.events.push('recover');return plan(state.head);},
  };
  const lock:ModelChangeLock={async run(_scope,callback){state.events.push('lock-enter');try{return await callback();}finally{state.events.push('lock-exit');}}};
  const records:RegistrationWriteStore={
    async recordApplied(value){
      state.events.push('record');
      if(state.failApplied>0){state.failApplied--;throw new Error('postgres unavailable');}
      state.applied.push(structuredClone(value));
      state.prior={inputHash:value.inputHash,result:receipt(value.kernel)};
      return {result:receipt(value.kernel)};
    },
  };
  const executor=new KernelFirstParsedFileRegistration({workspaceId:'w'} as never,{ontology:{close:async()=>{}} as never,writer,reader,records,lock});
  return {executor,state};
}

test('commits one internal draft and records applied only after the kernel committed',async()=>{
  const {executor,state}=fixture();
  const result=await executor.register(input());
  assert.equal(result.channel,'kernel-first');
  assert.equal(result.modelRevision,1);
  assert.equal(result.workspaceRevision,7);
  assert.equal(result.requestId,'request-1');
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','head','plan','head','save','record','lock-exit']);
  assert.equal(state.saveCalls,1);
  const saved=state.saveInputs[0]!;
  const operationId=registrationOperationId({workspaceId:'w',modelId:'w',taskId:'task-1',requestId:'request-1'});
  assert.equal(saved.operationId,operationId);
  assert.equal(saved.expectedRevision,0);
  assert.equal(saved.definition.version,registrationDraftVersion(operationId));
  assert.equal(saved.definition.modelId,'w');
  assert.ok((saved.definition.sections as Record<string,unknown>).source,'sections.source survives the write');
  assert.deepEqual((saved.definition.sections as Record<string,unknown>).custom,{kept:true},'unedited sections survive');
  assert.equal(state.applied.length,1);
  assert.equal(state.applied[0]!.operationId,'request-1');
  assert.equal(state.applied[0]!.kernel.version,registrationDraftVersion(operationId));
  assert.equal(state.applied[0]!.kernel.revision,1);
  assert.ok(state.applied[0]!.kernel.receipt,'the kernel receipt is recorded');
});

test('registration targets the selected object type instead of the retired workspace model',async()=>{
  const {executor,state}=fixture();
  await executor.register({...input(),typeId:'ot-mfg-0001'});
  const saved=state.saveInputs[0]!;
  assert.equal(saved.modelId,'ot-mfg-0001');
  assert.equal(saved.definition.modelId,'ot-mfg-0001');
  assert.notEqual(saved.operationId,registrationOperationId({workspaceId:'w',taskId:'task-1',requestId:'request-1'}),'the type identity is part of the operation key');
});

test('appends to the unique internal draft and uses its revision as expectedRevision',async()=>{
  const draft=head('internal-draft','auto-1',3);
  const {executor,state}=fixture({head:draft,result:{state:'committed',operationId:'op',modelId:'w',version:'auto-1',revision:4,digest:'f'.repeat(64),expectedRevision:3,receipt:{kind:'saveModel',entityId:'w',revision:4}}});
  const result=await executor.register(input({modelRevision:3,modelDigest:draft.digest}));
  assert.equal(result.modelRevision,4);
  assert.equal(state.saveInputs[0]!.expectedRevision,3);
  assert.equal(state.saveInputs[0]!.definition.version,'auto-1');
});

test('a document-only registration writes no kernel draft and records the head revision',async()=>{
  const base=head();
  const noopPlan=plan(base,{model:workbench('thing'),modelChanged:false});
  let saves=0;
  const reader:RegistrationReadStore={async findApplied(){return null;},async plan(){return noopPlan;},async recover(){throw new Error('unused');}};
  const executor=new KernelFirstParsedFileRegistration({workspaceId:'w'} as never,{
    ontology:{close:async()=>{}} as never,
    writer:{head:async()=>base,saveInternalDraft:async()=>{saves++;throw new Error('must not save');},committedOperation:async()=>null},
    reader,records:{async recordApplied(value){return {result:receipt(value.kernel)};}},lock:{async run(_scope,callback){return callback();}},
  });
  const result=await executor.register(input());
  assert.equal(saves,0,'a no-op never opens a kernel write');
  assert.equal(result.modelRevision,22,'no-op receipts point at the current head revision');
  assert.equal(result.kernel,undefined,'no kernel receipt for a no-op');
  assert.equal(result.modelDigest,base.digest);
});

test('a stored applied receipt replays idempotently without touching the kernel',async()=>{
  const {executor,state}=fixture();
  const first=await executor.register(input());
  state.events=[];
  const replay=await executor.register(input());
  assert.deepEqual(replay,first);
  assert.equal(state.saveCalls,1);
  assert.deepEqual(state.events,['find-applied']);
});

test('a duplicate that completed while waiting for the lock returns the stored receipt',async()=>{
  const {executor,state}=fixture({priorAfterWait:{inputHash:fingerprint(input()),result:receipt({version:'auto-reg-1',revision:1,digest:'d'.repeat(64),receipt:{kind:'saveModel',entityId:'w',revision:1}})}});
  const result=await executor.register(input());
  assert.equal(result.requestId,'request-1');
  assert.equal(state.saveCalls,0,'no second kernel write');
  assert.equal(state.applied.length,0,'the winner already wrote the receipt');
  assert.deepEqual(state.events,['find-applied','committed-operation','lock-enter','find-applied','lock-exit']);
});

test('the same request id with different content is an idempotency conflict',async()=>{
  const {executor,state}=fixture({prior:{inputHash:'not-the-same',result:receipt({version:'auto-reg-1',revision:1,digest:'d'.repeat(64)})}});
  await assert.rejects(executor.register(input()),{code:'IDEMPOTENCY_CONFLICT'});
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
});

test('a changed kernel head revision or digest conflicts before any write',async()=>{
  for(const [value,code] of [
    [input({modelRevision:23}),'REVISION_CONFLICT'],
    [input({modelDigest:'b'.repeat(64)}),'MODEL_DIGEST_CONFLICT'],
  ] as const){
    const {executor,state}=fixture();
    await assert.rejects(executor.register(value),{code});
    assert.equal(state.saveCalls,0);
    assert.equal(state.applied.length,0);
    assert.equal(state.events.includes('plan'),false,'CAS runs before planning');
  }
});

test('the kernel-first channel requires the reviewed digest',async()=>{
  const {executor,state}=fixture();
  await assert.rejects(executor.register(input({modelDigest:undefined})),{code:'MODEL_DIGEST_REQUIRED'});
  assert.deepEqual(state.events,[]);
});

test('a head change between planning and commit conflicts without writing',async()=>{
  const {executor,state}=fixture({headAfter:head('active-published','23',23)});
  await assert.rejects(executor.register(input()),{code:'REVISION_CONFLICT'});
  assert.equal(state.saveCalls,0);
  assert.equal(state.applied.length,0);
});

test('kernel conflict, rejection and unknown never write an applied receipt',async()=>{
  const cases:[InternalDraftResult,string][]=[
    [{state:'conflict',operationId:'op',modelId:'w',version:'auto-reg-x',digest:'e'.repeat(64),expectedRevision:0,code:'REVISION_CONFLICT',actualRevision:9},'REVISION_CONFLICT'],
    [{state:'rejected',operationId:'op',modelId:'w',version:'auto-reg-x',digest:'e'.repeat(64),expectedRevision:0,code:'MODEL_IMMUTABLE'},'MODEL_IMMUTABLE'],
    [{state:'unknown',operationId:'op',modelId:'w',version:'auto-reg-x',digest:'e'.repeat(64),expectedRevision:0,reconciliationRequired:true},'REGISTRATION_RESULT_UNKNOWN'],
  ];
  for(const [result,expected] of cases){
    const {executor,state}=fixture({result});
    await assert.rejects(executor.register(input()),error=>{
      assert.equal((error as {code?:string}).code,expected);
      return true;
    });
    assert.equal(state.applied.length,0,`${expected} writes no applied receipt`);
  }
});

test('a PostgreSQL applied failure is unknown and the same request recovers without a second kernel write',async()=>{
  const {executor,state}=fixture({failApplied:1});
  await assert.rejects(executor.register(input()),{code:'REGISTRATION_RESULT_UNKNOWN'});
  assert.equal(state.saveCalls,1);
  assert.equal(state.applied.length,0);
  // The kernel operation marker now exists; a replay reads it back and only writes PostgreSQL.
  state.events=[];
  const result=await executor.register(input());
  assert.equal(result.modelRevision,1);
  assert.equal(state.saveCalls,1,'replay never writes a second kernel revision');
  assert.deepEqual(state.events,['find-applied','committed-operation','recover','record']);
  assert.equal(state.applied.length,1);
  assert.equal(state.applied[0]!.kernel.revision,1);
});

test('planning rejections stay domain errors and write nothing',async()=>{
  const {DomainError}=await import('../src/ontology/domain.ts');
  const {executor,state}=fixture({planError:new DomainError('所选文件尚未完整解析。',422,'INVALID_DATA_REQUEST')});
  await assert.rejects(executor.register(input()),{code:'INVALID_DATA_REQUEST'});
  assert.equal(state.applied.length,0);
});

test('the type-first registration channel defaults to kernel-first and keeps legacy explicitly selectable',()=>{
 assert.equal(dataRegistrationChannel({}),'kernel-first');
 assert.equal(dataRegistrationChannel({[DATA_REGISTRATION_CHANNEL_ENV]:''}),'kernel-first');
  assert.equal(dataRegistrationChannel({[DATA_REGISTRATION_CHANNEL_ENV]:'legacy'}),'legacy');
  assert.equal(dataRegistrationChannel({[DATA_REGISTRATION_CHANNEL_ENV]:'kernel-first'}),'kernel-first');
  assert.throws(()=>dataRegistrationChannel({[DATA_REGISTRATION_CHANNEL_ENV]:'on'}),/configuration invalid/);
});

test('the operation id and draft version are deterministic, prefixed and URL-safe',()=>{
  const operationId=registrationOperationId({workspaceId:'w',taskId:'task-1',requestId:'request-1'});
  assert.match(operationId,/^reg-[a-f0-9]{40}$/);
  assert.equal(operationId,registrationOperationId({workspaceId:'w',taskId:'task-1',requestId:'request-1'}));
  assert.notEqual(operationId,registrationOperationId({workspaceId:'w',taskId:'task-1',requestId:'request-2'}));
  const version=registrationDraftVersion(operationId);
  assert.match(version,/^auto-reg-[a-f0-9]{24}$/);
  assert.notEqual(version,registrationDraftVersion(registrationOperationId({workspaceId:'w',taskId:'task-1',requestId:'request-2'})));
});

test('projection preserves sections.source and every unedited section',()=>{
 const definition=projectRegistrationDefinition({model:nextModel(),modelId:'w',version:'auto-reg-1',base:baseDefinition(),workspaceRevision:7,registeredAt:'2026-11-10T00:00:00.000Z'});
  assert.equal(definition.modelId,'w');
  assert.equal(definition.version,'auto-reg-1');
  assert.deepEqual((definition.sections as any).custom,{kept:true});
  assert.ok((definition.sections as Record<string,any>).source.working.objects.some((object:{id:string})=>object.id==='object-new'));
  assert.equal((definition.sections as Record<string,any>).snapshot.revision,7);
});

test('the kernel-first registration executor has no PostgreSQL snapshot, outbox or publish dependency',async()=>{
  const source=await readFile(new URL('../src/data/kernel-first-registration.ts',import.meta.url),'utf8');
  const code=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  for(const forbidden of ['persistRecognitionModel','writeModel','flushModelSync','model_sync_intents','publishModel','activateModel','saveModel('])
    assert.equal(code.includes(forbidden),false,`${forbidden} must not appear in the kernel-first executor`);
  for(const required of ['saveInternalDraft','committedOperation','operationId','expectedRevision','register'])
    assert.equal(code.includes(required),true,`${required} must remain part of the executor contract`);
});
