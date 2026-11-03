import test from 'node:test';
import assert from 'node:assert/strict';
import { createOntologySeed, validateOntologyModel } from '../src/services/ontology-service.ts';
test('shared validator rejects malformed authority and priority-source lists rather than filtering them out',()=>{
  for(const authoritativeSourceId of [undefined,null,42,'','  ',{},[]]) {
    const model=createOntologySeed();model.working.valueRules[0].authoritativeSourceId=authoritativeSourceId;
    assert.ok(validateOntologyModel(model).some(message=>/权威来源/.test(message)));
  }
  for(const prioritySources of [undefined,null,'source-a',[42],{}]) {
    const model=createOntologySeed();model.working.valueRules[0].prioritySources=prioritySources;
    assert.ok(validateOntologyModel(model).some(message=>/列表/.test(message)));
  }
});
test('measures reference a numeric property and a known aggregation',()=>{
  const add=(m)=>{const model=createOntologySeed();model.working.measures=[m];return model;};
  assert.deepEqual(validateOntologyModel(add({id:'m1',name:'总量',objectId:'partner',propertyId:'partner-quantity',aggregation:'sum'})),[]);
  assert.deepEqual(validateOntologyModel(add({id:'m1',name:'总数',objectId:'partner',aggregation:'count'})),[]);
  assert.ok(validateOntologyModel(add({id:'m1',name:'总量',objectId:'partner',propertyId:'partner-name',aggregation:'sum'})).some(m=>/数值属性/.test(m)));
  assert.ok(validateOntologyModel(add({id:'m1',name:'总量',objectId:'partner',propertyId:'partner-quantity',aggregation:'median'})).some(m=>/聚合方式/.test(m)));
  assert.ok(validateOntologyModel(add({id:'m1',name:'总量',objectId:'partner',aggregation:'sum'})).some(m=>/统计属性/.test(m)));
});
