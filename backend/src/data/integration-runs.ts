import {randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {DataColumn} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {DataContractComparison,DataEventStatus,DataEventType,DataIntegrationRun,DataRunEvidence,DataSchemaDriftReport} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {IntegrationStore} from './integration-store.ts';
import {dataPointer} from './http-domain.ts';
import {incrementalReadSpec} from './postgres-incremental.ts';
import {filterPartitionRows,partitionColumnOrdinal,partitionKey,partitionWindow} from './dataset-partition.ts';
import {compareContract,datasetStructureSnapshot,describeContractChanges} from './dataset-contract.ts';
import {qualityRulesVersion,summarizeQualityCheck} from './dataset-quality.ts';
import {summarizeSloEvaluation} from './dataset-slo.ts';
import {appendRunEvent} from './lineage-outbox.ts';
import {readNotificationMode,writeRunFailedNotification} from './notification-writes.ts';
import {integrationRecords as rows,integrationLimits,integrationHash,integrationObject,integrationUuid,integrationDatasetId,integrationRevision,integrationConflict,integrationInvalid,sourceView,runView,type DatasetRow,type RunRow,type RunSnapshot,type RunIncremental,type RunCheckpoint} from './integration-records.ts';

function mergeColumns(before:DataColumn[],incoming:DataColumn[]):DataColumn[]{return incoming.map(column=>({...column,types:Object.fromEntries([...new Set([...Object.keys(before.find(c=>c.id===column.id)?.types??{}),...Object.keys(column.types)])].map(key=>[key,(before.find(c=>c.id===column.id)?.types[key]??0)+(column.types[key]??0)]))}));}
export class DataIntegrationRunStore extends IntegrationStore {
 private action(run:Pick<RunRow,'kind'>){return run.kind==='sync'?'write' as const:'read' as const;}
 private withinDeadline(run:RunRow){if(!Number.isFinite(Date.parse(String(run.attempt_deadline)))||Date.now()>=new Date(run.attempt_deadline).getTime()||run.elapsed_ms>=integrationLimits.runMs)throw new DomainError('运行执行时间预算已耗尽，未提交为可用版本。',422,'DATA_RUN_LIMIT');}
 /**
  * A `block` policy refuses a sync unless the current rule set and structure have a passing
  * evaluation. The gate covers the last committed version, not the rows the new sync will fetch;
  * new data must be evaluated again. Datasets without the key keep the previous behaviour.
  */
 private qualityGate(dataset:DatasetRow):void{
  const policy=dataset.payload.qualityPolicy??'off';
  if(policy!=='block')return;
  const rules=dataset.payload.qualityRules??[],check=dataset.payload.qualityCheck,version=qualityRulesVersion(rules),structure=dataset.payload.contract?.version??0;
  if(!check||check.ruleVersion!==version||check.structureVersion!==structure)throw new DomainError('质量策略要求先完成当前规则与结构的评估（QUALITY_NOT_EVALUATED）。请运行质量评估后再同步。',409,'QUALITY_NOT_EVALUATED');
  if(check.status==='failed')throw new DomainError('最近一次质量评估未通过（QUALITY_GATE_FAILED）：'+check.issueCount+' 个问题。请处置后重新评估。',409,'QUALITY_GATE_FAILED');
 }
 /** The dataset's usable version must not have changed since this incremental run was created. */
 private assertIncrementalBase(run:RunRow,currentRunId:string|null):void{
  if(run.snapshot.incremental&&(run.checkpoint.createdAgainstRunId??null)!==(currentRunId??null))throw new DomainError('数据集的可用版本已变化，请新建运行并重新核对检查点。',409,'DATA_RUN_SNAPSHOT_CHANGED');
 }
 async createRun(datasetId:string,value:unknown,owner:string):Promise<DataIntegrationRun>{
  integrationDatasetId(datasetId);const input=integrationObject(value,['requestId','revision','kind','acknowledgeDrift','partitionKey']),requestId=integrationUuid(input.requestId),revision=integrationRevision(input.revision);
  if(input.acknowledgeDrift!==undefined&&typeof input.acknowledgeDrift!=='boolean')integrationInvalid('漂移确认参数无效。');
  if(!['sync','query'].includes(String(input.kind)))throw new DomainError('请选择同步或查询运行。',422,'INVALID_DATA_RUN_KIND');
  const kind=input.kind as 'sync'|'query',acknowledgeDrift=input.acknowledgeDrift===true,requestedPartition=input.partitionKey===undefined?undefined:partitionKey(input.partitionKey),fingerprint=integrationHash([datasetId,revision,kind,acknowledgeDrift,requestedPartition,this.actor()]);
  return this.transaction(kind==='sync'?'write':'read',async(tx,state)=>{
   await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${this.config.workspaceId+':integration-runs'},0))`);
   const [old]=rows<RunRow>(await tx.execute(sql`select * from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and request_id=${requestId}::uuid`));
   if(old){if(old.request_fingerprint!==fingerprint||old.actor_id!==this.actor())integrationConflict();return runView(old);}
   const dataset=await this.dataset(tx,datasetId,true);if(Number(dataset.revision)!==revision)integrationConflict();
   // A partition run only exists for a dataset that declared partitioning; otherwise the request
   // would silently read the whole dataset under a partition label.
   if(requestedPartition&&!dataset.payload.partitioning)throw new DomainError('此数据集未配置分区，不能创建分区运行。',422,'PARTITION_NOT_CONFIGURED');
   const partition=requestedPartition?{...partitionWindow(requestedPartition),columnId:dataset.payload.partitioning!.columnId}:undefined;
   if(kind==='sync'&&dataset.payload.mode!=='copy'||kind==='query'&&dataset.payload.mode!=='live')throw new DomainError('运行方式与数据集读取模式不符。',422,'DATA_RUN_MODE_MISMATCH');
   if(kind==='sync')this.qualityGate(dataset);
   const admitted=await this.admission(tx,state,dataset);
   const [running]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${datasetId} and status in('pending','running') limit 1`));if(running)throw new DomainError('此数据集已有未完成运行，请先查看或取消。',409,'DATA_DATASET_RUNNING');
   const [active]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and status in('pending','running')`));if(active!.n>=integrationLimits.active)throw new DomainError('当前工作区已有两个数据运行，请等待或取消后重试。',409,'DATA_RUN_CONCURRENCY');
   const columns=dataset.payload.fields.map((f,i)=>({id:'column-'+(i+1),column:i+1,name:f.name,types:{}}));
   // The declared structure is gated before any source read. A PostgreSQL sync also compares a
   // fresh source inspection later; both reports are kept, never merged into one another.
   const contract=dataset.payload.contract;
   let contractCheck:DataContractComparison|undefined;
   if(contract){
    contractCheck=compareContract(contract,datasetStructureSnapshot(dataset.payload),{checkedAt:new Date().toISOString(),source:'sync'});
    if(kind==='sync'&&contractCheck.result==='BREAKING')throw new DomainError('数据契约检测到破坏性结构变更：'+describeContractChanges(contractCheck)+'。请重新保存数据集并显式批准后再同步。',409,'CONTRACT_BREAKING_REQUIRES_APPROVAL');
   }
   let incremental:RunIncremental|undefined;
   if(kind==='sync'&&dataset.payload.incremental){
    const baseline=dataset.payload.schema;
    if(!baseline)throw new DomainError('数据集缺少结构基线，请重新保存数据集后再运行。',409,'DATA_SOURCE_CHECK_REQUIRED');
    const spec=incrementalReadSpec(dataset.payload.incremental,{schema:baseline.schema,name:baseline.table,columns:baseline.columns,primaryKey:baseline.primaryKey});
    // Only a committed checkpoint proves the current materialized version belongs to the same
    // read target and projection. Enabling incremental on a full dataset starts a fresh baseline
    // at `initialValue`; the caller must choose a value at or before the rows that must be kept.
    const baseRunId=dataset.payload.checkpoint?dataset.current_run_id:null;
    incremental={...spec,from:dataset.payload.checkpoint??{lastValue:spec.config.initialValue,lastKey:null},baseRunId,baseRows:baseRunId?dataset.current_count:0};
   }
   const snapshot:RunSnapshot={source:sourceView(admitted.source),fields:dataset.payload.fields,mode:dataset.payload.mode,columns,actorId:this.actor(),...(dataset.payload.postgres?{postgres:dataset.payload.postgres}:{}),...(incremental?{incremental}:{}),...(dataset.payload.schema?{postgresSchema:dataset.payload.schema}:{}),...(acknowledgeDrift?{acknowledgeDrift:true}:{}),...(contract?{contract}:{}),...(partition?{partition}:{})};
   const checkpoint:RunCheckpoint={index:0,cursor:null,seenCursors:[],columns,...(incremental?{baseRunId:incremental.baseRunId,baseRows:incremental.baseRows,createdAgainstRunId:dataset.current_run_id,incremental:{from:incremental.from,to:null,rows:0,checkpoint:null,cursor:null}}:{}),...(contractCheck?{contract:contractCheck}:{}),...(partition?{partition:{...partition,kept:0,dropped:0}}:{})};
   const [row]=rows<RunRow>(await tx.execute(sql`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,credential_version,partition_key,snapshot,checkpoint,row_count,lease_owner,lease_until) values(${this.config.workspaceId},${randomUUID()}::uuid,${datasetId},${requestId}::uuid,${fingerprint},${kind},'pending',${this.actor()},${admitted.source.revision},${revision},${admitted.credentialVersion},${requestedPartition??null},${JSON.stringify(snapshot)}::jsonb,${JSON.stringify(checkpoint)}::jsonb,${incremental?.baseRows??0},${owner}::uuid,now()+interval '20 seconds') returning *`));
   await appendRunEvent(tx,this.config.workspaceId,row!,'START');
   return runView(row!);
  },kind==='sync');
 }
 getRun(id:string){integrationUuid(id);return this.transaction('read',async tx=>runView(await this.run(tx,id)));}
 /**
  * Run-center detail: one read-only projection over evidence that already exists (run checkpoint,
  * dataset quality/SLO summaries, outbox event ids and the backfill link). It writes nothing and
  * never re-evaluates quality or fabricates a result.
  */
 evidence(id:string):Promise<DataRunEvidence>{
  integrationUuid(id);
  return this.transaction('read',async tx=>{
   const run=await this.run(tx,id),dataset=await this.dataset(tx,run.dataset_id);
   const quality=summarizeQualityCheck(dataset.payload.qualityCheck,dataset.payload.qualityRules??[],dataset.payload.contract?.version??0)??null;
   const slo=summarizeSloEvaluation(dataset.payload.sloEvaluation,dataset.payload.slo)??null;
   const events=rows<{id:string;event_type:DataEventType;occurred_at:Date|string;status:DataEventStatus}>(await tx.execute(sql`select id,event_type,occurred_at,status from metaontoos_data.event_outbox where workspace_id=${this.config.workspaceId} and aggregate_kind='run' and aggregate_id=${id} order by occurred_at,id limit 50`));
   const [backfill]=rows<{id:string}>(await tx.execute(sql`select b.id from metaontoos_data.backfill_requests b where b.workspace_id=${this.config.workspaceId} and exists(select 1 from jsonb_array_elements(b.summary) item where item->>'runId'=${id}) order by b.created_at desc limit 1`));
   return {
    run:{...runView(run),datasetName:dataset.payload.name},
    dataset:{id:dataset.id,name:dataset.payload.name,revision:Number(dataset.revision),status:dataset.payload.status,mode:dataset.payload.mode,currentRunId:dataset.current_run_id,lastQueryRunId:dataset.last_query_run_id,rowCount:Number(dataset.current_count),updatedAt:new Date(dataset.updated_at).toISOString()},
    checkpoint:{index:Number(run.checkpoint.index??0),pageCount:Number(run.page_count),rowCount:Number(run.row_count),partitionKey:run.partition_key??null,incrementalRows:run.checkpoint.incremental?Number(run.checkpoint.incremental.rows):null,contractResult:run.checkpoint.contract?.result??null,driftBlocking:run.checkpoint.drift?Boolean(run.checkpoint.drift.blocking):null},
    quality,slo,
    events:events.map(event=>({id:event.id,eventType:event.event_type,occurredAt:new Date(event.occurred_at).toISOString(),status:event.status})),
    backfillId:backfill?.id??null,
   };
  });
 }
 async execution(id:string,owner:string):Promise<RunRow|null>{
  const view=await this.getRun(id);
  return this.transaction(this.action(view),async(tx,state)=>{const run=await this.run(tx,id,true);
   if(run.lease_owner!==owner||run.actor_id!==this.actor()||run.status!=='pending')return null;
   if(run.cancel_requested)return null;
   this.withinDeadline(run);
   const dataset=await this.dataset(tx,run.dataset_id);await this.admission(tx,state,dataset,run);
   this.assertIncrementalBase(run,dataset.current_run_id);
   const [started]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set status='running',revision=revision+1,lease_until=clock_timestamp()+interval '20 seconds' where workspace_id=${this.config.workspaceId} and id=${id}::uuid and status='pending' returning *`));
   if(started){this.withinDeadline(started);await appendRunEvent(tx,this.config.workspaceId,started,'RUNNING');}
   return started??null;
  },view.kind==='sync');
 }
 async authorizeSend(id:string,owner:string):Promise<string|undefined>{const view=await this.getRun(id);return this.transaction(this.action(view),async(tx,state)=>{
  const run=await this.run(tx,id);if(run.actor_id!==this.actor()||run.lease_owner!==owner||run.status!=='running'||run.cancel_requested)throw new DomainError('数据运行已取消或中断。',409,'DATA_RUN_CANCELLED');
  const dataset=await this.dataset(tx,run.dataset_id),{source}=await this.admission(tx,state,dataset,run),secret=(await this.secret(tx,state,source)).secret;this.withinDeadline(run);return secret;
 },view.kind==='sync');}
 async appendPage(id:string,owner:string,page:{records:unknown[];nextCursor:string|null;done:boolean;bytes:number;incremental?:{lastValue:string;lastKey:string[]}|null},projected:{columns:DataColumn[];rows:{row:number;values:string[]}[]},elapsedMs:number):Promise<RunRow>{
  const view=await this.getRun(id);return this.transaction(this.action(view),async(tx,state)=>{
   const run=await this.run(tx,id,true);if(run.actor_id!==this.actor()||run.lease_owner!==owner||run.status!=='running'||run.cancel_requested)throw new DomainError('数据运行已取消或中断。',409,'DATA_RUN_CANCELLED');
   await this.admission(tx,state,await this.dataset(tx,run.dataset_id),run);
   this.withinDeadline(run);
   // Partition membership is decided after projection. A configured partition never silently
   // drops an unreadable date: `filterPartitionRows` fails the run with DATA_PARTITION_VALUE_INVALID.
   const partition=run.snapshot.partition,filtered=partition?filterPartitionRows(projected.rows,partitionColumnOrdinal(partition.columnId),partition):null;
   const records=filtered?filtered.indices.map(index=>page.records[index]):page.records,projectedRows=filtered?filtered.rows:projected.rows;
   const projectedBytes=Buffer.byteLength(JSON.stringify(projectedRows.map(row=>row.values)),'utf8');
   // Incremental runs carry previously committed rows as a base; limits only bound newly fetched rows.
   const baseRows=run.checkpoint.baseRunId?Number(run.checkpoint.baseRows??0):0,fetched=run.row_count-baseRows;
   if(run.page_count+1>integrationLimits.pages||fetched+page.records.length>integrationLimits.rows||run.total_bytes+projectedBytes>integrationLimits.bytes||run.response_bytes+page.bytes>integrationLimits.bytes||run.elapsed_ms+elapsedMs>integrationLimits.runMs||!page.done&&run.page_count+1>=integrationLimits.pages)throw new DomainError('本次获取超过配置运行上限，未提交为完整数据。',422,'DATA_RUN_LIMIT');
   if(!page.done&&page.nextCursor!==null&&(page.nextCursor===run.checkpoint.cursor||run.checkpoint.seenCursors.includes(page.nextCursor)))throw new DomainError('接口重复返回同一游标，已停止循环分页。',422,'DATA_CURSOR_LOOP');
   const mapped=projectedRows.map((record,index)=>{
    const raw=records[index];let sourceKey:string|null=null;
    if(run.snapshot.postgres){
      if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new DomainError('数据库记录缺少有效的源内主键。',422,'DATA_SOURCE_KEY_MISSING');
      const key=run.snapshot.postgres.keyColumns.map(column=>(raw as Record<string,unknown>)[column]);
      if(key.some(value=>value===undefined||value===null||!['string','number','boolean'].includes(typeof value)||typeof value==='number'&&!Number.isFinite(value)||typeof value==='string'&&(!value||value.length>1024)))throw new DomainError('数据库记录缺少有效的源内主键。',422,'DATA_SOURCE_KEY_MISSING');
      sourceKey=JSON.stringify(key);
    }else{
      const keyPath=(run.snapshot.source as {config:{keyPath?:string}}).config.keyPath;
      if(keyPath){const key=dataPointer(raw,keyPath);if(key===undefined||key===null||!['string','number','boolean'].includes(typeof key)||typeof key==='number'&&!Number.isSafeInteger(key)||typeof key==='string'&&(!key||key.length>1024))throw new DomainError('接口记录缺少有效的源内主键。',422,'DATA_SOURCE_KEY_MISSING');sourceKey=JSON.stringify(key);}
    }
    return {row_index:run.row_count+index+1,values:record.values,raw_record:raw,source_key:sourceKey};
   });
   const keys=mapped.flatMap(row=>row.source_key===null?[]:[row.source_key]);if(new Set(keys).size!==keys.length)throw new DomainError('同一获取范围内存在重复源内主键。',422,'DATA_SOURCE_KEY_DUPLICATE');
   if(keys.length){
    // An incremental run's chain includes its committed base version: a re-read of an existing row is
    // rejected instead of silently applying an unsupported upsert.
    const duplicate=run.checkpoint.baseRunId
      ?rows<{n:number}>(await tx.execute(sql`with recursive chain(id,base) as (select id,(checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${id}::uuid union all select r.id,(r.checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs r join chain c on r.id=c.base where r.workspace_id=${this.config.workspaceId}) select count(*)::int as n from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id in (select id from chain) and source_key in (select jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb))`))
      :rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${id}::uuid and source_key in (select jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb))`));
    if(duplicate[0]!.n)throw new DomainError('分页结果重复了已获取的源内主键。',422,'DATA_SOURCE_KEY_DUPLICATE');
   }
   if(mapped.length)await tx.execute(sql`insert into metaontoos_data.integration_run_rows(workspace_id,run_id,row_index,values,raw_record,source_key) select ${this.config.workspaceId},${id}::uuid,r.row_index,r.values,r.raw_record,r.source_key from jsonb_to_recordset(${JSON.stringify(mapped)}::jsonb) as r(row_index integer,values jsonb,raw_record jsonb,source_key text)`);
   const incremental=run.checkpoint.incremental&&page.incremental
    ?{from:run.checkpoint.incremental.from,to:{lastValue:page.incremental.lastValue,lastKey:page.incremental.lastKey},rows:run.checkpoint.incremental.rows+mapped.length,checkpoint:{lastValue:page.incremental.lastValue,lastKey:page.incremental.lastKey},cursor:page.nextCursor}
    :run.checkpoint.incremental;
   const checkpoint:RunCheckpoint={index:run.checkpoint.index+1,cursor:page.nextCursor,seenCursors:[...run.checkpoint.seenCursors,...(run.checkpoint.cursor===null?[]:[run.checkpoint.cursor])],columns:mergeColumns(run.checkpoint.columns,projected.columns),done:page.done,...(run.checkpoint.createdAgainstRunId!==undefined?{createdAgainstRunId:run.checkpoint.createdAgainstRunId}:{}),...(run.checkpoint.baseRunId?{baseRunId:run.checkpoint.baseRunId,baseRows}:{}),...(incremental?{incremental}:{}),...(run.checkpoint.drift?{drift:run.checkpoint.drift}:{}),...(run.checkpoint.contract?{contract:run.checkpoint.contract}:{}),...(partition?{partition:{...partition,kept:(run.checkpoint.partition?.kept??0)+mapped.length,dropped:(run.checkpoint.partition?.dropped??0)+(filtered?.dropped??0)}}:{})};
   const [result]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set checkpoint=${JSON.stringify(checkpoint)}::jsonb,page_count=page_count+1,row_count=row_count+${mapped.length},total_bytes=total_bytes+${projectedBytes},response_bytes=response_bytes+${page.bytes},elapsed_ms=greatest(elapsed_ms,least(60000,greatest(0,60000-ceil(extract(epoch from(attempt_deadline-clock_timestamp()))*1000)::int))),revision=revision+1,lease_until=clock_timestamp()+interval '20 seconds' where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));this.withinDeadline(result!);return result!;
  },view.kind==='sync');
 }
 async succeed(id:string,owner:string):Promise<DataIntegrationRun>{const view=await this.getRun(id);return this.transaction(this.action(view),async(tx,state)=>{
  const run=await this.run(tx,id,true);if(run.actor_id!==this.actor()||run.lease_owner!==owner||run.status!=='running'||run.cancel_requested)throw new DomainError('数据运行已取消或中断。',409,'DATA_RUN_CANCELLED');
  const dataset=await this.dataset(tx,run.dataset_id,true);await this.admission(tx,state,dataset,run);
  this.assertIncrementalBase(run,dataset.current_run_id);
  this.withinDeadline(run);
  if(!run.checkpoint.done)throw new DomainError('获取范围尚未完整结束，不能提交数据版本。',409,'DATA_RUN_INCOMPLETE');
  // The checkpoint and the accepted structure baseline move in the same transaction as the run
  // version. A failed run never reaches this update, so the previous checkpoint stays authoritative.
  const checkpoint=run.checkpoint.incremental?.checkpoint??null,observed=run.checkpoint.drift?.observed??null;
  const checkpointJson=checkpoint?JSON.stringify(checkpoint):null,observedJson=observed?JSON.stringify(observed):null;
  const columns=run.checkpoint.baseRunId?mergeColumns(dataset.current_columns,run.checkpoint.columns):run.checkpoint.columns;
  // A zero-row partition is recorded as a successful, explicitly empty partition.
  const finalCheckpoint:RunCheckpoint=run.snapshot.partition?{...run.checkpoint,partition:{...run.snapshot.partition,kept:run.row_count,dropped:run.checkpoint.partition?.dropped??0,emptyPartition:run.row_count===0}}:run.checkpoint;
  await tx.execute(sql`update metaontoos_data.integration_datasets set current_run_id=case when ${run.kind}='sync' then ${id}::uuid else current_run_id end,last_query_run_id=case when ${run.kind}='query' then ${id}::uuid else last_query_run_id end,current_count=${run.row_count},current_columns=${JSON.stringify(columns)}::jsonb,payload=payload||case when ${checkpointJson}::jsonb is not null then jsonb_build_object('checkpoint',${checkpointJson}::jsonb) else '{}'::jsonb end||case when ${observedJson}::jsonb is not null then jsonb_build_object('schema',${observedJson}::jsonb) else '{}'::jsonb end,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${run.dataset_id}`);
  const [result]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set checkpoint=${JSON.stringify(finalCheckpoint)}::jsonb,status='succeeded',complete=true,resumable=false,error=null,revision=revision+1,finished_at=clock_timestamp(),lease_until=clock_timestamp(),elapsed_ms=greatest(elapsed_ms,least(60000,greatest(0,60000-ceil(extract(epoch from(attempt_deadline-clock_timestamp()))*1000)::int))) where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
  this.withinDeadline(result!);
  await appendRunEvent(tx,this.config.workspaceId,result!,'COMPLETE');
  return runView(result!);
 },view.kind==='sync');}
 /** Persist a structure comparison before the run either continues or fails closed. */
 async recordDrift(id:string,owner:string,drift:DataSchemaDriftReport):Promise<RunRow>{
  integrationUuid(id);
  const result=await this.connection.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
   const [row]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set checkpoint=jsonb_set(checkpoint,'{drift}',${JSON.stringify(drift)}::jsonb,true),revision=revision+1,lease_until=clock_timestamp()+interval '20 seconds' where workspace_id=${this.config.workspaceId} and id=${id}::uuid and lease_owner=${owner}::uuid and actor_id=${this.actor()} and status in('pending','running') returning *`));
   return row;
  });
  if(!result)throw new DomainError('数据运行已取消或中断。',409,'DATA_RUN_CANCELLED');
  return result;
 }
 /** Persist a contract comparison separately from drift evidence; neither report overwrites the other. */
 async recordContract(id:string,owner:string,contract:DataContractComparison):Promise<RunRow>{
  integrationUuid(id);
  const result=await this.connection.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
   const [row]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set checkpoint=jsonb_set(checkpoint,'{contract}',${JSON.stringify(contract)}::jsonb,true),revision=revision+1,lease_until=clock_timestamp()+interval '20 seconds' where workspace_id=${this.config.workspaceId} and id=${id}::uuid and lease_owner=${owner}::uuid and actor_id=${this.actor()} and status in('pending','running') returning *`));
   return row;
  });
  if(!result)throw new DomainError('数据运行已取消或中断。',409,'DATA_RUN_CANCELLED');
  return result;
 }
 async fail(id:string,owner:string,status:'failed'|'interrupted'|'cancelled',error:{code:string;message:string},resumable:boolean,elapsedMs:number):Promise<void>{
  // Operational termination must be recorded even if the actor was revoked during the request.
  await this.connection.db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
   const [updated]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set status=case when cancel_requested then 'cancelled' else ${status} end,error=${JSON.stringify(error)}::jsonb,resumable=case when cancel_requested then false else ${resumable} end,complete=false,revision=revision+1,finished_at=clock_timestamp(),lease_until=clock_timestamp(),elapsed_ms=greatest(elapsed_ms,least(60000,greatest(0,60000-ceil(extract(epoch from(attempt_deadline-clock_timestamp()))*1000)::int))) where workspace_id=${this.config.workspaceId} and id=${id}::uuid and lease_owner=${owner}::uuid and status in('pending','running') returning *`));
   if(updated){
    await appendRunEvent(tx,this.config.workspaceId,updated,updated.status==='cancelled'?'ABORT':'FAIL');
    // Only a real failure/interruption alerts; an operator cancellation is not an incident.
    if(updated.status!=='cancelled'){
     const [dataset]=rows<{name:string|null}>(await tx.execute(sql`select payload->>'name' as name from metaontoos_data.integration_datasets where workspace_id=${this.config.workspaceId} and id=${updated.dataset_id}`));
     const mode=await readNotificationMode(tx,this.config.workspaceId);
     await writeRunFailedNotification(tx,this.config.workspaceId,updated,dataset?.name??'',mode);
    }
   }
  });
 }
 async cancel(id:string,value:unknown):Promise<DataIntegrationRun>{integrationUuid(id);const input=integrationObject(value,['revision']),revision=integrationRevision(input.revision),view=await this.getRun(id);
  return this.transaction(this.action(view),async tx=>{const run=await this.run(tx,id,true);if(run.actor_id!==this.actor())throw new DomainError('仅运行发起人可以取消此运行。',403,'FORBIDDEN');if(revision>Number(run.revision))integrationConflict();if(!['pending','running'].includes(run.status))return runView(run);
   const [result]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set cancel_requested=true,status='cancelled',complete=false,resumable=false,finished_at=now(),lease_until=now(),revision=revision+1,error=jsonb_build_object('code','DATA_RUN_CANCELLED','message','运行已取消，未更新可用版本。') where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
   await appendRunEvent(tx,this.config.workspaceId,result!,'ABORT');
   return runView(result!);
  },view.kind==='sync');
 }
 async resume(id:string,value:unknown,owner:string):Promise<DataIntegrationRun>{integrationUuid(id);const input=integrationObject(value,['revision']),revision=integrationRevision(input.revision),view=await this.getRun(id);
  return this.transaction(this.action(view),async(tx,state)=>{await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${this.config.workspaceId+':integration-runs'},0))`);const run=await this.run(tx,id,true);
   if(run.actor_id!==this.actor())throw new DomainError('仅运行发起人可以恢复此运行。',403,'FORBIDDEN');if(Number(run.revision)!==revision)integrationConflict();if(!runView(run).canResume||run.elapsed_ms>=integrationLimits.runMs)throw new DomainError('此运行不支持从原检查点恢复，请核对后新建运行。',409,'DATA_RUN_NOT_RESUMABLE');
   const dataset=await this.dataset(tx,run.dataset_id,true);await this.admission(tx,state,dataset,run);this.assertIncrementalBase(run,dataset.current_run_id);
   const [running]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${run.dataset_id} and status in('pending','running') limit 1`));if(running)throw new DomainError('此数据集已有未完成运行，请先查看或取消。',409,'DATA_DATASET_RUNNING');
   const [active]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and status in('pending','running')`));if(active!.n>=integrationLimits.active)throw new DomainError('工作区同时运行数量已达上限。',409,'DATA_RUN_CONCURRENCY');
   const [result]=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set status='pending',attempt=attempt+1,error=null,resumable=false,finished_at=null,cancel_requested=false,revision=revision+1,lease_owner=${owner}::uuid,lease_until=clock_timestamp()+interval '20 seconds',attempt_deadline=clock_timestamp()+(60000-elapsed_ms)*interval '1 millisecond' where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));return runView(result!);
  },view.kind==='sync');
 }
}
