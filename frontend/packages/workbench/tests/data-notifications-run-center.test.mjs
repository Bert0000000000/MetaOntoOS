import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';

const d=semanticComponentDriver();
const dataset='a'.repeat(64),run='22222222-2222-4222-8222-222222222222',backfill='44444444-4444-4444-8444-444444444444';
const relay={enabled:false,intervalMs:15000,maxAttempts:5,sinkConfigured:false};
const staleCheck={enabled:false,intervalMs:3600000};
const notification=(overrides={})=>({id:'55555555-5555-4555-8555-555555555555',kind:'run-failed',severity:'critical',title:'运行失败：订单',detail:{runKind:'sync',code:'DATA_HTTP_UNAVAILABLE',message:'来源不可用',failures:2,lastFailedAt:'2026-11-05T10:00:00.000Z',runId:run,datasetId:dataset},datasetId:dataset,runId:run,status:'unread',createdAt:'2026-11-05T10:00:00.000Z',readAt:null,...overrides});
const notificationList=(items=[notification()],unreadCount=items.filter(item=>item.status==='unread').length)=>({items,nextCursor:null,unreadCount,staleCheck});
const evidence={run:{id:run,datasetId:dataset,datasetName:'订单',requestId:'33333333-3333-4333-8333-333333333333',revision:3,kind:'sync',status:'succeeded',attempt:1,sourceRevision:1,datasetRevision:2,credentialVersion:null,startedAt:'2026-11-05T09:00:00.000Z',finishedAt:'2026-11-05T09:01:00.000Z',pageCount:2,rowCount:10,complete:true,error:null,canResume:false,partitionKey:'2026-11-05'},dataset:{id:dataset,name:'订单',revision:2,status:'active',mode:'copy',currentRunId:run,lastQueryRunId:null,rowCount:10,updatedAt:'2026-11-05T09:01:00.000Z'},checkpoint:{index:2,pageCount:2,rowCount:10,partitionKey:'2026-11-05',incrementalRows:null,contractResult:'COMPATIBLE',driftBlocking:false},quality:{status:'failed',evaluatedAt:'2026-11-05T09:02:00.000Z',runId:run,structureVersion:1,ruleVersion:'rules-v1',ruleCount:2,issueCount:2,truncated:false,failedRules:1,stale:false},slo:{overall:'fail',evaluatedAt:'2026-11-05T09:03:00.000Z',stale:false},events:[{id:'66666666-6666-4666-8666-666666666666',eventType:'COMPLETE',occurredAt:'2026-11-05T09:01:00.000Z',status:'delivered'}],backfillId:backfill};

function inboxService({list=notificationList(),error}={}){
  const calls=[];
  return {calls,
    notifications:async query=>{calls.push(['list',query]);if(error)throw error;return list;},
    readNotification:async id=>{calls.push(['read',id]);return notification({id,status:'read',readAt:'2026-11-05T10:01:00.000Z'});},
    readAllNotifications:async()=>{calls.push(['read-all']);return {read:1};},
    dismissNotification:async id=>{calls.push(['dismiss',id]);return notification({id,status:'dismissed',readAt:'2026-11-05T10:02:00.000Z'});},
  };
}

test('the notification inbox reports unread counts, disabled stale scan, and read/read-all/dismiss actions',async()=>{
  const service=inboxService(),view=d.mount(d.DataNotificationInbox,{service});await view.flush();
  let text=dataText(view.tree);
  assert.match(text,/通知收件箱/);assert.match(text,/未读 1/);assert.match(text,/运行失败：订单/);
  assert.match(text,/DATA_HTTP_UNAVAILABLE/);assert.match(text,/累计 2 次/);
  assert.match(text,/staleCheck\.enabled=false/);
  assert.deepEqual(service.calls[0],['list',{limit:50,status:'unread'}]);
  const read=findDataElement(view.tree,element=>element.type==='button'&&dataText(element)==='标记已读');assert.ok(read);
  read.props.onClick();await view.flush();
  assert.ok(service.calls.some(call=>call[0]==='read'&&call[1]===notification().id),'read carries the notification id');
  const all=dataButton(view.tree,'全部标记已读');assert.ok(all);all.props.onClick();await view.flush();
  assert.ok(service.calls.some(call=>call[0]==='read-all'));
  const dismiss=findDataElement(view.tree,element=>element.type==='button'&&dataText(element)==='忽略');assert.ok(dismiss);
  dismiss.props.onClick();await view.flush();
  assert.ok(service.calls.some(call=>call[0]==='dismiss'&&call[1]===notification().id),'dismiss carries the notification id');
  view.unmount();
});

test('a permission failure and an empty inbox keep explicit states',async()=>{
  const denied=inboxService({error:Object.assign(new Error('需要完整数据读取权限。'),{status:403,code:'FORBIDDEN'})});
  const first=d.mount(d.DataNotificationInbox,{service:denied});await first.flush();
  assert.match(dataText(first.tree),/没有此操作需要的数据权限/);
  first.unmount();
  const empty=inboxService({list:notificationList([],0)}),second=d.mount(d.DataNotificationInbox,{service:empty});await second.flush();
  assert.match(dataText(second.tree),/没有未读通知/);
  assert.equal(dataButton(second.tree,'全部标记已读').props.disabled,true);
  second.unmount();
  const unsupported=d.mount(d.DataNotificationInbox,{service:{}});await unsupported.flush();
  assert.match(dataText(unsupported.tree),/未提供通知收件箱接口/);
  unsupported.unmount();
});

test('the run evidence panel shows checkpoint, dataset, quality/SLO and related events read-only',async()=>{
  const calls=[],integration={runEvidence:async(id)=>{calls.push(id);return evidence;}};
  const view=d.mount(d.DataRunEvidencePanel,{service:integration,runId:run});await view.flush();
  const text=dataText(view.tree);
  assert.deepEqual(calls,[run]);
  assert.match(text,/运行证据/);assert.match(text,/订单/);assert.match(text,/已完成/);
  assert.match(text,/第 2 页/);assert.match(text,/契约 COMPATIBLE/);assert.match(text,/问题 2/);
  assert.match(text,/SLO 未通过/);assert.match(text,/回填/);assert.match(text,/完成/);
  assert.match(text,/不会重新执行或改写任何结果/);
  view.unmount();
  const failure=d.mount(d.DataRunEvidencePanel,{service:{runEvidence:async()=>{throw Object.assign(new Error('运行不存在。'),{status:404,code:'DATA_RUN_NOT_FOUND'});}},runId:run});await failure.flush();
  assert.match(dataText(failure.tree),/运行不存在/);
  failure.unmount();
  const unsupported=d.mount(d.DataRunEvidencePanel,{service:{},runId:run});await unsupported.flush();
  assert.match(dataText(unsupported.tree),/未提供运行证据接口/);
  unsupported.unmount();
});

test('the cross-dataset backfill list cancels queued partitions and retries failed ones by id',async()=>{
  const calls=[];
  const base={datasetId:dataset,requestId:'77777777-7777-4777-8777-777777777777',unit:'day',plan:['2026-11-01'],createdBy:'operator',createdAt:'2026-11-05T00:00:00.000Z',updatedAt:'2026-11-05T00:00:00.000Z'};
  const queued={...base,id:backfill,startDate:'2026-11-01',endDate:'2026-11-02',state:'queued',summary:[{key:'2026-11-01',status:'queued',attempt:0,runId:null,rowCount:null,errorCode:null}],counts:{queued:1,running:0,succeeded:0,failed:0,cancelled:0}};
  const failed={...queued,id:'88888888-8888-4888-8888-888888888888',state:'failed',summary:[{key:'2026-11-01',status:'failed',attempt:1,runId:null,rowCount:null,errorCode:'DATA_HTTP_UNAVAILABLE'}],counts:{queued:0,running:0,succeeded:0,failed:1,cancelled:0}};
  const integration={allBackfills:async query=>{calls.push(['list',query]);return {items:[queued,failed],page:1,pageSize:20,total:2};},cancelBackfill:async id=>{calls.push(['cancel',id]);return {...queued,state:'cancelled'};},retryBackfill:async id=>{calls.push(['retry',id]);return {...failed,state:'queued'};}};
  const view=d.mount(d.DataBackfillCenter,{service:integration});await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/2026-11-01 → 2026-11-02/);assert.match(text,/有失败分区/);
  const failedTitle=findDataElement(view.tree,element=>element.type==='button'&&dataText(element).includes('88888888'));assert.ok(failedTitle);
  failedTitle.props.onClick();await view.flush();
  assert.match(dataText(view.tree),/DATA_HTTP_UNAVAILABLE/);
  const cancel=findDataElement(view.tree,element=>element.type==='button'&&dataText(element)==='取消');assert.ok(cancel);
  cancel.props.onClick();await view.flush();
  assert.ok(calls.some(call=>call[0]==='cancel'&&call[1]===backfill),'cancel carries the backfill id');
  const retry=findDataElement(view.tree,element=>element.type==='button'&&dataText(element)==='重试失败分区');assert.ok(retry);
  retry.props.onClick();await view.flush();
  assert.ok(calls.some(call=>call[0]==='retry'&&call[1]===failed.id),'retry carries the failed backfill id');
  view.unmount();
  const empty=d.mount(d.DataBackfillCenter,{service:{allBackfills:async()=>({items:[],page:1,pageSize:20,total:0})}});await empty.flush();
  assert.match(dataText(empty.tree),/还没有回填请求/);
  empty.unmount();
});

test('the run list filters by status and opens the evidence detail for the selected run',async()=>{
  const runCalls=[],evidenceCalls=[];
  const mapping={runs:async()=>({items:[],page:1,pageSize:20,total:0})};
  const integration={
    datasets:async()=>({items:[],canManage:false}),
    runs:async query=>{runCalls.push(query);return {items:[{...evidence.run,error:{code:'DATA_HTTP_UNAVAILABLE',message:'来源不可用'},finishedAt:'2026-11-05T09:01:00.000Z'}],page:1,pageSize:20,total:1};},
    schedules:async()=>({now:'2026-11-05T00:00:00.000Z',items:[]}),
    scheduleDispatches:async()=>({items:[],page:1,pageSize:20,total:0,worker:{enabled:false,intervalMs:15000,concurrency:2,maxAttempts:3}}),
    events:async()=>({items:[],nextCursor:null,relay}),
    allBackfills:async()=>({items:[],page:1,pageSize:20,total:0}),
    runEvidence:async id=>{evidenceCalls.push(id);return evidence;},
  };
  const dataService={operations:async()=>({items:[],limit:20}),list:async()=>({items:[],page:1,pageSize:50,total:0}),notifications:async()=>notificationList([],0)};
  const view=d.mount(d.MappingRunPanel,{service:mapping,integration,dataService,mode:'runs'},{descendants:[d.DataRunEvidencePanel]});await view.flush();
  assert.match(dataText(view.tree),/订单/);
  assert.match(dataText(view.tree),/DATA_HTTP_UNAVAILABLE/);
  const select=findDataElement(view.tree,element=>element.props&&element.props.name==='run-status');assert.ok(select);
  select.props.onChange({target:{value:'failed'}});await view.flush();
  assert.equal(runCalls.at(-1).status,'failed','the status filter is sent to the bounded run list');
  const open=findDataElement(view.tree,element=>element.type==='button'&&dataText(element)==='查看证据');assert.ok(open);
  open.props.onClick();await view.flush();
  assert.deepEqual(evidenceCalls,[run]);
  assert.match(dataText(view.tree),/运行证据/);
  view.unmount();
});
