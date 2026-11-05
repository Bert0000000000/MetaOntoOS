import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {canonicalModelDigest} from '../../frontend/packages/workbench/src/services/model-contract-validation.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';

const base:ModelDefinition={modelId:'m',version:'1',objectTypes:[
 {id:'product',properties:[{id:'name',kind:'string',required:false},{id:'price',kind:'number',required:false}]},
 {id:'supplier',properties:[{id:'code',kind:'string',required:false}]}],relationTypes:[]};
const sources=[{id:'src',entities:[{id:'product',fields:['id','name','price']}]},{id:'provider',entities:[]}];
const working=()=>({
 actions:[{id:'a',objectId:'product',parameters:[{name:'name',type:'string',required:true,propertyId:'name'}],providerId:'provider'}],
 flows:[{id:'f',objectId:'product',steps:[{id:'start',kind:'start',nextIds:['act']},{id:'act',kind:'action',actionId:'a',nextIds:['end']},{id:'end',kind:'end',nextIds:[]}]}],
 bindings:[{id:'b',objectId:'product',sourceId:'src',sourceEntity:'product',sourceKey:'id',mappings:[{propertyId:'name',sourceField:'name'}]}],
 rules:[],identityRules:[],valueRules:[],measures:[] as Record<string,unknown>[],
});
const build=(mutate:(value:ReturnType<typeof working>)=>void=(()=>{}),catalog:unknown=sources):ModelDefinition=>{
 const value=working();mutate(value);
 return {...structuredClone(base),sections:{source:{working:value,sources:catalog,semantics:{items:[]}}}} as ModelDefinition;
};
const rejects=(mutate:(value:ReturnType<typeof working>)=>void,code:string,catalog?:unknown)=>assert.throws(()=>validateModel(build(mutate,catalog),true),{code});

test('a complete action, flow and binding passes publication validation',()=>{
 assert.doesNotThrow(()=>validateModel(build(),true));
 assert.doesNotThrow(()=>validateModel(build(),false));
});

test('actions must name a real object, real parameter properties and a declared provider',()=>{
 rejects(value=>{value.actions[0]!.objectId='missing';},'UNKNOWN_OBJECT_TYPE');
 rejects(value=>{value.actions[0]!.parameters[0]!.propertyId='missing';},'UNKNOWN_PROPERTY');
 rejects(value=>{value.actions[0]!.parameters[0]!.type='number';},'INVALID_ACTION');
 rejects(value=>{value.actions[0]!.parameters.push({...value.actions[0]!.parameters[0]!});},'INVALID_ACTION');
 rejects(value=>{value.actions[0]!.providerId='missing';},'UNKNOWN_SOURCE');
 rejects(value=>{value.actions[0]!.parameters[0]!.required='yes' as never;},'INVALID_ACTION');
});

test('flows must reference existing actions of the same object, existing steps and one entry point',()=>{
 rejects(value=>{value.flows[0]!.steps[1]!.actionId='missing';},'UNKNOWN_ACTION');
 rejects(value=>{value.flows[0]!.steps[1]!.actionId='';},'INVALID_FLOW');
 rejects(value=>{value.actions[0]!.objectId='supplier';value.actions[0]!.parameters=[];},'INVALID_FLOW');
 rejects(value=>{value.flows[0]!.steps[0]!.nextIds=['missing'];},'INVALID_FLOW');
 rejects(value=>{value.flows[0]!.steps[0]!.kind='task' as never;},'INVALID_FLOW');
 rejects(value=>{value.flows[0]!.steps[1]!.nextIds=['start'];},'FLOW_CYCLE');
 rejects(value=>{value.flows[0]!.steps.push({id:'orphan',kind:'end',nextIds:[]} as never);},'FLOW_ENTRY');
 rejects(value=>{value.flows[0]!.steps=[];},'INVALID_FLOW');
 rejects(value=>{value.flows[0]!.steps.push({...value.flows[0]!.steps[0]!});},'DUPLICATE_DEFINITION');
});

test('bindings must map declared source fields onto real properties without duplicates',()=>{
 rejects(value=>{value.bindings[0]!.sourceId='missing';},'UNKNOWN_SOURCE');
 rejects(value=>{value.bindings[0]!.sourceEntity='missing';},'UNKNOWN_SOURCE_ENTITY');
 rejects(value=>{value.bindings[0]!.sourceKey='missing';},'UNKNOWN_SOURCE_FIELD');
 rejects(value=>{value.bindings[0]!.mappings[0]!.sourceField='missing';},'UNKNOWN_SOURCE_FIELD');
 rejects(value=>{value.bindings[0]!.mappings[0]!.propertyId='missing';},'UNKNOWN_PROPERTY');
 rejects(value=>{value.bindings[0]!.mappings.push({...value.bindings[0]!.mappings[0]!});},'DUPLICATE_DEFINITION');
});

test('a model without a declared source catalog keeps its bindings instead of being refused',()=>{
 assert.doesNotThrow(()=>validateModel(build(()=>{},[]),true));
});

test('measures must name a real object and a numeric property for sum/avg/min/max',()=>{
 const add=(m:any)=>build(value=>{value.measures=[m];});
 assert.doesNotThrow(()=>validateModel(add({id:'m1',objectId:'product',propertyId:'price',aggregation:'sum'}),true));
 assert.doesNotThrow(()=>validateModel(add({id:'m1',objectId:'product',aggregation:'count'}),true));
 assert.doesNotThrow(()=>validateModel(add({id:'m1',objectId:'product',propertyId:'name',aggregation:'count'}),true));
 rejects(value=>{value.measures=[{id:'m1',objectId:'missing',propertyId:'price',aggregation:'sum'}];},'UNKNOWN_OBJECT_TYPE');
 rejects(value=>{value.measures=[{id:'m1',objectId:'product',propertyId:'missing',aggregation:'sum'}];},'UNKNOWN_PROPERTY');
 rejects(value=>{value.measures=[{id:'m1',objectId:'product',propertyId:'name',aggregation:'sum'}];},'INVALID_MEASURE');
 rejects(value=>{value.measures=[{id:'m1',objectId:'product',propertyId:'price',aggregation:'median'}];},'INVALID_MEASURE');
 rejects(value=>{value.measures=[{id:'m1',objectId:'product',propertyId:'price',aggregation:'sum'},{id:'m1',objectId:'product',propertyId:'price',aggregation:'avg'}];},'DUPLICATE_DEFINITION');
 rejects(value=>{value.measures=[{id:'m1',objectId:'product',aggregation:'sum'}];},'INVALID_MEASURE');
});

test('the browser projection fixture is a valid kernel definition and both digest implementations agree',async()=>{
 const fixture=JSON.parse(readFileSync(new URL('../../frontend/packages/workbench/tests/fixtures/legacy-mirror-model.json',import.meta.url),'utf8')) as ModelDefinition;
 assert.doesNotThrow(()=>validateModel(fixture,false));
 assert.equal(canonicalDigest(fixture),await canonicalModelDigest(fixture));
});
