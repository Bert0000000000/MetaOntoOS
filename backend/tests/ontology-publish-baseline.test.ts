import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {readPublishBase,withPublishBase} from '../src/ontology-kernel/publish-baseline.ts';
import type {KernelStore,ModelDefinition,ModelRecord} from '../src/ontology-kernel/contracts.ts';

const typeDefinition=(version:string):ModelDefinition=>({modelId:'ot-base-0001',version,objectTypes:[{id:'ot-base-0001',name:'基线测试类型',properties:[]}],relationTypes:[]});

function fixture(){
 let state=new Map<string,any>();
 const key=(workspaceId:string,kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
 const store:any={initialize:async()=>{},async transaction(workspaceId:string,write:boolean,callback:(tx:any)=>Promise<any>){
  const pending=structuredClone(state);
  const get=async(kind:string,id:string,revision?:number)=>{const all=pending.get(key(workspaceId,kind,id))??[];return structuredClone(revision===undefined?all.at(-1)??null:all.find((v:any)=>v.revision===revision)??null);};
  const append=async(kind:string,id:string,value:any)=>{const k=key(workspaceId,kind,id);pending.set(k,[...(pending.get(k)??[]),structuredClone(value)]);};
  const tx:any={getModel:(k:any,r?:number)=>get('model',JSON.stringify(k),r),saveModel:(r:ModelRecord)=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
   getActiveModel:async(id:string)=>pending.get(key(workspaceId,'active',id))??null,setActiveModel:async(r:any)=>{pending.set(key(workspaceId,'active',r.modelId),structuredClone(r));},
   getOperation:async(id:string)=>pending.get(key(workspaceId,'operation',id))??null,saveOperation:async(r:any)=>{pending.set(key(workspaceId,'operation',r.operationId),structuredClone(r));}};
  const result=await callback(tx);if(write)state=pending;return result;
 }};
 const lease={workspaceId:'w',principalId:'alice',authorizationRevision:'0',assertUnexpired(){},authorizer:async()=>({revision:'0'})};
 const authority={withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}};
 const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};
 const api=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as any,authority as any,()=>store);
 const kernel=new OntologyKernelService(store,async()=>({revision:'0'}));
 return {api,kernel,store,identity,lease};
}

test('baseline helpers keep exact version/revision/digest and replace an inherited section',()=>{
 const definition={...typeDefinition('1.1'),sections:{source:{working:{objects:[]}},publishBase:{version:'0.9',revision:1,digest:'0'.repeat(64)},other:'kept'}};
 const base={version:'1.0',revision:2,digest:'a'.repeat(64)};
 assert.equal(readPublishBase(definition)?.version,'0.9');
 const next=withPublishBase(definition,base);
 assert.deepEqual(readPublishBase(next),base);
 assert.equal((next.sections as any).other,'kept');
 assert.equal((next.sections as any).source.working.objects.length,0);
 assert.equal(definition.sections.publishBase.version,'0.9','input is not mutated');
 for(const bad of ['x',0,null,{version:'1.0',revision:-1,digest:'a'.repeat(64)},{version:'1.0',revision:2,digest:'not-hex'},{version:'',revision:2,digest:'a'.repeat(64)}])assert.equal(readPublishBase({...typeDefinition('1'),sections:{publishBase:bad}}),undefined);
});

test('a next-version draft records the active baseline at first save, keeps it across edits, and stale drafts cannot move active',async()=>{
 const {api,kernel,store,identity}=fixture();
 const command=(operationId:string,kind:any,payload:any,expectedRevision:number)=>api.command(identity as any,{operationId,kind,payload,expectedRevision} as any);
 const recordOf=async(version:string)=>store.transaction('w',false,(tx:any)=>tx.getModel({modelId:'ot-base-0001',version}));
 const activeOf=()=>store.transaction('w',false,(tx:any)=>tx.getActiveModel('ot-base-0001'));
 // Initial publication has no active baseline; it becomes the active version 1.0 at revision 2.
 assert.equal((await command('save-10','saveModel',typeDefinition('1.0'),0)).state,'committed');
 assert.equal(readPublishBase((await recordOf('1.0')).definition),undefined,'the first publication of a new type has no earlier active baseline');
 assert.equal((await command('publish-10','publishModel',{modelId:'ot-base-0001',version:'1.0'},1)).state,'committed');
 const active10=await activeOf();assert.equal(active10.version,'1.0');
 const published10=await recordOf('1.0');assert.equal(published10.revision,2);
 // Saving draft 1.1 captures active 1.0; a subsequent edit that omits the section from its payload keeps the stored baseline.
 assert.equal((await command('save-11','saveModel',typeDefinition('1.1'),0)).state,'committed');
 assert.deepEqual(readPublishBase((await recordOf('1.1')).definition),{version:'1.0',revision:2,digest:published10.digest});
 assert.equal((await command('edit-11','saveModel',typeDefinition('1.1'),1)).state,'committed');
 assert.deepEqual(readPublishBase((await recordOf('1.1')).definition),{version:'1.0',revision:2,digest:published10.digest},'an edit preserves the original baseline');
 // Draft 1.2 is created from the same active 1.0 and publishes first.
 assert.equal((await command('save-12','saveModel',typeDefinition('1.2'),0)).state,'committed');
 assert.deepEqual(readPublishBase((await recordOf('1.2')).definition),{version:'1.0',revision:2,digest:published10.digest});
 assert.equal((await command('publish-12','publishModel',{modelId:'ot-base-0001',version:'1.2'},1)).state,'committed');
 assert.equal((await activeOf()).version,'1.2');
 // The stale 1.1 draft is refused by both the public wrapper and the kernel transaction guard.
 assert.deepEqual(await command('publish-stale-11','publishModel',{modelId:'ot-base-0001',version:'1.1'},1),{state:'rejected',operationId:'publish-stale-11',code:'PUBLISH_BASE_CONFLICT'});
 assert.equal((await activeOf()).version,'1.2');
 assert.equal((await recordOf('1.1')).status,'draft','stale draft stays a draft after refusal');
 assert.equal((await recordOf('1.1')).revision,2,'refusal does not append a revision');
 const raw=await kernel.execute({principalId:'alice'},{workspaceId:'w',operationId:'raw-stale-11',expectedRevision:2,kind:'publishModel',payload:{modelId:'ot-base-0001',version:'1.1'}} as any);
 assert.deepEqual(raw,{state:'rejected',operationId:'raw-stale-11',code:'PUBLISH_BASE_CONFLICT'});
 assert.equal((await activeOf()).version,'1.2','even a direct kernel publish checks the recorded baseline inside its transaction');
 // A pre-fix canonical draft written without a baseline is not allowed to guess its base.
 assert.equal((await kernel.execute({principalId:'alice'},{workspaceId:'w',operationId:'raw-legacy-13',expectedRevision:0,kind:'saveModel',payload:typeDefinition('1.3')} as any)).state,'committed');
 assert.equal(readPublishBase((await recordOf('1.3')).definition),undefined);
 assert.deepEqual(await command('publish-legacy-13','publishModel',{modelId:'ot-base-0001',version:'1.3'},1),{state:'rejected',operationId:'publish-legacy-13',code:'PUBLISH_BASE_REQUIRED'});
 assert.equal((await activeOf()).version,'1.2');
 assert.equal((await recordOf('1.3')).status,'draft');
});
