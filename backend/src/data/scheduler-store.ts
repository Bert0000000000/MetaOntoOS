import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import {resolveSchedulerConfig} from '../config.ts';
import type {DataScheduleCancelResult,DataScheduleDispatch,DataScheduleDispatchList,DataScheduleDispatchQuery,DataScheduleDispatchState} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {IntegrationStore,type IntegrationConnection} from './integration-store.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {integrationDatasetId,integrationObject,integrationUuid,integrationRecords as rows} from './integration-records.ts';

export interface ScheduleDispatchRow {
  workspace_id:string;dataset_id:string;slot:Date|string;request_id:string;state:DataScheduleDispatchState;
  attempt:number;max_attempts:number;lease_owner:string|null;lease_expires_at:Date|string|null;
  run_id:string|null;error_code:string|null;next_attempt_at:Date|string;created_at:Date|string;updated_at:Date|string;
  dataset_name?:string|null;
}
export interface ScheduleDispatchClaim {
  datasetId:string;slot:string;requestId:string;state:DataScheduleDispatchState;
  attempt:number;maxAttempts:number;runId:string|null;errorCode:string|null;nextAttemptAt:string;
}
export interface ScheduleDispatchDueItem {datasetId:string;slot:string;requestId:string}
const dispatchStates:DataScheduleDispatchState[]=['pending','leased','running','succeeded','failed','cancelled'];
const instant=(value:Date|string)=>new Date(value).toISOString();
export function dispatchView(row:ScheduleDispatchRow):DataScheduleDispatch{
  return {datasetId:row.dataset_id,datasetName:row.dataset_name??'',slot:instant(row.slot),requestId:row.request_id,state:row.state,attempt:Number(row.attempt),maxAttempts:Number(row.max_attempts),runId:row.run_id,errorCode:row.error_code,nextAttemptAt:instant(row.next_attempt_at),createdAt:instant(row.created_at),updatedAt:instant(row.updated_at)};
}
export function dispatchClaim(row:ScheduleDispatchRow):ScheduleDispatchClaim{
  return {datasetId:row.dataset_id,slot:instant(row.slot),requestId:row.request_id,state:row.state,attempt:Number(row.attempt),maxAttempts:Number(row.max_attempts),runId:row.run_id,errorCode:row.error_code,nextAttemptAt:instant(row.next_attempt_at)};
}
function scheduleInstant(value:unknown):string{
  if(typeof value!=='string'||value.length>40||!Number.isFinite(Date.parse(value)))throw new DomainError('调度槽位时间无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
  return new Date(Date.parse(value)).toISOString();
}
export function dispatchQuery(query:Record<string,unknown>):DataScheduleDispatchQuery{
  for(const key of Object.keys(query))if(!['page','pageSize','datasetId','state'].includes(key)||Array.isArray(query[key]))throw new DomainError('调度执行列表参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
  const number=(key:string,fallback:number,max:number)=>{const raw=query[key];if(raw===undefined)return fallback;if(typeof raw!=='string'||!/^[1-9]\d*$/.test(raw)||Number(raw)>max)throw new DomainError('调度执行列表参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');return Number(raw);};
  const datasetId=query.datasetId===undefined?undefined:String(query.datasetId);if(datasetId!==undefined&&!/^[a-f0-9]{64}$/.test(datasetId))throw new DomainError('数据集范围无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
  const state=query.state===undefined?undefined:String(query.state);if(state!==undefined&&!dispatchStates.includes(state as DataScheduleDispatchState))throw new DomainError('调度状态无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
  return {page:number('page',1,1000000),pageSize:number('pageSize',20,50),datasetId,state:state as DataScheduleDispatchState|undefined};
}
/**
 * Operational dispatch state. Maintenance methods (enqueue/claim/recover/complete) run under the
 * configured operator without a user session because the worker is a platform actor; request-facing
 * list/cancel/retry use the normal workspace transaction and permission checks.
 */
export class ScheduleDispatchStore extends IntegrationStore {
  constructor(config:RuntimeConfig,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){super(config,connection,session);}
  private maintenance<T>(run:(tx:OntologyTransaction)=>Promise<T>):Promise<T>{
    return this.connection.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
      return run(tx);
    });
  }
  /** One due slot is one row; a repeated poll of the same missed slot is a no-op. */
  async enqueue(items:ScheduleDispatchDueItem[],maxAttempts:number):Promise<number>{
    if(!items.length)return 0;
    return this.maintenance(async tx=>{
      const inserted=rows<{dataset_id:string}>(await tx.execute(sql`
        insert into metaontoos_data.schedule_dispatches(workspace_id,dataset_id,slot,request_id,state,attempt,max_attempts,next_attempt_at,created_at,updated_at)
        select ${this.config.workspaceId},item.dataset_id,item.slot::timestamptz,item.request_id,'pending',0,${maxAttempts},clock_timestamp(),clock_timestamp(),clock_timestamp()
        from jsonb_to_recordset(${JSON.stringify(items.map(item=>({dataset_id:item.datasetId,slot:item.slot,request_id:item.requestId})))}::jsonb) as item(dataset_id text,slot text,request_id text)
        on conflict (workspace_id,dataset_id,slot) do nothing
        returning dataset_id`));
      return inserted.length;
    });
  }
  /**
   * Finalize leases that were lost after the last allowed attempt. Shorter expired leases stay
   * claimable; `claim` increments the attempt so a crash consumes retry budget instead of looping.
   */
  async recover():Promise<number>{
    return this.maintenance(async tx=>{
      const recovered=rows<{dataset_id:string}>(await tx.execute(sql`
        update metaontoos_data.schedule_dispatches
        set state='failed',lease_owner=null,lease_expires_at=null,error_code=coalesce(error_code,'SCHEDULE_LEASE_EXPIRED'),next_attempt_at=clock_timestamp(),updated_at=clock_timestamp()
        where workspace_id=${this.config.workspaceId} and state in('leased','running') and lease_expires_at<clock_timestamp() and attempt>=max_attempts
        returning dataset_id`));
      return recovered.length;
    });
  }
  /** Atomic claim: one row, one owner. SKIP LOCKED makes concurrent workers non-overlapping. */
  async claim(owner:string,leaseMs:number,excludeDatasetIds:string[]):Promise<ScheduleDispatchClaim|null>{
    const exclusion=excludeDatasetIds.length?sql`and d.dataset_id not in(${sql.join(excludeDatasetIds.map(id=>sql`${id}`),sql`, `)})`:sql``;
    try{
    return await this.maintenance(async tx=>{
      const [row]=rows<ScheduleDispatchRow>(await tx.execute(sql`
        with candidate as(
          select d.workspace_id,d.dataset_id,d.slot
          from metaontoos_data.schedule_dispatches d
          where d.workspace_id=${this.config.workspaceId} and d.attempt<d.max_attempts
            and(
              (d.state in('pending','failed') and d.next_attempt_at<=clock_timestamp())
              or (d.state in('leased','running') and d.lease_expires_at is not null and d.lease_expires_at<clock_timestamp())
            )
            ${exclusion}
          order by d.next_attempt_at,d.slot
          for update skip locked
          limit 1
        )
        update metaontoos_data.schedule_dispatches d
        set state='leased',attempt=d.attempt+1,lease_owner=${owner},lease_expires_at=clock_timestamp()+${leaseMs}*interval '1 millisecond',error_code=null,updated_at=clock_timestamp()
        from candidate c
        where d.workspace_id=c.workspace_id and d.dataset_id=c.dataset_id and d.slot=c.slot
        returning d.*`));
      return row?dispatchClaim(row):null;
    });
    }catch(error){
      // The partial unique index is the cross-instance per-dataset lock. A competing worker
      // losing that race simply has nothing to claim this round.
      const failure=error as {code?:string;cause?:{code?:string}};
      if((failure.code??failure.cause?.code)==='23505')return null;
      throw error;
    }
  }
  async markRunning(dispatch:ScheduleDispatchClaim,owner:string,leaseMs:number):Promise<void>{
    const updated=await this.maintenance(async tx=>rows<{dataset_id:string}>(await tx.execute(sql`
      update metaontoos_data.schedule_dispatches
      set state='running',lease_expires_at=clock_timestamp()+${leaseMs}*interval '1 millisecond',updated_at=clock_timestamp()
      where workspace_id=${this.config.workspaceId} and dataset_id=${dispatch.datasetId} and slot=${dispatch.slot}::timestamptz and lease_owner=${owner} and state='leased'
      returning dataset_id`)));
    if(!updated.length)throw new DomainError('调度租约已失效，本次执行未开始。',409,'SCHEDULE_LEASE_LOST');
  }
  async succeed(dispatch:ScheduleDispatchClaim,owner:string,runId:string):Promise<void>{
    const updated=await this.maintenance(async tx=>rows<{dataset_id:string}>(await tx.execute(sql`
      update metaontoos_data.schedule_dispatches
      set state='succeeded',run_id=${runId}::uuid,lease_owner=null,lease_expires_at=null,error_code=null,updated_at=clock_timestamp()
      where workspace_id=${this.config.workspaceId} and dataset_id=${dispatch.datasetId} and slot=${dispatch.slot}::timestamptz and lease_owner=${owner} and state in('leased','running')
      returning dataset_id`)));
    if(!updated.length)throw new DomainError('调度租约已失效，结果未记录。',409,'SCHEDULE_LEASE_LOST');
  }
  /** A retryable failure keeps state=failed but gets a future next_attempt_at (exponential backoff). */
  async fail(dispatch:ScheduleDispatchClaim,owner:string,errorCode:string,retryDelayMs:number):Promise<void>{
    const code=errorCode.slice(0,80)||'SCHEDULE_RUN_FAILED';
    await this.maintenance(async tx=>tx.execute(sql`
      update metaontoos_data.schedule_dispatches
      set state='failed',lease_owner=null,lease_expires_at=null,error_code=${code},next_attempt_at=clock_timestamp()+${Math.max(0,Math.min(86_400_000,Math.round(retryDelayMs)))}*interval '1 millisecond',updated_at=clock_timestamp()
      where workspace_id=${this.config.workspaceId} and dataset_id=${dispatch.datasetId} and slot=${dispatch.slot}::timestamptz and lease_owner=${owner} and state in('leased','running')`));
  }
  list(query:DataScheduleDispatchQuery):Promise<DataScheduleDispatchList>{
    if(query.datasetId)integrationDatasetId(query.datasetId);
    return this.transaction('read',async tx=>{
      const conditions=[sql`d.workspace_id=${this.config.workspaceId}`];
      if(query.datasetId)conditions.push(sql`d.dataset_id=${query.datasetId}`);
      if(query.state)conditions.push(sql`d.state=${query.state}`);
      const where=sql.join(conditions,sql` and `);
      const [count]=rows<{total:number}>(await tx.execute(sql`select count(*)::int as total from metaontoos_data.schedule_dispatches d where ${where}`));
      const result=rows<ScheduleDispatchRow>(await tx.execute(sql`
        select d.*,coalesce(ds.payload->>'name','') as dataset_name
        from metaontoos_data.schedule_dispatches d
        left join metaontoos_data.integration_datasets ds on ds.workspace_id=d.workspace_id and ds.id=d.dataset_id
        where ${where}
        order by d.updated_at desc,d.dataset_id,d.slot desc
        limit ${query.pageSize??20} offset ${((query.page??1)-1)*(query.pageSize??20)}`));
      const scheduler=resolveSchedulerConfig(this.config.scheduler);
      return {items:result.map(dispatchView),page:query.page??1,pageSize:query.pageSize??20,total:count!.total,worker:{enabled:scheduler.enabled,intervalMs:scheduler.intervalMs,concurrency:scheduler.concurrency,maxAttempts:scheduler.maxAttempts}};
    });
  }
  /**
   * Cancel only pending/retryable rows. A running dispatch cannot be aborted here because the
   * underlying data run has its own cancellation path; completed rows are immutable evidence.
   */
  cancel(datasetId:string,value:unknown):Promise<DataScheduleCancelResult>{
    integrationDatasetId(datasetId);
    const input=integrationObject(value??{},['slot','requestId']),slot=input.slot===undefined?undefined:scheduleInstant(input.slot),requestId=input.requestId===undefined?undefined:integrationUuid(input.requestId);
    return this.transaction('write',async tx=>{
      if(slot!==undefined||requestId!==undefined){
        const conditions=[sql`workspace_id=${this.config.workspaceId}`,sql`dataset_id=${datasetId}`];
        if(slot!==undefined)conditions.push(sql`slot=${slot}::timestamptz`);
        if(requestId!==undefined)conditions.push(sql`request_id=${requestId}`);
        const [current]=rows<ScheduleDispatchRow>(await tx.execute(sql`select * from metaontoos_data.schedule_dispatches where ${sql.join(conditions,sql` and `)} for update`));
        if(!current)throw new DomainError('调度执行记录不存在。',404,'SCHEDULE_DISPATCH_NOT_FOUND');
        if(!['pending','failed'].includes(current.state)||Number(current.attempt)>=Number(current.max_attempts))throw new DomainError('此调度执行当前不能取消：运行中无法保证中止，已完成或已取消的记录不可更改。',409,'SCHEDULE_DISPATCH_NOT_CANCELLABLE');
        const [updated]=rows<ScheduleDispatchRow>(await tx.execute(sql`
          update metaontoos_data.schedule_dispatches
          set state='cancelled',lease_owner=null,lease_expires_at=null,error_code=null,updated_at=clock_timestamp()
          where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} and slot=${instant(current.slot)}::timestamptz and state in('pending','failed') and attempt<max_attempts
          returning *`));
        if(!updated)throw new DomainError('此调度执行已被其他操作改变，请重新读取。',409,'REVISION_CONFLICT');
        return {cancelled:1,skipped:0,items:[dispatchView({...updated,dataset_name:current.dataset_name??''})]};
      }
      const [blocked]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.schedule_dispatches where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} and state in('leased','running')`));
      const updated=rows<ScheduleDispatchRow>(await tx.execute(sql`
        update metaontoos_data.schedule_dispatches
        set state='cancelled',lease_owner=null,lease_expires_at=null,error_code=null,updated_at=clock_timestamp()
        where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} and state in('pending','failed') and attempt<max_attempts
        returning *`));
      return {cancelled:updated.length,skipped:blocked!.n,items:updated.map(dispatchView)};
    });
  }
  /** Explicit operator action: reset the attempt budget and make the failed slot claimable again. */
  retry(value:unknown):Promise<DataScheduleDispatch>{
    const input=integrationObject(value,['datasetId','slot']),datasetId=integrationDatasetId(input.datasetId),slot=scheduleInstant(input.slot);
    return this.transaction('write',async tx=>{
      const [current]=rows<ScheduleDispatchRow>(await tx.execute(sql`select * from metaontoos_data.schedule_dispatches where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} and slot=${slot}::timestamptz for update`));
      if(!current)throw new DomainError('调度执行记录不存在。',404,'SCHEDULE_DISPATCH_NOT_FOUND');
      if(current.state!=='failed')throw new DomainError('只有失败的调度执行可以重新排队。',409,'SCHEDULE_DISPATCH_NOT_RETRYABLE');
      const [updated]=rows<ScheduleDispatchRow>(await tx.execute(sql`
        update metaontoos_data.schedule_dispatches
        set state='pending',attempt=0,run_id=null,error_code=null,lease_owner=null,lease_expires_at=null,next_attempt_at=clock_timestamp(),updated_at=clock_timestamp()
        where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} and slot=${slot}::timestamptz and state='failed'
        returning *`));
      if(!updated)throw new DomainError('此调度执行已被其他操作改变，请重新读取。',409,'REVISION_CONFLICT');
      return dispatchView({...updated,dataset_name:current.dataset_name??''});
    });
  }
}
