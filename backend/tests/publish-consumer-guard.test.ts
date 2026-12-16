import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PublishConsumerGuard,type PublishedConsumer,type PublishConsumerProbe,type ReadyMappingRun} from '../src/ontology-kernel/publish-consumer-guard.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';
import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import {stateFixture} from './object-state-fixture.ts';
import {workbenchModelFromDefinition} from '../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts';
import {resolveProvider,wholeModelDefinition} from '../src/application/provider.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

const selection={objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow'};
const binding={provider:'platform-property-update' as const,version:1 as const,resourceId:'application' as const,assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'sum' as const,propertyId:'amount'}};
const modelId='orders-model';

function definition(version:string,change?:(working:any,model:any)=>void):ModelDefinition{
 const fixture=stateFixture(),model=fixture.model as any,working=model.working;
 working.actions=[{id:'review-action',name:'复核',objectId:'orders',parameters:[],execution:binding}];
 working.flows=[{id:'flow',name:'单步复核',objectId:'orders',steps:[{id:'step',name:'复核',kind:'action',actionId:'review-action',nextIds:[]}]}];
 working.identityRules=[{id:'identity',name:'订单身份',objectId:'orders',keys:['id'],runtime:{kind:'exact-tuple',version:1}}];
 model.releases=[{id:'orders-release',name:'订单发布',publication:'formal',objectId:'orders',version:'1.0',snapshot:structuredClone(working)}];
 change?.(working,model);
 return {modelId,version,objectTypes:model.working.objects,relationTypes:[],sections:{source:structuredClone(model)}} as unknown as ModelDefinition;
}
const snapshotOf=(value:ModelDefinition):OntologySnapshot=>({schemaVersion:1,revision:0,updatedAt:'1970-01-01T00:00:00.000Z',source:'database',model:workbenchModelFromDefinition(value)});
const resolved=(value:ModelDefinition)=>resolveProvider(snapshotOf(value),selection).definition;
const consumer=(id:string,name:string,overrides:Partial<PublishedConsumer>={}):PublishedConsumer=>({id,name,status:'published',modelId,modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'flow',publishedDefinition:null,publishedDefinitionVersion:2,...overrides});
const mappingRun=(id:string,model:ModelDefinition=definition('1.0')):ReadyMappingRun=>({id,typeId:'orders',datasetId:'dataset-1',model:{modelId:model.modelId,version:model.version,digest:canonicalDigest(model)}});
const probeOf=(apps:PublishedConsumer[],overrides:Partial<Pick<PublishConsumerProbe,'publishedApplications'|'readyMappingRuns'|'withExclusivePublicationLock'|'close'>>={},runs:ReadyMappingRun[]=[])=>{
  const calls={locks:0,lists:0,runs:0};
  const probe:PublishConsumerProbe={
   async withExclusivePublicationLock(_workspaceId,run){calls.locks++;return run();},
   async publishedApplications(_workspaceId,_modelId,limit){calls.lists++;return apps.slice(0,limit);},
   async readyMappingRuns(_workspaceId,_modelId,limit){calls.runs++;return runs.slice(0,limit);},
   ...overrides,
  };
 return {probe,calls};
};
const input=(previous:ModelDefinition|null,next:ModelDefinition,readLegacy:(modelId:string,version:string)=>Promise<ModelDefinition|null>=async()=>null)=>({workspaceId:'w',modelId,previousDefinition:previous,nextDefinition:next,readLegacy});

test('matching v2 pin passes a compatible publication and checks the real consumer count',async()=>{
 const previous=definition('1.0'),next=definition('1.1',(working,model)=>{working.objects[0].name='订单（新显示名）';model.sources[0].status='available';});
 const app=consumer('app-1','订单复核',{publishedDefinition:resolved(previous)});
 const {probe,calls}=probeOf([app]);
  const verdict=await new PublishConsumerGuard(probe).verify(input(previous,next));
  assert.deepEqual(verdict,{ok:true,checked:1});
  assert.equal(calls.lists,1);
  assert.equal(calls.runs,1);
});

test('removing a property that an executable published app writes blocks with its name',async()=>{
 const previous=definition('1.0');
 const next=definition('1.1',working=>{working.objects[0].properties=working.objects[0].properties.filter((property:any)=>property.id!=='review');});
 const app=consumer('app-1','订单复核\u0000生产',{publishedDefinition:resolved(previous)});
 const verdict=await new PublishConsumerGuard(probeOf([app]).probe).verify(input(previous,next));
 assert.equal(verdict.ok,false);
 if(!verdict.ok){
  assert.equal(verdict.code,'PUBLISH_APPLICATION_IN_USE');
  assert.match(verdict.message,/订单复核 生产/);
  assert.deepEqual(verdict.blocking,[{id:'app-1',name:'订单复核 生产'}]);
 }
});

test('a consumer already stale before this publication does not block a repair',async()=>{
 const previous=definition('1.0');
 const next=definition('1.1',working=>{working.objects[0].properties=working.objects[0].properties.filter((property:any)=>property.id!=='review');});
 const stale=consumer('app-stale','旧应用',{publishedDefinition:'a'.repeat(64)});
 const verdict=await new PublishConsumerGuard(probeOf([stale]).probe).verify(input(previous,next));
 assert.deepEqual(verdict,{ok:true,checked:0});
});

test('an initial publication has no previous consumers and does not read the application probe',async()=>{
 const {probe,calls}=probeOf([consumer('app-1','订单复核')]);
  const verdict=await new PublishConsumerGuard(probe).verify(input(null,definition('1.0')));
  assert.deepEqual(verdict,{ok:true,checked:0});
  assert.equal(calls.lists,0);
  assert.equal(calls.runs,0);
});

test('a legacy whole-model pin is re-scoped to the executable definition without blocking unrelated display changes',async()=>{
 const previous=definition('1.0'),next=definition('1.1',working=>{working.objects[0].name='订单（新显示名）';});
 const legacyPin=wholeModelDefinition(snapshotOf(previous));
 const app=consumer('app-legacy','旧版整模型固定',{publishedDefinition:legacyPin,publishedDefinitionVersion:undefined});
 const reads:string[]=[];
 const verdict=await new PublishConsumerGuard(probeOf([app]).probe).verify(input(previous,next,async(id,version)=>{reads.push(`${id}@${version}`);return previous;}));
 assert.deepEqual(verdict,{ok:true,checked:1});
 assert.deepEqual(reads,[`${modelId}@1.0`]);
});

test('too many published applications fails closed instead of truncating the check',async()=>{
 const previous=definition('1.0'),next=definition('1.1');
 const apps=Array.from({length:3},(_,index)=>consumer(`app-${index}`,`应用${index}`,{publishedDefinition:resolved(previous)}));
 const errors:unknown[][]=[];const original=console.error;console.error=(...parts:unknown[])=>{errors.push(parts);};
 try{
  const verdict=await new PublishConsumerGuard(probeOf(apps).probe,2).verify(input(previous,next));
  assert.equal(verdict.ok,false);
  if(!verdict.ok)assert.equal(verdict.code,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');
  assert.ok(errors.some(parts=>String(parts[0])==='PUBLISH_CONSUMER_GUARD_LIMIT'));
 }finally{console.error=original;}
});

test('an unreadable application probe fails closed with an actionable code',async()=>{
 const previous=definition('1.0'),next=definition('1.1',(working)=>{working.objects[0].name='changed';});
 const errors:unknown[][]=[];const original=console.error;console.error=(...parts:unknown[])=>{errors.push(parts);};
 try{
  const {probe}=probeOf([], {publishedApplications:async()=>{throw new Error('probe offline');}});
  const verdict=await new PublishConsumerGuard(probe).verify(input(previous,next));
  assert.equal(verdict.ok,false);
  if(!verdict.ok){assert.equal(verdict.code,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');assert.match(verdict.message,/无法核对/);}
  assert.ok(errors.some(parts=>String(parts[0])==='PUBLISH_CONSUMER_GUARD_UNAVAILABLE'));
 }finally{console.error=original;}
});

test('a ready mapping run pinned to the previous active definition blocks publication with its own code',async()=>{
 const previous=definition('2.0'),next=definition('2.1');
  const {probe,calls}=probeOf([],{},[mappingRun('run-1',previous)]);
 const verdict=await new PublishConsumerGuard(probe).verify(input(previous,next));
 assert.equal(verdict.ok,false);
 if(!verdict.ok){
  assert.equal(verdict.code,'PUBLISH_MAPPING_RUN_IN_USE');
  assert.match(verdict.message,/1 条待应用的映射运行/);
  assert.deepEqual(verdict.blocking,[{id:'run-1',name:'orders · dataset-1'}]);
 }
 assert.equal(calls.runs,1);
});

test('ready mapping runs for another model or an already stale snapshot do not block a repair',async()=>{
 const previous=definition('2.0'),next=definition('2.1');
 const stale=mappingRun('run-stale',definition('1.9'));
  const other={...mappingRun('run-other',previous),model:{...mappingRun('run-other',previous).model,modelId:'other-model'}};
 const verdict=await new PublishConsumerGuard(probeOf([],{},[stale,other]).probe).verify(input(previous,next));
 assert.deepEqual(verdict,{ok:true,checked:0});
});

test('a ready mapping run with a malformed pinned reference fails closed instead of being silently ignored',async()=>{
 const previous=definition('2.0'),next=definition('2.1');
 const malformed={...mappingRun('run-malformed',previous),model:{modelId,version:'2.0'}} as unknown as ReadyMappingRun;
 const errors:unknown[][]=[];const original=console.error;console.error=(...parts:unknown[])=>{errors.push(parts);};
 try{
  const verdict=await new PublishConsumerGuard(probeOf([],{},[malformed]).probe).verify(input(previous,next));
  assert.equal(verdict.ok,false);
  if(!verdict.ok)assert.equal(verdict.code,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');
  assert.ok(errors.some(parts=>String(parts[0])==='PUBLISH_CONSUMER_GUARD_UNAVAILABLE'));
 }finally{console.error=original;}
});

test('ready mapping counts combine with usable published applications',async()=>{
 const previous=definition('2.0'),next=definition('2.1',working=>{working.objects[0].name='订单（新显示名）';});
 const app=consumer('app-1','订单复核',{modelVersion:'2.0',publishedDefinition:resolved(previous)});
 const verdict=await new PublishConsumerGuard(probeOf([app],{},[mappingRun('run-1',previous)]).probe).verify(input(previous,next));
 assert.equal(verdict.ok,false);
 if(!verdict.ok)assert.equal(verdict.code,'PUBLISH_MAPPING_RUN_IN_USE');
 const clean=await new PublishConsumerGuard(probeOf([app]).probe).verify(input(previous,next));
 assert.deepEqual(clean,{ok:true,checked:1});
});

test('a mapping probe failure fails closed before publication',async()=>{
 const previous=definition('2.0'),next=definition('2.1');
 const errors:unknown[][]=[];const original=console.error;console.error=(...parts:unknown[])=>{errors.push(parts);};
 try{
  const {probe}=probeOf([], {readyMappingRuns:async()=>{throw new Error('mapping probe offline');}});
  const verdict=await new PublishConsumerGuard(probe).verify(input(previous,next));
  assert.equal(verdict.ok,false);
  if(!verdict.ok){assert.equal(verdict.code,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');assert.match(verdict.message,/无法核对/);}
  assert.ok(errors.some(parts=>String(parts[0])==='PUBLISH_CONSUMER_GUARD_UNAVAILABLE'));
 }finally{console.error=original;}
});

test('too many ready mapping runs fails closed instead of truncating the check',async()=>{
 const previous=definition('2.0'),next=definition('2.1');
 const errors:unknown[][]=[];const original=console.error;console.error=(...parts:unknown[])=>{errors.push(parts);};
 try{
  const verdict=await new PublishConsumerGuard(probeOf([],{},[mappingRun('run-1',previous),mappingRun('run-2',previous),mappingRun('run-3',previous)]).probe,2).verify(input(previous,next));
  assert.equal(verdict.ok,false);
  if(!verdict.ok)assert.equal(verdict.code,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');
  assert.ok(errors.some(parts=>String(parts[0])==='PUBLISH_CONSUMER_GUARD_LIMIT'));
 }finally{console.error=original;}
});
