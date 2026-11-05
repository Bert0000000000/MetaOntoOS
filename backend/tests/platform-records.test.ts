import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RuntimeConfig} from '../src/config.ts';
import {PlatformRecordService} from '../src/data/platform-records.ts';
import {KernelError,type Authorizer,type KernelStore,type KernelTransaction,type ModelDefinition} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

/**
 * Transactional in-memory kernel store. Write transactions clone the whole state and swap it in
 * only after the callback resolves, so a rejected authorization or validation cannot leave a
 * revision behind.
 */
function memoryStore(){
 let state=new Map<string,any>();
 const store:KernelStore={async transaction(workspaceId,write,callback){
  const pending=structuredClone(state),key=(kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
  const get=async(kind:string,id:string,revision?:number)=>{const all=pending.get(key(kind,id))??[];return structuredClone(revision===undefined?all.at(-1)??null:all.find((value:any)=>value.revision===revision)??null);};
  const append=async(kind:string,id:string,value:any)=>{const k=key(kind,id);pending.set(k,[...(pending.get(k)??[]),structuredClone(value)]);};
  const tx:KernelTransaction={
   getModel:(k,r)=>get('model',JSON.stringify(k),r),saveModel:r=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
   getActiveModel:async id=>pending.get(key('active',id))??null,setActiveModel:async r=>{pending.set(key('active',r.modelId),structuredClone(r));},
   getObject:(id,r)=>get('object',id,r),objectRevisionIds:async(id,limit)=>(pending.get(key('object',id))??[]).slice().sort((a:any,b:any)=>b.revision-a.revision).slice(0,limit).map((value:any)=>value.revision),
   appendObject:r=>append('object',r.objectId,r),getRelation:(id,r)=>get('relation',id,r),appendRelation:r=>append('relation',r.relationId,r),
   listRelations:async()=>[...pending.entries()].filter(([k])=>{const [w,t]=JSON.parse(k);return w===workspaceId&&t==='relation';}).map(([,v])=>v.at(-1)),
   getOperation:async id=>pending.get(key('operation',id))??null,saveOperation:async r=>{pending.set(key('operation',r.operationId),structuredClone(r));},
   listPublishedModels:async()=>[...pending.entries()].filter(([k])=>{const [w,t]=JSON.parse(k);return w===workspaceId&&t==='model';}).map(([,v])=>v.at(-1)).filter((value:any)=>value?.status==='published'),
  };
  const result=await callback(tx);if(write)state=pending;return result;
 }};
 return store;
}

const definition:ModelDefinition={modelId:'m',version:'1',objectTypes:[{id:'device',properties:[{id:'name',kind:'string',required:true},{id:'amount',kind:'number',required:false},{id:'enabled',kind:'boolean',required:false}]}],relationTypes:[]};
const ref=(value=definition)=>({modelId:value.modelId,version:value.version,digest:canonicalDigest(value)});
const identity={principalId:'alice'} as any;
const allow:Authorizer=async()=>({revision:'1'});
function fixture(authorizer:Authorizer=allow){
 const store=memoryStore();
 const authority={withLease:async(_identity:any,run:any)=>run({workspaceId:'w',principalId:'alice',authorizationRevision:'1',assertUnexpired:()=>{},authorizer}),close:async()=>{}};
 const service=new PlatformRecordService({ontologyKernel:{provider:'neo4j'}} as RuntimeConfig,authority,()=>store);
 return {store,authority,service};
}
async function seeded(authorizer:Authorizer=allow){
 const f=fixture(authorizer);const live=ref();
 await f.store.transaction('w',true,async tx=>{await tx.saveModel({definition,revision:1,status:'published',digest:live.digest});await tx.setActiveModel(live);});
 return {...f,live};
}
const create=(overrides:Record<string,unknown>={})=>({objectId:'d1',values:{name:'设备一',amount:2,enabled:false},expectedRevision:0,operationId:'op_create',...overrides});

test('create and update write through the kernel, return its receipt and read the record back',async()=>{
 const f=await seeded();
 const created=await f.service.write(identity,'device',create());
 assert.equal(created.state,'committed');assert.equal(created.receipt.revision,1);assert.equal(created.replayed,false);
 assert.deepEqual(created.model,f.live);assert.equal(created.record.objectId,'d1');assert.equal(created.record.revision,1);assert.equal(created.record.values.name,'设备一');
 assert.equal((await f.service.read(identity,'device','d1'))?.values.amount,2);
 const updated=await f.service.write(identity,'device',{objectId:'d1',values:{name:'设备二'},expectedRevision:1,operationId:'op_update'});
 assert.equal(updated.receipt.revision,2);assert.deepEqual(updated.record.values,{name:'设备二'});
 assert.equal((await f.service.read(identity,'device','d1'))?.revision,2);
});

test('operation replay returns the original receipt without a second revision',async()=>{
 const f=await seeded(),first=await f.service.write(identity,'device',create());
 const replay=await f.service.write(identity,'device',create());
 assert.equal(replay.replayed,true);assert.deepEqual(replay.receipt,first.receipt);assert.equal(replay.record.revision,1);
 const history=await f.service.history(identity,'device','d1',20);assert.deepEqual(history.revisions.map(item=>item.revision),[1]);
 await assert.rejects(f.service.write(identity,'device',create({values:{name:'不同值'}})),{status:409,code:'OPERATION_CONFLICT'});
 assert.deepEqual((await f.service.read(identity,'device','d1'))?.values.name,'设备一');
});

test('stale expected revisions and a second operation id conflict instead of overwriting',async()=>{
 const f=await seeded();await f.service.write(identity,'device',create());
 await assert.rejects(f.service.write(identity,'device',create({operationId:'op_duplicate_create'})),{status:409,code:'REVISION_CONFLICT'});
 await assert.rejects(f.service.write(identity,'device',{objectId:'d1',values:{name:'旧值'},expectedRevision:0,operationId:'op_stale'}),{status:409,code:'REVISION_CONFLICT'});
 assert.equal((await f.service.read(identity,'device','d1'))?.revision,1);
});

test('undeclared, missing, mistyped and malformed fields are refused before any revision',async()=>{
 const f=await seeded(),cases:[any,string][]=[
  [create({values:{name:'x',unknown:1}}),'UNKNOWN_PROPERTY'],
  [create({values:{amount:1}}),'REQUIRED_PROPERTY'],
  [create({values:{name:1}}),'PROPERTY_TYPE'],
  [create({values:{name:'x',enabled:'yes'}}),'PROPERTY_TYPE'],
  [create({values:[]}),'INVALID_PLATFORM_RECORD'],
  [create({extra:true}),'INVALID_PLATFORM_RECORD'],
  [create({expectedRevision:-1}),'INVALID_PLATFORM_RECORD'],
  [create({operationId:'op%bad'}),'INVALID_PLATFORM_RECORD'],
 ];
 for(const [input,code]of cases)await assert.rejects(f.service.write(identity,'device',input),{code},JSON.stringify(input).slice(0,120));
 await assert.rejects(f.service.read(identity,'device','d1'),{status:404,code:'PLATFORM_RECORD_NOT_FOUND'});
});

test('the active model must declare the type, and two active models make the target ambiguous',async()=>{
 const f=fixture();
 await assert.rejects(f.service.write(identity,'device',create()),{status:404,code:'PLATFORM_OBJECT_TYPE_NOT_FOUND'});
 const store=memoryStore(),authority=f.authority;
 const second:ModelDefinition={...definition,modelId:'m2'};
 await store.transaction('w',true,async tx=>{
  for(const value of [definition,second]){const live=ref(value);await tx.saveModel({definition:value,revision:1,status:'published',digest:live.digest});await tx.setActiveModel(live);}
 });
 const service=new PlatformRecordService({ontologyKernel:{provider:'neo4j'}} as RuntimeConfig,authority,()=>store);
 await assert.rejects(service.write(identity,'device',create()),{status:409,code:'PLATFORM_OBJECT_TYPE_AMBIGUOUS'});
});

test('a replay still resolves the original revision after the active model moves on',async()=>{
 const f=await seeded();const first=await f.service.write(identity,'device',create());
 const next:ModelDefinition={modelId:'m',version:'2',objectTypes:[{id:'device',properties:[{id:'name',kind:'string',required:true},{id:'amount',kind:'number',required:false},{id:'enabled',kind:'boolean',required:false}]}],relationTypes:[]};
 const nextRef=ref(next);
 await f.store.transaction('w',true,async tx=>{await tx.saveModel({definition:next,revision:2,status:'published',digest:nextRef.digest});await tx.setActiveModel(nextRef);});
 const replay=await f.service.write(identity,'device',create());
 assert.equal(replay.replayed,true);assert.deepEqual(replay.receipt,first.receipt);assert.deepEqual(replay.model,f.live);
 const moved=await f.service.write(identity,'device',{objectId:'d2',values:{name:'新模型设备'},expectedRevision:0,operationId:'op_new_model'});
 assert.deepEqual(moved.model,nextRef);assert.equal(moved.receipt.revision,1);
});

test('field-level write authorization denies the whole record and leaves no marker',async()=>{
 const f=await seeded(async request=>{if(request.action==='object:write'&&request.field==='amount')throw new KernelError('FORBIDDEN','denied');return {revision:'1'};});
 await assert.rejects(f.service.write(identity,'device',create()),{status:403,code:'FORBIDDEN'});
 assert.equal((await f.service.history(identity,'device','d1',20).catch(error=>error))?.status,404);
});

test('history is newest-first, bounded and explicit when the store cannot browse it',async()=>{
 const f=await seeded();
 for(const [revision,operationId]of [[0,'op_1'],[1,'op_2'],[2,'op_3']] as const)await f.service.write(identity,'device',{objectId:'d1',values:{name:'v'+(revision+1)},expectedRevision:revision,operationId});
 const all=await f.service.history(identity,'device','d1',20);
 assert.deepEqual(all.revisions.map(item=>item.revision),[3,2,1]);assert.deepEqual(all.revisions.map(item=>item.values.name),['v3','v2','v1']);assert.equal(all.truncated,false);
 const bounded=await f.service.history(identity,'device','d1',2);assert.equal(bounded.revisions.length,2);assert.equal(bounded.truncated,true);
 const limited=memoryStore(),wrapped:KernelStore={transaction:(workspaceId,write,callback)=>limited.transaction(workspaceId,write,tx=>{const {objectRevisionIds:_,...rest}=tx;return callback(rest as KernelTransaction);})};
 await limited.transaction('w',true,async tx=>{const live=ref();await tx.saveModel({definition,revision:1,status:'published',digest:live.digest});await tx.setActiveModel(live);});
 const service=new PlatformRecordService({ontologyKernel:{provider:'neo4j'}} as RuntimeConfig,f.authority,()=>wrapped);
 await service.write(identity,'device',create());
 await assert.rejects(service.history(identity,'device','d1',20),{status:503,code:'HISTORY_UNAVAILABLE'});
});

test('delete is refused explicitly without touching the object or its revisions',async()=>{
 const f=await seeded();await f.service.write(identity,'device',create());
 await assert.rejects(f.service.remove(identity,'device','d1'),{status:501,code:'PLATFORM_RECORD_DELETE_UNSUPPORTED'});
 assert.equal((await f.service.read(identity,'device','d1'))?.revision,1);
});

test('read and history are type-scoped and missing records are 404',async()=>{
 const f=await seeded();await f.service.write(identity,'device',create());
 await assert.rejects(f.service.read(identity,'device','missing'),{status:404,code:'PLATFORM_RECORD_NOT_FOUND'});
 await assert.rejects(f.service.read(identity,'other','d1'),{status:404,code:'PLATFORM_RECORD_NOT_FOUND'});
 await assert.rejects(f.service.history(identity,'other','d1',20),{status:404,code:'PLATFORM_RECORD_NOT_FOUND'});
});
