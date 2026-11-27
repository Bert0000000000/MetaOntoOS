import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {bindRecognitionSession,recognitionTaskFromHash,observeRecognitionNavigation} from '../src/recognition-navigation.mjs';
test('navigation accepts exact safe task hash, refresh and hash change',()=>{
 assert.equal(recognitionTaskFromHash('#ontology-recognition=task-1'),'task-1');for(const hash of ['#ontology-recognition=%2fetc','https://hostile/#ontology-recognition=a','#ontology-recognition=a&url=evil'])assert.equal(recognitionTaskFromHash(hash),undefined);
 const target=new EventTarget();target.location={hash:'#ontology-recognition=task-1'};const seen=[];const dispose=observeRecognitionNavigation(target,id=>seen.push(id));assert.deepEqual(seen,['metaontoos-center-ONTO']);target.dispatchEvent(new Event('hashchange'));assert.equal(seen.length,2);dispose();target.dispatchEvent(new Event('hashchange'));assert.equal(seen.length,2);
});
function navigationFixture(){
 const target=new EventTarget(),seen=[],hashes=[];let hash='#ontology-recognition=task-1';
 target.location={origin:'https://platform.example',get hash(){return hash;},set hash(value){hash=value;target.dispatchEvent(new Event('hashchange'));}};
 target.addEventListener('hashchange',()=>hashes.push(target.location.hash));
 const dispose=observeRecognitionNavigation(target,id=>seen.push(id));
 const click=(href,options={})=>{const event=new Event('click',{cancelable:true,bubbles:true});const anchor={href,getAttribute:key=>key==='href'?href:null,hasAttribute:key=>key==='download'&&Boolean(options.download)};Object.defineProperty(event,'target',{value:{closest:selector=>selector==='a[href]'?anchor:null}});Object.assign(event,{button:0,...options});target.dispatchEvent(event);return event;};
 return {target,seen,hashes,dispose,click};
}
test('exact absolute review clicks stop native delegate and reopen an unchanged task hash',()=>{
 const f=navigationFixture();let delegated=0;f.target.addEventListener('click',()=>delegated++);
 for(const id of ['task-1','task-2','task-2']){
  const event=f.click('https://platform.example/workbench#ontology-recognition='+id);
  assert.equal(event.defaultPrevented,true);assert.equal(f.target.location.hash,'#ontology-recognition='+id);
 }
 assert.equal(delegated,0);assert.equal(f.seen.length,4);assert.equal(f.hashes.length,3);
 f.dispose();assert.equal(f.click('https://platform.example/#ontology-recognition=task-2').defaultPrevented,false);
 assert.equal(delegated,1);assert.equal(f.seen.length,4);
});
test('bounded click policy preserves modifier, download, foreign and malformed links',()=>{
 const f=navigationFixture();const own='https://platform.example/#ontology-recognition=task-1';
 for(const options of [{button:1},{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{download:true}])assert.equal(f.click(own,options).defaultPrevented,false);
 for(const href of ['https://foreign.example/#ontology-recognition=task-1','https://platform.example/other#ontology-recognition=task-1','https://platform.example/?q=1#ontology-recognition=task-1','https://platform.example/#ontology-recognition=%2fetc','https://platform.example/#ontology-recognition=a&next=x','https://user:pass@platform.example/#ontology-recognition=a','#ontology-recognition=task-1','mailto:user@example.com','https://platform.example/#ordinary'])assert.equal(f.click(href).defaultPrevented,false,href);
 assert.equal(f.seen.length,1);assert.equal(f.hashes.length,0);f.dispose();
});
test('same-account session rotation rebinds automatically when the session key changes',async t=>{
 let calls=0;const f=bindingFixture(t,async()=>{calls++;return reply(200);});
 await until(()=>f.states.some(state=>state.bound));assert.equal(calls,1);
 f.identity('alice:2026-11-26T22:00:00.000Z');
 await until(()=>calls===2);await until(()=>f.states.filter(state=>state.bound).length===2);
 assert.equal(calls,2);
});

test('binding observer uses raw native id and rejects stale identity/session completions, retrying cold sessions',async()=>{
 let id='raw-native',identity='admin',listener,calls=0;const source={getSnapshot:()=>({key:id}),subscribe:value=>{listener=value;return ()=>{listener=undefined;}}};const states=[],bodies=[];
 const bridge=bindRecognitionSession({source,identityKey:()=>identity,retryMs:1,onState:value=>states.push(value),fetch:async(_url,options)=>{bodies.push(JSON.parse(options.body));calls++;return new Response(JSON.stringify({bound:calls>1}),{status:calls===1?409:200});}});await until(()=>states.some(state=>state.bound));assert.equal(calls,2);assert.deepEqual(bodies,[{sessionId:'raw-native'},{sessionId:'raw-native'}]);assert.equal(states.filter(state=>state.bound).length,1);
 id='new-native';listener();identity=undefined;bridge.update();await delay(5);assert.equal(states.filter(state=>state.bound).length,1);bridge.dispose();assert.equal(listener,undefined);
});

async function until(predicate){for(let i=0;i<200;i++){if(predicate())return;await delay(2);}assert.fail('binding state did not settle');}
function bindingFixture(t,transport,options={}){
 let id='raw-1',identity='alice',listener;
 const states=[],source={getSnapshot:()=>({key:id}),subscribe:callback=>{listener=callback;return()=>{listener=undefined;};}};
 const bridge=bindRecognitionSession({source,identityKey:()=>identity,fetch:transport,onState:state=>states.push(state),retryMs:1,...options});
 t.after(()=>bridge.dispose());
 return {bridge,states,session(value){id=value;listener?.();},identity(value){identity=value;bridge.update();}};
}
const reply=(status,code)=>new Response(JSON.stringify(status===200?{bound:true}:{code}),{status});

test('cold binding recovers after the former short retry window',async t=>{
 const readyAt=Date.now()+220;let calls=0;
 const f=bindingFixture(t,async()=>{calls++;return Date.now()<readyAt?reply(409,'BINDING_NOT_READY'):reply(200);},{retryMs:5});
 await until(()=>f.states.some(state=>state.bound));
 assert.ok(calls<=8);assert.equal(f.states.at(-1).status,'bound');
 assert.ok(f.states.some(state=>state.status==='not-ready'&&state.httpStatus===409));
});
test('exhausted same-session binding exposes explicit retry and a bounded attempt count',async t=>{
 let ready=false,calls=0;const f=bindingFixture(t,async()=>{calls++;return ready?reply(200):reply(409,'BINDING_NOT_READY');},{maxAttempts:3});
 await until(()=>f.states.at(-1)?.status==='not-ready'&&f.states.at(-1)?.retryable===true);
 assert.equal(calls,3);f.bridge.update();await delay(10);assert.equal(calls,3);
 ready=true;assert.equal(typeof f.bridge.retry,'function');f.bridge.retry();await until(()=>f.states.at(-1)?.bound);
 assert.equal(calls,4);assert.equal(f.states.at(-1).sessionId,'raw-1');
});
for(const [httpStatus,status,code]of [[401,'login-required','BINDING_EXPIRED'],[403,'forbidden','BINDING_FORBIDDEN'],[409,'forbidden','BINDING_CONFLICT']]){
 test(`binding ${httpStatus}/${code} is terminal until explicit retry or identity replacement`,async t=>{
  let calls=0;const f=bindingFixture(t,async()=>{calls++;return reply(httpStatus,code);});
  await until(()=>f.states.length>0&&f.states.at(-1).status===status);await delay(30);assert.equal(calls,1);
  assert.equal(f.states.at(-1).httpStatus,httpStatus);assert.equal(f.states.at(-1).code,code);assert.equal(f.states.at(-1).retryable,true);
 });
}
test('a different-account conflict stays terminal, while same-account re-login rebinds on explicit retry',async t=>{
 let calls=0;const f=bindingFixture(t,async()=>{calls++;return calls===1?reply(409,'BINDING_CONFLICT'):reply(200);},{maxAttempts:3});
 await until(()=>f.states.at(-1)?.status==='forbidden');await delay(30);
 assert.equal(calls,1,'a conflict must not be retried automatically');
 assert.equal(f.states.at(-1).code,'BINDING_CONFLICT');assert.equal(f.states.at(-1).retryable,true);
 // The native host replaces the old cookie when re-login resolves to the same account, so the
 // next attempt succeeds without the user opening a new session or manually unbinding.
 f.bridge.retry();
 await until(()=>f.states.at(-1)?.bound);
 assert.equal(calls,2);assert.equal(f.states.at(-1).status,'bound');
 assert.equal(f.states.filter(state=>state.bound).length,1);
});
test('replacement, logout and disposal cancel requests and cannot publish stale completions',async t=>{
 const requests=[];const f=bindingFixture(t,(_url,options)=>new Promise(resolve=>requests.push({options,resolve})));
 await until(()=>requests.length===1);f.session('raw-2');assert.equal(requests[0].options.signal.aborted,true);
 f.identity('bob');assert.equal(requests[1].options.signal.aborted,true);
 requests[0].resolve(reply(200));requests[1].resolve(reply(200));await delay(5);assert.equal(f.states.some(state=>state.bound),false);
 requests[2].resolve(reply(200));await until(()=>f.states.at(-1)?.bound);assert.equal(f.states.at(-1).sessionId,'raw-2');
 f.identity(undefined);assert.equal(f.states.at(-1).bound,false);assert.equal(f.states.at(-1).status,'idle');
 f.identity('bob');f.bridge.dispose();requests[3].resolve(reply(200));await delay(5);assert.equal(f.states.at(-1).bound,false);
});
test('stalled requests time out within the bounded recovery budget without leaking response details',async t=>{
 let calls=0;const signals=[];const f=bindingFixture(t,(_url,options)=>{calls++;signals.push(options.signal);return new Promise(()=>{});},{maxAttempts:2,requestTimeoutMs:5});
 await until(()=>f.states.at(-1)?.status==='unavailable'&&f.states.at(-1)?.retryable===true);
 assert.equal(calls,2);assert.ok(signals.every(signal=>signal.aborted));assert.equal(f.states.at(-1).code,'BINDING_UNAVAILABLE');
});
test('untrusted diagnostic text is not exposed in binding status',async t=>{
 const f=bindingFixture(t,async()=>new Response(JSON.stringify({code:'COOKIE_SECRET',message:'private cookie/token'}),{status:503}),{maxAttempts:1});
 await until(()=>f.states.at(-1)?.retryable===true);assert.equal(f.states.at(-1).status,'unavailable');
 assert.equal(JSON.stringify(f.states).includes('SECRET'),false);assert.equal(JSON.stringify(f.states).includes('private cookie'),false);
});
test('explicit retry cancels the same-session in-flight request and ignores its late completion',async t=>{
 const requests=[];const f=bindingFixture(t,(_url,options)=>new Promise(resolve=>requests.push({options,resolve})));
 f.bridge.retry();assert.equal(requests[0].options.signal.aborted,true);
 requests[1].resolve(reply(403,'BINDING_FORBIDDEN'));await until(()=>f.states.at(-1)?.status==='forbidden');
 requests[0].resolve(reply(200));await delay(5);assert.equal(f.states.at(-1).status,'forbidden');assert.equal(f.states.at(-1).bound,false);
});
test('a stalled response body is timed out and an ambiguous non-JSON 401 remains terminal without expiring login',async t=>{
 let calls=0;const f=bindingFixture(t,async()=>{calls++;return calls===1?{ok:true,status:200,json:()=>new Promise(()=>{})}:new Response('login page',{status:401});},{requestTimeoutMs:5,maxAttempts:3});
 await until(()=>f.states.at(-1)?.status==='unavailable'&&f.states.at(-1)?.httpStatus===401);await delay(20);assert.equal(calls,2);assert.equal(f.states.at(-1).httpStatus,401);
});
for(const [httpStatus,code]of [[401,'BINDING_UNAVAILABLE'],[403,'BINDING_UNAVAILABLE'],[401,'BINDING_REVOKED']])test(`ambiguous runtime ${httpStatus}/${code} cannot expire the browser account or retry automatically`,async t=>{
 let calls=0;const f=bindingFixture(t,async()=>{calls++;return reply(httpStatus,code);});
 await until(()=>f.states.at(-1)?.status==='unavailable');await delay(20);assert.equal(calls,1);assert.equal(f.states.at(-1).retryable,true);
});
