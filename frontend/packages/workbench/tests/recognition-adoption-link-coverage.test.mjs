import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {projectWorkbenchModel} from '../src/services/ontology-workbench-projection.ts';

const driver=modelComponentDriver();
const all=(tree,predicate)=>{if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate));if(!React.isValidElement(tree))return [];return [...(predicate(tree)?[tree]:[]),...all(tree.props.children,predicate),...all(tree.props.footer,predicate)];};
const checkbox=(tree,index)=>{const boxes=all(tree,element=>element.type==='input'&&element.props.type==='checkbox');assert.ok(boxes[index],'candidate checkbox '+index);return boxes[index];};
const control=(tree,predicate)=>{const found=findDataElement(tree,predicate);assert.ok(found,'control exists');return found;};
const select=(view,label)=>control(view.tree,element=>element.type==='select'&&element.props['aria-label']===label);
const setSelect=(view,label,value)=>{control(view.tree,element=>element.type==='select'&&element.props['aria-label']===label).props.onChange({target:{value}});};
const selectValue=(view,label)=>control(view.tree,element=>element.type==='select'&&element.props['aria-label']===label).props.value;
const buttonWith=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).startsWith(label));
const sourceFieldset=(tree,candidateId,source)=>control(tree,element=>element.type==='fieldset'&&element.props['aria-label']===`关联来源 ${candidateId} ${source.fileId} ${source.sheet}`);
const addMappingButton=(tree,candidateId,source)=>control(sourceFieldset(tree,candidateId,source),element=>element.type==='button'&&dataText(element).startsWith('添加属性映射'));

const targetModel={schemaVersion:2,working:{objects:[{id:'customer',name:'客户',key:'customer',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]},{id:'equipment-existing',name:'设备档案',key:'equipment',parentId:'',description:'已发布设备对象',identifier:'equipment_code',lifecycle:['active'],semanticRefs:[],properties:[{id:'equipment-name',name:'设备名称',key:'name',type:'string',origin:'source',required:true,description:''},{id:'equipment-code',name:'设备编号',key:'code',type:'string',origin:'source',required:false,description:''}]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
const definition=projectWorkbenchModel(targetModel,{modelId:'供应模型',version:'1'});
const file=(id,name,sheet,columns)=>({id,name,sha256:(id==='file-one'?'a':'b').repeat(64),size:2048,format:'xlsx',parser:'excel',status:'parsed',availableSheets:[{sheet,firstRow:1,lastRow:3,columns:columns.length}],tables:[{sheet,headerRow:1,columnStart:1,rowCount:3,columnCount:columns.length,sampledRows:2,sampleLimit:50,rows:[],columns:columns.map((column,index)=>({column:index+1,name:column,nonEmpty:2,distinct:2,types:{}}))}],blocks:[],warnings:[]});
const fileOne=file('file-one','设备台账.xlsx','设备',['设备编号','设备名称']);
const fileTwo=file('file-two','产线台账.xlsx','产线',['产线编号','产线名称']);
const objectCandidate=(id,overrides={})=>({id,kind:'object',definition:{id:'equipment',name:'设备',key:'equipment',properties:[{id:'name',name:'设备名称',type:'string',origin:'source',required:true,key:'name'},{id:'code',name:'设备编号',type:'string',origin:'source',required:false,key:'code'}],discovery:{mappings:[{fileId:'file-one',sheet:'设备',bindings:[{propertyId:'name',sourceField:'设备名称'},{propertyId:'code',sourceField:'设备编号'}]},{fileId:'file-two',sheet:'产线',bindings:[{propertyId:'name',sourceField:'产线名称'},{propertyId:'code',sourceField:'产线编号'}]}]}},evidence:[
  {fileId:'file-one',sha256:'a'.repeat(64),kind:'direct',quote:'设备编号 设备名称',explanation:'表头',location:{kind:'table',sheet:'设备',rowStart:1,rowEnd:3,columnStart:1,columnEnd:2}},
  {fileId:'file-two',sha256:'b'.repeat(64),kind:'direct',quote:'产线编号 产线名称',explanation:'表头',location:{kind:'table',sheet:'产线',rowStart:1,rowEnd:3,columnStart:1,columnEnd:2}},
 ],rationale:'台账每行一台设备',questions:[],...overrides});
const relationCandidate={id:'candidate-relation',kind:'relation',definition:{id:'equipment-product',name:'设备产出产品',key:'equipment_product',from:'equipment',to:'customer',cardinality:'1:n'},evidence:[],rationale:'关系候选',questions:[]};
const semanticCandidate={id:'candidate-semantic',kind:'semantic',definition:{id:'equipment-status',name:'设备状态口径',key:'equipment_status',kind:'enum',definition:'状态口径',scope:'设备'},evidence:[],rationale:'语义候选',questions:[]};
const task=(candidates,files=[fileOne,fileTwo])=>({id:'task-one',revision:3,entry:'upload',createdAt:'x',updatedAt:'y',status:'ready',targetModelRevision:2,files,selections:[],runs:[],questions:[],candidates});
const recognition=taskValue=>{const calls=[];const service={calls,legacyAdopt:0,list:async()=>[taskValue],get:async id=>{calls.push(['get',id]);return {...taskValue,id};},adopt:async()=>{service.legacyAdopt++;throw Error('legacy adopt must not be called');}};return service;};
const kernel=async({command}={})=>{const digest=await canonicalModelDigest(definition),calls=[],operations=[];const service={calls,operations,
 models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[{modelId:'供应模型',version:'1',digest,revision:2,status:'published',active:true}],pagination:{page:1,pageSize:50,total:1,totalPages:1}}),
 model:async()=>({definition:structuredClone(definition),revision:2,status:'published',digest}),
 checkModel:async()=>{throw Error('unused');},
 command:async c=>{calls.push(c);return command?command(c):{state:'committed',operationId:c.operationId,receipt:{kind:'adoptRecognitionCandidates',entityId:c.payload.taskId,revision:7}};},
 operation:async id=>{operations.push(id);return null;},
};return service;};
const mount=async(taskValue,api,expected=1)=>{const service=recognition(taskValue);const view=driver.mount(driver.RecognitionToolPanel,{service,kernel:api,taskId:'task-one',onClose(){}});
 await view.waitFor(tree=>all(tree,element=>element.type==='input'&&element.props.type==='checkbox').length===expected,{label:'candidate choices ready'});
 select(view,'目标对象类型').props.onChange({target:{value:'供应模型'}});
 view.render();
 await view.flush();
 return {service,view};};
const startLink=(view,index,candidateId)=>{checkbox(view.tree,index).props.onChange({target:{checked:true}});view.render();setSelect(view,`采纳方式 ${candidateId}`,'link-existing');view.render();setSelect(view,`关联目标对象 ${candidateId}`,'equipment-existing');view.render();};
const configureSource=(view,candidateId,source,identityField,nameField)=>{
 setSelect(view,`来源标识字段 ${candidateId} ${source.fileId} ${source.sheet}`,identityField);view.render();
 setSelect(view,`来源字段 ${candidateId} ${source.fileId} ${source.sheet} 0`,nameField);view.render();
 addMappingButton(view.tree,candidateId,source).props.onClick();view.render();
 const boxSource=source;
 setSelect(view,`候选属性 ${candidateId} ${boxSource.fileId} ${boxSource.sheet} 1`,'code');view.render();
 setSelect(view,`目标属性 ${candidateId} ${boxSource.fileId} ${boxSource.sheet} 1`,'equipment-code');view.render();
 setSelect(view,`来源字段 ${candidateId} ${boxSource.fileId} ${boxSource.sheet} 1`,identityField);view.render();
};

test('two evidence sources render and submit an exact multi-source link plan',async()=>{
 const api=await kernel(),{service,view}=await mount(task([objectCandidate('candidate-object')]),api);
 try{
  startLink(view,0,'candidate-object');
  assert.equal(all(view.tree,element=>element.type==='fieldset'&&String(element.props['aria-label']).startsWith('关联来源 candidate-object')).length,2,'both evidence sheets are rendered');
  configureSource(view,'candidate-object',{fileId:'file-one',sheet:'设备'},'设备编号','设备名称');
  configureSource(view,'candidate-object',{fileId:'file-two',sheet:'产线'},'产线编号','产线名称');
  const plan=buttonWith(view.tree,'核对采纳变更（1）');
  assert.equal(plan.props.disabled,false);
  plan.props.onClick();view.render();
  assert.match(dataText(view.tree),/关联已有对象 设备档案 · 2 个来源/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>api.calls.length===1,{label:'multi-source command sent'});
  assert.deepEqual(api.calls[0].payload.candidates,[{candidateId:'candidate-object',decision:'adopt',mode:'link-existing',targetObjectId:'equipment-existing',sources:[
   {fileId:'file-one',sheet:'设备',sourceKey:'设备编号',mappings:[{candidatePropertyId:'name',targetPropertyId:'equipment-name',sourceField:'设备名称'},{candidatePropertyId:'code',targetPropertyId:'equipment-code',sourceField:'设备编号'}]},
   {fileId:'file-two',sheet:'产线',sourceKey:'产线编号',mappings:[{candidatePropertyId:'name',targetPropertyId:'equipment-name',sourceField:'产线名称'},{candidatePropertyId:'code',targetPropertyId:'equipment-code',sourceField:'产线编号'}]},
  ]}]);
  assert.equal(service.legacyAdopt,0);
 }finally{view.unmount();}
});

test('sources can be removed down to one and re-added from the candidate evidence',async()=>{
 const api=await kernel(),{view}=await mount(task([objectCandidate('candidate-object')]),api);
 try{
  startLink(view,0,'candidate-object');
  configureSource(view,'candidate-object',{fileId:'file-one',sheet:'设备'},'设备编号','设备名称');
  configureSource(view,'candidate-object',{fileId:'file-two',sheet:'产线'},'产线编号','产线名称');
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false);
  control(view.tree,element=>element.type==='button'&&element.props['aria-label']==='移除来源 candidate-object file-two 产线').props.onClick();view.render();
  assert.equal(all(view.tree,element=>element.type==='fieldset'&&String(element.props['aria-label']).startsWith('关联来源 candidate-object')).length,1);
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false,'a single reviewed source stays submittable');
  const add=control(view.tree,element=>element.type==='select'&&element.props['aria-label']==='添加来源 candidate-object');
  add.props.onChange({target:{value:JSON.stringify(['file-two','产线'])}});view.render();
  assert.equal(all(view.tree,element=>element.type==='fieldset'&&String(element.props['aria-label']).startsWith('关联来源 candidate-object')).length,2);
  // The re-added sheet starts from seeded required mappings and needs its own identity field.
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,true,'an unconfigured re-added source blocks the plan');
  configureSource(view,'candidate-object',{fileId:'file-two',sheet:'产线'},'产线编号','产线名称');
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false);
 }finally{view.unmount();}
});

test('duplicate target/file/sheet across two candidate plans is rejected locally with a readable issue',async()=>{
 const api=await kernel(),{view}=await mount(task([objectCandidate('candidate-object'),objectCandidate('candidate-object-2')]),api,2);
 try{
  startLink(view,0,'candidate-object');
  configureSource(view,'candidate-object',{fileId:'file-one',sheet:'设备'},'设备编号','设备名称');
  startLink(view,1,'candidate-object-2');
  configureSource(view,'candidate-object-2',{fileId:'file-one',sheet:'设备'},'设备编号','设备名称');
  assert.match(dataText(view.tree),/同一目标对象\/文件\/工作表在多个候选计划中重复/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（2）').props.disabled,true);
  assert.equal(api.calls.length,0);
 }finally{view.unmount();}
});

test('server link rejections surface the stable Chinese reason and keep the reviewed configuration',async()=>{
 const cases=[
  ['LINK_BINDING_CONFLICT',/已有不同映射/],
  ['LINK_IDENTITY_INVALID',/来源标识有重复或缺失/],
  ['LINK_REQUIRED_MAPPING',/必填来源属性缺少映射/],
  ['LINK_TYPE_MISMATCH',/类型不同/],
  ['LINK_INVALID',/关联计划与当前任务\/模型不一致/],
 ];
 for(const [code,pattern] of cases){
  const api=await kernel({command:async c=>({state:'rejected',operationId:c.operationId,code})}),{view}=await mount(task([objectCandidate('candidate-object')],[fileOne]),api);
  try{
   startLink(view,0,'candidate-object');
   configureSource(view,'candidate-object',{fileId:'file-one',sheet:'设备'},'设备编号','设备名称');
   buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
   dataButton(view.tree,'确认采纳并写入内核').props.onClick();
   await view.waitFor(tree=>pattern.test(dataText(tree)),{label:'rejection '+code});
   assert.match(dataText(view.tree),/候选选择与关联配置已保留/);
   assert.equal(selectValue(view,'关联目标对象 candidate-object'),'equipment-existing','target retained after '+code);
   assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false,'plan stays retryable after '+code);
   assert.equal(api.calls.length,1,'no automatic resubmission after '+code);
  }finally{view.unmount();}
 }
});

test('relation and semantic candidates keep the create/skip envelope without link fields',async()=>{
 const api=await kernel(),{view}=await mount(task([relationCandidate,semanticCandidate],[fileOne]),api,2);
 try{
  checkbox(view.tree,0).props.onChange({target:{checked:true}});view.render();
  checkbox(view.tree,1).props.onChange({target:{checked:true}});view.render();
  assert.equal(findDataElement(view.tree,element=>element.type==='select'&&String(element.props['aria-label']).startsWith('采纳方式')),null,'non-object candidates cannot link');
  buttonWith(view.tree,'核对采纳变更（2）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>api.calls.length===1,{label:'mixed-kind command sent'});
  assert.deepEqual(api.calls[0].payload.candidates,[
   {candidateId:'candidate-relation',decision:'adopt'},
   {candidateId:'candidate-semantic',decision:'adopt'},
  ]);
  for(const candidate of api.calls[0].payload.candidates){assert.equal(Object.hasOwn(candidate,'mode'),false);assert.equal(Object.hasOwn(candidate,'targetObjectId'),false);assert.equal(Object.hasOwn(candidate,'sources'),false);}
 }finally{view.unmount();}
});
