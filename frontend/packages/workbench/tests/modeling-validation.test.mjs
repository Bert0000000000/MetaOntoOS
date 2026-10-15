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
