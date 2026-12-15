import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicModelWriteRejection} from '../src/ontology-kernel/public-model-guard.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import type {ModelDefinition,ModelRecord} from '../src/ontology-kernel/contracts.ts';

const typeModel=(id='ot-type-0001',objectId=id):ModelDefinition=>({modelId:id,version:'1.0',objectTypes:[{id:objectId,name:'类型',properties:[]}],relationTypes:[]});
const legacyLibrary:ModelDefinition={modelId:'legacy-library',version:'1.0',objectTypes:[{id:'product',properties:[]},{id:'equipment',properties:[]}],relationTypes:[]};

test('a canonical type model cannot be saved as a single foreign or renamed object shape',()=>{
 const prior=typeModel();
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:{...typeModel(),version:'1.1'}},prior),null);
 assert.deepEqual(publicModelWriteRejection({kind:'saveModel',payload:typeModel('ot-type-0001','object-deadbeef')},prior),{code:'TYPE_MODEL_IDENTITY_LOCKED'});
 assert.deepEqual(publicModelWriteRejection({kind:'saveModel',payload:legacyLibrary},prior),{code:'TYPE_MODEL_IDENTITY_LOCKED'});
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:typeModel('ot-type-0001','object-deadbeef')}),null,'a brand-new legacy-shaped save is not mistaken for lineage without prior state');
 assert.equal(publicModelWriteRejection({kind:'saveModel',payload:legacyLibrary},legacyLibrary),null,'multi-object legacy libraries keep their existing save path');
});

test('publication keeps the legacy single-object workspace shape and canonical type drafts publishable',()=>{
 assert.equal(publicModelWriteRejection({kind:'publishModel',payload:{modelId:'ot-type-0001',version:'1.1'}},{...typeModel(),version:'1.1'}),null);
 const broken={...typeModel('ot-type-0001','object-x'),version:'1.1'};
 assert.equal(publicModelWriteRejection({kind:'publishModel',payload:{modelId:'ot-type-0001',version:'1.1'}},broken),null,'publication relies on the save-time lineage lock; legacy single-object workspaces remain publishable');
 assert.equal(publicModelWriteRejection({kind:'publishModel',payload:{modelId:'legacy-library',version:'1.0'}},legacyLibrary),null);
});

test('accounts can never save, publish or activate an auto-* internal version through the public command path',()=>{
 for(const kind of ['saveModel','publishModel','activateModel'] as const){
  const payload=kind==='saveModel'?{...typeModel(),version:'auto-1'}:{modelId:'ot-type-0001',version:'auto-kf-ledger'};
  assert.deepEqual(publicModelWriteRejection({kind,payload} as any),{code:'RESERVED_INTERNAL_VERSION'},kind);
 }
 assert.equal(publicModelWriteRejection({kind:'activateModel',payload:{modelId:'ot-type-0001',version:'1.1'}}),null);
 assert.equal(publicModelWriteRejection({kind:'putObject',payload:{version:'auto-1'}} as any),null,'object writes are outside the model-version guard');
});

test('the platform command path enforces the guard before dispatch and still allows canonical save/publish',async()=>{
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
 const canonical=typeModel('ot-guard-0001');
 assert.equal((await command('seed-save','saveModel',canonical)).state,'committed');
 assert.equal((await command('seed-publish','publishModel',{modelId:'ot-guard-0001',version:'1.0'},1)).state,'committed');
 assert.equal((await command('next-save','saveModel',{...canonical,version:'1.1'})).state,'committed');
 const locked=await command('foreign-save','saveModel',typeModel('ot-guard-0001','object-deadbeef'),1);
 assert.deepEqual(locked,{state:'rejected',operationId:'foreign-save',code:'TYPE_MODEL_IDENTITY_LOCKED'});
 const stored=await store.transaction('w',false,(tx:any)=>tx.getModel({modelId:'ot-guard-0001',version:'1.1'}));
 assert.equal(stored.revision,1,'a rejected foreign save never appends a revision');
 assert.deepEqual(stored.definition.objectTypes.map((type:any)=>type.id),['ot-guard-0001']);
 for(const kind of ['saveModel','publishModel','activateModel'] as const){
  const payload=kind==='saveModel'?{...canonical,version:'auto-kf-probe'}:{modelId:'ot-guard-0001',version:'auto-kf-probe'};
  const result=await command('probe-'+kind,kind,payload,0);
  assert.deepEqual(result,{state:'rejected',operationId:'probe-'+kind,code:'RESERVED_INTERNAL_VERSION'},kind);
 }
 assert.equal(await store.transaction('w',false,(tx:any)=>tx.getModel({modelId:'ot-guard-0001',version:'auto-kf-probe'})),null,'public auto-* save leaves no model record');
 const active=await store.transaction('w',false,(tx:any)=>tx.getActiveModel('ot-guard-0001'));
 assert.equal(active.version,'1.0','rejected auto-* publish/activate did not move active');
});
