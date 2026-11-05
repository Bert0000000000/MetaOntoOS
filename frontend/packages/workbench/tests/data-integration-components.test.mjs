import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,countDataElements,dataText,dataButton} from './data-integration-component-driver.mjs';
import {sourceId,runId,datasetId,httpSource,sourceList,dataset,datasetDetail,contractDatasetDetail,inspection,run,fields,pgSource,pgDatasetDetail,qualityRules,qualitySummary,qualityCheckResult,qualityDatasetDetail,unassessedQualityDetail,truncatedQualityCheck,sloConfig,sloDatasetDetail,sloEvaluationList,sloEvaluationResult,sloPreviousEvaluation,sourceOperation,operationSource,operationReceipt,operationReceiptList,operationUnknownReceipt,operationInvokeResult,operationReconcileResult,partitionDatasetId,partitionRun,partitionDataset,partitionDatasetDetail,partitionList,partitionBackfill,failedBackfill,queuedBackfill,partitionBackfillId,failedBackfillId,queuedBackfillId} from './data-integration-fixtures.mjs';
import {dataCatalog,dataDetail,dataRows,deferredDataResult} from './data-fixtures.mjs';
import {dataComponentDriver} from './data-component-driver.mjs';
const driver=integrationComponentDriver();
const integration=(overrides={})=>({sources:async()=>sourceList,datasets:async()=>({items:[dataset],canManage:true}),getDataset:async()=>datasetDetail,inspectSource:async()=>inspection,createSource:async()=>httpSource,saveSource:async()=>httpSource,createDataset:async()=>datasetDetail,saveDataset:async()=>datasetDetail,startRun:async()=>run,getRun:async()=>run,cancelRun:async()=>({...run,status:'cancelled',revision:1}),resumeRun:async()=>run,rows:async()=>dataRows,importFiles:async()=>({requestId:run.requestId,assetIds:['asset-one'],reusedAssets:0}),...overrides});
const assets={list:async()=>dataCatalog,get:async()=>dataDetail,rows:async()=>dataRows,save:async()=>dataDetail};
const change=(view,name,value)=>{const e=findDataElement(view.tree,x=>x.props.name===name);assert.ok(e,name);e.props.onChange({target:{value}});};
const submit=view=>{const form=findDataElement(view.tree,x=>x.type==='form');assert.ok(form);form.props.onSubmit({preventDefault(){}});};

test('data center retains the asset entry when source management is forbidden and unavailable entries cannot report success',async()=>{
  const view=driver.mount(driver.DataCenterPage,{service:assets,integration:integration({sources:async()=>{throw Object.assign(new Error('无完整数据权限'),{status:403});}})});await view.flush();
  assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataPage'));
  for(const label of ['数据目录','数据接入','业务对象','待处理','运行记录','数据服务'])assert.ok(dataText(view.tree).includes(label));
  dataButton(view.tree,'数据接入').props.onClick();await view.flush();assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataSourceManager'));assert.equal(dataText(view.tree).includes('计算成功'),false);view.unmount();
});

test('the data center root owns the only DATA main marker',async()=>{
  const view=driver.mount(driver.DataCenterPage,{service:assets,integration:integration()});await view.flush();
  const root=findDataElement(view.tree,e=>e.props['data-testid']==='data-center');
  assert.ok(root);assert.equal(root.props['data-metaontoos-main'],'DATA');
  assert.equal(countDataElements(view.tree,e=>e.props['data-metaontoos-main']==='DATA'),1);
  view.unmount();
});

test('source conflicts keep the draft and require a fresh explicit save after readback',async()=>{
  const saves=[],latest={...httpSource,name:'同事的名称',revision:4,check:null};
  const view=driver.mount(driver.DataSourceEditor,{service:integration({saveSource:async(id,input)=>{saves.push(input);if(saves.length===1)throw Object.assign(new Error('修订冲突'),{status:409});return{...latest,...input,revision:5};},sources:async()=>({...sourceList,items:[latest]})}),source:httpSource,options:sourceList,onSaved(){},onClose(){}});
  change(view,'source-name','我的名称');await view.flush();submit(view);await view.flush();assert.equal(saves.length,1);assert.equal(findDataElement(view.tree,e=>e.props.name==='source-name').props.value,'我的名称');
  submit(view);await view.flush();assert.equal(saves.length,1);
  dataButton(view.tree,'核对最新来源').props.onClick();await view.flush();assert.match(dataText(view.tree),/同事的名称/);assert.equal(saves.length,1);
  submit(view);await view.flush();assert.equal(saves[1].revision,4);assert.equal(saves[1].name,'我的名称');view.unmount();
});

test('file import retries the same selection with the same request ID and preserves a failed form',async()=>{
  const calls=[],done=[];const view=driver.mount(driver.DataDatasetCreator,{service:integration({importFiles:async input=>{calls.push(input);if(calls.length===1)throw new Error('网络中断');return{requestId:input.requestId,assetIds:['persisted-asset'],reusedAssets:0};}}),onCreated(){},onImported:r=>done.push(r),onClose(){}});await view.flush();
  findDataElement(view.tree,e=>e.props.name==='dataset-files').props.onChange({target:{files:[new File(['id,amount\nA,0'],'orders.csv')]}});await view.flush();submit(view);await view.flush();assert.match(dataText(view.tree),/网络中断/);assert.equal(done.length,0);submit(view);await view.flush();
  assert.equal(calls.length,2);assert.equal(calls[0].requestId,calls[1].requestId);assert.equal(calls[1].files[0].name,'orders.csv');assert.equal(done[0].assetIds[0],'persisted-asset');view.unmount();
});

test('API creation binds checked revision and accepts explicit nested JSON Pointer fields',async()=>{
  const calls=[],view=driver.mount(driver.DataDatasetCreator,{service:integration({createDataset:async input=>{calls.push(input);return datasetDetail;}}),onCreated(){},onImported(){},onClose(){}});await view.flush();
  dataButton(view.tree,'HTTP API').props.onClick();await view.flush();change(view,'dataset-source',sourceId);await view.flush();
  dataButton(view.tree,'核对来源字段').props.onClick();await view.flush();change(view,'dataset-name','新订单');change(view,'field-name-0','业务编号');change(view,'field-path-0','/order/id');change(view,'dataset-mode','live');await view.flush();submit(view);await view.flush();
  assert.equal(calls.length,1);assert.equal(calls[0].sourceRevision,1);assert.equal(calls[0].sourceId,sourceId);assert.equal(calls[0].mode,'live');assert.deepEqual(calls[0].fields[0],{name:'业务编号',path:'/order/id'});view.unmount();
});

test('unqueried live datasets never fetch an empty row page; runs retain stable retries and use query',async()=>{
  let rows=0;const calls=[],view=driver.mount(driver.DataDatasetPanel,{service:integration({rows:async()=>{rows++;return dataRows;},startRun:async(id,input)=>{calls.push(input);throw new Error('请求结果未知');}}),datasetId,onBack(){},onChanged(){}});await view.flush();
  assert.match(dataText(view.tree),/尚未查询/);assert.equal(rows,0);dataButton(view.tree,'查询来源').props.onClick();await view.flush();dataButton(view.tree,'重试本次查询').props.onClick();await view.flush();
  assert.equal(calls[0].kind,'query');assert.equal(calls[0].requestId,calls[1].requestId);assert.equal(rows,0);view.unmount();
});

test('changing account or selected dataset aborts previous reads and rejects late results',async()=>{
  const deferred=deferredDataResult(),signals=[];const old=integration({getDataset:(id,signal)=>{signals.push(signal);return deferred.promise;}}),fresh=integration({getDataset:async()=>({...datasetDetail,dataset:{...dataset,name:'新账号数据'}})});
  const view=driver.mount(driver.DataDatasetPanel,{service:old,datasetId,onBack(){},onChanged(){}});await view.flush();view.render({service:fresh,datasetId,onBack(){},onChanged(){}});await view.flush();
  assert.equal(signals[0].aborted,true);deferred.resolve({...datasetDetail,dataset:{...dataset,name:'旧账号数据'}});await view.flush();assert.match(dataText(view.tree),/新账号数据/);assert.equal(dataText(view.tree).includes('旧账号数据'),false);view.unmount();
});

test('empty source checks remain successful and can create a dataset with an explicit nested field',async()=>{
  const calls=[],empty={...inspection,fields:[],columns:[],rows:[],sampleCount:0};
  const view=driver.mount(driver.DataDatasetCreator,{service:integration({sources:async()=>({...sourceList,items:[{...httpSource,check:null}]}),inspectSource:async()=>empty,createDataset:async input=>{calls.push(input);return datasetDetail;}}),onCreated(){},onImported(){},onClose(){}});await view.flush();dataButton(view.tree,'HTTP API').props.onClick();await view.flush();change(view,'dataset-source',sourceId);await view.flush();dataButton(view.tree,'核对来源字段').props.onClick();await view.flush();dataButton(view.tree,'添加字段').props.onClick();await view.flush();change(view,'field-name-0','金额');change(view,'field-path-0','/payment/amount');change(view,'dataset-name','空结果');await view.flush();submit(view);await view.flush();assert.equal(calls.length,1);assert.equal(calls[0].fields[0].path,'/payment/amount');assert.equal(dataText(view.tree).includes('连接失败'),false);view.unmount();
});

test('stopping a dataset does not require revalidating changed source credentials',async()=>{
  const calls=[],source={...httpSource,revision:2,check:null};
  const view=driver.mount(driver.DataDatasetCreator,{service:integration({sources:async()=>({...sourceList,items:[source]}),saveDataset:async(id,input)=>{calls.push(input);return datasetDetail;}}),detail:datasetDetail,onCreated(){},onImported(){},onClose(){}});await view.flush();change(view,'dataset-status','disabled');await view.flush();submit(view);await view.flush();assert.equal(calls.length,1);assert.equal(calls[0].status,'disabled');view.unmount();
});

test('successful copy versions are pinned for row reads while cancellation and resume use current CAS',async()=>{
  const calls=[],pending={...run,status:'running',revision:2},success={...run,id:'44444444-4444-4444-8444-444444444444',status:'succeeded',complete:true,rowCount:1,pageCount:1},failed={...run,id:'55555555-5555-4555-8555-555555555555',status:'interrupted',revision:7,canResume:true};
  const detail={...datasetDetail,dataset:{...dataset,mode:'copy',currentRunId:success.id},runs:[pending,failed,success]};
  const view=driver.mount(driver.DataDatasetPanel,{service:integration({getDataset:async()=>detail,rows:async(id,input)=>{calls.push(['rows',id,input]);return{...dataRows,rows:[{row:1,values:['A','0']}],pagination:{page:1,pageSize:20,total:1,totalPages:1}};},cancelRun:async(id,input)=>{calls.push(['cancel',id,input]);return{...pending,status:'cancelled',revision:3};},resumeRun:async(id,input)=>{calls.push(['resume',id,input]);return{...failed,status:'running',revision:8};}}),datasetId,onBack(){},onChanged(){}});await view.flush();assert.equal(calls[0][2].runId,success.id);dataButton(view.tree,'取消运行').props.onClick();await view.flush();assert.deepEqual(calls.find(c=>c[0]==='cancel').slice(1),[run.id,{revision:2}]);dataButton(view.tree,'从检查点恢复').props.onClick();await view.flush();assert.deepEqual(calls.find(c=>c[0]==='resume').slice(1),[failed.id,{revision:7}]);view.unmount();
});

test('directory HTTP assets open the logical dataset and never request rows before the first live query',async()=>{
  const original=dataComponentDriver(),opened=[];let reads=0;
  const detail={...dataDetail,integration:{datasetId,sourceId,sourceName:'业务接口',mode:'live',sourceRevision:1,currentRunId:null,lastQueryRunId:null}};
  const view=original.mount(original.DataPage,{service:{...assets,get:async()=>detail,rows:async()=>{reads++;return dataRows;}},openAssetId:'asset-one',onOpenIntegration:id=>opened.push(id)});await view.flush();dataButton(view.tree,'获取与运行').props.onClick();assert.deepEqual(opened,[datasetId]);findDataElement(view.tree,e=>e.props.role==='tab'&&dataText(e)==='数据内容').props.onClick();await view.flush();assert.match(dataText(view.tree),/尚未查询/);assert.equal(reads,0);view.unmount();
});

test('an available current version remains readable after twenty newer failed attempts',async()=>{
  const older='66666666-6666-4666-8666-666666666666',read=[];
  const view=driver.mount(driver.DataDatasetPanel,{service:integration({getDataset:async()=>({...datasetDetail,dataset:{...dataset,lastQueryRunId:older},runs:Array.from({length:20},(_,i)=>({...run,id:`77777777-7777-4777-8777-${String(i).padStart(12,'0')}`,status:'failed'}))}),rows:async(id,input)=>{read.push(input);return{...dataRows,pagination:{page:1,pageSize:20,total:0,totalPages:1},rows:[]};}}),datasetId,onBack(){},onChanged(){}});await view.flush();assert.equal(read[0]?.runId,older);assert.equal(dataText(view.tree).includes('尚未查询'),false);view.unmount();
});

test('changing dataset aborts a pending run submission and late completion cannot replace the new dataset',async()=>{
  const pending=deferredDataResult(),signals=[],changed=[],other='b'.repeat(64),service=integration({getDataset:async id=>({...datasetDetail,dataset:{...dataset,id,name:id===other?'另一个数据集':'原数据集'}}),startRun:(id,input,signal)=>{signals.push(signal);return pending.promise;}});
  const view=driver.mount(driver.DataDatasetPanel,{service,datasetId,onBack(){},onChanged:()=>changed.push('changed')});await view.flush();dataButton(view.tree,'查询来源').props.onClick();await view.flush();view.render({service,datasetId:other,onBack(){},onChanged:()=>changed.push('changed')});await view.flush();assert.equal(signals[0].aborted,true);pending.resolve(run);await view.flush();assert.match(dataText(view.tree),/另一个数据集/);assert.equal(changed.length,0);view.unmount();
});

test('readonly hidden network configuration is not presented as an empty approved-origin policy',async()=>{
  const view=driver.mount(driver.DataSourceManager,{service:integration({sources:async()=>({...sourceList,canManage:false,allowedOrigins:[],credentials:[]})}),onOpenDataset(){}});await view.flush();assert.equal(dataText(view.tree).includes('尚未批准任何'),false);assert.match(dataText(view.tree),/完整数据读写权限/);view.unmount();
});

test('source detail reports a failed dataset read with an explicit retry instead of claiming none are visible',async()=>{
  let calls=0;
  const view=driver.mount(driver.DataSourceManager,{service:integration({datasets:async()=>{calls++;if(calls===1)throw new Error('数据集暂不可用');return{items:[dataset],canManage:true};}}),onOpenDataset(){}});await view.flush();
  assert.match(dataText(view.tree),/所属数据集读取失败/);assert.equal(dataText(view.tree).includes('当前没有可见的所属数据集'),false);
  dataButton(view.tree,'重试读取').props.onClick();await view.flush();
  assert.equal(dataText(view.tree).includes('所属数据集读取失败'),false);assert.match(dataText(view.tree),/接口订单 · 按需读取/);view.unmount();
});

test('data center retains the directory view across workspace switches instead of resetting it',async()=>{
  const view=driver.mount(driver.DataCenterPage,{service:assets,integration:integration()});await view.flush();
  let page=findDataElement(view.tree,e=>e.type?.name==='DataPage');assert.ok(page);
  assert.deepEqual({query:page.props.view.query,search:page.props.view.search},{query:{page:1,pageSize:25},search:''});
  page.props.onViewChange({query:{page:3,pageSize:50,search:'订单'},search:'订单'});
  dataButton(view.tree,'数据接入').props.onClick();await view.flush();
  dataButton(view.tree,'数据目录').props.onClick();await view.flush();
  page=findDataElement(view.tree,e=>e.type?.name==='DataPage');
  assert.deepEqual(page.props.view.query,{page:3,pageSize:50,search:'订单'});assert.equal(page.props.view.search,'订单');view.unmount();
});

test('dataset detail shows the contract version, policy, latest comparison and readable history count',async()=>{
 const view=driver.mount(driver.DataDatasetPanel,{service:integration({getDataset:async()=>contractDatasetDetail,rows:async()=>dataRows}),datasetId,onBack(){},onChanged(){}});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/数据契约/);assert.match(text,/v3/);assert.match(text,/增量（additive）/);assert.match(text,/兼容变更 · 1 项变更/);
 assert.match(text,/历史版本/);assert.match(text,/2 个/);assert.match(text,/新增可空列 备注（additive 策略：自动纳入）/);
 view.unmount();
});

test('a dataset without a contract states that the first save establishes version 1',async()=>{
 const view=driver.mount(driver.DataDatasetPanel,{service:integration(),datasetId,onBack(){},onChanged(){}});await view.flush();
 assert.match(dataText(view.tree),/尚未建立契约/);assert.match(dataText(view.tree),/版本 1/);
 view.unmount();
});

test('a breaking HTTP dataset save requires a reason and resubmits with explicit approval only then',async()=>{
 const calls=[],service=integration({saveDataset:async(id,input)=>{calls.push(input);if(!input.acknowledgeBreakingContract)throw Object.assign(new Error('数据契约检测到破坏性结构变更：删除列 备注'),{status:422,code:'CONTRACT_BREAKING_REQUIRES_APPROVAL'});return datasetDetail;}});
 const view=driver.mount(driver.DataDatasetCreator,{service,detail:datasetDetail,onCreated(){},onImported(){},onClose(){}});await view.flush();
 submit(view);await view.flush();
 assert.equal(calls.length,1);
 assert.equal(Object.hasOwn(calls[0],'contract'),false);assert.equal(Object.hasOwn(calls[0],'acknowledgeBreakingContract'),false);assert.equal(Object.hasOwn(calls[0],'contractApprovalReason'),false);
 assert.match(dataText(view.tree),/CONTRACT_BREAKING_REQUIRES_APPROVAL/);assert.match(dataText(view.tree),/删除列 备注/);
 assert.equal(dataButton(view.tree,'确认破坏性变更').props.disabled,true);
 findDataElement(view.tree,e=>e.props.name==='contract-approval-reason').props.onChange({target:{value:'已核对下游消费方'}});await view.flush();
 dataButton(view.tree,'确认破坏性变更').props.onClick();await view.flush();
 assert.equal(calls.length,2);assert.equal(calls[1].acknowledgeBreakingContract,true);assert.equal(calls[1].contractApprovalReason,'已核对下游消费方');
 view.unmount();
});

test('a breaking PostgreSQL dataset save uses the same explicit approval before submitting',async()=>{
 const calls=[],service=integration({saveDataset:async(id,input)=>{calls.push(input);if(!input.acknowledgeBreakingContract)throw Object.assign(new Error('数据契约检测到破坏性结构变更：删除列 note'),{status:422,code:'CONTRACT_BREAKING_REQUIRES_APPROVAL'});return pgDatasetDetail;}});
 const view=driver.mount(driver.DataPostgresDatasetCreator,{service,source:pgSource,detail:pgDatasetDetail,canManage:true,onCreated(){},onClose(){}});await view.flush();
 submit(view);await view.flush();
 assert.equal(calls.length,1);assert.match(dataText(view.tree),/CONTRACT_BREAKING_REQUIRES_APPROVAL/);
 findDataElement(view.tree,e=>e.props.name==='contract-approval-reason').props.onChange({target:{value:'上游确认删除'}});await view.flush();
 dataButton(view.tree,'确认破坏性变更').props.onClick();await view.flush();
 assert.equal(calls.length,2);assert.equal(calls[1].acknowledgeBreakingContract,true);assert.equal(calls[1].contractApprovalReason,'上游确认删除');
 view.unmount();
});

test('quality panel keeps an unassessed dataset distinct from a pass and shows issue locations after evaluation',async()=>{
  const calls=[],saved=[],updated={...unassessedQualityDetail,dataset:{...unassessedQualityDetail.dataset,revision:1,qualityCheck:qualitySummary}};
  const view=driver.mount(driver.DataQualityPanel,{service:integration({runQualityCheck:async(id,input)=>{calls.push([id,input]);return qualityCheckResult;},getDataset:async()=>updated}),detail:unassessedQualityDetail,onSaved:value=>saved.push(value)});
  await view.flush();
  assert.match(dataText(view.tree),/尚未评估/);
  assert.match(dataText(view.tree),/未评估不等于通过/);
  assert.equal(dataText(view.tree).includes('最近评估通过'),false);
  dataButton(view.tree,'运行质量评估').props.onClick();await view.flush();
  assert.deepEqual(calls,[[datasetId,{revision:0}]]);
  assert.equal(saved.length,1);assert.equal(saved[0].dataset.qualityCheck.status,'failed');
  assert.match(dataText(view.tree),/第 2 行/);
  assert.match(dataText(view.tree),/必填列为空/);
  assert.match(dataText(view.tree),/已解决 1 · 仍存在 2 · 新增 0/);
  assert.match(dataText(view.tree),/金额必填/);assert.match(dataText(view.tree),/启用/);
  view.unmount();
});

test('quality panel renders a passing evaluation without inventing issues',async()=>{
  const passed={...qualityCheckResult,status:'passed',issueCount:0,rules:[{ruleId:'rule_missing1',status:'passed',checked:4,issueCount:0,issues:[]}],comparison:undefined};
  const detail={...qualityDatasetDetail,dataset:{...qualityDatasetDetail.dataset,qualityCheck:{...qualitySummary,status:'passed',issueCount:0,failedRules:0}}};
  const view=driver.mount(driver.DataQualityPanel,{service:integration({qualityCheck:async()=>passed}),detail,onSaved(){}});
  await view.flush();
  assert.match(dataText(view.tree),/通过/);
  assert.match(dataText(view.tree),/没有定位到问题/);
  assert.equal(dataText(view.tree).includes('未通过'),false);
  view.unmount();
});

test('quality panel marks failed, truncated and stale evaluations explicitly',async()=>{
  const failed=driver.mount(driver.DataQualityPanel,{service:integration({qualityCheck:async()=>qualityCheckResult}),detail:qualityDatasetDetail,onSaved(){}});
  await failed.flush();
  assert.match(dataText(failed.tree),/未通过/);assert.match(dataText(failed.tree),/第 2 行/);assert.match(dataText(failed.tree),/值超出允许的数字范围/);
  failed.unmount();

  const truncated=driver.mount(driver.DataQualityPanel,{service:integration({qualityCheck:async()=>truncatedQualityCheck}),detail:{...qualityDatasetDetail,dataset:{...qualityDatasetDetail.dataset,qualityCheck:{...qualitySummary,issueCount:150,truncated:true}}},onSaved(){}});
  await truncated.flush();
  assert.match(dataText(truncated.tree),/问题数超过存储上限/);
  assert.match(dataText(truncated.tree),/150/);
  truncated.unmount();

  const stale=driver.mount(driver.DataQualityPanel,{service:integration({qualityCheck:async()=>qualityCheckResult}),detail:{...qualityDatasetDetail,dataset:{...qualityDatasetDetail.dataset,qualityCheck:{...qualitySummary,stale:true}}},onSaved(){}});
  await stale.flush();
  assert.match(dataText(stale.tree),/该结果已过期/);
  stale.unmount();
});

test('a quality gate refusal keeps the stable error code visible and the dataset unchanged',async()=>{
  const detail={...datasetDetail,dataset:{...dataset,mode:'copy',currentRunId:null,contract:qualityDatasetDetail.dataset.contract,contractCheck:qualityDatasetDetail.dataset.contractCheck,qualityRules,qualityPolicy:'block',qualityCheck:qualitySummary}};
  const view=driver.mount(driver.DataDatasetPanel,{service:integration({getDataset:async()=>detail,qualityCheck:async()=>qualityCheckResult,startRun:async()=>{throw Object.assign(new Error('最近一次质量评估未通过。'),{status:409,code:'QUALITY_GATE_FAILED'});}}),datasetId,onBack(){},onChanged(){}});
  await view.flush();
  dataButton(view.tree,'同步来源').props.onClick();await view.flush();
  assert.match(dataText(view.tree),/最近一次质量评估未通过/);
  assert.match(dataText(view.tree),/QUALITY_GATE_FAILED/);
  view.unmount();
});

test('the dataset editor can set the quality policy and preserves existing rules',async()=>{
  const calls=[],view=driver.mount(driver.DataDatasetCreator,{service:integration({saveDataset:async(id,input)=>{calls.push(input);return qualityDatasetDetail;},sources:async()=>sourceList}),detail:qualityDatasetDetail,onCreated(){},onImported(){},onClose(){}});
  await view.flush();
  change(view,'dataset-quality-policy','block');await view.flush();submit(view);await view.flush();
  assert.equal(calls.length,1);assert.equal(calls[0].qualityPolicy,'block');assert.equal(calls[0].qualityRules.length,2);
  view.unmount();
});

test('asset SLO panel shows a triggered breach, per-item evidence, unknown reason and history',async()=>{
  const view=driver.mount(driver.DataSloPanel,{service:integration({sloEvaluations:async()=>sloEvaluationList}),detail:sloDatasetDetail,onSaved(){}});
  await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/资产级 SLO/);assert.match(text,/未通过/);
  assert.match(text,/新鲜度/);assert.match(text,/最近成功运行距今 10 分钟/);
  assert.match(text,/最近成功运行 1 行，低于下限 2 行/);
  assert.match(text,/尚无质量评估，不能视为通过/);
  assert.match(text,/历史评估/);assert.match(text,/2 条/);
  assert.match(text,/新增失败 行数 · 已解决 无/);
  assert.match(text,new RegExp(runId));
  assert.match(text,/最近评估历史/);assert.match(text,/08:00:00 · 未评估/);
  view.unmount();
});

test('asset SLO panel keeps an unevaluated dataset distinct from a pass',async()=>{
  const detail={...sloDatasetDetail,dataset:{...sloDatasetDetail.dataset,sloEvaluation:null}};
  const view=driver.mount(driver.DataSloPanel,{service:integration({sloEvaluations:async()=>({latest:null,history:[]})}),detail,onSaved(){}});
  await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/尚未评估/);assert.match(text,/未评估不等于通过/);
  assert.equal(text.includes('最近评估通过'),false);
  assert.match(text,/运行 SLO 评估/);
  view.unmount();
});

test('asset SLO evaluation submits the current revision and refreshes detail and history',async()=>{
  const calls=[],saved=[],detail={...sloDatasetDetail,dataset:{...sloDatasetDetail.dataset,sloEvaluation:null}};
  const updated={...sloDatasetDetail,dataset:{...sloDatasetDetail.dataset,revision:1}};
  const view=driver.mount(driver.DataSloPanel,{service:integration({
    sloEvaluations:async()=>calls.length?{latest:{...sloEvaluationResult,datasetRevision:1},history:[sloEvaluationResult]}:{latest:null,history:[]},
    runSloEvaluation:async(id,input)=>{calls.push([id,input]);return sloEvaluationResult;},
    getDataset:async()=>updated,
  }),detail,onSaved:value=>saved.push(value)});
  await view.flush();
  dataButton(view.tree,'运行 SLO 评估').props.onClick();await view.flush();
  assert.deepEqual(calls,[[datasetId,{revision:0}]]);
  assert.equal(saved.length,1);assert.equal(saved[0].dataset.revision,1);
  assert.match(dataText(view.tree),/未通过/);
  view.unmount();
});

test('the dataset editor round-trips an existing SLO configuration and omits the key when absent',async()=>{
  const calls=[],withSlo={...datasetDetail,dataset:{...dataset,slo:sloConfig}};
  const view=driver.mount(driver.DataDatasetCreator,{service:integration({saveDataset:async(id,input)=>{calls.push(input);return withSlo;},sources:async()=>sourceList}),detail:withSlo,onCreated(){},onImported(){},onClose(){}});
  await view.flush();submit(view);await view.flush();
  assert.equal(calls.length,1);assert.deepEqual(calls[0].slo,sloConfig);
  view.unmount();

  const plain=[],second=driver.mount(driver.DataDatasetCreator,{service:integration({saveDataset:async(id,input)=>{plain.push(input);return datasetDetail;},sources:async()=>sourceList}),detail:datasetDetail,onCreated(){},onImported(){},onClose(){}});
  await second.flush();submit(second);await second.flush();
  assert.equal(plain.length,1);assert.equal(Object.hasOwn(plain[0],'slo'),false);
  second.unmount();
});

test('the SLO editor toggles metrics and reports invalid thresholds instead of silently dropping them',async()=>{
  const drafts=[],onChange=value=>drafts.push(value);
  const view=driver.mount(driver.DataSloEditor,{draft:driver.emptySloDraft(),onChange});
  assert.match(dataText(view.tree),/资产级 SLO/);
  findDataElement(view.tree,e=>e.props.name==='slo-freshness-enabled').props.onChange({target:{checked:true}});
  assert.equal(drafts[0].freshness,true);
  view.render({draft:drafts[0],onChange});
  change(view,'slo-max-age','30');
  assert.equal(drafts[1].maxAgeMinutes,'30');
  assert.deepEqual(driver.buildSloConfig(drafts[1]),{freshness:{maxAgeMinutes:30}});
  assert.deepEqual(driver.buildSloConfig(driver.sloDraftFromConfig(sloConfig)),sloConfig);
  assert.equal(driver.buildSloConfig(driver.emptySloDraft()),undefined);
  assert.match(String(driver.buildSloConfig({...drafts[1],maxAgeMinutes:'0'})),/1 至 525600/);
  assert.match(String(driver.buildSloConfig({...drafts[1],maxAgeMinutes:''})),/非负整数/);
  view.unmount();
});

test('saving quality rules preserves an existing asset SLO configuration',async()=>{
  const calls=[],detail={...qualityDatasetDetail,dataset:{...qualityDatasetDetail.dataset,slo:sloConfig}};
  const view=driver.mount(driver.DataQualityPanel,{service:integration({qualityCheck:async()=>qualityCheckResult,saveDataset:async(id,input)=>{calls.push(input);return detail}}),detail,onSaved(){}});
  await view.flush();
  dataButton(view.tree,'停用').props.onClick();await view.flush();
  assert.equal(calls.length,1);assert.deepEqual(calls[0].slo,sloConfig);
  view.unmount();
});

test('source editor declares only fixed-path GET/POST operations and rejects query-string paths',async()=>{
  const calls=[];
  const view=driver.mount(driver.DataSourceEditor,{service:integration({saveSource:async(id,input)=>{calls.push(input);return {...httpSource,...input,revision:2,check:null};}}),source:httpSource,options:sourceList,onSaved(){},onClose(){}});
  await view.flush();
  dataButton(view.tree,'添加操作').props.onClick();await view.flush();
  change(view,'operation-name-0','查询库存');change(view,'operation-path-0','/inventory?scope=all');change(view,'operation-input-0','{"sku":{"type":"string"}}');
  await view.flush();submit(view);await view.flush();
  assert.equal(calls.length,0);assert.match(dataText(view.tree),/查询串/);
  change(view,'operation-path-0','/inventory');change(view,'operation-method-0','POST');change(view,'operation-idempotency-0','none');
  await view.flush();submit(view);await view.flush();
  assert.equal(calls.length,1);
  assert.equal(calls[0].operations.length,1);
  assert.equal(calls[0].operations[0].method,'POST');assert.equal(calls[0].operations[0].path,'/inventory');assert.equal(calls[0].operations[0].idempotency,'none');
  assert.deepEqual(calls[0].operations[0].input,{sku:{type:'string'}});
  assert.equal(Object.hasOwn(calls[0].operations[0],'url'),false);
  view.unmount();
});

test('source operations invoke with typed flat input and display the frozen receipt',async()=>{
  const calls=[];
  const view=driver.mount(driver.DataSourceOperations,{service:integration({invokeSourceOperation:async(id,operationId,input)=>{calls.push({id,operationId,input});return operationInvokeResult;},sourceOperationReceipts:async()=>operationReceiptList,sourceOperationReceipt:async()=>operationReceipt,reconcileSourceOperation:async()=>operationReconcileResult}),source:operationSource,canManage:true,onClose(){},onChanged(){}});
  await view.flush();
  change(view,'operation-input-sku','A1');await view.flush();
  dataButton(view.tree,'调用操作').props.onClick();await view.flush();
  assert.equal(calls.length,1);assert.equal(calls[0].id,sourceId);assert.equal(calls[0].operationId,sourceOperation.id);
  assert.equal(calls[0].input.revision,1);assert.deepEqual(calls[0].input.input,{sku:'A1'});assert.match(calls[0].input.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const text=dataText(view.tree);assert.match(text,/成功/);assert.match(text,/DATA_OPERATION_SUCCEEDED/);assert.match(text,/ok/);assert.match(text,/requestId/);
  view.unmount();
});

test('unknown source-operation results stay explicit and reconciliation never re-invokes the write',async()=>{
  const invokes=[],reconciles=[];
  const view=driver.mount(driver.DataSourceOperations,{service:integration({invokeSourceOperation:async(id,operationId,input)=>{invokes.push({id,operationId,input});return{...operationInvokeResult,receipt:{...operationUnknownReceipt,requestId:input.requestId}};},sourceOperationReceipts:async()=>({...operationReceiptList,items:[operationUnknownReceipt]}),sourceOperationReceipt:async()=>operationUnknownReceipt,reconcileSourceOperation:async(id,operationId,input)=>{reconciles.push({id,operationId,input});return operationReconcileResult;}}),source:operationSource,canManage:true,onClose(){},onChanged(){}});
  await view.flush();
  change(view,'operation-input-sku','A1');await view.flush();
  dataButton(view.tree,'调用操作').props.onClick();await view.flush();
  assert.match(dataText(view.tree),/结果未知/);assert.match(dataText(view.tree),/不会自动重试/);
  dataButton(view.tree,'核对结果').props.onClick();await view.flush();
  assert.equal(invokes.length,1);assert.equal(reconciles.length,1);assert.equal(reconciles[0].id,sourceId);assert.equal(reconciles[0].operationId,sourceOperation.id);
  assert.equal(reconciles[0].input.requestId,invokes[0].input.requestId);
  assert.match(dataText(view.tree),/未重试写操作/);
  view.unmount();
});

test('duplicate invocation keeps the same request id and reports a replayed receipt',async()=>{
  const calls=[];
  const view=driver.mount(driver.DataSourceOperations,{service:integration({invokeSourceOperation:async(id,operationId,input)=>{calls.push(input);return{...operationInvokeResult,replayed:calls.length>1};},sourceOperationReceipts:async()=>operationReceiptList,sourceOperationReceipt:async()=>operationReceipt,reconcileSourceOperation:async()=>operationReconcileResult}),source:operationSource,canManage:true,onClose(){},onChanged(){}});
  await view.flush();
  change(view,'operation-input-sku','A1');await view.flush();
  dataButton(view.tree,'调用操作').props.onClick();await view.flush();
  dataButton(view.tree,'调用操作').props.onClick();await view.flush();
  assert.equal(calls.length,2);assert.equal(calls[0].requestId,calls[1].requestId);
  assert.match(dataText(view.tree),/未重复调用上游/);
  view.unmount();
});

test('operation receipts can be read back by request id and read-only users cannot invoke',async()=>{
  const reads=[];
  const service=integration({invokeSourceOperation:async()=>operationInvokeResult,sourceOperationReceipts:async()=>operationReceiptList,sourceOperationReceipt:async(id,operationId,requestId)=>{reads.push({id,operationId,requestId});return operationReceipt;},reconcileSourceOperation:async()=>operationReconcileResult});
  const view=driver.mount(driver.DataSourceOperations,{service,source:operationSource,canManage:false,onClose(){},onChanged(){}});
  await view.flush();
  assert.equal(dataButton(view.tree,'调用操作').props.disabled,true);assert.match(dataText(view.tree),/需要完整数据读写权限/);
  change(view,'operation-readback-id',operationReceipt.requestId);await view.flush();
  dataButton(view.tree,'读回回执').props.onClick();await view.flush();
  assert.equal(reads.length,1);assert.deepEqual(reads[0],{id:sourceId,operationId:sourceOperation.id,requestId:operationReceipt.requestId});
  assert.match(dataText(view.tree),/已按 requestId 读取回执/);
  view.unmount();
});

test('partition panel lists partitions, shows empty partitions and creates a bounded backfill with a stable request id',async()=>{
  const calls=[];
  const service=integration({
    partitions:async(id,query)=>{calls.push(['partitions',id,query]);return partitionList;},
    backfills:async(id,query)=>{calls.push(['backfills',id,query]);return{items:[failedBackfill],page:1,pageSize:10,total:1};},
    createBackfill:async(id,input)=>{calls.push(['create',id,input]);return{...partitionBackfill,id:queuedBackfillId,state:'queued',requestId:input.requestId,startDate:input.startDate,endDate:input.endDate};},
    retryBackfill:async id=>{calls.push(['retry',id]);return{...failedBackfill,state:'queued'};},
    cancelBackfill:async id=>{calls.push(['cancel',id]);return{...partitionBackfill,state:'cancelled'};},
  });
  const view=driver.mount(driver.DataPartitionPanel,{service,dataset:partitionDataset,canManage:true});await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/分区与回填/);assert.match(text,/2026-11-04/);assert.match(text,/空分区（成功）/);
  assert.match(text,/最多 31 天/);
  assert.deepEqual(calls.find(call=>call[0]==='partitions').slice(1),[partitionDatasetId,{page:1,pageSize:20}]);
  dataButton(view.tree,'详情').props.onClick();await view.flush();
  assert.match(dataText(view.tree),/DATA_RUN_FAILED/);
  assert.match(dataText(view.tree),/回填详情 · 有失败分区/);
  dataButton(view.tree,'重试失败分区').props.onClick();await view.flush();
  assert.deepEqual(calls.find(call=>call[0]==='retry'),['retry',failedBackfillId]);
  change(view,'backfill-start','2026-11-10');await view.flush();change(view,'backfill-end','2026-11-13');await view.flush();
  submit(view);await view.flush();
  const create=calls.find(call=>call[0]==='create');
  assert.ok(create);assert.equal(create[1],partitionDatasetId);
  assert.equal(create[2].revision,partitionDatasetDetail.dataset.revision);
  assert.equal(create[2].startDate,'2026-11-10');assert.equal(create[2].endDate,'2026-11-13');
  assert.match(create[2].requestId,/^[0-9a-f-]{36}$/);
  assert.match(dataText(view.tree),/已提交 2 个分区的回填/);
  view.unmount();
});

test('partition panel rejects an over-31-day range locally and never submits it',async()=>{
  const calls=[];
  const service=integration({partitions:async()=>partitionList,backfills:async()=>({items:[],page:1,pageSize:10,total:0}),createBackfill:async()=>{calls.push('create');return partitionBackfill;}});
  const view=driver.mount(driver.DataPartitionPanel,{service,dataset:partitionDataset,canManage:true});await view.flush();
  change(view,'backfill-start','2026-11-01');await view.flush();change(view,'backfill-end','2026-12-05');await view.flush();
  submit(view);await view.flush();
  assert.equal(calls.length,0);assert.match(dataText(view.tree),/最多覆盖 31 天/);
  view.unmount();
});

test('a queued backfill can be cancelled and a partition read error is shown without fabricating rows',async()=>{
  const calls=[];
  const service=integration({
    partitions:async()=>{throw Object.assign(new Error('分区读取失败'),{status:409,code:'PARTITION_RUN_REQUIRED'});},
    backfills:async()=>({items:[queuedBackfill],page:1,pageSize:10,total:1}),
    cancelBackfill:async id=>{calls.push(['cancel',id]);return{...queuedBackfill,state:'cancelled'};},
  });
  const view=driver.mount(driver.DataPartitionPanel,{service,dataset:partitionDataset,canManage:true});await view.flush();
  assert.match(dataText(view.tree),/分区读取失败/);
  dataButton(view.tree,'取消').props.onClick();await view.flush();
  assert.deepEqual(calls,[['cancel',queuedBackfillId]]);
  assert.match(dataText(view.tree),/已取消待执行分区/);
  view.unmount();
});

test('an unconfigured dataset keeps the previous behaviour and offers no backfill controls',async()=>{
  let partitionReads=0;
  const service=integration({partitions:async()=>{partitionReads++;return partitionList;},backfills:async()=>({items:[],page:1,pageSize:10,total:0})});
  const view=driver.mount(driver.DataPartitionPanel,{service,dataset,canManage:true});await view.flush();
  assert.match(dataText(view.tree),/此数据集未配置分区/);
  assert.equal(partitionReads,0,'no partition API is called for a non-partitioned dataset');
  assert.equal(dataText(view.tree).includes('创建回填'),false);
  view.unmount();
});

test('run history labels the partition key of a partitioned run',async()=>{
  const service=integration({getDataset:async()=>partitionDatasetDetail,rows:async()=>dataRows,partitions:async()=>partitionList,backfills:async()=>({items:[],page:1,pageSize:10,total:0})});
  const view=driver.mount(driver.DataDatasetPanel,{service,datasetId:partitionDatasetId,onBack(){},onChanged(){}});await view.flush();
  assert.match(dataText(view.tree),/分区 2026-11-04/);
  assert.ok(partitionRun.partitionKey);
  view.unmount();
});
