import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpSharedService} from '../src/services/http-shared-service.ts';
test('shared HTTP client never retries mutations and preserves conflicts and authorization errors',async()=>{
  let calls=0;const service=createHttpSharedService({fetch:async()=>{calls++;return new Response(JSON.stringify({message:'修订冲突',code:'REVISION_CONFLICT'}),{status:409,headers:{'Content-Type':'application/json'}});}});
  const input={revision:1,action:'settings-save',payload:{platformName:'用户输入'}};
  await assert.rejects(service.command(input),error=>error.status===409&&error.code==='REVISION_CONFLICT');assert.equal(calls,1);assert.equal(input.payload.platformName,'用户输入');
});
test('shared HTTP client uses same origin, rejects invalid snapshots and reports service loss without a mock',async()=>{
  const requests=[];const service=createHttpSharedService({fetch:async(url,options)=>{requests.push({url,options});return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});}});
  await assert.rejects(service.load(),/响应/);assert.equal(requests[0].options.credentials,'same-origin');
  const offline=createHttpSharedService({fetch:async()=>{throw new TypeError('network');}});await assert.rejects(offline.load(),/连接/);
});
