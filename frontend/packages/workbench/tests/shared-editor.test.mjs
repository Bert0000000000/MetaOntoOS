import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedEdit} from '../src/features/shared/editor-model.ts';
const state={revision:4,members:[],groups:[],roles:[],credentials:[],policies:[],resources:[{id:'shared'}],settings:{draft:{concurrency:8,notification:'none'},draftOverrides:[{centre:'DATA',key:'concurrency',value:9}]}};
test('new records keep one id through uncertain-save recovery while separate forms receive new ids',()=>{
  for(const action of ['member-save','group-save','role-save','policy-save','credential-save']){const original=createSharedEdit(state,action);assert.match(original.payload.id,/^[a-f0-9-]{36}$/);assert.equal(createSharedEdit(state,action,original.payload.id).payload.id,original.payload.id);assert.notEqual(createSharedEdit(state,action).payload.id,original.payload.id);}
});
test('override forms select an actual default and conflict review uses selected centre and key',()=>{
  assert.deepEqual(createSharedEdit(state,'override-save').payload,{centre:'AI',key:'concurrency',value:8});
  assert.deepEqual(createSharedEdit(state,'override-save','DATA:concurrency').payload,{centre:'DATA',key:'concurrency',value:9});
  assert.deepEqual(createSharedEdit(state,'override-save','APP:notification').payload,{centre:'APP',key:'notification',value:'none'});
});
