import test from 'node:test';
import assert from 'node:assert/strict';
import {dataComponentDriver,findDataElement,dataButton,dataText} from './data-component-driver.mjs';
import {deferredDataResult} from './data-fixtures.mjs';

const driver=dataComponentDriver(),dataset='a'.repeat(64);
const task={id:'conversation-task',revision:2,entry:'conversation',status:'parsed',files:[{id:'file',name:'orders.csv',status:'parsed',availableSheets:[{sheet:'CSV',firstRow:1,lastRow:6,columns:2}],tables:[{sheet:'CSV',dataRowCount:5,headerRow:1,columns:[{name:'id'},{name:'amount'}]}],blocks:[]}],selections:[]};
const snapshot={revision:3,model:{sources:[]}};
const registered={revision:4,model:{sources:[{id:'file-'+dataset.slice(0,24),entities:[{id:'CSV',fields:['id','amount'],assetRef:{dataSetId:dataset}}]}]}};
const receipt=input=>({requestId:input.requestId,taskId:task.id,taskRevision:3,modelRevision:4,registered:[{fileId:'file',dataSetId:dataset,sourceId:'file-'+dataset.slice(0,24),assetIds:[dataset+'.t.Q1NW'],entities:[{id:'CSV',sheet:'CSV',fields:['id','amount']}]}]});
const change=(page,name,value)=>findDataElement(page.tree,e=>e.props.name===name).props.onChange({target:{value}});
function fixture(overrides={}){
 let committed=false;const calls=[],saved=[];
 const props={service:{get:async()=>({asset:{id:dataset+'.t.Q1NW',datasetId:dataset,status:'active'}}),register:async input=>{calls.push(input);committed=true;return receipt(input);}},recognition:{list:async()=>[task],get:async()=>task,create:async()=>task},context:{load:async()=>committed?registered:snapshot},onSaved:()=>saved.push(true),onClose(){},...overrides};
 return {props,calls,saved};
}
test('data center registration opens conversation task and confirms refreshed sources without adoption',async()=>{
 const f=fixture(),page=driver.mount(driver.DataRegistrationPanel,f.props);await page.flush();
 change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();
 assert.match(dataText(page.tree),/5/);assert.match(dataText(page.tree),/对话附件/);
 dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();
 assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].files,[{fileId:'file',sheets:['CSV'],includeDocument:false}]);assert.equal(f.calls[0].modelRevision,3);assert.equal(f.saved.length,1);assert.match(dataText(page.tree),/已读回确认/);
 page.unmount();
});
test('kernel-first context sends the kernel head revision and digest alongside the workspace revision',async()=>{
 const kernelSnapshot={revision:3,workspaceRevision:3,modelRevision:12,modelVersion:'auto-3',modelDigest:'d'.repeat(64),model:{sources:[]}};
 const kernelRegistered={revision:3,workspaceRevision:3,modelRevision:13,modelVersion:'auto-3',modelDigest:'e'.repeat(64),model:{sources:[{id:'file-'+dataset.slice(0,24),entities:[{id:'CSV',fields:['id','amount'],assetRef:{dataSetId:dataset}}]}]}};
 const kernelReceipt=input=>({requestId:input.requestId,taskId:task.id,taskRevision:3,modelRevision:13,workspaceRevision:3,channel:'kernel-first',modelVersion:'auto-3',modelDigest:'e'.repeat(64),kernel:{version:'auto-3',revision:13,digest:'e'.repeat(64),receipt:{kind:'saveModel',entityId:'auto-3',revision:13}},registered:[{fileId:'file',dataSetId:dataset,sourceId:'file-'+dataset.slice(0,24),assetIds:[dataset+'.t.Q1NW'],entities:[{id:'CSV',sheet:'CSV',fields:['id','amount']}]}]});
 let committed=false,loads=0;const calls=[],saved=[];
 const props={service:{get:async()=>({asset:{datasetId:dataset,status:'active'}}),register:async input=>{calls.push(input);committed=true;return kernelReceipt(input);}},recognition:{list:async()=>[task],get:async()=>task,create:async()=>task},context:{load:async()=>{loads++;return committed&&loads>1?kernelRegistered:kernelSnapshot;}},onSaved:()=>saved.push(true),onClose(){}};
 const page=driver.mount(driver.DataRegistrationPanel,props);await page.flush();
 change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();
 dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();
 assert.equal(calls[0].modelRevision,12,'kernel-first uses the kernel head revision');
 assert.equal(calls[0].modelDigest,'d'.repeat(64));
 assert.equal(calls[0].workspaceRevision,3,'the PostgreSQL workspace revision is sent separately');
 assert.equal(saved.length,1);
 assert.match(dataText(page.tree),/已读回确认/);
 page.unmount();
});
test('kernel-first readback rejects a stale revision or a mismatched digest',async()=>{
 const kernelSnapshot={revision:3,workspaceRevision:3,modelRevision:12,modelVersion:'auto-3',modelDigest:'d'.repeat(64),model:{sources:[]}};
 const receiptFor=()=>({requestId:'r',taskId:task.id,taskRevision:3,modelRevision:13,workspaceRevision:3,channel:'kernel-first',modelVersion:'auto-3',modelDigest:'e'.repeat(64),registered:[{fileId:'file',dataSetId:dataset,sourceId:'file-'+dataset.slice(0,24),assetIds:[dataset+'.t.Q1NW'],entities:[{id:'CSV',sheet:'CSV',fields:['id','amount']}]}]});
 for(const readback of [{revision:3,workspaceRevision:3,modelRevision:12,modelVersion:'auto-3',modelDigest:'e'.repeat(64),model:{sources:[]}},{revision:3,workspaceRevision:3,modelRevision:13,modelVersion:'auto-3',modelDigest:'f'.repeat(64),model:{sources:[{id:'file-'+dataset.slice(0,24),entities:[{id:'CSV',fields:['id','amount'],assetRef:{dataSetId:dataset}}]}]}}]){
  let loads=0,saved=0;
  const props={service:{get:async()=>({asset:{datasetId:dataset,status:'active'}}),register:async()=>receiptFor()},recognition:{list:async()=>[task],get:async()=>task,create:async()=>task},context:{load:async()=>{loads++;return loads>1?readback:kernelSnapshot;}},onSaved:()=>{saved++;},onClose(){}};
  const page=driver.mount(driver.DataRegistrationPanel,props);await page.flush();
  change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();
  dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();
  assert.equal(saved,0,'a stale/mismatched kernel readback never reports success');
  assert.equal(dataText(page.tree).includes('已读回确认'),false);
  page.unmount();
 }
});
test('unknown registration retries the same request and never reports success before readback',async()=>{
 let calls=[],read=false;const saved=[];
 const f=fixture({service:{get:async()=>({asset:{datasetId:dataset,status:'active'}}),register:async input=>{calls.push(input);if(calls.length===1)throw new TypeError('network disconnected');read=true;return receipt(input);}},context:{load:async()=>read?registered:snapshot},onSaved:()=>saved.push(true)});
 const page=driver.mount(driver.DataRegistrationPanel,f.props);await page.flush();change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();
 assert.match(dataText(page.tree),/结果未知/);assert.equal(saved.length,0);dataButton(page.tree,'重试原登记请求').props.onClick();await page.flush();assert.deepEqual(calls[0],calls[1]);assert.equal(saved.length,1);assert.match(dataText(page.tree),/已读回确认/);page.unmount();
});
test('permission failure stays explicit and replaced service cannot display old task or publish late success',async()=>{
 const pending=deferredDataResult(),saved=[];const f=fixture({service:{get:async()=>({}),register:()=>pending.promise},onSaved:()=>saved.push(true)}),page=driver.mount(driver.DataRegistrationPanel,f.props);
 await page.flush();change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();
 page.render({...f.props,service:{get:async()=>({}),register:async()=>{throw Object.assign(Error('缺少登记权限'),{status:403});}},recognition:{list:async()=>[],get:async()=>task}});await page.flush();pending.resolve(receipt({requestId:'old'}));await page.flush();assert.equal(saved.length,0);assert.equal(dataText(page.tree).includes('orders.csv'),false);
 change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();assert.match(dataText(page.tree),/权限/);assert.equal(dataText(page.tree).includes('已读回确认'),false);page.unmount();
});
test('successful receipt with failed refresh remains pending and replays instead of claiming no registration',async()=>{
 let calls=0,loads=0;const saved=[],inputs=[];
 const f=fixture({service:{register:async input=>{calls++;inputs.push(input);return receipt(input);},get:async()=>({asset:{datasetId:dataset,status:'active'}})},context:{load:async()=>{loads++;if(loads===2)throw Object.assign(Error('readback forbidden'),{status:403});return loads===1?snapshot:registered;}},onSaved:()=>saved.push(true)});
 const page=driver.mount(driver.DataRegistrationPanel,f.props);await page.flush();change(page,'registration-task-id',task.id);await page.flush();dataButton(page.tree,'打开任务').props.onClick();await page.flush();dataButton(page.tree,'登记为本体来源').props.onClick();await page.flush();
 assert.match(dataText(page.tree),/已返回成功回执/);assert.equal(saved.length,0);dataButton(page.tree,'重试原登记请求').props.onClick();await page.flush();assert.deepEqual(inputs[0],inputs[1]);assert.equal(calls,2);assert.equal(saved.length,1);page.unmount();
});
