import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {createHttpOntologyKernelService} from '../src/services/http-ontology-kernel-service.ts';
import {NEW_TYPE_DESTINATION} from '../src/features/ontology/recognition/adoption-target.ts';

const driver=modelComponentDriver();
const allElements=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>allElements(item,predicate));
 if(!React.isValidElement(tree))return [];
 return [...(predicate(tree)?[tree]:[]),...allElements(tree.props.children,predicate),...allElements(tree.props.footer,predicate)];
};
const checkbox=(tree,index)=>{
 const boxes=allElements(tree,element=>element.type==='input'&&element.props.type==='checkbox');
 assert.ok(boxes[index],'candidate choice '+index);return boxes[index];
};
const targetSelect=tree=>findDataElement(tree,element=>element.type==='select'&&element.props.name==='recognition-target-type');
const optionLabels=select=>allElements(select,element=>element.type==='option').map(option=>dataText(option));
const planButton=tree=>findDataElement(tree,element=>element.type==='button'&&dataText(element).includes('核对采纳变更'));
const chooseTarget=(view,modelId)=>{const select=targetSelect(view.tree);assert.ok(select,'target type selector exists');select.props.onChange({target:{value:modelId}});view.render();};

const evidence={fileId:'file-one',sha256:'a'.repeat(64),kind:'direct',quote:'设备编号',explanation:'识别理由',location:{kind:'table',sheet:'设备',rowStart:2,rowEnd:5,columnStart:1,columnEnd:3}};
const task={id:'task-one',revision:3,entry:'upload',createdAt:'2026-11-05T10:00:00Z',updatedAt:'2026-11-05T10:05:00Z',status:'ready',targetModelRevision:2,
 files:[],selections:[],runs:[],questions:[],
 candidates:[
  {id:'candidate-object',kind:'object',definition:{id:'equipment',name:'设备',key:'equipment'},evidence:[evidence],rationale:'台账每行是一台设备',questions:[]},
  {id:'candidate-relation',kind:'relation',definition:{id:'equipment-product',name:'设备产出产品',key:'equipment_product',from:'equipment',to:'product',cardinality:'1:n'},evidence:[evidence],rationale:'台账包含产出产品列',questions:[]},
 ],
};
const recognition=()=>{const service={calls:[],list:async()=>[task],get:async id=>{service.calls.push(['get',id]);return {...task,id};},adopt:async()=>{throw Error('legacy adopt must not be called');}};return service;};
const page=(items,{page:pageNumber=1,totalPages=1}={})=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:pageNumber,pageSize:50,total:items.length,totalPages}});
const published=(modelId,overrides={})=>({modelId,version:'1.0',digest:'a'.repeat(64),revision:2,status:'published',active:true,...overrides});
const mount=(kernel,taskId='task-one')=>driver.mount(driver.RecognitionToolPanel,{service:recognition(),kernel,taskId,onClose(){}});
const waitReady=view=>view.waitFor(tree=>/候选定义/.test(dataText(tree))&&targetSelect(tree)?.props.disabled===false,{label:'target type selector ready'});
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});

test('the target selector lists only published active object types from every directory page and starts unselected',async()=>{
 const pages=[
  page([published('ot-draft',{status:'draft',active:false}),published('ot-inactive',{active:false}),published('ot-device',{objectTypeName:'设备',revision:5})],{page:1,totalPages:2}),
  page([published('ot-device',{version:'2',revision:6,objectTypeName:'设备'}),published('ot-line',{revision:7})],{page:2,totalPages:2}),
 ];
 const queries=[],kernel={models:async query=>{queries.push({page:query.page,pageSize:query.pageSize});return pages[query.page-1];},model:async()=>null,checkModel:async()=>{throw Error('unused');},command:async()=>{throw Error('unused');},operation:async()=>null};
 const view=mount(kernel);
 try{
  await waitReady(view);
  assert.deepEqual(queries,[{page:1,pageSize:50},{page:2,pageSize:50}],'the directory is walked to its last page with the contract page size');
  const select=targetSelect(view.tree);
  assert.equal(select.props.value,'','no target type is selected implicitly');
  assert.deepEqual(optionLabels(select),['请选择采纳去向','新建为独立本体（来自单个对象候选）','已有类型：设备','已有类型：ot-line'],'draft/inactive/duplicate entries are omitted and the id labels an unnamed type');
  assert.equal(planButton(view.tree).props.disabled,true,'the adoption plan needs an explicit target type');
  assert.match(dataText(view.tree),/请选择采纳去向/);
 }finally{view.unmount();}
});

test('a chosen existing type, not directory order, becomes payload.modelId and expectedModelRevision for create-mode relation candidates',async()=>{
 const commands=[];
 const pages=[
  page([published('ot-first',{revision:4})],{page:1,totalPages:2}),
  page([published('ot-chosen',{version:'3.0',revision:11,objectTypeName:'产线'})],{page:2,totalPages:2}),
 ];
 const kernel={models:async query=>pages[query.page-1],model:async()=>null,checkModel:async()=>{throw Error('unused');},command:async command=>{commands.push(command);return {state:'committed',operationId:command.operationId,receipt:{kind:'adoptRecognitionCandidates',entityId:command.payload.taskId,revision:12}};},operation:async()=>null};
 const view=mount(kernel);
 try{
  await waitReady(view);
  chooseTarget(view,'ot-chosen');
  await view.flush();
  checkbox(view.tree,1).props.onChange({target:{checked:true}});
  view.render();
  planButton(view.tree).props.onClick();
  view.render();
  assert.match(dataText(view.tree),/目标对象类型 产线（ot-chosen）· 版本 3\.0 · 已发布生效修订 11/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>commands.length===1,{label:'adoption command sent'});
  assert.equal(commands[0].kind,'adoptRecognitionCandidates');
  assert.equal(commands[0].payload.modelId,'ot-chosen');
  assert.equal(commands[0].payload.expectedModelRevision,11);
  assert.equal(commands[0].expectedRevision,11);
  assert.deepEqual(commands[0].payload.candidates,[{candidateId:'candidate-object',decision:'skip'},{candidateId:'candidate-relation',decision:'adopt'}]);
 }finally{view.unmount();}
});

test('a KERNEL_NOT_READY directory read shows its cause and retries instead of looking like an empty type list',async()=>{
 let fail=true,reads=0;
 const kernel={models:async()=>{reads+=1;if(fail)throw Object.assign(Error('内核模型目录过大，无法确定内部变更通道版本，请先审计模型版本。'),{code:'KERNEL_NOT_READY',status:503});return page([published('ot-device',{objectTypeName:'设备'})]);},model:async()=>null,checkModel:async()=>{throw Error('unused');},command:async()=>{throw Error('unused');},operation:async()=>null};
 const view=mount(kernel);
 try{
  await view.waitFor(tree=>/内核模型目录尚未就绪/.test(dataText(tree)),{label:'kernel not ready reason'});
  assert.match(dataText(view.tree),/KERNEL_NOT_READY/);
  assert.match(dataText(view.tree),/请先审计内核模型目录/);
  assert.doesNotMatch(dataText(view.tree),/内核目录中没有已发布且生效的对象类型/,'a failed read is not presented as an empty directory');
  const retry=dataButton(view.tree,'重试读取目标类型');
  assert.ok(retry,'the directory failure is retryable');
  fail=false;
  retry.props.onClick();
  await view.waitFor(tree=>optionLabels(targetSelect(tree)).includes('已有类型：设备'),{label:'type directory reloaded after retry'});
  assert.deepEqual(optionLabels(targetSelect(view.tree)),['请选择采纳去向','新建为独立本体（来自单个对象候选）','已有类型：设备']);
  assert.equal(reads,2,'retry re-reads the directory');
  assert.doesNotMatch(dataText(view.tree),/内核模型目录尚未就绪/);
 }finally{view.unmount();}
});

test('an empty published-type directory still allows creating a new independent type from one object candidate',async()=>{
 const commands=[];
 const kernel={models:async()=>page([published('ot-draft',{status:'draft',active:false}),published('ot-old',{active:false})]),model:async()=>null,checkModel:async()=>{throw Error('unused');},command:async command=>{commands.push(command);return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.taskId,revision:1}};},operation:async()=>null};
 const view=mount(kernel);
 try{
  await waitReady(view);
  const select=targetSelect(view.tree);
  assert.equal(select.props.disabled,false,'the new-independent-type option works without any published type');
  assert.deepEqual(optionLabels(select),['请选择采纳去向','新建为独立本体（来自单个对象候选）'],'no existing type option is fabricated');
  assert.match(dataText(view.tree),/内核目录中还没有已发布且生效的对象类型/);
  assert.equal(planButton(view.tree).props.disabled,true,'no destination selected yet');
  assert.match(dataText(view.tree),/请选择采纳去向/);
  chooseTarget(view,NEW_TYPE_DESTINATION);
  await view.flush();
  assert.match(dataText(view.tree),/新建独立本体：只采纳 1 个/);
  checkbox(view.tree,0).props.onChange({target:{checked:true}});
  view.render();
  assert.equal(planButton(view.tree).props.disabled,false,'a single create-mode object candidate unlocks the new-type plan');
  planButton(view.tree).props.onClick();
  view.render();
  assert.match(dataText(view.tree),/新建独立本体 设备（标识 equipment）· 首个用户版本 1\.0 · 预期修订 0/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>commands.length===1,{label:'new-type adoption command sent'});
  const command=commands[0];
  assert.equal(command.kind,'adoptRecognitionCandidates');
  assert.equal(command.expectedRevision,0);
  assert.equal(command.payload.modelId,'equipment');
  assert.equal(command.payload.taskId,'task-one');
  assert.equal(command.payload.expectedModelRevision,0);
  assert.deepEqual(command.payload.candidates,[
   {candidateId:'candidate-object',decision:'adopt',mode:'create'},
   {candidateId:'candidate-relation',decision:'skip'},
  ]);
  await view.waitFor(tree=>/已写入内核 draft/.test(dataText(tree)),{label:'new-type draft notice rendered'});
  assert.match(dataText(view.tree),/已写入内核 draft/);
  assert.match(dataText(view.tree),/发布为新对象类型“设备”的首个版本 1\.0/);
 }finally{view.unmount();}
});

test('the directory walk stops at 40 pages and reports the truncated scan instead of claiming the type list is empty',async()=>{
 let reads=0;
 const kernel={models:async query=>{reads+=1;return page([published('ot-draft-'+query.page,{status:'draft',active:false})],{page:query.page,totalPages:100});},model:async()=>null,checkModel:async()=>{throw Error('unused');},command:async()=>{throw Error('unused');},operation:async()=>null};
 const view=mount(kernel);
 try{
  await view.waitFor(tree=>/超过 2000 个版本/.test(dataText(tree)),{label:'truncated directory notice'});
  assert.equal(reads,40,'the bounded scan stops after 40 contract pages');
  assert.match(dataText(view.tree),/仅扫描了前 40 页/);
  assert.ok(dataButton(view.tree,'重试读取目标类型'));
 }finally{view.unmount();}
});

test('a recognition task list 503 keeps its cause visible instead of showing the empty-task copy',async()=>{
 const service={list:async()=>{throw Object.assign(Error('内核模型目录过大，无法确定内部变更通道版本，请先审计模型版本。'),{code:'KERNEL_NOT_READY',status:503});},get:async()=>task};
 const view=driver.mount(driver.RecognitionToolPanel,{service,onClose(){}});
 try{
  await view.waitFor(tree=>/识别任务列表读取失败/.test(dataText(tree)),{label:'task list failure'});
  assert.match(dataText(view.tree),/KERNEL_NOT_READY/);
  assert.match(dataText(view.tree),/内核模型目录过大/);
  assert.doesNotMatch(dataText(view.tree),/暂无可审核的识别任务/,'a failed list read is not an empty list');
  assert.ok(dataButton(view.tree,'重试读取任务列表'));
 }finally{view.unmount();}
});

test('the real HTTP kernel directory contract exposes the ADR 0024 type name to the selector',async()=>{
 // This keeps the panel wired to the production directory envelope, not only to a local mock:
 // the response carries the additive objectTypeId/objectTypeName projection the host forwards.
 const item={modelId:'ot-device',version:'1.0',digest:'a'.repeat(64),revision:4,status:'published',active:true,activeInModel:true,objectTypeId:'ot-device',objectTypeName:'设备'};
 const directory={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[item],pagination:{page:1,pageSize:50,total:1,totalPages:1}};
 const urls=[],kernel=createHttpOntologyKernelService({fetch:async url=>{urls.push(url);return url.includes('/versions/')?json(null):json(directory);}});
 const view=mount(kernel);
 try{
  await waitReady(view);
  assert.deepEqual(optionLabels(targetSelect(view.tree)),['请选择采纳去向','新建为独立本体（来自单个对象候选）','已有类型：设备'],'the type name is projected, not the raw id');
  assert.match(urls[0],/\/models\?page=1&pageSize=50$/,'the panel pages the directory through the public route');
 }finally{view.unmount();}
});
