import {DomainError} from '../ontology/domain.ts';
import type {DataNotification,DataNotificationKind,DataNotificationQuery,DataNotificationStatus,DataNotificationSeverity} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {RunRow} from './integration-records.ts';

/**
 * Pure notification shapes, dedupe keys and bounds.
 *
 * Notifications are operator evidence, never a second copy of business facts. The payload only
 * carries identifiers, counts, timestamps and an already-bounded error message; source row values
 * and credentials are never copied into this module.
 */
export const NOTIFICATION_TITLE_LIMIT=200;
export const NOTIFICATION_MESSAGE_LIMIT=240;
export const NOTIFICATION_DETAIL_BYTES=8192;
export const NOTIFICATION_LIST_MAX=100;
/** Repeated failures of one dataset inside this window fold into one notification. */
export const RUN_FAILURE_MERGE_MS=30*60*1000;
export const NOTIFICATION_KINDS:DataNotificationKind[]=['run-failed','dataset-stale','quality-failed'];
export const NOTIFICATION_STATUSES:DataNotificationStatus[]=['unread','read','dismissed'];
const cursorPattern=/^[A-Za-z0-9_-]{1,200}$/;

function object(value:unknown):Record<string,unknown>|undefined{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;}
function positive(value:unknown,min:number,max:number):number|undefined{return Number.isSafeInteger(value)&&Number(value)>=min&&Number(value)<=max?Number(value):undefined;}
function bounded(value:string,limit:number):string{return value.length>limit?value.slice(0,limit):value;}

export type NotificationMode='in-app'|'none';
/** Only an explicit `in-app` setting creates rows; `none` (and anything malformed) stays silent. */
export function notificationMode(value:unknown):NotificationMode{return value==='in-app'?'in-app':'none';}
export function notificationsEnabled(value:unknown):boolean{return notificationMode(value)==='in-app';}

export function runFailedDedupeKey(datasetId:string,runId:string):string{return `run-failed:${datasetId}:${runId}`;}
export function qualityFailedDedupeKey(datasetId:string,rulesVersion:string,structureVersion:number):string{return `quality-failed:${datasetId}:${rulesVersion}:${structureVersion}`;}
/** UTC date, not local time: one stale reminder per dataset per UTC day. */
export function utcDay(at:Date):string{return at.toISOString().slice(0,10);}
export function staleDedupeKey(datasetId:string,at:Date):string{return `dataset-stale:${datasetId}:${utcDay(at)}`;}

/**
 * Stale threshold priority: the dataset's SLO freshness bound, otherwise twice the enabled
 * schedule interval. A dataset with neither is skipped instead of guessed.
 */
export function staleThresholdMinutes(payload:unknown):{minutes:number;source:'slo-freshness'|'schedule'}|undefined{
 const dataset=object(payload);
 if(!dataset)return undefined;
 const slo=object(dataset.slo),freshness=object(slo?.freshness),sloMinutes=positive(freshness?.maxAgeMinutes,1,525600);
 if(sloMinutes!==undefined)return {minutes:sloMinutes,source:'slo-freshness'};
 const schedule=object(dataset.schedule);
 if(!schedule||schedule.enabled===false)return undefined;
 const interval=positive(schedule.intervalMinutes,1,525600);
 if(interval===undefined)return undefined;
 return {minutes:Math.min(525600,interval*2),source:'schedule'};
}

export interface NotificationInput {
  kind:DataNotificationKind;severity:DataNotificationSeverity;title:string;
  detail:Record<string,unknown>;datasetId:string|null;runId:string|null;dedupeKey:string;
}
export interface NotificationWriteResult {created:boolean;merged:boolean;id:string|null}

export function notificationTitle(kind:DataNotificationKind,datasetName:string):string{
 const name=bounded(datasetName,150)||'数据集';
 const prefix=kind==='run-failed'?'运行失败：':kind==='quality-failed'?'质量评估未通过：':'数据已过期：';
 return bounded(prefix+name,NOTIFICATION_TITLE_LIMIT);
}

export function runFailureDetail(run:Pick<RunRow,'id'|'dataset_id'|'kind'|'status'|'partition_key'|'error'>,datasetName:string,failedAt:string):Record<string,unknown>{
 return {
  runId:run.id,datasetId:run.dataset_id,datasetName:bounded(datasetName,150),runKind:run.kind,status:run.status,
  partitionKey:run.partition_key??null,
  code:bounded(run.error?.code??'DATA_RUN_FAILED',80),
  message:bounded(run.error?.message??'运行未完成，上次可用版本保持不变。',NOTIFICATION_MESSAGE_LIMIT),
  failedAt,failures:1,
 };
}

export function qualityFailureDetail(input:{datasetId:string;datasetName:string;runId:string|null;ruleVersion:string;structureVersion:number;issueCount:number;truncated:boolean;evaluatedAt:string}):Record<string,unknown>{
 return {
  datasetId:input.datasetId,datasetName:bounded(input.datasetName,150),runId:input.runId,
  ruleVersion:input.ruleVersion,structureVersion:input.structureVersion,
  issueCount:input.issueCount,truncated:input.truncated,evaluatedAt:input.evaluatedAt,
 };
}

export function staleNotificationDetail(input:{datasetId:string;datasetName:string;lastSuccessAt:string;ageMinutes:number;thresholdMinutes:number;thresholdSource:'slo-freshness'|'schedule';checkedAt:string}):Record<string,unknown>{
 return {
  datasetId:input.datasetId,datasetName:bounded(input.datasetName,150),
  lastSuccessAt:input.lastSuccessAt,ageMinutes:input.ageMinutes,
  thresholdMinutes:input.thresholdMinutes,thresholdSource:input.thresholdSource,checkedAt:input.checkedAt,
 };
}

/** Endpoint-side query validation: closed filters, a bounded limit and an opaque cursor. */
export function notificationQuery(query:Record<string,unknown>):DataNotificationQuery{
 for(const key of Object.keys(query))if(!['limit','cursor','status','kind'].includes(key)||Array.isArray(query[key]))throw new DomainError('通知查询参数无效。',422,'INVALID_NOTIFICATION_REQUEST');
 const raw=query.limit,limit=raw===undefined?20:Number(raw);
 if(raw!==undefined&&(typeof raw!=='string'||!/^[1-9]\d*$/.test(raw)||limit>NOTIFICATION_LIST_MAX))throw new DomainError('通知查询参数无效。',422,'INVALID_NOTIFICATION_REQUEST');
 const status=query.status===undefined?undefined:String(query.status);
 const kind=query.kind===undefined?undefined:String(query.kind);
 if(status!==undefined&&!NOTIFICATION_STATUSES.includes(status as DataNotificationStatus))throw new DomainError('通知状态无效。',422,'INVALID_NOTIFICATION_REQUEST');
 if(kind!==undefined&&!NOTIFICATION_KINDS.includes(kind as DataNotificationKind))throw new DomainError('通知类型无效。',422,'INVALID_NOTIFICATION_REQUEST');
 const cursor=query.cursor===undefined?undefined:String(query.cursor);
 if(cursor!==undefined&&!cursorPattern.test(cursor))throw new DomainError('通知游标格式无效。',422,'INVALID_NOTIFICATION_REQUEST');
 return {limit,...(status?{status:status as DataNotificationStatus}:{}),...(kind?{kind:kind as DataNotificationKind}:{}),...(cursor?{cursor}:{})};
}

export interface NotificationRow {
 workspace_id:string;id:string;kind:DataNotificationKind;severity:DataNotificationSeverity;title:string;
 detail:Record<string,unknown>;dataset_id:string|null;run_id:string|null;dedupe_key:string;
 status:DataNotificationStatus;created_at:Date|string;read_at:Date|string|null;
}

const instant=(value:Date|string)=>new Date(value).toISOString();

export function notificationView(row:NotificationRow):DataNotification{
 return {id:row.id,kind:row.kind,severity:row.severity,title:row.title,detail:row.detail,datasetId:row.dataset_id,runId:row.run_id,status:row.status,createdAt:instant(row.created_at),readAt:row.read_at?instant(row.read_at):null};
}

export function encodeNotificationCursor(row:Pick<NotificationRow,'created_at'|'id'>):string{
 return Buffer.from(JSON.stringify([instant(row.created_at),row.id]),'utf8').toString('base64url');
}
export function decodeNotificationCursor(value:unknown):{createdAt:string;id:string}|undefined{
 if(value===undefined)return undefined;
 if(typeof value!=='string'||!cursorPattern.test(value))throw new DomainError('通知游标格式无效。',422,'INVALID_NOTIFICATION_REQUEST');
 try{
  const parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
  if(!Array.isArray(parsed)||parsed.length!==2||typeof parsed[0]!=='string'||!Number.isFinite(Date.parse(parsed[0]))||typeof parsed[1]!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(parsed[1]))throw Error();
  return {createdAt:new Date(Date.parse(parsed[0])).toISOString(),id:parsed[1]};
 }catch{throw new DomainError('通知游标格式无效。',422,'INVALID_NOTIFICATION_REQUEST');}
}
/** The database check is authoritative; this guard keeps a bad builder from reaching it. */
export function notificationDetailBytes(detail:Record<string,unknown>):number{return Buffer.byteLength(JSON.stringify(detail),'utf8');}
