import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataButton,dataText} from './semantic-component-driver.mjs';

const d=semanticComponentDriver();
const slot='2026-11-05T00:00:00.000Z',datasetId='a'.repeat(64),requestId='55555555-5555-4555-8555-555555555555';
const dispatch={datasetId,datasetName:'定时副本',slot,requestId,state:'failed',attempt:1,maxAttempts:3,runId:null,errorCode:'DATA_SOURCE_CHECK_REQUIRED',nextAttemptAt:slot,createdAt:slot,updatedAt:slot};
const mapping={runs:async()=>({items:[],page:1,pageSize:20,total:0})};
function integration(workerEnabled,items){
 const calls=[];
 return {calls,service:{
  datasets:async()=>({items:[]}),
  runs:async()=>({items:[],page:1,pageSize:20,total:0}),
  schedules:async()=>({now:slot,items:[]}),
  scheduleDispatches:async query=>({items,page:query.page,pageSize:query.pageSize,total:items.length,worker:{enabled:workerEnabled,intervalMs:15000,concurrency:2,maxAttempts:3}}),
  cancelScheduleDispatch:async(id,input)=>{calls.push(['cancel',id,input]);return {cancelled:1,skipped:0,items:[{...dispatch,state:'cancelled'}]};},
  retryScheduleDispatch:async input=>{calls.push(['retry',input]);return {...dispatch,state:'pending',attempt:0,errorCode:null};}
 }};
}

test('run center lists dispatch attempts and sends explicit cancel/retry payloads',async()=>{
 const {service,calls}=integration(false,[dispatch]);
 const view=d.mount(d.MappingRunPanel,{service:mapping,mode:'runs',integration:service});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/调度执行/);assert.match(text,/定时副本/);assert.match(text,/内置调度执行器未启用/);
 assert.match(text,/下次重试/);assert.match(text,/DATA_SOURCE_CHECK_REQUIRED/);assert.match(text,/尝试 1 \/ 3/);
 dataButton(view.tree,'取消').props.onClick();await view.flush();
 assert.deepEqual(calls[0],['cancel',datasetId,{slot,requestId}]);
 dataButton(view.tree,'重新排队').props.onClick();await view.flush();
 assert.deepEqual(calls[1],['retry',{datasetId,slot}]);
 view.unmount();
});

test('a disabled worker is explicit while an enabled empty worker explains the empty state',async()=>{
 const disabled=integration(false,[]),first=d.mount(d.MappingRunPanel,{service:mapping,mode:'runs',integration:disabled.service});await first.flush();
 assert.match(dataText(first.tree),/内置调度执行器未启用（scheduler\.enabled=false）/);
 assert.match(dataText(first.tree),/还没有调度执行记录/);
 first.unmount();
 const enabled=integration(true,[]),second=d.mount(d.MappingRunPanel,{service:mapping,mode:'runs',integration:enabled.service});await second.flush();
 assert.doesNotMatch(dataText(second.tree),/内置调度执行器未启用/);
 assert.match(dataText(second.tree),/内置 worker 已启用/);
 assert.match(dataText(second.tree),/还没有调度执行记录/);
 second.unmount();
});

test('a running dispatch is not cancellable, keeps its run link and a refusal message stays visible',async()=>{
 const running={...dispatch,state:'running',attempt:1,runId:'66666666-6666-4666-8666-666666666666',nextAttemptAt:slot},opened=[];
 const {service}=integration(true,[running]);
 const view=d.mount(d.MappingRunPanel,{service:mapping,mode:'runs',integration:service,onOpenDataset:id=>opened.push(id)});await view.flush();
 assert.equal(dataButton(view.tree,'取消'),null,'a running dispatch is not cancellable');
 assert.equal(dataButton(view.tree,'重新排队'),null,'only failed dispatches can be requeued');
 dataButton(view.tree,'查看运行').props.onClick();assert.deepEqual(opened,[datasetId]);
 view.unmount();
 const pending={...dispatch,state:'pending',attempt:0,errorCode:null};
 const refused=integration(true,[pending]);refused.service.cancelScheduleDispatch=async()=>{throw Object.assign(new Error('此调度执行当前不能取消：运行中无法保证中止。'),{status:409,code:'SCHEDULE_DISPATCH_NOT_CANCELLABLE'});};
 const second=d.mount(d.MappingRunPanel,{service:mapping,mode:'runs',integration:refused.service});await second.flush();
 dataButton(second.tree,'取消').props.onClick();await second.flush();
 assert.match(dataText(second.tree),/运行中无法保证中止/);
 second.unmount();
});
