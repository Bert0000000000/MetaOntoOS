import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {KernelError,type Authorizer,type Command,type KernelStore,type KernelTransaction,type ModelDefinition} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

function memoryStore():KernelStore&{activeOf:(workspaceId:string,modelId:string)=>any}{
  let state=new Map<string,any>();
  return {async transaction(workspaceId,write,callback){
    const pending=structuredClone(state),key=(kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
    const get=async(kind:string,id:string,revision?:number)=>{const all=pending.get(key(kind,id))??[];return structuredClone(revision===undefined?all.at(-1)??null:all.find((v:any)=>v.revision===revision)??null);};
    const append=async(kind:string,id:string,value:any)=>{const k=key(kind,id);pending.set(k,[...(pending.get(k)??[]),structuredClone(value)]);};
    const tx:KernelTransaction={getModel:(k,r)=>get('model',JSON.stringify(k),r),saveModel:r=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
      getActiveModel:async id=>pending.get(key('active',id))??null,setActiveModel:async r=>{pending.set(key('active',r.modelId),structuredClone(r));},
      getObject:(id,r)=>get('object',id,r),appendObject:r=>append('object',r.objectId,r),getRelation:(id,r)=>get('relation',id,r),appendRelation:r=>append('relation',r.relationId,r),
      listRelations:async()=>[],getOperation:async id=>pending.get(key('operation',id))??null,saveOperation:async r=>{pending.set(key('operation',r.operationId),structuredClone(r));}};
    const result=await callback(tx);if(write)state=pending;return result;
  },activeOf:(workspaceId:string,modelId:string)=>structuredClone(state.get(JSON.stringify([workspaceId,'active',modelId]))??null)};
}
const actor={principalId:'alice'},allow:Authorizer=async()=>({revision:'1'});
const command=(operationId:string,kind:Command['kind'],payload:any,expectedRevision=0):Command=>({workspaceId:'w',operationId,kind,payload,expectedRevision} as Command);

function base():ModelDefinition{
  const working={objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]};
  return {modelId:'m',version:'1',
    objectTypes:[{id:'thing',properties:[{id:'name',kind:'string',required:true}]},{id:'other',properties:[]}],relationTypes:[],
    sections:{source:{schemaVersion:2,working,releases:[
      {note:'legacy whole-model publication'},
      {objectId:'other',objectName:'Other',version:'v1.0',publication:'formal',snapshot:{objectId:'other'}},
    ]},snapshot:{revision:2,updatedAt:'2026-11-01T00:00:00.000Z'}}};
}
function draft(source:ModelDefinition,version='2'):ModelDefinition{
  const result=structuredClone(source);result.version=version;
  result.objectTypes.find(type=>type.id==='thing')!.properties.push({id:'code',kind:'string',required:false});
  return result;
}
async function ready(){const store=memoryStore(),service=new OntologyKernelService(store,allow);
  assert.equal((await service.execute(actor,command('save','saveModel',base()))).state,'committed');
  assert.equal((await service.execute(actor,command('publish','publishModel',{modelId:'m',version:'1'},1))).state,'committed');
  return {store,service};
}
function payload(sourceRevision:number,version='1.1'):any{
  return {modelId:'m',objectId:'thing',version,source:{modelId:'m',version:'2',revision:sourceRevision},
    release:{objectId:'thing',objectName:'Thing',version,note:'add code',publication:'formal',snapshot:{objectId:'thing',properties:[{id:'name'},{id:'code'}]}}};
}
test('publishes one object release and composes the next whole-model snapshot',async()=>{
  const {service}=await ready();
  assert.equal((await service.execute(actor,command('draft','saveModel',draft(base()),0))).state,'committed');
  const result=await service.execute(actor,command('release','publishObjectRelease',payload(1),2));
  assert.deepEqual(result,{state:'committed',operationId:'release',receipt:{kind:'publishObjectRelease',entityId:'m',revision:3}});
  const active=await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}});
  assert.equal(active?.revision,3);assert.equal(active?.status,'published');assert.equal(active?.definition.version,'3');
  const sections=active!.definition.sections as any;
  assert.equal(sections.releases.length,3);assert.equal(sections.source.releases.length,3);
  assert.equal(sections.releases[0].note,'legacy whole-model publication');assert.equal(sections.releases[1].objectId,'other');
  assert.deepEqual(sections.releases,sections.source.releases);
  const release=sections.releases.at(-1);
  assert.equal(release.objectId,'thing');assert.equal(release.version,'1.1');assert.equal(release.publication,'formal');assert.equal(release.simulated,false);
  assert.equal(release.publishedBy,'alice');assert.equal(release.snapshotVersion,'3');assert.equal(release.snapshotRevision,3);assert.match(release.snapshotDigest,/^[a-f0-9]{64}$/);
  assert.equal(sections.snapshot.revision,3);assert.equal(sections.source.snapshot,undefined);
  assert.deepEqual(await service.execute(actor,command('release','publishObjectRelease',payload(1),2)),result);
  assert.equal((await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}}))?.revision,3);
});
test('refuses a draft that changes more than the released object',async()=>{
  const {service}=await ready();const changed=draft(base());changed.objectTypes.find(type=>type.id==='other')!.properties.push({id:'extra',kind:'string',required:false});
  assert.equal((await service.execute(actor,command('draft','saveModel',changed,0))).state,'committed');
  assert.deepEqual(await service.execute(actor,command('release','publishObjectRelease',payload(1),2)),{state:'rejected',operationId:'release',code:'OBJECT_SCOPE_VIOLATION'});
});
test('requires a draft source, a real target change and a conflict-free active revision',async()=>{
  const {store,service}=await ready();
  assert.deepEqual(await service.execute(actor,command('published-source','publishObjectRelease',{...payload(2),source:{modelId:'m',version:'1',revision:2}},2)),{state:'rejected',operationId:'published-source',code:'SOURCE_NOT_DRAFT'});
  assert.deepEqual(await service.execute(actor,command('missing-source','publishObjectRelease',{...payload(9),source:{modelId:'m',version:'9',revision:9}},2)),{state:'rejected',operationId:'missing-source',code:'SOURCE_NOT_FOUND'});
  assert.deepEqual(await service.execute(actor,command('stale-active','publishObjectRelease',payload(1),1)),{state:'conflict',operationId:'stale-active',code:'REVISION_CONFLICT',actualRevision:2});
  const unchanged=structuredClone(base());unchanged.version='2';
  assert.equal((await service.execute(actor,command('plain-draft','saveModel',unchanged,0))).state,'committed');
  assert.deepEqual(await service.execute(actor,command('no-change','publishObjectRelease',payload(1),2)),{state:'rejected',operationId:'no-change',code:'NO_OBJECT_CHANGES'});
  assert.equal(store.activeOf('w','m').version,'1');
});
test('rejects duplicate object versions across releases',async()=>{
  const {service}=await ready();
  assert.equal((await service.execute(actor,command('draft','saveModel',draft(base()),0))).state,'committed');
  assert.equal((await service.execute(actor,command('release','publishObjectRelease',payload(1),2))).state,'committed');
  const next=structuredClone((await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}}))!.definition);next.version='4';
  next.objectTypes.find(type=>type.id==='thing')!.properties.push({id:'code2',kind:'string',required:false});
  assert.equal((await service.execute(actor,command('draft-4','saveModel',next,0))).state,'committed');
  const duplicate=payload(1);duplicate.source={modelId:'m',version:'4',revision:1};
  assert.deepEqual(await service.execute(actor,command('duplicate','publishObjectRelease',duplicate,3)),{state:'rejected',operationId:'duplicate',code:'OBJECT_VERSION_EXISTS'});
});
test('rejects forbidden authorization without an operation marker',async()=>{
  const {store,service}=await ready();
  assert.equal((await service.execute(actor,command('draft','saveModel',draft(base()),0))).state,'committed');
  const denied=new OntologyKernelService(store,async request=>{if(request.action==='model:publish')throw new KernelError('FORBIDDEN','Denied');return {revision:'1'};});
  assert.deepEqual(await denied.execute(actor,command('denied','publishObjectRelease',payload(1),2)),{state:'rejected',operationId:'denied',code:'FORBIDDEN'});
  assert.equal(await denied.readOperation(actor,{workspaceId:'w',operationId:'denied'}),null);
  assert.equal((await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'1'}}))?.revision,2);
});
test('canonical release metadata reaches the object projection',async()=>{
  const {service}=await ready();assert.equal((await service.execute(actor,command('draft','saveModel',draft(base()),0))).state,'committed');
  const result=await service.execute(actor,command('release','publishObjectRelease',payload(1),2));
  assert.equal(result.state,'committed');
  const model=await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}});
  const active=model!.definition;
  assert.equal(canonicalDigest(active),model!.digest);
  assert.equal(active.objectTypes.find(type=>type.id==='thing')!.properties.some(property=>property.id==='code'),true);
});

test('requires a source definition with a workbench source section',async()=>{
 const {service}=await ready();const source=draft(base());delete (source as any).sections;
 assert.equal((await service.execute(actor,command('source-draft','saveModel',source,0))).state,'committed');
 assert.deepEqual(await service.execute(actor,command('no-sections','publishObjectRelease',payload(1),2)),{state:'rejected',operationId:'no-sections',code:'SOURCE_SECTIONS_MISSING'});
});