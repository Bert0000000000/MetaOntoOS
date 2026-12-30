import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateApplicationAppDraft,validateApplicationRequest,validateExecutionBinding} from '../../frontend/packages/workbench/src/contracts/application.mjs';
import {stateFixture} from './object-state-fixture.ts';
import {applyModelingCommand} from '../src/ontology/modeling.ts';
import {resolveProvider,actionFormCoversParameters} from '../src/application/provider.ts';
import {translateApplicationError} from '../src/application/controller.ts';
import {DomainError} from '../src/ontology/domain.ts';
import {applicationAuthoringCatalog,applicationDraftFromSelection} from '../src/application/authoring.ts';
test('application requests cannot declare authority or target evidence',()=>{
 const valid={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow',filters:[{propertyId:'amount',op:'gt',value:'100000'}],parameters:{},idempotencyKey:'create-1'};
 assert.deepEqual(validateApplicationRequest('create',valid),valid);
 for(const key of ['actorId','targets','before','policy','workspaceId','channel','sessionAgeMinutes'])assert.throws(()=>validateApplicationRequest('create',{...valid,[key]:'forged'}));
 assert.throws(()=>validateApplicationRequest('confirm',{digest:'a'.repeat(64),revision:0,idempotencyKey:'x',actor:'admin'}));
});
test('execution binding is explicit, structured and cannot reinterpret descriptive providers',()=>{
 const valid={provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'sum',propertyId:'amount'}};
 assert.deepEqual(validateExecutionBinding(valid),valid);
 for(const input of [{...valid,provider:'https://external.invalid'}, {...valid,version:2},{...valid,script:'return true'}, {...valid,amount:undefined},{...valid,assignments:[{propertyId:'review',value:12}]}])assert.throws(()=>validateExecutionBinding(input));
 assert.equal(validateExecutionBinding(null),null);
});
test('action execution discriminated unions replace atomically while omission and unrelated extensions survive',()=>{
 const snapshot=stateFixture();
 const context={secret:'fixture',workspaceId:'fixture'};
 const action={id:'review',name:'Review',objectId:'orders',parameters:[],execution:{provider:'platform-property-update' as const,version:1 as const,resourceId:'application' as const,assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'sum' as const,propertyId:'amount'}},discovery:{execution:{old:true}}};
 snapshot.model.working.actions=[action];
 const replacement={...action,parameters:[{name:'status',type:'string',required:true,propertyId:'review'}],execution:{...action.execution,assignments:[{propertyId:'review',parameter:'status'}],amount:{kind:'nonmonetary' as const}},discovery:{execution:{new:true}}};
 let next=applyModelingCommand(snapshot,{type:'save-definition',collection:'actions',definition:replacement},context);
 assert.deepEqual(next.working.actions[0].execution,replacement.execution);
 assert.deepEqual(next.working.actions[0].discovery,{execution:{old:true,new:true}});
 next=applyModelingCommand({...snapshot,model:next},{type:'save-definition',collection:'actions',definition:{id:'review',name:'Renamed',objectId:'orders',parameters:replacement.parameters}},context);
 assert.deepEqual(next.working.actions[0].execution,replacement.execution);
 next=applyModelingCommand({...snapshot,model:next},{type:'save-definition',collection:'actions',definition:{...replacement,execution:null}},context);
 assert.equal(next.working.actions[0].execution,null);
});
test('static capability refuses descriptive conditions, multiple steps and source updates',()=>{
 const snapshot=stateFixture(),binding={provider:'platform-property-update' as const,version:1 as const,resourceId:'application' as const,assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'nonmonetary' as const}};
 const working=snapshot.model.working;
 working.actions=[{id:'review',name:'Review',objectId:'orders',parameters:[],execution:binding}];
 working.flows=[{id:'flow',name:'Review',objectId:'orders',steps:[{id:'step',name:'Update',kind:'action',actionId:'review',nextIds:[]}]}];
 snapshot.model.releases=[{id:'release',publication:'formal',objectId:'orders',version:'1.0',snapshot:working} as any];
 const selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
 assert.equal(resolveProvider(snapshot,selection).provider,'platform-property-update@1');
 working.actions[0].precondition='amount > 100';assert.throws(()=>resolveProvider(snapshot,selection),(e:any)=>e.code==='APPLICATION_PRECONDITION_UNSUPPORTED');delete working.actions[0].precondition;
 const steps=(working.flows[0] as any).steps;steps.push({...steps[0],id:'step2'});assert.throws(()=>resolveProvider(snapshot,selection),(e:any)=>e.code==='APPLICATION_FLOW_UNSUPPORTED');steps.pop();
 binding.assignments=[{propertyId:'payment',value:'已付款'}];assert.throws(()=>resolveProvider(snapshot,selection),(e:any)=>e.code==='APPLICATION_PROPERTY_UNSUPPORTED');
});
test('application definitions follow the published active model while the object release stays archival only',()=>{
 const snapshot=stateFixture(),working=snapshot.model.working;
 const binding={provider:'platform-property-update' as const,version:1 as const,resourceId:'application' as const,assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'nonmonetary' as const}};
 const obsoleteAction={id:'review',name:'Review',objectId:'orders',parameters:[],execution:{...binding,assignments:[{propertyId:'review',value:'旧版本值'}]}};
 const obsoleteFlow={id:'flow',name:'Review',objectId:'orders',steps:[{id:'step',name:'Update',kind:'action',actionId:'review',nextIds:[]}]};
 // Object-level releases do not migrate to the kernel: the archived snapshot keeps the old definition.
 snapshot.model.releases=[{id:'release',publication:'formal',objectId:'orders',version:'1.0',snapshot:{...working,actions:[obsoleteAction],flows:[obsoleteFlow]}} as any];
 // The active published model already carries the new definition.
 working.actions=[{...obsoleteAction,execution:{...binding,assignments:[{propertyId:'review',value:'当前发布值'}]}}];
 working.flows=[obsoleteFlow];
 const selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
 const resolved=resolveProvider(snapshot,selection);
 assert.deepEqual((resolved.binding.assignments as any[])[0],{propertyId:'review',value:'当前发布值'});
 // The archived release still pins the version the UI selected; a stale pin fails closed.
 assert.throws(()=>resolveProvider(snapshot,{...selection,version:'2.0'}),(e:any)=>e.code==='APPLICATION_VERSION_STALE');
 snapshot.model.releases=[{...snapshot.model.releases[0],deleted:true} as any];
 assert.throws(()=>resolveProvider(snapshot,selection),(e:any)=>e.code==='APPLICATION_WITHDRAWN');
});
test('application authoring drafts are strict and bind forms to declared tasks',()=>{
 const draft={name:'订单复核应用',description:'',modelId:'orders-model',modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',forms:[{id:'form-1',name:'复核表单',fields:[{propertyId:'review',label:'复核',required:true}]}],tasks:[{id:'task-1',name:'复核任务',formId:'form-1'}]};
 assert.deepEqual(validateApplicationAppDraft(draft),draft);
 assert.deepEqual(validateApplicationAppDraft({...draft,modelVersion:'snapshot-5'}),{...draft,modelVersion:'snapshot-5'});
 for(const invalid of [
  {...draft,extra:'forged'},
  {...draft,modelVersion:'bad version!'},
  {...draft,name:''},
  {...draft,description:'x'.repeat(1001)},
  {...draft,forms:[]},
  {...draft,forms:[{id:'form-1',name:'',fields:draft.forms[0]!.fields}]},
  {...draft,forms:[{id:'form-1',name:'表单',fields:[]}]},
  {...draft,forms:[{id:'form-1',name:'表单',fields:[...draft.forms[0]!.fields,...draft.forms[0]!.fields]}]},
  {...draft,tasks:[{id:'task-1',name:'任务',formId:'missing'}]},
  {...draft,tasks:[...draft.tasks,...draft.tasks]},
 ])assert.throws(()=>validateApplicationAppDraft(invalid));
 for(const invalid of [
  {revision:0,app:draft},
  {id:'00000000-0000-4000-8000-000000000000',app:draft},
  {id:'00000000-0000-4000-8000-000000000000',revision:0,app:draft,extra:'forged'},
 ])assert.throws(()=>validateApplicationRequest('app-save',invalid));
 assert.equal(validateApplicationRequest('app-save',{app:draft}).app.name,draft.name);
});
test('application builder definitions are strict, bounded and only reference declared forms',()=>{
 const builder={version:1,theme:'graphite',pages:[
  {id:'page-overview',title:'业务概览',blocks:[
   {id:'block-brief',type:'notice',title:'应用说明',body:'核对目标后再提交。'},
   {id:'block-records',type:'table',title:'业务记录',columns:['review','amount'],pageSize:10},
   {id:'block-action',type:'form',title:'业务动作',formId:'form-1'},
  ]},
  {id:'page-detail',title:'补充说明',blocks:[{id:'block-records',type:'table',title:'第二张表',columns:['review'],pageSize:10}]},
 ],actions:[{id:'action-main',label:'提交复核',description:'生成待确认提案。',formId:'form-1',emphasis:'primary'}],events:[
  {id:'evt-open-refresh',trigger:'app-open',effect:'refresh-records',message:''},
  {id:'evt-created-notice',trigger:'proposal-created',effect:'notice',message:'提案已生成，等待人工确认。'},
  {id:'evt-created-open',trigger:'proposal-created',effect:'open-proposal',message:''},
  {id:'evt-failed-refresh',trigger:'request-failed',effect:'refresh-records',message:''},
 ]};
 const draft={name:'订单复核应用',description:'',modelId:'orders-model',modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',forms:[{id:'form-1',name:'复核表单',fields:[{propertyId:'review',label:'复核',required:true}]}],tasks:[{id:'task-1',name:'复核任务',formId:'form-1'}],builder};
 assert.deepEqual(validateApplicationAppDraft(draft),draft);
 const changed=(change:(value:any)=>void)=>{const copy=structuredClone(draft);change(copy);return copy;};
 for(const invalid of [
  changed(value=>value.builder.pages=[]),
  changed(value=>value.builder.pages[1].id='page-overview'),
  changed(value=>value.builder.pages[0].blocks=[]),
  changed(value=>value.builder.pages[0].blocks[0].body=''),
  changed(value=>value.builder.pages[0].blocks[1].columns=[]),
  changed(value=>value.builder.pages[0].blocks[1].columns=['review','review']),
  changed(value=>value.builder.pages[0].blocks[1].pageSize=9),
  changed(value=>value.builder.pages[1].blocks[0].pageSize=20),
  changed(value=>value.builder.pages[0].blocks[2].formId='missing'),
  changed(value=>value.builder.pages[0].blocks[2].script='return true'),
  changed(value=>value.builder.actions=[]),
  changed(value=>value.builder.actions[0].formId='missing'),
  changed(value=>value.builder.actions[0].emphasis='ghost'),
  changed(value=>value.builder.events[0].effect='open-proposal'),
  changed(value=>value.builder.events[1].message=''),
  changed(value=>value.builder.events[2].message='不应允许'),
  changed(value=>value.builder.events[2].trigger='click'),
  changed(value=>value.builder.pages[0].blocks[0].id='bad id!'),
  changed(value=>value.builder.extra='forged'),
  changed(value=>value.builder.version=2),
  changed(value=>value.builder.theme='classic'),
  changed(value=>value.builder.events=new Array(25).fill(null).map((_,index)=>({id:`evt-${index}`,trigger:'app-open',effect:'notice',message:'提示'}))),
 ])assert.throws(()=>validateApplicationAppDraft(invalid),'invalid builder must be rejected');
});
test('compensation decisions are explicit and cannot carry compensating values',()=>{
 const valid={digest:'a'.repeat(64),revision:2,idempotencyKey:'compensate-1'};
 assert.deepEqual(validateApplicationRequest('compensate',valid),valid);
 for(const invalid of [
  {...valid,digest:'a'.repeat(63)},
  {...valid,revision:-1},
  {...valid,values:[{propertyId:'review',value:'伪造'}]},
  {...valid,actorId:'admin'},
  {digest:valid.digest,revision:2},
 ])assert.throws(()=>validateApplicationRequest('compensate',invalid));
});
test('application definitions change with the active model and require every bound source to stay available',()=>{
 const snapshot=stateFixture(),working=snapshot.model.working;
 const binding={provider:'platform-property-update' as const,version:1 as const,resourceId:'application' as const,assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'nonmonetary' as const}};
 snapshot.model.releases=[{id:'release',publication:'formal',objectId:'orders',version:'1.0',snapshot:working} as any];
 working.flows=[{id:'flow',name:'Review',objectId:'orders',steps:[{id:'step',name:'Update',kind:'action',actionId:'review',nextIds:[]}]}];
 // A published action resolves; after the model changes, the pinned definition fingerprint changes.
 working.actions=[{id:'review',name:'Review',objectId:'orders',parameters:[],execution:binding}];
 const selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
 const before=resolveProvider(snapshot,selection).definition;
 working.actions=[{id:'review',name:'Review 改名',objectId:'orders',parameters:[],execution:binding}];
 const after=resolveProvider(snapshot,selection).definition;
 assert.notEqual(after,before);
 // Removing the action from the published model refuses execution instead of using an archived copy.
 working.actions=[];
 assert.throws(()=>resolveProvider(snapshot,selection),(e:any)=>e.code==='APPLICATION_DEFINITION_ONLY');
 // A bound source that is no longer available refuses the capability as well.
 working.actions=[{id:'review',name:'Review',objectId:'orders',parameters:[],execution:binding}];
 const sources=snapshot.model.sources as {status:string}[];
 snapshot.model.sources=[{...sources[0],status:'unavailable'}] as any;
 assert.throws(()=>resolveProvider(snapshot,selection),(e:any)=>e.code==='APPLICATION_SOURCE_UNAVAILABLE');
});
test('application definition pins are object-scoped, so unrelated definitions never change the digest',()=>{
 const snapshot=stateFixture(),working=snapshot.model.working;
 const binding={provider:'platform-property-update' as const,version:1 as const,resourceId:'application' as const,assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'nonmonetary' as const}};
 snapshot.model.releases=[{id:'release',publication:'formal',objectId:'orders',version:'1.0',snapshot:working} as any];
 working.flows=[{id:'flow',name:'Review',objectId:'orders',steps:[{id:'step',name:'Update',kind:'action',actionId:'review',nextIds:[]}]}];
 working.actions=[{id:'review',name:'Review',objectId:'orders',parameters:[],execution:binding}];
 const selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
 const pinned=resolveProvider(snapshot,selection).definition;
 // Another object, its own action, an untethered global source and object presentation are out of scope.
 working.objects.push({...structuredClone(working.objects[0]!),id:'invoices',key:'invoices',name:'发票'});
 working.actions.push({id:'invoice-push',name:'发票推送',objectId:'invoices',parameters:[]});
 (snapshot.model.sources as unknown[]).push({id:'other-source',name:'其它来源',status:'unavailable',entities:[]});
 assert.equal(resolveProvider(snapshot,selection).definition,pinned);
 // The selected object's action, flow, property, identity rule and binding mapping stay in scope.
 const mutate=(apply:(w:any)=>void)=>{const next=structuredClone(working);apply(next);return next;};
 const digest=(w:any)=>resolveProvider({...snapshot,model:{...snapshot.model,working:w}},selection).definition;
 for(const apply of [
  (w:any)=>{w.actions.find((a:any)=>a.id==='review').execution.assignments[0].value='已复核';},
  (w:any)=>{w.flows.find((f:any)=>f.id==='flow').steps[0].name='改名';},
  (w:any)=>{w.objects.find((o:any)=>o.id==='orders').properties[0].type='integer';},
  (w:any)=>{w.identityRules[0].keys=['amount'];},
  (w:any)=>{w.bindings[0].mappings[0].sourceField='amount';},
 ])assert.notEqual(digest(mutate(apply)),pinned);
 // Presentation text alone is not an executable definition change.
 assert.equal(digest(mutate((w:any)=>{w.objects.find((o:any)=>o.id==='orders').description='新说明';})),pinned);
});
test('published builder action entries must collect every formal parameter as required',()=>{
 const action={id:'review',name:'复核',objectId:'orders',parameters:[{name:'newStatus',type:'string',required:true},{name:'comment',type:'string',required:true}]};
 const bindings=[{propertyId:'review',parameter:'newStatus'},{propertyId:'note',parameter:'comment'},{propertyId:'amount',value:'100'}];
 const form={id:'form-1',name:'复核表单',fields:[{propertyId:'review',required:true},{propertyId:'comment',required:true}]};
 assert.equal(actionFormCoversParameters(form,bindings,action.parameters),false,'a binding to a property absent from the form cannot execute');
 assert.equal(actionFormCoversParameters({...form,fields:[{propertyId:'review',required:true},{propertyId:'note',required:true}]},bindings,action.parameters),true);
 assert.equal(actionFormCoversParameters({...form,fields:[{propertyId:'review',required:true},{propertyId:'note',required:false}]},bindings,action.parameters),false,'required flag cannot be weakened in a published builder form');
 assert.equal(actionFormCoversParameters(form,bindings.slice(0,1),action.parameters),false);
 assert.equal(actionFormCoversParameters(undefined,bindings,action.parameters),false);
 assert.equal(actionFormCoversParameters({fields:[]},bindings,[]),true,'a zero-parameter formal action needs no mapped field');
});
test('runtime request contracts accept only bounded run identifiers, triggers and proposal evidence',()=>{
 const id='11111111-1111-4111-8111-111111111111',proposal='22222222-2222-4222-8222-222222222222';
 const validate=(kind:unknown,input:unknown)=>validateApplicationRequest(kind as 'run-start',input);
 for(const [kind,input] of [
  ['run-start',{appId:id}],
  ['run-list',{limit:5,appId:id}],
  ['run-list',{limit:50,after:id}],
  ['run-close',{}],
  ['run-event',{trigger:'app-open'}],
  ['run-event',{trigger:'proposal-created',proposalId:proposal}],
  ['run-event',{trigger:'proposal-confirmed',proposalId:proposal}],
  ['run-event',{trigger:'proposal-succeeded',proposalId:proposal}],
  ['run-event',{trigger:'proposal-failed',proposalId:proposal}],
  ['run-event',{trigger:'proposal-compensated',proposalId:proposal}],
  ['run-event',{trigger:'request-failed'}],
 ] as const)assert.deepEqual(validate(kind,input),input);
 for(const [kind,input] of [
  ['run-start',{}],['run-start',{appId:'not-a-uuid'}],['run-start',{appId:id,actorId:'forged'}],
  ['run-list',{limit:0}],['run-list',{limit:51}],['run-list',{}],
  ['run-list',{limit:5,after:'bad'}],['run-list',{limit:5,appId:'bad'}],['run-list',{limit:5,workspaceId:'forged'}],
  ['run-close',{id}],
  ['run-event',{}],['run-event',{trigger:'click'}],['run-event',{trigger:'app-open',proposalId:proposal}],
  ['run-event',{trigger:'app-open',extra:'forged'}],
  ...['proposal-created','proposal-confirmed','proposal-succeeded','proposal-failed','proposal-compensated'].map(trigger=>['run-event',{trigger}]),
  ...['proposal-created','proposal-confirmed','proposal-succeeded','proposal-failed','proposal-compensated'].map(trigger=>['run-event',{trigger,proposalId:'bad'}]),
 ] as const)assert.throws(()=>validate(kind,input),'invalid runtime request must be rejected');
});
test('lifecycle events can only choose presentation effects and never authorize business transitions',()=>{
 const base={version:1,theme:'graphite',pages:[{id:'page-1',title:'复核',blocks:[{id:'block-1',type:'form',title:'动作',formId:'form-1'}]}],actions:[{id:'action-1',label:'提交',description:'',formId:'form-1',emphasis:'primary'}]};
 for(const [trigger,allowed,forbidden] of [
  ['app-open',['refresh-records','notice'],'open-proposal'],
  ['record-selected',['refresh-records','notice'],'open-proposal'],
  ['proposal-created',['refresh-records','notice','open-proposal'],null],
  ['proposal-confirmed',['notice','open-proposal'],'refresh-records'],
  ['proposal-succeeded',['refresh-records','notice','open-proposal'],null],
  ['proposal-failed',['refresh-records','notice','open-proposal'],null],
  ['proposal-compensated',['refresh-records','notice','open-proposal'],null],
  ['request-failed',['refresh-records','notice'],'open-proposal'],
 ] as const){
  const draft={name:'规则应用',description:'',modelId:'m',modelVersion:'1',objectId:'orders',objectVersion:'1.0',actionId:'a',flowId:'f',forms:[{id:'form-1',name:'动作',fields:[{propertyId:'review',label:'复核',required:true}]}],tasks:[{id:'task-1',name:'复核',formId:'form-1'}],builder:{...base,events:allowed.map((effect,index)=>({id:`evt-${index}`,trigger,effect,message:effect==='notice'?'提示':''}))}};
  assert.deepEqual(validateApplicationAppDraft(draft),draft,`${trigger} must accept only its declared presentation effects`);
  if(forbidden){const bad=structuredClone(draft);bad.builder.events=[{id:'bad',trigger,effect:forbidden,message:'提示'}];assert.throws(()=>validateApplicationAppDraft(bad),`${trigger} must reject ${forbidden}`);}
 }
});
test('publish completeness validation errors keep their code and receive actionable Chinese messages',()=>{
 for(const [code,pattern] of [
  ['APPLICATION_APP_BUILDER_INVALID',/页面定义未通过校验/],
  ['APPLICATION_APP_FORM_INVALID',/表单未通过校验/],
 ] as const){
  assert.throws(()=>translateApplicationError(new DomainError(code as string,422,code as string)),(error:any)=>{
   assert.equal(error.code,code);assert.equal(error.status,422);assert.match(error.message,pattern);return true;
  });
 }
});
test('authoring catalog offers only formally resolvable action tuples and generated drafts stay definition-only',()=>{
 const snapshot:any=stateFixture(),working=snapshot.model.working;
 const binding={provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',parameter:'newStatus'}],preconditions:[],amount:{kind:'nonmonetary'}};
 working.actions=[{id:'review',name:'复核订单',objectId:'orders',parameters:[{name:'newStatus',type:'string',required:true,propertyId:'review'}],execution:binding}];
 working.flows=[{id:'flow',name:'复核流程',objectId:'orders',steps:[{id:'step',name:'更新',kind:'action',actionId:'review',nextIds:[]}]}];
 snapshot.model.releases=[{id:'release',publication:'formal',objectId:'orders',objectName:'订单',version:'1.0',snapshot:working}];
 const modelRef={modelId:'orders-model',version:'1.0'};
 const option={key:JSON.stringify(['orders','1.0','review','flow']),label:'订单 v1.0 · 复核订单 · 复核流程',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',objectName:'订单',actionName:'复核订单',flowName:'复核流程'};
 assert.deepEqual(applicationAuthoringCatalog(snapshot,modelRef),{modelId:'orders-model',modelVersion:'1.0',options:[option],truncated:false});
 const input={objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',name:'订单复核应用',description:'复核订单并记录结论。',theme:'azure' as const};
 assert.deepEqual(applicationAuthoringCatalog(snapshot,modelRef,'other').options,[]);
 const generated=applicationDraftFromSelection(snapshot,modelRef,input);
 assert.equal(generated.name,'订单复核应用');assert.equal(generated.modelId,'orders-model');assert.equal(generated.modelVersion,'1.0');
 assert.equal(generated.description,'复核订单并记录结论。');
 assert.deepEqual(generated.forms,[{id:'form-1',name:'业务表单',fields:[{propertyId:'review',label:'复核',required:true}]}]);
 // Only the platform property binding is described; the draft never carries business values or parameters.
 assert.equal(JSON.stringify(generated.forms).includes('newStatus'),false);
 assert.equal('parameters' in generated,false);
 assert.deepEqual(generated.tasks,[{id:'task-1',name:'执行任务',formId:'form-1'}]);
 assert.equal(generated.builder?.version,1);assert.equal(generated.builder?.theme,'azure');
 const page:any=generated.builder?.pages[0];
 assert.deepEqual(page.blocks.find((block:any)=>block.type==='table').columns,['review']);
 assert.equal(page.blocks.find((block:any)=>block.type==='notice').body,'复核订单并记录结论。');
 assert.equal(generated.builder?.actions[0]?.label,'复核订单');
 assert.equal(generated.builder?.events.length,11);
 const fallbackInput:any={...input};delete fallbackInput.description;
 const fallback=applicationDraftFromSelection(snapshot,modelRef,fallbackInput);
 assert.equal(fallback.description,'');
 assert.equal((fallback.builder?.pages[0]?.blocks.find(block=>block.type==='notice') as any)?.body,'围绕“复核订单”组织业务记录与行动入口。提交后先形成待确认提案，由确认人核对并显式执行。');
 // Unresolvable tuples are omitted from the catalog and fail closed at generation time.
 const broken:any=structuredClone(snapshot);broken.model.working.actions[0].precondition='amount > 100';
 assert.deepEqual(applicationAuthoringCatalog(broken,modelRef).options,[]);
 assert.throws(()=>applicationDraftFromSelection(broken,modelRef,{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow'}),(error:any)=>error.code==='APPLICATION_PRECONDITION_UNSUPPORTED'&&error.status===422);
 const stale:any=structuredClone(snapshot);stale.model.working.flows[0].steps.push({...stale.model.working.flows[0].steps[0],id:'step2',name:'再次更新'});
 assert.deepEqual(applicationAuthoringCatalog(stale,modelRef).options,[]);
 assert.throws(()=>applicationDraftFromSelection(snapshot,modelRef,{objectId:'orders',objectVersion:'2.0',actionId:'review',flowId:'flow'}),(error:any)=>error.code==='APPLICATION_VERSION_STALE'&&error.status===422);
 const deleted:any=structuredClone(snapshot);deleted.model.releases=[{...snapshot.model.releases[0],deleted:true}];
 assert.deepEqual(applicationAuthoringCatalog(deleted,modelRef).options,[]);
 assert.deepEqual(validateApplicationRequest('app-generate',{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',publish:false}),{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',publish:false});
 for(const invalid of [{actionId:'review'},{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',publish:'yes'},{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',theme:'classic'},{objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',extra:'forged'}])assert.throws(()=>validateApplicationRequest('app-generate',invalid));
});
