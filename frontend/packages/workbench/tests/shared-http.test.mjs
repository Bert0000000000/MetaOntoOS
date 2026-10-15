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
const flags={plan:true,goal:false,subagents:true,agentTeams:false,mcp:true,webSearch:true,webFetch:false,fileEditing:true,shell:true,backgroundJobs:false,sessionLog:false};
const runtime={status:'applied',publishedVersion:3,appliedVersion:3,checkedAt:'2026-10-15T00:00:00Z',appliedAt:'2026-10-15T00:00:00Z',scope:'new-sessions',message:'已读回',flags,features:Object.keys(flags).map(id=>({id,availableIn:['standard'],detail:'作用于新会话'}))};
test('dsh runtime is read from the host route with same-origin credentials and cancellable no-store GET',async()=>{
  const requests=[],abort=new AbortController();
  const service=createHttpSharedService({fetch:async(url,options)=>{requests.push({url,options});return Response.json(runtime);}});
  assert.equal(typeof service.dshRuntime,'function');
  assert.deepEqual(await service.dshRuntime(abort.signal),runtime);
  assert.equal(requests[0].url,'/metaontoos-platform/dsh-runtime');
  assert.equal(requests[0].options.method,'GET');assert.equal(requests[0].options.credentials,'same-origin');assert.equal(requests[0].options.cache,'no-store');assert.equal(requests[0].options.signal,abort.signal);
});
test('dsh runtime rejects malformed status, invalid flags and incomplete feature scope instead of showing success',async()=>{
  for(const value of [{...runtime,scope:'all-sessions'},{...runtime,publishedVersion:-1},{...runtime,flags:{...flags,mcp:'true'}},{...runtime,features:[]},{...runtime,features:[...runtime.features.slice(1),runtime.features[1]]},{}]){
    const service=createHttpSharedService({fetch:async()=>Response.json(value)});
    assert.equal(typeof service.dshRuntime,'function');await assert.rejects(service.dshRuntime(),/运行状态.*无效/);
  }
  const abort=new AbortController(),reason=new DOMException('Aborted','AbortError');abort.abort();
  const service=createHttpSharedService({fetch:async()=>{throw reason;}});
  assert.equal(typeof service.dshRuntime,'function');await assert.rejects(service.dshRuntime(abort.signal),error=>error===reason);
});
test('runtime startup and failure can omit feature scopes without masquerading as applied',async()=>{
  for(const status of ['not-connected','applying','error']){
    const value={...runtime,status,publishedVersion:null,appliedVersion:null,checkedAt:null,appliedAt:null,flags:null,features:[]};
    const service=createHttpSharedService({fetch:async()=>Response.json(value)});assert.deepEqual(await service.dshRuntime(),value);
  }
});
