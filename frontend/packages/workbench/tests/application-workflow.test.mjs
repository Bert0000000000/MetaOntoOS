import test from 'node:test';
import assert from 'node:assert/strict';
import {ApplicationWorkflow} from '../src/features/application/application-workflow.ts';
import {view,proposalId,succeededView} from './application-fixtures.mjs';
import {createHttpApplicationService} from '../src/services/http-application-service.ts';
const confirmed=()=>({...structuredClone(view),proposal:{...structuredClone(view.proposal),status:'confirmed',revision:1,confirmation:{accountId:'account',principalId:'human',sessionId:'session',at:'2026-10-20T00:00:00Z',expiresAt:'2099-10-20T00:10:00Z',digest:view.proposal.digest}},eligibility:{...view.eligibility,canConfirm:false,canExecute:true}});
test('selection immediately discards confirmation evidence and ignores late old details',async()=>{
 let release;const workflow=new ApplicationWorkflow({read:async id=>id===proposalId?new Promise(r=>release=r):{...view,proposal:{...view.proposal,id}}});
 const old=workflow.select(proposalId);await workflow.select('33333333-3333-4333-8333-333333333333');release(view);await old;
 assert.equal(workflow.getSnapshot().view.proposal.id,'33333333-3333-4333-8333-333333333333');
 workflow.dispose();assert.equal(workflow.getSnapshot().view,null);
});
test('changing the selected action clears decision evidence and cancels its pending detail read',async()=>{
 let release;const workflow=new ApplicationWorkflow({read:async()=>new Promise(r=>release=r)});const pending=workflow.select(proposalId);workflow.clear();release(view);await pending;assert.equal(workflow.getSnapshot().view,null);assert.equal(workflow.getSnapshot().id,null);
});
test('only current eligible proposal can confirm and explicit execute is separate',async()=>{
 let confirmations=0,executions=0;const workflow=new ApplicationWorkflow({read:async()=>view,confirm:async()=>{confirmations++;return confirmed();},execute:async()=>{executions++;throw Error('unused');}});
 await workflow.confirm();assert.equal(confirmations,0);
 await workflow.select(proposalId);await workflow.confirm();assert.equal(confirmations,1);assert.equal(executions,0);
});
test('unknown result recovers by read and retry uses exactly the original decision across reconstruction',async()=>{
 const decisions=[];const service={read:async()=>confirmed(),execute:async(id,input)=>{decisions.push(input);throw Object.assign(Error('unknown'),{code:'APPLICATION_COMMIT_UNKNOWN'});}};
 const workflow=new ApplicationWorkflow(service);await workflow.select(proposalId);await workflow.execute();assert.equal(workflow.getSnapshot().unknown,true);
 await workflow.execute();assert.equal(decisions.length,1,'read reconciliation required before retry');
 await workflow.recover();await workflow.execute();assert.deepEqual(decisions[1],decisions[0]);
 const fresh=new ApplicationWorkflow(service);await fresh.select(proposalId);await fresh.execute();assert.deepEqual(decisions[2],decisions[0]);
});
test('denial/stale errors discard authority; disposed generation cannot publish a late error',async()=>{
 for(const code of ['APPLICATION_PROPOSAL_STALE','APPLICATION_PROPOSAL_EXPIRED','APPLICATION_CONFIRM_GROUP_REQUIRED']){
  const workflow=new ApplicationWorkflow({read:async()=>view,confirm:async()=>{throw Object.assign(Error(code),{code});}});
  await workflow.select(proposalId);await workflow.confirm();assert.equal(workflow.getSnapshot().view,null);assert.equal(workflow.getSnapshot().error.code,code);
 }
 let fail;const workflow=new ApplicationWorkflow({read:async()=>new Promise((_,r)=>fail=r)});const pending=workflow.select(proposalId);workflow.dispose();fail(Error('old 401'));await pending;assert.equal(workflow.getSnapshot().error,null);
});
test('untrusted successful HTTP type keeps workflow unknown until readback and resumes only the same execution key',async t=>{
 for(const type of ['text/html',null])await t.test(type??'missing',async()=>{
  let reads=0;const decisions=[],receipt=succeededView();
  const service=createHttpApplicationService({fetch:async(url,init)=>{if(init.method==='GET'){reads++;return new Response(JSON.stringify(confirmed()),{headers:{'Content-Type':'application/json'}});}assert.ok(url.endsWith('/execute'));decisions.push(JSON.parse(init.body));return new Response(new TextEncoder().encode(JSON.stringify(receipt)),{headers:decisions.length===1?(type?{'Content-Type':type}:{}):{'Content-Type':'application/json'}});}}),workflow=new ApplicationWorkflow(service);
  try{await workflow.select(proposalId);await workflow.execute();assert.equal(workflow.getSnapshot().unknown,true);assert.equal(workflow.getSnapshot().error.code,'APPLICATION_COMMIT_UNKNOWN');assert.equal(workflow.getSnapshot().view.proposal.status,'confirmed');
   await workflow.execute();assert.equal(decisions.length,1,'unknown must not retry before an authoritative read');assert.equal(reads,1);
   await workflow.recover();assert.equal(reads,2);assert.equal(workflow.getSnapshot().unknown,false);assert.equal(workflow.getSnapshot().view.proposal.status,'confirmed');await workflow.execute();assert.equal(decisions.length,2);assert.deepEqual(decisions[1],decisions[0]);assert.equal(workflow.getSnapshot().view.proposal.status,'succeeded');
  }finally{workflow.dispose();service.dispose();}
 });
});
