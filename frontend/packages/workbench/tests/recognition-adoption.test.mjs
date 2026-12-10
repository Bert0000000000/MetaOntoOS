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
const kernelFor=({command:configuredCommand,operation:configuredOperation,active=true}={})=>{const calls=[],operations=[];const service={
 calls,operations,
 models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:active?[{modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:23,status:'published',active:true}]:[],pagination:{page:1,pageSize:100,total:active?1:0,totalPages:1}}),
 model:async()=>null,checkModel:async()=>{throw Error('unused');},
 command:async command=>{calls.push(command);return configuredCommand?configuredCommand(command):command;},
 operation:async id=>{operations.push(id);return configuredOperation?configuredOperation(id):null;},
};return service;};
const mountPanel=(service,kernel,extra={})=>driver.mount(driver.RecognitionToolPanel,{service,kernel,taskId:'task-one',onClose(){},...extra});
const waitTask=view=>view.waitFor(tree=>/候选定义/.test(dataText(tree))&&checkboxes(tree).length===3,{label:'task detail with adoption choices'});
const toggle=(view,index)=>{const box=checkboxes(view.tree)[index];assert.ok(box,'candidate choice exists');box.props.onChange({target:{checked:!box.props.checked}});};
const buttonContaining=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).includes(label));

test('no command is sent before a candidate is selected and the confirmation is submitted',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor(),view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  const plan=buttonContaining(view.tree,'核对采纳变更');
  assert.ok(plan,'adoption plan control exists');
  assert.equal(plan.props.disabled,true,'no selection means no plan');
  assert.equal(kernel.calls.length,0,'nothing is written before selection');
  toggle(view,0);
  await view.flush();
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false);
  assert.equal(kernel.calls.length,0,'selecting a candidate does not write');
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();
  await view.flush();
  assert.match(dataText(view.tree),/确认采纳 1 个识别候选/);
  assert.match(dataText(view.tree),/目标本体版本 供应模型 · 当前已发布生效修订 23/);
  assert.match(dataText(view.tree),/设备 · 业务对象 · decision adopt/);
  assert.match(dataText(view.tree),/auto-\* draft/);
  assert.equal(kernel.calls.length,0,'opening the confirmation does not write');
 }finally{view.unmount();}
});

test('the adoption target is found through bounded directory pages using the contract page size',async()=>{
 const recognition=recognitionFor(),calls=[];
 const inactive={modelId:'旧模型',version:'21',digest:'b'.repeat(64),revision:7,status:'published',active:false};
 const activeModel={modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:23,status:'published',active:true};
 const pages=[
  {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[inactive],pagination:{page:1,pageSize:50,total:2,totalPages:2}},
  {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[activeModel],pagination:{page:2,pageSize:50,total:2,totalPages:2}},
 ];
 const kernel={...kernelFor(),models:async query=>{calls.push(query);return pages[query.page-1];}};
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  assert.deepEqual(calls.map(query=>({page:query.page,pageSize:query.pageSize})),[{page:1,pageSize:50},{page:2,pageSize:50}]);
  assert.doesNotMatch(dataText(view.tree),/本体版本目录参数无效/,'the contract page-size cap is respected');
  assert.doesNotMatch(dataText(view.tree),/未找到已发布生效的本体版本/);
  toggle(view,0);await view.flush();
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false);
 }finally{view.unmount();}
});

test('the adoption target follows the explicit workspaceActive marker instead of the first active entry',async()=>{
 const recognition=recognitionFor();
 const other={modelId:'其他模型',version:'9',digest:'b'.repeat(64),revision:7,status:'published',active:true,workspaceActive:false};
 const workspace={modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:23,status:'published',active:true,workspaceActive:true};
 const kernel={...kernelFor(),models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[other,workspace],pagination:{page:1,pageSize:50,total:2,totalPages:1}})};
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  toggle(view,0);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  assert.match(dataText(view.tree),/目标本体版本 供应模型 · 当前已发布生效修订 23/);
  assert.doesNotMatch(dataText(view.tree),/目标本体版本 其他模型/);
 }finally{view.unmount();}
});

test('a workspaceActive:false entry never becomes the adoption target',async()=>{
 const recognition=recognitionFor();
 const other={modelId:'其他模型',version:'9',digest:'b'.repeat(64),revision:7,status:'published',active:true,workspaceActive:false};
 const kernel={...kernelFor(),models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[other],pagination:{page:1,pageSize:50,total:1,totalPages:1}})};
 const view=mountPanel(recognition,kernel);
 try{
  await view.waitFor(tree=>/未找到已发布生效的本体版本/.test(dataText(tree)),{label:'missing workspace-active adoption target'});
  assert.equal(buttonContaining(view.tree,'核对采纳变更（0）').props.disabled,true);
 }finally{view.unmount();}
});

test('confirming sends one adoptRecognitionCandidates kernel command with the active published revision and never calls legacy adopt',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor({command:async c=>({state:'committed',operationId:c.operationId,receipt:{kind:'adoptRecognitionCandidates',entityId:c.payload.taskId,revision:5}})});
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);
  toggle(view,0);toggle(view,2);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（2）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/已写入内核 draft/.test(dataText(tree)),{label:'adoption success notice'});
  assert.equal(kernel.calls.length,1,'exactly one kernel command');
  const command=kernel.calls[0];
  assert.equal(command.kind,'adoptRecognitionCandidates');
  assert.equal(command.expectedRevision,23);
  assert.deepEqual(command.payload,{modelId:'供应模型',taskId:'task-one',expectedModelRevision:23,candidates:[
   {candidateId:'candidate-object',decision:'adopt'},
   {candidateId:'candidate-relation',decision:'skip'},
   {candidateId:'candidate-semantic',decision:'adopt'},
  ]});
  assert.match(dataText(view.tree),/内部修订 5/);
  assert.match(dataText(view.tree),/需在本体目录保存\/发布路径确认/);
  assert.equal(recognition.legacyAdopt,0,'legacy RecognitionService.adopt is never called');
  assert.equal(buttonContaining(view.tree,'核对采纳变更（0）').props.disabled,true,'selection is cleared after success');
 }finally{view.unmount();}
});

test('cancelling the confirmation keeps the selection and sends nothing',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor(),view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);toggle(view,1);await view.flush();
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
  await waitTask(view);toggle(view,0);await view.flush();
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
  await waitTask(view);toggle(view,0);await view.flush();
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
  await waitTask(view);toggle(view,0);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/没有本体写入权限/.test(dataText(tree)),{label:'forbidden reason rendered'});
  assert.match(dataText(view.tree),/候选选择.*已保留/);
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,true,'forbidden disables further adoption');
  assert.equal(kernel.calls.length,1);
 }finally{view.unmount();}
});

test('a conflict keeps the input and reports the model revision conflict in Chinese',async()=>{
 const recognition=recognitionFor(),kernel=kernelFor({command:async c=>({state:'conflict',operationId:c.operationId,code:'REVISION_CONFLICT',actualRevision:24})});
 const view=mountPanel(recognition,kernel);
 try{
  await waitTask(view);toggle(view,0);await view.flush();
  buttonContaining(view.tree,'核对采纳变更（1）').props.onClick();await view.flush();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/修订/.test(dataText(tree))&&/候选选择.*已保留/.test(dataText(tree)),{label:'conflict message rendered'});
  assert.equal(buttonContaining(view.tree,'核对采纳变更（1）').props.disabled,false,'conflict keeps the selection retryable');
 }finally{view.unmount();}
});

test('without a kernel service or an active published model adoption is disabled with an explicit reason',async()=>{
 const recognition=recognitionFor();
 const readOnly=driver.mount(driver.RecognitionToolPanel,{service:recognition,taskId:'task-one',onClose(){}});
 try{
  await readOnly.waitFor(tree=>/任务修订 3/.test(dataText(tree)),{label:'task detail without kernel'});
  assert.equal(buttonContaining(readOnly.tree,'核对采纳变更').props.disabled,true);
  assert.match(dataText(readOnly.tree),/缺少内核服务/);
  assert.equal(checkboxes(readOnly.tree).length,0,'no adoption choices without a kernel service');
 }finally{readOnly.unmount();}
 const noActive=kernelFor({active:false}),view=mountPanel(recognition,noActive);
 try{
  await view.waitFor(tree=>/未找到已发布生效的本体版本/.test(dataText(tree)),{label:'missing active model reason'});
  assert.equal(buttonContaining(view.tree,'核对采纳变更').props.disabled,true);
  assert.equal(checkboxes(view.tree).length,0);
 }finally{view.unmount();}
});
