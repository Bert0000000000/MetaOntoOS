import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import type {KernelStore,KernelTransaction} from '../src/ontology-kernel/contracts.ts';

function memoryStore():KernelStore&{initialize:()=>Promise<void>;activeOf:(workspaceId:string,modelId:string)=>any}{
 let state=new Map<string,any>();
 return {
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
  activeOf:(workspaceId:string,modelId:string)=>structuredClone(state.get(JSON.stringify([workspaceId,'active',modelId]))??null),
 };
}
const workspace='w';
function authority(){
 const lease={workspaceId:workspace,principalId:'alice',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
 return {withLease:async(_identity:unknown,run:(lease:any)=>Promise<unknown>)=>run(lease),close:async()=>{}};
}
const identity={principalId:'alice'} as never;
const working=(properties:unknown[])=>({objects:[{id:'mat',properties}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]});
const baseProperties=[{id:'name',type:'string'},{id:'safety',type:'number',origin:'platform'}];
const nextProperties=[...baseProperties,{id:'replenishment',type:'string',origin:'platform'}];
const release10={objectId:'mat',version:'1.0',publication:'formal',snapshot:{objects:[{id:'mat',properties:baseProperties}]}};
const release11={objectId:'mat',version:'1.1',publication:'formal',snapshot:{objects:[{id:'mat',properties:nextProperties}]}};
const kinds=(properties:Array<{id:string;type:string;origin?:string}>)=>properties.map(item=>({id:item.id,kind:item.type as never,required:false,...(item.origin?{origin:item.origin}:{})}));
const activeDefinition={modelId:workspace,version:'1',objectTypes:[{id:'mat',properties:kinds(baseProperties)}],relationTypes:[],sections:{releases:[release10],source:{working:working(baseProperties)}}};
const sourceDefinition={modelId:workspace,version:'1.1-source',objectTypes:[{id:'mat',properties:kinds(nextProperties)}],relationTypes:[],sections:{source:{working:working(nextProperties)}}};

async function seeded(guard:{verify:(input:any)=>Promise<any>},consumerGuard?:unknown){
 const store=memoryStore();
 const api=new PlatformKernelService({workspaceId:workspace,ontologyKernel:{provider:'neo4j'}} as never,authority() as never,()=>store as never,undefined,undefined,guard as never,consumerGuard as never);
 await api.command(identity,{operationId:'save',expectedRevision:0,kind:'saveModel',payload:activeDefinition} as never);
 await api.command(identity,{operationId:'pub',expectedRevision:1,kind:'publishModel',payload:{modelId:workspace,version:'1'}} as never);
 await api.command(identity,{operationId:'save-source',expectedRevision:0,kind:'saveModel',payload:sourceDefinition} as never);
 return {store,api};
}
const publish=async(api:any)=>api.command(identity,{operationId:'release',expectedRevision:2,kind:'publishObjectRelease',payload:{modelId:workspace,objectId:'mat',version:'1.1',source:{modelId:workspace,version:'1.1-source',revision:1},release:{objectId:'mat',version:'1.1',snapshot:release11.snapshot}}} as never);

test('a failing release-data guard rolls the active pointer back and reports 409',async()=>{
 const seen:any[]=[];
 const {store,api}=await seeded({verify:async(input:any)=>{seen.push(input);return {ok:false,code:'RELEASE_DATA_UNAVAILABLE',details:{objectId:'mat',previousCount:24,nextCount:0}};}});
 await assert.rejects(publish(api),{code:'RELEASE_DATA_UNAVAILABLE',status:409});
 assert.equal(seen.length,1);
 assert.equal(seen[0].previousActive.version,'1');
 assert.equal(seen[0].nextDefinition.version,'2');
 assert.equal(store.activeOf(workspace,workspace)?.version,'1','active pointer must be rolled back to the previous publication');
});

test('a passing guard keeps the new publication active',async()=>{
 const seen:any[]=[];
 const {store,api}=await seeded({verify:async(input:any)=>{seen.push(input);return {ok:true,checked:[],truncated:false};}});
 const result=await publish(api);
 assert.equal(result.state,'committed');
 assert.equal(seen.length,1);
 assert.equal(store.activeOf(workspace,workspace)?.version,'2','the verified publication stays active');
});

test('a guard that cannot be evaluated also rolls back instead of guessing',async()=>{
 const {store,api}=await seeded({verify:async()=>{throw new Error('probe unavailable');}});
 await assert.rejects(publish(api),{code:'RELEASE_DATA_GUARD_UNAVAILABLE',status:503});
 assert.equal(store.activeOf(workspace,workspace)?.version,'1');
});

test('an object release that would strand a published application is rejected before the active pointer moves',async()=>{
 const seen:any[]=[];
 const consumers={
  withPublicationLock:async(_workspaceId:string,run:()=>Promise<any>)=>run(),
  verify:async(input:any)=>{seen.push(input);return {ok:false,code:'PUBLISH_APPLICATION_IN_USE',message:'发布后将使已发布应用「物料巡检」无法继续使用。',blocking:[{id:'app-1',name:'物料巡检'}]};},
 };
 const {store,api}=await seeded({verify:async()=>({ok:true,checked:[],truncated:false})},consumers);
 assert.deepEqual(await publish(api),{state:'rejected',operationId:'release',code:'PUBLISH_APPLICATION_IN_USE'});
 assert.equal(seen.length,1);
 assert.equal(seen[0].previousDefinition.version,'1');
 assert.equal(seen[0].nextDefinition.version,'2');
 assert.equal(store.activeOf(workspace,workspace)?.version,'1','the rejected object release never changes the active publication');
});
