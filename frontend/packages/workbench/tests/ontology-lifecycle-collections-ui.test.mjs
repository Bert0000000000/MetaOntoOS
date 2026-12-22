import test from 'node:test';
import assert from 'node:assert/strict';
import {modelComponentDriver,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {projectWorkbenchModel} from '../src/services/ontology-workbench-projection.ts';
import {normalizeOntologyModel} from '../src/services/modeling-helpers.ts';

/**
 * Regression coverage for the rules/functions, semantics and bindings tabs of the formal lifecycle
 * studio. Those tabs previously edited only prototype state. They must mutate real kernel-native
 * collections through the existing save/check/publish session and survive a reload.
 */
const driver=modelComponentDriver();
const STAMP='2026-12-22T00:00:00.000Z';
const MODEL_ID='ontology-authoring-ops';
const KEY=`${MODEL_ID}@1.0`;
const collect=(tree,predicate,out=[])=>{
 if(Array.isArray(tree)){for(const item of tree)collect(item,predicate,out);return out;}
 if(!tree||typeof tree!=='object'||!tree.props)return out;
 if(predicate(tree))out.push(tree);
 collect(tree.props.children,predicate,out);collect(tree.props.footer,predicate,out);
 return out;
};
const pageDir=(all,query={})=>{
 const page=query.page??1,pageSize=query.pageSize??20,start=(page-1)*pageSize,items=all.slice(start,start+pageSize);
 return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page,pageSize,total:all.length,totalPages:Math.max(1,Math.ceil(all.length/pageSize))}};
};
const property=(id,name,key,type)=>({id,name,key,type,origin:'source',required:false,description:''});
const fixture=()=>normalizeOntologyModel({
 schemaVersion:2,
 working:{
  objects:[
   {id:'obj-equipment',name:'设备',key:'equipment',parentId:'',description:'生产设备台账',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],properties:[property('prop-name','设备名称','name','string'),property('prop-hours','累计运行时长','hours','number')]},
   {id:'obj-workorder',name:'工单',key:'work_order',parentId:'',description:'维修工单',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],properties:[property('prop-status','状态','status','string')]},
  ],
  relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[],
 },
 semantics:{items:[]},releases:[],
 meta:{name:'设备运维本体',domain:'设备运维',description:'生命周期作者回归'},
});
const makeRecord=async(working,revision,status)=>{
 const definition=projectWorkbenchModel(working,{modelId:MODEL_ID,version:'1.0'},{revision,updatedAt:STAMP});
 return {definition,digest:await canonicalModelDigest(definition),revision,status};
};
const makeService=async()=>{
 const first=await makeRecord(fixture(),1,'draft');
 const store=new Map([[KEY,first]]),sent=[],checks=[];
 const items=[{modelId:MODEL_ID,version:'1.0',digest:first.digest,revision:1,status:'draft',active:false,objectTypeName:'设备'}];
 const service={
  models:async(query={})=>pageDir(items.filter(item=>!query.modelId||item.modelId===query.modelId),query),
  model:async(modelId,version,revision)=>{
   const record=store.get(`${modelId}@${version}`);if(!record)return null;
   if(revision!==undefined&&record.revision!==revision)return null;
   return structuredClone(record);
  },
  checkModel:async(modelId,version,revision)=>{
   const record=store.get(`${modelId}@${version}`);checks.push({modelId,version,revision});
   if(!record||record.revision!==revision||record.status!=='draft')throw Error('校验读取的草稿修订不一致');
   return {model:{modelId,version,digest:record.digest},revision:record.revision,status:record.status,valid:true,issues:[]};
  },
  command:async command=>{
   sent.push(structuredClone(command));
   const key=`${command.payload.modelId}@${command.payload.version??'1.0'}`;
   const current=store.get(key);if(!current)throw Error('未找到模型记录');
   if(command.expectedRevision!==current.revision)return {state:'conflict',code:'REVISION_CONFLICT'};
   const revision=command.expectedRevision+1;
   let next;
   if(command.kind==='saveModel'){
    const definition=structuredClone(command.payload);
    next={definition,revision,status:'draft',digest:await canonicalModelDigest(definition)};
   }else if(command.kind==='publishModel'){
    next={...current,revision,status:'published'};
   }else throw Error('unexpected command '+command.kind);
   store.set(key,next);
   const item=items.find(entry=>entry.modelId===command.payload.modelId);
   if(item){Object.assign(item,{digest:next.digest,revision:next.revision,status:next.status,active:next.status==='published'});}
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision}};
  },
 };
 return {service,sent,checks,store,items};
};
const mountStudio=service=>driver.mount(driver.OntologyLifecycleStudio,{service,identityKey:'account-a'});
const firstData=(view,name)=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
const tabButton=(view,name)=>collect(view.tree,element=>element.props?.['data-ols-tab']===name)[0];
const component=(view,name)=>collect(view.tree,element=>typeof element.type==='function'&&element.type.name===name)[0];
const openChip=async view=>{
 await view.waitFor(()=>!!firstData(view,'ontology-chip'),{label:'catalog rendered'});
 firstData(view,'ontology-chip').props.onClick();
 await view.waitFor(()=>!!firstData(view,'workspace')&&!!tabButton(view,'overview'),{label:'workspace editor opened'});
};
const openTab=async(view,name,panelName)=>{
 const tab=tabButton(view,name);assert.ok(tab,`missing tab ${name}`);tab.props.onClick();view.render();
 await view.waitFor(()=>tabButton(view,name)?.props?.['aria-selected']===true&&(!panelName||!!component(view,panelName)),{label:`${name} tab active`});
};
const openDialogAndSubmit=(view,{panelName,openProp,formName,input})=>{
 const panel=component(view,panelName);assert.ok(panel,`missing ${panelName}`);
 panel.props[openProp]();view.render();
 const form=component(view,formName);assert.ok(form,`missing ${formName}`);
 return form.props.onSubmit(input);
};
const businessInput={kind:'business',objectId:'obj-equipment',name:'故障停机必须创建维修工单',apiName:'',description:'故障停机须派发工单',expression:"WHEN 状态 = '故障' THEN 创建工单",propertyIds:[],keys:[],propertyId:'prop-name',authoritativeSourceId:'',fallback:'',priority:50,exceptionHandling:'',matchPolicy:'exact'};
const identityInput={...businessInput,kind:'identity',name:'设备身份识别',expression:'',keys:[],matchPolicy:'exact'};
const functionInput={objectId:'obj-equipment',name:'计算连续运行时长',apiName:'',description:'派生累计运行时长',returns:'number',expression:"sum(运行记录.时长 WHERE 状态 = '运行')"};
const semanticInput={name:'设备可用率',apiName:'',kind:'metric',definition:'可用时间 / 计划运行时间',synonyms:['OEE','设备综合效率'],linkedProperties:['prop-hours'],ownerObjectId:'obj-equipment'};
const bindingInput={name:'MES 设备台账绑定',apiName:'',description:'MES 设备主数据',objectId:'obj-equipment',sourceName:'MES 设备台账',sourceType:'MES',sourceEntity:'equipment_master',sourceKey:'equipment_id',revision:'draft',mappings:[{propertyId:'prop-name',sourceField:'name',transform:'direct'},{propertyId:'prop-hours',sourceField:'hours',transform:'direct'}]};

test('collection forms collect typed inputs and surface validation errors',async t=>{
 const model=fixture();const objects=model.working.objects;
 let submitted;
 const formDriver=driver;
 let view=formDriver.mount(formDriver.RuleForm,{model,objects,onSubmit:input=>{submitted=input;return input.kind==='identity'&&input.keys.length===0?'身份识别规则至少选择一个关键属性。':undefined;},onCancel(){}});
 try{
  await view.waitFor(()=>findDataElement(view.tree,e=>e.props?.['aria-label']==='规则分组'),{label:'rule form rendered'});
  const set=(label,value)=>{const element=findDataElement(view.tree,e=>e.props?.['aria-label']===label);assert.ok(element,`missing ${label}`);element.props.onChange({target:{value}});view.render();};
  const form=()=>findDataElement(view.tree,e=>e.type==='form');
  set('规则分组','business');
  set('规则名称','故障停机必须创建维修工单');
  set('业务规则表达式',businessInput.expression);
  form().props.onSubmit({preventDefault(){}});view.render();
  assert.equal(submitted.kind,'business');assert.equal(submitted.name,'故障停机必须创建维修工单');assert.equal(submitted.objectId,'obj-equipment');assert.equal(submitted.expression,businessInput.expression);assert.equal(submitted.priority,50);
 }finally{view.unmount();}
 view=formDriver.mount(formDriver.FunctionForm,{objects,onSubmit:input=>{submitted=input;},onCancel(){}});
 try{
  const set=(label,value)=>{const element=findDataElement(view.tree,e=>e.props?.['aria-label']===label);element.props.onChange({target:{value}});view.render();};
  set('函数名称','计算连续运行时长');set('函数表达式',functionInput.expression);
  findDataElement(view.tree,e=>e.type==='form').props.onSubmit({preventDefault(){}});view.render();
  assert.equal(submitted.name,'计算连续运行时长');assert.equal(submitted.objectId,'obj-equipment');assert.equal(submitted.returns,'number');assert.equal(submitted.expression,functionInput.expression);
 }finally{view.unmount();}
 view=formDriver.mount(formDriver.SemanticForm,{objects,onSubmit:input=>{submitted=input;},onCancel(){}});
 try{
  const set=(label,value)=>{const element=findDataElement(view.tree,e=>e.props?.['aria-label']===label);element.props.onChange({target:{value}});view.render();};
  set('语义口径名称','设备可用率');set('语义业务定义',semanticInput.definition);set('语义同义词','OEE, 设备综合效率');
  findDataElement(view.tree,e=>e.type==='form').props.onSubmit({preventDefault(){}});view.render();
  assert.equal(submitted.name,'设备可用率');assert.deepEqual(submitted.synonyms,['OEE','设备综合效率']);assert.equal(submitted.ownerObjectId,'obj-equipment');
 }finally{view.unmount();}
 view=formDriver.mount(formDriver.BindingForm,{model,objects,onSubmit:input=>{submitted=input;},onCancel(){}});
 try{
  const set=(label,value)=>{const element=findDataElement(view.tree,e=>e.props?.['aria-label']===label);assert.ok(element,`missing ${label}`);element.props.onChange({target:{value}});view.render();};
  set('绑定名称','MES 设备台账绑定');set('来源名称','MES 设备台账');set('来源实体或表','equipment_master');set('源主键','equipment_id');set('源字段 设备名称','name');set('源字段 累计运行时长','hours');
  findDataElement(view.tree,e=>e.type==='form').props.onSubmit({preventDefault(){}});view.render();
  assert.equal(submitted.name,'MES 设备台账绑定');assert.equal(submitted.objectId,'obj-equipment');assert.equal(submitted.sourceEntity,'equipment_master');assert.equal(submitted.sourceKey,'equipment_id');assert.deepEqual(submitted.mappings,[{propertyId:'prop-name',sourceField:'name',transform:'direct'},{propertyId:'prop-hours',sourceField:'hours',transform:'direct'}]);
 }finally{view.unmount();}
});

test('nine-tab studio writes authored collections into native draft, validates, publishes and reloads',async t=>{
 const {service,sent,checks,store,items}=await makeService();
 const view=mountStudio(service);
 try{
  await openChip(view);
  await openTab(view,'rules','RulesFunctionsPanel');
  assert.equal(openDialogAndSubmit(view,{panelName:'RulesFunctionsPanel',openProp:'onAddRule',formName:'RuleForm',input:businessInput}),undefined);
  view.render();
  const rulesPanel=component(view,'RulesFunctionsPanel');
  assert.equal(rulesPanel.props.model.working.rules.length,1);
  assert.equal(openDialogAndSubmit(view,{panelName:'RulesFunctionsPanel',openProp:'onAddRule',formName:'RuleForm',input:identityInput}),'身份识别规则至少选择一个关键属性。');
  view.render();
  assert.equal(component(view,'RuleForm').props.onSubmit({...identityInput,keys:['prop-name']}),undefined);
  view.render();
  assert.equal(openDialogAndSubmit(view,{panelName:'RulesFunctionsPanel',openProp:'onAddFunction',formName:'FunctionForm',input:functionInput}),undefined);
  view.render();
  assert.equal(component(view,'RulesFunctionsPanel').props.model.working.functions.length,1);

  await openTab(view,'semantics','SemanticsPanel');
  assert.equal(openDialogAndSubmit(view,{panelName:'SemanticsPanel',openProp:'onAdd',formName:'SemanticForm',input:semanticInput}),undefined);
  view.render();
  assert.equal(component(view,'SemanticsPanel').props.items.length,1);

  await openTab(view,'bindings','BindingsPanel');
  assert.equal(openDialogAndSubmit(view,{panelName:'BindingsPanel',openProp:'onAdd',formName:'BindingForm',input:bindingInput}),undefined);
  view.render();
  assert.equal(component(view,'BindingsPanel').props.bindings.length,1);

  const save=firstData(view,'save');assert.equal(save.props.disabled,false,'authored draft is savable');
  save.props.onClick();
  await view.waitFor(()=>sent.length===1&&firstData(view,'notice')&&dataText(firstData(view,'notice')).includes('修订 2'),{label:'authored draft saved and read back'});
  const saveCommand=sent[0];assert.equal(saveCommand.kind,'saveModel');assert.equal(saveCommand.expectedRevision,1);
  const source=saveCommand.payload.sections.source;
  const business=source.working.rules[0];
  assert.equal(business.objectId,'obj-equipment');assert.equal(business.kind,'business');assert.equal(business.expression,businessInput.expression);assert.deepEqual(business.propertyIds,[]);assert.equal(business.priority,50);
  const identity=source.working.identityRules[0];
  assert.equal(identity.objectId,'obj-equipment');assert.deepEqual(identity.keys,['prop-name']);assert.equal(identity.matchPolicy,'exact');assert.deepEqual(identity.runtime,{kind:'exact-tuple',version:1});
  const fn=source.working.functions[0];
  assert.equal(fn.objectId,'obj-equipment');assert.equal(fn.executable,false);assert.equal(fn.expression,functionInput.expression);
  const semantic=source.semantics.items[0];
  assert.match(semantic.id,/^semantic-/);assert.deepEqual(semantic.versions,[]);assert.equal(semantic.draft.kind,'metric');assert.equal(semantic.draft.ownerObjectId,'obj-equipment');assert.equal(semantic.draft.definition,semanticInput.definition);assert.deepEqual(semantic.draft.synonyms,['OEE','设备综合效率']);assert.equal(semantic.draft.status,'draft');
  const binding=source.working.bindings[0];
  assert.equal(binding.objectId,'obj-equipment');assert.equal(binding.sourceEntity,'equipment_master');assert.equal(binding.sourceKey,'equipment_id');assert.deepEqual(binding.mappings.map(mapping=>[mapping.propertyId,mapping.sourceField]),[['prop-name','name'],['prop-hours','hours']]);

  firstData(view,'validate').props.onClick();view.render();
  await view.waitFor(()=>checks.length===1&&firstData(view,'notice')&&dataText(firstData(view,'notice')).includes('发布校验通过')&&firstData(view,'publish').props.disabled===false,{label:'saved draft validated'});
  firstData(view,'publish').props.onClick();view.render();
  await view.waitFor(()=>sent.length===2&&store.get(KEY)?.status==='published'&&firstData(view,'notice')&&dataText(firstData(view,'notice')).includes('修订 3'),{label:'authored draft published'});
  const publishCommand=sent[1];assert.equal(publishCommand.kind,'publishModel');assert.equal(publishCommand.expectedRevision,2);assert.deepEqual(publishCommand.payload,{modelId:MODEL_ID,version:'1.0'});
  assert.equal(items[0].status,'published');assert.equal(items[0].active,true);
  const persisted=store.get(KEY).definition.sections.source;
  assert.equal(persisted.working.rules.length,1);assert.equal(persisted.working.identityRules.length,1);assert.equal(persisted.working.functions.length,1);assert.equal(persisted.working.bindings.length,1);assert.equal(persisted.semantics.items.length,1);
 }finally{view.unmount();}

 const reloaded=mountStudio(service);
 try{
  await openChip(reloaded);
  await openTab(reloaded,'rules','RulesFunctionsPanel');
  await reloaded.waitFor(()=>component(reloaded,'RulesFunctionsPanel')?.props.model.working.rules.length===1&&component(reloaded,'RulesFunctionsPanel')?.props.model.working.identityRules.length===1&&component(reloaded,'RulesFunctionsPanel')?.props.model.working.functions.length===1,{label:'rules and function reloaded from published model'});
  await openTab(reloaded,'semantics','SemanticsPanel');
  await reloaded.waitFor(()=>component(reloaded,'SemanticsPanel')?.props.items.length===1,{label:'semantic reloaded from published model'});
  await openTab(reloaded,'bindings','BindingsPanel');
  await reloaded.waitFor(()=>component(reloaded,'BindingsPanel')?.props.bindings.length===1,{label:'binding reloaded from published model'});
 }finally{reloaded.unmount();}
});

test('collection panels render authored rules, functions, semantics and bindings',async t=>{
 const {store}=await makeService();
 const saved=store.get(KEY);const base=saved.definition.sections.source;
 const model=normalizeOntologyModel({...base,working:{...base.working,rules:[{id:'rule-business-1',kind:'business',key:'fault_requires_work_order',apiName:'fault_requires_work_order',name:businessInput.name,displayName:businessInput.name,objectId:'obj-equipment',expression:businessInput.expression,propertyIds:[],priority:50,description:'',semanticRefs:[]}],identityRules:[{id:'rule-identity-1',kind:'identity',key:'equipment_identity',apiName:'equipment_identity',name:identityInput.name,displayName:identityInput.name,objectId:'obj-equipment',keys:['prop-name'],matchPolicy:'exact',runtime:{kind:'exact-tuple',version:1},description:'',semanticRefs:[]}],functions:[{id:'fn-1',key:'calc_runtime',apiName:'calc_runtime',name:functionInput.name,displayName:functionInput.name,objectId:'obj-equipment',expression:functionInput.expression,returns:'number',returnType:'number',executable:false,status:'defined',description:'',semanticRefs:[]}],bindings:[{id:'binding-1',key:'mes_equipment',apiName:'mes_equipment',name:bindingInput.name,displayName:bindingInput.name,objectId:'obj-equipment',sourceName:bindingInput.sourceName,sourceType:'MES',sourceEntity:'equipment_master',sourceKey:'equipment_id',revision:'draft',mappings:[{propertyId:'prop-name',sourceField:'name',transform:'direct'},{propertyId:'prop-hours',sourceField:'hours',transform:'direct'}]}]},semantics:{items:[{id:'semantic-1',versions:[],draft:{id:'semantic-1',key:'equipment_availability',apiName:'equipment_availability',name:semanticInput.name,displayName:semanticInput.name,kind:'metric',definition:semanticInput.definition,synonyms:semanticInput.synonyms,linkedProperties:['prop-hours'],ownerObjectId:'obj-equipment',status:'draft',version:'0.1.0'}}]}});
 const objects=model.working.objects;
 const rules=driver.mount(driver.RulesFunctionsPanel,{model,objects,writable:true,busy:false,onAddRule(){},onDeleteRule(){},onAddFunction(){},onDeleteFunction(){}});
 try{
  await rules.waitFor(()=>collect(rules.tree,e=>e.props?.['data-ols']==='rule-card').length===2&&collect(rules.tree,e=>e.props?.['data-ols']==='function-card').length===1,{label:'rule and function cards rendered'});
  const cards=collect(rules.tree,e=>e.props?.['data-ols']==='rule-card');assert.ok(cards.some(card=>card.props['data-rule-kind']==='business'&&dataText(card).includes('故障停机必须创建维修工单')));assert.ok(cards.some(card=>card.props['data-rule-kind']==='identity'&&dataText(card).includes('设备名称')));assert.ok(dataText(collect(rules.tree,e=>e.props?.['data-ols']==='function-card')[0]).includes('已定义 · 未执行'));
 }finally{rules.unmount();}
 const semantics=driver.mount(driver.SemanticsPanel,{model,items:model.semantics.items,writable:true,busy:false,onAdd(){},onDelete(){}});
 try{await semantics.waitFor(()=>collect(semantics.tree,e=>e.props?.['data-ols']==='semantic-card').length===1,{label:'semantic card rendered'});assert.ok(dataText(collect(semantics.tree,e=>e.props?.['data-ols']==='semantic-card')[0]).includes('设备可用率'));}finally{semantics.unmount();}
 const bindings=driver.mount(driver.BindingsPanel,{model,objects,bindings:model.working.bindings,writable:true,busy:false,onAdd(){},onDelete(){}});
 try{await bindings.waitFor(()=>collect(bindings.tree,e=>e.props?.['data-ols']==='binding-card').length===1,{label:'binding card rendered'});assert.ok(dataText(collect(bindings.tree,e=>e.props?.['data-ols']==='binding-card')[0]).includes('MES 设备台账绑定'));}finally{bindings.unmount();}
});
