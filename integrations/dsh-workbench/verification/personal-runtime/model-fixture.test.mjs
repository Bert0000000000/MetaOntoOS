import test from 'node:test';
import assert from 'node:assert/strict';
import {startModelFixture} from './model-fixture.mjs';
import {overlappingOwnerRequests} from './assertions.mjs';

const owners=['a','b'].map(id=>({id,key:'key-'+id,model:'model-'+id,answer:'answer-'+id}));
const send=(fixture,id,marker)=>fetch(fixture.localURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer key-'+id,'Content-Type':'application/json'},body:JSON.stringify({model:'model-'+id,stream:true,messages:[{role:'user',content:marker}]})}).then(async response=>({status:response.status,body:await response.text()}));
test('barrier rejects null or previously observed markers before arming',async()=>{
 const fixture=await startModelFixture(owners,{latencyMs:0});
 try{
  await send(fixture,'a','NATIVE_ACCEPTANCE:prior');
  assert.throws(()=>fixture.armBarrier({markers:{a:'NATIVE_ACCEPTANCE:prior',b:'NATIVE_ACCEPTANCE:fresh'},channel:'acceptance-primary',timeoutMs:100}),/fresh/);
  assert.throws(()=>fixture.armBarrier({markers:{a:null,b:'NATIVE_ACCEPTANCE:fresh'},channel:'acceptance-primary',timeoutMs:100}),/fresh/);
 }finally{await fixture.close();}
});
test('barrier holds first actual owner until delayed distinct actual owner arrives, ignores unrelated traffic and disarms',async()=>{
 const fixture=await startModelFixture(owners,{latencyMs:0});
 try{
  const markers={a:'NATIVE_ACCEPTANCE:barrier-a',b:'NATIVE_ACCEPTANCE:barrier-b'};
  fixture.armBarrier({markers,channel:'acceptance-primary',timeoutMs:1000});
  let ended=false;const first=send(fixture,'a',markers.a).then(value=>{ended=true;return value;});
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.equal(ended,false);
  assert.equal((await send(fixture,'b','NATIVE_ACCEPTANCE:unrelated')).status,200);
  assert.equal(ended,false);
  assert.equal((await send(fixture,'b',markers.b)).status,200);assert.equal((await first).status,200);
  assert.equal(overlappingOwnerRequests(fixture.requests,markers),true);
  assert.equal(fixture.barrier.status,'released');assert.deepEqual(fixture.barrier.owners,['a','b']);
  assert.equal((await send(fixture,'a','NATIVE_ACCEPTANCE:later-single')).status,200);
 }finally{await fixture.close();}
});
test('barrier fails boundedly when second actual owner is missing and cleans pending responses',async()=>{
 const fixture=await startModelFixture(owners,{latencyMs:0});
 try{
  fixture.armBarrier({markers:{a:'NATIVE_ACCEPTANCE:a',b:'NATIVE_ACCEPTANCE:b'},channel:'acceptance-primary',timeoutMs:100});
  const started=Date.now(),result=await send(fixture,'a','NATIVE_ACCEPTANCE:a');
  assert.equal(result.status,504);assert.match(result.body,/fixture\/barrier-timeout/);assert.ok(Date.now()-started<1000);
  assert.equal(fixture.barrier.status,'timed-out');assert.deepEqual(fixture.barrier.owners,['a']);
 }finally{await fixture.close();}
});
test('closing fixture disarms a pending actual owner without waiting for barrier deadline',async()=>{
 const fixture=await startModelFixture(owners,{latencyMs:0});
 fixture.armBarrier({markers:{a:'NATIVE_ACCEPTANCE:a',b:'NATIVE_ACCEPTANCE:b'},channel:'acceptance-primary',timeoutMs:10000});
 const waiting=send(fixture,'a','NATIVE_ACCEPTANCE:a');
 const rejected=assert.rejects(waiting);
 while(!fixture.requests.length)await new Promise(resolve=>setTimeout(resolve,5));
 const started=Date.now();await fixture.close();await rejected;
 assert.equal(fixture.barrier.status,'closed');assert.ok(Date.now()-started<1000);
});
test('another channel with exact owner marker cannot release the primary-owner barrier',async()=>{
 const fixture=await startModelFixture(owners.map(owner=>({...owner,channels:[{...owner,route:'acceptance-primary'},{...owner,key:owner.key+'-secondary',route:'acceptance-secondary'}]})),{latencyMs:0});
 try{
  fixture.armBarrier({markers:{a:'NATIVE_ACCEPTANCE:a',b:'NATIVE_ACCEPTANCE:b'},channel:'acceptance-primary',timeoutMs:1000});
  let ended=false;const first=send(fixture,'a','NATIVE_ACCEPTANCE:a').then(value=>{ended=true;return value;});
  const response=await fetch(fixture.localURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer key-b-secondary','Content-Type':'application/json'},body:JSON.stringify({model:'model-b',stream:true,messages:[{role:'user',content:'NATIVE_ACCEPTANCE:b'}]})});await response.text();
  assert.equal(response.status,200);assert.equal(ended,false);assert.deepEqual(fixture.barrier.owners,['a']);
  assert.equal((await send(fixture,'b','NATIVE_ACCEPTANCE:b')).status,200);assert.equal((await first).status,200);
 }finally{await fixture.close();}
});
test('an actual held HTTP participant abort fails the barrier before the other owner arrives',async()=>{
 const fixture=await startModelFixture(owners,{latencyMs:0});
 const abort=new AbortController();
 try{
  fixture.armBarrier({markers:{a:'NATIVE_ACCEPTANCE:a',b:'NATIVE_ACCEPTANCE:b'},channel:'acceptance-primary',timeoutMs:1000});
  const first=fetch(fixture.localURL+'/chat/completions',{method:'POST',signal:abort.signal,headers:{Authorization:'Bearer key-a','Content-Type':'application/json'},body:JSON.stringify({model:'model-a',stream:true,messages:[{role:'user',content:'NATIVE_ACCEPTANCE:a'}]})});
  const rejected=assert.rejects(first);
  let deadline=Date.now()+500;while(!fixture.requests.length&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));assert.equal(fixture.requests.length,1);
  abort.abort();await rejected;
  deadline=Date.now()+500;while(fixture.requests[0].endedAt===null&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));assert.notEqual(fixture.requests[0].endedAt,null);
  const second=await send(fixture,'b','NATIVE_ACCEPTANCE:b');
  assert.equal(second.status,504);assert.match(second.body,/fixture\/barrier-participant-disconnected/);
  assert.equal(fixture.barrier.status,'aborted');assert.ok(!fixture.barrier.owners.includes('a'));
 }finally{abort.abort();await fixture.close();}
});
