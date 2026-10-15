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

test('deferred cancellation and history paging cannot replace a later selection, even A to B to A',async()=>{
 const {CallSelectionGuard,acceptCallUpdate}=await import('../src/features/ai/model-check-state.ts');
 const guard=new CallSelectionGuard();let selected='A',shown={id:'A',stateVersion:1},history=['A','B'];guard.select();
 const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
 const cancel=deferred(),page=deferred(),cancelTicket=guard.capture(),pageTicket=guard.capture();
 const cancelAction=cancel.promise.then(value=>{if(guard.accepts(cancelTicket)&&acceptCallUpdate(selected,shown,value))shown=value;});
 const pageAction=page.promise.then(value=>{if(guard.accepts(pageTicket)){history=value;selected=value[0];shown={id:selected,stateVersion:1};guard.select();}});
 selected='B';shown={id:'B',stateVersion:4};guard.select();
 cancel.resolve({id:'A',stateVersion:5});page.resolve(['C']);await Promise.all([cancelAction,pageAction]);
 assert.deepEqual(shown,{id:'B',stateVersion:4});assert.deepEqual(history,['A','B']);
 selected='A';shown={id:'A',stateVersion:6};guard.select();assert.equal(guard.accepts(cancelTicket),false);
 const current=guard.capture();assert.equal(guard.accepts(current),true);
 assert.equal(acceptCallUpdate(selected,shown,{id:'A',stateVersion:5}),false);
 guard.select();assert.equal(guard.accepts(current),false,'reset also invalidates outstanding operations');
});
