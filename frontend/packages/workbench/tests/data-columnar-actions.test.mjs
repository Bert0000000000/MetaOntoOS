import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,dataButton,dataText} from './data-integration-component-driver.mjs';
import {dataComponentDriver,findDataElement as findPanelElement,dataButton as panelButton,dataText as panelText} from './data-component-driver.mjs';
import {dataAsset,dataCatalog,dataDetail} from './data-fixtures.mjs';

const driver=integrationComponentDriver(),panelDriver=dataComponentDriver();
const snapshotId='11111111-1111-4111-8111-111111111111';
const snapshot={
  id:snapshotId,sourceKind:'asset',sourceId:'asset-one',sourceName:'设备',sha256:'a'.repeat(64),
  storageKey:'columnar/asset-one/1.parquet',rowCount:1200,
  columns:[{id:'column-one',name:'设备编码',type:'string'},{id:'column-two',name:'数量',type:'number'}],
  createdAt:'2026-10-26T03:00:00.000Z',verifiedAt:null,verifiedSha256:null,
};
const columnResult={
  snapshotId,columns:snapshot.columns,rows:[{row:1,values:['EQ-01','3']}],
  pagination:{page:1,pageSize:20,total:1,totalPages:1},aggregate:null,complete:true,
};
const datasetId='a'.repeat(64);
const mappingRunId='33333333-3333-4333-8333-333333333333';
const service=(overrides={})=>({
  list:async()=>dataCatalog,get:async()=>dataDetail,
  columnar:async()=>({items:[snapshot]}),queryColumnar:async()=>columnResult,
  ...overrides,
});
const change=(view,name,value)=>{const element=findDataElement(view.tree,item=>item.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const clickLabel=(view,label)=>{const element=findDataElement(view.tree,item=>item.type==='button'&&item.props['aria-label']===label);assert.ok(element,label);element.props.onClick();};

test('creation sends the explicit asset, dataset and mapping-result sources',async()=>{
 const calls=[],view=driver.mount(driver.DataOperationsWorkspace,{service:service({createColumnar:async input=>{calls.push(input);return {...snapshot,...input,sourceId:input.assetId??input.datasetId??input.mappingRunId};}})});await view.flush();
 assert.match(dataText(view.tree),/创建快照/);
 change(view,'operations-create-source','asset-one');await view.flush();
 dataButton(view.tree,'创建快照').props.onClick();await view.flush();
 assert.deepEqual(calls.at(-1),{sourceKind:'asset',assetId:'asset-one'});

 const integration={datasets:async()=>({items:[{id:datasetId,name:'接口记录',status:'active',currentRunId:'run-one'}],canManage:true})};
 const datasetView=driver.mount(driver.DataOperationsWorkspace,{service:service({createColumnar:async input=>{calls.push(input);return {...snapshot,...input,sourceId:input.datasetId};}}),integration});await datasetView.flush();
 change(datasetView,'operations-create-kind','dataset');await datasetView.flush();
 change(datasetView,'operations-create-source',datasetId);await datasetView.flush();
 dataButton(datasetView.tree,'创建快照').props.onClick();await datasetView.flush();
 assert.deepEqual(calls.at(-1),{sourceKind:'dataset',datasetId});

 const mapping={runs:async()=>({items:[{id:mappingRunId,plan:{typeId:'Order'},status:'committed'}],page:1,pageSize:50,total:1})};
 const withMapping=driver.mount(driver.DataOperationsWorkspace,{service:service({createColumnar:async input=>{calls.push(input);return {...snapshot,sourceKind:'mapping-result',sourceId:input.mappingRunId,sourceName:'Order'};}}),mapping});await withMapping.flush();
 change(withMapping,'operations-create-kind','mapping-result');await withMapping.flush();
 change(withMapping,'operations-create-source',mappingRunId);await withMapping.flush();
 dataButton(withMapping.tree,'创建快照').props.onClick();await withMapping.flush();
 assert.deepEqual(calls.at(-1),{sourceKind:'mapping-result',mappingRunId});
 view.unmount();datasetView.unmount();withMapping.unmount();
});

test('mapping-result creation explains an unavailable mapping service or kernel',async()=>{
 const noService=driver.mount(driver.DataOperationsWorkspace,{service:service({createColumnar:async()=>snapshot})});await noService.flush();
 change(noService,'operations-create-kind','mapping-result');await noService.flush();
 assert.match(dataText(noService.tree),/映射服务未接入当前工作区，不能创建映射结果快照。/);
 const kernelDown=driver.mount(driver.DataOperationsWorkspace,{service:service({createColumnar:async()=>snapshot}),mapping:{runs:async()=>{throw Object.assign(new Error('kernel down'),{code:'KERNEL_UNAVAILABLE'});}}});await kernelDown.flush();
 change(kernelDown,'operations-create-kind','mapping-result');await kernelDown.flush();
 assert.match(dataText(kernelDown.tree),/本体内核不可用，不能读取映射运行。/);
 const forbidden=driver.mount(driver.DataOperationsWorkspace,{service:service({createColumnar:async()=>snapshot}),integration:{datasets:async()=>{throw Object.assign(new Error('无权限'),{status:403});}}});await forbidden.flush();
 change(forbidden,'operations-create-kind','dataset');await forbidden.flush();
 assert.match(dataText(forbidden.tree),/当前账号没有读取可选来源的权限。/);
 noService.unmount();kernelDown.unmount();forbidden.unmount();
});

test('delete requires an inline confirmation and only then removes the manifest',async()=>{
 const calls=[];let items=[snapshot];
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async()=>({items}),deleteColumnar:async id=>{calls.push(id);items=[];return {id,deleted:true,objectRetained:true};}})});await view.flush();
 clickLabel(view,'删除快照 11111111…');await view.flush();
 assert.match(dataText(view.tree),/删除清单？对象内容保留。/);
 dataButton(view.tree,'取消').props.onClick();await view.flush();
 assert.equal(calls.length,0);
 clickLabel(view,'删除快照 11111111…');await view.flush();
 dataButton(view.tree,'确认删除').props.onClick();await view.flush();
 assert.deepEqual(calls,[snapshotId]);
 assert.match(dataText(view.tree),/快照清单已删除；对象存储中的 Parquet 内容按内容寻址保留。/);
 assert.doesNotMatch(dataText(view.tree),/1,200 行/);
 const denied=driver.mount(driver.DataOperationsWorkspace,{service:service({deleteColumnar:async()=>{throw Object.assign(new Error('无权限'),{status:403});}})});await denied.flush();
 clickLabel(denied,'删除快照 11111111…');await denied.flush();
 dataButton(denied.tree,'确认删除').props.onClick();await denied.flush();
 assert.match(dataText(denied.tree),/当前账号没有执行此列式快照操作的权限。/);
 view.unmount();denied.unmount();
});

test('verification reports matching and changed sources and refreshes verification time',async()=>{
 const checkedAt='2026-11-05T08:00:00.000Z';
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service({verifyColumnar:async()=>({match:true,storedSha:snapshot.sha256,recomputedSha:snapshot.sha256,rowCount:1200,checkedAt})})});await view.flush();
 clickLabel(view,'校验快照 11111111…');await view.flush();
 assert.match(dataText(view.tree),/校验通过：摘要与当前来源一致。/);
 const changed=driver.mount(driver.DataOperationsWorkspace,{service:service({verifyColumnar:async()=>({match:false,storedSha:snapshot.sha256,recomputedSha:'b'.repeat(64),rowCount:1201,checkedAt})})});await changed.flush();
 clickLabel(changed,'校验快照 11111111…');await changed.flush();
 assert.match(dataText(changed.tree),/校验不匹配：来源已变化，或快照内容与当前来源不同。/);
 const failed=driver.mount(driver.DataOperationsWorkspace,{service:service({verifyColumnar:async()=>{throw Object.assign(new Error('快照对象缺失'),{code:'COLUMNAR_OBJECT_MISSING',status:503});}})});await failed.flush();
 clickLabel(failed,'校验快照 11111111…');await failed.flush();
 assert.match(dataText(failed.tree),/快照对象缺失/);
 view.unmount();changed.unmount();failed.unmount();
});

test('an empty list still offers creation and source-kind filtering shows only the requested kind',async()=>{
 const empty=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async()=>({items:[]}),createColumnar:async()=>snapshot})});await empty.flush();
 assert.match(dataText(empty.tree),/还没有列式快照/);
 assert.ok(dataButton(empty.tree,'创建快照'));
 change(empty,'operations-create-source','asset-one');await empty.flush();
 assert.equal(dataButton(empty.tree,'创建快照').props.disabled,false);

 const datasetSnapshot={...snapshot,id:'44444444-4444-4444-8444-444444444444',sourceKind:'dataset',sourceId:datasetId,sourceName:'接口记录'};
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async()=>({items:[snapshot,datasetSnapshot]})})});await view.flush();
 change(view,'operations-source-kind','dataset');await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/数据集 · 接口记录/);assert.equal(text.includes('资产 · 设备'),false);
 empty.unmount();view.unmount();
});

test('the asset columnar panel shows source identity, honours write permission, verifies and deletes with confirmation',async()=>{
 const calls=[];
 const editable=panelDriver.mount(panelDriver.DataColumnarPanel,{service:service({verifyColumnar:async()=>({match:true,storedSha:snapshot.sha256,recomputedSha:snapshot.sha256,rowCount:1200,checkedAt:'2026-11-05T08:00:00.000Z'}),deleteColumnar:async id=>{calls.push(id);return {id,deleted:true,objectRetained:true};}}),asset:dataAsset,canEdit:true});await editable.flush();
 let text=panelText(editable.tree);
 assert.match(text,/资产 · 设备/);assert.match(text,/未校验/);
 panelButton(editable.tree,'校验').props.onClick();await editable.flush();
 assert.match(panelText(editable.tree),/校验通过：摘要与当前来源一致。/);
 panelButton(editable.tree,'删除').props.onClick();await editable.flush();
 assert.match(panelText(editable.tree),/删除清单？对象内容保留。/);
 panelButton(editable.tree,'确认删除').props.onClick();await editable.flush();
 assert.deepEqual(calls,[snapshotId]);

 const readOnly=panelDriver.mount(panelDriver.DataColumnarPanel,{service:service({verifyColumnar:async()=>{throw new Error('不应调用');},deleteColumnar:async()=>{throw new Error('不应调用');}}),asset:dataAsset,canEdit:false});await readOnly.flush();
 const exportButton=panelButton(readOnly.tree,'导出列式快照');
 assert.equal(exportButton.props.disabled,true);
 const verifyButton=findPanelElement(readOnly.tree,item=>item.type==='button'&&item.props.children==='校验');
 assert.equal(verifyButton.props.disabled,true);
 const deleteButton=findPanelElement(readOnly.tree,item=>item.type==='button'&&item.props.children==='删除');
 assert.equal(deleteButton.props.disabled,true);
 editable.unmount();readOnly.unmount();
});
