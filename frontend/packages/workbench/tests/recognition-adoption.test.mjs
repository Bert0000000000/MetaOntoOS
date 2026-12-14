import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';

const driver=modelComponentDriver();
const allElements=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>allElements(item,predicate));
 if(!React.isValidElement(tree))return [];
 return [...(predicate(tree)?[tree]:[]),...allElements(tree.props.children,predicate),...allElements(tree.props.footer,predicate)];
};
const checkboxes=tree=>allElements(tree,element=>element.type==='input'&&element.props.type==='checkbox');
const evidence={fileId:'file-one',sha256:'a'.repeat(64),kind:'direct',quote:'设备编号',explanation:'识别理由',location:{kind:'table',sheet:'设备',rowStart:2,rowEnd:5,columnStart:1,columnEnd:3}};
const task={
 id:'task-one',revision:3,entry:'upload',createdAt:'2026-11-05T10:00:00Z',updatedAt:'2026-11-05T10:05:00Z',status:'ready',targetModelRevision:2,
 files:[{id:'file-one',name:'设备台账.xlsx',sha256:'a'.repeat(64),size:2048,format:'xlsx',parser:'excel',status:'parsed',availableSheets:[{sheet:'设备',firstRow:1,lastRow:5,columns:3}],tables:[],blocks:[],warnings:[]}],
 selections:[],runs:[],questions:[],
 candidates:[
  {id:'candidate-object',kind:'object',definition:{id:'equipment',name:'设备',key:'equipment',description:'生产设备'},evidence:[evidence],rationale:'台账每行是一台设备',questions:[]},
  {id:'candidate-relation',kind:'relation',definition:{id:'equipment-product',name:'设备产出产品',key:'equipment_product',from:'equipment',to:'product'},evidence:[evidence],rationale:'台账包含产出产品列',questions:[]},
  {id:'candidate-semantic',kind:'semantic',definition:{id:'equipment-status',name:'设备状态口径',key:'equipment_status',kind:'enum',definition:'状态口径'},evidence:[evidence],rationale:'状态列存在重复取值',questions:[]},
 ],
};
const recognitionFor=()=>{const calls=[];const service={calls,legacyAdopt:0,list:async()=>[task],get:async id=>{calls.push(['get',id]);return {...task,id};},adopt:async()=>{service.legacyAdopt++;throw Error('legacy adopt must not be called');}};return service;};
const publishedType=(overrides={})=>({modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:23,status:'published',active:true,...overrides});
/** The panel reads the kernel directory through the contract page size; page 2+ must also be readable. */
const kernelFor=({command:configuredCommand,operation:configuredOperation,types=[publishedType()],pages}={})=>{
 const state={types},calls=[],operations=[];
 const service={
  calls,operations,state,
  models:async query=>{
   if(pages)return pages[query.page-1];
   return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:query.page===1?state.types:[],pagination:{page:query.page,pageSize:50,total:state.types.length,totalPages:1}};
  },
  model:async()=>null,checkModel:async()=>{throw Error('unused');},
  command:async command=>{calls.push(command);return configuredCommand?configuredCommand(command):command;},
  operation:async id=>{operations.push(id);return configuredOperation?configuredOperation(id):null;},
 };return service;
};
const mountPanel=(service,kernel,extra={})=>driver.mount(driver.RecognitionToolPanel,{service,kernel,taskId:'task-one',onClose(){},...extra});
const targetSelect=tree=>findDataElement(tree,element=>element.type==='select'&&element.props.name==='recognition-target-type');
const waitTask=view=>view.waitFor(tree=>/候选定义/.test(dataText(tree))&&checkboxes(tree).length===3&&targetSelect(tree)?.props.disabled===false,{label:'task detail with adoption choices and target types'});
const chooseTarget=(view,modelId='供应模型')=>{
 const select=targetSelect(view.tree);assert.ok(select,'target type selector exists');
 select.props.onChange({target:{value:modelId}});
 view.render();
};
const toggle=(view,index)=>{const box=checkboxes(view.tree)[index];assert.ok(box,'candidate choice exists');box.props.onChange({target:{checked:!box.props.checked}});};
const buttonContaining=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).includes(label));

test('no command is sent before a target type and a candidate are selected and the confirmation is submitted',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor(),view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  const plan=buttonContaining(view.tree,'核对采纳变更');
  assert.ok(plan,'adoption plan control exists');
  assert.equal(plan.props.disabled,true,'no target type means no plan');
  assert.match(dataText(view.tree),/请选择采纳去向/);
  chooseTarget(view);await view.flush();
  assert.equal(buttonContaining(view.tree,'核对采纳变更（0）').props.disabled,true,'no candidates means no plan');
  assert.equal(kernel.calls.length,0,'nothing is written before selection');
  toggle(view,2);
  await view.flush();
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false);
  assert.equal(kernel.calls.length,0,'selecting a candidate does not write');
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();
  await view.flush();
  assert.match(dataText(view.tree),/确认采纳 1 个识别候选/);
  assert.match(dataText(view.tree),/目标对象类型 供应模型（供应模型）· 版本 22 · 已发布生效修订 23/);
  assert.match(dataText(view.tree),/设备状态口径 · 语义口径 · decision adopt/);
  assert.match(dataText(view.tree),/auto-\* draft/);
  assert.equal(kernel.calls.length,0,'opening the confirmation does not write');
 }finally{view.unmount();}
});

test('the directory is read through every contract page and duplicated active versions collapse per modelId',async()=>{
 const recognition=recognitionFor(),calls=[];
 const inactive=publishedType({modelId:'旧类型',version:'21',revision:7,active:false});
 const first=publishedType({modelId:'ot-a',version:'1',revision:5,objectTypeName:'设备'});
 const second=publishedType({modelId:'ot-b',version:'2',revision:9});
 const pages=[
  {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[inactive,first],pagination:{page:1,pageSize:50,total:3,totalPages:2}},
  {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[second,{...first,version:'3',revision:6}],pagination:{page:2,pageSize:50,total:3,totalPages:2}},
 ];
 const kernel={...kernelFor({types:[]}),models:async query=>{calls.push({page:query.page,pageSize:query.pageSize});return pages[query.page-1];}};
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  assert.deepEqual(calls,[{page:1,pageSize:50},{page:2,pageSize:50}]);
  const select=targetSelect(view.tree);
  assert.equal(select.props.value,'','the selector starts without an implicit target');
  const labels=allElements(select,element=>element.type==='option').map(option=>dataText(option));
  assert.deepEqual(labels,['请选择采纳去向','新建为独立本体（来自单个对象候选）','已有类型：设备','已有类型：ot-b'],'only published active types are listed once, name falls back to the type id');
  chooseTarget(view,'ot-b');await view.flush();
  toggle(view,2);await view.flush();
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false);
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>kernel.calls.length===1,{label:'adoption command sent'});
  assert.equal(kernel.calls[0].payload.modelId,'ot-b');
  assert.equal(kernel.calls[0].payload.expectedModelRevision,9);
  assert.equal(kernel.calls[0].expectedRevision,9);
 }finally{view.unmount();}
});

test('the adoption target follows the explicit type selection instead of directory order',async()=>{
 const recognition=recognitionFor();
 const other=publishedType({modelId:'其他类型',version:'9',revision:7,status:'published',active:true});
 const chosen=publishedType({modelId:'供应模型',version:'22',revision:23});
 const kernel=kernelFor({types:[other,chosen]});
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  chooseTarget(view,'供应模型');await view.flush();
  toggle(view,2);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  assert.match(dataText(view.tree),/目标对象类型 供应模型（供应模型）· 版本 22 · 已发布生效修订 23/);
  assert.doesNotMatch(dataText(view.tree),/目标对象类型 其他类型/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(()=>kernel.calls.length===1,{label:'explicit target command sent'});
  assert.equal(kernel.calls[0].payload.modelId,'供应模型');
  assert.equal(kernel.calls[0].payload.expectedModelRevision,23);
 }finally{view.unmount();}
});

test('adoption stays disabled with a readable reason until a target object type is selected',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor(),view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  assert.equal(buttonContaining(view.tree,'核对采纳变更（0）').props.disabled,true);
  assert.match(dataText(view.tree),/请选择采纳去向/);
  chooseTarget(view);await view.flush();
  toggle(view,2);await view.flush();
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false,'a selected target unlocks the reviewed plan');
  assert.match(dataText(view.tree),/目标对象类型：供应模型（供应模型）· 版本 22 · 已发布生效修订 23/);
  assert.doesNotMatch(dataText(view.tree),/未选择目标对象类型前/);
 }finally{view.unmount();}
});

test('confirming sends one adoptRecognitionCandidates kernel command with the selected active revision and never calls legacy adopt',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor({command:async c=>({state:'committed',operationId:c.operationId,receipt:{kind:'adoptRecognitionCandidates',entityId:c.payload.taskId,revision:5}})});
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  chooseTarget(view);await view.flush();
  toggle(view,1);toggle(view,2);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（2）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/已写入内核 draft/.test(dataText(tree)),{label:'adoption success notice'});
  assert.equal(kernel.calls.length,1,'exactly one kernel command');
  const command=kernel.calls[0];
  assert.equal(command.kind,'adoptRecognitionCandidates');
  assert.equal(command.expectedRevision,23);
  assert.deepEqual(command.payload,{modelId:'供应模型',taskId:'task-one',expectedModelRevision:23,candidates:[
   {candidateId:'candidate-object',decision:'skip'},
   {candidateId:'candidate-relation',decision:'adopt'},
   {candidateId:'candidate-semantic',decision:'adopt'},
  ]});
  assert.match(dataText(view.tree),/内部修订 5/);
  assert.match(dataText(view.tree),/尚未发布/);
  assert.doesNotMatch(dataText(view.tree),/需在本体目录保存\/发布/,'the old off-panel publish instruction must not linger');
  assert.ok(dataButton(view.tree,'发布采纳结果为新版本'),'the existing-type publish action stays in this panel');
  assert.equal(recognition.legacyAdopt,0,'legacy RecognitionService.adopt is never called');
  assert.equal(buttonContaining(view.tree,'核对采纳变更（0）').props.disabled,true,'selection is cleared after success');
 }finally{view.unmount();}
});

test('cancelling the confirmation keeps the selection and sends nothing',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor(),view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);chooseTarget(view);await view.flush();toggle(view,1);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'取消采纳').props.onClick();await view.flush();
  assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='确认采纳识别候选'),null);
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false);
  assert.equal(kernel.calls.length,0);
 }finally{view.unmount();}
});

test('an unknown adoption result freezes the command and reconciling the same operation resolves it',async()=>{
 let frozen;
 const recognition=recognitionFor(),kernel=kernelFor({command:async c=>{frozen=c;return {state:'unknown',operationId:c.operationId,reconciliationRequired:true};}});
  kernel.operation=async id=>{kernel.operations.push(id);return {operationId:id,principalId:'account',digest:'a'.repeat(64),result:{state:'committed',operationId:id,receipt:{kind:'adoptRecognitionCandidates',entityId:'task-one',revision:6}}};};
  const view=mountPanel(recognition,kernel);
  try{
   await waitTask(view);chooseTarget(view);await view.flush();toggle(view,1);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!dataButton(tree,'核对原操作'),{label:'unknown command reconciliation control'});
  assert.match(dataText(view.tree),/提交结果尚未确认/);
  assert.equal(kernel.calls.length,1);
  dataButton(view.tree,'核对原操作').props.onClick();
  await view.waitFor(tree=>/已写入内核 draft/.test(dataText(tree)),{label:'reconciled success'});
  assert.equal(kernel.calls.length,1,'reconciliation must not resend the command');
  assert.deepEqual(kernel.operations,[frozen.operationId],'the original operation id is reconciled');
 }finally{view.unmount();}
});

test('an unresolved unknown result keeps the pending operation without a second write',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor({command:async c=>({state:'unknown',operationId:c.operationId,reconciliationRequired:true}),operation:async()=>null});
  kernel.operation=async()=>null;
  const view=mountPanel(recognition,kernel);
  try{
   await waitTask(view);chooseTarget(view);await view.flush();toggle(view,1);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!dataButton(tree,'核对原操作'),{label:'unknown command reconciliation control'});
  dataButton(view.tree,'核对原操作').props.onClick();
  await view.waitFor(tree=>/操作标记尚未确认/.test(dataText(tree)),{label:'unresolved marker notice'});
  assert.equal(kernel.calls.length,1);
  assert.ok(dataButton(view.tree,'核对原操作'),'pending operation is retained for later reconciliation');
 }finally{view.unmount();}
});

test('a rejected adoption keeps the selection and a forbidden response disables further writes with a readable reason',async()=>{
  const recognition=recognitionFor(),kernel=kernelFor({command:async c=>({state:'rejected',operationId:c.operationId,code:'FORBIDDEN'})});
  const view=mountPanel(recognition,kernel);
  try{
   await waitTask(view);chooseTarget(view);await view.flush();toggle(view,1);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/没有本体写入权限/.test(dataText(tree)),{label:'forbidden reason rendered'});
  assert.match(dataText(view.tree),/候选选择.*已保留/);
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,true,'forbidden disables further adoption');
  assert.equal(kernel.calls.length,1);
 }finally{view.unmount();}
});

test('a revision conflict explains that the selected type moved and offers a type re-read instead of resubmitting',async()=>{
  const recognition=recognitionFor(),kernel=kernelFor({command:async c=>({state:'conflict',operationId:c.operationId,code:'REVISION_CONFLICT',actualRevision:24})});
  const view=mountPanel(recognition,kernel);
  try{
   await waitTask(view);chooseTarget(view);await view.flush();toggle(view,1);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/已发布生效版本已变化/.test(dataText(tree)),{label:'conflict message rendered'});
  assert.match(dataText(view.tree),/重新读取目标类型/);
  assert.ok(dataButton(view.tree,'重新读取目标类型'),'a conflict offers an explicit type re-read');
  assert.match(dataText(view.tree),/候选选择.*已保留/);
  assert.equal(kernel.calls.length,1,'the conflict is not retried automatically');
  kernel.state.types=[publishedType({version:'23',revision:24})];
  dataButton(view.tree,'重新读取目标类型').props.onClick();
  await view.waitFor(tree=>/已发布生效修订 24/.test(dataText(tree)),{label:'target type re-read after conflict'});
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false,'the re-read revision unlocks a new review');
 }finally{view.unmount();}
});

test('without a kernel service adoption is disabled; an empty type directory still allows the new-independent-type destination',async()=>{
 const recognition=recognitionFor();
 const readOnly=driver.mount(driver.RecognitionToolPanel,{service:recognition,taskId:'task-one',onClose(){}});
 try{
  await readOnly.waitFor(tree=>/任务修订 3/.test(dataText(tree)),{label:'task detail without kernel'});
  assert.equal(buttonContaining(readOnly.tree,'核对采纳变更').props.disabled,true);
  assert.match(dataText(readOnly.tree),/缺少内核服务/);
  assert.equal(checkboxes(readOnly.tree).length,0,'no adoption choices without a kernel service');
  assert.equal(targetSelect(readOnly.tree),null,'no target selector without a kernel service');
 }finally{readOnly.unmount();}
 const noActive=kernelFor({types:[]}),view=mountPanel(recognition,noActive);
 try{
  await waitTask(view);
  assert.equal(targetSelect(view.tree).props.disabled,false,'the new-type destination works without any published type');
  assert.deepEqual(allElements(targetSelect(view.tree),element=>element.type==='option').map(option=>dataText(option)),['请选择采纳去向','新建为独立本体（来自单个对象候选）']);
  assert.match(dataText(view.tree),/内核目录中还没有已发布且生效的对象类型/);
  assert.match(dataText(view.tree),/新建为独立本体/);
  assert.equal(checkboxes(view.tree).length,3,'candidates can be reviewed for a new type');
  assert.equal(buttonContaining(view.tree,'核对采纳变更（0）').props.disabled,true,'no destination selected yet');
 }finally{view.unmount();}
});
