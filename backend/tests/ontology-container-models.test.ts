import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateModel} from '../src/ontology-kernel/validation.ts';
import {publicModelWriteRejection} from '../src/ontology-kernel/public-model-guard.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import type {ModelDefinition,ModelRecord,PropertyDefinition} from '../src/ontology-kernel/contracts.ts';

/**
 * Regression for the platform "ontology container" (本体容器): a versioned model in the reserved
 * `ontology-*` namespace owns a set of object types (独立 id, e.g. `obj-*`), relation types and
 * actions. It is edited from a one-object draft into a multi-object definition, saved again and
 * published. ADR 0024 canonical single-type models (modelId === sole objectType.id, no prefix)
 * keep their identity lock; section-based actions must still target object types in the container.
 */

const prop=(id:string,kind:'string'|'number'='string'):PropertyDefinition=>({id,kind,required:false});
const equipment=()=>({id:'obj-equipment',name:'设备',properties:[prop('prop-code'),prop('prop-name')]});
const workOrder=()=>({id:'obj-work-order',name:'工单',properties:[prop('prop-title')]});
const relation=()=>({id:'rel-equipment-work-order',name:'设备关联工单',roles:[
 {id:'role-equipment',objectTypeIds:['obj-equipment'],min:0,max:1},
 {id:'role-work-order',objectTypeIds:['obj-work-order'],min:0,max:1},
]});
const actions=()=>[
 {id:'act-inspect',objectId:'obj-equipment',parameters:[{name:'code',type:'string',required:false,propertyId:'prop-code'}]},
 {id:'act-dispatch',objectId:'obj-work-order',parameters:[{name:'title',type:'string',required:true,propertyId:'prop-title'}]},
];
const containerDraft=(modelId='ontology-equipment-ops'):ModelDefinition=>({modelId,version:'1.0',objectTypes:[equipment()],relationTypes:[]});
const containerModel=(modelId='ontology-equipment-ops',version='1.0'):ModelDefinition=>({modelId,version,objectTypes:[equipment(),workOrder()],relationTypes:[relation()],sections:{source:{working:{actions:actions()}}}});
const canonical=(modelId='ot-guard-0001',objectId=modelId):ModelDefinition=>({modelId,version:'1.0',objectTypes:[{id:objectId,name:'类型',properties:[]}],relationTypes:[]});
type Working={actions:Array<Record<string,unknown>>};
const workingOf=(model:ModelDefinition):Working=>(model.sections as {source:{working:Working}}).source.working;

/** Same in-memory store double as ontology-lifecycle-public-guard.test.ts: real service + guard + kernel. */
const kernelHarness=()=>{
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
 const command=(operationId:string,kind:any,payload:any,expectedRevision=0)=>api.command(identity as any,{operationId,kind,payload,expectedRevision} as any);
 return {store,command};
};

test('an ontology-* container grows from a single-object draft to a multi-object model that validates for save and publication',()=>{
 const draft=containerDraft();
 assert.deepEqual(draft.objectTypes.map(type=>type.id),['obj-equipment'],'the draft starts with one independent object type');
 assert.notEqual(draft.objectTypes[0]!.id,draft.modelId,'containers never reuse the model id as an object type id');
 assert.doesNotThrow(()=>validateModel(draft,false));
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:containerModel()},draft),null);
 const expanded=containerModel();
 assert.deepEqual(expanded.objectTypes.map(type=>type.id),['obj-equipment','obj-work-order']);
 assert.doesNotThrow(()=>validateModel(expanded,false));
 assert.doesNotThrow(()=>validateModel(expanded,true));
 assert.equal(publicModelWriteRejection({kind:'publishModel',payload:{modelId:expanded.modelId,version:expanded.version}},expanded),null);
});

test('ontology-* models are containers rather than canonical type identities, including same-id legacy draft shapes',()=>{
 const modelId='ontology-ops';
 // Shape that used to be blocked: a one-object draft whose type id matched the model id, expanded
 // to multiple objects. The reserved prefix makes it a container for every revision.
 const prior:ModelDefinition={modelId,version:'1.0',objectTypes:[{id:modelId,name:'运维对象',properties:[prop('prop-code')]}],relationTypes:[]};
 const expanded:ModelDefinition={modelId,version:'1.0',objectTypes:[{id:modelId,name:'运维对象',properties:[prop('prop-code')]},workOrder()],relationTypes:[],
  sections:{source:{working:{actions:[{id:'act-ops',objectId:modelId,parameters:[{name:'code',type:'string',required:false,propertyId:'prop-code'}]},{id:'act-order',objectId:'obj-work-order',parameters:[]}]}}}};
 assert.doesNotThrow(()=>validateModel(prior,false));
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:expanded},prior),null,'an ontology-* container is never locked as a canonical single type model');
 assert.doesNotThrow(()=>validateModel(expanded,false));
 assert.doesNotThrow(()=>validateModel(expanded,true));
 const openRole:ModelDefinition={...structuredClone(expanded),relationTypes:[{id:'rel-open',roles:[{id:'role-ops',objectTypeIds:[modelId],min:0,max:1},{id:'role-external',objectTypeIds:['obj-supplier'],min:0,max:1}]}]};
 assert.doesNotThrow(()=>validateModel(openRole,false),'a draft keeps roles that are not yet satisfied');
 assert.throws(()=>validateModel(openRole,true),{code:'UNKNOWN_OBJECT_TYPE'},'publication closes relation roles over the container object types');
});

test('ordinary canonical single-type models keep their identity lock and stay single-object',()=>{
 const prior=canonical();
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:{...canonical(),version:'1.1'}},prior),null,'a canonical type model can still be saved as its own next version');
 assert.deepEqual(publicModelWriteRejection({kind:'saveModel',payload:canonical('ot-guard-0001','obj-deadbeef')},prior),{code:'TYPE_MODEL_IDENTITY_LOCKED'},'the sole object type id cannot be replaced');
 const multiSameId:ModelDefinition={modelId:'ot-guard-0001',version:'1.0',objectTypes:[{id:'ot-guard-0001',name:'类型',properties:[]},workOrder()],relationTypes:[]};
 assert.deepEqual(publicModelWriteRejection({kind:'saveModel',payload:multiSameId},prior),{code:'TYPE_MODEL_IDENTITY_LOCKED'},'a canonical type model cannot grow into a multi-object definition');
 assert.throws(()=>validateModel(multiSameId,false),{code:'TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES'},'a brand-new non-ontology model named after one of its types is still rejected');
 assert.throws(()=>validateModel(multiSameId,true),{code:'TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES'});
 const renamed:ModelDefinition={modelId:'ontology-renamed',version:'1.0',objectTypes:[{id:'ot-guard-0001',name:'类型',properties:[]},workOrder()],relationTypes:[]};
 assert.deepEqual(publicModelWriteRejection({kind:'saveModel',payload:renamed},prior),{code:'TYPE_MODEL_IDENTITY_LOCKED'},'a canonical lineage cannot be renamed into a container');
 const legacy:ModelDefinition={modelId:'legacy-library',version:'1.0',objectTypes:[{id:'product',properties:[]},{id:'equipment',properties:[]}],relationTypes:[]};
 assert.deepEqual(publicModelWriteRejection({kind:'saveModel',payload:legacy},prior),{code:'TYPE_MODEL_IDENTITY_LOCKED'});
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:legacy},legacy),null,'legacy library models keep their save path');
 assert.doesNotThrow(()=>validateModel(legacy,true));
});

test('actions.objectId must belong to the container, before and after it grows to multiple objects',()=>{
 const expanded=containerModel();
 assert.doesNotThrow(()=>validateModel(expanded,false));
 assert.doesNotThrow(()=>validateModel(expanded,true));
 const ghost=structuredClone(expanded);
 workingOf(ghost).actions=[{id:'act-ghost',objectId:'obj-supplier',parameters:[]}];
 assert.throws(()=>validateModel(ghost,false),{code:'UNKNOWN_OBJECT_TYPE'});
 assert.throws(()=>validateModel(ghost,true),{code:'UNKNOWN_OBJECT_TYPE'});
 const early=containerDraft();
 early.sections={source:{working:{actions:[{id:'act-dispatch',objectId:'obj-work-order',parameters:[]}]}}};
 assert.throws(()=>validateModel(early,false),{code:'UNKNOWN_OBJECT_TYPE'},'a type that only arrives in a later save is not addressable yet');
 const wrongProperty=structuredClone(expanded);
 workingOf(wrongProperty).actions=[{id:'act-wrong',objectId:'obj-equipment',parameters:[{name:'title',type:'string',required:true,propertyId:'prop-title'}]}];
 assert.throws(()=>validateModel(wrongProperty,true),{code:'UNKNOWN_PROPERTY'},'a parameter property must belong to the action object type, not another member type');
});

test('platform command path: an ontology-* container draft grows, saves, publishes and rejects out-of-container actions',async()=>{
 const {store,command}=kernelHarness();
 const modelId='ontology-equipment-ops';
 assert.equal((await command('container-draft','saveModel',containerDraft(modelId),0)).state,'committed');
 const expanded=containerModel(modelId);
 assert.equal((await command('container-expand','saveModel',expanded,1)).state,'committed');
 const stored:ModelRecord=await store.transaction('w',false,(tx:any)=>tx.getModel({modelId,version:'1.0'}));
 assert.equal(stored.revision,2);
 assert.deepEqual(stored.definition.objectTypes.map(type=>type.id),['obj-equipment','obj-work-order']);
 assert.equal((await command('container-publish','publishModel',{modelId,version:'1.0'},2)).state,'committed');
 assert.equal((await store.transaction('w',false,(tx:any)=>tx.getActiveModel(modelId))).version,'1.0');
 const next=containerModel(modelId,'1.1');
 assert.equal((await command('container-next-save','saveModel',next,0)).state,'committed');
 assert.equal((await command('container-next-publish','publishModel',{modelId,version:'1.1'},1)).state,'committed');
 assert.equal((await store.transaction('w',false,(tx:any)=>tx.getActiveModel(modelId))).version,'1.1','the container next version becomes active');
 assert.equal((await store.transaction('w',false,(tx:any)=>tx.getModel({modelId,version:'1.0'}))).status,'published','an older published container version stays immutable on record');
 const ghost=containerModel(modelId,'1.2');
 workingOf(ghost).actions=[{id:'act-ghost',objectId:'obj-supplier',parameters:[]}];
 assert.deepEqual(await command('container-ghost','saveModel',ghost,0),{state:'rejected',operationId:'container-ghost',code:'UNKNOWN_OBJECT_TYPE'});
 assert.equal(await store.transaction('w',false,(tx:any)=>tx.getModel({modelId,version:'1.2'})),null,'a rejected out-of-container action appends no model record');
});

test('platform command path: a same-id ontology-* draft expands to multiple objects and publishes',async()=>{
 const {store,command}=kernelHarness();
 const modelId='ontology-platform-ops';
 const draft:ModelDefinition={modelId,version:'1.0',objectTypes:[{id:modelId,name:'运维对象',properties:[prop('prop-code')]}],relationTypes:[]};
 const expanded:ModelDefinition={modelId,version:'1.0',objectTypes:[...draft.objectTypes,workOrder()],relationTypes:[],sections:{source:{working:{actions:[{id:'act-ops',objectId:modelId,parameters:[]},{id:'act-order',objectId:'obj-work-order',parameters:[]}]}}}};
 assert.equal((await command('seed-ops','saveModel',draft,0)).state,'committed');
 const saved=await command('expand-ops','saveModel',expanded,1);
 assert.deepEqual(saved,{state:'committed',operationId:'expand-ops',receipt:{kind:'saveModel',entityId:modelId,revision:2}});
 const stored:ModelRecord=await store.transaction('w',false,(tx:any)=>tx.getModel({modelId,version:'1.0'}));
 assert.deepEqual(stored.definition.objectTypes.map(type=>type.id),[modelId,'obj-work-order']);
 assert.equal((await command('publish-ops','publishModel',{modelId,version:'1.0'},2)).state,'committed');
 assert.equal((await store.transaction('w',false,(tx:any)=>tx.getActiveModel(modelId))).version,'1.0');
});

test('platform command path: canonical single-type drafts cannot be rewritten into multi-object or foreign shapes',async()=>{
 const {store,command}=kernelHarness();
 const seed=canonical('ot-guard-0001');
 assert.equal((await command('seed-canonical','saveModel',seed,0)).state,'committed');
 assert.equal((await command('publish-canonical','publishModel',{modelId:'ot-guard-0001',version:'1.0'},1)).state,'committed');
 const next={...canonical('ot-guard-0001'),version:'1.1'};
 assert.equal((await command('next-canonical','saveModel',next,0)).state,'committed');
 const multiSameId:ModelDefinition={...next,objectTypes:[...next.objectTypes,workOrder()]};
 assert.deepEqual(await command('grow-canonical','saveModel',multiSameId,1),{state:'rejected',operationId:'grow-canonical',code:'TYPE_MODEL_IDENTITY_LOCKED'});
 const foreign={...next,objectTypes:[{id:'obj-deadbeef',name:'类型',properties:[]}]};
 assert.deepEqual(await command('rewrite-canonical','saveModel',foreign,1),{state:'rejected',operationId:'rewrite-canonical',code:'TYPE_MODEL_IDENTITY_LOCKED'});
 const stored:ModelRecord=await store.transaction('w',false,(tx:any)=>tx.getModel({modelId:'ot-guard-0001',version:'1.1'}));
 assert.equal(stored.revision,1,'rejected identity rewrites never append a revision');
 assert.deepEqual(stored.definition.objectTypes.map(type=>type.id),['ot-guard-0001']);
 const brandNewMixed:ModelDefinition={modelId:'ot-mixed-0001',version:'1.0',objectTypes:[{id:'ot-mixed-0001',name:'类型',properties:[]},workOrder()],relationTypes:[]};
 assert.deepEqual(await command('seed-mixed','saveModel',brandNewMixed,0),{state:'rejected',operationId:'seed-mixed',code:'TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES'});
 assert.equal(await store.transaction('w',false,(tx:any)=>tx.getModel({modelId:'ot-mixed-0001',version:'1.0'})),null,'a new non-ontology mixed model named after one of its types is never stored');
});
