import test from 'node:test';
import assert from 'node:assert/strict';
import type {RuntimeConfig} from '../src/config.ts';
import type {ModelDefinition,ModelRecord,ModelRef} from '../src/ontology-kernel/contracts.ts';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import {OntologyModelReader} from '../src/ontology-kernel/model-reader.ts';

const workspaceId='local-ontology';
const modelId=workspaceId,version='22',digest='a'.repeat(64);
const workbenchSource={schemaVersion:2,working:{objects:[{id:'orders',name:'订单',key:'orders',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
const definition:ModelDefinition={modelId,version,objectTypes:[{id:'orders',properties:[]}],relationTypes:[],sections:{source:workbenchSource,snapshot:{revision:23,updatedAt:'2026-11-05T00:00:00.000Z'}}};
const publishedRecord:ModelRecord={definition,revision:23,status:'published',digest};
const activeRef:ModelRef={modelId,version,digest};
const config={ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:1',username:'u',password:'p',namespace:'metaontoos_test'},workspaceId} as unknown as RuntimeConfig;

function harness(overrides:{active?:ModelRef|null;record?:ModelRecord|null;configured?:boolean;denied?:boolean}={}){
 let closes=0;const checks:Array<Record<string,unknown>>=[],writes:boolean[]=[];
 const active=Object.hasOwn(overrides,'active')?overrides.active??null:activeRef;
 const record=Object.hasOwn(overrides,'record')?overrides.record??null:publishedRecord;
 const authority={withLease:async(_identity:unknown,run:(lease:unknown)=>Promise<unknown>)=>run({workspaceId,principalId:'person-a',authorizationRevision:'3',authorizer:async(request:Record<string,unknown>)=>{checks.push(request);if(overrides.denied)throw new KernelError('FORBIDDEN','Permission denied');return {revision:'3'};},assertUnexpired:()=>{}}),close:async()=>{closes++;}};
 const store={initialize:async()=>{},transaction:async(_workspace:string,write:boolean,callback:(tx:unknown)=>Promise<unknown>)=>{writes.push(write);return callback({getActiveModel:async(id:string)=>(id===modelId?active:null),getModel:async(key:{modelId:string;version:string})=>(record&&key.modelId===modelId?record:null)});}};
 const reader=new OntologyModelReader(overrides.configured===false?({...config,ontologyKernel:undefined} as unknown as RuntimeConfig):config,authority as never,()=>store as never);
 return {reader,checks,writes,closes:()=>closes};
}
const identity={id:'account-a',principalId:'person-a',email:'a@example.test',label:'A',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:1,sessionId:'session-a'};
const error=(run:()=>Promise<unknown>)=>run().then(()=>({code:null,status:null}),reason=>({code:reason?.code,status:reason?.status}));

test('reads the active published model, checks model:read and restores the workbench model',async()=>{
 const h=harness(),result=await h.reader.readActiveWorkbenchModel(identity as never,modelId);
 assert.equal(result.revision,23);
 assert.deepEqual(result.modelRef,activeRef);
 assert.equal(result.updatedAt,'2026-11-05T00:00:00.000Z');
 assert.deepEqual(result.model.working.objects.map(object=>object.id),['orders']);
 assert.deepEqual(h.writes,[false]);
 assert.deepEqual(h.checks,[{workspaceId,principalId:'person-a',action:'model:read',resourceId:modelId}]);
 await h.reader.close?.();assert.equal(h.closes(),1);
});
test('reads one immutable published model version for legacy application pins',async()=>{
 const h=harness({active:null}),result=await h.reader.readWorkbenchModel(identity as never,modelId,version);
 assert.equal(result.revision,23);
 assert.deepEqual(result.modelRef,{modelId,version,digest});
 assert.equal(result.updatedAt,'2026-11-05T00:00:00.000Z');
 assert.deepEqual(result.model.working.objects.map(object=>object.id),['orders']);
 assert.deepEqual(h.writes,[false]);
 assert.deepEqual(h.checks,[{workspaceId,principalId:'person-a',action:'model:read',resourceId:modelId}]);
});
test('historical model reads fail closed on invalid versions, unpublished records, unconfigured or denied access',async()=>{
 assert.deepEqual(await error(()=>harness().reader.readWorkbenchModel(identity as never,modelId,'bad version!')),{code:'INVALID_MODEL_VERSION',status:422});
 assert.deepEqual(await error(()=>harness({record:{...publishedRecord,status:'draft'}}).reader.readWorkbenchModel(identity as never,modelId,version)),{code:'MODEL_NOT_PUBLISHED',status:409});
 assert.deepEqual(await error(()=>harness({configured:false}).reader.readWorkbenchModel(identity as never,modelId,version)),{code:'SEMANTIC_UNCONFIGURED',status:503});
 assert.deepEqual(await error(()=>harness({denied:true}).reader.readWorkbenchModel(identity as never,modelId,version)),{code:'FORBIDDEN',status:undefined});
});
test('missing active pointer, unpublished target and digest drift are explicit failures',async()=>{
 assert.deepEqual(await error(()=>harness({active:null}).reader.readActiveWorkbenchModel(identity as never,modelId)),{code:'MODEL_NOT_ACTIVE',status:404});
 assert.deepEqual(await error(()=>harness({record:{...publishedRecord,status:'draft'}}).reader.readActiveWorkbenchModel(identity as never,modelId)),{code:'MODEL_NOT_PUBLISHED',status:409});
 assert.deepEqual(await error(()=>harness({record:{...publishedRecord,digest:'b'.repeat(64)}}).reader.readActiveWorkbenchModel(identity as never,modelId)),{code:'MODEL_ACTIVE_MISMATCH',status:409});
 assert.deepEqual(await error(()=>harness({record:null}).reader.readActiveWorkbenchModel(identity as never,modelId)),{code:'MODEL_NOT_FOUND',status:404});
});
test('a kernel-native definition without sections is synthesized instead of failing the consumer',async()=>{
 const kernelNative:ModelDefinition={modelId,version,objectTypes:[{id:'orders',name:'订单',properties:[{id:'id',kind:'string',required:true}]}],relationTypes:[]};
 const result=await harness({record:{...publishedRecord,definition:kernelNative}}).reader.readActiveWorkbenchModel(identity as never,modelId);
 assert.deepEqual(result.model.working.objects.map(object=>object.id),['orders']);
 assert.deepEqual(result.model.working.actions,[]);
 assert.equal(result.updatedAt,undefined);
});
test('unconfigured kernel and denied model reads never fall back to PostgreSQL',async()=>{
 assert.deepEqual(await error(()=>harness({configured:false}).reader.readActiveWorkbenchModel(identity as never,modelId)),{code:'SEMANTIC_UNCONFIGURED',status:503});
 assert.deepEqual(await error(()=>harness({denied:true}).reader.readActiveWorkbenchModel(identity as never,modelId)),{code:'FORBIDDEN',status:undefined});
 assert.deepEqual(await error(()=>harness().reader.readActiveWorkbenchModel(identity as never,'..')),{code:'INVALID_MODEL_ID',status:422});
});
