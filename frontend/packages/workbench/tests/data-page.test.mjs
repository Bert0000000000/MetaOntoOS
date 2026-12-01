import test from 'node:test';
import assert from 'node:assert/strict';
import {dataComponentDriver,findDataElement,countDataElements,dataButton,dataText} from './data-component-driver.mjs';
import {dataAsset,dataCatalog,dataDetail,editableDataDetail,dataRows,deferredDataResult} from './data-fixtures.mjs';

const driver=dataComponentDriver();
const otherAsset={...dataAsset,id:'asset-two',name:'生产计划',sheet:'计划'};
const catalog={...dataCatalog,items:[dataAsset,otherAsset],pagination:{page:1,pageSize:25,total:2,totalPages:1}};
const choose=async(page,name)=>{const back=findDataElement(page.tree,element=>element.type==='button'&&dataText(element)==='返回数据目录');if(back){back.props.onClick();await page.flush();}findDataElement(page.tree,element=>element.type==='button'&&element.props['aria-label']==='查看资产：'+name).props.onClick();};
const tab=(page,name)=>findDataElement(page.tree,element=>element.type==='button'&&element.props.role==='tab'&&dataText(element)===name).props.onClick();
const change=(page,name,value)=>findDataElement(page.tree,element=>element.props.name===name).props.onChange({target:{value}});
const service=(overrides={})=>({list:async()=>catalog,get:async()=>dataDetail,rows:async()=>dataRows,save:async()=>editableDataDetail,...overrides});

test('the catalog page keeps its test id but leaves the DATA main marker to the data center root',async()=>{
  const page=driver.mount(driver.DataPage,{service:service()});await page.flush();
  const root=findDataElement(page.tree,element=>element.props['data-testid']==='data-frontend');
  assert.ok(root);assert.equal(root.props['data-metaontoos-main'],undefined);
  assert.equal(countDataElements(page.tree,element=>element.props['data-metaontoos-main']==='DATA'),0);
  page.unmount();
});

test('data page offers actual upload/task registration and refreshes catalog after confirmed save',async()=>{
 let lists=0;const data=service({list:async()=>{lists++;return catalog;}}),recognition={},registrationContext={};
 const page=driver.mount(driver.DataPage,{service:data,recognition,registrationContext,recoveryKey:'test-account'});await page.flush();
 const open=dataButton(page.tree,'上传与登记');assert.ok(open,'data center must expose the registration entry');open.props.onClick();await page.flush();
 const panel=findDataElement(page.tree,e=>e.type?.name==='DataRegistrationPanel');assert.ok(panel);assert.equal(panel.props.recognition,recognition);assert.equal(panel.props.context,registrationContext);assert.equal(panel.props.ontology,undefined,'the panel no longer receives a legacy ontology loader');panel.props.onSaved();await page.flush();assert.equal(lists,2);page.unmount();
});

test('asset changes abort the old detail request and late responses cannot replace the selected asset',async()=>{
  const first=deferredDataResult(),second=deferredDataResult(),signals=[];
  const page=driver.mount(driver.DataPage,{service:service({get:(id,signal)=>{signals.push(signal);return id==='asset-one'?first.promise:second.promise;}})});
  await page.flush();await choose(page,'设备');await page.flush();await choose(page,'生产计划');await page.flush();
  assert.equal(signals[0].aborted,true);
  second.resolve({...dataDetail,asset:otherAsset});await page.flush();
  first.resolve({...dataDetail,asset:{...dataAsset,name:'旧请求覆盖'}});await page.flush();
  assert.equal(findDataElement(page.tree,e=>e.type==='h1'&&dataText(e)==='生产计划')!==null,true);
  assert.equal(dataText(page.tree).includes('旧请求覆盖'),false);page.unmount();
});

test('new catalog queries cancel old work and account service changes immediately hide previous facts',async()=>{
  const old=deferredDataResult(),newest=deferredDataResult(),requests=[];
  const firstService=service({list:(query,signal)=>{requests.push({query,signal});return requests.length===1?old.promise:newest.promise;}});
  const page=driver.mount(driver.DataPage,{service:firstService});
  change(page,'asset-search','生产');await page.flush();
  findDataElement(page.tree,e=>e.type==='form'&&e.props['aria-label']==='搜索数据资产').props.onSubmit({preventDefault(){}});await page.flush();
  assert.equal(requests[0].signal.aborted,true);assert.equal(requests[1].query.search,'生产');
  newest.resolve({...dataCatalog,items:[otherAsset]});await page.flush();old.resolve(dataCatalog);await page.flush();
  assert.equal(dataText(page.tree).includes('生产计划'),true);assert.equal(findDataElement(page.tree,e=>e.props['aria-label']==='查看资产：设备'),null);
  const fresh=deferredDataResult();page.render({service:service({list:()=>fresh.promise})});await page.flush();
  assert.equal(dataText(page.tree).includes('生产计划'),false);page.unmount();
});

test('page-size changes abort pending row pages and retain only the current page',async()=>{
  const pending=deferredDataResult(),current=deferredDataResult(),requests=[];
  const pageOne={...dataRows,rows:Array.from({length:50},(_,index)=>({row:index+7,values:['EQ-'+index,'仓库']})),pagination:{page:1,pageSize:50,total:120,totalPages:3}};
  const page=driver.mount(driver.DataPage,{service:service({rows:(id,query,signal)=>{requests.push({query,signal});return requests.length===1?Promise.resolve(pageOne):requests.length===2?pending.promise:current.promise;}})});
  await page.flush();await choose(page,'设备');await page.flush();tab(page,'数据内容');await page.flush();
  findDataElement(page.tree,e=>e.props['aria-label']==='数据下一页').props.onClick();await page.flush();
  change(page,'rows-page-size','20');await page.flush();assert.equal(requests[1].signal.aborted,true);
  assert.deepEqual(requests[2].query,{page:1,pageSize:20});
  current.resolve({...pageOne,rows:[{row:7,values:['当前数据','仓库']}],pagination:{page:1,pageSize:20,total:1,totalPages:1}});await page.flush();
  pending.resolve({...pageOne,rows:[{row:99,values:['旧页覆盖','仓库']}]});await page.flush();
  const view=findDataElement(page.tree,e=>e.type?.name==='DataRowsView');
  assert.equal(view.props.page.rows[0].values[0],'当前数据');assert.equal(JSON.stringify(view.props).includes('旧页覆盖'),false);page.unmount();
});

test('unmount cancels pending directory, detail, row and save requests',async()=>{
  const signals=[],pending=deferredDataResult();
  const listing=driver.mount(driver.DataPage,{service:service({list:(query,signal)=>{signals.push(signal);return pending.promise;}})});listing.unmount();assert.equal(signals[0].aborted,true);
  const detail=driver.mount(driver.DataPage,{service:service({get:(id,signal)=>{signals.push(signal);return pending.promise;}})});await detail.flush();await choose(detail,'设备');await detail.flush();detail.unmount();assert.equal(signals[1].aborted,true);
  const rows=driver.mount(driver.DataPage,{service:service({rows:(id,query,signal)=>{signals.push(signal);return pending.promise;}})});await rows.flush();choose(rows,'设备');await rows.flush();tab(rows,'数据内容');await rows.flush();rows.unmount();assert.equal(signals[2].aborted,true);
  const saved=[];
  const edit=driver.mount(driver.DataAssetEditor,{service:service({save:(id,input,signal)=>{signals.push(signal);return pending.promise;}}),detail:editableDataDetail,onSaved:value=>saved.push(value),onClose(){}});
  findDataElement(edit.tree,e=>e.type==='form').props.onSubmit({preventDefault(){}});await edit.flush();edit.unmount();assert.equal(signals[3].aborted,true);
  pending.resolve(editableDataDetail);await edit.flush();assert.equal(saved.length,0);
});

test('disabled assets never fetch rows and errors remain different from an empty sheet',async()=>{
  let rows=0;
  const page=driver.mount(driver.DataPage,{service:service({get:async()=>({...dataDetail,asset:{...dataAsset,status:'disabled'}}),rows:async()=>{rows++;return dataRows;}})});
  await page.flush();await choose(page,'设备');await page.flush();tab(page,'数据内容');await page.flush();
  assert.equal(rows,0);assert.match(dataText(page.tree),/已停用/);page.unmount();
  const failed=driver.mount(driver.DataPage,{service:service({list:async()=>{throw Object.assign(new Error('缺少数据读取权限'),{status:403});}})});await failed.flush();
  assert.match(dataText(failed.tree),/权限/);assert.equal(dataText(failed.tree).includes('暂无数据资产'),false);failed.unmount();
});

test('returning to the directory restores its page, filters and unsubmitted search through the retained view',async()=>{
 const views=[],catalogPages={...catalog,pagination:{page:2,pageSize:50,total:120,totalPages:3}};
 const page=driver.mount(driver.DataPage,{service:service({list:async()=>catalogPages}),view:{query:{page:2,pageSize:50,kind:'table'},search:'设备'},onViewChange:value=>views.push(value)});await page.flush();
 assert.equal(findDataElement(page.tree,e=>e.props.name==='asset-search').props.value,'设备');assert.equal(findDataElement(page.tree,e=>e.props.name==='asset-kind').props.value,'table');
 assert.deepEqual(views.at(-1),{query:{page:2,pageSize:50,kind:'table'},search:'设备'});
 change(page,'asset-search','生产');await page.flush();change(page,'asset-status','disabled');await page.flush();
 const restored=views.at(-1);assert.equal(restored.search,'生产');assert.equal(restored.query.status,'disabled');assert.equal(restored.query.page,1);
 const again=driver.mount(driver.DataPage,{service:service({list:async()=>catalogPages}),view:restored});await again.flush();
 assert.equal(findDataElement(again.tree,e=>e.props.name==='asset-search').props.value,'生产');assert.equal(findDataElement(again.tree,e=>e.props.name==='asset-status').props.value,'disabled');
 again.unmount();page.unmount();
});

test('a restored directory page past the last server page returns to the actual last page',async()=>{
 const requests=[],page=driver.mount(driver.DataPage,{service:service({list:async query=>{requests.push(query);return{...dataCatalog,pagination:{page:1,pageSize:25,total:26,totalPages:2}};}}),view:{query:{page:99,pageSize:25},search:''}});await page.flush();
 assert.deepEqual(requests[0],{page:99,pageSize:25});assert.deepEqual(requests.at(-1),{page:2,pageSize:25});page.unmount();
});

test('conflicts preserve metadata input until an explicit save using the latest readback',async()=>{
  const saved=[],calls=[],latest={...editableDataDetail,asset:{...editableDataDetail.asset,name:'同事的名称',revision:4}};
  const committed={...latest,asset:{...latest.asset,name:'我的名称',description:'我的说明',status:'disabled',revision:5}};
  const edit=driver.mount(driver.DataAssetEditor,{service:service({get:async()=>latest,save:async(id,input)=>{calls.push(input);if(calls.length===1)throw Object.assign(new Error('配置已变化'),{status:409,code:'REVISION_CONFLICT'});return committed;}}),detail:editableDataDetail,onSaved:value=>saved.push(value),onClose(){}});
  change(edit,'name','我的名称');change(edit,'description','我的说明');change(edit,'status','disabled');await edit.flush();
  findDataElement(edit.tree,e=>e.type==='form').props.onSubmit({preventDefault(){}});await edit.flush();
  assert.equal(findDataElement(edit.tree,e=>e.props.name==='name').props.value,'我的名称');assert.equal(findDataElement(edit.tree,e=>e.props.name==='description').props.value,'我的说明');assert.equal(saved.length,0);
  dataButton(edit.tree,'核对最新配置').props.onClick();await edit.flush();assert.match(dataText(edit.tree),/同事的名称/);
  assert.equal(findDataElement(edit.tree,e=>e.props.name==='name').props.value,'我的名称');
  findDataElement(edit.tree,e=>e.type==='form').props.onSubmit({preventDefault(){}});await edit.flush();
  assert.deepEqual(calls,[{revision:0,name:'我的名称',description:'我的说明',status:'disabled',category:'设备与生产'},{revision:4,name:'我的名称',description:'我的说明',status:'disabled',category:'设备与生产'}]);assert.equal(saved[0],committed);edit.unmount();
});

test('asset detail reads its own mapping runs, real issues and confirmed association',async()=>{
 const calls=[],assetId='asset-one',plan={datasetId:'d'.repeat(64),sourceRunId:'11111111-1111-4111-8111-111111111111',model:{modelId:'supply',version:'1',digest:'a'.repeat(64)},typeId:'product',identityColumnId:'column-1',fields:[]};
 const blocked={id:'run-blocked',revision:0,createdAt:'2026-10-26T03:27:39.000Z',updatedAt:'2026-10-26T03:27:39.000Z',canAct:true,plan,source:{assetId,assetRevision:0,rowCount:2,inputDigest:'b'.repeat(64)},graphRevision:'1',status:'blocked',summary:{totalRows:2,validRows:1,issueCount:1,createCount:1,updateCount:0},issues:[{row:2,code:'INVALID_NUMBER',field:'额定功率',message:'字段转换失败'}],issuesTruncated:false,comparison:null,operationId:'mapping-run-blocked',outcome:null};
 const committed={...blocked,id:'run-committed',createdAt:'2026-10-26T03:32:08.000Z',updatedAt:'2026-10-26T03:32:08.000Z',status:'committed',summary:{totalRows:2,validRows:2,issueCount:0,createCount:2,updateCount:0},issues:[],operationId:'mapping-run-committed'};
 const page=driver.mount(driver.DataPage,{service:service(),onOpenIssues(){},mapping:{runs:async query=>{calls.push(query);return{items:[committed,blocked],page:1,pageSize:20,total:2};}}});await page.flush();await choose(page,'设备');await page.flush();
 assert.deepEqual(calls.at(-1),{page:1,pageSize:20,assetId});
 assert.match(dataText(page.tree),/1 项待处理/);
 tab(page,'检查问题');await page.flush();assert.match(dataText(page.tree),/第 2 行 · 额定功率/);assert.match(dataText(page.tree),/INVALID_NUMBER/);assert.ok(dataButton(page.tree,'查看全部待处理'));
 tab(page,'业务关联');await page.flush();assert.match(dataText(page.tree),/已关联业务对象/);assert.match(dataText(page.tree),/新增 2 · 更新 0/);page.unmount();
});

test('catalog rows show the latest association and its open issue count',async()=>{
 const calls=[],coverage={assetId:'asset-one',typeId:'product',status:'blocked',issueCount:2,updatedAt:'2026-10-26T03:27:39.000Z'};
 const page=driver.mount(driver.DataPage,{service:service(),mapping:{coverage:async ids=>{calls.push(ids);return{items:[coverage]};}}});await page.flush();
 assert.deepEqual(calls.at(-1),['asset-one','asset-two']);assert.match(dataText(page.tree),/2 项问题/);assert.match(dataText(page.tree),/product/);page.unmount();
});

test('the update history lists uploads, mapping checks and HTTP dataset runs',async()=>{
 const datasetId='d'.repeat(64),runs=[{id:'11111111-1111-4111-8111-111111111111',datasetId,requestId:'22222222-2222-4222-8222-222222222222',revision:0,kind:'sync',status:'succeeded',attempt:1,sourceRevision:1,datasetRevision:0,credentialVersion:null,startedAt:'2026-10-26T03:31:28.711Z',finishedAt:'2026-10-26T03:31:30.000Z',pageCount:1,rowCount:2,complete:true,error:null,canResume:false}];
 const detail={...dataDetail,integration:{datasetId,sourceId:'33333333-3333-4333-8333-333333333333',sourceName:'业务接口',mode:'copy',sourceRevision:1,currentRunId:runs[0].id,lastQueryRunId:null}};
 const integration={getDataset:async()=>({dataset:{id:datasetId,name:'接口订单',description:'',sourceId:'33333333-3333-4333-8333-333333333333',sourceRevision:1,mode:'copy',fields:[],status:'active',revision:0,createdAt:'2026-10-26T00:00:00.000Z',updatedAt:'2026-10-26T00:00:00.000Z',sourceName:'业务接口',currentRunId:runs[0].id,lastQueryRunId:null},source:{},columns:[],runs,canManage:true})};
 const mapping={runs:async()=>({items:[{id:'run-blocked',revision:0,createdAt:'2026-10-26T03:27:39.000Z',updatedAt:'2026-10-26T03:27:39.000Z',canAct:true,plan:{datasetId,sourceRunId:runs[0].id,model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'product',identityColumnId:'column-1',fields:[]},source:{sourceId:'33333333-3333-4333-8333-333333333333',datasetRevision:0,sourceRevision:1,rowCount:2,inputDigest:'b'.repeat(64)},graphRevision:'1',status:'blocked',summary:{totalRows:2,validRows:1,issueCount:1,createCount:1,updateCount:0},issues:[],issuesTruncated:false,comparison:null,operationId:'mapping-run-blocked',outcome:null}],page:1,pageSize:20,total:1}),coverage:async()=>({items:[]})};
 const page=driver.mount(driver.DataPage,{service:service({get:async()=>detail}),integration,mapping,onOpenIntegration(){},onOpenIssues(){}});await page.flush();await choose(page,'设备');await page.flush();
 tab(page,'更新记录');await page.flush();
 assert.match(dataText(page.tree),/上传与来源/);assert.match(dataText(page.tree),/设备台账.xlsx/);
 assert.match(dataText(page.tree),/业务关联与检查/);assert.match(dataText(page.tree),/1 项问题/);
 assert.match(dataText(page.tree),/HTTP 数据集运行/);assert.match(dataText(page.tree),/已完成/);page.unmount();
});

test('a saved record opens a read-only detail with its source columns',async()=>{
 const page=driver.mount(driver.DataPage,{service:service()});await page.flush();await choose(page,'设备');await page.flush();
 tab(page,'数据内容');await page.flush();
 findDataElement(page.tree,e=>e.type?.name==='DataRowsView').props.onRow({row:7,values:['EQ-01','仓库']});await page.flush();
 assert.match(dataText(page.tree),/EQ-01/);assert.match(dataText(page.tree),/来源内容只读/);page.unmount();
});

test('catalog favorites toggle per asset and filter changes reach the service',async()=>{
 const queries=[],favorites=[];
 const page=driver.mount(driver.DataPage,{service:service({list:async query=>{queries.push(query);return catalog;},favorite:async(id,value)=>{favorites.push([id,value]);return{favorite:value};},versions:async()=>({items:[]})})});await page.flush();
 const star=findDataElement(page.tree,e=>e.type==='button'&&String(e.props['aria-label']??'').startsWith('收藏 '));assert.ok(star);star.props.onClick();await page.flush();assert.deepEqual(favorites,[['asset-one',true]]);
 dataButton(page.tree,'已收藏').props.onClick();await page.flush();assert.equal(queries.at(-1).favorite,true);
 dataButton(page.tree,'我负责的').props.onClick();await page.flush();assert.equal(queries.at(-1).mine,true);
 dataButton(page.tree,'最近使用').props.onClick();await page.flush();assert.equal(queries.at(-1).recent,true);
 change(page,'asset-category','设备与生产');await page.flush();assert.equal(queries.at(-1).category,'设备与生产');
 change(page,'asset-history','all');await page.flush();assert.equal(queries.at(-1).history,'all');page.unmount();
});

test('a failed coverage read is visible, retryable and never rendered as a missing association',async()=>{
 const attempts=[];
 const page=driver.mount(driver.DataPage,{service:service(),mapping:{coverage:async ids=>{attempts.push(ids);if(attempts.length===1)throw Object.assign(new Error('mapping/coverage 暂时不可用'),{status:503});return{items:[]};}}});await page.flush();
 assert.equal(attempts.length,1);
 const failed=dataText(page.tree);
 assert.match(failed,/业务关联状态读取失败/);
 assert.match(failed,/状态未知/);
 assert.match(failed,/不代表这些数据没有关联/);
 assert.doesNotMatch(failed,/尚未建立业务映射/);
 dataButton(page.tree,'重试读取业务关联').props.onClick();await page.flush();
 assert.equal(attempts.length,2,'the retry must read the coverage again');
 const recovered=dataText(page.tree);
 assert.doesNotMatch(recovered,/业务关联状态读取失败/);
 assert.match(recovered,/尚未建立业务映射/,'a successful read shows what is really missing a mapping');
 page.unmount();
});

test('the catalog column names its own metric instead of implying the consumer list',async()=>{
 const page=driver.mount(driver.DataPage,{service:service(),mapping:{coverage:async()=>({items:[]})}});await page.flush();
 const text=dataText(page.tree);
 assert.match(text,/「业务关联」列显示这份数据是否已建立业务对象映射与检查问题/);
 assert.match(text,/尚未建立映射是正常状态，不代表数据不可用/);
 page.unmount();
});

test('history lists content versions and the header saves a new version from the current asset',async()=>{
 const reads=[],versions=[{assetId:'asset-old',name:'设备',rowCount:2,createdAt:'2026-10-19T01:00:00Z',current:false},{assetId:'asset-one',name:'设备',rowCount:3,createdAt:'2026-10-20T01:00:00Z',current:true}];
 const requested=[];
 const page=driver.mount(driver.DataPage,{service:service({versions:async()=>({items:versions}),get:async id=>{reads.push(id);return{...dataDetail,asset:{...dataAsset,id,name:id==='asset-old'?'设备（旧版）':'设备'}};}}),onNewVersion:id=>requested.push(id)});await page.flush();
 await choose(page,'设备');await page.flush();tab(page,'更新记录');await page.flush();
 assert.match(dataText(page.tree),/版本 2 · 当前/);assert.match(dataText(page.tree),/版本 1/);
 findDataElement(page.tree,e=>e.type==='button'&&dataText(e).includes('版本 1')).props.onClick();await page.flush();assert.equal(reads.at(-1),'asset-old');assert.match(dataText(page.tree),/设备（旧版）/);
 dataButton(page.tree,'保存新版本').props.onClick();assert.deepEqual(requested,['asset-old']);page.unmount();
});
