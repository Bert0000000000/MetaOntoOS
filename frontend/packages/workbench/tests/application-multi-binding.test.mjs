import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {applicationAppBindings,applicationBindingForId,applicationFormBinding,applicationPageBinding,validateApplicationAppDraft} from '../src/contracts/application.mjs';
import {validateApplicationResponse} from '../src/contracts/application-response.mjs';
import {appendBindingToBuilder,upgradeToMultiBuilder} from '../src/features/application/application-builder.ts';
import {appId,publishedApp} from './application-fixtures.mjs';

const require=createRequire(import.meta.url);
const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
const output={objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow-review'};
const invoice={objectId:'invoices',objectVersion:'2.0',actionId:'approve',flowId:'flow-approve'};
const bindings=[{id:'binding-orders',...output},{id:'binding-invoices',...invoice}];
const v2Draft={
 name:'双绑定业务工作台',description:'订单复核与发票审批共用一个应用',modelId:'orders-model',modelVersion:'1.0',...output,
 forms:[
  {id:'form-invoice',name:'发票审批表单',bindingId:'binding-invoices',fields:[{propertyId:'status',label:'发票审批状态（表单）',required:true}]},
  {id:'form-order',name:'订单复核表单',bindingId:'binding-orders',fields:[{propertyId:'review',label:'订单复核状态（表单）',required:true}]},
 ],
 tasks:[{id:'task-invoice',name:'审批发票',formId:'form-invoice'},{id:'task-order',name:'复核订单',formId:'form-order'}],
 builder:{version:2,theme:'graphite',bindings,
  // Put the second binding first so the runtime proves it resolves pages by bindingId, not by the app's primary tuple.
  pages:[
   {id:'page-invoice',title:'发票审批',bindingId:'binding-invoices',blocks:[{id:'block-invoice-table',type:'table',title:'待审批发票',columns:['status'],pageSize:10},{id:'block-invoice-form',type:'form',title:'提交审批',formId:'form-invoice'}]},
   {id:'page-order',title:'订单复核',bindingId:'binding-orders',blocks:[{id:'block-order-table',type:'table',title:'待复核订单',columns:['review'],pageSize:10},{id:'block-order-form',type:'form',title:'提交复核',formId:'form-order'}]},
  ],
  actions:[
   {id:'action-invoice',label:'提交发票审批',description:'',formId:'form-invoice',emphasis:'primary'},
   {id:'action-order',label:'提交订单复核',description:'',formId:'form-order',emphasis:'primary'},
  ],
  events:[{id:'event-open',trigger:'app-open',effect:'notice',message:'应用已打开'}],
 },
};
function changed(mutate){const copy=structuredClone(v2Draft);mutate(copy);return copy;}

test('builder v2 publishes pages and forms only through declared bindings and keeps the primary tuple aligned',()=>{
 assert.deepEqual(validateApplicationAppDraft(v2Draft),v2Draft,'valid multi-binding draft is preserved exactly');
 const invalid=[
  changed(draft=>draft.builder.bindings=[]),
  changed(draft=>draft.builder.bindings=[...draft.builder.bindings,...Array.from({length:5},(_,index)=>({id:`extra-${index}`,...output,objectId:`object-${index}`}))]),
  changed(draft=>draft.builder.bindings[1].id='binding-orders'),
  changed(draft=>draft.builder.bindings[1]={...draft.builder.bindings[1],...output}),
  changed(draft=>draft.builder.pages[0].bindingId='missing'),
  changed(draft=>draft.forms[0].bindingId='missing'),
  changed(draft=>draft.forms[0].bindingId='binding-orders'),
  changed(draft=>draft.builder.pages[0].blocks[1].formId='form-order'),
  changed(draft=>draft.builder.pages=draft.builder.pages.filter(page=>page.bindingId!=='binding-orders')),
  changed(draft=>draft.builder.actions=draft.builder.actions.filter(action=>action.formId!=='form-order')),
  changed(draft=>draft.builder.bindings=[draft.builder.bindings[1],draft.builder.bindings[0]]),
 ];
 invalid.forEach((draft,index)=>assert.throws(()=>validateApplicationAppDraft(draft),/INVALID_APPLICATION_CONTRACT/,`invalid builder case ${index+1}`));
});

test('v1 apps keep their synthetic primary binding while v2 pages and forms resolve their own bindings',()=>{
 const legacy={...v2Draft,forms:[{id:'form-1',name:'旧表单',fields:[{propertyId:'review',label:'复核',required:true}]}],builder:undefined};
 assert.deepEqual(applicationAppBindings(legacy),[{id:'primary',...output}]);
 assert.equal(applicationPageBinding(legacy,{bindingId:'anything'}).id,'primary');
 assert.equal(applicationFormBinding(legacy,{bindingId:'anything'}).id,'primary');
 assert.deepEqual(applicationAppBindings(v2Draft),bindings);
 assert.equal(applicationPageBinding(v2Draft,v2Draft.builder.pages[0]).id,'binding-invoices');
 assert.equal(applicationFormBinding(v2Draft,v2Draft.forms[1]).id,'binding-orders');
 assert.equal(applicationBindingForId(v2Draft,'missing'),null);
});

test('adding a bound action strips editor-only model metadata before the save contract sees it',()=>{
 const legacy={version:1,theme:'graphite',pages:[{id:'page-order',title:'订单复核',blocks:[{id:'block-order-form',type:'form',title:'提交复核',formId:'form-order'}]}],actions:[{id:'action-order',label:'提交复核',description:'',formId:'form-order',emphasis:'primary'}],events:[]};
 const upgraded=upgradeToMultiBuilder(legacy,[{id:'form-order',name:'订单表单',fields:[{propertyId:'review',label:'复核',required:true}]}],output);
 const generated={forms:[{id:'form-1',name:'发票表单',fields:[{propertyId:'status',label:'审批状态',required:true}]}],tasks:[{id:'task-1',name:'提交审批',formId:'form-1'}],builder:{version:1,theme:'graphite',pages:[{id:'page-1',title:'发票审批',blocks:[{id:'block-1',type:'form',title:'提交审批',formId:'form-1'}]}],actions:[{id:'action-1',label:'审批发票',description:'',formId:'form-1',emphasis:'primary'}],events:[]}};
 const next=appendBindingToBuilder(upgraded,{...invoice,modelId:'orders-model',modelVersion:'1.0'},generated);
 assert.deepEqual(next.builder.bindings,[{id:'binding-1',...output},{id:'binding-2',...invoice}]);
 const draft={name:'双绑定应用',description:'',modelId:'orders-model',modelVersion:'1.0',...output,forms:next.forms,tasks:next.builder.actions.map((entry,index)=>({id:`task-${index+1}`,name:`执行任务 ${index+1}`,formId:entry.formId})),builder:next.builder};
 assert.deepEqual(validateApplicationAppDraft(draft),draft);
});

test('published v2 responses expose per-binding frozen fingerprints and reject forged binding evidence',()=>{
 const published={...v2Draft,id:appId,status:'published',revision:1,createdAt:'2026-10-20T00:00:00Z',updatedAt:'2026-10-20T00:05:00Z',createdBy:{accountId:'account',principalId:'human'},publishedAt:'2026-10-20T00:05:00Z',publishedBy:{accountId:'account',principalId:'human'},publishedDefinition:'a'.repeat(64),provider:'platform-property-update@1',retiredAt:null,retiredBy:null,
  publishedBindings:[
   {id:'binding-invoices',selection:{objectId:'invoices',version:'2.0',actionId:'approve',flowId:'flow-approve'},definition:'b'.repeat(64),provider:'platform-property-update@1'},
   {id:'binding-orders',selection:{objectId:'orders',version:'1.0',actionId:'review',flowId:'flow-review'},definition:'c'.repeat(64),provider:'platform-property-update@1'},
  ],
 };
 assert.deepEqual(validateApplicationResponse('app-read',{app:published},{id:appId}),{app:published});
 assert.deepEqual(validateApplicationResponse('app-read',{app:publishedApp},{id:appId}),{app:publishedApp},'v1 published responses keep their existing shape');
 for(const bad of [
  {...published,publishedBindings:undefined},
  {...published,publishedBindings:[published.publishedBindings[0],published.publishedBindings[0]]},
  {...published,publishedBindings:[{...published.publishedBindings[0],definition:'not-a-hash'}]},
  {...published,publishedBindings:[{...published.publishedBindings[0],selection:{...published.publishedBindings[0].selection,version:'9.0'}}]},
  {...published,publishedBindings:[{...published.publishedBindings[0],provider:'other-provider@1'}]},
  {...published,builder:v2Draft.builder,status:'draft',revision:0,publishedAt:null,publishedBy:null,publishedDefinition:null,provider:null},
 ]){
  assert.throws(()=>validateApplicationResponse('app-read',{app:bad},{id:appId}),e=>e.code==='INVALID_APPLICATION_RESPONSE');
 }
});

test('runtime opens the first page with its own formal object/action binding and offers every bound page',()=>{
 const result=build({stdin:{contents:"export {ApplicationRuntime} from './features/application/ApplicationRuntime.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};
 compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const order={id:'orders',name:'订单',properties:[{id:'review',name:'订单复核状态（正式对象）',origin:'platform',type:'string'}]};
 const bill={id:'invoices',name:'发票',properties:[{id:'status',name:'发票审批状态（正式对象）',origin:'platform',type:'string'}]};
 const model={
  working:{objects:[{...order,properties:[{...order.properties[0],name:'订单草稿名称'}]},bill]},
  releases:[
   {objectId:'orders',objectName:'订单',version:'1.0',publication:'formal',snapshot:{objects:[order],actions:[{id:'review',name:'复核订单',objectId:'orders',parameters:[{name:'newStatus',type:'string',required:true}],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',parameter:'newStatus'}],preconditions:[],amount:{kind:'nonmonetary'}}}]}},
   {objectId:'invoices',objectName:'发票',version:'2.0',publication:'formal',snapshot:{objects:[bill],actions:[{id:'approve',name:'审批发票',objectId:'invoices',parameters:[{name:'decision',type:'string',required:true}],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'status',parameter:'decision'}],preconditions:[{propertyId:'status',op:'eq',value:'待审批'}],amount:{kind:'nonmonetary'}}}]}},
  ],
 };
 const never=async()=>{throw new Error('server-side render must not call services');};
 const html=renderToStaticMarkup(React.createElement(module.exports.ApplicationRuntime,{app:publishedForRuntime(),builder:v2Draft.builder,model,service:new Proxy({},{get:()=>never}),query:{query:never}}));
 assert.match(html,/data-testid="application-runtime-binding"[^>]*>绑定 invoices v2\.0 · approve · flow-approve/);
 assert.match(html,/主绑定 orders v1\.0 · review · flow-review · 当前页动作「审批发票」/);
 assert.match(html,/data-testid="application-runtime-page-binding"[^>]*>当前页动作：审批发票 · 绑定 binding-invoices/);
 assert.match(html,/data-testid="application-runtime-action-action-invoice"/);
 assert.equal(html.includes('application-runtime-action-action-order'),false,'another binding action does not leak into this page');
 assert.match(html,/发票审批状态（表单）/);
 assert.match(html,/待审批发票/);
 assert.equal(html.includes('订单复核状态（表单）'),false);
 assert.match(html,/data-binding="binding-invoices" title="绑定动作：审批发票"/);
 assert.match(html,/data-binding="binding-orders" title="绑定动作：复核订单"/);
 assert.match(html,/data-testid="application-runtime-workflow-boundary"/);
 assert.match(html,/执行范围：目标筛选 → 单一正式动作 → 人工确认 → 显式执行 \/ 人工补偿/);
 assert.match(html,/data-testid="application-runtime-preconditions"[^>]*>.*发票审批状态（正式对象） 等于 待审批/);
 assert.match(html,/不支持多动作串联、条件分支 \/ 循环、自动确认 \/ 执行 \/ 重试/);
});

function publishedForRuntime(){return {...v2Draft,id:appId,status:'published',revision:1,createdAt:'2026-10-20T00:00:00Z',updatedAt:'2026-10-20T00:05:00Z',createdBy:{accountId:'account',principalId:'human'},publishedAt:'2026-10-20T00:05:00Z',publishedBy:{accountId:'account',principalId:'human'},publishedDefinition:'a'.repeat(64),provider:'platform-property-update@1',retiredAt:null,retiredBy:null};}

test('runtime resolves the synthetic primary binding for a legacy v1 published app (no bindingId on pages)',()=>{
 const result=build({stdin:{contents:"export {ApplicationRuntime} from './features/application/ApplicationRuntime.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};
 compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const order={id:'orders',name:'订单',properties:[{id:'review',name:'订单复核状态（正式对象）',origin:'platform',type:'string'}]};
 const model={
  working:{objects:[{...order,properties:[{...order.properties[0],name:'订单草稿名称'}]}]},
  releases:[
   {objectId:'orders',objectName:'订单',version:'1.0',publication:'formal',snapshot:{objects:[order],actions:[{id:'review',name:'复核订单',objectId:'orders',parameters:[{name:'newStatus',type:'string',required:true}],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',parameter:'newStatus'}],preconditions:[],amount:{kind:'nonmonetary'}}}]}},
  ],
 };
 const builder={version:1,theme:'graphite',pages:[{id:'page-order',title:'订单复核',blocks:[{id:'block-table',type:'table',title:'待复核订单',columns:['review'],pageSize:10},{id:'block-form',type:'form',title:'提交复核',formId:'form-order'}]}],actions:[{id:'action-order',label:'提交复核',description:'',formId:'form-order',emphasis:'primary'}],events:[]};
 const legacyApp={...publishedApp,builder,forms:[{id:'form-order',name:'订单复核表单',fields:[{propertyId:'review',label:'订单复核状态（表单）',required:true}]}],tasks:[{id:'task-order',name:'订单复核任务',formId:'form-order'}]};
 const never=async()=>{throw new Error('server-side render must not call services');};
 const html=renderToStaticMarkup(React.createElement(module.exports.ApplicationRuntime,{app:legacyApp,builder,model,service:new Proxy({},{get:()=>never}),query:{query:never}}));
 assert.match(html,/data-testid="application-runtime-binding"[^>]*>绑定 orders v1\.0 · review · flow/);
 assert.match(html,/data-testid="application-runtime-page-binding"[^>]*>当前页动作：复核订单 · 绑定 primary/);
 assert.match(html,/data-testid="application-runtime-action-action-order"/);
 assert.match(html,/订单复核状态（表单）/);
 assert.match(html,/title="绑定动作：复核订单"/);
 assert.equal(html.includes('当前页面没有可用的正式动作绑定'),false,'v1 published apps must not render the missing-binding banner');
});
