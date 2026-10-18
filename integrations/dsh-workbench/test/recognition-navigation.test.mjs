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
test('binding observer uses raw native id and rejects stale identity/session completions, retrying cold sessions',async()=>{
 let id='raw-native',identity='admin',listener,calls=0;const source={getSnapshot:()=>({key:id}),subscribe:value=>{listener=value;return ()=>{listener=undefined;}}};const states=[],bodies=[];
 const bridge=bindRecognitionSession({source,identityKey:()=>identity,retryMs:1,onState:value=>states.push(value),fetch:async(_url,options)=>{bodies.push(JSON.parse(options.body));calls++;return new Response(JSON.stringify({bound:calls>1}),{status:calls===1?409:200});}});await delay(20);assert.equal(calls,2);assert.deepEqual(bodies,[{sessionId:'raw-native'},{sessionId:'raw-native'}]);assert.equal(states[0].bound,true);
 id='new-native';listener();identity=undefined;bridge.update();await delay(5);assert.equal(states.length,1);bridge.dispose();assert.equal(listener,undefined);
});
