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
test('shared snapshot rejects a malformed brand block instead of applying unchecked assets',async()=>{
  const state={schemaVersion:1,revision:1,updatedAt:'2026-10-18T00:00:00.000Z',members:[],groups:[],resources:[],roles:[],policies:[],credentials:[],retiredCredentialIds:[],identity:{draft:{sessionMinutes:120},effective:{sessionMinutes:120},version:1},settings:{draft:{platformName:'HuntianOS',timezone:'Asia/Shanghai',language:'zh-CN',concurrency:5,notification:'in-app'},effective:{platformName:'HuntianOS',timezone:'Asia/Shanghai',language:'zh-CN',concurrency:5,notification:'in-app'},version:1,overrides:[],draftOverrides:[]},dsh:{draft:{},effective:{},version:1},brand:{draft:{platformName:'HuntianOS',headline:'新的起点',badge:'预览版',iconSvg:'',wordmarkSvg:''},effective:null,version:0}};
  const service=createHttpSharedService({fetch:async()=>Response.json({state:{...state,brand:{draft:{platformName:'HuntianOS'},effective:null,version:0}},operatorId:'operator',canManage:false,runtime:{dsh:'host-managed',identity:'host-bound'}})});
  await assert.rejects(service.load(),/品牌/);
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
const version={current:'0.2.1-alpha.2',packageName:'@deepseek-ai/dsh',registry:'npm',status:'update-available',checkedAt:'2026-10-17T00:00:00Z',official:[{tag:'latest',version:'0.2.0-rc.2'},{tag:'next',version:'0.2.1-rc.2'},{tag:'alpha',version:'0.2.1-alpha.5'}],recommended:{tag:'alpha',version:'0.2.1-alpha.5'},updateAvailable:true,message:'官方 alpha 通道有更新版本 0.2.1-alpha.5；当前为 0.2.1-alpha.2。',error:null,autoCheck:{enabled:false,intervalMinutes:360,nextCheckAt:null},updatedAt:'2026-10-17T00:00:00Z',persistence:'saved'};
test('dsh version status reads, forces an official check and saves the auto-check task',async()=>{
  const requests=[],abort=new AbortController();
  const service=createHttpSharedService({fetch:async(url,options)=>{requests.push({url,options});return Response.json({...version,autoCheck:{...version.autoCheck,enabled:options.method==='POST'?JSON.parse(options.body).autoCheck:false}});}});
  assert.deepEqual(await service.dshVersion(abort.signal),version);
  assert.equal(requests[0].url,'/metaontoos-platform/dsh-version');assert.equal(requests[0].options.method,'GET');assert.equal(requests[0].options.signal,abort.signal);
  await service.checkDshVersion();assert.equal(requests[1].url,'/metaontoos-platform/dsh-version?check=1');
  const saved=await service.setDshAutoCheck({autoCheck:true});assert.equal(requests[2].options.method,'POST');assert.deepEqual(JSON.parse(requests[2].options.body),{autoCheck:true});assert.equal(saved.autoCheck.enabled,true);
});
test('dsh version status rejects malformed channel, date, setting and update claims',async()=>{
  for(const value of [
    {...version,packageName:'other'},
    {...version,status:'unknown'},
    {...version,checkedAt:'not-a-date'},
    {...version,official:[{tag:'alpha',version:'0.2.1-alpha.5'},{tag:'alpha',version:'0.2.1-alpha.6'}]},
    {...version,recommended:{tag:'alpha',version:'latest'}},
    {...version,autoCheck:{enabled:'yes',intervalMinutes:360,nextCheckAt:null}},
    {...version,persistence:'unknown'},
    {...version,updatedAt:'not-a-date'},
    {...version,updatedAt:null},
    {...version,status:'current'},
    {...version,updateAvailable:false},
  ]){
    const service=createHttpSharedService({fetch:async()=>Response.json(value)});
    await assert.rejects(service.dshVersion(),/版本状态.*无效/);
  }
});
const updateStatus={currentImage:'sha256:'+'a'.repeat(64),target:{version:'0.2.1-alpha.5',tag:'metaontoos-personal-dsh:0.2.1-alpha.5',imageId:'sha256:'+'b'.repeat(64)},available:true,current:false,message:'找到更新镜像。'};
const updateResult={status:'updated',version:'0.2.1-alpha.5',tag:'metaontoos-personal-dsh:0.2.1-alpha.5',imageId:'sha256:'+'b'.repeat(64)};
test('dsh update preflight and apply use the same-origin host route with an exact version',async()=>{
  const requests=[],service=createHttpSharedService({fetch:async(url,options)=>{requests.push({url,options});return Response.json(options.method==='GET'?updateStatus:updateResult);}});
  assert.deepEqual(await service.dshUpdateStatus('0.2.1-alpha.5'),updateStatus);
  assert.equal(requests[0].url,'/metaontoos-platform/dsh-update?version=0.2.1-alpha.5');assert.equal(requests[0].options.method,'GET');
  assert.deepEqual(await service.applyDshUpdate('0.2.1-alpha.5'),updateResult);
  assert.equal(requests[1].options.method,'POST');assert.deepEqual(JSON.parse(requests[1].options.body),{version:'0.2.1-alpha.5'});
});
test('dsh update status and result reject malformed images and inconsistent availability',async()=>{
  for(const value of [
    {...updateStatus,currentImage:'not-an-image'},
    {...updateStatus,target:{...updateStatus.target,imageId:'not-an-image'}},
    {...updateStatus,target:{...updateStatus.target,imageId:updateStatus.currentImage}},
    {...updateStatus,current:true,target:null,available:false},
    {...updateStatus,available:false},
  ]){
    const service=createHttpSharedService({fetch:async()=>Response.json(value)});
    await assert.rejects(service.dshUpdateStatus('0.2.1-alpha.5'),/更新.*响应无效/);
  }
  for(const value of [{...updateResult,status:'unknown'},{...updateResult,imageId:'bad'}]){
    const service=createHttpSharedService({fetch:async()=>Response.json(value)});
    await assert.rejects(service.applyDshUpdate('0.2.1-alpha.5'),/更新.*响应无效/);
  }
});
