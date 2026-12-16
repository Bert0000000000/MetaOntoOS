import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import type {KernelStore,KernelTransaction} from '../src/ontology-kernel/contracts.ts';

const workspace='w';
function memoryStore(){
 let state=new Map<string,any>();
 const store:KernelStore&{initialize:()=>Promise<void>;activeOf:(workspaceId:string,modelId:string)=>any}={
  initialize:async()=>{},
  async transaction(workspaceId,_write,callback){
   const pending=structuredClone(state),key=(kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
   const get=async(kind:string,id:string,revision?:number)=>{const all=pending.get(key(kind,id))??[];return structuredClone(revision===undefined?all.at(-1)??null:all.find((v:any)=>v.revision===revision)??null);};
   const append=async(kind:string,id:string,value:any)=>{const k=key(kind,id);pending.set(k,[...(pending.get(k)??[]),structuredClone(value)]);};
   const tx:KernelTransaction={getModel:(k,r)=>get('model',JSON.stringify(k),r),saveModel:r=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
    getActiveModel:async id=>pending.get(key('active',id))??null,setActiveModel:async r=>{pending.set(key('active',r.modelId),structuredClone(r));},
    getObject:(id,r)=>get('object',id,r),appendObject:r=>append('object',r.objectId,r),getRelation:(id,r)=>get('relation',id,r),appendRelation:r=>append('relation',r.relationId,r),
    listRelations:async()=>[],getOperation:async id=>pending.get(key('operation',id))??null,saveOperation:async r=>{pending.set(key('operation',r.operationId),structuredClone(r));}};
   const result=await callback(tx);state=pending;return result;
  },
  activeOf:(workspaceId,modelId)=>structuredClone(state.get(JSON.stringify([workspaceId,'active',modelId]))??null),
 };
 return store;
}
function authority(){
 const lease={workspaceId:workspace,principalId:'alice',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
 return {withLease:async(_identity:unknown,run:(lease:any)=>Promise<unknown>)=>run(lease),close:async()=>{}};
}
const identity={principalId:'alice'} as never;
const working=(properties:unknown[])=>({objects:[{id:'mat',properties,key:'mat',name:'物料'}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]});
const properties=[{id:'name',type:'string'},{id:'safety',type:'number',origin:'platform'}];
const definition=(version:string)=>({modelId:workspace,version,objectTypes:[{id:'mat',properties:properties.map(item=>({id:item.id,kind:item.type as never,required:false,...(item.origin?{origin:item.origin}:{})}))}],relationTypes:[],sections:{source:{working:working(properties)}}});
type GuardState={mode:'allow'|'block'|'mapping'|'throw'|'unavailable';events:string[];inputs:any[];beforeLock?:(call:number)=>Promise<void>};
function fixture(){
 const store=memoryStore(),state:GuardState={mode:'allow',events:[],inputs:[]};
 let lockCalls=0;
  const guard={
  withPublicationLock:async(_workspaceId:string,run:()=>Promise<any>)=>{state.events.push('lock:start');const call=++lockCalls;try{if(state.beforeLock)await state.beforeLock(call);return await run();}finally{state.events.push('lock:end');}},
  verify:async(input:any)=>{
   state.events.push('verify');state.inputs.push(input);
    if(state.mode==='throw')throw new Error('probe exploded');
    if(state.mode==='block')return {ok:false,code:'PUBLISH_APPLICATION_IN_USE',message:'发布后将使已发布应用「订单复核」无法继续使用。',blocking:[{id:'app-1',name:'订单复核'}]};
    if(state.mode==='mapping')return {ok:false,code:'PUBLISH_MAPPING_RUN_IN_USE',message:'发布后将使 1 条待应用的映射运行无法继续使用。请先应用这些映射运行，再发布该版本。',blocking:[{id:'run-1',name:'order · dataset-1'}]};
   if(state.mode==='unavailable')return {ok:false,code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE',message:'无法核对已发布应用的兼容性，本次发布已拒绝，请稍后重试。'};
   return {ok:true,checked:1};
  },
  close:async()=>{state.events.push('close');},
 };
 const api=new PlatformKernelService({workspaceId:workspace,ontologyKernel:{provider:'neo4j'}} as never,authority() as never,()=>store as never,undefined,undefined,undefined,guard as never);
 const command=(operationId:string,kind:any,payload:any,expectedRevision:number)=>api.command(identity,{operationId,kind,payload,expectedRevision} as never);
 const recordOf=(version:string)=>store.transaction(workspace,false,tx=>tx.getModel({modelId:workspace,version}));
  return {store,state,api,command,recordOf,resetLockCalls:()=>{lockCalls=0;}};
}
async function seeded(){
 const rig=fixture();
 assert.equal((await rig.command('save-10','saveModel',definition('1.0'),0)).state,'committed');
 assert.equal((await rig.command('publish-10','publishModel',{modelId:workspace,version:'1.0'},1)).state,'committed');
 assert.equal((await rig.command('save-11','saveModel',definition('1.1'),0)).state,'committed');
 return rig;
}

test('publishModel is blocked before commit, keeps its draft and active pointer, then succeeds after consumers are repaired',async()=>{
 const {store,state,command,recordOf}=await seeded();
 assert.deepEqual(state.events,['lock:start','lock:end'],'saveModel is not serialized under the publication lock; the initial activation has no previous consumers to verify');
 assert.equal(state.inputs.length,0);
 state.events.length=0;state.mode='block';
 const blocked=await command('publish-11-blocked','publishModel',{modelId:workspace,version:'1.1'},1);
 assert.deepEqual(blocked,{state:'rejected',operationId:'publish-11-blocked',code:'PUBLISH_APPLICATION_IN_USE'});
 assert.deepEqual(state.events,['lock:start','verify','lock:end']);
 assert.equal(state.inputs[0].previousDefinition.version,'1.0');
 assert.equal(state.inputs[0].nextDefinition.version,'1.1');
 assert.equal(state.inputs[0].modelId,workspace);
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.0');
 assert.equal((await recordOf('1.1'))?.status,'draft');
 state.mode='allow';
 assert.equal((await command('publish-11-retry','publishModel',{modelId:workspace,version:'1.1'},1)).state,'committed');
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.1');
 assert.equal((await recordOf('1.1'))?.status,'published');
});

test('a throwing compatibility check fails closed as rejected without publishing the draft',async()=>{
 const {store,state,command}=await seeded();
 state.mode='throw';const original=console.error;console.error=()=>{};
 try{
  const result=await command('publish-11-probe-down','publishModel',{modelId:workspace,version:'1.1'},1);
  assert.deepEqual(result,{state:'rejected',operationId:'publish-11-probe-down',code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'});
  assert.equal(store.activeOf(workspace,workspace)?.version,'1.0');
 }finally{console.error=original;}
});

test('activateModel rollback in front of a live published app is refused and leaves the active version unchanged',async()=>{
 const {store,state,command}=await seeded();
 assert.equal((await command('publish-11','publishModel',{modelId:workspace,version:'1.1'},1)).state,'committed');
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.1');
 state.events.length=0;state.inputs.length=0;state.mode='block';
 const rollback=await command('rollback-to-10','activateModel',{modelId:workspace,version:'1.0'},2);
 assert.deepEqual(rollback,{state:'rejected',operationId:'rollback-to-10',code:'PUBLISH_APPLICATION_IN_USE'});
 assert.deepEqual(state.events,['lock:start','verify','lock:end']);
 assert.equal(state.inputs[0].previousDefinition.version,'1.1');
 assert.equal(state.inputs[0].nextDefinition.version,'1.0');
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.1');
 state.mode='allow';
 assert.equal((await command('rollback-to-10-retry','activateModel',{modelId:workspace,version:'1.0'},2)).state,'committed');
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.0');
});

test('the direct publishModelVersion endpoint enforces the same compatibility guard',async()=>{
 const {store,state,api}=await seeded();
 state.mode='unavailable';const original=console.error;console.error=()=>{};
 try{
  await assert.rejects(api.publishModelVersion(identity,workspace,'1.1'),{status:503,code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'});
  assert.equal(store.activeOf(workspace,workspace)?.version,'1.0');
  assert.equal((await store.transaction(workspace,false,tx=>tx.getModel({modelId:workspace,version:'1.1'})))?.status,'draft');
  state.mode='throw';
  await assert.rejects(api.publishModelVersion(identity,workspace,'1.1'),{status:503,code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'});
  assert.equal(store.activeOf(workspace,workspace)?.version,'1.0');
 }finally{console.error=original;}
 state.mode='allow';
 const result=await api.publishModelVersion(identity,workspace,'1.1');
 assert.equal(result.published,true);assert.equal(result.already,false);
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.1');
  assert.equal((await api.publishModelVersion(identity,workspace,'1.1')).already,true);
});

test('a ready mapping run blocks both direct publish and activation with a 409 conflict before commit',async()=>{
 const {store,state,api,command}=await seeded();
 state.mode='mapping';
 await assert.rejects(api.publishModelVersion(identity,workspace,'1.1'),{status:409,code:'PUBLISH_MAPPING_RUN_IN_USE'});
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.0');
 assert.equal((await store.transaction(workspace,false,tx=>tx.getModel({modelId:workspace,version:'1.1'})))?.status,'draft');
 const refused=await command('publish-11-mapping-waiting','publishModel',{modelId:workspace,version:'1.1'},1);
 assert.deepEqual(refused,{state:'rejected',operationId:'publish-11-mapping-waiting',code:'PUBLISH_MAPPING_RUN_IN_USE'});
 state.mode='allow';
 assert.equal((await api.publishModelVersion(identity,workspace,'1.1')).already,false);
 state.mode='mapping';
 const rollback=await command('rollback-mapping-waiting','activateModel',{modelId:workspace,version:'1.0'},2);
 assert.deepEqual(rollback,{state:'rejected',operationId:'rollback-mapping-waiting',code:'PUBLISH_MAPPING_RUN_IN_USE'});
 assert.equal(store.activeOf(workspace,workspace)?.version,'1.1');
});

test('a direct publisher that waited behind another publisher reports the already-published result',async()=>{
 const {state,api,resetLockCalls}=await seeded();
 resetLockCalls();
 let release=()=>{};
 const gate=new Promise<void>(resolve=>{release=()=>resolve();});
 let firstQueued!:()=>void;const queued=new Promise<void>(resolve=>{firstQueued=resolve;});
 state.beforeLock=async call=>{if(call===1){firstQueued();await gate;}};
 const waiting=api.publishModelVersion(identity,workspace,'1.1');
 await queued;
 const first=await api.publishModelVersion(identity,workspace,'1.1');
 assert.equal(first.already,false);
 release();
 const late=await waiting;
 assert.equal(late.published,true);assert.equal(late.already,true);
 assert.equal(late.revision,first.revision);assert.equal(late.digest,first.digest);
 assert.equal(state.inputs.length,1,'the waiting request must not repeat verification or publishing');
});
