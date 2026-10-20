import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateApplicationRequest,validateExecutionBinding} from '../../frontend/packages/workbench/src/contracts/application.mjs';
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
