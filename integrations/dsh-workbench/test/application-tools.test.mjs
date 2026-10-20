import test from 'node:test';
import assert from 'node:assert/strict';
import {registerMetaOntoOSApplication} from '../src/metaontoos-application-host.mjs';
import {proposalHash,proposalFromHash,observeProposalNavigation} from '../src/application-navigation.mjs';
import {view} from '../../../frontend/packages/workbench/tests/application-fixtures.mjs';
test('proposal navigation accepts only a canonical authority-free current-origin root fragment',()=>{
 assert.equal(proposalFromHash(proposalHash(view.proposal.id)),view.proposal.id);
 for(const bad of ['#application-proposal='+view.proposal.id+'&execute=true','#application-proposal=%2F'+view.proposal.id,'#application-proposal=AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'])assert.equal(proposalFromHash(bad),null);
 const handlers={},selected=[];const target={location:{origin:'https://example.test',hash:'',pathname:'/'},addEventListener:(k,v)=>handlers[k]=v,removeEventListener:k=>delete handlers[k],dispatchEvent:()=>{}};
 const stop=observeProposalNavigation(target,id=>selected.push(id));let prevented=0;
 const click=href=>handlers.click({button:0,target:{closest:()=>({getAttribute:()=>href,hasAttribute:()=>false})},preventDefault(){prevented++;},stopImmediatePropagation(){}});
 for(const href of ['https://evil.test/'+proposalHash(view.proposal.id),'https://example.test/?x=1'+proposalHash(view.proposal.id),'https://example.test/%2e%2e/'+proposalHash(view.proposal.id)])click(href);
 assert.equal(prevented,0);click('/'+proposalHash(view.proposal.id));assert.equal(prevented,1);handlers.hashchange();assert.deepEqual(selected,['metaontoos-center-APP']);stop();assert.equal(Object.keys(handlers).length,0);
});
test('registered Agent tools borrow binding, validate response and offer no confirmation or execution',async()=>{
 const registered=[],cleanups=[],binding={cookie:'session=bound',abort:new AbortController()};let live=true,calls=0;
 const ctx={effect:f=>cleanups.push(f()),tools:{register:t=>{registered.push(t);return()=>{};}}};
 registerMetaOntoOSApplication(ctx,{config:{origin:'https://backend.test',token:'private'},origin:'https://workbench.test',bindings:{require:async()=>binding,valid:()=>live}});
 assert.deepEqual(registered.map(t=>t.name),['metaontoos_propose_action','metaontoos_get_proposal']);assert.ok(registered.every(t=>t.parameters.additionalProperties===false));
 const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{calls++;assert.equal(init.headers.Cookie,'session=bound');assert.equal(init.headers['x-metaontoos-application-ingress'],'agent');assert.ok(!String(url).includes('/confirm'));return new Response(JSON.stringify({...view,eligibility:{...view.eligibility,canConfirm:false,canExecute:false}}),{headers:{'content-type':'application/json'}});};
 try{const exec={agent:{id:'actual-agent'},signal:new AbortController().signal};const value=await registered[0].execute(view.proposal.request,exec);assert.equal(value.proposal.status,'pending');assert.equal(value.proposalTarget,'/'+proposalHash(view.proposal.id));assert.ok(registered[0].output.render({},value)[0].text.includes('[打开应用中心提案](/#application-proposal='));
  await assert.rejects(()=>registered[0].execute({...view.proposal.request,accountId:'caller'},exec));assert.equal(calls,1);
  live=false;await assert.rejects(()=>registered[1].execute({id:view.proposal.id},exec));assert.equal(calls,1);
 }finally{globalThis.fetch=original;cleanups.forEach(f=>f());}
});
test('application transport is a fixed server adapter and invalid values fail closed',()=>{
 for(const applicationTransport of ['human','agent','*','https://arbitrary.invalid']){
  assert.throws(()=>registerMetaOntoOSApplication({effect:()=>assert.fail('must fail before registration')},{config:{applicationTransport},origin:'https://workbench.test',bindings:{}}),/Unsupported application transport/);
 }
});
