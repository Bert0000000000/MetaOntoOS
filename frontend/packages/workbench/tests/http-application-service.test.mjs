import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpApplicationService} from '../src/services/http-application-service.ts';
import {selection,request,view,proposalId} from './application-fixtures.mjs';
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
