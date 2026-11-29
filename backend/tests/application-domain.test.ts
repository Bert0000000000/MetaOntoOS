import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateApplicationAppDraft,validateApplicationRequest,validateExecutionBinding} from '../../frontend/packages/workbench/src/contracts/application.mjs';
import {stateFixture} from './object-state-fixture.ts';
import {applyModelingCommand} from '../src/ontology/modeling.ts';
import {resolveProvider} from '../src/application/provider.ts';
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
