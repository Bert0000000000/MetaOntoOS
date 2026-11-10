import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';

const driver=modelComponentDriver();
const definitions=async()=>{
 const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
 return {definition,revision:1,status:'draft',digest:await canonicalModelDigest(definition)};
};
const kernel=async()=>{
 const record=await definitions();
 return {models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[{modelId:'供应模型',version:'1',digest:record.digest,revision:1,status:'draft',active:false}],pagination:{page:1,pageSize:20,total:1,totalPages:1}}),model:async()=>record,checkModel:async()=>({model:{modelId:'供应模型',version:'1',digest:record.digest},revision:1,status:'draft',valid:true,issues:[]}),command:async c=>({state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:2}}),operation:async()=>null};
};
const allElements=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>allElements(item,predicate));
 if(!React.isValidElement(tree))return [];
 return [...(predicate(tree)?[tree]:[]),...allElements(tree.props.children,predicate),...allElements(tree.props.footer,predicate)];
};
const buttons=tree=>allElements(tree,element=>element.type==='button');

const evidence=(quote,kind='direct',rowStart=2,rowEnd=5)=>({fileId:'file-one',sha256:'a'.repeat(64),kind,quote,explanation:'识别理由',location:{kind:'table',sheet:'设备',rowStart,rowEnd,columnStart:1,columnEnd:3}});
const recognitionTask={
 id:'task-one',revision:3,entry:'upload',createdAt:'2026-11-05T10:00:00Z',updatedAt:'2026-11-05T10:05:00Z',status:'ready',targetModelRevision:2,
 files:[{id:'file-one',name:'设备台账.xlsx',sha256:'a'.repeat(64),size:2048,format:'xlsx',parser:'excel',status:'parsed',availableSheets:[{sheet:'设备',firstRow:1,lastRow:5,columns:3}],tables:[{sheet:'设备',headerRow:1,columnStart:1,rowCount:5,columnCount:3,sampledRows:4,sampleLimit:50,rows:[],columns:[{column:1,name:'设备编号',nonEmpty:4,distinct:4,types:{string:4}}]}],blocks:[],warnings:['第 5 行为合计行，已忽略']}],
 selections:[],runs:[{id:'run-one',startedAt:'2026-11-05T10:02:00Z',finishedAt:'2026-11-05T10:03:00Z',targetModelRevision:2,provenance:'server-analyzer',status:'succeeded'}],
 candidates:[
  {id:'candidate-object',kind:'object',definition:{id:'equipment',name:'设备',key:'equipment',description:'生产设备',parentId:'',identifier:'设备编号',lifecycle:['active'],semanticRefs:[],properties:[]},evidence:[evidence('设备编号 设备名称')],rationale:'台账每行是一台设备',questions:['是否需要维护折旧年限？']},
  {id:'candidate-relation',kind:'relation',definition:{id:'equipment-product',name:'设备产出产品',key:'equipment_product',from:'equipment',to:'product',cardinality:'1:n'},evidence:[evidence('产出产品列', 'statistic')],rationale:'台账包含产出产品列',questions:[]},
  {id:'candidate-semantic',kind:'semantic',definition:{id:'equipment-status',name:'设备状态口径',key:'equipment_status',kind:'enum',definition:'设备当前运行状态',scope:'生产设备',settings:{},changeNote:''},evidence:[evidence('状态列取值', 'inference')],rationale:'状态列存在重复取值',questions:[]},
 ],
 questions:['设备台账是否覆盖全部产线？'],
};

const recognitionService=(overrides={})=>{const calls=[];const service={calls,list:async()=>[recognitionTask,{...recognitionTask,id:'task-two',files:[{...recognitionTask.files[0],id:'file-two',name:'产线清单.csv'}],candidates:[]}],get:async id=>{calls.push(id);return {...recognitionTask,id};},...overrides};return service;};
const waitPanel=(view)=>view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecognitionToolPanel),{label:'recognition tool panel mounted'});
const panelOf=view=>findDataElement(view.tree,element=>element.type===driver.RecognitionToolPanel);

test('the read-only panel renders files, candidates, evidence and task status from the recognition contract',async()=>{
 const service=recognitionService(),view=driver.mount(driver.RecognitionToolPanel,{service,taskId:'task-one',onClose(){}});
 try{
  await view.waitFor(tree=>/设备台账\.xlsx/.test(dataText(tree)),{label:'recognition task detail rendered'});
  const text=dataText(view.tree);
  assert.match(text,/设备台账\.xlsx/);assert.match(text,/已解析/);assert.match(text,/2 KiB/);assert.match(text,/1 个工作表/);
  assert.match(text,/待审核/);assert.match(text,/任务修订 3 · 目标本体修订 2/);
  assert.match(text,/设备/);assert.match(text,/设备产出产品/);assert.match(text,/设备状态口径/);
  assert.match(text,/业务对象/);assert.match(text,/关系/);assert.match(text,/语义口径/);
  assert.match(text,/台账每行是一台设备/);assert.match(text,/设备编号 设备名称/);
  assert.match(text,/工作表 设备 · 第 2–5 行 · 第 1–3 列/);
  assert.match(text,/直接证据/);assert.match(text,/统计证据/);assert.match(text,/推断证据/);
  assert.match(text,/是否需要维护折旧年限/);assert.match(text,/设备台账是否覆盖全部产线/);
  assert.match(text,/采纳只经内核模型变更命令/);
  // Read-only boundary: no adoption/save controls and no editable inputs.
  const inputs=allElements(view.tree,element=>element.type==='input');
  assert.equal(inputs.filter(element=>element.props.type==='file'&&element.props['aria-label']==='选择识别文件').length,1,'the upload entry exposes one file selector');
  assert.equal(inputs.filter(element=>element.props.type!=='file').length,0,'no model-write inputs before confirmation');
  const labels=buttons(view.tree).map(button=>dataText(button));
  for(const forbidden of ['确认采纳','保存','提交','发布'])assert.ok(!labels.some(label=>label.includes(forbidden)),'no confirmed write control: '+forbidden);
  assert.ok(labels.some(label=>label.includes('核对采纳变更')&&label.includes('（0）')),'adoption plan requires a selection');
  assert.ok(labels.some(label=>label.includes('关闭识别审核')));
  assert.equal(service.calls.at(-1),'task-one');
 }finally{view.unmount();}
});

test('without a task id the panel lists tasks and opens one read-only on selection',async()=>{
 const service=recognitionService(),view=driver.mount(driver.RecognitionToolPanel,{service,onClose(){}});
 try{
  await view.waitFor(tree=>!!dataButton(tree,'设备台账.xlsx待审核 · 修订 3'),{label:'task list rendered'});
  assert.match(dataText(view.tree),/选择一个识别任务|识别任务/);
  const items=buttons(view.tree).filter(button=>dataText(button).includes('产线清单.csv'));
  assert.equal(items.length,1,'second task is listed');
  items[0].props.onClick();
  await view.waitFor(tree=>/产线清单\.csv/.test(dataText(tree))&&/任务修订 3/.test(dataText(tree)),{label:'selected task detail rendered'});
  assert.equal(service.calls.at(-1),'task-two');
 }finally{view.unmount();}
});

test('without a recognition service the panel states the gap instead of fabricating tasks',()=>{
 const view=driver.mount(driver.RecognitionToolPanel,{onClose(){}});
 try{
  const text=dataText(view.tree);
  assert.match(text,/识别服务尚未接入/);assert.match(text,/无法读取任务与候选/);
  assert.equal(buttons(view.tree).length,2,'only the close controls remain');
 }finally{view.unmount();}
});

test('a recognition read failure shows a readable error and the retry control reloads the task',async()=>{
 let fail=true;const service=recognitionService({get:async id=>{service.calls.push(id);if(fail)throw Error('识别服务暂不可用。');return {...recognitionTask,id};},list:async()=>[]});
 const view=driver.mount(driver.RecognitionToolPanel,{service,taskId:'task-one',onClose(){}});
 try{
  await view.waitFor(tree=>/识别服务暂不可用/.test(dataText(tree)),{label:'recognition error rendered'});
  assert.ok(dataButton(view.tree,'重新读取识别任务'));
  fail=false;
  dataButton(view.tree,'重新读取识别任务').props.onClick();
  await view.waitFor(tree=>/设备台账\.xlsx/.test(dataText(tree)),{label:'retried task rendered'});
 }finally{view.unmount();}
});

test('the workbench opens the recognition panel from its reserved entry and closes back to the model workbench',async()=>{
 const api=await kernel(),session=new ModelWorkspaceSession(api);await session.open({modelId:'供应模型',version:'1'});
 const service=recognitionService(),view=driver.mount(driver.OntologyModelWorkspace,{service:api,session,identityKey:'account-a',recognition:service});
 try{
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.OntologyWorkbenchEditor),{label:'workbench rendered'});
  const workbench=findDataElement(view.tree,element=>element.type===driver.OntologyWorkbenchEditor);
  assert.equal(typeof workbench.props.onOpenRecognition,'function','reserved recognition entry is wired');
  workbench.props.onOpenRecognition();
  await waitPanel(view);
  assert.equal(panelOf(view).props.service,service);
  assert.equal(panelOf(view).props.taskId,undefined);
  panelOf(view).props.onClose();
  await view.waitFor(tree=>!findDataElement(tree,element=>element.type===driver.RecognitionToolPanel),{label:'panel closed'});
  assert.ok(findDataElement(view.tree,element=>element.type===driver.OntologyWorkbenchEditor),'closing the panel returns to the workbench');
 }finally{view.unmount();session.dispose();}
});

test('a recognition deep link opens the panel on the requested task even before a model is opened',async()=>{
 const api=await kernel(),session=new ModelWorkspaceSession(api);
 const service=recognitionService(),view=driver.mount(driver.OntologyModelWorkspace,{service:api,session,identityKey:'account-a',recognition:service,initialRecognitionTaskId:'task-one'});
 try{
  await waitPanel(view);
  assert.equal(panelOf(view).props.taskId,'task-one');
  assert.equal(panelOf(view).props.service,service);
 }finally{view.unmount();session.dispose();}
});

test('ontology center routes #ontology-recognition into the single workbench instead of the legacy page',async()=>{
 const previous=globalThis.window,listeners=new Map();
 globalThis.window={location:{hash:''},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),history:{replaceState(){}}};
 try{
  const service=await kernel(),recognition=recognitionService(),view=driver.mount(driver.OntologyCenterPage,{service,legacy:React.createElement('div',null,'原建模页面'),recognition});
  const workspace=()=>findDataElement(view.tree,element=>element.type===driver.OntologyModelWorkspace);
  assert.equal(workspace().props.initialRecognitionTaskId,undefined);
  assert.equal(workspace().props.initialRecognitionOpen,false);
  for(const [hash,expected] of [['#ontology-recognition=task-one','task-one'],['#ontology-recognition=task-two','task-two']]){
   globalThis.window.location.hash=hash;listeners.get('hashchange')();await view.flush();
   assert.equal(workspace().props.initialRecognitionTaskId,expected);
   assert.equal(workspace().props.initialRecognitionOpen,true);
   assert.equal(findDataElement(view.tree,element=>element.props['aria-label']==='本体模型工作区容器').props.hidden,false,'workbench stays visible');
   assert.equal(findDataElement(view.tree,element=>element.props['aria-label']==='既有建模工作区'),null,'legacy page is not opened by recognition deep links');
  }
  globalThis.window.location.hash='#ontology-recognition';listeners.get('hashchange')();await view.flush();
  assert.equal(workspace().props.initialRecognitionTaskId,undefined);
  assert.equal(workspace().props.initialRecognitionOpen,true,'entry hash opens the panel without a task');
  assert.equal(workspace().props.recognition,recognition,'recognition service is wired into the workspace');
  view.unmount();
 }finally{globalThis.window=previous;}
});
