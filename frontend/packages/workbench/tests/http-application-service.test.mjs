import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpApplicationService} from '../src/services/http-application-service.ts';
import {selection,request,view,proposalId,succeededView,compensatedView,appId,appDraft,appSummary,publishedApp,retiredApp} from './application-fixtures.mjs';
const response=v=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
test('application sends exact same-origin bounded requests without caller identity',async()=>{
 let actual;const service=createHttpApplicationService({fetch:async(url,init)=>{actual={url,init};return response(view);}});
 assert.deepEqual(await service.create(request),view);
 assert.equal(actual.url,'/metaontoos-platform/application-api/proposals');
 assert.deepEqual(JSON.parse(actual.init.body),request);assert.equal(actual.init.credentials,'same-origin');assert.equal(actual.init.cache,'no-store');
 await assert.rejects(service.create({...request,accountId:'foreign'}));
 assert.throws(()=>createHttpApplicationService({baseUrl:'//foreign.test'}));
});
test('proposal, decision, selection and list responses must match their exact request',async()=>{
 for(const changed of [
  {...view,proposal:{...view.proposal,id:'33333333-3333-4333-8333-333333333333'}},
  {...view,proposal:{...view.proposal,status:'succeeded',result:null}},
  {...view,audit:[{...view.audit[0],proposalId:'33333333-3333-4333-8333-333333333333'}]},
  {...view,proposal:{...view.proposal,targets:[view.proposal.targets[0],view.proposal.targets[0]]}},
 ])await assert.rejects(createHttpApplicationService({fetch:async()=>response(changed)}).read(proposalId),e=>e.code==='INVALID_APPLICATION_RESPONSE');
 await assert.rejects(createHttpApplicationService({fetch:async()=>response({...view,proposal:{...view.proposal,request:{...request,idempotencyKey:'other'}}})}).create(request));
 await assert.rejects(createHttpApplicationService({fetch:async()=>response(view)}).confirm(proposalId,{digest:view.proposal.digest,revision:0,idempotencyKey:'confirm'}));
 await assert.rejects(createHttpApplicationService({fetch:async()=>response({status:'executable',code:'OK',humanConfirmationRequired:true,selection:{...selection,version:'2.0'}})}).capability(selection));
 await assert.rejects(createHttpApplicationService({fetch:async()=>response({request:{limit:20},items:[],nextCursor:null})}).list({limit:1}));
});
test('authoring calls keep exact same-origin bodies and validate revisioned app responses',async()=>{
 const current={id:appId,...appDraft,status:'draft',revision:0,createdAt:'2026-10-20T00:00:00Z',updatedAt:'2026-10-20T00:00:00Z',createdBy:{accountId:'account',principalId:'human'},publishedAt:null,publishedBy:null,publishedDefinition:null,provider:null,retiredAt:null,retiredBy:null};
 let actual;const service=createHttpApplicationService({fetch:async(url,init)=>{actual={url,init};return response({app:current});}});
 assert.deepEqual(await service.appSave({app:appDraft}),{app:current});
 assert.equal(actual.url,'/metaontoos-platform/application-api/apps/save');assert.deepEqual(JSON.parse(actual.init.body),{app:appDraft});
 assert.deepEqual(await service.appGet(appId),{app:current});
 assert.equal(actual.url,`/metaontoos-platform/application-api/apps/${appId}`);assert.equal(actual.init.method,'GET');assert.equal(actual.init.body,undefined);
 const updated={...current,revision:1};const list=createHttpApplicationService({fetch:async(url,init)=>{actual={url,init};return response({request:{limit:20},items:[appSummary],nextCursor:null});}});
 assert.equal((await list.appsList({limit:20})).items[0].id,appId);
 assert.equal(actual.url,'/metaontoos-platform/application-api/apps/list');assert.deepEqual(JSON.parse(actual.init.body),{limit:20});
 const publishing=createHttpApplicationService({fetch:async(url,init)=>{actual={url,init};return response({app:publishedApp});}});
 assert.equal((await publishing.appPublish(appId,{revision:0})).app.status,'published');
 assert.equal(actual.url,`/metaontoos-platform/application-api/apps/${appId}/publish`);assert.deepEqual(JSON.parse(actual.init.body),{revision:0});
 const retiring=createHttpApplicationService({fetch:async(url,init)=>{actual={url,init};return response({app:retiredApp});}});
 assert.equal((await retiring.appRetire(appId,{revision:1})).app.status,'retired');
 assert.equal(actual.url,`/metaontoos-platform/application-api/apps/${appId}/retire`);assert.deepEqual(JSON.parse(actual.init.body),{revision:1});
 await assert.rejects(createHttpApplicationService({fetch:async()=>response({app:{...current,id:'99999999-9999-4999-8999-999999999999'}})}).appGet(appId),e=>e.code==='INVALID_APPLICATION_RESPONSE');
  await assert.rejects(createHttpApplicationService({fetch:async()=>response({app:{...updated,revision:5}})}).appSave({id:appId,revision:0,app:appDraft}),e=>e.code==='INVALID_APPLICATION_RESPONSE');
});
test('authoring responses preserve and validate a persisted builder definition',async()=>{
  const builder={version:1,theme:'graphite',pages:[{id:'page-overview',title:'订单复核',blocks:[{id:'block-1',type:'notice',title:'操作说明',body:'选择记录后提交复核。'}]}],actions:[{id:'action-1',label:'提交复核',description:'形成待确认提案。',formId:'form-1',emphasis:'primary'}],events:[{id:'event-1',trigger:'proposal-created',effect:'notice',message:'提案已生成，等待人工确认。'}]};
  const draft={...appDraft,builder};
  const current={id:appId,...draft,status:'draft',revision:0,createdAt:'2026-10-20T00:00:00Z',updatedAt:'2026-10-20T00:00:00Z',createdBy:{accountId:'account',principalId:'human'},publishedAt:null,publishedBy:null,publishedDefinition:null,provider:null,retiredAt:null,retiredBy:null};
  const service=createHttpApplicationService({fetch:async()=>response({app:current})});
  assert.deepEqual((await service.appSave({app:draft})).app.builder,builder);
  assert.deepEqual((await service.appGet(appId)).app.builder,builder);
  const rewritten={...current,builder:{...builder,pages:[{...builder.pages[0],title:'另一个页面'}]}};
  await assert.rejects(createHttpApplicationService({fetch:async()=>response({app:rewritten})}).appSave({app:draft}),e=>e.code==='INVALID_APPLICATION_RESPONSE');
});
test('compensation is explicit, validated and unknown failures keep one recovery code',async()=>{
 const current=compensatedView(),decision={digest:current.proposal.digest,revision:2,idempotencyKey:'compensate-one'};
 let actual;const service=createHttpApplicationService({fetch:async(url,init)=>{actual={url,init};return response(current);}});
 assert.deepEqual(await service.compensate(proposalId,decision),current);
 assert.equal(actual.url,`/metaontoos-platform/application-api/proposals/${proposalId}/compensate`);assert.deepEqual(JSON.parse(actual.init.body),decision);
 await assert.rejects(createHttpApplicationService({fetch:async()=>{throw new TypeError('secret network details');}}).compensate(proposalId,decision),e=>e.code==='APPLICATION_COMPENSATION_UNKNOWN'&&!e.message.includes('secret'));
 await assert.rejects(createHttpApplicationService({fetch:async()=>response(succeededView())}).compensate(proposalId,decision),e=>e.code==='APPLICATION_COMPENSATION_UNKNOWN');
 await assert.rejects(createHttpApplicationService({fetch:async()=>response(current)}).compensate(proposalId,{...decision,values:[]}),e=>e.message==='INVALID_APPLICATION_CONTRACT');
});
test('version history reads use same-origin GET paths and validate exact snapshots',async()=>{
 const snapshot={...publishedApp,publishedVersion:1,publishedDefinitionVersion:1};
 const version={appId,version:1,appRevision:1,appName:snapshot.name,definition:snapshot.publishedDefinition,definitionVersion:1,provider:snapshot.provider,publishedAt:snapshot.publishedAt,publishedBy:snapshot.publishedBy,snapshot};
 const {snapshot:_,...summary}=version;
 const calls=[];const list={appId,items:[summary]};
 let reply=list;
 const service=createHttpApplicationService({fetch:async(url,init)=>{calls.push({url,init});return response(reply);}});
 assert.deepEqual(await service.appVersions(appId),list);
 assert.equal(calls[0].url,`/metaontoos-platform/application-api/apps/${appId}/versions`);
 assert.equal(calls[0].init.method,'GET');assert.equal(calls[0].init.body,undefined);assert.equal(calls[0].init.credentials,'same-origin');assert.equal(calls[0].init.cache,'no-store');
 reply={version};
 assert.deepEqual(await service.appVersionRead(appId,1),{version});
 assert.equal(calls[1].url,`/metaontoos-platform/application-api/apps/${appId}/versions/1`);
 assert.equal(calls[1].init.method,'GET');assert.equal(calls[1].init.body,undefined);
 // Invalid inputs are rejected before any request is issued.
 const before=calls.length;
 for(const bad of [0,-1,1.5,'1',2147483648,NaN])await assert.rejects(service.appVersionRead(appId,bad),e=>e.message==='INVALID_APPLICATION_CONTRACT',String(bad));
 await assert.rejects(service.appVersions('not-a-uuid'),e=>e.message==='INVALID_APPLICATION_CONTRACT');
 assert.equal(calls.length,before);
 // Mismatched lists or snapshots from the server are rejected rather than rendered.
 for(const [value,expectedVersion] of [
  [{appId,items:[{...summary,version:2},{...summary,version:2}]},1],
  [{appId,items:[{...summary,appId:'99999999-9999-4999-8999-999999999999'}]},1],
  [{appId:'99999999-9999-4999-8999-999999999999',items:[summary]},1],
 ])await assert.rejects(createHttpApplicationService({fetch:async()=>response(value)}).appVersions(appId),e=>e.code==='INVALID_APPLICATION_RESPONSE');
 for(const changed of [
  {version:{...version,version:2}},
  {version:{...version,snapshot:{...snapshot,publishedVersion:2}}},
  {version:{...version,snapshot:{...snapshot,publishedDefinition:'c'.repeat(64)}}},
  {version:{...version,snapshot:null}},
 ])await assert.rejects(createHttpApplicationService({fetch:async()=>response(changed)}).appVersionRead(appId,1),e=>e.code==='INVALID_APPLICATION_RESPONSE');
 assert.deepEqual(await createHttpApplicationService({fetch:async()=>response({appSnapshot:snapshot,run:{id:'77777777-7777-4777-8777-777777777777',appId,appName:snapshot.name,appRevision:1,appVersion:1,appDefinition:snapshot.publishedDefinition,status:'active',revision:0,startedAt:snapshot.publishedAt,updatedAt:snapshot.publishedAt,closedAt:null,eventCount:0,lastTrigger:null,events:[]}})}).runStart({appId}),{appSnapshot:snapshot,run:{id:'77777777-7777-4777-8777-777777777777',appId,appName:snapshot.name,appRevision:1,appVersion:1,appDefinition:snapshot.publishedDefinition,status:'active',revision:0,startedAt:snapshot.publishedAt,updatedAt:snapshot.publishedAt,closedAt:null,eventCount:0,lastTrigger:null,events:[]}});
});
test('late response body is cancelled after service disposal or signal abort',async()=>{
 let release;const stream=new ReadableStream({start(c){release=()=>{c.enqueue(new TextEncoder().encode(JSON.stringify(view)));c.close();};}});
 const service=createHttpApplicationService({fetch:async()=>new Response(stream,{headers:{'Content-Type':'application/json'}})});
 const pending=service.read(proposalId);await new Promise(r=>setTimeout(r,0));service.dispose();
 await assert.rejects(pending,e=>e.name==='AbortError');
 await assert.rejects(service.read(proposalId),e=>e.name==='AbortError');
});
test('unknown transport retains explicit recovery and safe server errors',async()=>{
 const service=createHttpApplicationService({fetch:async()=>{throw new TypeError('secret network details');}});
 await assert.rejects(service.execute(proposalId,{digest:view.proposal.digest,revision:1,idempotencyKey:'same-key'}),e=>e.code==='APPLICATION_COMMIT_UNKNOWN'&&!e.message.includes('secret'));
 const denied=createHttpApplicationService({fetch:async()=>new Response(JSON.stringify({code:'APPLICATION_CONFIRM_GROUP_REQUIRED',message:'无权限'}),{status:403,headers:{'Content-Type':'application/json'}})});
 await assert.rejects(denied.confirm(proposalId,{digest:view.proposal.digest,revision:0,idempotencyKey:'confirm'}),e=>e.status===403&&e.code==='APPLICATION_CONFIRM_GROUP_REQUIRED');
});
test('a malformed successful execute response is an unknown outcome requiring same-key reconciliation',async()=>{
 const service=createHttpApplicationService({fetch:async()=>response(view)});
 await assert.rejects(service.execute(proposalId,{digest:view.proposal.digest,revision:1,idempotencyKey:'same-key'}),e=>e.code==='APPLICATION_COMMIT_UNKNOWN');
});
test('wrong or missing successful execute Content-Type is unknown even with an otherwise valid receipt',async t=>{
 const decision={digest:view.proposal.digest,revision:1,idempotencyKey:'same-key'},receipt=succeededView();
 assert.deepEqual(await createHttpApplicationService({fetch:async()=>response(receipt)}).execute(proposalId,decision),receipt);
 for(const type of ['text/html',null])await t.test(type??'missing',async()=>{
  const service=createHttpApplicationService({fetch:async()=>{const value=new Response(new TextEncoder().encode(JSON.stringify(receipt)),{headers:type?{'Content-Type':type}:{}});assert.equal(value.headers.get('content-type'),type);return value;}});
  await assert.rejects(service.execute(proposalId,decision),e=>e.code==='APPLICATION_COMMIT_UNKNOWN');
 });
});
test('execute observation controls retain body uncertainty, authoritative rejection and identity abort',async t=>{
 const decision={digest:view.proposal.digest,revision:1,idempotencyKey:'same-key'};
 for(const [name,make]of [['invalid JSON',()=>new Response('{invalid',{headers:{'Content-Type':'application/json'}})],['oversized body',()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'2097153'}})],['invalid UTF-8',()=>new Response(new Uint8Array([255]),{headers:{'Content-Type':'application/json'}})]])await t.test(name,async()=>{await assert.rejects(createHttpApplicationService({fetch:async()=>make()}).execute(proposalId,decision),e=>e.code==='APPLICATION_COMMIT_UNKNOWN');});
 await t.test('authoritative JSON 403',async()=>{await assert.rejects(createHttpApplicationService({fetch:async()=>new Response(JSON.stringify({code:'APPLICATION_CONFIRM_GROUP_REQUIRED',message:'无权限'}),{status:403,headers:{'Content-Type':'application/json'}})}).execute(proposalId,decision),e=>e.status===403&&e.code==='APPLICATION_CONFIRM_GROUP_REQUIRED');});
 await t.test('discarded identity abort',async()=>{let release;const service=createHttpApplicationService({fetch:async()=>new Promise(r=>release=r)}),pending=service.execute(proposalId,decision);service.dispose();release(new Response('{}',{headers:{'Content-Type':'text/html'}}));await assert.rejects(pending,e=>e.name==='AbortError');});
});
