import test from 'node:test';
import assert from 'node:assert/strict';
import {employeeCatalogModel,employeeCatalogRoles,seedEmployeeCatalogOntology} from '../verification/ai-service/employees/catalog-fixture.mjs';

test('employee acceptance roles satisfy the platform multi-resource read boundary',()=>{
  for(const resource of ['ai','ontology','data']){
    for(const role of employeeCatalogRoles()){
      const grant=role.grants.find(item=>item.resourceId===resource&&item.actions.includes('read'));
      assert.ok(grant,`${role.id} must grant ${resource}:read`);
      assert.equal(grant.effect,'allow');
      assert.equal(grant.recordScope,'all');
    }
  }
  const author=employeeCatalogRoles().find(role=>role.id==='employee-author');
  for(const action of ['write','publish'])assert.ok(author.grants.find(item=>item.resourceId==='ai').actions.includes(action));
  assert.equal(employeeCatalogRoles().find(role=>role.id==='employee-reader').grants.find(item=>item.resourceId==='ai').actions.includes('write'),false);
});

test('employee catalog ontology fixture seeds a canonical published active version through public commands',async()=>{
  let record=null,revision=0;const calls=[];
  const listModels=async()=>({items:record?[structuredClone(record)]:[]});
  const command=async(kind,payload,expectedRevision)=>{
    calls.push({kind,payload:structuredClone(payload),expectedRevision});
    if(kind==='saveModel'){
      assert.equal(expectedRevision,0);assert.equal(payload.objectTypes.length,1);assert.equal(payload.objectTypes[0].id,payload.modelId);
      revision+=1;record={modelId:payload.modelId,version:payload.version,revision,status:'draft',active:false,digest:'fixture-digest'};
      return {state:'committed',receipt:{revision}};
    }
    assert.equal(kind,'publishModel');assert.deepEqual(payload,{modelId:record.modelId,version:record.version});assert.equal(expectedRevision,record.revision);
    revision+=1;record={...record,revision,status:'published',active:true};
    return {state:'committed',receipt:{revision}};
  };
  const first=await seedEmployeeCatalogOntology({listModels,command});
  assert.deepEqual(first,{modelId:'ot-native-employee-catalog-0001',version:'1.0',digest:'fixture-digest'});
  assert.deepEqual(calls.map(call=>call.kind),['saveModel','publishModel']);
  const second=await seedEmployeeCatalogOntology({listModels,command});
  assert.deepEqual(second,first);assert.equal(calls.length,2,'Already published active fixture must be reused idempotently');
  assert.equal(employeeCatalogModel.version,'1.0');
});
