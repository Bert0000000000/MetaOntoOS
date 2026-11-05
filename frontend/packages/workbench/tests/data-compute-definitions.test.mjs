import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,dataButton,dataText} from './data-integration-component-driver.mjs';

const driver=integrationComponentDriver();
const definitionId='11111111-1111-4111-8111-111111111111';
const runId='22222222-2222-4222-8222-222222222222';
const snapshotId='33333333-3333-4333-8333-333333333333';
const definition={
  kind:'query',sources:[{kind:'asset',id:'asset-one'}],fields:['column-1'],filters:[],sort:[],limit:1000,
};
const definitionView={
  id:definitionId,name:'订单查询',revision:1,definition,digest:'a'.repeat(64),status:'active',
  createdBy:'owner',createdAt:'2026-11-05T08:00:00.000Z',updatedAt:'2026-11-05T08:00:00.000Z',
};
const columns=[{id:'column-1',column:1,name:'编号',types:{}},{id:'column-2',column:2,name:'金额',types:{}}];
const joinColumns={
  'asset-one':columns,
  'asset-two':[{id:'column-1',column:1,name:'客户编号',types:{}},{id:'column-2',column:2,name:'名称',types:{}}],
};
const columnResult={
  snapshotId,columns:[{id:'column-1',name:'编号',type:'string'},{id:'column-2',name:'金额',type:'number'}],
  rows:[{row:1,values:['A','40']}],pagination:{page:1,pageSize:20,total:1,totalPages:1},aggregate:null,complete:true,
};
const runView=(overrides={})=>({
  id:runId,definitionId,definitionRevision:1,definitionDigest:'a'.repeat(64),status:'succeeded',
  requestDigest:'b'.repeat(64),resultSnapshotId:snapshotId,resultRowCount:1,errorCode:null,
  evidence:{
    requestId:'test-run',definition:{id:definitionId,revision:1,digest:'a'.repeat(64)},
    sources:[{kind:'asset',id:'asset-one',name:'订单',rowCount:1,columnCount:2}],
    compiled:{kind:'query',limit:1000,fieldCount:1,filterCount:0,sortCount:0,joinCount:0,aggregation:false},
    output:{columns:columnResult.columns,rowCount:1,sha256:'c'.repeat(64),storageKey:'ws/'+ 'c'.repeat(64)},durationMs:12,
  },
  createdAt:'2026-11-05T08:00:00.000Z',finishedAt:'2026-11-05T08:00:00.010Z',...overrides,
});
const baseService=(overrides={})=>({
  computeDefinitions:async()=>({items:[definitionView]}),
  list:async()=>({items:[{id:'asset-one',name:'订单',kind:'table'},{id:'asset-two',name:'客户',kind:'table'}]}),
  get:async id=>({columns:joinColumns[id]??columns}),
  queryColumnar:async()=>columnResult,
  ...overrides,
});
const change=(view,name,value)=>{const element=findDataElement(view.tree,item=>item.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const clickLabel=(view,label)=>{const element=findDataElement(view.tree,item=>item.type==='button'&&item.props['aria-label']===label);assert.ok(element,label);element.props.onClick();};

test('creating a single-source definition sends the explicit source, field and limit',async()=>{
 const calls=[],view=driver.mount(driver.DataComputePanel,{service:baseService({createComputeDefinition:async input=>{calls.push(input);return {...definitionView,...input,revision:1};}})});await view.flush();
 change(view,'compute-name','订单查询');await view.flush();
 change(view,'compute-source-0','asset-one');await view.flush();
 change(view,'compute-field-0','column-1');await view.flush();
 change(view,'compute-limit','500');await view.flush();
 dataButton(view.tree,'保存计算定义').props.onClick();await view.flush();
 assert.deepEqual(calls.at(-1),{name:'订单查询',definition:{
  kind:'query',sources:[{kind:'asset',id:'asset-one'}],fields:['column-1'],filters:[],sort:[],limit:500,
 }});
 assert.match(dataText(view.tree),/已保存计算定义：订单查询/);
 view.unmount();
});

test('a two-source join sends source-qualified fields and equality connections',async()=>{
 const calls=[],view=driver.mount(driver.DataComputePanel,{service:baseService({createComputeDefinition:async input=>{calls.push(input);return {...definitionView,...input};}})});await view.flush();
 change(view,'compute-name','订单客户');await view.flush();
 change(view,'compute-kind','join');await view.flush();
 change(view,'compute-source-0','asset-one');await view.flush();
 change(view,'compute-source-1','asset-two');await view.flush();
 change(view,'compute-join-left-0','s0.column-1');await view.flush();
 change(view,'compute-join-right-0','s1.column-1');await view.flush();
 change(view,'compute-field-0','s0.column-1');await view.flush();
 dataButton(view.tree,'添加字段').props.onClick();await view.flush();
 change(view,'compute-field-1','s1.column-2');await view.flush();
 dataButton(view.tree,'保存计算定义').props.onClick();await view.flush();
 assert.deepEqual(calls.at(-1),{name:'订单客户',definition:{
  kind:'join',sources:[{kind:'asset',id:'asset-one'},{kind:'asset',id:'asset-two'}],
  fields:['s0.column-1','s1.column-2'],filters:[],sort:[],
  joins:[{left:'s0.column-1',right:'s1.column-1'}],limit:1000,
 }});
 view.unmount();
});

test('execution shows run evidence and the reusable result rows',async()=>{
 const runs=[],view=driver.mount(driver.DataComputePanel,{service:baseService({runComputeDefinition:async(id,input)=>{runs.push({id,input});return runView();}})});await view.flush();
 clickLabel(view,'执行计算定义 11111111…');await view.flush();
 assert.equal(runs.length,1);assert.equal(runs[0].id,definitionId);assert.ok(runs[0].input.requestId);
 const text=dataText(view.tree);
 assert.match(text,/执行完成：1 行结果/);
 assert.match(text,/执行证据/);
 assert.match(text,/资产 订单/);
 assert.match(text,/A40/);
 assert.match(text,/结果快照 33333333…/);
 assert.match(text,/结果共 1 行/);
 view.unmount();
});

test('limit failures and disabled definitions are explicit',async()=>{
 const limited=driver.mount(driver.DataComputePanel,{service:baseService({runComputeDefinition:async()=>{throw Object.assign(new Error('连接结果超过 5 万行上限'),{code:'COMPUTE_RESULT_TOO_LARGE'});}})});await limited.flush();
 clickLabel(limited,'执行计算定义 11111111…');await limited.flush();
 assert.match(dataText(limited.tree),/结果超过 5 万行上限/);

 const disabledView={...definitionView,id:'44444444-4444-4444-8444-444444444444',name:'停用定义',status:'disabled'};
 const disabled=driver.mount(driver.DataComputePanel,{service:baseService({computeDefinitions:async()=>({items:[disabledView]}),runComputeDefinition:async()=>runView()})});await disabled.flush();
 const execute=findDataElement(disabled.tree,item=>item.type==='button'&&item.props['aria-label']==='执行计算定义 44444444…');
 assert.equal(execute.props.disabled,true);
 assert.match(dataText(disabled.tree),/已停用/);

 const denied=driver.mount(driver.DataComputePanel,{service:baseService({computeDefinitions:async()=>{throw Object.assign(new Error('无权限'),{status:403});}})});await denied.flush();
 assert.match(dataText(denied.tree),/当前账号没有读取计算定义的权限。/);
 limited.unmount();disabled.unmount();denied.unmount();
});
