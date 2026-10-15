import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
const mod=await import('../src/personal-runtime-broker.mjs').catch(()=>({}));
test('broker uses only strict live capability and rotates stale mode grants on demotion',async()=>{
 let role=true;const stopped=[];
 const broker=mod.createRuntimeBroker({config:{},origin:'http://localhost:3103',workspaceId:'workspace',verify:async()=>({user:{id:'same'},capabilities:{dshAdmin:role},expiresAt:new Date(Date.now()+60000).toISOString()}),onEmpty:owner=>stopped.push(owner)});
 const initial=await broker.resolve('metaontoos_session=a');assert.equal(initial.owner.administration,true);
 role=false;const member=await broker.resolve('metaontoos_session=a');assert.equal(member.owner.administration,false);assert.equal(member.owner.accountId,initial.owner.accountId);assert.notEqual(member.owner.capability,initial.owner.capability);assert.equal(stopped[0].administration,true);
 for(const invalid of ['true',1,{},null,undefined]){role=invalid;assert.equal((await broker.resolve('metaontoos_session=a')).owner.administration,false);}
 await broker.close();
});
test('capability broker fixes credential owner, validates live grants and refuses service administration',async t=>{
 const seen=[],valid=new Set(['metaontoos_session=a','metaontoos_session=b']),emptied=[];
 const backend=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;seen.push({url:req.url,cookie:req.headers.cookie,match:req.headers['x-metaontoos-account-match'],auth:req.headers.authorization,origin:req.headers.origin});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(req.url.includes('credentials')?'owner-value':{ready:true}));});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>backend.close(r)));
 const config={origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport',authMode:'account'};
 const verify=async cookie=>{if(!valid.has(cookie))throw Object.assign(new Error('denied'),{status:401});const id=cookie.endsWith('=a')?'account-a':'account-b';return {user:{id,principalId:id,email:id+'@example.test',label:id},expiresAt:new Date(Date.now()+60000).toISOString()};};
 const broker=mod.createRuntimeBroker?.({config,origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify,onEmpty:owner=>emptied.push(owner.accountId)});
 assert.ok(broker,'scoped broker must exist');
 const a=await broker.resolve('metaontoos_session=a'),b=await broker.resolve('metaontoos_session=b');
 assert.notEqual(a.owner.capability,b.owner.capability);assert.equal(a.owner.accountId,'account-a');
 const server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port;
 const post=(path,capability,body,cookie)=>fetch(url+path,{method:'POST',headers:{Authorization:'Bearer '+capability,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
 assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY'})).status,200);
 assert.equal(seen.at(-1).cookie,'metaontoos_session=a');assert.equal(seen.at(-1).match,'account-a');assert.equal(seen.at(-1).auth,'Bearer private-transport');
 const count=seen.length;
 assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY'},'metaontoos_session=b')).status,403);
 assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY',accountId:'account-b'})).status,422);
 assert.equal((await post('/api/auth/accounts',a.owner.capability,{})).status,404);
 assert.equal((await post('/credentials','unknown',{})).status,401);assert.equal(seen.length,count);
 valid.delete('metaontoos_session=a');assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY'})).status,401);
 assert.deepEqual(emptied,['account-a']);assert.equal(seen.length,count);
 assert.equal((await post('/credentials',b.owner.capability,{operation:'resolve',key:'OWN_KEY'})).status,200);
 await broker.suspend('metaontoos_session=b');
 await assert.rejects(()=>broker.resolve('metaontoos_session=b'));
 broker.resume('metaontoos_session=b');
 assert.equal((await broker.resolve('metaontoos_session=b')).owner.accountId,'account-b');
 await broker.close();
});

test('a new grant waits for the previous account instance to finish stopping',async()=>{
 let finishStop,stopping=false;
 const stopped=new Promise(r=>{finishStop=r;});
 const broker=mod.createRuntimeBroker({config:{},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async cookie=>({user:{id:'same-account'},expiresAt:new Date(Date.now()+60000).toISOString()}),onEmpty:async()=>{stopping=true;await stopped;stopping=false;}});
 await broker.resolve('metaontoos_session=old');const revoke=broker.revoke('metaontoos_session=old');
 await new Promise(r=>setImmediate(r));assert.equal(stopping,true);
 let admitted=false;const admission=broker.resolve('metaontoos_session=new').then(value=>{admitted=true;return value;});
 await new Promise(r=>setImmediate(r));assert.equal(admitted,false,'new grant must not race the old container stop');
 finishStop();await revoke;assert.equal((await admission).owner.accountId,'same-account');await broker.close();
});

test('temporary identity failure denies the request without deleting a grant, and concurrent checks share only in-flight verification',async t=>{
 let outage=false,checks=0,finish;const held=new Promise(r=>{finish=r;});let hold=false;const emptied=[];
 const broker=mod.createRuntimeBroker({config:{},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async()=>{checks++;if(hold)await held;if(outage)throw Object.assign(Error('unavailable'),{status:503});return {user:{id:'account-a'},expiresAt:new Date(Date.now()+60000).toISOString()};},onEmpty:owner=>emptied.push(owner.accountId)});
 const first=await broker.resolve('metaontoos_session=a');const server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 outage=true;const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/auth/session',{headers:{Authorization:'Bearer '+first.owner.capability}});assert.equal(response.status,503);assert.deepEqual(emptied,[]);assert.equal(broker.owners().length,1);
 outage=false;assert.equal((await broker.resolve('metaontoos_session=a')).owner.capability,first.owner.capability);
 hold=true;const before=checks;const pending=[broker.resolve('metaontoos_session=a'),broker.resolve('metaontoos_session=a')];await new Promise(r=>setImmediate(r));assert.equal(checks-before,1);finish();await Promise.all(pending);hold=false;
 await broker.resolve('metaontoos_session=a');assert.equal(checks-before,2,'no cached admission after in-flight check completes');await broker.close();
});
