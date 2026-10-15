import test from 'node:test';
import assert from 'node:assert/strict';
test('a definitive check rejection releases the frozen receipt while uncertain transport keeps the same operation',async()=>{
 const {keepPendingCheck}=await import('../src/features/ai/model-check-state.ts');
 for(const status of [400,401,403,404,409,422,429])assert.equal(keepPendingCheck({status}),false);
 for(const value of [new Error('network'),{status:502},{status:500}])assert.equal(keepPendingCheck(value),true);
});
test('a successful fallback is not labelled as successful inference by the originally selected model',async()=>{
 const {modelCallLabel}=await import('../src/features/ai/model-check-state.ts');
 assert.match(modelCallLabel({status:'succeeded',resourceId:'primary',attempts:[{snapshot:{resourceId:'backup'}}]}),/备用模型/);
 assert.equal(modelCallLabel({status:'succeeded',resourceId:'primary',attempts:[{snapshot:{resourceId:'primary'}}]}),'实际推理成功');
});
test('late status responses only update the currently selected call and monotonically newer state',async()=>{
 const {acceptCallUpdate}=await import('../src/features/ai/model-check-state.ts');
 assert.equal(acceptCallUpdate('new',{id:'new',stateVersion:2},{id:'old',stateVersion:4}),false);
 assert.equal(acceptCallUpdate('new',{id:'new',stateVersion:2},{id:'new',stateVersion:1}),false);
 assert.equal(acceptCallUpdate('new',{id:'new',stateVersion:2},{id:'new',stateVersion:3}),true);
 assert.equal(acceptCallUpdate(null,null,{id:'old',stateVersion:4}),false);
});
