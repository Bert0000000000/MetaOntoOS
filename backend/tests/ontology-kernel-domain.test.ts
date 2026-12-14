import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDigest, validateModel, validateObject, validateRelation} from '../src/ontology-kernel/validation.ts';
import type {ModelDefinition, ObjectRecord, RelationInput} from '../src/ontology-kernel/contracts.ts';

export const model: ModelDefinition = {modelId:'supply',version:'1',objectTypes:[
  {id:'product',properties:[{id:'name',kind:'string',required:true},{id:'price',kind:'number',required:false}]},
  {id:'material',properties:[]},{id:'supplier',properties:[]}],relationTypes:[
  {id:'supply',roles:[{id:'product',objectTypeIds:['product'],min:1,max:1},
    {id:'material',objectTypeIds:['material'],min:1,max:1,maxRelationsPerObject:1},
    {id:'supplier',objectTypeIds:['supplier'],min:1,max:1}]}]};
test('canonical digest sorts object keys but preserves array order and rejects lossy inputs',()=>{
  assert.equal(canonicalDigest({b:2,a:1}),canonicalDigest({a:1,b:2}));
  assert.notEqual(canonicalDigest([1,2]),canonicalDigest([2,1]));
  for(const v of [NaN,Infinity,undefined,()=>0,new Date(),{a:undefined},[undefined]]) assert.throws(()=>canonicalDigest(v));
  const cycle:any={};cycle.self=cycle;assert.throws(()=>canonicalDigest(cycle));
});
test('model publication closes role references while structurally sound drafts may remain open',()=>{
  assert.doesNotThrow(()=>validateModel(model,true));
  const m=structuredClone(model);m.relationTypes[0].roles[0].objectTypeIds=['missing'];
  assert.doesNotThrow(()=>validateModel(m,false));
  assert.throws(()=>validateModel(m,true),{code:'UNKNOWN_OBJECT_TYPE'});
});
test('a type-model may reference object types from the rest of the library at publication',()=>{
  const typeModel:ModelDefinition={modelId:'product',version:'1.0',objectTypes:[
    {id:'product',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[
    {id:'supplied-by',roles:[{id:'product',objectTypeIds:['product'],min:1,max:1},
      {id:'supplier',objectTypeIds:['supplier'],min:1,max:1}]}]};
  assert.doesNotThrow(()=>validateModel(typeModel,true));
  const emptyRole=structuredClone(typeModel);emptyRole.relationTypes[0].roles[1].objectTypeIds=[];
  assert.throws(()=>validateModel(emptyRole,true),{code:'UNKNOWN_OBJECT_TYPE'});
});
test('a model named after an object type cannot smuggle in extra object types',()=>{
  const mixed:ModelDefinition={modelId:'product',version:'1.1',objectTypes:[{id:'product',properties:[]},{id:'equipment',properties:[]}],relationTypes:[]};
  assert.throws(()=>validateModel(mixed,false),{code:'TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES'});
  assert.throws(()=>validateModel({...mixed,version:'1.0'},true),{code:'TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES'});
  // A legacy library model (id is not one of its object types) stays readable for migration.
  const library:ModelDefinition={modelId:'legacy-library',version:'1.0',objectTypes:[{id:'product',properties:[]},{id:'equipment',properties:[]}],relationTypes:[]};
  assert.doesNotThrow(()=>validateModel(library,true));
});
test('rules carried in the lossless snapshot must reference real types, properties and semantics',()=>{
  const withRules=(rules:any[],identityRules:any[]=[],valueRules:any[]=[])=>({...structuredClone(model),sections:{source:{working:{rules,identityRules,valueRules},sources:[{id:'src'}],semantics:{items:[{id:'unit',draft:{name:'单位'},versions:[]}]}}}} as ModelDefinition);
  assert.doesNotThrow(()=>validateModel(withRules([{id:'r1',objectId:'product',propertyIds:['name']}]),false));
  assert.throws(()=>validateModel(withRules([{id:'r1',objectId:'missing',propertyIds:[]}]),false),{code:'UNKNOWN_OBJECT_TYPE'});
  assert.throws(()=>validateModel(withRules([{id:'r1',objectId:'product',propertyIds:['nope']}]),false),{code:'UNKNOWN_PROPERTY'});
  assert.throws(()=>validateModel(withRules([{id:'r1',objectId:'product',propertyIds:[],semanticRefs:[{semanticId:'missing',version:'__draft__'}]}]),false),{code:'UNKNOWN_SEMANTIC'});
  assert.doesNotThrow(()=>validateModel(withRules([{id:'r1',objectId:'product',propertyIds:[],semanticRefs:[{semanticId:'unit',version:'__draft__'}]}]),false));
  assert.throws(()=>validateModel(withRules([],[],[{id:'v1',objectId:'product',propertyId:'price',authoritativeSourceId:'other'}]),false),{code:'UNKNOWN_SOURCE'});
});
test('duplicate definitions and illegal cardinalities never enter drafts',()=>{
  const m=structuredClone(model);m.objectTypes.push(m.objectTypes[0]);
  assert.throws(()=>validateModel(m,false),{code:'DUPLICATE_DEFINITION'});
  for(const min of [-1,0.5,2]){const n=structuredClone(model);n.relationTypes[0].roles[0].min=min;assert.throws(()=>validateModel(n,false));}
});
test('model and object schemas reject unknown fields rather than losing them in graph roundtrip',()=>{
  const m=structuredClone(model) as any;m.objectTypes[0].properties[0].surprise='lost';
  assert.throws(()=>validateModel(m,false),{code:'UNKNOWN_FIELD'});
  assert.throws(()=>validateModel({...model,surprise:'lost'} as any,false),{code:'UNKNOWN_FIELD'});
  const input={objectId:'p',typeId:'product',model:{modelId:'supply',version:'1',digest:canonicalDigest(model)},values:{name:'P'},surprise:'lost'};
  assert.throws(()=>validateObject(input,model),{code:'UNKNOWN_FIELD'});
});
test('objects reject wrong value types, missing required values, unknown fields and nonfinite values',()=>{
  const base={objectId:'p',typeId:'product',model:{modelId:'supply',version:'1',digest:canonicalDigest(model)}};
  validateObject({...base,values:{name:'P',price:2}},model);
  const invalid:Record<string,string|number|boolean>[]=[{name:2},{price:2},{name:'P',extra:true},{name:'P',price:Infinity}];
  for(const values of invalid) assert.throws(()=>validateObject({...base,values},model));
});
test('date, enum and reference properties store strings and reject non-string values',()=>{
  const typed:ModelDefinition={modelId:'supply',version:'1',objectTypes:[{id:'product',properties:[{id:'createdAt',kind:'date',required:true},{id:'status',kind:'enum',required:true},{id:'owner',kind:'reference',required:false}]}],relationTypes:[]};
  const base={objectId:'p',typeId:'product',model:{modelId:'supply',version:'1',digest:canonicalDigest(typed)}};
  validateObject({...base,values:{createdAt:'2025-01-15',status:'运行'}},typed);
  validateObject({...base,values:{createdAt:'2025-01-15',status:'运行',owner:'partner-42'}},typed);
  const invalid:Record<string,string|number|boolean>[]=[{createdAt:2025,status:'运行'},{createdAt:'2025-01-15',status:true},{createdAt:'2025-01-15',status:'运行',owner:7}];
  for(const values of invalid) assert.throws(()=>validateObject({...base,values},typed),{code:'PROPERTY_TYPE'});
});
test('ternary relations preserve roles and reject missing, duplicate, mistyped or foreign participants',()=>{
  const ref={modelId:'supply',version:'1',digest:canonicalDigest(model)};
  const objects:ObjectRecord[]=['product','material','supplier'].map(typeId=>({objectId:typeId,model:ref,typeId,values:{},revision:3}));
  const input:RelationInput={relationId:'r',typeId:'supply',model:ref,authority:{kind:'platform'},participants:objects.map(o=>({roleId:o.typeId,objectId:o.objectId}))};
  assert.deepEqual(validateRelation(input,model,objects,[]).map(p=>p.objectRevision),[3,3,3]);
  assert.throws(()=>validateRelation({...input,participants:input.participants.slice(0,2)},model,objects,[]),{code:'CARDINALITY'});
  assert.throws(()=>validateRelation({...input,participants:[...input.participants,input.participants[0]]},model,objects,[]),{code:'DUPLICATE_PARTICIPANT'});
  assert.throws(()=>validateRelation({...input,participants:[{roleId:'oops',objectId:'product'}]},model,objects,[]),{code:'UNKNOWN_ROLE'});
  assert.throws(()=>validateRelation(input,model,objects.slice(1),[]),{code:'OBJECT_NOT_FOUND'});
  assert.throws(()=>validateRelation(input,model,objects.map(o=>({...o,typeId:'product'})),[]),{code:'PARTICIPANT_TYPE'});
  assert.throws(()=>validateRelation({...input,authority:{kind:'source'} as any},model,objects,[]),{code:'AUTHORITY_FORBIDDEN'});
});
