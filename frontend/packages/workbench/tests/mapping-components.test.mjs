import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';
import {context,run,outcome,mappingId,plan,sourceRunId} from './mapping-fixture.mjs';
const d=semanticComponentDriver(),runButton=(tree,id)=>findDataElement(tree,e=>e.type==='button'&&(dataText(e).includes(id)||e.props.title===id)),change=(v,name,value)=>{const e=findDataElement(v.tree,e=>e.props.name===name);assert.ok(e,name);e.props.onChange({target:{value}});},toggle=(v,name,checked)=>{const e=findDataElement(v.tree,e=>e.props.name===name);assert.ok(e,name);e.props.onChange({target:{value:'',checked}});};
const service=(extra={})=>({context:async()=>context,runs:async()=>({items:[run],page:1,pageSize:20,total:1}),check:async input=>({...run,id:input.requestId,operationId:'mapping-'+input.requestId,plan:input.plan}),run:async()=>run,apply:async()=>outcome,reconcile:async()=>outcome,...extra});
test('mapping wizard requires explicit source, published type, key and typed fields before persisted preflight, never auto-applies',async()=>{
 const checks=[];let applies=0;const v=d.mount(d.DataMappingPanel,{service:service({check:async input=>{checks.push(input);return{...run,id:input.requestId,operationId:'mapping-'+input.requestId,plan:input.plan};},apply:async()=>{applies++;return outcome;}})});await v.flush();assert.match(dataText(v.tree),/产品副本/);dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();assert.match(dataText(v.tree),/supply/);dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();assert.equal(dataButton(v.tree,'保存并预检').props.disabled,true);change(v,'mapping-identity','key');await v.flush();change(v,'mapping-property-name','name');await v.flush();assert.equal(dataButton(v.tree,'保存并预检').props.disabled,false);dataButton(v.tree,'保存并预检').props.onClick();await v.flush();assert.equal(checks.length,1);assert.deepEqual(checks[0].plan,plan);assert.equal(applies,0);assert.ok(findDataElement(v.tree,e=>e.type===d.MappingRunDetails));v.unmount();
});
test('mapping run preserves confirmed or unknown outcome when PG metadata lags and reconciles only explicitly',async()=>{
 for(const result of [outcome,{state:'unknown',operationId:run.operationId,reconciliationRequired:true}]){let applied=0,reconciled=0;const v=d.mount(d.MappingRunDetails,{service:service({apply:async()=>{applied++;return result;},reconcile:async()=>{reconciled++;return outcome;}}),run});await v.flush();assert.match(dataText(v.tree),/创建 2/);dataButton(v.tree,'确认物化对象').props.onClick();await v.flush();assert.equal(applied,1);assert.equal(reconciled,0);assert.equal(dataButton(v.tree,'确认物化对象'),null);assert.match(dataText(v.tree),result.state==='committed'?/已确认提交/:/结果未知/);dataButton(v.tree,'重新读取运行').props.onClick();await v.flush();assert.equal(dataButton(v.tree,'确认物化对象'),null);dataButton(v.tree,'核对物化回执').props.onClick();await v.flush();assert.equal(reconciled,1);assert.match(dataText(v.tree),/已确认提交/);v.unmount();}
});
test('blocked governance rechecks use current new snapshot and preserve previous run linkage',async()=>{
 const old={...run,status:'blocked',summary:{...run.summary,validRows:1,issueCount:1,createCount:1},issues:[{row:2,code:'INVALID_NUMBER',field:'name',message:'字段转换失败'}]},newId='44444444-4444-4444-8444-444444444444';let input;
 const v=d.mount(d.DataMappingPanel,{service:service({context:async()=>({...context,sources:[{...context.sources[0],runId:newId}]}),check:async value=>{input=value;return{...run,id:value.requestId,operationId:'mapping-'+value.requestId,plan:value.plan,comparison:{previousRunId:old.id,resolved:1,remaining:0,unmatched:0}};}}),previousRun:old});await v.flush();assert.match(dataText(v.tree),/复检/);assert.match(dataText(v.tree),new RegExp(newId));dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();assert.equal(input.plan.sourceRunId,newId);assert.equal(input.previousRunId,mappingId);assert.notEqual(input.plan.sourceRunId,sourceRunId);v.unmount();
});
test('mapping context/check/outcome from a replaced service or account are hidden and aborted immediately',async()=>{
 let release,signal;const old=service({check:async(_input,s)=>{signal=s;return new Promise(r=>{release=r;});}}),v=d.mount(d.DataMappingPanel,{service:old,identityKey:'a'});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();change(v,'mapping-identity','key');await v.flush();change(v,'mapping-property-name','name');await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();v.render({service:service({context:async()=>({...context,sources:[]})}),identityKey:'b'});assert.equal(signal.aborted,true);assert.equal(dataText(v.tree).includes('产品副本'),false);release(run);await v.flush();assert.equal(findDataElement(v.tree,e=>e.type===d.MappingRunDetails),null);v.unmount();
 let finish,outcomeSignal;const a=service({apply:async(_id,_input,s)=>{outcomeSignal=s;return new Promise(r=>{finish=r;});}}),detail=d.mount(d.MappingRunDetails,{service:a,run,identityKey:'a'});dataButton(detail.tree,'确认物化对象').props.onClick();await detail.flush();detail.render({service:service(),run:{...run,canAct:false},identityKey:'b'});assert.equal(outcomeSignal.aborted,true);finish(outcome);await detail.flush();assert.equal(dataText(detail.tree).includes('已确认提交'),false);assert.equal(dataButton(detail.tree,'确认物化对象')?.props.disabled,true);detail.unmount();
});
test('data center exposes six task entries and binds mapping to association, issues and runs',async()=>{
 const s=service(),v=d.mount(d.DataCenterPage,{service:{},integration:{},mapping:s});for(const name of ['数据目录','数据接入','业务对象','待处理','运行记录','数据服务'])assert.ok(dataButton(v.tree,name),name);
 dataButton(v.tree,'数据接入').props.onClick();await v.flush();assert.ok(findDataElement(v.tree,e=>e.type?.name==='DataSourceManager'));
 dataButton(v.tree,'数据目录').props.onClick();await v.flush();const page=findDataElement(v.tree,e=>e.type?.name==='DataPage');assert.equal(typeof page.props.onOpenMapping,'function');page.props.onOpenMapping();await v.flush();assert.ok(findDataElement(v.tree,e=>e.type===d.DataMappingPanel));
 dataButton(v.tree,'待处理').props.onClick();await v.flush();assert.ok(findDataElement(v.tree,e=>e.type===d.MappingRunPanel&&e.props.mode==='governance'));
 dataButton(v.tree,'运行记录').props.onClick();await v.flush();assert.ok(findDataElement(v.tree,e=>e.type===d.MappingRunPanel&&e.props.mode==='runs'));
 assert.ok(dataButton(v.tree,'添加数据'));v.unmount();
});test('source-owned latest and historical objects display their actual immutable provenance',async()=>{
 const item={objectId:'source-object',typeId:'product',model:plan.model,revision:2,values:{name:'来源产品'},source:{kind:'http-snapshot',datasetId:plan.datasetId,sourceId:run.source.sourceId,runId:sourceRunId,row:2,inputDigest:'b'.repeat(64),mappingRunId:mappingId,planDigest:'c'.repeat(64)}},s={status:async()=>({engine:'neo4j',state:'ready'}),catalog:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'a',models:[{model:plan.model,active:true,objectTypes:[],relationTypes:[]}]}),objects:async()=>({items:[item],model:plan.model,dataRevision:'1',authorizationRevision:'a',pagination:{page:1,pageSize:20,total:1,totalPages:1}}),object:async(_id,revision)=>({...item,revision:revision??2,source:{...item.source,runId:revision===1?'44444444-4444-4444-8444-444444444444':sourceRunId}})};
 const v=d.mount(d.SemanticDataExplorer,{service:s});await v.flush();runButton(v.tree,'source-object').props.onClick();await v.flush();assert.match(dataText(v.tree),/来源物化/);assert.match(dataText(v.tree),new RegExp(sourceRunId));change(v,'semantic-revision','1');await v.flush();findDataElement(v.tree,e=>e.type==='form'&&e.props['aria-label']==='读取历史修订').props.onSubmit({preventDefault(){}});await v.flush();assert.match(dataText(v.tree),/44444444-4444-4444-8444-444444444444/);v.unmount();
});
test('mapping governance renders persisted issues/truncation/comparison and current management failures visibly',async()=>{
 const blocked={...run,status:'blocked',summary:{totalRows:201,validRows:0,issueCount:201,createCount:0,updateCount:0},issues:Array.from({length:200},(_,i)=>({row:i+1,code:'INVALID_NUMBER',field:'price',message:'字段转换失败'})),issuesTruncated:true,comparison:{previousRunId:'44444444-4444-4444-8444-444444444444',resolved:1,remaining:201,unmatched:2}};
 const v=d.mount(d.MappingRunDetails,{service:service(),run:blocked,onRecheck(){}});assert.match(dataText(v.tree),/当前仅展示前 200 条/);assert.match(dataText(v.tree),/未匹配 2/);assert.equal(dataButton(v.tree,'确认物化对象'),null);assert.ok(dataButton(v.tree,'选择新快照复检'));v.unmount();
 const failure=d.mount(d.DataMappingPanel,{service:service({context:async()=>{throw Object.assign(Error('完整管理权限已撤销'),{status:403,code:'PERMISSION_DENIED'});}})});await failure.flush();assert.match(dataText(failure.tree),/403.*PERMISSION_DENIED/);assert.equal(dataButton(failure.tree,'保存并预检'),null);failure.unmount();
});
test('a confirmed commit cannot be downgraded by a later uncertain reconciliation transport',async()=>{
 const committed={...run,status:'committed',outcome},v=d.mount(d.MappingRunDetails,{service:service({run:async()=>run,reconcile:async()=>({state:'unknown',operationId:run.operationId,reconciliationRequired:true})}),run:committed});dataButton(v.tree,'核对物化回执').props.onClick();await v.flush();assert.match(dataText(v.tree),/已确认提交/);assert.equal(dataText(v.tree).includes('结果未知'),false);v.unmount();
});
test('governance lists actual problem runs and run center opens actual HTTP dataset history',async()=>{
 const blocked={...run,id:'44444444-4444-4444-8444-444444444444',status:'blocked',summary:{...run.summary,issueCount:1,validRows:1},issues:[{row:2,code:'INVALID_NUMBER',message:'字段转换失败'}]},s=service({runs:async()=>({items:[run,blocked],page:1,pageSize:20,total:2})});
 const governance=d.mount(d.MappingRunPanel,{service:s,mode:'governance'});await governance.flush();assert.equal(runButton(governance.tree,run.id),null);assert.ok(runButton(governance.tree,blocked.id));runButton(governance.tree,blocked.id).props.onClick();await governance.flush();assert.equal(findDataElement(governance.tree,e=>e.type===d.MappingRunDetails).props.run,blocked);governance.unmount();
 const opened=[],runs=d.mount(d.MappingRunPanel,{service:s,mode:'runs',integration:{datasets:async()=>({items:[{id:plan.datasetId,name:'实际 HTTP 副本',mode:'copy'}]}),runs:async()=>({items:[{...run,id:'55555555-5555-4555-8555-555555555555',datasetId:plan.datasetId,datasetName:'实际 HTTP 副本',kind:'sync',status:'succeeded',rowCount:2,startedAt:'2026-10-25T00:00:00.000Z'}],page:1,pageSize:20,total:1})},onOpenDataset:id=>opened.push(id)});await runs.flush();assert.ok(runButton(runs.tree,run.id));dataButton(runs.tree,'打开数据集').props.onClick();assert.deepEqual(opened,[plan.datasetId]);runs.unmount();
});

test('governance pages its filtered problems and never hides a bounded scan behind a false total',async()=>{
 const runs=Array.from({length:45},(_,index)=>({...run,id:'55555555-5555-4555-8555-'+String(index).padStart(12,'0'),summary:{...run.summary,issueCount:index<25?1:0}}));
 const s=service({runs:async query=>{const start=(query.page-1)*query.pageSize;return{items:runs.slice(start,start+query.pageSize),page:query.page,pageSize:query.pageSize,total:runs.length};}});
 const view=d.mount(d.MappingRunPanel,{service:s,mode:'governance'});await view.flush();
 assert.match(dataText(view.tree),/第 1 \/ 2 页 · 共 25 项/);assert.ok(runButton(view.tree,runs[0].id));assert.equal(runButton(view.tree,runs[24].id),null);
 dataButton(view.tree,'下一页').props.onClick();await view.flush();
 assert.match(dataText(view.tree),/第 2 \/ 2 页/);assert.ok(runButton(view.tree,runs[24].id));assert.equal(runButton(view.tree,runs[0].id),null);view.unmount();
});
test('governance states when its bounded scan stops before the actual run total',async()=>{
 const total=5000,s=service({runs:async query=>{const start=(query.page-1)*query.pageSize;return{items:Array.from({length:Math.max(0,Math.min(query.pageSize,total-start))},(_,index)=>({...run,id:'66666666-6666-4666-8666-'+String(start+index).padStart(12,'0')})),page:query.page,pageSize:query.pageSize,total};}});
 const view=d.mount(d.MappingRunPanel,{service:s,mode:'governance'});await view.flush();
 assert.match(dataText(view.tree),/已扫描前 1,000 \/ 共 5,000 次运行/);assert.match(dataText(view.tree),/本页没有问题或复检/);view.unmount();
});

test('recheck binds the previous model identity across reordered current targets and uses its new active version',async()=>{
 const other={...context.targets[0],model:{...plan.model,modelId:'other-model'}},updated={...context.targets[0],model:{...plan.model,version:'2',digest:'c'.repeat(64)}};let reverse=false,input;
 const v=d.mount(d.DataMappingPanel,{previousRun:run,service:service({context:async()=>({...context,sources:[{...context.sources[0],runId:'44444444-4444-4444-8444-444444444444'}],targets:reverse?[updated,other]:[other,updated]}),check:async value=>{input=value;return{...run,plan:value.plan};}})});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();
 const selected=()=>findDataElement(v.tree,e=>e.props.name==='mapping-model').props.value;assert.equal(selected(),plan.model.modelId);reverse=true;dataButton(v.tree,'刷新映射依据').props.onClick();await v.flush();assert.equal(selected(),plan.model.modelId);dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();assert.deepEqual(input.plan.model,updated.model);assert.equal(input.previousRunId,run.id);v.unmount();
});

test('unavailable recheck model or type never silently selects another target and requires a new mapping',async()=>{
 for(const targets of [[{...context.targets[0],model:{...plan.model,modelId:'other-model'}}],[{...context.targets[0],objectTypes:[{...context.targets[0].objectTypes[0],id:'other-type'}]}]]){
  let checks=0;const v=d.mount(d.DataMappingPanel,{previousRun:run,service:service({context:async()=>({...context,sources:[{...context.sources[0],runId:'44444444-4444-4444-8444-444444444444'}],targets}),check:async value=>{checks++;return{...run,plan:value.plan};}})});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();assert.match(dataText(v.tree),/原本体版本或对象类型当前不可用/);assert.equal(dataButton(v.tree,'下一步：字段转换').props.disabled,true);assert.equal(checks,0);assert.ok(dataButton(v.tree,'开始独立映射'));v.unmount();
 }
});

test('pending preflight is aborted on back navigation and source change; its late run never replaces the new draft',async()=>{
 const other={...context.sources[0],datasetId:'e'.repeat(64),datasetName:'另一副本'},checks=[];let resolveOld,oldSignal;
 const v=d.mount(d.DataMappingPanel,{service:service({context:async()=>({...context,sources:[context.sources[0],other]}),check:async(value,signal)=>{checks.push(value);if(checks.length===1){oldSignal=signal;return new Promise(resolve=>{resolveOld=resolve;});}return{...run,id:value.requestId,operationId:'mapping-'+value.requestId,plan:value.plan};}})});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();change(v,'mapping-identity','key');await v.flush();change(v,'mapping-property-name','name');await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();
 dataButton(v.tree,'上一步').props.onClick();await v.flush();dataButton(v.tree,'上一步').props.onClick();await v.flush();change(v,'mapping-source',other.datasetId);await v.flush();assert.equal(oldSignal.aborted,true);resolveOld({...run,id:checks[0].requestId,operationId:'mapping-'+checks[0].requestId,plan:checks[0].plan});await v.flush();assert.equal(findDataElement(v.tree,e=>e.type===d.MappingRunDetails),null);assert.equal(findDataElement(v.tree,e=>e.props.name==='mapping-source').props.value,other.datasetId);
 dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();const detail=findDataElement(v.tree,e=>e.type===d.MappingRunDetails);assert.equal(detail.props.run.plan.datasetId,other.datasetId);assert.notEqual(checks[0].requestId,checks[1].requestId);v.unmount();
});

test('an explicit model selection survives context reorder and unavailable original targets can start a separate mapping',async()=>{
 let reverse=false,input;const other={...context.targets[0],model:{...plan.model,modelId:'other-model'}},s=service({context:async()=>({...context,targets:reverse?[other,context.targets[0]]:[context.targets[0],other]}),check:async value=>{input=value;return{...run,plan:value.plan};}});
 const v=d.mount(d.DataMappingPanel,{service:s});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();change(v,'mapping-model','other-model');await v.flush();reverse=true;dataButton(v.tree,'刷新映射依据').props.onClick();await v.flush();assert.equal(findDataElement(v.tree,e=>e.props.name==='mapping-model').props.value,'other-model');v.unmount();
 const fresh=d.mount(d.DataMappingPanel,{previousRun:run,service:service({context:async()=>({...context,targets:[other]}),check:async value=>{input=value;return{...run,plan:value.plan};}})});await fresh.flush();dataButton(fresh.tree,'下一步：已发布类型').props.onClick();await fresh.flush();dataButton(fresh.tree,'开始独立映射').props.onClick();await fresh.flush();assert.equal(dataText(fresh.tree).includes('复检依据'),false);dataButton(fresh.tree,'下一步：已发布类型').props.onClick();await fresh.flush();dataButton(fresh.tree,'下一步：字段转换').props.onClick();await fresh.flush();change(fresh,'mapping-identity','key');await fresh.flush();change(fresh,'mapping-property-name','name');await fresh.flush();dataButton(fresh.tree,'保存并预检').props.onClick();await fresh.flush();assert.equal(input.plan.model.modelId,'other-model');assert.equal(input.previousRunId,undefined);fresh.unmount();
});

test('field edits and context refresh abort pending preflight and discard its late success',async()=>{
 for(const action of ['field','refresh']){
  let finish,signal;const v=d.mount(d.DataMappingPanel,{service:service({check:async(_input,s)=>{signal=s;return new Promise(resolve=>{finish=resolve;});}})});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();change(v,'mapping-identity','key');await v.flush();change(v,'mapping-property-name','name');await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();
  if(action==='field')change(v,'mapping-property-name','key');else dataButton(v.tree,'刷新映射依据').props.onClick();await v.flush();assert.equal(signal.aborted,true,action);finish(run);await v.flush();assert.equal(findDataElement(v.tree,e=>e.type===d.MappingRunDetails),null,action);assert.ok(dataButton(v.tree,'保存并预检'));v.unmount();
 }
});

test('refresh removing the original recheck model at the field step keeps the missing target explicit',async()=>{
 let available=true;const v=d.mount(d.DataMappingPanel,{previousRun:run,service:service({context:async()=>({...context,sources:[{...context.sources[0],runId:'44444444-4444-4444-8444-444444444444'}],targets:available?context.targets:[]})})});await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();available=false;dataButton(v.tree,'刷新映射依据').props.onClick();await v.flush();assert.match(dataText(v.tree),/原本体版本或对象类型当前不可用/);assert.ok(dataButton(v.tree,'开始独立映射'));assert.equal(dataButton(v.tree,'保存并预检'),null);v.unmount();
});

test('a saved file asset is offered as a mapping source and sends its frozen revision',async()=>{
 const assetId='a'.repeat(64)+'.t.'+Buffer.from('设备台账','utf8').toString('base64url'),runId='66666666-6666-4666-8666-666666666666';
 const assetSource={kind:'asset',datasetId:'b'.repeat(64),datasetName:'设备台账',sourceName:'文件上传',runId,assetId,assetRevision:2,rowCount:2,columns:[{id:'column-1',name:'设备编号'},{id:'column-2',name:'设备名称'}]};
 const ctx={...context,sources:[assetSource],targets:[{...context.targets[0],objectTypes:[{id:'product',properties:[{id:'name',kind:'string',required:true}]}]}]};
 let input;const v=d.mount(d.DataMappingPanel,{service:service({context:async()=>ctx,check:async value=>{input=value;return{...run,id:value.requestId,operationId:'mapping-'+value.requestId,plan:value.plan};}})});await v.flush();
 assert.match(dataText(v.tree),/设备台账/);dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();
 change(v,'mapping-identity','column-1');await v.flush();change(v,'mapping-property-name','column-2');await v.flush();dataButton(v.tree,'保存并预检').props.onClick();await v.flush();
 assert.equal(input.plan.assetId,assetId);assert.equal(input.plan.assetRevision,2);assert.equal(input.plan.datasetId,assetSource.datasetId);assert.equal(input.plan.sourceRunId,runId);v.unmount();
});

test('mapping identity supports an ordered composite key and echoes historical single-column plans',async()=>{
 const columns=[{id:'material',name:'物料'},{id:'warehouse',name:'仓库'},{id:'batch',name:'批次'},{id:'name',name:'名称'}];
 const ctx={...context,sources:[{...context.sources[0],columns}],targets:[{...context.targets[0],objectTypes:[{id:'product',properties:[{id:'name',kind:'string',required:true}]}]}]};
 let input;const v=d.mount(d.DataMappingPanel,{service:service({context:async()=>ctx,check:async value=>{input=value;return{...run,id:value.requestId,operationId:'mapping-'+value.requestId,plan:value.plan};}})});await v.flush();
 dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();
 change(v,'mapping-identity','material');await v.flush();change(v,'mapping-property-name','name');await v.flush();
 dataButton(v.tree,'添加身份列').props.onClick();await v.flush();change(v,'mapping-identity-1','warehouse');await v.flush();
 dataButton(v.tree,'添加身份列').props.onClick();await v.flush();change(v,'mapping-identity-2','batch');await v.flush();
 dataButton(v.tree,'保存并预检').props.onClick();await v.flush();
 assert.deepEqual(input.plan.identityColumnIds,['material','warehouse','batch']);assert.equal(Object.hasOwn(input.plan,'identityColumnId'),false);
 assert.ok(findDataElement(v.tree,element=>element.type===d.MappingRunDetails));
 const detail=d.mount(d.MappingRunDetails,{service:service(),run:{...run,plan:{...plan,identityColumnId:undefined,identityColumnIds:['material','warehouse','batch']}}});await detail.flush();
 assert.match(dataText(detail.tree),/组合主键列/);assert.match(dataText(detail.tree),/material \+ warehouse \+ batch/);detail.unmount();
 v.unmount();
 const previous={...run,plan:{...plan,identityColumnId:'material'}},echo=d.mount(d.DataMappingPanel,{service:service({context:async()=>ctx}),previousRun:previous});await echo.flush();
 dataButton(echo.tree,'下一步：已发布类型').props.onClick();await echo.flush();dataButton(echo.tree,'下一步：字段转换').props.onClick();await echo.flush();
 assert.equal(findDataElement(echo.tree,element=>element.props.name==='mapping-identity').props.value,'material');
 assert.equal(findDataElement(echo.tree,element=>element.props.name==='mapping-identity-1'),null,'a historical single-column plan must render one identity select');
 echo.unmount();
});
test('relation bindings map declared relation properties from explicit source columns',async()=>{
 const columns=[{id:'key',name:'编号'},{id:'name',name:'名称'},{id:'material',name:'物料'},{id:'material-key',name:'物料编号'},{id:'quantity',name:'单台用量'}];
 const relationTypes=[
  {id:'bom',name:'组成',properties:[{id:'quantity',kind:'number',required:true}],roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:['material'],min:1,max:1}]},
  {id:'plain',name:'普通关系',roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:['material'],min:1,max:1}]},
 ];
 const ctx={...context,sources:[{...context.sources[0],columns}],targets:[{...context.targets[0],relationTypes}]};
 let input;const v=d.mount(d.DataMappingPanel,{service:service({context:async()=>ctx,check:async value=>{input=value;return{...run,id:value.requestId,operationId:'mapping-'+value.requestId,plan:value.plan};}})});
 await v.flush();dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();
 change(v,'mapping-identity','key');await v.flush();change(v,'mapping-property-name','name');await v.flush();
 toggle(v,'mapping-relation-bom',true);await v.flush();
 assert.ok(findDataElement(v.tree,e=>e.props.name==='mapping-relation-bom-value-quantity'),'declared relation properties expose a source column');
 assert.match(dataText(v.tree),/关系属性/);assert.equal(dataButton(v.tree,'保存并预检').props.disabled,true,'a required relation value blocks preflight');
 change(v,'mapping-relation-bom-foreign-key','material');await v.flush();change(v,'mapping-relation-bom-target-identity','material-key');await v.flush();
 assert.equal(dataButton(v.tree,'保存并预检').props.disabled,true,'the required relation value is still missing');
 change(v,'mapping-relation-bom-value-quantity','quantity');await v.flush();
 assert.equal(dataButton(v.tree,'保存并预检').props.disabled,false);
 toggle(v,'mapping-relation-plain',true);await v.flush();
 assert.equal(findDataElement(v.tree,e=>String(e.props.name??'').startsWith('mapping-relation-plain-value-')),null,'a relation without properties exposes no value columns');
 toggle(v,'mapping-relation-plain',false);await v.flush();
 dataButton(v.tree,'保存并预检').props.onClick();await v.flush();
 assert.deepEqual(input.plan.relations,[{relationId:'bom',foreignKeyColumnId:'material',targetTypeId:'material',targetIdentityColumnId:'material-key',values:[{propertyId:'quantity',columnId:'quantity',conversion:'number'}]}]);
 v.unmount();
});
test('issue workbench splits open and resolved rechecks and surfaces failed source updates',async()=>{
 const resolved={...run,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',status:'committed',summary:{...run.summary,issueCount:0},comparison:{previousRunId:'44444444-4444-4444-8444-444444444444',resolved:2,remaining:0,unmatched:0}};
 const open={...run,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',status:'blocked',summary:{...run.summary,issueCount:1},comparison:{previousRunId:'44444444-4444-4444-8444-444444444444',resolved:1,remaining:1,unmatched:0}};
 const failed={...run,id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',datasetId:plan.datasetId,datasetName:'订单数据',kind:'sync',status:'failed',rowCount:0,startedAt:'2026-10-26T03:00:00.000Z',error:{code:'TIMEOUT',message:'来源响应超时'}};
 const integration={datasets:async()=>({items:[{id:plan.datasetId,name:'订单数据'}]}),runs:async query=>({items:query.status==='failed'?[failed]:[],page:1,pageSize:20,total:query.status==='failed'?1:0})};
 const view=d.mount(d.MappingRunPanel,{service:service({runs:async()=>({items:[resolved,open],page:1,pageSize:20,total:2})}),mode:'governance',integration});await view.flush();
 assert.match(dataText(view.tree),/需要处理 1/);assert.match(dataText(view.tree),/已解决 1/);assert.equal(runButton(view.tree,resolved.id),null);assert.ok(runButton(view.tree,open.id));
 assert.match(dataText(view.tree),/数据更新未完成/);assert.match(dataText(view.tree),/来源响应超时/);
 dataButton(view.tree,'已解决 1').props.onClick();await view.flush();assert.ok(runButton(view.tree,resolved.id));assert.equal(runButton(view.tree,open.id),null);
 view.unmount();
});

test('run center scopes mapping and HTTP runs by the selected dataset',async()=>{
 const calls=[],dataset={id:plan.datasetId,name:'订单数据',mode:'copy'};
 const s=service({runs:async query=>{calls.push(['mapping',query]);return{items:[],page:1,pageSize:20,total:0};}});
 const integration={datasets:async()=>({items:[dataset]}),runs:async query=>{calls.push(['http',query]);return{items:[],page:1,pageSize:20,total:0};}};
 const view=d.mount(d.MappingRunPanel,{service:s,mode:'runs',integration});await view.flush();
 change(view,'run-dataset',plan.datasetId);await view.flush();
 assert.equal(calls.filter(([kind])=>kind==='mapping').at(-1)[1].datasetId,plan.datasetId);
 assert.equal(calls.filter(([kind])=>kind==='http').at(-1)[1].datasetId,plan.datasetId);
 view.unmount();
});

test('run center lists recent saved imports and opens their asset',async()=>{
 const opened=[],asset={id:'asset-imported',datasetId:'d'.repeat(64),kind:'table',sheet:'设备台账',name:'设备台账',description:'',sourceName:'设备台账.xlsx',rowCount:12,columnCount:3,status:'active',revision:0,createdAt:'2026-10-28T00:00:00.000Z',updatedAt:null,scope:'original'};
 const view=d.mount(d.MappingRunPanel,{service:service(),mode:'runs',dataService:{list:async()=>({items:[asset],pagination:{page:1,pageSize:50,total:1,totalPages:1},summary:{datasets:1,assets:1,storedRows:12}})},onOpenAsset:id=>opened.push(id)});await view.flush();
 assert.match(dataText(view.tree),/数据导入记录/);assert.match(dataText(view.tree),/设备台账\.xlsx/);
 runButton(view.tree,'设备台账').props.onClick();assert.deepEqual(opened,['asset-imported']);view.unmount();
});

test('advanced transforms parse into the plan, stay absent when unused, and block invalid input visibly',async()=>{
 const ctx={...context,sources:[{...context.sources[0],columns:[{id:'key',name:'编号'},{id:'name',name:'名称'},{id:'amount',name:'金额'}]}],targets:[{model:plan.model,objectTypes:[{id:'product',properties:[{id:'name',kind:'string',required:true},{id:'amount',kind:'number',required:false}]}]}]};
 let input;const s=()=>service({context:async()=>ctx,check:async value=>{input=value;return{...run,id:value.requestId,operationId:'mapping-'+value.requestId,plan:value.plan};}});
 const v=d.mount(d.DataMappingPanel,{service:s()});await v.flush();
 dataButton(v.tree,'下一步：已发布类型').props.onClick();await v.flush();dataButton(v.tree,'下一步：字段转换').props.onClick();await v.flush();
 change(v,'mapping-identity','key');await v.flush();change(v,'mapping-property-name','name');await v.flush();change(v,'mapping-property-amount','amount');await v.flush();
 for(const [name,value] of [['mapping-default-name','未知'],['mapping-default-amount','0'],['mapping-lookup-amount','1=100\n2=200'],['mapping-factor-amount','0.01'],['mapping-offset-amount','1'],['mapping-unit-from-amount','分'],['mapping-unit-to-amount','元']]){change(v,name,value);await v.flush();}
 assert.equal(dataButton(v.tree,'保存并预检').props.disabled,false);dataButton(v.tree,'保存并预检').props.onClick();await v.flush();
 const field=id=>input.plan.fields.find(f=>f.propertyId===id);
 assert.deepEqual(field('name'),{propertyId:'name',columnId:'name',conversion:'string',defaultValue:'未知'});
 assert.deepEqual(field('amount'),{propertyId:'amount',columnId:'amount',conversion:'number',defaultValue:0,lookup:[{from:'1',to:'100'},{from:'2',to:'200'}],unitScale:{factor:0.01,offset:1,from:'分',to:'元'}});
 v.unmount();

 const plain=d.mount(d.DataMappingPanel,{service:s()});await plain.flush();
 dataButton(plain.tree,'下一步：已发布类型').props.onClick();await plain.flush();dataButton(plain.tree,'下一步：字段转换').props.onClick();await plain.flush();
 change(plain,'mapping-identity','key');await plain.flush();change(plain,'mapping-property-name','name');await plain.flush();change(plain,'mapping-property-amount','amount');await plain.flush();
 change(plain,'mapping-factor-amount','0');await plain.flush();
 assert.equal(dataButton(plain.tree,'保存并预检').props.disabled,true,'an invalid factor blocks submission');
 assert.match(dataText(plain.tree),/单位换算 factor 必须是有限非零数值/);
 change(plain,'mapping-factor-amount','');await plain.flush();
 assert.equal(dataButton(plain.tree,'保存并预检').props.disabled,false);
 dataButton(plain.tree,'保存并预检').props.onClick();await plain.flush();
 assert.deepEqual(field('name'),{propertyId:'name',columnId:'name',conversion:'string'},'unused transforms are omitted from the payload');
 assert.deepEqual(field('amount'),{propertyId:'amount',columnId:'amount',conversion:'number'});
 plain.unmount();
});
