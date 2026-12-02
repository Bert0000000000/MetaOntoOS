import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ReleaseDataGuard} from '../src/ontology-kernel/release-data-guard.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';

type Release={objectId:string;version:string;publication:'formal';snapshot:{objects:Array<{id:string;properties:Array<Record<string,unknown>>}>;identityRules:Array<Record<string,unknown>>;semantics:{items:unknown[]}}};
const property=(id:string,type='string',origin='source',extra:Record<string,unknown>={})=>({id,type,required:false,origin,...extra});
function release(objectId:string,version:string,properties:Array<Record<string,unknown>>):Release{
 return {objectId,version,publication:'formal',snapshot:{objects:[{id:objectId,properties}],identityRules:[{id:`rule-${objectId}`,objectId,keys:[String(properties[0].id)],runtime:{kind:'any'}}],semantics:{items:[]}}};
}
function definition(version:string,releases:Release[]):ModelDefinition{
 const types=new Map<string,Record<string,unknown>[]>();
 for(const entry of releases)types.set(entry.objectId,(entry.snapshot.objects[0].properties as Array<Record<string,unknown>>));
 return {
  modelId:'w',version,
  objectTypes:[...types].map(([id,properties])=>({id,properties:properties.map(item=>({id:String(item.id),kind:String(item.type??'string') as never,required:Boolean(item.required)}))})),
  relationTypes:[],
  sections:{releases:releases as unknown as Record<string,unknown>[]},
 };
}
function makeProbe(counts:Record<string,number>,state:Set<string>=new Set()){
 const calls:string[]=[];
 return {calls,probe:{
  countPublished:async({objectId,version}:{workspaceId:string;objectId:string;version:string})=>{calls.push(`${objectId}@${version}`);return counts[`${objectId}@${version}`]??0;},
  hasObjectState:async({objectId,objectVersion}:{workspaceId:string;objectId:string;objectVersion:string})=>state.has(`${objectId}@${objectVersion}`),
 }};
}
const material10=release('mat','1.0',[property('code'),property('name'),property('safety','number','platform')]);
const material11=release('mat','1.1',[property('code'),property('name'),property('safety','number','platform')]);
const inventory10=release('inv','1.0',[property('code'),property('qty','number')]);

test('guard passes when the new release keeps the same data and schema',async()=>{
 const {probe}=makeProbe({'mat@1.0':24,'mat@1.1':24,'inv@1.0':48});
 const guard=new ReleaseDataGuard(probe);
 const verdict=await guard.verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',[material10,inventory10]),nextDefinition:definition('1.1',[material11,inventory10])});
 assert.equal(verdict.ok,true);
 assert.deepEqual(verdict.ok&&verdict.checked.map(item=>[item.objectId,item.previousCount,item.nextCount]),[['inv',48,48],['mat',24,24]]);
});

test('a release that turns a non-empty type into zero rows is refused',async()=>{
 const {probe}=makeProbe({'mat@1.0':24,'mat@1.1':0,'inv@1.0':48,'inv@1.1':48});
 const verdict=await new ReleaseDataGuard(probe).verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',[material10,inventory10]),nextDefinition:definition('1.1',[material11,inventory10])});
 assert.deepEqual(verdict.ok?null:{code:verdict.code,objectId:verdict.details.objectId},{code:'RELEASE_DATA_UNAVAILABLE',objectId:'mat'});
});

test('removing a type that still holds instances requires a migration',async()=>{
 const {probe}=makeProbe({'mat@1.0':24,'inv@1.0':48});
 const verdict=await new ReleaseDataGuard(probe).verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',[material10,inventory10]),nextDefinition:definition('1.1',[material11])});
 assert.equal(verdict.ok,false);
 if(!verdict.ok)assert.equal(verdict.code,'RELEASE_TYPE_REMOVAL_REQUIRES_MIGRATION');
});

test('platform schema change with stored state requires migration; without state it passes',async()=>{
 const changed=release('mat','1.1',[property('code'),property('name'),property('safety','number','platform'),property('replenishment','string','platform')]);
 const withState=makeProbe({'mat@1.0':24,'mat@1.1':24,'inv@1.0':48},new Set(['mat@1.0']));
 const blocked=await new ReleaseDataGuard(withState.probe).verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',[material10]),nextDefinition:definition('1.1',[changed])});
 assert.equal(blocked.ok,false);
 if(!blocked.ok)assert.equal(blocked.code,'RELEASE_STATE_SCHEMA_MIGRATION_REQUIRED');
 const noState=makeProbe({'mat@1.0':24,'mat@1.1':24});
 const allowed=await new ReleaseDataGuard(noState.probe).verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',[material10]),nextDefinition:definition('1.1',[changed])});
 assert.equal(allowed.ok,true);
});

test('guard bounds the number of probed types and reports truncation',async()=>{
 const releases=Array.from({length:4},(_,index)=>release(`t${index}`,'1.0',[property('code')]));
 const {probe,calls}=makeProbe(Object.fromEntries(releases.map(entry=>[`${entry.objectId}@1.0`,1])));
 const verdict=await new ReleaseDataGuard(probe,{maxTypes:2}).verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',releases),nextDefinition:definition('1.1',releases)});
 assert.equal(verdict.ok,true);
 if(verdict.ok)assert.equal(verdict.truncated,true);
 assert.ok(calls.length<=4);
});

test('an unreadable release is skipped with a warning instead of freezing every publication',async()=>{
 const broken=release('broken','1.0',[property('code')]);
 const base=makeProbe({'mat@1.0':24,'mat@1.1':24});
 const probe={
  countPublished:async(input:{workspaceId:string;objectId:string;version:string})=>{
   if(input.objectId==='broken')throw Object.assign(new Error('来源缺少映射字段。'),{code:'BOUND_FIELD_MISSING'});
   return base.probe.countPublished(input);
  },
  hasObjectState:base.probe.hasObjectState,
 };
 const verdict=await new ReleaseDataGuard(probe).verify({workspaceId:'w',modelId:'w',newVersion:'1.1',previousActive:{modelId:'w',version:'1.0',digest:'a'.repeat(64)},previousDefinition:definition('1.0',[material10,broken]),nextDefinition:definition('1.1',[material11,broken])});
 assert.equal(verdict.ok,true);
 if(verdict.ok){assert.equal(verdict.warnings.length,1);assert.match(verdict.warnings[0].message,/BOUND_FIELD_MISSING|来源缺少映射字段/);assert.equal(verdict.checked.some(item=>item.objectId==='broken'),false);}
});
