import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {bindRecognitionSession,recognitionTaskFromHash,observeRecognitionNavigation} from '../src/recognition-navigation.mjs';
test('navigation accepts exact safe task hash, refresh and hash change',()=>{
 assert.equal(recognitionTaskFromHash('#ontology-recognition=task-1'),'task-1');for(const hash of ['#ontology-recognition=%2fetc','https://hostile/#ontology-recognition=a','#ontology-recognition=a&url=evil'])assert.equal(recognitionTaskFromHash(hash),undefined);
 const target=new EventTarget();target.location={hash:'#ontology-recognition=task-1'};const seen=[];const dispose=observeRecognitionNavigation(target,id=>seen.push(id));assert.deepEqual(seen,['metaontoos-center-ONTO']);target.dispatchEvent(new Event('hashchange'));assert.equal(seen.length,2);dispose();target.dispatchEvent(new Event('hashchange'));assert.equal(seen.length,2);
});
test('binding observer uses raw native id and rejects stale identity/session completions, retrying cold sessions',async()=>{
 let id='raw-native',identity='admin',listener,calls=0;const source={getSnapshot:()=>({key:id}),subscribe:value=>{listener=value;return ()=>{listener=undefined;}}};const states=[],bodies=[];
 const bridge=bindRecognitionSession({source,identityKey:()=>identity,retryMs:1,onState:value=>states.push(value),fetch:async(_url,options)=>{bodies.push(JSON.parse(options.body));calls++;return new Response(JSON.stringify({bound:calls>1}),{status:calls===1?409:200});}});await delay(20);assert.equal(calls,2);assert.deepEqual(bodies,[{sessionId:'raw-native'},{sessionId:'raw-native'}]);assert.equal(states[0].bound,true);
 id='new-native';listener();identity=undefined;bridge.update();await delay(5);assert.equal(states.length,1);bridge.dispose();assert.equal(listener,undefined);
});
