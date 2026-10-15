import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorRecognitionTask} from '../src/features/ontology/recognition/analysis-monitor.ts';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('analysis monitor recovers temporary connection loss and never overlaps progress reads',async()=>{
 let reads=0,active=0,maxActive=0;const seen=[],connections=[];
 let done;const finished=new Promise(resolve=>done=resolve);
 const stop=monitorRecognitionTask({get:async()=>{active++;maxActive=Math.max(maxActive,active);await delay(8);active--;reads++;if(reads<=2)throw Object.assign(Error('offline'),{status:503});return {id:'one',revision:reads,status:reads===3?'running':'ready'};}},'one',{onTask:value=>{seen.push(value.status);if(value.status==='ready')done();},onConnection:value=>connections.push(value),onFatal:error=>{throw error;}},{intervalMs:2,maxRetryMs:4});
 try{await Promise.race([finished,delay(1000).then(()=>{throw Error('monitor did not recover');})]);assert.deepEqual(seen,['running','ready']);assert.equal(maxActive,1);assert.ok(connections.includes(true));assert.equal(connections.at(-1),false);assert.equal(reads,4);}finally{stop();}
});
test('analysis monitor stops on authorization loss and does not retry a forbidden read',async()=>{
 let reads=0,received;const stop=monitorRecognitionTask({get:async()=>{reads++;throw Object.assign(Error('forbidden'),{status:403});}},'one',{onTask:()=>assert.fail('forbidden task must not be shown'),onConnection:()=>{},onFatal:e=>received=e},{intervalMs:1,maxRetryMs:2});
 await delay(20);stop();assert.equal(reads,1);assert.equal(received.status,403);
});
test('disposing an analysis monitor aborts its read and ignores late responses',async()=>{
 let signal,release,seen=0;const response=new Promise(resolve=>release=resolve);
 const stop=monitorRecognitionTask({get:async(_id,value)=>{signal=value;return response;}},'one',{onTask:()=>seen++,onConnection:()=>{},onFatal:()=>seen++},{intervalMs:1,maxRetryMs:2});
 stop();assert.equal(signal.aborted,true);release({id:'one',status:'ready'});await delay(10);assert.equal(seen,0);
});

for(const status of [404,422])test(`analysis monitor stops on permanent ${status} failures`,async()=>{
 let reads=0,received;const stop=monitorRecognitionTask({get:async()=>{reads++;throw Object.assign(Error('invalid request'),{status});}},'one',{onTask:()=>assert.fail('invalid task must not be shown'),onConnection:()=>{},onFatal:e=>received=e},{intervalMs:1,maxRetryMs:2});
 await delay(20);stop();assert.equal(reads,1);assert.equal(received.status,status);
});

test('analysis monitor stops on invalid protocol payloads rather than retrying as a connection outage',async()=>{
 let reads=0,received;const stop=monitorRecognitionTask({get:async()=>{reads++;throw Object.assign(Error('invalid payload'),{retryable:false});}},'one',{onTask:()=>assert.fail('invalid task must not be shown'),onConnection:()=>{},onFatal:e=>received=e},{intervalMs:1,maxRetryMs:2});
 await delay(20);stop();assert.equal(reads,1);assert.equal(received.retryable,false);
});

test('analysis monitor keeps reading when the consumer rejects a stale terminal observation',async()=>{
 let reads=0,done;const seen=[],finished=new Promise(resolve=>done=resolve);
 const stop=monitorRecognitionTask({get:async()=>({id:'one',revision:++reads,status:reads===2?'running':'ready'})},'one',{onTask:value=>{seen.push(value.status);if(reads===1)return true;if(reads===3){done();return false;}return true;},onConnection:()=>{},onFatal:error=>{throw error;}},{intervalMs:1,maxRetryMs:2});
 try{await Promise.race([finished,delay(500).then(()=>{throw Error('monitor stopped at a stale result');})]);assert.deepEqual(seen,['ready','running','ready']);}finally{stop();}
});

for(const status of [408,429])test(`analysis monitor retries recoverable ${status} failures`,async()=>{
 let reads=0,done;const finished=new Promise(resolve=>done=resolve);
 const stop=monitorRecognitionTask({get:async()=>{if(++reads===1)throw Object.assign(Error('try again'),{status});return {id:'one',status:'ready'};}},'one',{onTask:()=>done(),onConnection:()=>{},onFatal:error=>{throw error;}},{intervalMs:1,maxRetryMs:2});
 try{await finished;assert.equal(reads,2);}finally{stop();}
});
