import test from 'node:test';
import assert from 'node:assert/strict';
import {registerMetaOntoOSApplication} from '../src/metaontoos-application-host.mjs';
import {proposalHash,proposalFromHash,observeProposalNavigation} from '../src/application-navigation.mjs';
import {view,publishedApp} from '../../../frontend/packages/workbench/tests/application-fixtures.mjs';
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
 assert.deepEqual(registered.map(t=>t.name),['metaontoos_propose_action','metaontoos_get_proposal','metaontoos_application_catalog','metaontoos_generate_application']);assert.ok(registered.every(t=>t.parameters.additionalProperties===false));
 const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{calls++;assert.equal(init.headers.Cookie,'session=bound');assert.equal(init.headers['x-metaontoos-application-ingress'],'agent');assert.ok(!String(url).includes('/confirm'));return new Response(JSON.stringify({...view,eligibility:{...view.eligibility,canConfirm:false,canExecute:false}}),{headers:{'content-type':'application/json'}});};
 try{const exec={agent:{id:'actual-agent'},signal:new AbortController().signal};const value=await registered[0].execute(view.proposal.request,exec);assert.equal(value.proposal.status,'pending');assert.equal(value.proposalTarget,'/'+proposalHash(view.proposal.id));assert.ok(registered[0].output.render({},value)[0].text.includes('[打开应用中心提案](/#application-proposal='));
  await assert.rejects(()=>registered[0].execute({...view.proposal.request,accountId:'caller'},exec));assert.equal(calls,1);
  live=false;await assert.rejects(()=>registered[1].execute({id:view.proposal.id},exec));assert.equal(calls,1);
 }finally{globalThis.fetch=original;cleanups.forEach(f=>f());}
});
test('authoring tools list real options and generate/publish an app through the agent channel without a proposal',async()=>{
 const registered=[],cleanups=[],binding={cookie:'session=bound',abort:new AbortController()};let live=true,calls=[];
 const ctx={effect:f=>cleanups.push(f()),tools:{register:t=>{registered.push(t);return()=>{};}}};
 registerMetaOntoOSApplication(ctx,{config:{origin:'https://backend.test',token:'private'},origin:'https://workbench.test',bindings:{require:async()=>binding,valid:()=>live},entryPath:'/workbench'});
 const catalog={modelId:'orders-model',modelVersion:'1.0',options:[{key:'["orders","1.0","review","flow"]',label:'订单 v1.0 · 复核 · flow',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',objectName:'订单',actionName:'复核',flowName:'flow'}],truncated:false};
 const builder={version:1,theme:'graphite',pages:[{id:'page-1',title:'复核',blocks:[{id:'block-1',type:'form',title:'提交复核',formId:'form-1'}]}],actions:[{id:'action-1',label:'复核',description:'',formId:'form-1',emphasis:'primary'}],events:[]};
 const published={...publishedApp,publishedVersion:1,builder};
 const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{calls.push({url:String(url),init});assert.equal(init.headers.Cookie,'session=bound');assert.equal(init.headers['x-metaontoos-application-ingress'],'agent');assert.ok(!String(url).includes('/proposals'));return new Response(JSON.stringify(String(url).endsWith('/authoring/catalog')?catalog:{app:published}),{headers:{'content-type':'application/json'}});};
 try{const exec={agent:{id:'actual-agent'},signal:new AbortController().signal};
  const listed=await registered[2].execute({},exec);assert.deepEqual(listed,catalog);assert.ok(registered[2].output.render({},listed)[0].text.includes('可生成应用选项 1 个'));
  await assert.rejects(()=>registered[2].execute({version:'1.0'},exec));assert.equal(calls.length,1);
  const generated=await registered[3].execute({objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',name:'订单复核应用',theme:'azure'},exec);
  assert.equal(generated.app.id,published.id);assert.equal(generated.app.status,'published');assert.ok(calls[0].url.endsWith('/api/application/authoring/catalog'));assert.ok(calls[1].url.endsWith('/apps/generate'));assert.equal(generated.appTarget,'https://workbench.test/workbench?panel=metaontoos-center-APP&app='+published.id);assert.ok(registered[3].output.render({},generated)[0].text.includes('[打开应用](https://workbench.test/workbench?panel=metaontoos-center-APP&app='));
  assert.deepEqual(JSON.parse(calls[1].init.body),{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',name:'订单复核应用',theme:'azure'});
  await assert.rejects(()=>registered[3].execute({objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',publish:'yes'},exec));assert.equal(calls.length,2);
  live=false;await assert.rejects(()=>registered[3].execute({objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow'},exec));assert.equal(calls.length,2);
 }finally{globalThis.fetch=original;cleanups.forEach(f=>f());}
});
test('application transport is a fixed server adapter and invalid values fail closed',()=>{
 for(const applicationTransport of ['human','agent','*','https://arbitrary.invalid']){
  assert.throws(()=>registerMetaOntoOSApplication({effect:()=>assert.fail('must fail before registration')},{config:{applicationTransport},origin:'https://workbench.test',bindings:{}}),/Unsupported application transport/);
 }
});
