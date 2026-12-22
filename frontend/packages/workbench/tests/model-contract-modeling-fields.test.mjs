import test from 'node:test';
import assert from 'node:assert/strict';
import {definition} from '../src/services/model-contract-validation.ts';

const prop=(id,extra={})=>({id,kind:'string',required:false,...extra});
const model=({modelId='ontology-modeling-contract-test',objectTypes,relationTypes}={})=>({
  modelId,
  version:'v1.0.0-draft',
  objectTypes:objectTypes??[
    {id:'obj-order',properties:[prop('property-id',{required:true,primaryKey:true}),prop('property-state',{kind:'enum',required:true,enumValues:['草稿','已发布']}),prop('property-customer',{kind:'reference',targetObjectId:'obj-customer'})]},
    {id:'obj-customer',properties:[prop('property-name',{required:true})]},
  ],
  relationTypes:relationTypes??[{id:'relation-owns',roles:[{id:'order',objectTypeIds:['obj-order'],min:1,max:1},{id:'customer',objectTypeIds:['obj-customer'],min:0,max:1}],properties:[prop('relation-quantity',{kind:'number',required:false}),prop('relation-grade',{kind:'enum',enumValues:['A','B']})]}],
});

test('canonical save accepts projected primary key, enum values and in-model reference targets',()=>{
  assert.equal(definition(model()),true);
  assert.equal(definition({...model(),sections:{working:{actions:[{provider:'platform-property-update@1'}]}}}),true);
});

test('modeling field validation rejects invalid primary key and enum constraints',()=>{
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-id',{primaryKey:true})]}]})),false,'primary key must be required');
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-id',{primaryKey:'yes'})]}]})),false);
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-state',{kind:'enum',enumValues:[]})]}]})),false);
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-state',{kind:'enum',enumValues:['A','A']})]}]})),false);
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-state',{enumValues:['A']})]}]})),false,'enum values only on enum properties');
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-state',{kind:'enum',enumValues:['  ']})]}]})),false);
});

test('reference targets stay inside library models but canonical single-type models may point to the library',()=>{
  const dangling=model({objectTypes:[{id:'obj-order',properties:[prop('property-customer',{kind:'reference',targetObjectId:'obj-missing'})]}]});
  assert.equal(definition(dangling),false);
  const canonical=model({modelId:'obj-order',objectTypes:[{id:'obj-order',properties:[prop('property-customer',{kind:'reference',targetObjectId:'obj-external'})]}]});
  assert.equal(definition(canonical),true);
  assert.equal(definition(model({modelId:'type-unexpected',objectTypes:[{id:'obj-order',properties:[prop('property-customer',{kind:'reference',targetObjectId:'obj-missing'})]}]})),false);
  assert.equal(definition(model({objectTypes:[{id:'obj-order',properties:[prop('property-customer',{kind:'string',targetObjectId:'obj-customer'})]}]})),false);
});

test('relation properties validate the same typed constraints',()=>{
  const relationWith=(properties)=>model({relationTypes:[{id:'relation-owns',roles:[{id:'order',objectTypeIds:['obj-order'],min:1,max:1}],properties}]});
  assert.equal(definition(relationWith([prop('relation-grade',{kind:'enum',enumValues:['A','A']})])),false);
  assert.equal(definition(relationWith([prop('relation-grade',{kind:'enum',enumValues:['A'],unknown:true})])),false);
  assert.equal(definition(relationWith([prop('relation-customer',{kind:'reference',targetObjectId:'obj-missing'})])),false);
});
