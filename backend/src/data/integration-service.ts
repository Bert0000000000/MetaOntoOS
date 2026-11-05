import {randomUUID} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import type {DataConnectorCapability,DataConnectorRef,DataContractComparison,DataHttpConfig,DataIntegrationRun,DataIntegrationService,DataPostgresCheck,DataPostgresConfig,DataPostgresSelection,DataSchemaDriftReport,DataSourceInspection} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {DataIntegrationRepository} from './integration-repository.ts';
import {DataIntegrationRunStore} from './integration-runs.ts';
import {ScheduleDispatchStore} from './scheduler-store.ts';
import {SourceOperationStore} from './source-operation-store.ts';
import {BackfillStore} from './backfill-store.ts';
import {EventOutboxStore} from './event-store.ts';
import {MetadataChangeStore} from './metadata-change-store.ts';
import {partitionRequestId} from './dataset-partition.ts';
import {readHttpPage} from './http-transport.ts';
import {discoverHttpFields,projectHttpRecords} from './http-domain.ts';
import {postgresFieldColumns,validatePostgresConfig,validatePostgresSelection} from './postgres-domain.ts';
import {inspectPostgres,readPostgresIncrementalPage,readPostgresPage} from './postgres-transport.ts';
import {datasetSchemaSnapshot,detectPostgresDrift} from './postgres-incremental.ts';
import {compareContract,describeContractChanges,schemaSnapshot} from './dataset-contract.ts';
import type {RunRow} from './integration-records.ts';
import {connectorCapability,connectorCatalog,sourceConnectorType} from './connector-capabilities.ts';
import {integrationObject,integrationUuid,integrationDatasetId,integrationRevision,integrationLimits,datasetSchedules,scheduleRequestId} from './integration-records.ts';
import {connectorMetricLabel,recordDataRun,recordSchemaDrift} from '../observability/metrics.ts';
/** The external scheduler may echo the slot it saw; only a real instant is accepted. */
function scheduleInstant(value:unknown):string{
 if(typeof value!=='string'||value.length>40||!Number.isFinite(Date.parse(value)))throw new DomainError('调度槽位时间无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 return new Date(Date.parse(value)).toISOString();
}

export class DataIntegrationRuntime {
 readonly owner=randomUUID();private closing=false;private readonly tasks=new Map<string,{controller:AbortController;promise:Promise<void>;queued?:((signal:AbortSignal)=>Promise<void>);sourceId?:string;datasetId?:string}>();
 schedule(key:string,work:(signal:AbortSignal)=>Promise<void>){if(this.closing)return;const old=this.tasks.get(key);if(old){old.queued=work;return;}if(this.tasks.size>=8)throw new DomainError('数据执行器当前繁忙，请稍后恢复运行。',503,'DATA_EXECUTOR_BUSY');
  const controller=new AbortController(),task:{controller:AbortController;promise:Promise<void>;queued?:((signal:AbortSignal)=>Promise<void>)}={controller,promise:Promise.resolve()};
  task.promise=Promise.resolve().then(()=>work(controller.signal)).finally(()=>{this.tasks.delete(key);if(task.queued&&!this.closing)this.schedule(key,task.queued);});this.tasks.set(key,task);void task.promise.catch(()=>{});
 }
 cancel(key:string){this.tasks.get(key)?.controller.abort();}
 tag(key:string,sourceId:string,datasetId:string){const task=this.tasks.get(key);if(task){task.sourceId=sourceId;task.datasetId=datasetId;}}
 cancelSource(workspace:string,id:string){for(const [key,task]of this.tasks)if(key.startsWith(workspace+':')&&task.sourceId===id)task.controller.abort();}
 cancelDataset(workspace:string,id:string){for(const [key,task]of this.tasks)if(key.startsWith(workspace+':')&&task.datasetId===id)task.controller.abort();}
 isClosing(){return this.closing;}
 async close(){this.closing=true;for(const task of this.tasks.values())task.controller.abort();await Promise.allSettled([...this.tasks.values()].map(t=>t.promise));this.tasks.clear();}
}
export class DataIntegrationServiceImpl implements DataIntegrationService {
 private readonly runStore:DataIntegrationRunStore;
 private readonly operationStore:SourceOperationStore;
 private readonly dispatchStore:ScheduleDispatchStore;
 private readonly backfillStore:BackfillStore;
 private readonly eventStore:EventOutboxStore;
 private readonly metadataStore:MetadataChangeStore;
 constructor(private readonly repo:DataIntegrationRepository,private readonly runtime:DataIntegrationRuntime,private readonly config:RuntimeConfig,private readonly assertSession:()=>Promise<void>=async()=>{}){this.runStore=new DataIntegrationRunStore(config,repo.connection,repo.sessionEvidence);this.operationStore=new SourceOperationStore(config,repo.connection,repo.sessionEvidence);this.dispatchStore=new ScheduleDispatchStore(config,repo.connection,repo.sessionEvidence);this.backfillStore=new BackfillStore(config,repo.connection,repo.sessionEvidence);this.eventStore=new EventOutboxStore(config,repo.connection,repo.sessionEvidence);this.metadataStore=new MetadataChangeStore(config,repo,repo.connection,repo.sessionEvidence);}
 sources:DataIntegrationService['sources']=()=>this.repo.sources();
 createSource:DataIntegrationService['createSource']=input=>this.repo.createSource(input);
 saveSource:DataIntegrationService['saveSource']=async(id,input)=>{const source=await this.repo.saveSource(id,input);if(source.status==='disabled')this.runtime.cancelSource(this.config.workspaceId,id);return source;};
 invokeSourceOperation:DataIntegrationService['invokeSourceOperation']=(id,operationId,input)=>this.operationStore.invoke(id,operationId,input);
 sourceOperationReceipts:DataIntegrationService['sourceOperationReceipts']=(id,operationId,query)=>this.operationStore.list(id,operationId,query??{});
 sourceOperationReceipt:DataIntegrationService['sourceOperationReceipt']=(id,operationId,requestId)=>this.operationStore.read(id,operationId,requestId);
 reconcileSourceOperation:DataIntegrationService['reconcileSourceOperation']=(id,operationId,input)=>this.operationStore.reconcile(id,operationId,input);
 connectors:DataIntegrationService['connectors']=async()=>connectorCatalog();
 postgresSources:DataIntegrationService['postgresSources']=()=>this.repo.postgresSources();
 specPostgresConfig:DataIntegrationService['specPostgresConfig']=async input=>{
  integrationObject(input,['config']);
  const config=validatePostgresConfig(input.config);
  return {connector:{type:'postgresql',version:1} as DataConnectorRef,config,capabilities:connectorCapability('postgresql') as DataConnectorCapability};
 };
 createPostgresSource:DataIntegrationService['createPostgresSource']=input=>this.repo.createPostgresSource(input);
 savePostgresSource:DataIntegrationService['savePostgresSource']=async(id,input)=>{const source=await this.repo.savePostgresSource(id,input);if(source.status==='disabled')this.runtime.cancelSource(this.config.workspaceId,id);return source;};
 checkPostgresSource:DataIntegrationService['checkPostgresSource']=async(id,input,signal)=>{
  integrationUuid(id);integrationObject(input,['revision']);const revision=integrationRevision(input.revision),admitted=await this.repo.inspectionSource(id,revision);
  if(admitted.source.connector?.type!=='postgresql')throw new DomainError('此来源不是数据库连接器。',422,'DATA_CONNECTOR_MISMATCH');
  const authorized=await this.repo.authorizeSourceSend(id,revision),inspected=await inspectPostgres(admitted.source.config as DataPostgresConfig,this.config.dataNetwork,authorized.secret!,signal??AbortSignal.timeout(15000));
  await this.assertSession();
  return this.repo.saveInspection(id,{sourceId:id,revision,credentialVersion:authorized.version,checkedAt:new Date().toISOString(),fields:[],sampleCount:0,columns:[],rows:[],connector:'postgresql',serverVersion:inspected.serverVersion,readOnly:inspected.readOnly,canRead:inspected.canRead,tables:inspected.tables,capabilities:connectorCapability('postgresql')});
 };
 discoverPostgresSource:DataIntegrationService['discoverPostgresSource']=async(id,input,signal)=>{
  integrationUuid(id);integrationObject(input,['revision']);const revision=integrationRevision(input.revision),admitted=await this.repo.inspectionSource(id,revision);
  if(admitted.source.connector?.type!=='postgresql')throw new DomainError('此来源不是数据库连接器。',422,'DATA_CONNECTOR_MISMATCH');
  const check=admitted.source.check as DataPostgresCheck|null;
  if(check&&check.revision===revision&&check.credentialVersion===admitted.credentialVersion&&Array.isArray(check.tables))return {sourceId:id,revision,credentialVersion:admitted.credentialVersion,checkedAt:check.checkedAt,serverVersion:check.serverVersion,readOnly:check.readOnly,canRead:check.canRead,tables:check.tables,capabilities:connectorCapability('postgresql')};
  await this.checkPostgresSource!(id,input,signal);
  const refreshed=(await this.repo.inspectionSource(id,revision)).source.check as DataPostgresCheck;
  return {sourceId:id,revision,credentialVersion:refreshed.credentialVersion,checkedAt:refreshed.checkedAt,serverVersion:refreshed.serverVersion,readOnly:refreshed.readOnly,canRead:refreshed.canRead,tables:refreshed.tables,capabilities:connectorCapability('postgresql')};
 };
 datasets:DataIntegrationService['datasets']=()=>this.repo.datasets();
 schedules:DataIntegrationService['schedules']=()=>this.repo.schedules();
 scheduleDispatches:DataIntegrationService['scheduleDispatches']=(query={})=>this.dispatchStore.list(query);
 cancelScheduleDispatch:DataIntegrationService['cancelScheduleDispatch']=(datasetId,input)=>this.dispatchStore.cancel(datasetId,input??{});
 retryScheduleDispatch:DataIntegrationService['retryScheduleDispatch']=input=>this.dispatchStore.retry(input);
 /**
  * Execute the current due slot through the existing idempotent startRun. A retry for a slot
  * whose run already exists returns that run, even after a success advanced the next slot.
  */
 runSchedule:DataIntegrationService['runSchedule']=async(input)=>{
  const body=integrationObject(input,['datasetId','expectedDueAt']),datasetId=integrationDatasetId(body.datasetId);
  const expected=body.expectedDueAt===undefined?undefined:scheduleInstant(body.expectedDueAt),state=await this.repo.scheduleState(datasetId);
  if(expected!==undefined){const existing=await this.repo.scheduledRun(scheduleRequestId(datasetId,expected));if(existing)return existing;}
  if(!state.enabled)throw new DomainError('该数据集未启用定时同步。',409,'SCHEDULE_DISABLED');
  const [item]=datasetSchedules([{id:state.datasetId,name:state.name,intervalMinutes:state.intervalMinutes,lastSuccessAt:state.lastSuccessAt}],new Date()).items;
  if(expected!==undefined&&Date.parse(expected)!==Date.parse(item.slot))throw new DomainError('调度槽位已变化，请重新读取到期列表。',409,'SCHEDULE_SLOT_STALE');
  if(!item.due)throw new DomainError('调度尚未到期，未创建运行。',409,'SCHEDULE_NOT_DUE');
  return this.startRun!(datasetId,{requestId:item.requestId,revision:state.revision,kind:'sync'});
 };
 runs:DataIntegrationService['runs']=(query,_signal)=>this.repo.listRuns({page:query?.page??1,pageSize:query?.pageSize??20,datasetId:query?.datasetId,status:query?.status});
 createDataset:DataIntegrationService['createDataset']=input=>this.repo.createDataset(input);
 saveDataset:DataIntegrationService['saveDataset']=async(id,input)=>{const detail=await this.repo.saveDataset(id,input);if(detail.dataset.status==='disabled')this.runtime.cancelDataset(this.config.workspaceId,id);return detail;};
 getDataset:DataIntegrationService['getDataset']=id=>this.repo.getDataset(id);
 rows:DataIntegrationService['rows']=(id,input)=>this.repo.rows(id,input);
 partitions:DataIntegrationService['partitions']=(id,query)=>this.repo.partitions(id,query??{});
 createBackfill:DataIntegrationService['createBackfill']=async(id,input)=>{const backfill=await this.backfillStore.create(id,input);if(backfill.state==='queued')this.scheduleBackfill(backfill.id);return backfill;};
 getBackfill:DataIntegrationService['getBackfill']=id=>this.backfillStore.get(id);
 backfills:DataIntegrationService['backfills']=(id,query)=>this.backfillStore.list(id,query??{});
 allBackfills:DataIntegrationService['allBackfills']=(query={})=>this.backfillStore.listAll(query);
 retryBackfill:DataIntegrationService['retryBackfill']=async id=>{const backfill=await this.backfillStore.retry(id);this.scheduleBackfill(backfill.id);return backfill;};
 // OpenLineage outbox: list/detail/export are read-only, replay is an explicit write action.
 events:DataIntegrationService['events']=(query={})=>this.eventStore.list(query);
 event:DataIntegrationService['event']=id=>this.eventStore.read(id);
 exportEvents:DataIntegrationService['exportEvents']=(query={})=>this.eventStore.export(query);
 replayEvent:DataIntegrationService['replayEvent']=id=>this.eventStore.replay(id);
 // Metadata change governance: proposals, the append-only log and the derived projection.
 metadataProposals:DataIntegrationService['metadataProposals']=(query={})=>this.metadataStore.proposals(query);
 metadataProposal:DataIntegrationService['metadataProposal']=id=>this.metadataStore.proposal(id);
 createMetadataProposal:DataIntegrationService['createMetadataProposal']=input=>this.metadataStore.create(input);
 approveMetadataProposal:DataIntegrationService['approveMetadataProposal']=id=>this.metadataStore.approve(id);
 rejectMetadataProposal:DataIntegrationService['rejectMetadataProposal']=(id,input)=>this.metadataStore.reject(id,input);
 applyMetadataProposal:DataIntegrationService['applyMetadataProposal']=(id,input)=>this.metadataStore.apply(id,input??{});
 metadataChangesLog:DataIntegrationService['metadataChangesLog']=(query={})=>this.metadataStore.log(query);
 metadataChangesProjection:DataIntegrationService['metadataChangesProjection']=(query={})=>this.metadataStore.projection(query);
 rebuildMetadataChanges:DataIntegrationService['rebuildMetadataChanges']=(input={})=>this.metadataStore.rebuild(input);
 replayMetadataChange:DataIntegrationService['replayMetadataChange']=id=>this.metadataStore.replay(id);
 cancelBackfill:DataIntegrationService['cancelBackfill']=async id=>{
  const {runIds}=await this.backfillStore.cancel(id);
  // Running partitions keep the existing cancellation semantics; a terminal run is left as-is.
  for(const runId of runIds){try{const run=await this.runStore.getRun(runId);await this.runStore.cancel(runId,{revision:run.revision});}catch{/* the run path keeps its own terminal evidence */}}
  this.runtime.cancel(this.key('backfill:'+id));
  return this.backfillStore.get(id);
 };
 runQualityCheck:DataIntegrationService['runQualityCheck']=(id,input)=>this.repo.runQualityCheck(id,input);
 qualityCheck:DataIntegrationService['qualityCheck']=id=>this.repo.latestQualityCheck(id);
 runSloEvaluation:DataIntegrationService['runSloEvaluation']=(id,input)=>this.repo.runSloEvaluation(id,input);
 sloEvaluations:DataIntegrationService['sloEvaluations']=id=>this.repo.sloEvaluations(id);
 importFiles:DataIntegrationService['importFiles']=(input,signal)=>this.repo.importFiles(input,signal);
 getRun:DataIntegrationService['getRun']=async id=>{integrationUuid(id);await this.runStore.getRun(id);await this.repo.recoverExpiredRuns();return this.runStore.getRun(id);};
 runEvidence:DataIntegrationService['runEvidence']=id=>this.runStore.evidence(id);
 inspectSource:DataIntegrationService['inspectSource']=async(id,input,signal)=>{
  integrationUuid(id);integrationObject(input,['revision']);const revision=integrationRevision(input.revision),admitted=await this.repo.inspectionSource(id,revision);
  if(admitted.source.connector?.type!=='http-json')throw new DomainError('此来源不是 HTTP 连接器，请使用数据库来源检查接口。',422,'DATA_CONNECTOR_MISMATCH');
  let credentialVersion=admitted.credentialVersion;
  const page=await readHttpPage(admitted.source.config as DataHttpConfig,{policy:this.config.dataNetwork,position:{index:0,cursor:null},signal:signal??AbortSignal.timeout(12000),beforeSend:async()=>{await this.assertSession();const auth=await this.repo.authorizeSourceSend(id,revision);credentialVersion=auth.version;return auth.secret;}});
  const fields=discoverHttpFields(page.records.slice(0,20));
  const projected=fields.length?projectHttpRecords(page.records.slice(0,20),fields):{columns:[],rows:page.records.slice(0,20).map((_record,index)=>({row:index+1,values:[]}))};
  const result:DataSourceInspection={sourceId:id,revision,credentialVersion,checkedAt:new Date().toISOString(),fields,sampleCount:Math.min(page.records.length,20),columns:projected.columns,rows:projected.rows,connector:'http-json',capabilities:connectorCapability('http-json')};await this.assertSession();return this.repo.saveInspection(id,result);
 };
 private key(id:string){return this.config.workspaceId+':'+id;}
 private schedule(id:string){this.runtime.schedule(this.key(id),signal=>this.execute(id,signal));}
 private scheduleBackfill(id:string){this.runtime.schedule(this.key('backfill:'+id),signal=>this.executeBackfill(id,signal));}
 /** Poll the run center until the partition run is terminal; the run owns its own limits. */
 private async awaitRun(runId:string,signal:AbortSignal):Promise<DataIntegrationRun>{
  for(let attempt=0;attempt<6000;attempt++){
   signal.throwIfAborted();
   const run=await this.getRun(runId);
   if(!['pending','running'].includes(run.status))return run;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw new DomainError('回填分区运行超时，结果尚未确认。',409,'BACKFILL_RUN_TIMEOUT');
 }
 /**
  * Serial backfill: one partition at a time through the existing idempotent run path. A failed
  * partition is recorded and does not stop later partitions; a cancelled request creates no new
  * partition run and keeps `cancelled` instead of being overwritten by a later outcome.
  */
 private async executeBackfill(id:string,signal:AbortSignal):Promise<void>{
  try{
   const started=await this.backfillStore.begin(id);if(!started)return;
   for(const planned of started.summary){
    if(planned.status==='succeeded')continue;
    if(signal.aborted)throw new DomainError('回填已取消。',409,'DATA_RUN_CANCELLED');
    const current=await this.backfillStore.get(id);if(current.state==='cancelled')return;
    const entry=current.summary.find(item=>item.key===planned.key);if(!entry||entry.status==='succeeded')continue;
    let run;
    try{
     const detail=await this.repo.getDataset(started.datasetId),kind=detail.dataset.mode==='copy'?'sync' as const:'query' as const;
     run=await this.startRun!(started.datasetId,{requestId:partitionRequestId(started.datasetId,planned.key,entry.attempt),revision:detail.dataset.revision,kind,partitionKey:planned.key});
    }catch(error){
     const code=error instanceof DomainError?error.code:'BACKFILL_RUN_CREATE_FAILED';
     await this.backfillStore.record(id,planned.key,{status:'failed',runId:null,rowCount:null,errorCode:code});continue;
    }
    await this.backfillStore.record(id,planned.key,{status:'running',runId:run.id,errorCode:null});
    const outcome=await this.awaitRun(run.id,signal),latest=await this.backfillStore.get(id);
    if(latest.state==='cancelled'){
     await this.backfillStore.record(id,planned.key,{status:outcome.status==='succeeded'?'succeeded':'cancelled',runId:run.id,rowCount:outcome.status==='succeeded'?outcome.rowCount:null,errorCode:outcome.status==='succeeded'?null:'DATA_RUN_CANCELLED'});
     return;
    }
    const succeeded=outcome.status==='succeeded';
    await this.backfillStore.record(id,planned.key,{status:succeeded?'succeeded':'failed',runId:run.id,rowCount:succeeded?outcome.rowCount:null,errorCode:succeeded?null:outcome.error?.code??'DATA_RUN_FAILED'});
   }
   await this.backfillStore.finish(id);
  }catch(error){
   const code=error instanceof DomainError?error.code:'BACKFILL_FAILED';
   await this.backfillStore.fail(id,code).catch(()=>undefined);
  }
 }
 startRun:DataIntegrationService['startRun']=async(id,input)=>{integrationDatasetId(id);integrationObject(input,['requestId','revision','kind','acknowledgeDrift','partitionKey']);integrationUuid(input.requestId);integrationRevision(input.revision);if(!['sync','query'].includes(input.kind))throw new DomainError('运行方式无效。',422,'INVALID_DATA_RUN_KIND');await this.repo.transaction(input.kind==='sync'?'write':'read',async()=>true,input.kind==='sync');await this.repo.recoverExpiredRuns();const run=await this.runStore.createRun(id,input,this.runtime.owner);if(['pending','running'].includes(run.status))this.schedule(run.id);return run;};
 cancelRun:DataIntegrationService['cancelRun']=async(id,input)=>{const run=await this.runStore.cancel(id,input);this.runtime.cancel(this.key(id));return run;};
 resumeRun:DataIntegrationService['resumeRun']=async(id,input)=>{integrationUuid(id);integrationObject(input,['revision']);integrationRevision(input.revision);await this.runStore.getRun(id);await this.repo.recoverExpiredRuns();const run=await this.runStore.resume(id,input,this.runtime.owner);this.schedule(id);return run;};
 /**
  * Compare a fresh discovery with both the pinned drift baseline and the pinned contract.
  * Drift answers "what changed since the last accepted version"; the contract answers "does this
  * still match the explicitly approved structure". Both reports are kept side by side.
  */
 private async inspectStructure(run:RunRow,signal:AbortSignal):Promise<{drift:DataSchemaDriftReport|null;contract:DataContractComparison|null}>{
  const baseline=run.snapshot.postgresSchema,selection=run.snapshot.postgres;
  if(!baseline||!selection)return {drift:null,contract:null};
  const source=run.snapshot.source,secret=await this.runStore.authorizeSend(run.id,this.runtime.owner);
  const inspection=await inspectPostgres(source.config as DataPostgresConfig,this.config.dataNetwork,secret!,signal);
  const table=inspection.tables.find(item=>item.schema===selection.schema&&item.name===selection.table);
  const observed=table?datasetSchemaSnapshot(table):null,checkedAt=new Date().toISOString();
  const drift=detectPostgresDrift(baseline,observed,{
   acknowledgeDrift:run.snapshot.acknowledgeDrift===true,
   selectedColumns:postgresFieldColumns(run.snapshot.fields,{schema:baseline.schema,name:baseline.table,columns:baseline.columns,primaryKey:baseline.primaryKey}),
   incrementalColumn:run.snapshot.incremental?.config.column??null,
   checkedAt,
  });
  const contract=run.snapshot.contract?compareContract(run.snapshot.contract,observed?schemaSnapshot(observed):{columns:[],primaryKey:[]},{checkedAt,source:'sync'}):null;
  return {drift,contract};
 }
 /** Only a date watermark has an unambiguous wall-clock position; numeric/string kinds emit no lag. */
 private incrementalLagSeconds(run:RunRow):number|null{
  const evidence=run.checkpoint.incremental?.checkpoint,incremental=run.snapshot.incremental;
  if(!evidence||!incremental||incremental.config.kind!=='date')return null;
  const at=Date.parse(String(evidence.lastValue));
  return Number.isFinite(at)?Math.max(0,(Date.now()-at)/1000):null;
 }
 private async execute(id:string,externalSignal:AbortSignal):Promise<void>{const startedAt=Date.now();let pageStarted=Date.now(),run:RunRow|null=null,outcome:'succeeded'|'failed'|'cancelled'|'interrupted'|null=null;
  try{
   run=await this.runStore.execution(id,this.runtime.owner);if(!run)return;
   this.runtime.tag(this.key(id),run.snapshot.source.id,run.dataset_id);
   const remaining=Math.min(integrationLimits.runMs-run.elapsed_ms,new Date(run.attempt_deadline).getTime()-Date.now());if(remaining<=0)throw new DomainError('运行执行时间预算已耗尽。',422,'DATA_RUN_LIMIT');
   const signal=AbortSignal.any([externalSignal,AbortSignal.timeout(remaining)]);
   let driftChecked=false;
   for(;;){
    if(signal.aborted)throw new DomainError('数据运行已取消或超过执行时限。',409,'DATA_RUN_CANCELLED');
    if(run.checkpoint.done){await this.assertSession();await this.runStore.succeed(id,this.runtime.owner);outcome='succeeded';break;}
    pageStarted=Date.now();
    const source=run.snapshot.source;let page:{records:unknown[];nextCursor:string|null;done:boolean;bytes:number;incremental?:{lastValue:string;lastKey:string[]}|null};
    if(sourceConnectorType(source)==='postgresql'){
      const selection=run.snapshot.postgres as DataPostgresSelection|undefined,check=source.check as DataPostgresCheck|null;
      if(!selection||!check||!Array.isArray(check.tables))throw new DomainError('数据库数据集的来源检查已失效，请重新检查来源。',409,'DATA_SOURCE_CHECK_REQUIRED');
      if(!driftChecked){
       driftChecked=true;
       const checked=await this.inspectStructure(run,signal),drift=checked.drift;
       if(drift){
        run=await this.runStore.recordDrift(id,this.runtime.owner,drift);
        if(drift.blocking||drift.reasons.length>0)recordSchemaDrift(drift.blocking);
       }
       if(checked.contract){
        run=await this.runStore.recordContract(id,this.runtime.owner,checked.contract);
        if(checked.contract.result==='BREAKING')throw new DomainError('数据契约检测到破坏性结构变更：'+describeContractChanges(checked.contract)+'。本次运行未读取数据；请重新保存数据集并显式批准后再同步。',422,'CONTRACT_BREAKING_REQUIRES_APPROVAL');
       }
       if(drift?.blocking)throw new DomainError('来源结构已变化，本次运行未读取数据；请核对受影响列后再运行。'+drift.reasons.join('；'),422,'SCHEMA_DRIFT_BLOCKING');
      }
      const admitted=validatePostgresSelection(selection,check.tables),incremental=run.snapshot.incremental;
      const columns=[...new Set([...postgresFieldColumns(run.snapshot.fields,admitted.table),...admitted.selection.keyColumns,...(incremental?[incremental.watermark.name]:[])])];
      if(incremental)page=await readPostgresIncrementalPage({config:source.config as DataPostgresConfig,policy:this.config.dataNetwork,table:{schema:admitted.selection.schema,table:admitted.selection.table},columns,pageSize:admitted.selection.pageSize,watermark:incremental.watermark,orderKeys:incremental.orderKeys,start:incremental.from,position:{index:run.checkpoint.index,cursor:run.checkpoint.incremental?.cursor??null},signal,beforeSend:async()=>{await this.assertSession();return this.runStore.authorizeSend(id,this.runtime.owner);}});
      else page=await readPostgresPage({config:source.config as DataPostgresConfig,policy:this.config.dataNetwork,table:{schema:admitted.selection.schema,table:admitted.selection.table},columns,keyColumns:admitted.selection.keyColumns,pageSize:admitted.selection.pageSize,fields:run.snapshot.fields,position:{index:run.checkpoint.index,cursor:run.checkpoint.cursor},signal,beforeSend:async()=>{await this.assertSession();return this.runStore.authorizeSend(id,this.runtime.owner);}});
    }else{
      page=await readHttpPage(source.config as DataHttpConfig,{policy:this.config.dataNetwork,position:{index:run.checkpoint.index,cursor:run.checkpoint.cursor},signal,beforeSend:async()=>{await this.assertSession();return this.runStore.authorizeSend(id,this.runtime.owner);}});
    }
    const projected=projectHttpRecords(page.records,run.snapshot.fields,run.row_count+1);
    await this.assertSession();run=await this.runStore.appendPage(id,this.runtime.owner,page,projected,Date.now()-pageStarted);pageStarted=Date.now();
    if(page.done){await this.assertSession();await this.runStore.succeed(id,this.runtime.owner);outcome='succeeded';break;}
   }
  }catch(error){
   const known=error instanceof DomainError,errorCode=known?error.code:'DATA_RUN_FAILED';
   const closing=this.runtime.isClosing(),cancelled=!closing&&(externalSignal.aborted||errorCode==='DATA_INTEGRATION_DISABLED');
   const status=closing?'interrupted':cancelled?'cancelled':'failed';
   const safe={code:closing?'DATA_RUN_INTERRUPTED':cancelled?'DATA_RUN_CANCELLED':errorCode,message:closing?'执行器关闭，本次运行中断，可核对检查点后恢复。':cancelled?'运行已取消，未更新可用版本。':known?error.message:'数据获取失败，未更新可用版本。'};
   const retryable=closing||['DATA_HTTP_TIMEOUT','DATA_HTTP_NETWORK_ERROR','DATA_HTTP_RATE_LIMITED','DATA_HTTP_UNAVAILABLE','DATA_POSTGRES_TIMEOUT','DATA_POSTGRES_LOCK_TIMEOUT','DATA_POSTGRES_UNAVAILABLE'].includes(errorCode);
   await this.runStore.fail(id,this.runtime.owner,status,safe,retryable,Date.now()-pageStarted);
   outcome=status;
  }finally{
   // Terminal-state instrumentation only: no dataset id, credential or error message enters a label.
   if(run&&outcome){
    const connector=connectorMetricLabel(sourceConnectorType(run.snapshot.source));
    if(connector)recordDataRun({connector,status:outcome,durationMs:Date.now()-startedAt,rowsIngested:outcome==='succeeded'?Math.max(0,run.row_count-(run.checkpoint.baseRows??0)):0,incrementalLagSeconds:outcome==='succeeded'?this.incrementalLagSeconds(run):null});
   }
  }
 }
}
