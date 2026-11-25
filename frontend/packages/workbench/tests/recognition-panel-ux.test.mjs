import test from 'node:test';
import assert from 'node:assert/strict';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';

const driver=modelComponentDriver();

const candidate=(id,name)=>({id,kind:'object',definition:{id:name,key:name,name,description:'',parentId:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]},evidence:[],rationale:'识别理由',questions:[]});
const task=(overrides={})=>({
 id:'task-one',revision:3,entry:'upload',createdAt:'2026-11-05T10:00:00Z',updatedAt:'2026-11-05T10:05:00Z',status:'ready',targetModelRevision:2,
 files:[{id:'file-one',name:'设备台账.xlsx',sha256:'a'.repeat(64),size:2048,format:'xlsx',parser:'excel',status:'parsed',availableSheets:[{sheet:'设备',firstRow:1,lastRow:3,columns:2}],tables:[],blocks:[],warnings:[]}],
 selections:[],runs:[],questions:[],
 candidates:[candidate('candidate-object','设备'),candidate('candidate-relation','设备产出产品'),candidate('candidate-semantic','设备状态口径')],
 ...overrides,
});
const mount=(service,taskId)=>driver.mount(driver.RecognitionToolPanel,{service,taskId,onClose(){}});

test('a list read failure is announced, retryable, and not shown as an empty list',async()=>{
 let fail=true,calls=0;
 const service={
  list:async()=>{calls+=1;if(fail)throw Error('识别服务暂不可用。');return [task()];},
  get:async id=>task({id}),
 };
 const view=mount(service);
 try{
  await view.waitFor(tree=>/识别任务列表读取失败：识别服务暂不可用/.test(dataText(tree)),{label:'list failure notice'});
  assert.ok(findDataElement(view.tree,element=>element.props.role==='alert'),'list failure is announced as an alert');
  assert.doesNotMatch(dataText(view.tree),/暂无可审核的识别任务/,'a failed read is not presented as an empty list');
  const retry=dataButton(view.tree,'重试读取任务列表');
  assert.ok(retry,'a retry control is offered');
  fail=false;
  retry.props.onClick();
  await view.waitFor(tree=>/设备台账\.xlsx/.test(dataText(tree))&&/待审核 · 修订 3/.test(dataText(tree)),{label:'task list reloaded'});
  assert.doesNotMatch(dataText(view.tree),/识别任务列表读取失败/,'the notice clears after a successful retry');
  assert.equal(calls,2,'retry re-reads the task list');
 }finally{view.unmount();}
});

test('an aborted list read stays silent instead of showing a service failure',async()=>{
 const abort=Object.assign(new Error('The operation was aborted.'),{name:'AbortError'});
 const view=mount({list:async()=>{throw abort;},get:async id=>task({id})});
 try{
  await view.flush();
  assert.equal(dataButton(view.tree,'重试读取任务列表'),null,'no retry prompt for an abort');
  assert.doesNotMatch(dataText(view.tree),/识别任务列表读取失败|The operation was aborted/,'abort is not surfaced as an error');
 }finally{view.unmount();}
});

test('a successful empty list keeps the empty-state copy',async()=>{
 const view=mount({list:async()=>[],get:async id=>task({id})});
 try{
  await view.waitFor(tree=>/暂无可审核的识别任务/.test(dataText(tree)),{label:'empty task list copy'});
  assert.equal(dataButton(view.tree,'重试读取任务列表'),null,'no retry prompt for a genuine empty list');
 }finally{view.unmount();}
});

test('a slow task-list read stays in the loading state instead of showing the empty list',async()=>{
 let release;const pending=new Promise(resolve=>{release=resolve;});
 const view=mount({list:()=>pending,get:async id=>task({id})});
 try{
  await view.flush();
  assert.match(dataText(view.tree),/正在读取识别任务/);
  assert.doesNotMatch(dataText(view.tree),/暂无可审核的识别任务/,'a pending list is not presented as an empty list');
  release([task()]);
  await view.waitFor(tree=>/设备台账\.xlsx/.test(dataText(tree)),{label:'slow list resolved'});
  assert.doesNotMatch(dataText(view.tree),/正在读取识别任务/);
 }finally{view.unmount();}
});

test('a ready task shows the candidate count on the first screen without a failed-run notice',async()=>{
 const ready=task(),view=mount({list:async()=>[ready],get:async()=>ready},'task-one');
 try{
  await view.waitFor(tree=>/候选 3 个待审核/.test(dataText(tree)),{label:'candidate count visible'});
  const count=findDataElement(view.tree,element=>element.props['data-testid']==='recognition-candidate-count');
  assert.ok(count,'the header carries the candidate count');
  assert.match(dataText(count),/候选 3 个待审核/);
  assert.equal(findDataElement(view.tree,element=>element.props['data-testid']==='ontology-recognition').type,'dialog','the fullscreen recognition panel uses the native top layer');
  assert.match(dataText(view.tree),/候选定义 3/,'the candidate definition heading derives from the same count');
  assert.match(dataText(view.tree),/候选项 3/,'the status summary derives from the same count');
  assert.equal(findDataElement(view.tree,element=>element.props['data-testid']==='recognition-failed-run-candidates'),null,'ready tasks carry no failed-run provenance');
  assert.ok(findDataElement(view.tree,element=>element.props['aria-label']==='识别任务状态'),'the status section aria label is unchanged');
 }finally{view.unmount();}
});

test('a failed run with kept candidates names the last successful model revision',async()=>{
 const failed=task({status:'failed',targetModelRevision:7,error:{code:'ANALYZE_FAILED',message:'分析服务超时'}});
 const view=mount({list:async()=>[failed],get:async()=>failed},'task-one');
 try{
  await view.waitFor(tree=>/候选来自最近一次成功的分析（模型修订 7）/.test(dataText(tree)),{label:'failed-run provenance notice'});
  const status=findDataElement(view.tree,element=>element.props['aria-label']==='识别任务状态');
  assert.ok(status,'the status section aria label is unchanged');
  assert.match(dataText(status),/候选来自最近一次成功的分析（模型修订 7）/, 'provenance lives in the status section');
  assert.match(dataText(view.tree),/不是本次失败运行的产出/);
  assert.match(dataText(view.tree),/分析失败/);
  assert.match(dataText(view.tree),/候选 3 个待审核/,'the candidate count stays visible for failed runs');
 }finally{view.unmount();}
});
