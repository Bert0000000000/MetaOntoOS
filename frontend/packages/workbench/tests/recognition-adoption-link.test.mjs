import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {projectWorkbenchModel} from '../src/services/ontology-workbench-projection.ts';

const driver=modelComponentDriver();
const all=(tree,predicate)=>{if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate));if(!React.isValidElement(tree))return [];return [...(predicate(tree)?[tree]:[]),...all(tree.props.children,predicate),...all(tree.props.footer,predicate)];};
const control=(tree,predicate)=>{const found=findDataElement(tree,predicate);assert.ok(found,'control exists');return found;};
const checkbox=(tree,index)=>{const boxes=all(tree,element=>element.type==='input'&&element.props.type==='checkbox');assert.ok(boxes[index],'candidate checkbox '+index);return boxes[index];};
const select=(view,label)=>control(view.tree,element=>element.type==='select'&&element.props['aria-label']===label);
const setSelect=(view,label,value)=>{select(view,label).props.onChange({target:{value}});};
const buttonWith=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).startsWith(label));

const targetModel={schemaVersion:2,working:{objects:[{id:'customer',name:'客户',key:'customer',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]},{id:'equipment-existing',name:'设备档案',key:'equipment',parentId:'',description:'已发布设备对象',identifier:'equipment_code',lifecycle:['active'],semanticRefs:[],properties:[{id:'equipment-name',name:'设备名称',key:'name',type:'string',origin:'source',required:true,description:''},{id:'equipment-code',name:'设备编号',key:'code',type:'string',origin:'source',required:false,description:''}]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
const definition=projectWorkbenchModel(targetModel,{modelId:'供应模型',version:'1'});
const task={id:'task-one',revision:3,entry:'upload',createdAt:'x',updatedAt:'y',status:'ready',targetModelRevision:2,
 files:[{id:'file-one',name:'设备台账.xlsx',sha256:'a'.repeat(64),size:2048,format:'xlsx',parser:'excel',status:'parsed',availableSheets:[{sheet:'设备',firstRow:1,lastRow:3,columns:2}],tables:[{sheet:'设备',headerRow:1,columnStart:1,rowCount:3,columnCount:2,sampledRows:2,sampleLimit:50,rows:[],columns:[{column:1,name:'设备编号',nonEmpty:2,distinct:2,types:{}},{column:2,name:'设备名称',nonEmpty:2,distinct:2,types:{}}]}],blocks:[],warnings:[]}],
 selections:[],runs:[],questions:[],candidates:[{id:'candidate-object',kind:'object',definition:{id:'equipment',name:'设备',key:'equipment',properties:[{id:'name',name:'设备名称',type:'string',origin:'source',required:true,key:'name'},{id:'code',name:'设备编号',type:'string',origin:'source',required:false,key:'code'}],discovery:{mappings:[{fileId:'file-one',sheet:'设备',bindings:[{propertyId:'name',sourceField:'设备名称'},{propertyId:'code',sourceField:'设备编号'}]}]}},evidence:[{fileId:'file-one',sha256:'a'.repeat(64),kind:'direct',quote:'设备编号 设备名称',explanation:'表头证据',location:{kind:'table',sheet:'设备',rowStart:1,rowEnd:3,columnStart:1,columnEnd:2}}],rationale:'设备台账每行一台设备',questions:[]}]};
const recognition=()=>{const calls=[];const service={calls,legacyAdopt:0,list:async()=>[task],get:async id=>{calls.push(['get',id]);return {...task,id};},adopt:async()=>{service.legacyAdopt++;throw Error('legacy adopt must not be called');}};return service;};
const kernel=async({command}={})=>{const digest=await canonicalModelDigest(definition),calls=[],operations=[];const service={
 calls,operations,
 models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[{modelId:'供应模型',version:'1',digest,revision:2,status:'published',active:true}],pagination:{page:1,pageSize:50,total:1,totalPages:1}}),
 model:async()=>({definition:structuredClone(definition),revision:2,status:'published',digest}),
 checkModel:async()=>{throw Error('unused');},
 command:async c=>{calls.push(c);return command?command(c):{state:'committed',operationId:c.operationId,receipt:{kind:'adoptRecognitionCandidates',entityId:c.payload.taskId,revision:7}};},
 operation:async id=>{operations.push(id);return null;},
};return service;};
const mount=async(service,api)=>{
 const view=driver.mount(driver.RecognitionToolPanel,{service,kernel:api,taskId:'task-one',onClose(){}});
 await view.waitFor(tree=>/候选定义/.test(dataText(tree))&&all(tree,element=>element.type==='input'&&element.props.type==='checkbox').length===1,{label:'adoption choices ready'});
 select(view,'采纳去向').props.onChange({target:{value:'供应模型'}});
 view.render();
 await view.flush();
 return view;
};
// Drive the link-existing plan: target object, source identity field and two candidate→target mappings.
const planLink=(view)=>{
 checkbox(view.tree,0).props.onChange({target:{checked:true}});view.render();
 setSelect(view,`采纳方式 candidate-object`,'link-existing');view.render();
 setSelect(view,'关联目标对象 candidate-object','equipment-existing');view.render();
 setSelect(view,'来源标识字段 candidate-object file-one 设备','设备编号');view.render();
 setSelect(view,'来源字段 candidate-object file-one 设备 0','设备名称');view.render();
 buttonWith(view.tree,'添加属性映射').props.onClick();view.render();
 setSelect(view,'候选属性 candidate-object file-one 设备 1','code');view.render();
 setSelect(view,'目标属性 candidate-object file-one 设备 1','equipment-code');view.render();
 setSelect(view,'来源字段 candidate-object file-one 设备 1','设备编号');view.render();
};

test('link-existing adoption sends the exact reviewed target/source mapping payload and never calls legacy adopt',async()=>{
 const recognitionService=recognition(),api=await kernel(),view=await mount(recognitionService,api);
 try{
  planLink(view);
  assert.match(dataText(view.tree),/设备档案/);
  assert.match(dataText(view.tree),/已有关联对象/);
  const plan=buttonWith(view.tree,'核对采纳变更（1）');
  assert.equal(plan.props.disabled,false,'a fully reviewed link plan is submittable');
  assert.match(dataText(view.tree),/关联已有对象 1 个/);
  plan.props.onClick();view.render();
  assert.match(dataText(view.tree),/关联已有对象 设备档案/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>api.calls.length===1,{label:'link-existing command sent'});
  const command=api.calls[0];
  assert.equal(command.kind,'adoptRecognitionCandidates');
  assert.equal(command.payload.expectedModelRevision,2);
  assert.deepEqual(command.payload.candidates,[{candidateId:'candidate-object',decision:'adopt',mode:'link-existing',targetObjectId:'equipment-existing',sources:[{fileId:'file-one',sheet:'设备',sourceKey:'设备编号',mappings:[
   {candidatePropertyId:'name',targetPropertyId:'equipment-name',sourceField:'设备名称'},
   {candidatePropertyId:'code',targetPropertyId:'equipment-code',sourceField:'设备编号'},
  ]}]}]);
  assert.equal(recognitionService.legacyAdopt,0);
  await view.waitFor(tree=>/已写入内核 draft/.test(dataText(tree)),{label:'draft notice'});
  assert.match(dataText(view.tree),/尚未发布/);
  assert.doesNotMatch(dataText(view.tree),/需在本体目录保存\/发布/,'the panel keeps the publish step');
 }finally{view.unmount();}
});

test('cancelling the link confirmation keeps the target, sources and mappings',async()=>{
 const recognitionService=recognition(),api=await kernel(),view=await mount(recognitionService,api);
 try{
  planLink(view);
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'取消采纳').props.onClick();view.render();
  assert.equal(api.calls.length,0);
  assert.equal(select(view,'关联目标对象 candidate-object').props.value,'equipment-existing');
  assert.equal(select(view,'来源标识字段 candidate-object file-one 设备').props.value,'设备编号');
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false);
 }finally{view.unmount();}
});

test('a kernel rejection keeps the link configuration and reports the stable reason',async()=>{
 const recognitionService=recognition(),api=await kernel({command:async c=>({state:'rejected',operationId:c.operationId,code:'LINK_BINDING_CONFLICT'})}),view=await mount(recognitionService,api);
 try{
  planLink(view);
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/已有不同映射/.test(dataText(tree)),{label:'link rejection reason'});
  assert.match(dataText(view.tree),/候选选择与关联配置已保留/);
  assert.equal(select(view,'关联目标对象 candidate-object').props.value,'equipment-existing','target selection survives');
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false,'rejection keeps the plan retryable');
 }finally{view.unmount();}
});

test('an incomplete link plan blocks confirmation with explicit issues',async()=>{
 const recognitionService=recognition(),api=await kernel(),view=await mount(recognitionService,api);
 try{
  checkbox(view.tree,0).props.onChange({target:{checked:true}});view.render();
  setSelect(view,`采纳方式 candidate-object`,'link-existing');view.render();
  setSelect(view,'关联目标对象 candidate-object','equipment-existing');view.render();
  assert.match(dataText(view.tree),/请选择来源标识字段/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,true);
  assert.equal(api.calls.length,0);
 }finally{view.unmount();}
});
