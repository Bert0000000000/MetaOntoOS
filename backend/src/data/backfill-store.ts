import {randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import type {DataBackfill,DataBackfillList,DataBackfillPartition,DataBackfillState} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {IntegrationStore,type IntegrationConnection} from './integration-store.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {integrationConflict,integrationDatasetId,integrationInvalid,integrationObject,integrationRevision,integrationRecords as rows,integrationUuid} from './integration-records.ts';
import {partitionPlan} from './dataset-partition.ts';
import {appendBackfillEvent} from './lineage-outbox.ts';
import type {BackfillLineageInput} from './lineage-events.ts';

export interface BackfillRow {
  workspace_id:string;id:string;dataset_id:string;request_id:string;unit:'day';
  start_date:Date|string;end_date:Date|string;state:DataBackfillState;
  plan:string[]|null;summary:DataBackfillPartition[]|null;created_by:string;created_at:Date|string;updated_at:Date|string;
}
const day=(value:Date|string)=>new Date(value).toISOString().slice(0,10);
const instant=(value:Date|string)=>new Date(value).toISOString();

export function backfillView(row:BackfillRow):DataBackfill{
  const summary=Array.isArray(row.summary)?row.summary:[],counts={queued:0,running:0,succeeded:0,failed:0,cancelled:0};
  for(const item of summary)counts[item.status]+=1;
  return {id:row.id,datasetId:row.dataset_id,requestId:row.request_id,unit:row.unit,startDate:day(row.start_date),endDate:day(row.end_date),state:row.state,plan:Array.isArray(row.plan)?row.plan:[],summary,createdBy:row.created_by,createdAt:instant(row.created_at),updatedAt:instant(row.updated_at),counts};
}
/**
 * A backfill is an orchestration job, not a data run: its OpenLineage RunEvent uses the
 * deterministic backfill request id as the run id and `backfill:<datasetId>` as the job name.
 * Partition runs emit their own dataset run events; they do not carry a backfill parent facet
 * because the run creation path does not know about the orchestrator.
 */
function backfillLineage(workspaceId:string,row:BackfillRow,eventType:'START'|'COMPLETE'|'FAIL'|'ABORT'):BackfillLineageInput{
  const view=backfillView(row);
  return {workspaceId,eventType,eventTime:new Date().toISOString(),backfillId:view.id,requestId:view.requestId,datasetId:view.datasetId,startDate:view.startDate,endDate:view.endDate,counts:view.counts};
}

/**
 * Backfill requests and their bounded per-partition progress. The store never creates runs and
 * never touches business rows; `DataIntegrationServiceImpl` drives the existing idempotent run
 * path one partition at a time and records the outcome here.
 */
export class BackfillStore extends IntegrationStore {
  constructor(config:RuntimeConfig,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){super(config,connection,session);}
  private async locked(tx:OntologyTransaction,id:string,lock=true):Promise<BackfillRow>{
    const [row]=rows<BackfillRow>(await tx.execute(sql`select * from metaontoos_data.backfill_requests where workspace_id=${this.config.workspaceId} and id=${id}::uuid ${lock?sql`for update`:sql``}`));
    if(!row)throw new DomainError('回填请求不存在或不在当前工作区。',404,'BACKFILL_NOT_FOUND');
    return row;
  }
  /** Idempotent by request id; a repeated request returns the existing record unchanged. */
  create(datasetId:string,value:unknown):Promise<DataBackfill>{
    integrationDatasetId(datasetId);
    const input=integrationObject(value,['requestId','revision','startDate','endDate','unit']),requestId=integrationUuid(input.requestId),revision=integrationRevision(input.revision);
    if(input.unit!==undefined&&input.unit!=='day')integrationInvalid('回填单位当前仅支持 day。');
    const plan=partitionPlan(input.startDate,input.endDate);
    return this.transaction('write',async(tx,state)=>{
      const dataset=await this.dataset(tx,datasetId,true);
      if(Number(dataset.revision)!==revision)integrationConflict();
      if(!dataset.payload.partitioning)throw new DomainError('此数据集未配置分区，不能创建回填。',422,'PARTITION_NOT_CONFIGURED');
      const [old]=rows<BackfillRow>(await tx.execute(sql`select * from metaontoos_data.backfill_requests where workspace_id=${this.config.workspaceId} and request_id=${requestId}::uuid`));
      if(old){if(old.dataset_id!==datasetId)integrationConflict();return backfillView(old);}
      const summary:DataBackfillPartition[]=plan.map(window=>({key:window.key,status:'queued',attempt:0,runId:null,rowCount:null,errorCode:null}));
      const [row]=rows<BackfillRow>(await tx.execute(sql`insert into metaontoos_data.backfill_requests(workspace_id,id,dataset_id,request_id,unit,start_date,end_date,state,plan,summary,created_by,created_at,updated_at) values(${this.config.workspaceId},${randomUUID()}::uuid,${datasetId},${requestId}::uuid,'day',${day(plan[0]!.start)}::date,${day(plan[plan.length-1]!.endExclusive)}::date,'queued',${JSON.stringify(plan.map(window=>window.key))}::jsonb,${JSON.stringify(summary)}::jsonb,${this.actor()},now(),now()) returning *`));
      await appendBackfillEvent(tx,backfillLineage(this.config.workspaceId,row!,'START'));
      return backfillView(row!);
    },true);
  }
  get(id:string):Promise<DataBackfill>{
    integrationUuid(id);
    return this.transaction('read',async tx=>backfillView(await this.locked(tx,id,false)));
  }
  /** Cross-dataset run-center view; bounded like the per-dataset list and never joins business rows. */
  listAll(query:{page?:number;pageSize?:number}={}):Promise<DataBackfillList>{
    const page=query.page??1,pageSize=query.pageSize??20;
    if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50)integrationInvalid('回填列表分页参数无效。');
    return this.transaction('read',async tx=>{
      const [count]=rows<{total:number}>(await tx.execute(sql`select count(*)::int as total from metaontoos_data.backfill_requests where workspace_id=${this.config.workspaceId}`));
      const result=rows<BackfillRow>(await tx.execute(sql`select * from metaontoos_data.backfill_requests where workspace_id=${this.config.workspaceId} order by created_at desc,id desc limit ${pageSize} offset ${(page-1)*pageSize}`));
      return {items:result.map(backfillView),page,pageSize,total:count!.total};
    });
  }
  list(datasetId:string,query:{page?:number;pageSize?:number}={}):Promise<DataBackfillList>{
    integrationDatasetId(datasetId);const page=query.page??1,pageSize=query.pageSize??20;
    if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50)integrationInvalid('回填列表分页参数无效。');
    return this.transaction('read',async tx=>{
      await this.dataset(tx,datasetId);
      const [count]=rows<{total:number}>(await tx.execute(sql`select count(*)::int as total from metaontoos_data.backfill_requests where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId}`));
      const result=rows<BackfillRow>(await tx.execute(sql`select * from metaontoos_data.backfill_requests where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} order by created_at desc,id desc limit ${pageSize} offset ${(page-1)*pageSize}`));
      return {items:result.map(backfillView),page,pageSize,total:count!.total};
    });
  }
  /** Mark the request running before the first partition; a cancelled request never starts. */
  begin(id:string):Promise<DataBackfill|null>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const row=await this.locked(tx,id);
      if(row.state==='cancelled')return null;
      if(row.state==='succeeded')throw new DomainError('回填已完成，不能重新执行。',409,'BACKFILL_NOT_RETRYABLE');
      if(row.state==='queued'){const [updated]=rows<BackfillRow>(await tx.execute(sql`update metaontoos_data.backfill_requests set state='running',updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));return backfillView(updated!);}
      return backfillView(row);
    },true);
  }
  /** Replace one partition entry. A cancelled request keeps its cancelled state but records evidence. */
  record(id:string,key:string,patch:Partial<DataBackfillPartition>):Promise<DataBackfill>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const row=await this.locked(tx,id),summary=(row.summary??[]).map(item=>item.key===key?{...item,...patch,key}:item);
      if(!summary.some(item=>item.key===key))throw new DomainError('分区不在回填计划中。',422,'BACKFILL_PARTITION_UNKNOWN');
      const [updated]=rows<BackfillRow>(await tx.execute(sql`update metaontoos_data.backfill_requests set summary=${JSON.stringify(summary)}::jsonb,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
      return backfillView(updated!);
    },true);
  }
  /** Terminal state from evidence: any failed partition fails the request; queued stays queued. */
  finish(id:string):Promise<DataBackfill>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const row=await this.locked(tx,id);
      if(row.state==='cancelled'||row.state==='succeeded')return backfillView(row);
      const summary=row.summary??[],failed=summary.some(item=>item.status==='failed'),pending=summary.some(item=>['queued','running'].includes(item.status));
      const state:DataBackfillState=failed?'failed':pending?'queued':'succeeded';
      const [updated]=rows<BackfillRow>(await tx.execute(sql`update metaontoos_data.backfill_requests set state=${state},updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
      if(state==='succeeded'||state==='failed')await appendBackfillEvent(tx,backfillLineage(this.config.workspaceId,updated!,state==='succeeded'?'COMPLETE':'FAIL'));
      return backfillView(updated!);
    },true);
  }
  /** Unexpected executor failure: never pretend partitions ran. */
  fail(id:string,errorCode:string):Promise<DataBackfill>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const row=await this.locked(tx,id);
      if(['cancelled','succeeded'].includes(row.state))return backfillView(row);
      const code=errorCode.slice(0,80)||'BACKFILL_FAILED';
      const summary=(row.summary??[]).map(item=>['queued','running'].includes(item.status)?{...item,status:'failed' as const,errorCode:code}:item);
      const [updated]=rows<BackfillRow>(await tx.execute(sql`update metaontoos_data.backfill_requests set state='failed',summary=${JSON.stringify(summary)}::jsonb,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
      await appendBackfillEvent(tx,backfillLineage(this.config.workspaceId,updated!,'FAIL'));
      return backfillView(updated!);
    },true);
  }
  /** Explicit retry of failed partitions only; each retry uses a new deterministic attempt id. */
  retry(id:string):Promise<DataBackfill>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const row=await this.locked(tx,id);
      if(row.state!=='failed')throw new DomainError('只有失败的回填可以重试失败分区。',409,'BACKFILL_NOT_RETRYABLE');
      const summary=(row.summary??[]).map(item=>item.status==='failed'?{...item,status:'queued' as const,attempt:Number(item.attempt??0)+1,runId:null,rowCount:null,errorCode:null}:item);
      if(!summary.some(item=>item.status==='queued'))throw new DomainError('没有可重试的失败分区。',409,'BACKFILL_NOTHING_TO_RETRY');
      const [updated]=rows<BackfillRow>(await tx.execute(sql`update metaontoos_data.backfill_requests set state='queued',summary=${JSON.stringify(summary)}::jsonb,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
      return backfillView(updated!);
    },true);
  }
  /**
   * Cancels every queued partition and marks the running partition cancelled. The returned run id
   * must be cancelled through the existing run path by the caller; this store never mutates runs.
   */
  cancel(id:string):Promise<{backfill:DataBackfill;runIds:string[]}>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const row=await this.locked(tx,id);
      if(row.state==='cancelled')return {backfill:backfillView(row),runIds:[]};
      if(row.state==='succeeded')throw new DomainError('回填已完成，不能取消。',409,'BACKFILL_NOT_CANCELLABLE');
      const runIds=(row.summary??[]).flatMap(item=>item.status==='running'&&item.runId?[item.runId]:[]);
      const summary=(row.summary??[]).map(item=>['queued','running'].includes(item.status)?{...item,status:'cancelled' as const,errorCode:'DATA_RUN_CANCELLED',...(item.runId?{}:{rowCount:null})}:item);
      const [updated]=rows<BackfillRow>(await tx.execute(sql`update metaontoos_data.backfill_requests set state='cancelled',summary=${JSON.stringify(summary)}::jsonb,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
      await appendBackfillEvent(tx,backfillLineage(this.config.workspaceId,updated!,'ABORT'));
      return {backfill:backfillView(updated!),runIds};
    },true);
  }
}
