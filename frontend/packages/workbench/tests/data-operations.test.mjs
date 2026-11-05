import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,countDataElements,dataButton,dataText} from './data-integration-component-driver.mjs';
import {dataAsset,dataCatalog,dataDetail,dataRows} from './data-fixtures.mjs';

const driver=integrationComponentDriver();
const snapshotA={
  id:'11111111-1111-4111-8111-111111111111',sourceKind:'asset',sourceId:'asset-one',sourceName:'设备',sha256:'a'.repeat(64),
  storageKey:'columnar/asset-one/1.parquet',rowCount:1200,
  columns:[{id:'column-one',name:'设备编码',type:'string'},{id:'column-two',name:'数量',type:'number'}],
  createdAt:'2026-10-26T03:00:00.000Z',verifiedAt:null,verifiedSha256:null,
};
const snapshotB={...snapshotA,id:'22222222-2222-4222-8222-222222222222',sourceId:'asset-two',sourceName:'生产计划',sha256:'b'.repeat(64),storageKey:'columnar/asset-two/1.parquet',rowCount:42,createdAt:'2026-10-27T03:00:00.000Z'};
const otherAsset={...dataAsset,id:'asset-two',name:'生产计划'};
const catalog={...dataCatalog,items:[dataAsset,otherAsset],pagination:{page:1,pageSize:50,total:2,totalPages:1}};
const columnResult={
  snapshotId:snapshotA.id,columns:snapshotA.columns,rows:[{row:1,values:['EQ-01','3']}],
  pagination:{page:1,pageSize:20,total:1,totalPages:1},aggregate:null,complete:true,
};
const service=(overrides={})=>({
  list:async()=>catalog,get:async()=>dataDetail,rows:async()=>dataRows,save:async()=>dataDetail,
  columnar:async()=>({items:[snapshotA,snapshotB]}),queryColumnar:async()=>columnResult,...overrides,
});
const change=(view,name,value)=>{const element=findDataElement(view.tree,item=>item.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const chooseSnapshot=view=>findDataElement(view.tree,element=>element.type==='button'&&element.props['aria-label']==='选择快照 11111111…').props.onClick();

test('operations workspace lists immutable snapshots with their source asset, size and creation time',async()=>{
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service()});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/设备/);assert.match(text,/生产计划/);
 assert.match(text,/1,200 行 · 2 列/);assert.match(text,/42 行 · 2 列/);
 assert.ok(text.includes(new Date(snapshotA.createdAt).toLocaleString('zh-CN')));
 assert.match(text,/服务端一次最多返回 100 条快照/);
 assert.ok(findDataElement(view.tree,element=>typeof element.type==='function'&&element.type.name==='DataMetricPanel'),'the metric workspace is part of the operations workspace');
 assert.equal(dataButton(view.tree,'添加过滤'),null,'the query builder only appears after a snapshot is selected');
 view.unmount();
});

test('source filtering narrows the list and the list pager covers the remaining snapshots',async()=>{
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service()});await view.flush();
 change(view,'operations-source','asset-two');await view.flush();
 assert.match(dataText(view.tree),/42 行/);assert.equal(dataText(view.tree).includes('1,200 行'),false);
 change(view,'operations-source','');await view.flush();
 const many=Array.from({length:11},(_,index)=>({...snapshotA,id:String(index+1).padStart(8,'0')+'-1111-4111-8111-111111111111',sha256:String(index+1).padStart(2,'0').repeat(32)}));
 const paged=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async()=>({items:many})})});await paged.flush();
 assert.equal(countDataElements(paged.tree,element=>element.type==='li'),10);
 assert.match(dataText(paged.tree),/显示 1–10 条快照，共 11 条/);
 dataButton(paged.tree,'下一页').props.onClick();await paged.flush();
 assert.equal(countDataElements(paged.tree,element=>element.type==='li'),1);
 assert.match(dataText(paged.tree),/显示 11–11 条快照/);
 paged.unmount();view.unmount();
});

test('a selected snapshot sends filters, sorting and aggregation through the columnar query contract',async()=>{
 const calls=[];
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service({queryColumnar:async(id,input)=>{calls.push({id,input});return{...columnResult,aggregate:{kind:'sum',columnId:'column-two',value:3,invalidRows:1}};}})});await view.flush();
 chooseSnapshot(view);await view.flush();
 assert.match(dataText(view.tree),/只读、快照不可变/);
 dataButton(view.tree,'添加过滤').props.onClick();await view.flush();
 change(view,'operations-filter-column-1','column-one');await view.flush();
 change(view,'operations-filter-value-1','EQ');await view.flush();
 change(view,'operations-sort-column','column-two');await view.flush();
 change(view,'operations-sort-direction','desc');await view.flush();
 change(view,'operations-aggregate-kind','sum');await view.flush();
 assert.equal(dataButton(view.tree,'执行查询').props.disabled,true,'a numeric aggregate needs an explicit numeric column');
 change(view,'operations-aggregate-column','column-two');await view.flush();
 dataButton(view.tree,'执行查询').props.onClick();await view.flush();
 assert.deepEqual(calls,[{id:snapshotA.id,input:{filters:[{columnId:'column-one',op:'contains',value:'EQ'}],sort:{columnId:'column-two',direction:'desc'},aggregate:{kind:'sum',columnId:'column-two'},page:1,pageSize:20}}]);
 const text=dataText(view.tree);
 assert.match(text,/EQ-01/);assert.match(text,/共 1 行/);assert.match(text,/求和：3/);assert.match(text,/1 个非数值或空单元格未计入/);
 view.unmount();
});

test('query paging reuses the executed query and empty results stay distinct from failures',async()=>{
 const calls=[];
 const paged={...columnResult,pagination:{page:1,pageSize:20,total:25,totalPages:2}};
 const view=driver.mount(driver.DataOperationsWorkspace,{service:service({queryColumnar:async(id,input)=>{calls.push(input);return input.page===1?paged:{...columnResult,rows:[{row:21,values:['EQ-21','7']}],pagination:{page:2,pageSize:20,total:25,totalPages:2}};}})});await view.flush();
 chooseSnapshot(view);await view.flush();
 dataButton(view.tree,'读取前 20 行').props.onClick();await view.flush();
 assert.deepEqual(calls.at(-1),{page:1,pageSize:20});
 dataButton(view.tree,'下一页').props.onClick();await view.flush();
 assert.deepEqual(calls.at(-1),{page:2,pageSize:20});
 assert.match(dataText(view.tree),/EQ-21/);assert.match(dataText(view.tree),/第 2 \/ 2 页/);
 const empty=driver.mount(driver.DataOperationsWorkspace,{service:service({queryColumnar:async()=>({...columnResult,rows:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}})})});await empty.flush();
 chooseSnapshot(empty);await empty.flush();dataButton(empty.tree,'执行查询').props.onClick();await empty.flush();
 assert.match(dataText(empty.tree),/没有匹配的行。/);
 const failed=driver.mount(driver.DataOperationsWorkspace,{service:service({queryColumnar:async()=>{throw Object.assign(new Error('列式快照已失效'),{code:'COLUMNAR_SNAPSHOT_INVALID'});}})});await failed.flush();
 chooseSnapshot(failed);await failed.flush();dataButton(failed.tree,'执行查询').props.onClick();await failed.flush();
 assert.match(dataText(failed.tree),/列式快照已失效/);
 empty.unmount();failed.unmount();view.unmount();
});

test('unavailable, forbidden and failed snapshot reads each report their own state',async()=>{
 const missing=driver.mount(driver.DataOperationsWorkspace,{service:{}});await missing.flush();
 assert.match(dataText(missing.tree),/数据运算服务未接入当前工作区。/);
 assert.equal(dataButton(missing.tree,'执行查询'),null);
 const forbidden=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async()=>{throw Object.assign(new Error('无权限'),{status:403});}})});await forbidden.flush();
 assert.match(dataText(forbidden.tree),/当前账号没有读取列式快照的权限。/);
 const offline=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async()=>{throw new Error('列式存储不可达');}})});await offline.flush();
 assert.match(dataText(offline.tree),/列式存储不可达/);
 let signal;
 const aborted=driver.mount(driver.DataOperationsWorkspace,{service:service({columnar:async(_query,value)=>{signal=value;return new Promise(()=>{});}})});await aborted.flush();aborted.unmount();
 assert.equal(signal.aborted,true);
 missing.unmount();forbidden.unmount();offline.unmount();
});

test('the data center nav exposes 数据运算 and opening a snapshot source returns to that asset in the catalog',async()=>{
 const view=driver.mount(driver.DataCenterPage,{service:service(),integration:{}});await view.flush();
 assert.ok(dataButton(view.tree,'数据运算'),'the data center must offer the operations workspace entry');
 const labels=['数据目录','数据接入','业务对象','待处理','数据运算','运行记录','数据服务'];
 for(const label of labels)assert.ok(dataButton(view.tree,label),label);
 dataButton(view.tree,'数据运算').props.onClick();await view.flush();
 const workspace=findDataElement(view.tree,element=>element.type===driver.DataOperationsWorkspace);
 assert.ok(workspace);assert.equal(typeof workspace.props.onOpenAsset,'function');
 workspace.props.onOpenAsset('asset-one');await view.flush();
 const page=findDataElement(view.tree,element=>element.type?.name==='DataPage');
 assert.ok(page);assert.equal(page.props.openAssetId,'asset-one');
 view.unmount();
});
