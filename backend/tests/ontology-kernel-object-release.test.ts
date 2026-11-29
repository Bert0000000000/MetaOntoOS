import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {KernelError,type Authorizer,type Command,type KernelStore,type KernelTransaction,type ModelDefinition,type ObjectType,type RelationType} from '../src/ontology-kernel/contracts.ts';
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
function objectType(id:string,property:string):ObjectType{return {id,properties:[{id:property,kind:'string',required:true}]};}
function relationType(id:string,from:string,to:string):RelationType{
  return {id,name:id,from,to,roles:[{id:from,objectTypeIds:[from],min:0,max:1},{id:to,objectTypeIds:[to],min:0,max:1}]};
}
/**
 * Miniature of the field incident: the published authority holds three objects, while the draft
 * head - editing for a while without publishing - changes two of them and adds a fourth.
 */
function layered():ModelDefinition{
  return {modelId:'m',version:'1',
    objectTypes:[objectType('alpha','alpha-name'),objectType('beta','beta-name'),objectType('gamma','gamma-name')],
    relationTypes:[relationType('beta-gamma','beta','gamma')],
    sections:{source:{schemaVersion:2,
      sources:[{id:'src-a',mode:'sync',name:'Source A',entities:[
        {id:'ent-alpha',fields:['a_code','a_name']},{id:'ent-beta',fields:['b_code','b_name']},{id:'ent-delta',fields:['d_code','d_name']},
      ]}],
      working:{
        objects:[
          {id:'alpha',key:'alpha',name:'Alpha',properties:[{id:'alpha-name',kind:'string',required:true}]},
          {id:'beta',key:'beta',name:'Beta',properties:[{id:'beta-name',kind:'string',required:true}]},
          {id:'gamma',key:'gamma',name:'Gamma',properties:[{id:'gamma-name',kind:'string',required:true}]},
        ],
        relations:[{id:'beta-gamma',from:'beta',to:'gamma',name:'Beta involves gamma'}],
        actions:[{id:'maintain-alpha',objectId:'alpha',name:'Maintain alpha',parameters:[{name:'name',type:'string',required:true,propertyId:'alpha-name'}]}],
        flows:[],
        bindings:[
          {id:'binding-alpha',objectId:'alpha',name:'Alpha binding',sourceId:'src-a',sourceEntity:'ent-alpha',sourceKey:'a_code',mappings:[{propertyId:'alpha-name',sourceField:'a_name'}]},
          {id:'binding-beta',objectId:'beta',name:'Beta binding',sourceId:'src-a',sourceEntity:'ent-beta',sourceKey:'b_code',mappings:[{propertyId:'beta-name',sourceField:'b_name'}]},
        ],
        rules:[{id:'rule-alpha',objectId:'alpha',kind:'constraint',name:'Alpha rule',propertyIds:['alpha-name']}],
        identityRules:[{id:'identity-alpha',objectId:'alpha',name:'Alpha identity',keys:['alpha-name']}],
        valueRules:[{id:'value-alpha',objectId:'alpha',name:'Alpha value',propertyId:'alpha-name',condition:'available'}],
        measures:[],
      },
      releases:[]},
    releases:[{objectId:'alpha',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00.000Z',publishedBy:'seed',snapshotVersion:'0.9',snapshotRevision:1,snapshotDigest:'seed',snapshot:{objectId:'alpha'}}],
    snapshot:{revision:2,updatedAt:'2026-11-20T00:00:00.000Z'}}};
}
function layeredHead():ModelDefinition{
  const definition=structuredClone(layered());definition.version='2';
  const types=definition.objectTypes as any[];
  types.find(type=>type.id==='alpha').properties.push({id:'alpha-code',kind:'string',required:false});
  types.find(type=>type.id==='beta').properties.push({id:'beta-code',kind:'string',required:false});
  types.push(objectType('delta','delta-name'));
  (definition.relationTypes as any[]).push(relationType('alpha-gamma','alpha','gamma'));
  const sections=definition.sections as any,working=sections.source.working;
  working.objects.find((item:any)=>item.id==='alpha').properties.push({id:'alpha-code',kind:'string',required:false});
  working.objects.find((item:any)=>item.id==='beta').properties.push({id:'beta-code',kind:'string',required:false});
  working.objects.push({id:'delta',key:'delta',name:'Delta',properties:[{id:'delta-name',kind:'string',required:true}]});
  working.relations.push({id:'alpha-gamma',from:'alpha',to:'gamma',name:'Alpha involves gamma'});
  working.bindings.find((item:any)=>item.id==='binding-alpha').mappings.push({propertyId:'alpha-code',sourceField:'a_code'});
  working.bindings.find((item:any)=>item.id==='binding-beta').name='Beta binding (head)';
  working.bindings.push({id:'binding-delta',objectId:'delta',name:'Delta binding',sourceId:'src-a',sourceEntity:'ent-delta',sourceKey:'d_code',mappings:[{propertyId:'delta-name',sourceField:'d_name'}]});
  working.actions.find((item:any)=>item.id==='maintain-alpha').parameters.push({name:'code',type:'string',required:false,propertyId:'alpha-code'});
  working.rules.find((item:any)=>item.id==='rule-alpha').name='Alpha rule v2';
  working.identityRules.find((item:any)=>item.id==='identity-alpha').keys=['alpha-name','alpha-code'];
  working.valueRules.find((item:any)=>item.id==='value-alpha').condition='code available';
  return definition;
}
async function readyLayered(){
  const store=memoryStore(),service=new OntologyKernelService(store,allow);
  assert.equal((await service.execute(actor,command('save-layer','saveModel',layered()))).state,'committed');
  assert.equal((await service.execute(actor,command('publish-layer','publishModel',{modelId:'m',version:'1'},1))).state,'committed');
  return {store,service};
}
function releaseAlpha(version='1.1',sourceVersion='2'):any{
  return {modelId:'m',objectId:'alpha',version,source:{modelId:'m',version:sourceVersion,revision:1},
    release:{objectId:'alpha',objectName:'Alpha',version,note:'add alpha code',publication:'formal',snapshot:{objectId:'alpha',properties:[{id:'alpha-name'},{id:'alpha-code'}]}}};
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
test('publishes the target object and leaves the rest of the draft unpublished',async()=>{
  const {service}=await ready();const changed=draft(base());changed.objectTypes.find(type=>type.id==='other')!.properties.push({id:'extra',kind:'string',required:false});
  assert.equal((await service.execute(actor,command('draft','saveModel',changed,0))).state,'committed');
  assert.deepEqual(await service.execute(actor,command('release','publishObjectRelease',payload(1),2)),{state:'committed',operationId:'release',receipt:{kind:'publishObjectRelease',entityId:'m',revision:3}});
  const active=await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}});
  assert.equal(active!.definition.objectTypes.find(type=>type.id==='thing')!.properties.some(property=>property.id==='code'),true);
  assert.equal(active!.definition.objectTypes.find(type=>type.id==='other')!.properties.some(property=>property.id==='extra'),false);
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

test('publishes one object from a head that is far ahead of the active snapshot',async()=>{
  const {store,service}=await readyLayered();
  assert.equal((await service.execute(actor,command('head','saveModel',layeredHead(),0))).state,'committed');
  assert.deepEqual(await service.execute(actor,command('release','publishObjectRelease',releaseAlpha(),2)),
    {state:'committed',operationId:'release',receipt:{kind:'publishObjectRelease',entityId:'m',revision:3}});
  const active=await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}});
  const before=(await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'1'}}))!.definition;
  assert.equal(active?.revision,3);assert.equal(active?.status,'published');assert.equal(canonicalDigest(active!.definition),active!.digest);
  const definition=active!.definition,sections=definition.sections as any;
  assert.equal(definition.version,'3');assert.equal(definition.modelId,'m');
  // Only the target object's draft projection enters the published model.
  assert.deepEqual(definition.objectTypes.map(type=>type.id),['alpha','beta','gamma']);
  assert.deepEqual(definition.objectTypes.find(type=>type.id==='alpha')!.properties.map(property=>property.id),['alpha-name','alpha-code']);
  assert.deepEqual(definition.objectTypes.find(type=>type.id==='beta'),before.objectTypes.find(type=>type.id==='beta'));
  assert.deepEqual(definition.objectTypes.find(type=>type.id==='gamma'),before.objectTypes.find(type=>type.id==='gamma'));
  assert.equal(definition.objectTypes.some(type=>type.id==='delta'),false);
  assert.deepEqual(definition.relationTypes.map(type=>type.id),['beta-gamma','alpha-gamma']);
  assert.deepEqual(sections.source.sources,(before.sections as any).source.sources);
  const working=sections.source.working,beforeWorking=(before.sections as any).source.working;
  assert.deepEqual(working.objects.map((item:any)=>item.id),['alpha','beta','gamma']);
  assert.equal(working.objects.some((item:any)=>item.id==='delta'),false);
  assert.deepEqual(working.relations.map((item:any)=>item.id),['beta-gamma','alpha-gamma']);
  assert.deepEqual(working.bindings.find((item:any)=>item.id==='binding-alpha').mappings.map((mapping:any)=>mapping.propertyId),['alpha-name','alpha-code']);
  // The beta edit in the same draft stays unpublished, including its binding change.
  assert.equal(working.bindings.find((item:any)=>item.id==='binding-beta').name,beforeWorking.bindings.find((item:any)=>item.id==='binding-beta').name);
  assert.deepEqual(working.objects.find((item:any)=>item.id==='beta').properties,beforeWorking.objects.find((item:any)=>item.id==='beta').properties);
  assert.equal(working.bindings.some((item:any)=>item.id==='binding-delta'),false);
  assert.equal(working.actions.find((item:any)=>item.id==='maintain-alpha').parameters.length,2);
  assert.equal(working.rules.find((item:any)=>item.id==='rule-alpha').name,'Alpha rule v2');
  assert.equal(working.valueRules.find((item:any)=>item.id==='value-alpha').condition,'code available');
  // The release log continues the active publication's log and the snapshot metadata steps once.
  assert.deepEqual(sections.releases.map((release:any)=>release.version),['1.0','1.1']);
  assert.equal(sections.releases[0].snapshotVersion,'0.9');assert.equal(sections.releases[0].publishedBy,'seed');
  assert.deepEqual(sections.source.releases,sections.releases);
  assert.equal(sections.source.snapshot,undefined);
  assert.equal(sections.snapshot.revision,3);
  const release=sections.releases.at(-1);
  assert.equal(release.objectId,'alpha');assert.equal(release.version,'1.1');assert.equal(release.snapshotVersion,'3');
  assert.equal(release.snapshotRevision,3);assert.equal(release.publishedBy,'alice');assert.equal(release.simulated,false);
  assert.match(release.snapshotDigest,/^[a-f0-9]{64}$/);
  assert.equal(store.activeOf('w','m').version,'3');
});
test('deduplicates object versions against the active publication log',async()=>{
  const {service}=await readyLayered();
  assert.equal((await service.execute(actor,command('head','saveModel',layeredHead(),0))).state,'committed');
  assert.deepEqual(await service.execute(actor,command('duplicate','publishObjectRelease',releaseAlpha('1.0'),2)),
    {state:'rejected',operationId:'duplicate',code:'OBJECT_VERSION_EXISTS'});
});
test('refuses a merge that points at an object the active publication lacks',async()=>{
  const {store,service}=await readyLayered();
  const unsafe=layeredHead();unsafe.version='4';(unsafe.relationTypes as any[]).push(relationType('alpha-delta','alpha','delta'));
  assert.equal((await service.execute(actor,command('unsafe','saveModel',unsafe,0))).state,'committed');
  assert.deepEqual(await service.execute(actor,command('conflict','publishObjectRelease',releaseAlpha('1.1','4'),2)),
    {state:'rejected',operationId:'conflict',code:'UNKNOWN_OBJECT_TYPE'});
  assert.equal(store.activeOf('w','m').version,'1');
  assert.equal(await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'3'}}),null);
});
test('requires a source definition with a workbench source section',async()=>{
 const {service}=await ready();const source=draft(base());delete (source as any).sections;
 assert.equal((await service.execute(actor,command('source-draft','saveModel',source,0))).state,'committed');
 assert.deepEqual(await service.execute(actor,command('no-sections','publishObjectRelease',payload(1),2)),{state:'rejected',operationId:'no-sections',code:'SOURCE_SECTIONS_MISSING'});
});
