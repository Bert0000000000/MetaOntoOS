import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import {validateApplicationAppDraft} from '../src/contracts/application.mjs';
const require=createRequire(import.meta.url);
const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
function load(contents){
 const result=build({stdin:{contents,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);return module.exports;
}
const {builderPropertyIds,defaultBuilder,fallbackBuilder,missingParameters,parametersForForm,initialParameterValues,filtersForRow,allowedEffects,builderForApp,claimRuntimeOpen,planRuntimeBootRead}=load("export * from './features/application/application-builder.ts';");
const object={id:'orders',name:'订单',properties:[
 {id:'review',name:'复核状态',origin:'platform',type:'string'},
 {id:'amount',name:'金额',origin:'platform',type:'decimal'},
 {id:'note',name:'备注',origin:'platform',type:'string'},
 {id:'customerId',name:'客户',origin:'platform',type:'reference'},
]};
const binding={provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',parameter:'newStatus'}],preconditions:[],amount:{kind:'nonmonetary'}};
const action={id:'review',name:'复核订单',objectId:'orders',description:'',parameters:[{name:'newStatus',type:'string',required:true}],execution:binding};
const request={name:'订单复核工作台',description:'核对后形成提案',modelId:'orders-model',modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow'};

test('a new self-built app starts from its bound formal action with valid editable pages, form fields and declarative events',()=>{
 assert.deepEqual(builderPropertyIds(object,action),['review','amount','note']);
 const generated=defaultBuilder(object,action,request.name,request.description);assert.ok(generated);
 const draft={...request,...generated,builder:{...generated.builder}};
 draft.builder={...generated.builder,events:generated.builder.events.filter(event=>event.effect!=='open-proposal')};
 assert.deepEqual(validateApplicationAppDraft(draft),draft);
 assert.deepEqual(generated.builder.pages.map(page=>page.id),['page-overview']);
 assert.deepEqual(generated.builder.pages[0].blocks.map(block=>block.type),['notice','table','form']);
 assert.deepEqual(generated.forms[0].fields.map(field=>[field.propertyId,field.required]),[['review',true],['amount',false],['note',false]]);
 assert.equal(generated.builder.actions[0].formId,'form-1');
 assert.equal(generated.builder.events.some(event=>event.effect==='open-proposal'),false,'defaults keep the receipt and event trail visible instead of auto-navigating away');
 assert.deepEqual(allowedEffects('proposal-created'),['refresh-records','notice','open-proposal']);
 assert.equal(allowedEffects('request-failed').includes('open-proposal'),false);
 assert.equal(defaultBuilder({...object,properties:[]},action,request.name,request.description),null,'an object without platform fields cannot invent a saveable draft');
});

test('builder helpers submit only bound action parameters and respect each form field required switch',()=>{
 const multiAction={...action,parameters:[{name:'newStatus',type:'string',required:true},{name:'comment',type:'string',required:false}],execution:{...binding,assignments:[{propertyId:'review',parameter:'newStatus'},{propertyId:'note',parameter:'comment'}]}};
 const form={id:'form-1',name:'复核表单',fields:[
  {propertyId:'review',label:'新的复核状态',required:true},
  {propertyId:'note',label:'给审批人的备注',required:false},
  {propertyId:'amount',label:'金额（固定绑定）',required:false},
 ]};
 assert.deepEqual(missingParameters(form,multiAction,{}), ['新的复核状态']);
 assert.deepEqual(missingParameters(form,multiAction,{newStatus:'通过'}),[]);
 assert.deepEqual(parametersForForm(form,multiAction,{newStatus:'通过',comment:'',amount:'999'}),{newStatus:'通过'},'empty optional values and non-parameter properties never enter parameters');
 assert.deepEqual(parametersForForm(form,multiAction,{newStatus:'通过',comment:'同意',amount:'999'}),{newStatus:'通过',comment:'同意'},'form state is keyed by the bound action parameter, not the ontology property id');
 assert.deepEqual(missingParameters({...form,fields:[{...form.fields[0],required:false}]},multiAction,{}),['新的复核状态'],'a required formal parameter cannot be made optional by unchecking its form field');
 assert.deepEqual(missingParameters({...form,fields:form.fields.slice(1)},multiAction,{}),['newStatus'],'a missing field still reports the required formal parameter instead of silently omitting it');
 assert.equal(parametersForForm(form,multiAction,{})['newStatus'],undefined);
 const row={canonicalRowId:'r1',businessIdentityKey:'k1',values:{review:'通过',note:'原始备注',amount:12.5},source:{batchId:'b',runId:'r',assetId:'a'}};
 assert.deepEqual(initialParameterValues(form,multiAction,row),{newStatus:'通过',comment:'原始备注'});
 const boolObject={...object,properties:[...object.properties,{id:'urgent',name:'加急',origin:'platform',type:'boolean'}]};
 const boolAction={...action,parameters:[{name:'urgent',type:'boolean',required:true}],execution:{...binding,assignments:[{propertyId:'urgent',parameter:'urgent'}]}};
 assert.deepEqual(initialParameterValues({id:'bool-form',name:'布尔表单',fields:[{propertyId:'urgent',label:'加急',required:false}]},boolAction,{...row,values:{urgent:false}}),{urgent:false},'boolean false is preserved rather than treated as an empty value');
 assert.deepEqual(parametersForForm({id:'bool-form',name:'布尔表单',fields:[{propertyId:'urgent',label:'加急',required:false}]},boolAction,{urgent:false}),{urgent:false});
 assert.deepEqual(missingParameters({id:'bool-form',name:'布尔表单',fields:[{propertyId:'urgent',label:'加急',required:true}]},boolAction,{urgent:false}),[],'boolean false satisfies a required parameter');
 assert.deepEqual(missingParameters({id:'bool-form',name:'布尔表单',fields:[{propertyId:'urgent',label:'加急',required:true}]},boolAction,{}),['加急']);
 assert.deepEqual(builderPropertyIds(boolObject,action),['review','amount','note','urgent'],'the bound property comes first, followed by remaining platform properties without duplicates');
});

test('record targeting uses only visible query fields, never references or nulls, and stops at ten filters',()=>{
 const fields=[...Array.from({length:12},(_,index)=>({id:`f${index}`,name:`字段${index}`,type:index===2?'reference':index===3?'boolean':'string'})),{id:'f12',name:'金额',type:'decimal'}];
 const values=Object.fromEntries(fields.map(field=>[field.id,`v-${field.id}`]));values.f2={id:'ref'};values.f3=false;values.f4=null;values.f12=0;
 const filters=filtersForRow(fields,{canonicalRowId:'r1',businessIdentityKey:'k1',values});
 assert.equal(filters.length,10);assert.equal(filters.some(filter=>filter.propertyId==='f2'||filter.propertyId==='f4'),false);
 assert.deepEqual(filters.find(filter=>filter.propertyId==='f3'),{propertyId:'f3',op:'eq',value:false});
 assert.deepEqual(filtersForRow([{id:'f12',name:'金额',type:'decimal'}],{canonicalRowId:'r1',businessIdentityKey:'k1',values:{f12:0}}),[{propertyId:'f12',op:'eq',value:0}]);
 assert.deepEqual(filtersForRow([], {canonicalRowId:'r1',businessIdentityKey:'k1',values:{}}),[]);
});

test('legacy authoring apps keep a usable builder shape without fabricating ontology bindings',()=>{
 const forms=[{id:'form-1',name:'旧表单',fields:[{propertyId:'review',label:'复核',required:true}]}];
 const generated=fallbackBuilder(forms,action);
 assert.equal(generated.pages[0].blocks[0].formId,'form-1');assert.equal(generated.actions[0].formId,'form-1');
 assert.deepEqual(builderForApp({forms},action,object,request.name,request.description),defaultBuilder(object,action,request.name,request.description).builder);
 assert.deepEqual(builderForApp({forms},null,object,request.name,request.description),fallbackBuilder(forms,null));
 assert.deepEqual(fallbackBuilder([],null).actions,[],'a legacy app without forms cannot invent an action entry');
});

test('a remounted runtime claims app-open once per run during one page lifetime',()=>{
 assert.equal(claimRuntimeOpen('run-remount'),true);
 assert.equal(claimRuntimeOpen('run-remount'),false,'identity service replacement must not append a duplicate app-open');
 assert.equal(claimRuntimeOpen('run-next'),true,'a newly opened run still records its own app-open');
});

test('a remount that suppresses duplicate app-open still reads the bound table exactly once',()=>{
 assert.deepEqual(planRuntimeBootRead('run-remount-read',true),{appOpen:true,afterSwitch:false},'first mount owns the open event and its open rule reads the table');
 assert.deepEqual(planRuntimeBootRead('run-remount-read',true),{appOpen:false,afterSwitch:true},'the remount must explicitly read rows when its duplicate open rule is suppressed');
 assert.deepEqual(planRuntimeBootRead('run-remount-read',false),{appOpen:false,afterSwitch:false},'a page without a table issues no extra read');
 assert.deepEqual(planRuntimeBootRead('run-remount-read-only-page',false),{appOpen:true,afterSwitch:false});
 assert.deepEqual(planRuntimeBootRead('run-next-read',true),{appOpen:true,afterSwitch:false},'a new run still records its own open');
});
