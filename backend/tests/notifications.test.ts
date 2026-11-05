import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  NOTIFICATION_DETAIL_BYTES,NOTIFICATION_LIST_MAX,NOTIFICATION_TITLE_LIMIT,RUN_FAILURE_MERGE_MS,
  decodeNotificationCursor,encodeNotificationCursor,notificationDetailBytes,notificationMode,notificationQuery,
  notificationTitle,notificationView,qualityFailedDedupeKey,qualityFailureDetail,runFailedDedupeKey,
  runFailureDetail,staleDedupeKey,staleNotificationDetail,staleThresholdMinutes,utcDay,
} from '../src/data/notifications.ts';

const dataset='a'.repeat(64),run=randomUUID();

test('dedupe keys are deterministic and scoped to the dataset/version',()=>{
  assert.equal(runFailedDedupeKey(dataset,run),`run-failed:${dataset}:${run}`);
  assert.equal(qualityFailedDedupeKey(dataset,'rules-v1',3),`quality-failed:${dataset}:rules-v1:3`);
  assert.equal(staleDedupeKey(dataset,new Date('2026-11-05T23:59:59.999Z')),`dataset-stale:${dataset}:2026-11-05`);
  assert.equal(utcDay(new Date('2026-11-06T00:00:00.000Z')),'2026-11-06','the stale key is a UTC day, not local time');
  assert.notEqual(staleDedupeKey(dataset,new Date('2026-11-05T00:00:00Z')),staleDedupeKey(dataset,new Date('2026-11-06T00:00:00Z')));
});

test('only an explicit in-app setting enables notifications',()=>{
  assert.equal(notificationMode('in-app'),'in-app');
  assert.equal(notificationMode('none'),'none');
  assert.equal(notificationMode(undefined),'none','a missing setting never defaults to writing');
  assert.equal(notificationMode('email'),'none','an unsupported channel is not treated as in-app');
});

test('stale threshold prefers SLO freshness, then an enabled schedule, otherwise skips',()=>{
  assert.deepEqual(staleThresholdMinutes({slo:{freshness:{maxAgeMinutes:90}},schedule:{intervalMinutes:30,enabled:true}}),{minutes:90,source:'slo-freshness'});
  assert.deepEqual(staleThresholdMinutes({schedule:{intervalMinutes:30,enabled:true}}),{minutes:60,source:'schedule'});
  assert.equal(staleThresholdMinutes({schedule:{intervalMinutes:30,enabled:false}}),undefined,'a disabled schedule has no expectation to alarm');
  assert.equal(staleThresholdMinutes({}),undefined);
  assert.equal(staleThresholdMinutes({slo:{freshness:{maxAgeMinutes:0}}}),undefined,'a malformed bound is skipped, not guessed');
  assert.equal(staleThresholdMinutes(null),undefined);
});

test('notification titles and details are bounded and contain no source values',()=>{
  const title=notificationTitle('run-failed','x'.repeat(500));
  assert.ok(title.length<=NOTIFICATION_TITLE_LIMIT);
  assert.match(title,/^运行失败：/);
  const detail=runFailureDetail({id:run,dataset_id:dataset,kind:'sync',status:'failed',partition_key:'2026-11-05',error:{code:'DATA_SOURCE_CHECK_REQUIRED',message:'m'.repeat(1000)}}, '数据集', '2026-11-05T00:00:00.000Z');
  assert.equal(detail.failures,1);
  assert.equal(detail.runId,run);
  assert.equal(detail.datasetId,dataset);
  assert.equal(detail.partitionKey,'2026-11-05');
  assert.equal(String(detail.message).length,240,'the error message is truncated at the shared bound');
  assert.ok(notificationDetailBytes(detail)<=NOTIFICATION_DETAIL_BYTES);
  assert.deepEqual(Object.keys(detail).sort(),['code','datasetId','datasetName','failedAt','failures','message','partitionKey','runId','runKind','status'].sort());
});

test('quality and stale details keep counts and thresholds, not raw rows',()=>{
  const quality=qualityFailureDetail({datasetId:dataset,datasetName:'订单',runId:run,ruleVersion:'rules-v1',structureVersion:2,issueCount:7,truncated:true,evaluatedAt:'2026-11-05T00:00:00.000Z'});
  assert.deepEqual(quality,{datasetId:dataset,datasetName:'订单',runId:run,ruleVersion:'rules-v1',structureVersion:2,issueCount:7,truncated:true,evaluatedAt:'2026-11-05T00:00:00.000Z'});
  const stale=staleNotificationDetail({datasetId:dataset,datasetName:'订单',lastSuccessAt:'2026-11-04T00:00:00.000Z',ageMinutes:1440,thresholdMinutes:120,thresholdSource:'slo-freshness',checkedAt:'2026-11-05T00:00:00.000Z'});
  assert.equal(stale.ageMinutes,1440);assert.equal(stale.thresholdSource,'slo-freshness');
  assert.ok(!('rows' in stale)&&!('values' in stale));
});

test('the list query accepts only closed filters and a bounded cursor',()=>{
  assert.deepEqual(notificationQuery({}),{limit:20});
  assert.deepEqual(notificationQuery({limit:'5',status:'unread',kind:'run-failed'}),{limit:5,status:'unread',kind:'run-failed'});
  for(const query of [{limit:'0'},{limit:String(NOTIFICATION_LIST_MAX+1)},{status:'new'},{kind:'other'},{workspaceId:'x'},{limit:['1']}])assert.throws(()=>notificationQuery(query as Record<string,unknown>),{code:'INVALID_NOTIFICATION_REQUEST'});
  const row={workspace_id:'w',id:run,kind:'run-failed' as const,severity:'critical' as const,title:'t',detail:{},dataset_id:dataset,run_id:run,dedupe_key:'k',status:'unread' as const,created_at:'2026-11-05T00:00:00.000Z',read_at:null};
  const cursor=encodeNotificationCursor(row);
  assert.deepEqual(decodeNotificationCursor(cursor),{createdAt:'2026-11-05T00:00:00.000Z',id:run});
  assert.throws(()=>decodeNotificationCursor('not a cursor'),{code:'INVALID_NOTIFICATION_REQUEST'});
  const viewed=notificationView(row);
  assert.equal(viewed.createdAt,'2026-11-05T00:00:00.000Z');assert.equal(viewed.readAt,null);
});

test('the merge window is the documented 30 minutes',()=>{
  assert.equal(RUN_FAILURE_MERGE_MS,30*60*1000);
});
