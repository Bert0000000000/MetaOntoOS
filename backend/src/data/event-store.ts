import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import {resolveEventRelayConfig} from '../config.ts';
import type {DataEventAggregate,DataEventDetail,DataEventExport,DataEventList,DataEventQuery,DataEventStatus,DataEventType} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {IntegrationStore,type IntegrationConnection} from './integration-store.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {integrationInvalid,integrationUuid,integrationRecords as rows} from './integration-records.ts';

const eventTypes:DataEventType[]=['START','RUNNING','COMPLETE','FAIL','ABORT','DATASET'];
const eventStatuses:DataEventStatus[]=['pending','delivered','failed'];
const aggregateKinds:DataEventAggregate[]=['run','dataset','backfill'];
export const EVENT_LIST_MAX=100,EVENT_EXPORT_MAX=500,EVENT_REPLAY_MAX=3;
/** Keep the whole export below the workspace transaction's 2 MiB response ceiling. */
const EXPORT_BYTE_BUDGET=1_500_000;

export interface EventOutboxRow {
  workspace_id:string;id:string;occurred_at:Date|string;event_type:DataEventType;aggregate_kind:DataEventAggregate;aggregate_id:string;
  payload:Record<string,unknown>;status:DataEventStatus;attempts:number;replays:number;last_error:string|null;available_at:Date|string;
  claim_owner:string|null;claim_until:Date|string|null;delivered_at:Date|string|null;last_replayed_at:Date|string|null;created_at:Date|string;
}
export interface EventOutboxClaim {id:string;eventType:DataEventType;aggregateKind:DataEventAggregate;aggregateId:string;payload:Record<string,unknown>;attempt:number;replays:number}

const instant=(value:Date|string)=>new Date(value).toISOString();
const cursorPattern=/^[A-Za-z0-9_-]{1,200}$/;
function encodeCursor(row:Pick<EventOutboxRow,'occurred_at'|'id'>):string{return Buffer.from(JSON.stringify([instant(row.occurred_at),row.id]),'utf8').toString('base64url');}
function decodeCursor(value:unknown):{occurredAt:string;id:string}|undefined{
  if(value===undefined)return undefined;
  if(typeof value!=='string'||!cursorPattern.test(value))return integrationInvalid('事件游标格式无效。');
  try{
    const parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
    if(!Array.isArray(parsed)||parsed.length!==2||typeof parsed[0]!=='string'||!Number.isFinite(Date.parse(parsed[0]))||typeof parsed[1]!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(parsed[1]))throw Error();
    return {occurredAt:new Date(Date.parse(parsed[0])).toISOString(),id:parsed[1]};
  }catch{integrationInvalid('事件游标格式无效。');}
}
function filterQuery(query:Record<string,unknown>,max:number):DataEventQuery{
  for(const key of Object.keys(query))if(!['limit','cursor','type','aggregateKind','status'].includes(key)||Array.isArray(query[key]))integrationInvalid('事件查询参数无效。');
  const raw=query.limit,limit=raw===undefined?20:Number(raw);
  if(raw!==undefined&&(typeof raw!=='string'||!/^[1-9]\d*$/.test(raw)||limit>max))integrationInvalid('事件查询参数无效。');
  const type=query.type===undefined?undefined:String(query.type),aggregateKind=query.aggregateKind===undefined?undefined:String(query.aggregateKind),status=query.status===undefined?undefined:String(query.status);
  if(type!==undefined&&!eventTypes.includes(type as DataEventType))integrationInvalid('事件类型无效。');
  if(aggregateKind!==undefined&&!aggregateKinds.includes(aggregateKind as DataEventAggregate))integrationInvalid('事件聚合类型无效。');
  if(status!==undefined&&!eventStatuses.includes(status as DataEventStatus))integrationInvalid('事件状态无效。');
  return {limit,...(type?{type:type as DataEventType}:{}),...(aggregateKind?{aggregateKind:aggregateKind as DataEventAggregate}:{}),...(status?{status:status as DataEventStatus}:{}),...(query.cursor!==undefined?{cursor:String(query.cursor)}:{})};
}
/** Strict list query; payloads never enter this projection. */
export const eventListQuery=(query:Record<string,unknown>):DataEventQuery=>filterQuery(query,EVENT_LIST_MAX);
/** Export supports the same filters with its own (higher) page bound. */
export const eventExportQuery=(query:Record<string,unknown>):DataEventQuery=>filterQuery(query,EVENT_EXPORT_MAX);

export function eventView(row:EventOutboxRow){
  return {id:row.id,eventType:row.event_type,occurredAt:instant(row.occurred_at),aggregateKind:row.aggregate_kind,aggregateId:row.aggregate_id,status:row.status,attempts:Number(row.attempts),replays:Number(row.replays)};
}
export function eventDetail(row:EventOutboxRow):DataEventDetail{
  return {...eventView(row),lastError:row.last_error,availableAt:instant(row.available_at),deliveredAt:row.delivered_at?instant(row.delivered_at):null,lastReplayedAt:row.last_replayed_at?instant(row.last_replayed_at):null,createdAt:instant(row.created_at),payload:row.payload};
}

/**
 * Event outbox read/replay plus the relay's maintenance port. Business writes insert through
 * `lineage-outbox.ts`; this store never creates events. Maintenance methods run as the configured
 * operator because the relay is a platform actor; list/detail/export/replay use the normal
 * workspace transaction and permission checks.
 */
export class EventOutboxStore extends IntegrationStore {
  constructor(config:RuntimeConfig,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){super(config,connection,session);}
  private maintenance<T>(run:(tx:OntologyTransaction)=>Promise<T>):Promise<T>{
    return this.connection.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
      return run(tx);
    });
  }
  private relayView(){
    const config=resolveEventRelayConfig(this.config.events?.relay);
    return {enabled:config.enabled,intervalMs:config.intervalMs,maxAttempts:config.maxAttempts,sinkConfigured:Boolean(config.sinkUrl)};
  }
  private where(query:DataEventQuery):{text:ReturnType<typeof sql>;cursor?:{occurredAt:string;id:string}}{
    const conditions=[sql`workspace_id=${this.config.workspaceId}`];
    if(query.type)conditions.push(sql`event_type=${query.type}`);
    if(query.aggregateKind)conditions.push(sql`aggregate_kind=${query.aggregateKind}`);
    if(query.status)conditions.push(sql`status=${query.status}`);
    const cursor=decodeCursor(query.cursor);
    if(cursor)conditions.push(sql`(occurred_at,id)<(${cursor.occurredAt}::timestamptz,${cursor.id}::uuid)`);
    return {text:sql.join(conditions,sql` and `),cursor};
  }
  list(query:DataEventQuery):Promise<DataEventList>{
    return this.transaction('read',async tx=>{
      const where=this.where(query).text,limit=query.limit??20;
      const result=rows<EventOutboxRow>(await tx.execute(sql`select id,occurred_at,event_type,aggregate_kind,aggregate_id,status,attempts,replays from metaontoos_data.event_outbox where ${where} order by occurred_at desc,id desc limit ${limit}`));
      const nextCursor=result.length===limit?encodeCursor(result[result.length-1]!):null;
      return {items:result.map(eventView),nextCursor,relay:this.relayView()};
    });
  }
  read(id:string):Promise<DataEventDetail>{
    integrationUuid(id);
    return this.transaction('read',async tx=>{
      const [row]=rows<EventOutboxRow>(await tx.execute(sql`select * from metaontoos_data.event_outbox where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('事件不存在或不在当前工作区。',404,'EVENT_NOT_FOUND');
      return eventDetail(row);
    });
  }
  /** OpenLineage payload array with a byte budget; oversized pages stop early and keep a cursor. */
  export(query:DataEventQuery):Promise<DataEventExport>{
    return this.transaction('read',async tx=>{
      const where=this.where(query).text,limit=query.limit??100;
      const result=rows<EventOutboxRow>(await tx.execute(sql`select * from metaontoos_data.event_outbox where ${where} order by occurred_at desc,id desc limit ${limit+1}`));
      const available=result.slice(0,limit),events:Record<string,unknown>[]=[];let bytes=0,last:EventOutboxRow|null=null;
      for(const row of available){
        const length=Buffer.byteLength(JSON.stringify(row.payload),'utf8');
        if(events.length&&bytes+length>EXPORT_BYTE_BUDGET)break;
        events.push(row.payload);bytes+=length;last=row;
      }
      const more=result.length>events.length,nextCursor=more&&last?encodeCursor(last):null;
      return {events,nextCursor};
    });
  }
  /**
   * A replay is an explicit operator action, not a retry: attempts are preserved, the event becomes
   * claimable again, and each event can be replayed at most EVENT_REPLAY_MAX times. Each replay
   * grants one more `maxAttempts` delivery window, so preserved attempts do not exhaust the budget.
   */
  replay(id:string):Promise<DataEventDetail>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const [current]=rows<EventOutboxRow>(await tx.execute(sql`select * from metaontoos_data.event_outbox where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!current)throw new DomainError('事件不存在或不在当前工作区。',404,'EVENT_NOT_FOUND');
      if(current.status==='pending')throw new DomainError('待投递的事件不需要重放。',409,'EVENT_NOT_REPLAYABLE');
      if(Number(current.replays)>=EVENT_REPLAY_MAX)throw new DomainError('此事件的重放次数已达上限（3）。',409,'EVENT_REPLAY_LIMIT');
      const [updated]=rows<EventOutboxRow>(await tx.execute(sql`
        update metaontoos_data.event_outbox
        set status='pending',replays=replays+1,last_replayed_at=clock_timestamp(),delivered_at=null,available_at=clock_timestamp(),claim_owner=null,claim_until=null,last_error=null
        where workspace_id=${this.config.workspaceId} and id=${id}::uuid and status<>'pending' and replays<${EVENT_REPLAY_MAX}
        returning *`));
      if(!updated)throw new DomainError('事件已被其他操作改变，请重新读取。',409,'REVISION_CONFLICT');
      return eventDetail(updated);
    });
  }

  /** Atomic claim: one event per owner/lease. A crashed claim expires and consumes its attempt. */
  async claim(owner:string,leaseMs:number,maxAttempts:number):Promise<EventOutboxClaim|null>{
    return this.maintenance(async tx=>{
      const [row]=rows<EventOutboxRow>(await tx.execute(sql`
        with candidate as(
          select id from metaontoos_data.event_outbox
          where workspace_id=${this.config.workspaceId} and status='pending' and attempts<${maxAttempts}*(replays+1)
            and available_at<=clock_timestamp() and(claim_until is null or claim_until<clock_timestamp())
          order by available_at,occurred_at,id
          for update skip locked
          limit 1
        )
        update metaontoos_data.event_outbox e
        set claim_owner=${owner},claim_until=clock_timestamp()+${leaseMs}*interval '1 millisecond',attempts=e.attempts+1
        from candidate c
        where e.workspace_id=${this.config.workspaceId} and e.id=c.id
        returning e.*`));
      return row?{id:row.id,eventType:row.event_type,aggregateKind:row.aggregate_kind,aggregateId:row.aggregate_id,payload:row.payload,attempt:Number(row.attempts),replays:Number(row.replays)}:null;
    });
  }
  async delivered(claim:EventOutboxClaim,owner:string):Promise<void>{
    await this.maintenance(async tx=>{
      const [row]=rows<{attempts:number}>(await tx.execute(sql`
        update metaontoos_data.event_outbox set status='delivered',delivered_at=clock_timestamp(),claim_owner=null,claim_until=null,last_error=null
        where workspace_id=${this.config.workspaceId} and id=${claim.id}::uuid and status='pending' and claim_owner=${owner}
        returning attempts`));
      if(!row)throw new DomainError('事件投递租约已失效，结果未记录。',409,'EVENT_LEASE_LOST');
      await tx.execute(sql`insert into metaontoos_data.event_delivery_attempts(workspace_id,outbox_id,attempt,at,status,error_code) values(${this.config.workspaceId},${claim.id}::uuid,${Number(row.attempts)},clock_timestamp(),'delivered',null) on conflict (workspace_id,outbox_id,attempt) do nothing`);
    });
  }
  async failed(claim:EventOutboxClaim,owner:string,errorCode:string,retryDelayMs:number,maxAttempts:number):Promise<void>{
    const code=errorCode.slice(0,80)||'EVENT_DELIVERY_FAILED',terminal=claim.attempt>=maxAttempts*(claim.replays+1);
    await this.maintenance(async tx=>{
      const [row]=rows<{attempts:number}>(await tx.execute(sql`
        update metaontoos_data.event_outbox
        set status=${terminal?'failed':'pending'},last_error=${code},available_at=clock_timestamp()+${terminal?0:Math.max(0,Math.min(86_400_000,Math.round(retryDelayMs)))}*interval '1 millisecond',claim_owner=null,claim_until=null
        where workspace_id=${this.config.workspaceId} and id=${claim.id}::uuid and status='pending' and claim_owner=${owner}
        returning attempts`));
      if(!row)throw new DomainError('事件投递租约已失效，结果未记录。',409,'EVENT_LEASE_LOST');
      await tx.execute(sql`insert into metaontoos_data.event_delivery_attempts(workspace_id,outbox_id,attempt,at,status,error_code) values(${this.config.workspaceId},${claim.id}::uuid,${Number(row.attempts)},clock_timestamp(),'failed',${code}) on conflict (workspace_id,outbox_id,attempt) do nothing`);
    });
  }
}
