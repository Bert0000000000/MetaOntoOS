import {randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
import {integrationRecords as rows,type RunRow,type DatasetRow} from './integration-records.ts';
import {NOTIFICATION_DETAIL_BYTES,NOTIFICATION_MESSAGE_LIMIT,NOTIFICATION_TITLE_LIMIT,RUN_FAILURE_MERGE_MS,notificationDetailBytes,notificationMode,notificationTitle,qualityFailedDedupeKey,qualityFailureDetail,runFailedDedupeKey,runFailureDetail,staleDedupeKey,staleNotificationDetail,type NotificationMode,type NotificationWriteResult} from './notifications.ts';

/**
 * Transactional notification writers. They run inside the caller's existing business transaction
 * (run failure, quality evaluation) so a rolled-back business write leaves no notification, and a
 * committed one cannot silently lose its alert. The shared `notification` setting is read in the
 * same transaction; `none` means no row is ever inserted.
 */
export async function readNotificationMode(tx:OntologyTransaction,workspaceId:string):Promise<NotificationMode>{
 const [row]=rows<{mode:string|null}>(await tx.execute(sql`select state->'settings'->'effective'->>'notification' as mode from metaontoos_shared.workspaces where id=${workspaceId}`));
 return notificationMode(row?.mode);
}
/** Keep a builder bug from surfacing as a database check violation at write time. */
function fitDetail(detail:Record<string,unknown>):Record<string,unknown>{
 if(notificationDetailBytes(detail)<=NOTIFICATION_DETAIL_BYTES)return detail;
 const minimal={datasetId:detail.datasetId??null,runId:detail.runId??null,message:typeof detail.message==='string'?detail.message.slice(0,NOTIFICATION_MESSAGE_LIMIT):undefined,truncatedDetail:true};
 return JSON.parse(JSON.stringify(minimal)) as Record<string,unknown>;
}
async function insertOnce(tx:OntologyTransaction,workspaceId:string,input:{kind:string;severity:string;title:string;detail:Record<string,unknown>;datasetId:string|null;runId:string|null;dedupeKey:string}):Promise<NotificationWriteResult>{
 const [inserted]=rows<{id:string}>(await tx.execute(sql`
  insert into metaontoos_data.notifications(workspace_id,id,kind,severity,title,detail,dataset_id,run_id,dedupe_key,status,created_at)
  values(${workspaceId},${randomUUID()}::uuid,${input.kind},${input.severity},${input.title.slice(0,NOTIFICATION_TITLE_LIMIT)},${JSON.stringify(fitDetail(input.detail))}::jsonb,${input.datasetId},${input.runId}::uuid,${input.dedupeKey},'unread',clock_timestamp())
  on conflict (workspace_id,dedupe_key) do nothing
  returning id`));
 return inserted?{created:true,merged:false,id:inserted.id}:{created:false,merged:false,id:null};
}

/**
 * A failed run notifies once per run id. Repeated failures of the same dataset within
 * RUN_FAILURE_MERGE_MS update the existing notification (count + latest failure evidence) instead
 * of creating a second inbox item. A retried API call cannot double count because the run failure
 * transition itself is guarded by `status in ('pending','running')`.
 */
export async function writeRunFailedNotification(tx:OntologyTransaction,workspaceId:string,run:Pick<RunRow,'id'|'dataset_id'|'kind'|'status'|'partition_key'|'error'>,datasetName:string,mode:NotificationMode,at:Date=new Date()):Promise<NotificationWriteResult>{
 if(mode!=='in-app')return {created:false,merged:false,id:null};
 const dedupeKey=runFailedDedupeKey(run.dataset_id,run.id);
 const [duplicate]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_data.notifications where workspace_id=${workspaceId} and dedupe_key=${dedupeKey}`));
 if(duplicate)return {created:false,merged:false,id:duplicate.id};
 const failedAt=at.toISOString(),detail=runFailureDetail(run,datasetName,failedAt);
 const [merged]=rows<{id:string}>(await tx.execute(sql`
  update metaontoos_data.notifications
  set detail=detail||jsonb_build_object(
        'failures',coalesce((detail->>'failures')::int,0)+1,
        'lastRunId',${run.id}::text,'lastFailedAt',${failedAt}::text,
        'code',${String(detail.code??'DATA_RUN_FAILED')}::text,'message',${String(detail.message??'')}::text,
        'status',${run.status}::text),
      run_id=${run.id}::uuid,status='unread',read_at=null
  where workspace_id=${workspaceId} and kind='run-failed' and dataset_id=${run.dataset_id}
    and status<>'dismissed' and created_at>clock_timestamp()-${RUN_FAILURE_MERGE_MS}*interval '1 millisecond'
  returning id`));
 if(merged)return {created:false,merged:true,id:merged.id};
 return insertOnce(tx,workspaceId,{kind:'run-failed',severity:'critical',title:notificationTitle('run-failed',datasetName),detail,datasetId:run.dataset_id,runId:run.id,dedupeKey});
}

/**
 * A quality failure notifies once per (rules version, structure version). A later passing
 * evaluation does not delete evidence or re-arm the key; editing the rules or the structure
 * produces a new key and therefore a new notification.
 */
export async function writeQualityFailedNotification(tx:OntologyTransaction,workspaceId:string,dataset:Pick<DatasetRow,'id'|'payload'>,check:{status:'passed'|'failed';ruleVersion:string;structureVersion:number;issueCount:number;truncated:boolean;evaluatedAt:string;runId:string},mode:NotificationMode):Promise<NotificationWriteResult>{
 if(mode!=='in-app'||check.status!=='failed')return {created:false,merged:false,id:null};
 const name=typeof dataset.payload.name==='string'?dataset.payload.name:'';
 const dedupeKey=qualityFailedDedupeKey(dataset.id,check.ruleVersion,check.structureVersion);
 return insertOnce(tx,workspaceId,{kind:'quality-failed',severity:'warning',title:notificationTitle('quality-failed',name),detail:qualityFailureDetail({datasetId:dataset.id,datasetName:name,runId:check.runId,ruleVersion:check.ruleVersion,structureVersion:check.structureVersion,issueCount:check.issueCount,truncated:check.truncated,evaluatedAt:check.evaluatedAt}),datasetId:dataset.id,runId:check.runId,dedupeKey});
}

/** One stale reminder per dataset per UTC day; the unique key is the dedupe. */
export async function writeStaleNotification(tx:OntologyTransaction,workspaceId:string,input:{datasetId:string;datasetName:string;lastSuccessAt:string;ageMinutes:number;thresholdMinutes:number;thresholdSource:'slo-freshness'|'schedule'},mode:NotificationMode,at:Date):Promise<NotificationWriteResult>{
 if(mode!=='in-app')return {created:false,merged:false,id:null};
 const dedupeKey=staleDedupeKey(input.datasetId,at);
 return insertOnce(tx,workspaceId,{kind:'dataset-stale',severity:'warning',title:notificationTitle('dataset-stale',input.datasetName),detail:staleNotificationDetail({...input,checkedAt:at.toISOString()}),datasetId:input.datasetId,runId:null,dedupeKey});
}
