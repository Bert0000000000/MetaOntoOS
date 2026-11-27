import test from 'node:test';
import assert from 'node:assert/strict';
import {buildModelImpactAnalysis,modelImpactRequest,MODEL_IMPACT_LIMITS} from '../src/data/impact-analysis.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';

const modelId='supply',version='2',oldDigest='a'.repeat(64);
const baseDefinition:ModelDefinition={modelId,version,objectTypes:[{id:'device',properties:[{id:'serial',kind:'string',required:true},{id:'status',kind:'string',required:false}]}],relationTypes:[]};
const candidate=(overrides:Partial<ModelDefinition>={}):ModelDefinition=>({...structuredClone(baseDefinition),...overrides});
const run=(overrides:Partial<Parameters<typeof buildModelImpactAnalysis>[0]['runs'][number]>={})=>({runId:'run-1',status:'committed',updatedAt:'2026-11-06T00:00:00.000Z',assetId:'asset-a',assetName:'设备表',datasetId:'d'.repeat(64),typeId:'device',propertyIds:['serial','status'],propertyConversions:{serial:'string',status:'string'},relations:[],...overrides});
const build=(input:Partial<Parameters<typeof buildModelImpactAnalysis>[0]>={})=>buildModelImpactAnalysis({modelId,version,fromDigest:oldDigest,candidateDefinition:candidate(),runs:[run()],truncated:false,generatedAt:'2026-11-06T00:00:00.000Z',...input});

test('a candidate that keeps every mapped property produces no fabricated breaking items',()=>{
 const result=build();
 assert.deepEqual(result.breaking,[]);
 assert.equal(result.scope.assets,1);
 assert.equal(result.scope.runs,1);
 assert.equal(result.model.fromDigest,oldDigest);
 assert.match(result.model.candidateDigest,/^[a-f0-9]{64}$/);
 assert.equal(result.consumers.mappings.length,1);
 assert.equal(JSON.stringify(result).includes('breaking 0'),false);
});
test('removed properties, relation bindings and object types become breaking entries with run evidence',()=>{
 const removedProperty=build({candidateDefinition:candidate({objectTypes:[{id:'device',properties:[{id:'serial',kind:'string',required:true}]}]})});
 assert.equal(removedProperty.breaking.length,1);
 assert.deepEqual({collection:removedProperty.breaking[0].collection,item:removedProperty.breaking[0].item,kind:removedProperty.breaking[0].kind},{collection:'property',item:'status',kind:'property-removed'});
 assert.equal(removedProperty.breaking[0].runId,'run-1');
 assert.equal(removedProperty.breaking[0].assetName,'设备表');
 const kindChanged=build({candidateDefinition:candidate({objectTypes:[{id:'device',properties:[{id:'serial',kind:'number',required:true},{id:'status',kind:'string',required:false}]}]})});
 assert.equal(kindChanged.breaking[0].kind,'property-kind-changed');
 assert.match(kindChanged.breaking[0].reason,/string 变为 number/);
 const removedType=build({candidateDefinition:candidate({objectTypes:[]})});
 assert.equal(removedType.breaking[0].kind,'object-type-removed');
 const removedRelation=build({runs:[run({relations:[{relationId:'device-link',targetTypeId:'device'}]})],candidateDefinition:candidate({relationTypes:[]})});
 assert.equal(removedRelation.breaking[0].kind,'relation-removed');
});
test('candidate-only definitions are listed as additive, never mixed into breaking',()=>{
 const result=build({candidateDefinition:candidate({objectTypes:[{id:'device',properties:[{id:'serial',kind:'string',required:true},{id:'status',kind:'string',required:false},{id:'name',kind:'string',required:false}]},{id:'site',properties:[]}],relationTypes:[{id:'device-site',roles:[{id:'from',objectTypeIds:['device'],min:1,max:1},{id:'to',objectTypeIds:['site'],min:0,max:1}]}]})});
 assert.deepEqual(result.breaking,[]);
 const items=result.additive.map(item=>item.item);
 assert.ok(items.includes('site'));
 assert.ok(items.includes('device.name'));
 assert.ok(items.includes('device-site'));
});
test('candidate application actions/flows and semantic queries are reported as consumers',()=>{
 const definition=candidate({sections:{source:{working:{actions:[{id:'inspect',objectId:'device',name:'巡检'}],flows:[{id:'flow',objectId:'device',name:'巡检流程',steps:[{actionId:'inspect'}]}]}}}});
 const removal=build({candidateDefinition:definition,runs:[run({propertyIds:['missing'],propertyConversions:{}})]});
 assert.equal(removal.breaking[0].kind,'property-removed');
 assert.equal(removal.consumers.applicationActions.length,1);
 assert.equal(removal.consumers.applicationFlows.length,1);
 assert.equal(removal.consumers.semanticQueries.some(item=>item.id.includes('device')),true);
});
test('published data services pinned to this model are listed even when no mapping run changes',()=>{
 const result=build({services:[
  {id:'svc-device',name:'设备只读服务',status:'published',definition:{source:{kind:'semantic',id:modelId,modelVersion:'1',typeId:'device'}}},
  {id:'svc-site',name:'位置只读服务',status:'published',definition:{source:{kind:'semantic',id:modelId,modelVersion:'1',typeId:'site'}}},
  {id:'svc-other',name:'其他模型服务',status:'published',definition:{source:{kind:'semantic',id:'other',modelVersion:'1',typeId:'device'}}},
  {id:'svc-draft',name:'草稿服务',status:'draft',definition:{source:{kind:'semantic',id:modelId,modelVersion:'1',typeId:'device'}}},
 ]});
 assert.deepEqual(result.consumers.dataServices.map(item=>item.id),['svc-device']);
 assert.match(result.consumers.dataServices[0]!.evidence,/device/);
});
test('scope truncation and missing candidate sections are explicit warnings, not silent zeros',()=>{
 const truncated=build({truncated:true,warnings:['MAPPING_RUNS_TRUNCATED: 截断']});
 assert.equal(truncated.scope.truncated,true);
 assert.ok(truncated.incomplete.warnings.some(item=>item.includes('截断')));
 const noSections=build({candidateDefinition:candidate({sections:undefined})});
 assert.ok(noSections.incomplete.warnings.some(item=>item.includes('APPLICATION_SCAN_UNAVAILABLE')));
 assert.deepEqual(noSections.breaking,[]);
});
test('request envelope is strict, bounded and keeps the candidate identity bound to modelId/version',()=>{
 assert.throws(()=>modelImpactRequest(null),(error:any)=>error.status===422);
 assert.throws(()=>modelImpactRequest({modelId,version,candidateDefinition:baseDefinition,extra:true}),(error:any)=>error.status===422);
 assert.throws(()=>modelImpactRequest({modelId:'..',version,candidateDefinition:baseDefinition}),(error:any)=>error.status===422);
 assert.throws(()=>modelImpactRequest({modelId,version,candidateDefinition:{...baseDefinition,modelId:'other'}}),(error:any)=>error.code==='INVALID_MODEL_DEFINITION');
 assert.throws(()=>modelImpactRequest({modelId,version,candidateDefinition:{...baseDefinition,objectTypes:'x'}}),(error:any)=>error.code==='INVALID_MODEL_DEFINITION');
 const valid=modelImpactRequest({modelId,version,candidateDefinition:baseDefinition});
 assert.equal(valid.modelId,modelId);
 assert.equal(valid.candidateDefinition.version,version);
 const huge={...baseDefinition,objectTypes:[{id:'device',properties:Array.from({length:12000},(_item,index)=>({id:'p'+index,kind:'string',required:false,description:'x'.repeat(64)}))}]};
 assert.throws(()=>modelImpactRequest({modelId,version,candidateDefinition:huge}),(error:any)=>error.status===413&&error.code==='MODEL_IMPACT_TOO_LARGE');
});
test('output lists stay bounded by the declared limits',()=>{
 const runs=Array.from({length:MODEL_IMPACT_LIMITS.runs},(_item,index)=>run({runId:'run-'+index,assetId:'asset-'+index}));
 const result=build({runs});
 assert.equal(result.consumers.mappings.length<=MODEL_IMPACT_LIMITS.consumers,true);
 assert.equal(result.scope.runs,runs.length);
});
