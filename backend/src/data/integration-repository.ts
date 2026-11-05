import {randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import {checkCredential} from '../shared/domain.ts';
import type {DataContractComparison,DataDatasetContract,DataDatasetDetail,DataDatasetInput,DataDatasetPartitionList,DataHttpSourceInput,DataIntegrationRun,DataIncrementalConfig,DataMetadataLogItem,DataQualityCheck,DataQualityCheckResult,DataQualityPolicy,DataQualityRule,DataSourceInspection,DataFileImportInput,DataFileImportResult,DataSourceList,DataHttpSource,DataPostgresSourceInput,DataPostgresSourceList,DataPostgresSource,DataPostgresSelection,DataPostgresTable,DataSloEvaluation,DataSloEvaluationList,DataSloEvaluationResult} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {partitionKey,validatePartitioningStructure} from './dataset-partition.ts';
import {parseRecognitionFiles} from '../recognition/parser.ts';
import {persistParsedData,boundedRecognitionFile,storedDataSet,parsedDataSetId} from './file-store.ts';
import {assetIdentity,rowsQuery,visibleColumns,projectRows,dataPermission} from './domain.ts';
import {validateSourceInput,validateDatasetInput} from './http-domain.ts';
import {validatePostgresSourceInput,validatePostgresSelection,postgresFieldColumns} from './postgres-domain.ts';
import {connectorCatalog,connectorCapability,connectorRef,sourceCapability,sourceConnectorType} from './connector-capabilities.ts';
import {datasetSchemaSnapshot,validateIncrementalConfig} from './postgres-incremental.ts';
import {advanceContract,compareContract,contractHistoryAfter,createContract,datasetStructureSnapshot,describeContractChanges,fieldsSnapshot,postgresSnapshot,schemaSnapshot,type DataContractSnapshot} from './dataset-contract.ts';
import {QUALITY_CHECK_BYTES,compareQualityChecks,enabledQualityRules,evaluateQualityRules,qualityCheckSize,qualityReferenceValues,qualityRulesVersion,validateQualityColumns,validateQualityRulesShape,type QualityRow} from './dataset-quality.ts';
import {compareSloEvaluations,evaluateSlo,sloConfigVersion,sloHistoryAfter,validateSloConfig,type SloEvaluationState} from './dataset-slo.ts';
import {recordSloBreach} from '../observability/metrics.ts';
import {IntegrationStore,type IntegrationConnection} from './integration-store.ts';
import {assertHttpCredentialScope} from './integration-access.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {dataSessionEvidence} from './integration-session.ts';
import {integrationHash,integrationObject,integrationUuid,integrationDatasetId,integrationRevision,integrationConflict,integrationInvalid,newDatasetId,integrationRecords as rows,integrationLimits,sourceView,datasetView,runView,storedDatasetInput,type SourceRow,type DatasetRow,type DatasetPayload,type RunRow,type RunCheckpoint,type ScheduleState,datasetSchedules} from './integration-records.ts';
import {appendDatasetEvent} from './lineage-outbox.ts';
import {appendMetadataChange,changedMetadataKeys,metadataDigest,metadataSummary,type MetadataLogInput} from './metadata-changes.ts';
import {notificationMode} from './notifications.ts';
import {writeQualityFailedNotification} from './notification-writes.ts';
import type {LineageColumn} from './lineage-events.ts';

/** The contract snapshot already carries the declared (never sampled) type per column. */
const contractLineageColumns=(snapshot:DataContractSnapshot):LineageColumn[]=>snapshot.columns.map(column=>({name:column.name,type:column.type}));

/** Contract ids are JSON Pointers for HTTP datasets and column names for PostgreSQL datasets. */
function runFieldIndex(run:RunRow):Map<string,number>{
  const postgres=Boolean(run.snapshot.postgres)||sourceConnectorType(run.snapshot.source)==='postgresql',index=new Map<string,number>();
  run.snapshot.fields.forEach((field,position)=>{
    if(postgres){if(!field.path.startsWith('/')||field.path.slice(1).includes('/'))return;index.set(field.path.slice(1).replace(/~1/g,'/').replace(/~0/g,'~'),position);}
    else index.set(field.path===''?'(root)':field.path,position);
  });
  return index;
}

export class DataIntegrationRepository extends IntegrationStore {
 constructor(config:RuntimeConfig,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){super(config,connection,session);}
 forActor(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>){return new DataIntegrationRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},this.connection,dataSessionEvidence(actor));}
 assertManage(){return this.transaction('write',async()=>true,true);}
 sources():Promise<DataSourceList>{return this.transaction('read',async(tx,state)=>{
  let canManage=false;try{dataPermission(state,this.config,'write');canManage=true;}catch(e){if(!(e instanceof DomainError)||e.status!==403)throw e;}
  const result=rows<SourceRow>(await tx.execute(sql`select * from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and coalesce(payload->'connector'->>'type','http-json')='http-json' order by created_at,id limit 100`));
  return {items:result.map(sourceView) as DataHttpSource[],canManage,credentials:canManage?state.credentials.filter(c=>checkCredential(state,{id:c.id,subjectId:this.actor(),resourceId:'data'}).ok).map(({id,name,version})=>({id,name,version})):[],allowedOrigins:canManage?(this.config.dataNetwork?.allowedOrigins??[]).map(p=>p.origin):[],connectors:connectorCatalog().items,allowedPostgresTargets:canManage?(this.config.dataNetwork?.allowedPostgresTargets??[]).map(t=>`${t.host}:${t.port}`):[]};
 },true);}
 createSource(value:unknown):Promise<DataHttpSource>{
  const input=validateSourceInput(value),requestId=integrationUuid((value as any).requestId),fingerprint=integrationHash(input);
  return this.transaction('write',async(tx,state)=>{
   await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${this.config.workspaceId+':integration-config'},0))`);
   const [old]=rows<SourceRow>(await tx.execute(sql`select * from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and creation_request_id=${requestId}::uuid`));
   if(old){if(old.creation_fingerprint!==fingerprint)integrationConflict();return sourceView(old) as DataHttpSource;}
   this.credentialVersion(state,{payload:input} as SourceRow);
   const [count]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId}`));
   if(count!.n>=100)throw new DomainError('当前工作区数据源数量已达上限。',422,'DATA_SOURCE_LIMIT');
   const [row]=rows<SourceRow>(await tx.execute(sql`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${this.config.workspaceId},${randomUUID()}::uuid,${requestId}::uuid,${fingerprint},${JSON.stringify({...input,connector:{type:'http-json',version:1},capabilities:connectorCapability('http-json'),check:null})}::jsonb) returning *`));return sourceView(row!) as DataHttpSource;
  },true);
 }
 saveSource(id:string,value:unknown):Promise<DataHttpSource>{
  integrationUuid(id);const input=validateSourceInput(value),revision=integrationRevision((value as any).revision);
  return this.transaction('write',async(tx,state)=>{const old=await this.source(tx,id,true);if(sourceConnectorType(old.payload)!=='http-json')throw new DomainError('此来源不是 HTTP 连接器，请使用数据库来源接口。',422,'DATA_CONNECTOR_MISMATCH');if(Number(old.revision)!==revision)integrationConflict();if(input.status==='active')this.credentialVersion(state,{...old,payload:{...input,check:null}});
   // Receipts are operational evidence, not configuration: a normal save keeps them until the payload bound evicts them.
   const payload={...input,connector:{type:'http-json',version:1},capabilities:connectorCapability('http-json'),check:null,...(old.payload.operationReceipts?.length?{operationReceipts:old.payload.operationReceipts}:{}),...(old.payload.operationReceiptsEvicted?{operationReceiptsEvicted:old.payload.operationReceiptsEvicted}:{})};
   const [row]=rows<SourceRow>(await tx.execute(sql`update metaontoos_data.http_sources set payload=${JSON.stringify(payload)}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and revision=${revision} returning *`));return sourceView(row!) as DataHttpSource;
  },true);
 }
 inspectionSource(id:string,revision:number){integrationUuid(id);return this.transaction('write',async(tx,state)=>{const row=await this.source(tx,id);if(Number(row.revision)!==revision)integrationConflict();if(row.payload.status!=='active')throw new DomainError('数据源已停用。',409,'DATA_INTEGRATION_DISABLED');return {source:sourceView(row),credentialVersion:this.credentialVersion(state,row)};},true);}
 saveInspection(id:string,inspection:DataSourceInspection){return this.transaction('write',async(tx,state)=>{const row=await this.source(tx,id,true);if(Number(row.revision)!==inspection.revision||row.payload.status!=='active'||this.credentialVersion(state,row)!==inspection.credentialVersion)integrationConflict();
  const {sourceId:_id,columns:_columns,rows:_sample,...check}=inspection;await tx.execute(sql`update metaontoos_data.http_sources set payload=${JSON.stringify({...row.payload,check})}::jsonb where workspace_id=${this.config.workspaceId} and id=${id}::uuid`);return inspection;
 },true);}
 postgresSources():Promise<DataPostgresSourceList>{return this.transaction('read',async(tx,state)=>{
  let canManage=false;try{dataPermission(state,this.config,'write');canManage=true;}catch(e){if(!(e instanceof DomainError)||e.status!==403)throw e;}
  const result=rows<SourceRow>(await tx.execute(sql`select * from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and payload->'connector'->>'type'='postgresql' order by created_at,id limit 100`));
  return {items:result.map(row=>sourceView(row) as DataPostgresSource),canManage,credentials:canManage?state.credentials.filter(c=>checkCredential(state,{id:c.id,subjectId:this.actor(),resourceId:'data'}).ok).map(({id,name,version})=>({id,name,version})):[],allowedTargets:canManage?(this.config.dataNetwork?.allowedPostgresTargets??[]).map(({host,port})=>({host,port})):[]};
 },true);}
 createPostgresSource(value:unknown):Promise<DataPostgresSource>{
  const input=validatePostgresSourceInput(value),requestId=integrationUuid((value as any).requestId),fingerprint=integrationHash(input);
  return this.transaction('write',async(tx,state)=>{
   await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${this.config.workspaceId+':integration-config'},0))`);
   const [old]=rows<SourceRow>(await tx.execute(sql`select * from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and creation_request_id=${requestId}::uuid`));
   if(old){if(old.creation_fingerprint!==fingerprint)integrationConflict();return sourceView(old) as DataPostgresSource;}
   this.credentialVersion(state,{payload:input} as SourceRow);
   const [count]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId}`));
   if(count!.n>=100)throw new DomainError('当前工作区数据源数量已达上限。',422,'DATA_SOURCE_LIMIT');
   const [row]=rows<SourceRow>(await tx.execute(sql`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${this.config.workspaceId},${randomUUID()}::uuid,${requestId}::uuid,${fingerprint},${JSON.stringify({...input,capabilities:connectorCapability('postgresql'),check:null})}::jsonb) returning *`));return sourceView(row!) as DataPostgresSource;
  },true);
 }
 savePostgresSource(id:string,value:unknown):Promise<DataPostgresSource>{
  integrationUuid(id);const input=validatePostgresSourceInput(value),revision=integrationRevision((value as any).revision);
  return this.transaction('write',async(tx,state)=>{const old=await this.source(tx,id,true);if(sourceConnectorType(old.payload)!=='postgresql')throw new DomainError('此来源不是数据库连接器，请使用 HTTP 来源接口。',422,'DATA_CONNECTOR_MISMATCH');if(Number(old.revision)!==revision)integrationConflict();if(input.status==='active')this.credentialVersion(state,{...old,payload:{...input,check:null}});
   const [row]=rows<SourceRow>(await tx.execute(sql`update metaontoos_data.http_sources set payload=${JSON.stringify({...input,capabilities:connectorCapability('postgresql'),check:null})}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and revision=${revision} returning *`));return sourceView(row!) as DataPostgresSource;
  },true);
 }
 datasets(){return this.transaction('read',async(tx,state)=>{let canManage=false;try{dataPermission(state,this.config,'write');canManage=true;}catch(e){if(!(e instanceof DomainError)||e.status!==403)throw e;}
  const result=rows<DatasetRow>(await tx.execute(sql`select d.*,s.payload->>'name' as source_name from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${this.config.workspaceId} and coalesce(s.payload->'connector'->>'type','http-json')='http-json' order by d.created_at,d.id limit 200`));return {items:result.map(datasetView),canManage};
 },true);}
 schedules(){
  return this.transaction('read',async tx=>{
   const result=rows<{id:string;name:string;interval:number;last_success_at:string|Date|null}>(await tx.execute(sql`
    select d.id, coalesce(d.payload->>'name','') as name, (d.payload->'schedule'->>'intervalMinutes')::int as interval, r.finished_at as last_success_at
    from metaontoos_data.integration_datasets d
    left join lateral (select finished_at from metaontoos_data.integration_runs where workspace_id=d.workspace_id and dataset_id=d.id and status='succeeded' and finished_at is not null order by finished_at desc limit 1) r on true
    where d.workspace_id=${this.config.workspaceId} and d.payload->'schedule'->>'enabled'='true' order by d.created_at,d.id`));
   return datasetSchedules(result.map(row=>({id:row.id,name:row.name,intervalMinutes:Number(row.interval),lastSuccessAt:row.last_success_at===null?null:new Date(row.last_success_at).toISOString()})),new Date());
  },true);
 }
 /** One dataset's declared schedule and last successful run; disabled datasets are returned too. */
 scheduleState(datasetId:string):Promise<ScheduleState>{
  integrationDatasetId(datasetId);
  return this.transaction('read',async tx=>{
   const [row]=rows<{id:string;revision:string|number;name:string;interval:number|null;enabled:boolean|null;last_success_at:string|Date|null}>(await tx.execute(sql`
    select d.id,d.revision,coalesce(d.payload->>'name','') as name,
      (d.payload->'schedule'->>'intervalMinutes')::int as interval,
      case when d.payload->'schedule'->>'enabled'='true' then true else false end as enabled,
      r.finished_at as last_success_at
    from metaontoos_data.integration_datasets d
    left join lateral (select finished_at from metaontoos_data.integration_runs where workspace_id=d.workspace_id and dataset_id=d.id and status='succeeded' and finished_at is not null order by finished_at desc limit 1) r on true
    where d.workspace_id=${this.config.workspaceId} and d.id=${datasetId}`));
   if(!row)throw new DomainError('数据集不存在或不在当前工作区。',404,'DATA_DATASET_NOT_FOUND');
   return {datasetId:row.id,name:row.name,revision:Number(row.revision),enabled:row.enabled===true,intervalMinutes:Number(row.interval),lastSuccessAt:row.last_success_at===null?null:new Date(row.last_success_at).toISOString()};
  },true);
 }
 /** Read a run by its caller-visible request id, so a scheduler retry can reuse the same run. */
 scheduledRun(requestId:string){integrationUuid(requestId);return this.transaction('read',async tx=>{const [row]=rows<RunRow>(await tx.execute(sql`select * from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and request_id=${requestId}::uuid`));return row?runView(row):null;},true);}
 listRuns(query:{page:number;pageSize:number;datasetId?:string;status?:string}){if(query.datasetId)integrationDatasetId(query.datasetId);
  return this.transaction('read',async tx=>{const where=sql`r.workspace_id=${this.config.workspaceId}${query.datasetId?sql` and r.dataset_id=${query.datasetId}`:sql``}${query.status?sql` and r.status=${query.status}`:sql``}`;
   const [count]=rows<{total:number}>(await tx.execute(sql`select count(*)::int as total from metaontoos_data.integration_runs r where ${where}`));
   const result=rows<RunRow&{dataset_name:string|null}>(await tx.execute(sql`select r.*,d.payload->>'name' as dataset_name from metaontoos_data.integration_runs r left join metaontoos_data.integration_datasets d on d.workspace_id=r.workspace_id and d.id=r.dataset_id where ${where} order by r.started_at desc,r.id desc limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
   return {items:result.map(r=>({...runView(r),datasetName:r.dataset_name??'已删除的数据集'})),page:query.page,pageSize:query.pageSize,total:count!.total};
  },true);
 }
 createDataset(value:unknown):Promise<DataDatasetDetail>{const input=validateDatasetInput(value),requestId=integrationUuid((value as any).requestId),fingerprint=integrationHash(input);
  return this.transaction('write',async(tx,state)=>{await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${this.config.workspaceId+':integration-config'},0))`);
   const [old]=rows<DatasetRow>(await tx.execute(sql`select d.*,s.payload->>'name' as source_name from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${this.config.workspaceId} and d.creation_request_id=${requestId}::uuid`));if(old){if(old.creation_fingerprint!==fingerprint)integrationConflict();return this.detailInTransaction(tx,state,old);}
   const candidate={source_id:input.sourceId,payload:input} as DatasetRow;const admitted=await this.admission(tx,state,candidate),connector=this.connectorDatasetAdmission(admitted.source,input);
   const [count]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.integration_datasets where workspace_id=${this.config.workspaceId}`));if(count!.n>=200)throw new DomainError('当前工作区接口数据集数量已达上限。',422,'DATA_DATASET_LIMIT');
   if(input.partitioning)validatePartitioningStructure(input.partitioning,{connector:sourceConnectorType(admitted.source.payload),fields:input.fields,table:connector.table??null});
   const now=new Date().toISOString(),policy=input.contract?.compatPolicy??'strict';
   const structure=connector.table?postgresSnapshot(connector.table):fieldsSnapshot(input.fields);
   const contract=createContract(structure,policy,now),quality=await this.qualityConfig(tx,input,undefined,structure);
   const payload:DatasetPayload={...storedDatasetInput(input),qualityRules:quality.rules,qualityPolicy:quality.policy,...(connector.incremental?{incremental:connector.incremental}:{}),...(connector.table?{schema:datasetSchemaSnapshot(connector.table)}:{}),contract,contractHistory:[],contractCheck:{result:'UNCHANGED',changes:[],checkedAt:now,contractVersion:contract.version,policy,source:'create'}};
   const id=newDatasetId();await tx.execute(sql`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload) values(${this.config.workspaceId},${id},${input.sourceId}::uuid,${requestId}::uuid,${fingerprint},${JSON.stringify(payload)}::jsonb)`);
   const created=await this.dataset(tx,id);
   await appendDatasetEvent(tx,{workspaceId:this.config.workspaceId,eventTime:now,datasetId:id,revision:Number(created.revision),source:{id:input.sourceId,connector:connector.table?'postgresql':'http-json'},columns:contractLineageColumns(structure),contract:{version:contract.version,compatPolicy:contract.compatPolicy,primaryKey:contract.primaryKey},historyVersions:0});
   return this.detailInTransaction(tx,state,created);
  },true);
 }
 saveDataset(id:string,value:unknown):Promise<DataDatasetDetail>{
  integrationDatasetId(id);
  return this.transaction('write',async(tx,state)=>(await this.saveDatasetInTransaction(tx,state,id,value)).detail,true);
 }
 /**
  * The save itself, callable from a proposal-apply transaction. `origin` selects the change kind
  * for the metadata log: a direct save only logs when a metadata field actually changed, while an
  * approved proposal always appends its `proposal-apply` version.
  */
 async saveDatasetInTransaction(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],state:Parameters<Parameters<IntegrationStore['transaction']>[1]>[1],id:string,value:unknown,origin:{kind:'direct-save'}|{kind:'proposal-apply';proposalId:string}={kind:'direct-save'}):Promise<{detail:DataDatasetDetail;log:DataMetadataLogItem|null}>{
  const input=validateDatasetInput(value),revision=integrationRevision((value as any).revision);
  {const old=await this.dataset(tx,id,true);if(Number(old.revision)!==revision)integrationConflict();if(input.sourceId!==old.source_id||input.mode!==old.payload.mode)throw new DomainError('已创建的数据集不能改换来源或读取模式，请新建数据集。',422,'DATA_DATASET_SOURCE_IMMUTABLE');
   // Stopping is always available even when source credentials are no longer valid.
   let connector:{table?:DataPostgresTable;incremental?:DataIncrementalConfig}={};
   if(input.status==='active'){const admitted=await this.admission(tx,state,{...old,payload:{...old.payload,...storedDatasetInput(input)}});connector=this.connectorDatasetAdmission(admitted.source,input);}
   // A checkpoint is only meaningful for the same read target, field projection and watermark declaration.
   const sameCheckpointScope=JSON.stringify(old.payload.postgres??null)===JSON.stringify(input.postgres??null)&&JSON.stringify(old.payload.fields??null)===JSON.stringify(input.fields??null)&&JSON.stringify(old.payload.incremental??null)===JSON.stringify(input.incremental??null);
   const checkpoint=sameCheckpointScope?old.payload.checkpoint:undefined;
   const schema=connector.table?datasetSchemaSnapshot(connector.table):old.payload.schema;
   if(input.partitioning){const sourceRow=await this.source(tx,old.source_id);validatePartitioningStructure(input.partitioning,{connector:sourceConnectorType(sourceRow.payload),fields:input.fields,table:connector.table??null,schema});}
   const contractState=this.contractState(old,input,connector.table??null,new Date().toISOString());
   const structure=this.structureSnapshot(old,input,connector.table??null),quality=await this.qualityConfig(tx,input,old,structure);
   // The last evaluation is kept as evidence; its rule/structure version marks it stale after a change.
   // Evaluations are kept as evidence; the summary is hidden unless the dataset still has SLO config.
   const payload:DatasetPayload={...storedDatasetInput(input),qualityRules:quality.rules,qualityPolicy:quality.policy,...(old.payload.qualityCheck?{qualityCheck:old.payload.qualityCheck}:{}),...(old.payload.sloEvaluation?{sloEvaluation:old.payload.sloEvaluation}:{}),...(old.payload.sloHistory?.length?{sloHistory:old.payload.sloHistory}:{}),...(connector.incremental?{incremental:connector.incremental}:{}),...(schema?{schema}:{}),...(checkpoint?{checkpoint}:{}),contract:contractState.contract,contractHistory:contractState.history,contractCheck:contractState.check};
   await tx.execute(sql`update metaontoos_data.integration_datasets set payload=${JSON.stringify(payload)}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id} and revision=${revision}`);
   const updated=await this.dataset(tx,id);
   // A name/description-only save keeps the contract version and emits no dataset event. A
   // structure or compat-policy change advances the version and is exported once.
   if(!old.payload.contract||Number(updated.payload.contract?.version)!==Number(old.payload.contract.version))
    await appendDatasetEvent(tx,{workspaceId:this.config.workspaceId,eventTime:new Date().toISOString(),datasetId:id,revision:Number(updated.revision),source:{id:old.source_id,connector:old.payload.postgres?'postgresql':'http-json'},columns:contractLineageColumns(structure),contract:{version:contractState.contract.version,compatPolicy:contractState.contract.compatPolicy,primaryKey:contractState.contract.primaryKey},historyVersions:contractState.history.length});
   const detail=await this.detailInTransaction(tx,state,updated);
   // Both paths share one version sequence: a direct save logs only a real metadata change, while
   // an approved proposal always appends its apply version (even if the value happens to match).
   const beforeDigest=metadataDigest(old.payload),afterDigest=metadataDigest(updated.payload),changedKeys=changedMetadataKeys(old.payload,updated.payload);
   let log:DataMetadataLogItem|null=null;
   if(origin.kind==='proposal-apply'||changedKeys.length){
    log=await appendMetadataChange(tx,{
     workspaceId:this.config.workspaceId,targetKind:'dataset',targetId:id,changeKind:origin.kind,
     proposalId:origin.kind==='proposal-apply'?origin.proposalId:null,actorId:this.actor(),
     beforeDigest,afterDigest,summary:metadataSummary(updated.payload),changedKeys,
    } satisfies MetadataLogInput);
   }
   return {detail,log};
  }
 }
 /**
  * Shape validation happened in the request parser. Column existence, range type compatibility and
  * reference targets are checked here against the structure this save would publish. A `block`
  * policy without an enabled rule would be a gate that can never be evaluated, so it is rejected.
  */
 private async qualityConfig(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],input:DataDatasetInput,old:DatasetRow|undefined,structure:DataContractSnapshot):Promise<{rules:DataQualityRule[];policy:DataQualityPolicy}>{
  const rules=input.qualityRules??old?.payload.qualityRules??[],policy=input.qualityPolicy??old?.payload.qualityPolicy??'off';
  validateQualityColumns(rules,structure.columns);
  if(policy==='block'&&!enabledQualityRules(rules).length)throw new DomainError('质量策略 block 需要至少一条启用的质量规则。',422,'QUALITY_RULES_REQUIRED');
  const targets=[...new Set(rules.filter(rule=>rule.type==='reference').map(rule=>rule.params.datasetId!))];
  for(const targetId of targets){
   let columns:DataContractSnapshot['columns'];
   if(old?.id===targetId)columns=structure.columns;
   else{
    let target:DatasetRow;
    try{target=await this.dataset(tx,targetId);}catch(error){if(error instanceof DomainError&&error.status===404)throw new DomainError('质量规则引用的目标数据集不存在或不在当前工作区。',422,'QUALITY_REFERENCE_UNAVAILABLE');throw error;}
    if(target.payload.status!=='active')throw new DomainError('质量规则引用的目标数据集已停用。',422,'QUALITY_REFERENCE_UNAVAILABLE');
    columns=datasetStructureSnapshot(target.payload).columns;
   }
   const known=new Set(columns.map(column=>column.id));
   for(const rule of rules)if(rule.type==='reference'&&rule.params.datasetId===targetId)
    for(const id of rule.params.columnIds!)if(!known.has(id))throw new DomainError('质量规则引用的目标列不存在：'+id+'。',422,'QUALITY_REFERENCE_UNAVAILABLE');
  }
  return {rules,policy};
 }
 /** Every committed row of the materialized version, bounded exactly like the row reader. */
 private async committedQualityRows(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],runId:string):Promise<QualityRow[]>{
  return rows<QualityRow>(await tx.execute(sql`with recursive chain(id,base) as (select id,(checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid union all select r.id,(r.checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs r join chain c on r.id=c.base where r.workspace_id=${this.config.workspaceId}) select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id in (select id from chain) order by row_index limit ${integrationLimits.rows}`));
 }
 /** The same usable-version rules as the row reader: only a complete successful run is evaluated. */
 private async qualityRun(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],dataset:DatasetRow):Promise<{run:RunRow;rows:QualityRow[];index:Map<string,number>}>{
  const runId=dataset.payload.mode==='copy'?dataset.current_run_id:dataset.last_query_run_id;
  if(!runId)throw new DomainError('尚未取得数据，请先执行同步或查询后再评估质量。',409,'QUALITY_RUN_REQUIRED');
  const run=await this.run(tx,runId);
  if(run.dataset_id!==dataset.id||run.status!=='succeeded'||!run.complete)throw new DomainError('当前可用版本不是完整成功的运行结果，不能用于质量评估。',409,'QUALITY_RUN_UNAVAILABLE');
  const rows=await this.committedQualityRows(tx,run.id),width=run.snapshot.fields.length;
  if(rows.length!==run.row_count||rows.some(row=>!Array.isArray(row.values)||row.values.length!==width))throw new DomainError('运行记录的行数或列数与运行证据不一致，未执行质量评估。',409,'QUALITY_RUN_UNAVAILABLE');
  return {run,rows,index:runFieldIndex(run)};
 }
 private async qualityReference(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],rule:DataQualityRule):Promise<{values:Set<string>}>{
  const fallback=()=>new DomainError('质量规则的引用目标不可用：目标数据集、可用版本或目标列缺失。',409,'QUALITY_REFERENCE_UNAVAILABLE');
  let target:DatasetRow;
  try{target=await this.dataset(tx,rule.params.datasetId!);}catch(error){if(error instanceof DomainError&&error.status===404)throw fallback();throw error;}
  if(target.payload.status!=='active')throw fallback();
  const {rows,index}=await this.qualityRun(tx,target);
  const positions=rule.params.columnIds!.map(id=>index.get(id));
  if(positions.some(position=>position===undefined))throw fallback();
  return {values:qualityReferenceValues(rows,positions as number[])};
 }
 /**
  * Evaluate every enabled rule against all committed rows of the current usable version and replace
  * the last `qualityCheck`. The dataset revision advances under CAS so a concurrent save cannot be
  * silently overwritten; no business data is modified.
  */
 runQualityCheck(id:string,value:unknown):Promise<DataQualityCheckResult>{
  integrationDatasetId(id);const input=integrationObject(value,['revision']),revision=integrationRevision(input.revision);
  return this.transaction('write',async(tx,state)=>{
   const dataset=await this.dataset(tx,id,true);
   if(Number(dataset.revision)!==revision)integrationConflict();
   const structure=datasetStructureSnapshot(dataset.payload),rules=validateQualityRulesShape(dataset.payload.qualityRules??[]);
   validateQualityColumns(rules,structure.columns);
   const enabled=enabledQualityRules(rules);
   if(!enabled.length)throw new DomainError('没有启用的质量规则，未执行评估；不能把空规则报告为通过。',422,'QUALITY_RULES_EMPTY');
   const current=await this.qualityRun(tx,dataset);
   for(const rule of enabled)for(const columnId of rule.columnIds)if(!current.index.has(columnId))throw new DomainError('质量规则引用的列不在当前可用版本中，未执行评估。',409,'QUALITY_RUN_STRUCTURE_MISMATCH');
   const references=new Map<string,{values:Set<string>}>();
   for(const rule of enabled)if(rule.type==='reference')references.set(rule.id,await this.qualityReference(tx,rule));
   const evaluation=evaluateQualityRules(enabled,current.rows,current.index,references);
   const structureVersion=dataset.payload.contract?.version??0,check:DataQualityCheck={
    status:evaluation.failed?'failed':'passed',evaluatedAt:new Date().toISOString(),runId:current.run.id,
    scope:'all-committed-rows',rowCount:current.rows.length,structureVersion,ruleVersion:qualityRulesVersion(rules),
    ruleCount:enabled.length,issueCount:evaluation.issueCount,truncated:evaluation.truncated,rules:evaluation.rules,
    comparison:compareQualityChecks(dataset.payload.qualityCheck,evaluation),
   };
   let bounded=check;
   if(qualityCheckSize(bounded)>QUALITY_CHECK_BYTES){
    // The counts and per-rule status stay authoritative; only the stored issue sample shrinks.
    bounded={...bounded,truncated:true,rules:bounded.rules.map(rule=>({...rule,issues:[]}))};
    if(qualityCheckSize(bounded)>QUALITY_CHECK_BYTES)throw new DomainError('质量评估结果超过 50 KiB，无法保存；请减少启用规则或缩小规则范围。',422,'QUALITY_CHECK_TOO_LARGE');
   }
   const payload:DatasetPayload={...dataset.payload,qualityRules:rules,qualityPolicy:dataset.payload.qualityPolicy??'off',qualityCheck:bounded};
   const [updated]=rows<DatasetRow>(await tx.execute(sql`update metaontoos_data.integration_datasets set payload=${JSON.stringify(payload)}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id} and revision=${revision} returning *`));
   if(!updated)integrationConflict();
   // A failed evaluation alerts once per (rules version, structure version) in the same
   // transaction that stored the check; a rollback leaves neither the check nor the notification.
   await writeQualityFailedNotification(tx,this.config.workspaceId,updated,{status:bounded.status,ruleVersion:bounded.ruleVersion,structureVersion:bounded.structureVersion,issueCount:bounded.issueCount,truncated:bounded.truncated,evaluatedAt:bounded.evaluatedAt,runId:bounded.runId},notificationMode(state.settings.effective?.notification));
   return {...bounded,datasetRevision:Number(updated.revision)};
  },true);
 }
 latestQualityCheck(id:string):Promise<DataQualityCheckResult>{
  integrationDatasetId(id);
  return this.transaction('read',async tx=>{
   const dataset=await this.dataset(tx,id),check=dataset.payload.qualityCheck;
   if(!check)throw new DomainError('数据集尚未完成质量评估。',404,'QUALITY_CHECK_NOT_FOUND');
   return {...check,datasetRevision:Number(dataset.revision)};
  });
 }
 /**
  * Point-in-time evaluation of the configured SLO thresholds. Business data, runs and the
  * materialized version are only read; the dataset revision advances under CAS to store the
  * bounded evaluation and history in the payload (no migration). A dataset without `slo` is
  * rejected instead of being reported as passing.
  */
 async runSloEvaluation(id:string,value:unknown):Promise<DataSloEvaluationResult>{
  integrationDatasetId(id);const input=integrationObject(value,['revision']),revision=integrationRevision(input.revision);
  const result=await this.transaction('write',async tx=>{
   const dataset=await this.dataset(tx,id,true);
   if(Number(dataset.revision)!==revision)integrationConflict();
   const config=validateSloConfig(dataset.payload.slo);
   if(!config)throw new DomainError('数据集尚未配置资产级 SLO，未执行评估。',409,'SLO_CONFIG_REQUIRED');
   const success=rows<{id:string;row_count:number;finished_at:string|Date}>(await tx.execute(sql`select id,row_count,finished_at from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${id} and status='succeeded' and complete=true and finished_at is not null order by finished_at desc,id desc limit 2`));
   const [latest]=rows<{id:string;checkpoint:RunCheckpoint}>(await tx.execute(sql`select id,checkpoint from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${id} order by started_at desc,id desc limit 1`));
   const evidence=success.map(row=>({id:row.id,finishedAt:new Date(row.finished_at).toISOString(),rowCount:Number(row.row_count)}));
   const state:SloEvaluationState={now:new Date().toISOString(),lastSuccess:evidence[0],previousSuccess:evidence[1],...(latest?{latestRun:{id:latest.id,...(latest.checkpoint.contract?{contract:latest.checkpoint.contract}:{}),...(latest.checkpoint.drift?{drift:latest.checkpoint.drift}:{})}}:{}),...(dataset.payload.qualityCheck?{qualityCheck:dataset.payload.qualityCheck}:{}),qualityRules:dataset.payload.qualityRules??[],structureVersion:dataset.payload.contract?.version??0};
   const evaluation=evaluateSlo(config,state),previous=dataset.payload.sloEvaluation,comparison=compareSloEvaluations(previous,evaluation);
   const record:DataSloEvaluation={evaluatedAt:state.now,overall:evaluation.overall,checks:evaluation.checks,configVersion:sloConfigVersion(config),...(comparison?{comparison}:{})};
   const payload:DatasetPayload={...dataset.payload,slo:config,sloEvaluation:record,sloHistory:sloHistoryAfter(previous,dataset.payload.sloHistory??[],record)};
   const [updated]=rows<DatasetRow>(await tx.execute(sql`update metaontoos_data.integration_datasets set payload=${JSON.stringify(payload)}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id} and revision=${revision} returning *`));
   if(!updated)integrationConflict();
   return {...record,datasetRevision:Number(updated.revision)};
  },true);
  for(const item of result.checks)if(item.status==='fail')recordSloBreach(item.kind);
  return result;
 }
 /** Latest evaluation plus bounded newest-last history; a dataset without configuration is empty. */
 sloEvaluations(id:string):Promise<DataSloEvaluationList>{
  integrationDatasetId(id);
  return this.transaction('read',async tx=>{
   const dataset=await this.dataset(tx,id);
   if(!dataset.payload.slo)return {latest:null,history:[]};
   const history=dataset.payload.sloHistory??[],latest=dataset.payload.sloEvaluation;
   return {latest:latest?{...latest,datasetRevision:Number(dataset.revision)}:null,history};
  });
 }
 /** The structure this save would publish; a stopped dataset keeps its pinned baseline when possible. */
 private structureSnapshot(old:DatasetRow,input:DataDatasetInput,table:DataPostgresTable|null):DataContractSnapshot{
  if(table)return postgresSnapshot(table);
  if(old.payload.schema&&JSON.stringify(old.payload.postgres??null)===JSON.stringify(input.postgres??null))return schemaSnapshot(old.payload.schema);
  return fieldsSnapshot(input.fields);
 }
 /**
  * Contract gate for a dataset save. A structural or policy change advances the version and moves
  * the previous version to bounded history. A breaking change is rejected unless the request
  * explicitly acknowledges it with a reason.
  */
 private contractState(old:DatasetRow,input:DataDatasetInput,table:DataPostgresTable|null,now:string):{contract:DataDatasetContract;history:DataDatasetContract[];check:DataContractComparison}{
  const snapshot=this.structureSnapshot(old,input,table),previous=old.payload.contract,history=old.payload.contractHistory??[];
  const policy=input.contract?.compatPolicy??previous?.compatPolicy??'strict';
  if(!previous){
   const contract=createContract(snapshot,policy,now);
   return {contract,history,check:{result:'UNCHANGED',changes:[],checkedAt:now,contractVersion:contract.version,policy,source:'save'}};
  }
  const check=compareContract(previous,snapshot,{policy,checkedAt:now,source:'save'});
  if(check.result==='BREAKING'&&input.acknowledgeBreakingContract!==true)throw new DomainError('数据契约检测到破坏性结构变更：'+describeContractChanges(check)+'。请核对影响后填写批准原因并显式确认。',422,'CONTRACT_BREAKING_REQUIRES_APPROVAL');
  if(check.result==='UNCHANGED')return {contract:previous,history,check};
  const contract=advanceContract(previous,snapshot,policy,now,check.result==='BREAKING'?{reason:input.contractApprovalReason!}:undefined);
  return {contract,history:contractHistoryAfter(previous,history),check};
 }
 /** A dataset may only read a table and columns that the persisted source check discovered. */
 private connectorDatasetAdmission(source:SourceRow,input:DataDatasetInput):{table?:DataPostgresTable;incremental?:DataIncrementalConfig}{
  if(sourceConnectorType(source.payload)!=='postgresql'){
   if(input.postgres!==undefined)throw new DomainError('HTTP 来源不能设置数据库读取范围。',422,'DATA_CONNECTOR_MISMATCH');
   if(input.incremental!==undefined)throw new DomainError('HTTP 来源不支持增量同步。',422,'DATA_CONNECTOR_CAPABILITY_UNSUPPORTED');
   return {};
  }
  if(!input.postgres)throw new DomainError('数据库数据集必须选择已发现的表和主键列。',422,'INVALID_DATA_POSTGRES_SELECTION');
  if(input.mode!=='copy')throw new DomainError('数据库来源当前仅支持同步副本读取。',422,'DATA_CONNECTOR_MODE_UNSUPPORTED');
  const check=source.payload.check as {tables?:unknown}|null|undefined;
  if(!check||!Array.isArray(check.tables))throw new DomainError('来源检查尚未完成，请先检查数据库来源。',409,'DATA_SOURCE_CHECK_REQUIRED');
  const admitted=validatePostgresSelection(input.postgres,check.tables as DataPostgresTable[]);
  postgresFieldColumns(input.fields,admitted.table);
  if(input.incremental===undefined)return {table:admitted.table};
  // The persisted snapshot is authoritative: sources created before incremental support must be
  // saved again before a dataset can enable a watermark.
  if(!sourceCapability(source.payload).operations.incremental)throw new DomainError('此来源的能力快照未声明增量读取，请重新保存来源后再配置增量。',422,'DATA_CONNECTOR_CAPABILITY_UNSUPPORTED');
  return {table:admitted.table,incremental:validateIncrementalConfig(input.incremental,admitted.table)};
 }
 private async detailInTransaction(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],state:Parameters<Parameters<IntegrationStore['transaction']>[1]>[1],dataset:DatasetRow):Promise<DataDatasetDetail>{
  const source=await this.source(tx,dataset.source_id);const runs=rows<RunRow>(await tx.execute(sql`select * from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${dataset.id} order by started_at desc,id desc limit 20`));
  let canManage=false;try{dataPermission(state,this.config,'write');canManage=true;}catch(e){if(!(e instanceof DomainError)||e.status!==403)throw e;}
  const contractHistory=dataset.payload.contractHistory;
  return {dataset:datasetView(dataset),source:sourceView(source),columns:dataset.current_columns.length?dataset.current_columns:dataset.payload.fields.map((f,i)=>({id:'column-'+(i+1),column:i+1,name:f.name,types:{}})),runs:runs.map(runView),canManage,...(contractHistory?.length?{contractHistory}:{})};
 }
 getDataset(id:string){integrationDatasetId(id);return this.transaction('read',async(tx,state)=>this.detailInTransaction(tx,state,await this.dataset(tx,id)),true);}
 rows(id:string,value:unknown={}){integrationDatasetId(id);const input=integrationObject(value,['runId','partition','page','pageSize']);if(input.runId!==undefined)integrationUuid(input.runId);const partition=input.partition===undefined?undefined:partitionKey(input.partition);if(partition&&input.runId!==undefined)throw new DomainError('分区读取与指定运行不能同时使用。',422,'INVALID_DATA_INTEGRATION_REQUEST');const paging=rowsQuery(Object.fromEntries(Object.entries(input).filter(([key])=>!['runId','partition'].includes(key))));
  return this.transaction('read',async(tx,state,access)=>{const dataset=await this.dataset(tx,id),source=await this.source(tx,dataset.source_id);if(dataset.payload.status!=='active'||source.payload.status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
   let runId=input.runId as string|undefined??(dataset.payload.mode==='copy'?dataset.current_run_id:dataset.last_query_run_id);
   if(partition){
    if(!dataset.payload.partitioning)throw new DomainError('此数据集未配置分区，不能按分区读取。',422,'PARTITION_NOT_CONFIGURED');
    // The partition view is the partition's newest successful complete run; no parameter keeps the
    // existing latest-run/incremental-chain behaviour untouched.
    const [latest]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${id} and partition_key=${partition} and status='succeeded' and complete=true order by finished_at desc nulls last,started_at desc,id desc limit 1`));
    if(!latest)throw new DomainError('该分区还没有完整成功的运行，请先执行或回填该分区。',409,'PARTITION_RUN_REQUIRED');
    runId=latest.id;
   }
   if(!runId)throw new DomainError('尚未取得数据，请先执行同步或查询。',409,'DATA_RUN_REQUIRED');
   const run=await this.run(tx,runId);if(run.dataset_id!==id||run.status!=='succeeded'||!run.complete)throw new DomainError('所选运行没有可读取的完整结果。',409,'DATA_RUN_UNAVAILABLE');
   if(dataset.payload.mode==='live'){
    if(sourceConnectorType(source.payload)!=='http-json')throw new DomainError('数据库来源当前仅支持同步副本读取。',409,'DATA_CONNECTOR_MODE_UNSUPPORTED');
    const auth=(source.payload.config as {auth:Parameters<typeof assertHttpCredentialScope>[2]}).auth;
    const snapshotAuth=(run.snapshot.source.config as {auth:Parameters<typeof assertHttpCredentialScope>[2]}).auth;
    assertHttpCredentialScope(state,this.actor(),auth);assertHttpCredentialScope(state,this.actor(),snapshotAuth);
   }
   const total=run.row_count,totalPages=Math.max(1,Math.ceil(total/paging.pageSize));if(paging.page>totalPages)throw new DomainError('页码超出数据集范围。',422,'DATA_PAGE_RANGE');
   const all=run.checkpoint.columns.length?run.checkpoint.columns:run.snapshot.columns,columns=visibleColumns({columns:all},access.hiddenFields);if(!columns.length&&all.length)throw new DomainError('没有可读取的字段。',403,'DATA_FIELDS_FORBIDDEN');
   // An incremental run owns only its delta; its committed base runs form the materialized version.
   const result=rows<{row:number;values:string[]}>(await tx.execute(sql`with recursive chain(id,base) as (select id,(checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid union all select r.id,(r.checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs r join chain c on r.id=c.base where r.workspace_id=${this.config.workspaceId}) select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id in (select id from chain) order by row_index limit ${paging.pageSize} offset ${(paging.page-1)*paging.pageSize}`));
   return {assetId:assetIdentity(id,'table','接口记录'),columns,rows:projectRows(result,columns),pagination:{...paging,total,totalPages},scope:'original' as const};
  });
 }
 /** Latest successful run per partition plus the newest attempt's status; bounded and newest-first. */
 partitions(id:string,query:{page?:number;pageSize?:number}={}):Promise<DataDatasetPartitionList>{
  integrationDatasetId(id);const page=query.page??1,pageSize=query.pageSize??20;
  if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)integrationInvalid('分区列表分页参数无效。');
  return this.transaction('read',async tx=>{
   const dataset=await this.dataset(tx,id),partitioning=dataset.payload.partitioning??null;
   const [count]=rows<{total:number}>(await tx.execute(sql`select count(distinct partition_key)::int as total from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and dataset_id=${id} and partition_key is not null`));
   const result=rows<{partition_key:string;latest_run_id:string;status:DataIntegrationRun['status'];started_at:Date|string;run_id:string|null;row_count:number|null;finished_at:Date|string|null;empty_partition:boolean}>(await tx.execute(sql`
     with latest as (
       select distinct on (r.partition_key) r.partition_key,r.id,r.status,r.started_at,r.checkpoint
       from metaontoos_data.integration_runs r
       where r.workspace_id=${this.config.workspaceId} and r.dataset_id=${id} and r.partition_key is not null
       order by r.partition_key,r.started_at desc,r.id desc
     ), success as (
       select distinct on (r.partition_key) r.partition_key,r.id,r.row_count,r.finished_at
       from metaontoos_data.integration_runs r
       where r.workspace_id=${this.config.workspaceId} and r.dataset_id=${id} and r.partition_key is not null and r.status='succeeded' and r.complete=true
       order by r.partition_key,r.finished_at desc nulls last,r.started_at desc,r.id desc
     )
     select l.partition_key,l.id as latest_run_id,l.status,l.started_at,s.id as run_id,s.row_count,s.finished_at,
       coalesce((l.checkpoint->'partition'->>'emptyPartition')::boolean,false) as empty_partition
     from latest l left join success s on s.partition_key=l.partition_key
     order by l.partition_key desc limit ${pageSize} offset ${(page-1)*pageSize}`));
   return {items:result.map(row=>({key:row.partition_key,runId:row.run_id,rowCount:row.row_count===null?null:Number(row.row_count),completedAt:row.finished_at?new Date(row.finished_at).toISOString():null,status:row.status,latestRunId:row.latest_run_id,emptyPartition:row.empty_partition,updatedAt:new Date(row.started_at).toISOString()})),page,pageSize,total:count!.total,partitioning};
  });
 }
 async importFiles(input:DataFileImportInput,signal?:AbortSignal):Promise<DataFileImportResult>{integrationObject(input,['requestId','files']);const requestId=integrationUuid(input.requestId);await this.assertManage();
  if(!Array.isArray(input.files)||input.files.length<1||input.files.length>4||input.files.some(file=>!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).sort().join(',')!=='base64,name'||typeof file.name!=='string'||typeof file.base64!=='string'))integrationInvalid('请选择一至四个有效文件。');
  const cancelled=()=>{if(signal?.aborted)throw new DomainError('文件导入已取消，未提交新的数据。',409,'DATA_IMPORT_CANCELLED');};cancelled();
  const fingerprint=integrationHash(input.files),existing=await this.transaction('write',async tx=>{const [old]=rows<{fingerprint:string;payload:DataFileImportResult}>(await tx.execute(sql`select fingerprint,payload from metaontoos_data.file_imports where workspace_id=${this.config.workspaceId} and id=${requestId}::uuid`));if(old&&old.fingerprint!==fingerprint)integrationConflict();return old?.payload;},true);if(existing)return existing;
  const parsed=await parseRecognitionFiles(input.files,{persistRows:true});if(parsed.files.some(file=>file.status!=='parsed')){const failure=parsed.files.find(file=>file.status!=='parsed')!;throw new DomainError(failure.error?.message??'文件解析失败，未导入数据。',422,failure.error?.code??'DATA_IMPORT_FAILED');}
  cancelled();return this.transaction('write',async tx=>{await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${this.config.workspaceId+':file-import'},0))`);cancelled();
   const [old]=rows<{fingerprint:string;payload:DataFileImportResult}>(await tx.execute(sql`select fingerprint,payload from metaontoos_data.file_imports where workspace_id=${this.config.workspaceId} and id=${requestId}::uuid`));if(old){if(old.fingerprint!==fingerprint)integrationConflict();return old.payload;}
   const result:DataFileImportResult={requestId,assetIds:[],reusedAssets:0};const storedFiles=[];
   for(const file of parsed.files){const wasStored=await storedDataSet(tx,this.config.workspaceId,parsedDataSetId(file.sha256)),id=await persistParsedData(tx,this.config.workspaceId,file);const assetIds=[...file.tables.map(table=>assetIdentity(id,'table',table.sheet)),...(file.blocks.length?[assetIdentity(id,'document','')]:[])];if(wasStored)result.reusedAssets+=assetIds.length;result.assetIds.push(...assetIds);storedFiles.push({file,id});}
   result.assetIds=[...new Set(result.assetIds)];if(!result.assetIds.length)throw new DomainError('文件中没有可登记的表格或文本。',422,'DATA_IMPORT_EMPTY');
   await tx.execute(sql`insert into metaontoos_data.file_imports(workspace_id,id,fingerprint,actor_id,payload) values(${this.config.workspaceId},${requestId}::uuid,${fingerprint},${this.actor()},${JSON.stringify(result)}::jsonb)`);
   for(const {file,id}of storedFiles){const original=parsed.originals.find(o=>o.fileId===file.id)!;await tx.execute(sql`insert into metaontoos_data.file_import_files(workspace_id,import_id,file_id,name,sha256,dataset_id,bytes,metadata) values(${this.config.workspaceId},${requestId}::uuid,${file.id}::uuid,${file.name},${file.sha256},${id},${original.bytes},${JSON.stringify(boundedRecognitionFile(file))}::jsonb)`);}
   cancelled();return result;
  },true);
 }
}
