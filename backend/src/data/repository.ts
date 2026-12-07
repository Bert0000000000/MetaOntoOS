import postgres from 'postgres';
import {lockWorkspaceAssets} from './asset-lock.ts';
import {sql,type SQL} from 'drizzle-orm';
import {drizzle as postgresDrizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import * as schema from '../ontology/schema.ts';
import {normalizeSharedState,evaluateAccess} from '../shared/domain.ts';
import {actorSessionAge} from '../shared/actor-session.ts';
import type {SharedState,AccessDecision} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {OntologyModel} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {DataAsset,DataAssetDetail,DataAssetKind,DataCatalog,DataColumn,DataConsumer,DataQueryResult,DataRowPage,DataService,DataColumnarColumn,DataColumnarCreateInput,DataColumnarDeleteReceipt,DataColumnarList,DataColumnarQueryResult,DataColumnarSnapshot,DataColumnarSourceKind,DataColumnarVerification,DataQueryInput,ComputeDefinition,ComputeDefinitionCreateInput,ComputeDefinitionDeleteReceipt,ComputeDefinitionList,ComputeDefinitionUpdateInput,ComputeDefinitionView,ComputeEvidence,ComputeRun,ComputeRunInput,ComputeRunList,ComputeRunQuery,ComputeSource,MetricDefinition,MetricDefinitionDetail,MetricDefinitionList,MetricDefinitionUpdateInput,MetricDefinitionView,MetricQueryInput,MetricQueryResult,MetricVersion,MetricVersionDiff,MetricVersionSummary,MetricConsistencyResult,DataServiceView,DataServiceDetail,DataServiceList,DataServiceDefinition,DataServiceSource,DataServiceConsumer,DataServiceConsumerList,DataServiceVersionSummary,DataServiceInvocation,DataServiceInvocationList,DataServiceInvocationEvidence,DataServiceInvokeResult,DataServiceInvokeInput,DataServiceStatus} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import {assetIdentity,decodeAssetIdentity,catalogQuery,rowsQuery,dataQuery,assetUpdate,visibleColumns,projectRows,dataPermission,escapeLike,operationsQuery,governanceQuery,serviceCallsQuery} from './domain.ts';
import {sourceCoverage,datasetFreshness} from './governance.ts';
import {COLUMNAR_LIMITS,assertColumnarRowLimit,columnarCell,columnarDigest,columnarListQuery,columnarSourceInput,decodeColumnar,encodeColumnar,inferColumnarType,queryColumnar} from './columnar.ts';
import {COMPUTE_LIMITS,canonicalComputeJson,compileComputeDefinition,computeDefinitionCreateInput,computeDefinitionDigest,computeDefinitionUpdateInput,computeRequestDigest,computeRunInput,computeRunQuery,executeComputeDefinition,parseComputeDefinition,type ComputeSourceSchema} from './compute.ts';
import {METRIC_LIMITS,compileMetricDefinition,diffMetricDefinitions,executeMetricQuery,metricDefinitionCreateInput,metricDefinitionDigest,metricDefinitionUpdateInput,metricQueryId,metricRevision,metricSourceDigest,parseMetricConsistencyInput,parseMetricDefinition,parseMetricQueryInput,resolveMetricQuery,compareMetricResults,type MetricCompiled,type MetricCompiledMeasure} from './metric.ts';
import {SEMANTIC_SCAN_LIMIT,servicePagePagination,semanticServicePage,semanticServiceWindow,scanFilteredSemanticPage,projectSemanticPageRows,isSemanticObject,SERVICE_LIMITS,dataServiceCreateInput,dataServiceDefinitionDigest,dataServiceId,dataServiceInvocationKey,dataServiceInvokeInput,dataServiceInvocationQuery,dataServiceUpdateInput,dataServiceConsumerRegisterInput,dataServiceConsumerId,filterServiceRows,parseDataServiceDefinition,quotaAvailable,quotaWindowStart,resolveServiceFilters,selectServiceColumns,selectVisibleServiceColumns,serviceContractColumns,type ServicePagePagination,type ServiceRunPage} from './service.ts';
import {Neo4jKernelStore} from '../ontology-kernel/neo4j/store.ts';
import {PlatformKernelService} from '../ontology-kernel/platform-service.ts';
import {PostgresPlatformStateReader} from '../ontology-kernel/platform-state-read.ts';
import type {KernelStore,ObjectRecord} from '../ontology-kernel/contracts.ts';
import {createHash,randomUUID} from 'node:crypto';
import {assertStoredAssetEnabled,readStoredRows,countStoredRows,sourceDataSetId} from './file-store.ts';
import {assertHttpCredentialScope} from './integration-access.ts';
import type {DataHttpAuth} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {assertPersistedCurrentSession,type PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import {dataSessionEvidence} from './integration-session.ts';

type Database=PostgresJsDatabase<typeof schema>;
interface AssetRow {dataset_id:string;sha256:string;created_at:Date|string;kind:DataAssetKind;sheet:string;structure:{columns?:{column:number;name:string;types?:Record<string,number>}[];scope?:string};row_count:number;name:string;source_name:string;description:string;status:'active'|'disabled';revision:number|string;updated_at:Date|string|null;category:string;owner:string|null;favorite:boolean;superseded:boolean;last_viewed_at:Date|string|null;provider?:'file'|'http';integration_source_id?:string;integration_mode?:'copy'|'live';integration_source_revision?:number;integration_current_run_id?:string|null;integration_last_query_run_id?:string|null}
const records=<T>(value:unknown)=>value as T[];
const iso=(value:Date|string)=>new Date(value).toISOString();
const bounded=<T>(value:T):T=>{if(Buffer.byteLength(JSON.stringify(value),'utf8')>2*1024*1024)throw new DomainError('本次数据页内容过大，请减少每页条数。',422,'DATA_PAGE_TOO_LARGE');return value;};
const unavailable=()=>{throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');};
const conflict=()=>{throw new DomainError('资产配置已更新，请重新读取并核对当前修改。',409,'REVISION_CONFLICT');};
function columns(row:AssetRow,hidden:string[]):DataColumn[]{return visibleColumns({columns:row.kind==='document'?[{column:1,name:'位置',types:{text:row.row_count}},{column:2,name:'原文',types:{text:row.row_count}}]:row.structure.columns??[]},hidden);}
function asset(row:AssetRow,_hidden:string[],ownerFallback:string):DataAsset{return {id:assetIdentity(row.dataset_id,row.kind,row.sheet),datasetId:row.dataset_id,kind:row.kind,sheet:row.sheet,name:row.name,description:row.description,sourceName:row.source_name,rowCount:Number(row.row_count),columnCount:columns(row,[]).length,status:row.status,revision:Number(row.revision),createdAt:iso(row.created_at),updatedAt:row.updated_at?iso(row.updated_at):null,scope:row.structure.scope==='original'?'original':'saved-sample',category:row.category??'',owner:row.owner??ownerFallback,favorite:Boolean(row.favorite)};}
interface SnapshotRow {id:string;source_kind:DataColumnarSourceKind;source_id:string;sha256:string;storage_key:string;row_count:number;columns:DataColumnarColumn[];created_at:Date|string;verified_at:Date|string|null;verified_sha256:string|null}
const snapshotView=(row:SnapshotRow,sourceName:string):DataColumnarSnapshot=>({id:row.id,sourceKind:row.source_kind,sourceId:row.source_id,sourceName,sha256:row.sha256,storageKey:row.storage_key,rowCount:Number(row.row_count),columns:row.columns,createdAt:iso(row.created_at),verifiedAt:row.verified_at?iso(row.verified_at):null,verifiedSha256:row.verified_sha256});
const sourceKey=(kind:string,id:string)=>kind+'\0'+id;
const columnOrdinal=(id:unknown,fallback:number)=>{const match=typeof id==='string'?/^column-(\d+)$/.exec(id):null;const value=match?Number(match[1]):fallback;return Number.isSafeInteger(value)&&value>0?value:fallback;};
const assertColumnarId=(id:string)=>{if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))throw new DomainError('列式快照标识无效。',422,'INVALID_DATA_REQUEST');};
const computeId=(id:string)=>{if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))throw new DomainError('计算定义标识无效。',422,'INVALID_DATA_REQUEST');};
interface ComputeDefinitionRow{id:string;name:string;revision:number|string;definition:ComputeDefinition;digest:string;status:'active'|'disabled';created_by:string;created_at:Date|string;updated_at:Date|string}
interface ComputeRunRow{id:string;definition_id:string;definition_revision:number|string;definition_digest:string;status:ComputeRun['status'];request_digest:string;result_snapshot_id:string|null;result_row_count:number|null;error_code:string|null;evidence:ComputeEvidence;created_at:Date|string;finished_at:Date|string|null}
const computeDefinitionView=(row:ComputeDefinitionRow):ComputeDefinitionView=>({id:row.id,name:row.name,revision:Number(row.revision),definition:row.definition,digest:row.digest,status:row.status,createdBy:row.created_by,createdAt:iso(row.created_at),updatedAt:iso(row.updated_at)});
const computeRunView=(row:ComputeRunRow):ComputeRun=>({id:row.id,definitionId:row.definition_id,definitionRevision:Number(row.definition_revision),definitionDigest:row.definition_digest,status:row.status,requestDigest:row.request_digest,resultSnapshotId:row.result_snapshot_id,resultRowCount:row.result_row_count===null?null:Number(row.result_row_count),errorCode:row.error_code,evidence:row.evidence??{} as ComputeEvidence,createdAt:iso(row.created_at),finishedAt:row.finished_at?iso(row.finished_at):null});
const computeRunColumns='id::text,definition_id::text,definition_revision,definition_digest,status,request_digest,result_snapshot_id::text,result_row_count,error_code,evidence,created_at,finished_at';
const computeDefinitionColumns='id::text,name,revision,definition,digest,status,created_by,created_at,updated_at';
interface MetricDefinitionRow{id:string;name:string;revision:number|string;definition:MetricDefinition;digest:string;status:'active'|'disabled';created_by:string;created_at:Date|string;updated_at:Date|string}
interface MetricVersionRow{revision:number|string;definition:MetricDefinition;digest:string;created_by:string;created_at:Date|string}
const metricDefinitionView=(row:MetricDefinitionRow):MetricDefinitionView=>({id:row.id,name:row.name,revision:Number(row.revision),definition:row.definition,digest:row.digest,status:row.status,createdBy:row.created_by,createdAt:iso(row.created_at),updatedAt:iso(row.updated_at)});
const metricVersionSummary=(row:MetricVersionRow):MetricVersionSummary=>({revision:Number(row.revision),digest:row.digest,createdBy:row.created_by,createdAt:iso(row.created_at)});
const metricVersionView=(row:MetricVersionRow):MetricVersion=>({revision:Number(row.revision),definition:row.definition,digest:row.digest,createdBy:row.created_by,createdAt:iso(row.created_at)});
const metricDefinitionColumns='id::text,name,revision,definition,digest,status,created_by,created_at,updated_at';
const metricVersionColumns='revision,definition,digest,created_by,created_at';
interface DataServiceRow{id:string;name:string;revision:number|string;definition:DataServiceDefinition;digest:string;status:DataServiceStatus;created_by:string;created_at:Date|string;updated_at:Date|string;published_at:Date|string|null;invocation_count?:number|string}
interface DataServiceVersionRow{revision:number|string;definition:DataServiceDefinition;digest:string;created_by:string;created_at:Date|string}
interface DataServiceConsumerRow{service_id:string;consumer_id:string;label:string;status:DataServiceConsumer['status'];quota_per_hour:number|string;created_by:string;created_at:Date|string;approved_by:string|null;approved_at:Date|string|null;used_last_hour?:number|string}
interface DataServiceInvocationRow{id:string;service_id:string;service_revision:number|string;consumer_id:string;request_id:string;at:Date|string;status:DataServiceInvocation['status'];row_count:number|null;duration_ms:number|string;error_code:string|null;evidence:DataServiceInvocationEvidence}
const dataServiceColumns='id::text,name,revision,definition,digest,status,created_by,created_at,updated_at,published_at';
const dataServiceVersionColumns='revision,definition,digest,created_by,created_at';
const dataServiceInvocationColumns='id::text,service_id::text,service_revision,consumer_id,request_id,at,status,row_count,duration_ms,error_code,evidence';
const dataServiceView=(row:DataServiceRow,invocationCount=0):DataServiceView=>({id:row.id,name:row.name,revision:Number(row.revision),definition:row.definition,digest:row.digest,status:row.status,createdBy:row.created_by,createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),publishedAt:row.published_at?iso(row.published_at):null,invocationCount});
const dataServiceVersionSummary=(row:DataServiceVersionRow):DataServiceVersionSummary=>({revision:Number(row.revision),digest:row.digest,createdBy:row.created_by,createdAt:iso(row.created_at)});
const dataServiceConsumerView=(row:DataServiceConsumerRow):DataServiceConsumer=>({serviceId:row.service_id,consumerId:row.consumer_id,label:row.label,status:row.status,quotaPerHour:Number(row.quota_per_hour),usedLastHour:Number(row.used_last_hour??0),createdBy:row.created_by,createdAt:iso(row.created_at),approvedBy:row.approved_by,approvedAt:row.approved_at?iso(row.approved_at):null});
const dataServiceInvocationView=(row:DataServiceInvocationRow,includeResult=false):DataServiceInvocation=>({id:row.id,serviceId:row.service_id,serviceRevision:Number(row.service_revision),consumerId:row.consumer_id,requestId:row.request_id,at:iso(row.at),status:row.status,rowCount:row.row_count===null?null:Number(row.row_count),durationMs:Number(row.duration_ms),errorCode:row.error_code,evidence:includeResult?row.evidence:{...row.evidence,result:undefined}});
interface ServiceSourceRuntime{
  kind:DataServiceSource['kind'];id:string;version:number|null;modelVersion?:string;typeId?:string;digest:string;
  /** Columns a contract may select (asset/dataset ids, metric dimension/measure ids, compute output ids). */
  columns:DataColumnarColumn[];
  /** Columns a service or invocation filter may reference. */
  filterColumns:DataColumnarColumn[];
  /** Selected columns removed by the caller's field mask; they are omitted, not treated as misspellings. */
  maskedColumns?:string[];
  /** Releases resources a source keeps alive for lazy reads; awaited before the invocation settles. */
  dispose?:()=>Promise<void>;
  run:(definition:DataServiceDefinition,invocationFilters:NonNullable<DataServiceInvokeInput['filters']>,limit:number,offset:number)=>ServiceRunPage|Promise<ServiceRunPage>;
}
const combinationDigest=(definitionDigest:string,schemaDigest:string)=>createHash('sha256').update(definitionDigest+':'+schemaDigest).digest('hex');
const measureContractColumn=(measure:MetricCompiledMeasure):DataColumnarColumn=>({id:measure.id,name:measure.name,type:measure.type==='count'||measure.type==='sum'||measure.type==='avg'?'number':measure.column?.type==='number'?'number':'string'});

/** Catalog entries come from persisted datasets, including sheets without ontology consumers. */
function catalog(workspace:string,principal:string,ownerFallback:string):SQL{return sql`with file_pieces as (
  select d.id as dataset_id,d.sha256,d.created_at,'table'::text as kind,t->>'sheet' as sheet,t-'rows' as structure,
    (select count(*)::int from metaontoos_ontology.recognition_data_rows r where r.workspace_id=${workspace} and r.dataset_id=d.id and r.sheet=t->>'sheet') as row_count
  from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(coalesce(d.metadata->'tables','[]'::jsonb)) t where d.workspace_id=${workspace}
  union all
  select d.id,d.sha256,d.created_at,'document','',jsonb_build_object('columns','[]'::jsonb,'scope',coalesce(d.metadata->>'scope','saved-sample')),jsonb_array_length(d.metadata->'blocks')
  from metaontoos_ontology.recognition_data_sets d where d.workspace_id=${workspace} and jsonb_array_length(coalesce(d.metadata->'blocks','[]'::jsonb))>0
),named as (
  select p.*,'file'::text as provider,null::uuid as integration_source_id,null::text as integration_mode,null::bigint as integration_source_revision,null::uuid as integration_current_run_id,null::uuid as integration_last_query_run_id,
    coalesce((select f->>'name' from metaontoos_ontology.recognition_tasks t cross join lateral jsonb_array_elements(coalesce(t.payload->'files','[]'::jsonb)) f
    where t.workspace_id=${workspace} and f->>'sha256'=p.sha256 order by t.payload->>'createdAt',t.id,f->>'id' limit 1),
    (select f.name from metaontoos_data.file_import_files f join metaontoos_data.file_imports i on i.workspace_id=f.workspace_id and i.id=f.import_id where f.workspace_id=${workspace} and f.dataset_id=p.dataset_id order by i.created_at,f.file_id limit 1),'已保存文件') as source_name,
    coalesce(s.name,case when p.kind='table' then p.sheet else '正文资料' end) as name,coalesce(s.description,'') as description,
    coalesce(s.status,'active') as status,coalesce(s.revision,0) as revision,s.updated_at,
    case when p.kind='table' then p.row_count else 0 end as stored_row_count,
    coalesce(s.category,'') as category,coalesce(s.updated_by,${ownerFallback}) as owner,
    exists(select 1 from metaontoos_data.asset_favorites f where f.workspace_id=${workspace} and f.principal_id=${principal} and f.dataset_id=p.dataset_id and f.kind=p.kind and f.sheet=p.sheet) as favorite,
    exists(select 1 from metaontoos_data.asset_versions v where v.workspace_id=${workspace} and v.previous_asset_id=p.dataset_id||case when p.kind='document' then '.d' else '.t.'||rtrim(translate(encode(convert_to(p.sheet,'UTF8'),'base64'),'+/','-_'),'=') end) as superseded,
    (select max(v.viewed_at) from metaontoos_data.asset_views v where v.workspace_id=${workspace} and v.principal_id=${principal} and v.dataset_id=p.dataset_id and v.kind=p.kind and v.sheet=p.sheet) as last_viewed_at
  from file_pieces p left join metaontoos_data.asset_settings s on s.workspace_id=${workspace} and s.dataset_id=p.dataset_id and s.kind=p.kind and s.sheet=p.sheet
  union all
  select d.id as dataset_id,'' as sha256,d.created_at,'table','接口记录',
    jsonb_build_object('scope','original','columns',case when jsonb_array_length(d.current_columns)>0 then d.current_columns else coalesce((select jsonb_agg(jsonb_build_object('column',f.ordinality,'name',f.value->>'name','types','{}'::jsonb) order by f.ordinality) from jsonb_array_elements(d.payload->'fields') with ordinality f(value,ordinality)),'[]'::jsonb) end),d.current_count,
    'http',d.source_id,d.payload->>'mode',(d.payload->>'sourceRevision')::bigint,d.current_run_id,d.last_query_run_id,s.payload->>'name',d.payload->>'name',d.payload->>'description',
    case when s.payload->>'status'='disabled' then 'disabled' else d.payload->>'status' end,d.revision,d.updated_at,
    case when d.payload->>'mode'='copy' then d.current_count else 0 end,
    '' as category,${ownerFallback} as owner,
    exists(select 1 from metaontoos_data.asset_favorites f where f.workspace_id=${workspace} and f.principal_id=${principal} and f.dataset_id=d.id and f.kind='table' and f.sheet='接口记录') as favorite,
    false as superseded,
    (select max(v.viewed_at) from metaontoos_data.asset_views v where v.workspace_id=${workspace} and v.principal_id=${principal} and v.dataset_id=d.id and v.kind='table' and v.sheet='接口记录') as last_viewed_at
  from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${workspace}
)`;
}

import {createObjectStore,type ObjectStoreLike} from '../storage/object-store.ts';
type KernelStoreWithInit=KernelStore&{initialize():Promise<void>};
type ColumnarSource={sourceKind:DataColumnarSourceKind;sourceId:string;sourceName:string;columns:DataColumnarColumn[];rows:{row:number;values:string[]}[]};
export class DataRepository implements Omit<DataService,'register'> {
  private readonly client:ReturnType<typeof postgres>;private readonly db:Database;private objectStore?:ObjectStoreLike;private kernelStore?:Promise<KernelStoreWithInit>;
  constructor(private readonly config:RuntimeConfig,connection?:{client:ReturnType<typeof postgres>;db:Database;objectStore?:ObjectStoreLike},private readonly session?:PersistedCurrentSessionEvidence,private readonly makeKernelStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>KernelStoreWithInit=config=>new Neo4jKernelStore(config)){this.client=connection?.client??postgres(config.databaseUrl,{max:4,onnotice:()=>{}});this.db=connection?.db??postgresDrizzle(this.client,{schema});this.objectStore=connection?.objectStore;}
  private storage():ObjectStoreLike|null{if(this.objectStore)return this.objectStore;if(!this.config.objectStorage)return null;return this.objectStore=createObjectStore(this.config.objectStorage);}
  /** Mapping-result sources need the ontology kernel; absent configuration is an explicit refusal. */
  private kernel():Promise<KernelStoreWithInit>{
    if(!this.config.ontologyKernel)return Promise.reject(new DomainError('本体内核尚未配置，不能读取映射结果快照。',503,'COLUMNAR_SOURCE_UNAVAILABLE'));
    if(!this.kernelStore){const pending=Promise.resolve().then(async()=>{const store=this.makeKernelStore(this.config.ontologyKernel!);await store.initialize();return store;});this.kernelStore=pending;void pending.catch(()=>{if(this.kernelStore===pending)this.kernelStore=undefined;});}
    return this.kernelStore;
  }
  private get principal(){return this.config.principalId??this.config.operatorId;}
  forActor(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>):DataRepository{return new DataRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db,objectStore:this.objectStore},dataSessionEvidence(actor),this.makeKernelStore);}
  private async transaction<T>(run:(tx:OntologyTransaction,state:SharedState,access:AccessDecision)=>Promise<T>,action:'read'|'write'='read',boundedResult=true,isolation:'repeatable read'|'read committed'='repeatable read'):Promise<T>{
    try{return await this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
      const [row]=records<{state:SharedState}>(await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`));
      if(!row)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
      const state=normalizeSharedState(row.state);let assertUnexpired:(()=>void)|undefined;
      if(this.config.auth){if(!this.session?.sessionId)throw new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');assertUnexpired=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,this.session,{id:this.session.sessionId});}
      const access=dataPermission(state,this.config,action),result=await run(tx,state,access);assertUnexpired?.();return boundedResult?bounded(result):result;
    },{isolationLevel:isolation});}catch(error){const failure=error as {code?:string;cause?:{code?:string}};if((failure.code??failure.cause?.code)==='40001')conflict();throw error;}
  }
  private async lookup(tx:OntologyTransaction,id:string):Promise<AssetRow>{
    const key=decodeAssetIdentity(id);
    const [row]=records<AssetRow>(await tx.execute(sql`${catalog(this.config.workspaceId,this.principal,this.config.operatorId)} select * from named where dataset_id=${key.datasetId} and kind=${key.kind} and sheet=${key.sheet}`));
    if(!row)unavailable();return row!;
  }
  list(input:unknown={}):Promise<DataCatalog>{
    const query=catalogQuery(input),pattern='%'+query.search.replace(/[\\%_]/g,'\\$&')+'%';
    const filter=sql`where (${query.kind??null}::text is null or kind=${query.kind??null}) and (${query.status??null}::text is null or status=${query.status??null}) and (${query.category??null}::text is null or category=${query.category??null}) and (${query.favorite??null}::boolean is null or favorite=${query.favorite??null}) and (${query.history??'current'}='all' or superseded=false) and (${query.recent??null}::boolean is null or last_viewed_at is not null) and (${query.mine??null}::boolean is null or owner=${this.principal}) and (name ilike ${pattern} or source_name ilike ${pattern} or sheet ilike ${pattern})`;
    return this.transaction(async(tx,state,access)=>{
      const [count]=records<{total:number}>(await tx.execute(sql`${catalog(this.config.workspaceId,this.principal,this.config.operatorId)} select count(*)::int as total from named ${filter}`));
      const total=count!.total,totalPages=Math.max(1,Math.ceil(total/query.pageSize));
      if(query.page>totalPages)throw new DomainError('页码超出资产目录范围。',422,'DATA_PAGE_RANGE');
      const result=records<AssetRow>(await tx.execute(sql`${catalog(this.config.workspaceId,this.principal,this.config.operatorId)} select * from named ${filter} order by ${query.recent? sql`last_viewed_at desc nulls last,` : sql``} created_at,dataset_id,kind,sheet limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
      const [summary]=records<{datasets:number;assets:number;stored_rows:string|number}>(await tx.execute(sql`${catalog(this.config.workspaceId,this.principal,this.config.operatorId)} select count(distinct dataset_id)::int as datasets,count(*)::int as assets,coalesce(sum(stored_row_count),0) as stored_rows from named`));
      const categories=records<{category:string}>(await tx.execute(sql`${catalog(this.config.workspaceId,this.principal,this.config.operatorId)} select distinct category from named where category<>'' order by category limit 100`)).map(row=>row.category);
      return {items:result.map(row=>asset(row,access.hiddenFields,this.config.operatorId)),pagination:{page:query.page,pageSize:query.pageSize,total,totalPages},summary:{datasets:summary!.datasets,assets:summary!.assets,storedRows:Number(summary!.stored_rows)},categories};
    });
  }
  private async detail(tx:OntologyTransaction,state:SharedState,access:AccessDecision,row:AssetRow):Promise<DataAssetDetail>{
    const sourceRows=records<{task_id:string;file_id:string;name:string;entry:'upload'|'conversation'|'data-import';task_status:string;file_status:string;created_at:string;original_available:boolean;total_count:number|string}>(await tx.execute(sql`select count(*) over() as total_count,all_sources.* from (select t.id as task_id,f->>'id' as file_id,f->>'name' as name,t.payload->>'entry' as entry,t.payload->>'status' as task_status,f->>'status' as file_status,t.payload->>'createdAt' as created_at,
      exists(select 1 from metaontoos_ontology.recognition_attachments a where a.workspace_id=${this.config.workspaceId} and a.task_id=t.id and a.id=f->>'id' and a.sha256=${row.sha256}) as original_available
      from metaontoos_ontology.recognition_tasks t cross join lateral jsonb_array_elements(coalesce(t.payload->'files','[]'::jsonb)) f where t.workspace_id=${this.config.workspaceId} and f->>'sha256'=${row.sha256}
      union all select i.id::text,f.file_id::text,f.name,'data-import','parsed','parsed',i.created_at::text,true from metaontoos_data.file_imports i join metaontoos_data.file_import_files f on f.workspace_id=i.workspace_id and f.import_id=i.id where i.workspace_id=${this.config.workspaceId} and f.dataset_id=${row.dataset_id}) all_sources order by created_at,task_id,file_id limit 100`));
    const permission=evaluateAccess(state,{subjectId:this.config.principalId??this.config.operatorId,resourceId:'ontology',action:'read',sessionAgeMinutes:actorSessionAge(this.config)},false);
    const consumersRestricted=permission.decision!=='allow'||permission.scope!=='all'||permission.hiddenFields.length>0;
    const consumers:DataConsumer[]=[];
    if(!consumersRestricted){
      const aliases=records<{id:string}>(await tx.execute(sql`select id from metaontoos_ontology.recognition_data_aliases where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id}`));
      const identities=new Set([row.dataset_id,...aliases.map(a=>a.id)]);
      const [snapshot]=records<{model:OntologyModel}>(await tx.execute(sql`select snapshot->'model' as model from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`));
      const model=snapshot?.model;
      if(model){
        const matched=(ref:any,sheet?:string)=>ref&&identities.has(ref.dataSetId)&& (row.kind==='document'||(ref.sheet??sheet)===row.sheet);
        for(const object of model.working.objects){
          const count=model.working.bindings.filter((binding:any)=>binding.objectId===object.id&&matched(binding.assetRef,binding.sourceEntity)).length;
          if(count)consumers.push({objectId:object.id,name:object.name,version:null,bindingCount:count});
        }
        for(const release of model.releases){
          const source=release.localSource;
          if(release.publication==='formal'&&source&&source.files.some(file=>identities.has(sourceDataSetId(file))&&(row.kind==='document'?(file.textBlockIds?.length??0)>0:(file.tableSheets??file.tables.map(t=>t.sheet)).includes(row.sheet)))){
            consumers.push({objectId:release.objectId??source.objectId,name:release.objectName??source.objectName,version:release.version,bindingCount:1});
          }
        }
      }
    }
    const indexBuilds=records<{status:string;count:number}>(await tx.execute(sql`select status,count(*)::int as count from metaontoos_ontology.recognition_index_builds where workspace_id=${this.config.workspaceId} and dataset_ids @> ${JSON.stringify([row.dataset_id])}::jsonb group by status order by status`));
    let canEdit=false;try{dataPermission(state,this.config,'write');canEdit=access.hiddenFields.length===0;}catch(error){if(!(error instanceof DomainError)||error.status!==403)throw error;}
    const visible=columns(row,access.hiddenFields),all=columns(row,[]);
    return {asset:asset(row,access.hiddenFields,this.config.operatorId),columns:visible,hiddenColumnCount:all.length-visible.length,canEdit,sources:sourceRows.map(s=>({taskId:s.task_id,fileId:s.file_id,name:s.name,entry:s.entry,taskStatus:s.task_status,fileStatus:s.file_status,createdAt:iso(s.created_at),originalAvailable:s.original_available})),omittedSources:Math.max(0,Number(sourceRows[0]?.total_count??0)-sourceRows.length),consumers:consumers.slice(0,100),consumersRestricted,omittedConsumers:Math.max(0,consumers.length-100),indexBuilds,
      ...(row.provider==='http'?{integration:{datasetId:row.dataset_id,sourceId:row.integration_source_id!,sourceName:row.source_name,mode:row.integration_mode!,sourceRevision:Number(row.integration_source_revision),currentRunId:row.integration_current_run_id??null,lastQueryRunId:row.integration_last_query_run_id??null}}:{})};
  }
  get(id:string):Promise<DataAssetDetail>{decodeAssetIdentity(id);return this.transaction(async(tx,state,access)=>{
   const row=await this.lookup(tx,id),view=decodeAssetIdentity(id);
   await tx.execute(sql`insert into metaontoos_data.asset_views(workspace_id,principal_id,dataset_id,kind,sheet) values(${this.config.workspaceId},${this.principal},${view.datasetId},${view.kind},${view.sheet}) on conflict(workspace_id,principal_id,dataset_id,kind,sheet) do update set viewed_at=now()`);
   return this.detail(tx,state,access,row);
  });}
  rows(id:string,input:unknown={}):Promise<DataRowPage>{
    decodeAssetIdentity(id);const query=rowsQuery(input),pattern=query.search?`%${escapeLike(query.search)}%`:null;
    return this.transaction(async(tx,state,access)=>{
      const row=await this.lookup(tx,id);
      if(row.provider!=='http')await assertStoredAssetEnabled(tx,this.config.workspaceId,row.dataset_id,row.sheet,row.kind);
      else if(row.status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
      const visible=columns(row,access.hiddenFields);
      if(!visible.length&&columns(row,[]).length)throw new DomainError('此数据资产没有可读取的字段。',403,'DATA_FIELDS_FORBIDDEN');
      if(!visible.length&&Number(row.row_count))throw new DomainError('已保存的数据缺少可解释的结构，请核对来源。',422,'DATA_STRUCTURE_UNAVAILABLE');
      let result:{row:number;values:string[]}[],total:number;
      if(row.provider==='http'){
        const runId=row.integration_mode==='copy'?row.integration_current_run_id:row.integration_last_query_run_id;if(!runId)throw new DomainError('尚未取得数据，请先执行同步或查询。',409,'DATA_RUN_REQUIRED');
        const [run]=records<{status:string;complete:boolean;snapshot:{source:{config:{auth:DataHttpAuth}}}}>(await tx.execute(sql`select status,complete,snapshot from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid and dataset_id=${row.dataset_id}`));if(run?.status!=='succeeded'||!run.complete)throw new DomainError('当前运行没有可读取的完整结果。',409,'DATA_RUN_UNAVAILABLE');
        if(row.integration_mode==='live'){const [source]=records<{auth:DataHttpAuth}>(await tx.execute(sql`select payload->'config'->'auth' as auth from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and id=${row.integration_source_id}::uuid`));if(!source)unavailable();assertHttpCredentialScope(state,this.config.principalId??this.config.operatorId,source!.auth);assertHttpCredentialScope(state,this.config.principalId??this.config.operatorId,run.snapshot.source.config.auth);}
        if(pattern){
          const [count]=records<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${runId}::uuid and values::text ilike ${pattern} escape '\\'`));
          total=Number(count?.n??0);
          result=records<{row:number;values:string[]}>(await tx.execute(sql`select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${runId}::uuid and values::text ilike ${pattern} escape '\\' order by row_index limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
        }else{
          total=Number(row.row_count);
          result=records<{row:number;values:string[]}>(await tx.execute(sql`select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${runId}::uuid order by row_index limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
        }
      }else if(row.kind==='table'){
        total=pattern?await countStoredRows(tx,this.config.workspaceId,row.dataset_id,row.sheet,query.search):Number(row.row_count);
        result=await readStoredRows(tx,this.config.workspaceId,row.dataset_id,row.sheet,query.pageSize,(query.page-1)*query.pageSize,query.search);
      }else{
        const from=sql`from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(d.metadata->'blocks') b(value) where d.workspace_id=${this.config.workspaceId} and d.id=${row.dataset_id}`;
        if(pattern){
          const [count]=records<{n:number}>(await tx.execute(sql`select count(*)::int as n ${from} and (b.value->>'label' ilike ${pattern} escape '\\' or b.value->>'text' ilike ${pattern} escape '\\')`));
          total=Number(count?.n??0);
          const blocks=records<{row:number;label:string;text:string}>(await tx.execute(sql`select b.ordinality::int as row,b.value->>'label' as label,b.value->>'text' as text from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(d.metadata->'blocks') with ordinality b(value,ordinality) where d.workspace_id=${this.config.workspaceId} and d.id=${row.dataset_id} and (b.value->>'label' ilike ${pattern} escape '\\' or b.value->>'text' ilike ${pattern} escape '\\') order by b.ordinality limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
          result=blocks.map(b=>({row:b.row,values:[b.label,b.text]}));
        }else{
          total=Number(row.row_count);
          const blocks=records<{row:number;label:string;text:string}>(await tx.execute(sql`select b.ordinality::int as row,b.value->>'label' as label,b.value->>'text' as text from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(d.metadata->'blocks') with ordinality b(value,ordinality) where d.workspace_id=${this.config.workspaceId} and d.id=${row.dataset_id} order by b.ordinality limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
          result=blocks.map(b=>({row:b.row,values:[b.label,b.text]}));
        }
      }
      const totalPages=Math.max(1,Math.ceil(total/query.pageSize));
      if(query.page>totalPages)throw new DomainError('页码超出此数据资产的范围。',422,'DATA_PAGE_RANGE');
      return {assetId:id,columns:visible,rows:projectRows(result,visible),pagination:{page:query.page,pageSize:query.pageSize,total,totalPages},scope:row.structure.scope==='original'?'original':'saved-sample'};
    });
  }
  /** Filter, sort and aggregate over one asset; totals describe the filtered set, not the page. */
  query(id:string,input:unknown={}):Promise<DataQueryResult>{
    decodeAssetIdentity(id);const query=dataQuery(input);
    return this.transaction(async(tx,state,access)=>{
      const row=await this.lookup(tx,id);
      if(row.provider!=='http')await assertStoredAssetEnabled(tx,this.config.workspaceId,row.dataset_id,row.sheet,row.kind);
      else if(row.status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
      const all=columns(row,[]),visible=columns(row,access.hiddenFields),hidden=new Set(access.hiddenFields);
      if(!visible.length&&all.length)throw new DomainError('此数据资产没有可读取的字段。',403,'DATA_FIELDS_FORBIDDEN');
      if(!visible.length&&Number(row.row_count))throw new DomainError('已保存的数据缺少可解释的结构，请核对来源。',422,'DATA_STRUCTURE_UNAVAILABLE');
      const resolve=(columnId:string)=>{const column=all.find(value=>value.id===columnId);if(!column)throw new DomainError('查询列不存在。',422,'UNKNOWN_COLUMN');if(hidden.has(column.name)||hidden.has(column.id))throw new DomainError('当前身份不能查询此字段。',403,'DATA_FIELD_FORBIDDEN');return column;};
      const numericLiteral='^[+-]?(\\d+(\\.\\d*)?|\\.\\d+)$';
      const numeric=(expression:SQL)=>sql`CASE WHEN (${expression}) ~ ${numericLiteral} THEN (${expression})::numeric END`;
      let runId:string|undefined;
      if(row.provider==='http'){
        runId=(row.integration_mode==='copy'?row.integration_current_run_id:row.integration_last_query_run_id)??undefined;if(!runId)throw new DomainError('尚未取得数据，请先执行同步或查询。',409,'DATA_RUN_REQUIRED');
        const [run]=records<{status:string;complete:boolean;snapshot:{source:{config:{auth:DataHttpAuth}}}}>(await tx.execute(sql`select status,complete,snapshot from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid and dataset_id=${row.dataset_id}`));if(run?.status!=='succeeded'||!run.complete)throw new DomainError('当前运行没有可读取的完整结果。',409,'DATA_RUN_UNAVAILABLE');
        if(row.integration_mode==='live'){const [source]=records<{auth:DataHttpAuth}>(await tx.execute(sql`select payload->'config'->'auth' as auth from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and id=${row.integration_source_id}::uuid`));if(!source)unavailable();assertHttpCredentialScope(state,this.config.principalId??this.config.operatorId,source!.auth);assertHttpCredentialScope(state,this.config.principalId??this.config.operatorId,run.snapshot.source.config.auth);}
      }
      const document=row.provider!=='http'&&row.kind==='document';
      const base=document
        ? sql`from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(d.metadata->'blocks') with ordinality b(value,ordinality) where d.workspace_id=${this.config.workspaceId} and d.id=${row.dataset_id}`
        : row.provider==='http'
          ? sql`from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${runId}::uuid`
          : sql`from metaontoos_ontology.recognition_data_rows where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id} and sheet=${row.sheet}`;
      const valueOf=(column:DataColumn)=>document?sql`(b.value->>${column.column===1?'label':'text'})`:sql`(values->>${sql.raw(String(column.column-1))})`;
      const conditions=query.filters.map(filter=>{
        const column=resolve(filter.columnId),value=valueOf(column);
        if(document&&['gt','gte','lt','lte'].includes(filter.op))throw new DomainError('资料段落只支持文本过滤。',422,'UNSUPPORTED_QUERY');
        switch(filter.op){
          case 'eq':return sql`${value} = ${filter.value!}`;
          case 'contains':return sql`${value} ilike ${'%'+escapeLike(filter.value!)+'%'} escape '\\'`;
          case 'notEmpty':return sql`coalesce(${value},'') <> ''`;
          default:return sql`${numeric(value)} ${sql.raw(filter.op==='gt'?'>':filter.op==='gte'?'>=':filter.op==='lt'?'<':'<=')} ${Number(filter.value)}`;
        }
      });
      const where=conditions.length?sql` and ${sql.join(conditions,sql` and `)}`:sql``;
      const [counted]=records<{n:number}>(await tx.execute(sql`select count(*)::int as n ${base}${where}`));
      const total=Number(counted?.n??0),totalPages=Math.max(1,Math.ceil(total/query.pageSize));
      if(query.page>totalPages)throw new DomainError('页码超出查询结果范围。',422,'DATA_PAGE_RANGE');
      const sort=query.sort?sql`${valueOf(resolve(query.sort.columnId))} ${sql.raw(query.sort.direction)}`:(document?sql`b.ordinality`:sql`row_index`);
      const result=document
        ? records<{row:number;values:string[]}>(await tx.execute(sql`select b.ordinality::int as row,array[b.value->>'label',b.value->>'text'] as values ${base}${where} order by ${sort} limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`))
        : records<{row:number;values:string[]}>(await tx.execute(sql`select row_index as row,values ${base}${where} order by ${sort} limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
      let aggregate:DataQueryResult['aggregate']=null;
      if(query.aggregate){
        if(document&&query.aggregate.kind!=='count')throw new DomainError('资料段落只支持计数聚合。',422,'UNSUPPORTED_QUERY');
        if(query.aggregate.kind==='count')aggregate={kind:'count',columnId:null,value:total,invalidRows:0};
        else{
          if(total>100000)throw new DomainError('查询结果超过聚合上限，请先缩小过滤范围。',422,'QUERY_TOO_LARGE');
          const column=resolve(query.aggregate.columnId!),value=valueOf(column);
          const [summary]=records<{value:number|null;invalid:number}>(await tx.execute(sql`select ${sql.raw(query.aggregate.kind)}(${numeric(value)})::float8 as value,count(*) filter (where coalesce(${value},'') <> '' and (${value}) !~ ${numericLiteral})::int as invalid ${base}${where}`));
          aggregate={kind:query.aggregate.kind,columnId:column.id,value:summary?.value===null||summary?.value===undefined?null:Number(summary.value),invalidRows:Number(summary?.invalid??0)};
        }
      }
      return {assetId:id,columns:visible,rows:projectRows(result,visible),pagination:{page:query.page,pageSize:query.pageSize,total,totalPages},aggregate,scope:row.structure.scope==='original'?'original':'saved-sample',complete:true};
    });
  }
  save(id:string,value:unknown):Promise<DataAssetDetail>{
    decodeAssetIdentity(id);const input=assetUpdate(value);
    return this.transaction(async(tx,state,_access)=>{
      await lockWorkspaceAssets(tx,this.config.workspaceId,true);
      if(dataPermission(state,this.config).hiddenFields.length)throw new DomainError('资产配置修改需要完整的数据读取权限。',403,'FORBIDDEN');
      const row=await this.lookup(tx,id);if(Number(row.revision)!==input.revision)conflict();
      if(row.provider==='http'){
        const changed=await tx.execute(sql`update metaontoos_data.integration_datasets set payload=payload||${JSON.stringify({name:input.name,description:input.description,status:input.status})}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${row.dataset_id} and revision=${input.revision} returning revision`);if(!records(changed).length)conflict();return this.detail(tx,state,dataPermission(state,this.config),await this.lookup(tx,id));
      }
      const changed=input.revision===0
        ?await tx.execute(sql`insert into metaontoos_data.asset_settings(workspace_id,dataset_id,kind,sheet,name,description,status,revision,updated_by,category) values(${this.config.workspaceId},${row.dataset_id},${row.kind},${row.sheet},${input.name},${input.description},${input.status},1,${this.config.principalId??this.config.operatorId},${input.category}) on conflict do nothing returning revision`)
        :await tx.execute(sql`update metaontoos_data.asset_settings set name=${input.name},description=${input.description},status=${input.status},category=${input.category},revision=revision+1,updated_at=now(),updated_by=${this.config.principalId??this.config.operatorId} where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id} and kind=${row.kind} and sheet=${row.sheet} and revision=${input.revision} returning revision`);
      if(!records(changed).length)conflict();
      return this.detail(tx,state,dataPermission(state,this.config),await this.lookup(tx,id));
    },'write');
  }
  favorite(id:string,value:boolean):Promise<{favorite:boolean}>{
    const key=decodeAssetIdentity(id);
    return this.transaction(async tx=>{
      await this.lookup(tx,id);
      if(value)await tx.execute(sql`insert into metaontoos_data.asset_favorites(workspace_id,principal_id,dataset_id,kind,sheet) values(${this.config.workspaceId},${this.principal},${key.datasetId},${key.kind},${key.sheet}) on conflict do nothing`);
      else await tx.execute(sql`delete from metaontoos_data.asset_favorites where workspace_id=${this.config.workspaceId} and principal_id=${this.principal} and dataset_id=${key.datasetId} and kind=${key.kind} and sheet=${key.sheet}`);
      return {favorite:value};
    },'write');
  }
  serviceCalls(input:unknown={}):Promise<import('../../../frontend/packages/workbench/src/contracts/data.ts').DataServiceCallList>{
    const query=serviceCallsQuery(input);
    return this.transaction(async tx=>{
      const rows=records<{id:string;at:string|Date;principal_id:string;surface:'semantic'|'kernel';method:string;path:string;status:number;duration_ms:number;operation_id:string|null}>(await tx.execute(sql`
        select id::text,at,principal_id,surface,method,path,status,duration_ms,operation_id
        from metaontoos_data.service_calls where workspace_id=${this.config.workspaceId} order by at desc,id desc limit ${query.limit}`));
      return {items:rows.map(row=>({id:row.id,at:new Date(row.at).toISOString(),principalId:row.principal_id,surface:row.surface,method:row.method,path:row.path,status:Number(row.status),durationMs:Number(row.duration_ms),operationId:row.operation_id})),limit:query.limit};
    });
  }
  /** Legacy asset-only entry point; the general route names its source explicitly. */
  exportColumnar(assetId:string):Promise<DataColumnarSnapshot>{
    decodeAssetIdentity(assetId);
    return this.exportColumnarSource({sourceKind:'asset',assetId});
  }
  /**
   * Export one of three sources to an immutable Parquet snapshot in object storage. Hidden columns
   * never enter an asset or dataset export; the manifest keeps kind, source, digest, layout, row
   * count and verification evidence, while rows stay in the object store.
   */
  async exportColumnarSource(value:unknown):Promise<DataColumnarSnapshot>{
    const source=columnarSourceInput(value),prepared=await this.loadColumnarSource(source);
    const storage=this.storage();if(!storage)throw new DomainError('对象存储尚未配置，不能创建列式快照。',422,'OBJECT_STORAGE_UNAVAILABLE');
    const bytes=encodeColumnar(prepared.columns,prepared.rows),sha256=columnarDigest(bytes);
    const storageKey=await storage.put(this.config.workspaceId,sha256,bytes,'application/vnd.apache.parquet');
    const id=randomUUID();
    return this.transaction(async tx=>{
      const [existing]=records<SnapshotRow>(await tx.execute(sql`select id::text,source_kind,source_id,sha256,storage_key,row_count,columns,created_at,verified_at,verified_sha256 from metaontoos_data.columnar_snapshots where workspace_id=${this.config.workspaceId} and source_kind=${source.sourceKind} and source_id=${prepared.sourceId} and sha256=${sha256} limit 1`));
      if(existing)return snapshotView(existing,prepared.sourceName);
      await tx.execute(sql`insert into metaontoos_data.columnar_snapshots(workspace_id,id,source_kind,source_id,sha256,storage_key,row_count,columns,format) values(${this.config.workspaceId},${id}::uuid,${source.sourceKind},${prepared.sourceId},${sha256},${storageKey},${prepared.rows.length},${JSON.stringify(prepared.columns)}::jsonb,'parquet')`);
      await tx.execute(sql`insert into metaontoos_storage.objects(workspace_id,sha256,size,content_type,storage_key) values(${this.config.workspaceId},${sha256},${bytes.byteLength},'application/vnd.apache.parquet',${storageKey}) on conflict (workspace_id,sha256) do nothing`);
      const [row]=records<SnapshotRow>(await tx.execute(sql`select id::text,source_kind,source_id,sha256,storage_key,row_count,columns,created_at,verified_at,verified_sha256 from metaontoos_data.columnar_snapshots where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      return snapshotView(row!,prepared.sourceName);
    },'write');
  }
  private loadColumnarSource(source:DataColumnarCreateInput):Promise<ColumnarSource>{
    return this.transaction(async(tx,state,access)=>{
      if(source.sourceKind==='asset'){
        const row=await this.lookup(tx,source.assetId);
        if(row.kind!=='table')throw new DomainError('列式快照仅支持表格式资产。',422,'COLUMNAR_TABLE_ONLY');
        if(row.provider!=='http')await assertStoredAssetEnabled(tx,this.config.workspaceId,row.dataset_id,row.sheet,row.kind);
        else if(row.status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
        const visible=columns(row,access.hiddenFields);
        if(!visible.length)throw new DomainError('此数据资产没有可导出的字段。',403,'DATA_FIELDS_FORBIDDEN');
        let result:{row:number;values:string[]}[];
        if(row.provider==='http'){
          const runId=row.integration_mode==='copy'?row.integration_current_run_id:row.integration_last_query_run_id;if(!runId)throw new DomainError('尚未取得数据，请先执行同步或查询。',409,'DATA_RUN_REQUIRED');
          const [run]=records<{status:string;complete:boolean}>(await tx.execute(sql`select status,complete from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid and dataset_id=${row.dataset_id}`));
          if(run?.status!=='succeeded'||!run.complete)throw new DomainError('当前运行没有可读取的完整结果。',409,'DATA_RUN_UNAVAILABLE');
          result=records<{row:number;values:string[]}>(await tx.execute(sql`select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${runId}::uuid order by row_index limit ${COLUMNAR_LIMITS.rows+1}`));
        }else{
          result=records<{row:number;values:string[]}>(await tx.execute(sql`select original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id} and sheet=${row.sheet} order by row_index limit ${COLUMNAR_LIMITS.rows+1}`));
        }
        assertColumnarRowLimit(result.length);
        const projected=projectRows(result,visible),columnarColumns:DataColumnarColumn[]=visible.map((column,index)=>({id:column.id,name:column.name,type:inferColumnarType(projected.map(item=>item.values[index]??''))}));
        return {sourceKind:'asset',sourceName:row.name,sourceId:source.assetId,columns:columnarColumns,rows:projected};
      }
      if(source.sourceKind==='dataset')return this.datasetColumnarSource(tx,source.datasetId,access.hiddenFields);
      // Semantic properties cannot be matched against data-column masks, so a partial read scope
      // must not export mapping results.
      if(access.hiddenFields.length)throw new DomainError('映射结果快照需要完整的数据读取权限。',403,'DATA_FIELDS_FORBIDDEN');
      return this.mappingColumnarSource(tx,source.mappingRunId);
    });
  }
  /**
   * A dataset source is the committed row version of one integration dataset, including the
   * incremental chain. Only a complete successful run is readable; the checkpoint carries the
   * accepted columns, and a row-count mismatch is treated as an incomplete source.
   */
  private async datasetColumnarSource(tx:OntologyTransaction,id:string,hidden:string[]):Promise<ColumnarSource>{
    const [dataset]=records<{payload:{mode?:string;status?:string;name?:string}|null;current_run_id:string|null;last_query_run_id:string|null;source_status:string|null}>(await tx.execute(sql`select d.payload,d.current_run_id,d.last_query_run_id,s.payload->>'status' as source_status from metaontoos_data.integration_datasets d left join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${this.config.workspaceId} and d.id=${id}`));
    if(!dataset)throw new DomainError('数据集不存在或不在当前工作区。',404,'COLUMNAR_SOURCE_NOT_FOUND');
    const payload=dataset.payload??{};
    if(payload.status!=='active'||dataset.source_status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
    const runId=payload.mode==='copy'?dataset.current_run_id:payload.mode==='live'?dataset.last_query_run_id:null;
    if(!runId)throw new DomainError('数据集尚无完整成功的运行结果，不能创建快照。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    const [run]=records<{status:string;complete:boolean;row_count:number;checkpoint:{columns?:{id?:unknown;name?:unknown}[]}|null;snapshot:{columns?:{id?:unknown;name?:unknown}[]}|null}>(await tx.execute(sql`select status,complete,row_count,checkpoint,snapshot from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid and dataset_id=${id}`));
    if(!run||run.status!=='succeeded'||!run.complete)throw new DomainError('当前运行没有可读取的完整结果。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    const rawColumns=(run.checkpoint?.columns?.length?run.checkpoint.columns:run.snapshot?.columns??[]);
    const stored=rawColumns.map((column,index)=>({id:typeof column.id==='string'&&column.id?column.id:'column-'+(index+1),name:typeof column.name==='string'?column.name:'',ordinal:columnOrdinal(column.id,index+1)}));
    if(!stored.length)throw new DomainError('当前运行没有可导出的列结构。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    const visible=stored.filter(column=>!hidden.includes(column.name)&&!hidden.includes(column.id));
    if(!visible.length)throw new DomainError('此数据集没有可导出的字段。',403,'DATA_FIELDS_FORBIDDEN');
    const raw=records<{row:number;values:unknown[]}>(await tx.execute(sql`with recursive chain(id,base) as (
      select id,(checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid
      union all select r.id,(r.checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs r join chain c on r.id=c.base where r.workspace_id=${this.config.workspaceId}
    ) select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id in (select id from chain) order by row_index limit ${COLUMNAR_LIMITS.rows+1}`));
    assertColumnarRowLimit(raw.length);
    if(raw.length!==Number(run.row_count))throw new DomainError('运行记录的行数与运行证据不一致，不能创建快照。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    const rows=raw.map(row=>({row:Number(row.row),values:visible.map(column=>columnarCell(Array.isArray(row.values)?row.values[column.ordinal-1]:undefined))}));
    const columnarColumns:DataColumnarColumn[]=visible.map((column,index)=>({id:column.id,name:column.name,type:inferColumnarType(rows.map(item=>item.values[index]??''))}));
    return {sourceKind:'dataset',sourceName:payload.name||id,sourceId:id,columns:columnarColumns,rows};
  }
  /**
   * A mapping-result source reads the objects materialized by one committed mapping run. The run's
   * frozen `expected` ids and `plan.fields` decide the layout; the kernel is the only object reader.
   * Missing kernel capability or a missing object is a refusal, never a partial export.
   */
  private async mappingColumnarSource(tx:OntologyTransaction,runId:string):Promise<ColumnarSource>{
    const [run]=records<{status:string;outcome:{state?:string}|null;input:{plan?:{typeId?:unknown;fields?:unknown};expected?:unknown}|null}>(await tx.execute(sql`select status,outcome,input from metaontoos_data.mapping_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid`));
    if(!run)throw new DomainError('映射运行不存在或不在当前工作区。',404,'COLUMNAR_SOURCE_NOT_FOUND');
    if(run.status!=='committed'||run.outcome?.state!=='committed')throw new DomainError('只有已提交的映射运行才能创建快照。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    const plan=run.input?.plan,fields=plan?.fields,expected=run.input?.expected;
    if(!Array.isArray(fields)||!fields.length||!Array.isArray(expected)||!expected.length)throw new DomainError('映射运行没有可导出的物化对象。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    const propertyIds:string[]=[];
    for(const field of fields){
      const propertyId=field&&typeof field==='object'?(field as {propertyId?:unknown}).propertyId:undefined;
      if(typeof propertyId!=='string'||!propertyId||propertyIds.includes(propertyId))throw new DomainError('映射运行的字段结构无效，不能创建快照。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
      propertyIds.push(propertyId);
    }
    const objectIds=expected.map(item=>item&&typeof item==='object'?(item as {objectId?:unknown}).objectId:undefined);
    if(objectIds.some(id=>typeof id!=='string'||!id))throw new DomainError('映射运行的对象结构无效，不能创建快照。',409,'COLUMNAR_SOURCE_UNAVAILABLE');
    assertColumnarRowLimit(objectIds.length);
    const objects=new Map<string,ObjectRecord>();
    try{
      const store=await this.kernel();
      await store.transaction(this.config.workspaceId,false,async kernel=>{
        if(!kernel.getObjects)throw new DomainError('本体内核不支持批量读取，不能创建映射结果快照。',503,'COLUMNAR_SOURCE_UNAVAILABLE');
        for(let offset=0;offset<objectIds.length;offset+=5000){
          for(const object of await kernel.getObjects(objectIds.slice(offset,offset+5000) as string[]))objects.set(object.objectId,object);
        }
      });
    }catch(error){
      if(error instanceof DomainError)throw error;
      throw new DomainError('本体内核不可用，不能读取映射结果。',503,'COLUMNAR_SOURCE_UNAVAILABLE');
    }
    if(objectIds.some(id=>!objects.has(id as string)))throw new DomainError('映射结果对象缺失或已变化，不能创建快照。',503,'COLUMNAR_SOURCE_UNAVAILABLE');
    const rows=objectIds.map((id,index)=>({row:index+1,values:propertyIds.map(propertyId=>columnarCell(objects.get(id as string)!.values[propertyId]))}));
    const columnarColumns:DataColumnarColumn[]=propertyIds.map((propertyId,index)=>({id:propertyId,name:propertyId,type:inferColumnarType(rows.map(item=>item.values[index]??''))}));
    return {sourceKind:'mapping-result',sourceName:typeof plan?.typeId==='string'&&plan.typeId?plan.typeId:runId,sourceId:runId,columns:columnarColumns,rows};
  }
  async columnar(input:unknown={}):Promise<DataColumnarList>{
    const query=columnarListQuery(input);
    return this.transaction(async tx=>{
      const rows=records<SnapshotRow>(await tx.execute(sql`select id::text,source_kind,source_id,sha256,storage_key,row_count,columns,created_at,verified_at,verified_sha256 from metaontoos_data.columnar_snapshots where workspace_id=${this.config.workspaceId}${query.sourceKind?sql` and source_kind=${query.sourceKind}`:sql``} order by created_at desc,id desc limit 100`));
      const names=await this.columnarSourceNames(tx,rows);
      return {items:rows.map(row=>snapshotView(row,names.get(sourceKey(row.source_kind,row.source_id))??row.source_id))};
    });
  }
  /** Names are resolved for display only; a deleted/renamed source still leaves the manifest readable. */
  private async columnarSourceNames(tx:OntologyTransaction,rows:SnapshotRow[]):Promise<Map<string,string>>{
    const names=new Map<string,string>(),assets:{datasetId:string;kind:DataAssetKind;sheet:string}[]=[],datasets:string[]=[],mappings:string[]=[],computes:string[]=[];
    for(const row of rows){
      if(row.source_kind==='asset'){try{assets.push(decodeAssetIdentity(row.source_id));}catch{}}
      else if(row.source_kind==='dataset')datasets.push(row.source_id);
      else if(row.source_kind==='mapping-result')mappings.push(row.source_id);
      else if(row.source_kind==='compute-result')computes.push(row.source_id);
    }
    if(assets.length){
      const tuples=assets.map(item=>sql`(${item.datasetId},${item.kind},${item.sheet})`);
      const found=records<{dataset_id:string;kind:DataAssetKind;sheet:string;name:string}>(await tx.execute(sql`${catalog(this.config.workspaceId,this.principal,this.config.operatorId)} select dataset_id,kind,sheet,name from named where (dataset_id,kind,sheet) in (${sql.join(tuples,sql`, `)})`));
      for(const item of found)names.set(sourceKey('asset',assetIdentity(item.dataset_id,item.kind,item.sheet)),item.name);
    }
    if(datasets.length){
      const found=records<{id:string;name:string|null}>(await tx.execute(sql`select id,payload->>'name' as name from metaontoos_data.integration_datasets where workspace_id=${this.config.workspaceId} and id in (${sql.join(datasets.map(id=>sql`${id}`),sql`, `)})`));
      for(const item of found)names.set(sourceKey('dataset',item.id),item.name??item.id);
    }
    if(mappings.length){
      const found=records<{id:string;type_id:string|null}>(await tx.execute(sql`select id::text,input->'plan'->>'typeId' as type_id from metaontoos_data.mapping_runs where workspace_id=${this.config.workspaceId} and id in (${sql.join(mappings.map(id=>sql`${id}::uuid`),sql`, `)})`));
      for(const item of found)names.set(sourceKey('mapping-result',item.id),item.type_id??item.id);
    }
    if(computes.length){
      const found=records<{id:string;name:string|null}>(await tx.execute(sql`select r.id::text,d.name from metaontoos_data.compute_runs r join metaontoos_data.compute_definitions d on d.workspace_id=r.workspace_id and d.id=r.definition_id where r.workspace_id=${this.config.workspaceId} and r.id in (${sql.join(computes.map(id=>sql`${id}::uuid`),sql`, `)})`));
      for(const item of found)names.set(sourceKey('compute-result',item.id),item.name?item.name+' · 计算结果':item.id);
    }
    return names;
  }
  async deleteColumnar(id:string):Promise<DataColumnarDeleteReceipt>{
    assertColumnarId(id);
    return this.transaction(async tx=>{
      const [row]=records<{id:string}>(await tx.execute(sql`delete from metaontoos_data.columnar_snapshots where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning id::text`));
      if(!row)throw new DomainError('列式快照不存在。',404,'COLUMNAR_NOT_FOUND');
      return {id:row.id,deleted:true as const,objectRetained:true as const};
    },'write');
  }
  /**
   * Recompute the snapshot from its current source and compare digest plus row count with the
   * manifest. A readable but changed source returns `match:false`; an unreadable source is an
   * explicit error. Only a matching verification is written back as evidence.
   */
  async verifyColumnar(id:string):Promise<DataColumnarVerification>{
    assertColumnarId(id);
    const meta=await this.transaction(async tx=>{
      const [row]=records<{source_kind:DataColumnarSourceKind;source_id:string;sha256:string;row_count:number}>(await tx.execute(sql`select source_kind,source_id,sha256,row_count from metaontoos_data.columnar_snapshots where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('列式快照不存在。',404,'COLUMNAR_NOT_FOUND');
      return row;
    },'write');
    // A compute result is frozen output, not a reproducible source read: verify the stored object
    // against the manifest digest and row count instead of re-running the definition.
    if(meta.source_kind==='compute-result'){
      const storage=this.storage();if(!storage)throw new DomainError('对象存储尚未配置，不能读取列式快照。',422,'OBJECT_STORAGE_UNAVAILABLE');
      const bytes=await storage.get(this.config.workspaceId,meta.sha256);if(!bytes)throw new DomainError('列式快照对象缺失。',503,'COLUMNAR_OBJECT_MISSING');
      const sha256=columnarDigest(bytes),decoded=await decodeColumnar(bytes),rowCount=decoded.rows.length,match=sha256===meta.sha256&&rowCount===Number(meta.row_count),checkedAt=new Date().toISOString();
      if(match)await this.transaction(async tx=>{await tx.execute(sql`update metaontoos_data.columnar_snapshots set verified_at=now(),verified_sha256=${sha256} where workspace_id=${this.config.workspaceId} and id=${id}::uuid`);return true;},'write');
      return {match,storedSha:meta.sha256,recomputedSha:sha256,rowCount,checkedAt};
    }
    const source:DataColumnarCreateInput=meta.source_kind==='asset'?{sourceKind:'asset',assetId:meta.source_id}:meta.source_kind==='dataset'?{sourceKind:'dataset',datasetId:meta.source_id}:{sourceKind:'mapping-result',mappingRunId:meta.source_id};
    const prepared=await this.loadColumnarSource(source);
    const sha256=columnarDigest(encodeColumnar(prepared.columns,prepared.rows)),rowCount=prepared.rows.length;
    const match=sha256===meta.sha256&&rowCount===Number(meta.row_count),checkedAt=new Date().toISOString();
    if(match)await this.transaction(async tx=>{await tx.execute(sql`update metaontoos_data.columnar_snapshots set verified_at=now(),verified_sha256=${sha256} where workspace_id=${this.config.workspaceId} and id=${id}::uuid`);return true;},'write');
    return {match,storedSha:meta.sha256,recomputedSha:sha256,rowCount,checkedAt};
  }
  async queryColumnar(id:string,input:DataQueryInput={}):Promise<DataColumnarQueryResult>{
    if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))throw new DomainError('列式快照标识无效。',422,'INVALID_DATA_REQUEST');
    const meta=await this.transaction(async(tx,state,access)=>{
      const [row]=records<{sha256:string;columns:DataColumnarColumn[]}>(await tx.execute(sql`select sha256,columns from metaontoos_data.columnar_snapshots where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('列式快照不存在。',404,'COLUMNAR_NOT_FOUND');
      const hidden=new Set(access.hiddenFields),hiddenIds=new Set(row.columns.filter(column=>hidden.has(column.name)).map(column=>column.id));
      const visible=row.columns.filter(column=>!hidden.has(column.name));
      if(!visible.length)throw new DomainError('此列式快照没有可读取的字段。',403,'DATA_FIELDS_FORBIDDEN');
      const parsed=dataQuery(input);
      const referenced=[...parsed.filters.map(item=>item.columnId),parsed.sort?.columnId,parsed.aggregate?.columnId].filter((value):value is string=>typeof value==='string');
      if(referenced.some(columnId=>hiddenIds.has(columnId)))throw new DomainError('筛选或统计引用了隐藏字段。',403,'DATA_FIELD_FORBIDDEN');
      return {sha256:row.sha256,storedColumns:row.columns,columns:visible,positions:visible.map(column=>row.columns.findIndex(stored=>stored.id===column.id))};
    });
    const storage=this.storage();if(!storage)throw new DomainError('对象存储尚未配置，不能读取列式快照。',422,'OBJECT_STORAGE_UNAVAILABLE');
    const bytes=await storage.get(this.config.workspaceId,meta.sha256);if(!bytes)throw new DomainError('列式快照对象缺失。',503,'COLUMNAR_OBJECT_MISSING');
    const decoded=await decodeColumnar(bytes);
    // An empty Parquet file has no rows, so the writer's schema cannot be recovered; the manifest
    // remains the authority for the column layout of a zero-row snapshot.
    if(decoded.rows.length&&decoded.columns.length!==meta.storedColumns.length)throw new DomainError('列式快照结构与清单不一致。',503,'COLUMNAR_CORRUPT');
    const projected=decoded.rows.map(row=>meta.positions.map(index=>row[index]??''));
    return {...queryColumnar(meta.columns,projected,input),snapshotId:id};
  }
  /** Coverage and freshness. Coverage reads the PG snapshot; a kernel-configured deployment reports it as pending instead of serving a frozen copy. */
  governance(input:unknown={}):Promise<import('../../../frontend/packages/workbench/src/contracts/data.ts').DataGovernanceReport>{
    const query=governanceQuery(input);
    return this.transaction(async tx=>{
      const [snapshot]=records<{model:unknown;revision:string|number}>(await tx.execute(sql`select snapshot->'model' as model,revision from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`));
      const kernelConfigured=Boolean(this.config.ontologyKernel);
      const coverage=kernelConfigured?null:sourceCoverage((snapshot?.model??{}) as never);
      const datasets=records<{id:string;name:string;last_success_at:string|Date|null}>(await tx.execute(sql`
        select d.id, coalesce(d.payload->>'name','') as name, r.finished_at as last_success_at
        from metaontoos_data.integration_datasets d
        left join lateral (select finished_at from metaontoos_data.integration_runs where workspace_id=d.workspace_id and dataset_id=d.id and status='succeeded' and finished_at is not null order by finished_at desc limit 1) r on true
        where d.workspace_id=${this.config.workspaceId} order by d.created_at,d.id`));
      const freshness=datasetFreshness(datasets.map(row=>({id:row.id,name:row.name,lastSuccessAt:row.last_success_at===null?null:new Date(row.last_success_at).toISOString()})),new Date(),query.staleAfterHours);
      return {generatedAt:new Date().toISOString(),modelSource:kernelConfigured?'kernel' as const:'pg-snapshot' as const,modelRevision:snapshot?Number(snapshot.revision):null,coverage,coverageReason:kernelConfigured?'KERNEL_MODEL_READER_PENDING':null,freshness};
    });
  }
  /** Unified read model over the two run authorities; definitions stay in their own tables. */
  operations(input:unknown={}):Promise<{items:Array<{source:'mapping'|'integration';id:string;kind:string;status:string;label:string;attempt:number;operationId:string|null;at:string;rowCount:number|null;problem:string|null}>;limit:number}>{
    const query=operationsQuery(input);
    return this.transaction(async tx=>{
      const rows=records<{source:string;id:string;kind:string;status:string;label:string;attempt:number;operation_id:string|null;at:string|Date;row_count:number|null;problem:string|null}>(await tx.execute(sql`
        select 'mapping' as source, m.id::text as id, 'mapping' as kind, m.status,
          coalesce(m.input->'plan'->>'typeId','') as label, 1 as attempt,
          'mapping-'||m.id::text as operation_id, m.created_at as at, null::int as row_count,
          case when m.status in ('rejected','conflict','unknown','not_committed') then coalesce(m.outcome->>'code',m.status) else null end as problem
        from metaontoos_data.mapping_runs m where m.workspace_id=${this.config.workspaceId}
        union all
        select 'integration', r.id::text, r.kind, r.status, coalesce(d.payload->>'name',''), r.attempt,
          null, r.started_at, r.row_count, r.error->>'message'
        from metaontoos_data.integration_runs r left join metaontoos_data.integration_datasets d on d.workspace_id=r.workspace_id and d.id=r.dataset_id
        where r.workspace_id=${this.config.workspaceId}
        order by at desc, id desc limit ${query.limit}`));
      return {items:rows.map(row=>({source:row.source as 'mapping'|'integration',id:row.id,kind:row.kind,status:row.status,label:row.label,attempt:Number(row.attempt),operationId:row.operation_id,at:new Date(row.at).toISOString(),rowCount:row.row_count===null?null:Number(row.row_count),problem:row.problem})),limit:query.limit};
    });
  }
  versions(id:string):Promise<{items:{assetId:string;name:string;rowCount:number;createdAt:string;current:boolean}[]}>{
    decodeAssetIdentity(id);
    return this.transaction(async tx=>{
      await this.lookup(tx,id);
      const links=records<{asset_id:string;previous_asset_id:string}>(await tx.execute(sql`select asset_id,previous_asset_id from metaontoos_data.asset_versions where workspace_id=${this.config.workspaceId} limit 500`));
      const previous=new Map(links.map(link=>[link.asset_id,link.previous_asset_id])),chain=[id],seen=new Set([id]);
      let cursor=id;
      while(previous.has(cursor)&&chain.length<100){const next=previous.get(cursor)!;if(seen.has(next))break;seen.add(next);chain.push(next);cursor=next;}
      const items=[];
      for(const assetId of chain.reverse()){
        try{const row=await this.lookup(tx,assetId);items.push({assetId,name:row.name,rowCount:Number(row.row_count),createdAt:iso(row.created_at),current:assetId===id});}
        catch{items.push({assetId,name:'来源版本不可用',rowCount:0,createdAt:'',current:assetId===id});}
      }
      return {items};
    },'read');
  }
  // ---- Saved compute definitions and bounded runs -------------------------
  listComputeDefinitions():Promise<ComputeDefinitionList>{
    return this.transaction(async tx=>{
      const rows=records<ComputeDefinitionRow>(await tx.execute(sql`select ${sql.raw(computeDefinitionColumns)} from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} order by updated_at desc,id desc limit ${COMPUTE_LIMITS.definitions}`));
      return {items:rows.map(computeDefinitionView)};
    });
  }
  getComputeDefinition(id:string):Promise<ComputeDefinitionView>{
    computeId(id);
    return this.transaction(async tx=>{
      const [row]=records<ComputeDefinitionRow>(await tx.execute(sql`select ${sql.raw(computeDefinitionColumns)} from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('计算定义不存在。',404,'COMPUTE_DEFINITION_NOT_FOUND');
      return computeDefinitionView(row);
    });
  }
  createComputeDefinition(value:unknown):Promise<ComputeDefinitionView>{
    const input=computeDefinitionCreateInput(value);
    return this.transaction(async(tx,_state,access)=>{
      const schemas=await this.loadComputeSources(tx,input.definition.sources,access.hiddenFields,_state);
      compileComputeDefinition(input.definition,schemas);
      const id=randomUUID(),digest=computeDefinitionDigest(input.definition);
      const [row]=records<ComputeDefinitionRow>(await tx.execute(sql`insert into metaontoos_data.compute_definitions(workspace_id,id,name,revision,definition,digest,status,created_by) values(${this.config.workspaceId},${id}::uuid,${input.name},1,${JSON.stringify(input.definition)}::jsonb,${digest},'active',${this.principal}) returning ${sql.raw(computeDefinitionColumns)}`));
      return computeDefinitionView(row!);
    },'write');
  }
  updateComputeDefinition(id:string,value:unknown):Promise<ComputeDefinitionView>{
    computeId(id);const input=computeDefinitionUpdateInput(value);
    return this.transaction(async(tx,_state,access)=>{
      const [row]=records<ComputeDefinitionRow>(await tx.execute(sql`select ${sql.raw(computeDefinitionColumns)} from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!row)throw new DomainError('计算定义不存在。',404,'COMPUTE_DEFINITION_NOT_FOUND');
      if(Number(row.revision)!==input.revision)conflict();
      const definition=input.definition??row.definition;
      if(input.definition)compileComputeDefinition(input.definition,await this.loadComputeSources(tx,input.definition.sources,access.hiddenFields,_state));
      const name=input.name??row.name,status=input.status??row.status,digest=computeDefinitionDigest(definition);
      const [updated]=records<ComputeDefinitionRow>(await tx.execute(sql`update metaontoos_data.compute_definitions set name=${name},definition=${JSON.stringify(definition)}::jsonb,digest=${digest},status=${status},revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and revision=${input.revision} returning ${sql.raw(computeDefinitionColumns)}`));
      if(!updated)conflict();
      return computeDefinitionView(updated!);
    },'write');
  }
  deleteComputeDefinition(id:string):Promise<ComputeDefinitionDeleteReceipt>{
    computeId(id);
    return this.transaction(async tx=>{
      const [row]=records<{id:string}>(await tx.execute(sql`select id::text from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!row)throw new DomainError('计算定义不存在。',404,'COMPUTE_DEFINITION_NOT_FOUND');
      const [used]=records<{count:number}>(await tx.execute(sql`select count(*)::int as count from metaontoos_data.compute_runs where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid`));
      if(Number(used?.count??0)>0)throw new DomainError('计算定义已有运行记录，只能停用，不能删除。',409,'COMPUTE_DEFINITION_IN_USE');
      await tx.execute(sql`delete from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid`);
      return {id,deleted:true as const};
    },'write');
  }
  /**
   * Create (or reuse) one run and execute it. `requestId` is the idempotency key: the unique
   * `(definition, request_digest)` index makes a repeated concurrent request return the same run,
   * including a run that failed. A new attempt must use a new request id.
   */
  async runComputeDefinition(id:string,value:unknown):Promise<ComputeRun>{
    computeId(id);const input=computeRunInput(value),requestDigest=computeRequestDigest(input.requestId);
    const created=await this.transaction(async tx=>{
      const [definition]=records<ComputeDefinitionRow>(await tx.execute(sql`select ${sql.raw(computeDefinitionColumns)} from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!definition)throw new DomainError('计算定义不存在。',404,'COMPUTE_DEFINITION_NOT_FOUND');
      if(definition.status!=='active')throw new DomainError('计算定义已停用，不能执行。',409,'COMPUTE_DEFINITION_DISABLED');
      const [existing]=records<ComputeRunRow>(await tx.execute(sql`select ${sql.raw(computeRunColumns)} from metaontoos_data.compute_runs where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid and request_digest=${requestDigest}`));
      if(existing)return {existing:true as const,row:existing};
      const runId=randomUUID();
      const evidence:ComputeEvidence={
        requestId:input.requestId,
        definition:{id:definition.id,revision:Number(definition.revision),digest:definition.digest},
        definitionSnapshot:definition.definition,
        sources:[],compiled:{kind:definition.definition.kind,limit:definition.definition.limit,fieldCount:definition.definition.fields.length,filterCount:definition.definition.filters.length,sortCount:definition.definition.sort.length,joinCount:(definition.definition.joins??[]).length,aggregation:Boolean(definition.definition.aggregation)},
        durationMs:0,
      };
      const [inserted]=records<ComputeRunRow>(await tx.execute(sql`insert into metaontoos_data.compute_runs(workspace_id,id,definition_id,definition_revision,definition_digest,status,request_digest,evidence) values(${this.config.workspaceId},${runId}::uuid,${id}::uuid,${Number(definition.revision)},${definition.digest},'pending',${requestDigest},${JSON.stringify(evidence)}::jsonb) on conflict (workspace_id,definition_id,request_digest) do nothing returning ${sql.raw(computeRunColumns)}`));
      if(inserted)return {existing:false as const,row:inserted};
      const [winner]=records<ComputeRunRow>(await tx.execute(sql`select ${sql.raw(computeRunColumns)} from metaontoos_data.compute_runs where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid and request_digest=${requestDigest}`));
      return {existing:true as const,row:winner!};
    },'write');
    if(created.existing)return computeRunView(created.row);

    const started=Date.now();
    let definition:ComputeDefinition;
    try{definition=parseComputeDefinition(created.row.evidence.definitionSnapshot);}
    catch(error){await this.failComputeRun(created.row,error,Date.now()-started);throw error;}
    try{
      const prepared=await this.transaction(async(tx,state,access)=>{
        const schemas=await this.loadComputeSources(tx,definition.sources,access.hiddenFields,state);
        return {compiled:compileComputeDefinition(definition,schemas),schemas};
      },'read',false);
      await this.transaction(async tx=>{await tx.execute(sql`update metaontoos_data.compute_runs set status='running' where workspace_id=${this.config.workspaceId} and id=${created.row.id}::uuid and status='pending'`);return true;},'write');
      const execution=executeComputeDefinition(prepared.compiled);
      const durationMs=Date.now()-started;
      const snapshot=await this.persistComputeResult(created.row.id,execution.columns,execution.rows);
      const evidence:ComputeEvidence={
        ...created.row.evidence,
        sources:prepared.schemas.map(schema=>({kind:schema.kind,id:schema.id,name:schema.name,rowCount:schema.rows.length,columnCount:schema.columns.length})),
        output:{columns:execution.columns,rowCount:execution.rowCount,sha256:snapshot.sha256,storageKey:snapshot.storageKey},
        durationMs,
      };
      const [row]=records<ComputeRunRow>(await this.transaction(async tx=>records<ComputeRunRow>(await tx.execute(sql`update metaontoos_data.compute_runs set status='succeeded',result_snapshot_id=${snapshot.id}::uuid,result_row_count=${execution.rowCount},error_code=null,evidence=${JSON.stringify(evidence)}::jsonb,finished_at=now() where workspace_id=${this.config.workspaceId} and id=${created.row.id}::uuid returning ${sql.raw(computeRunColumns)}`)),'write'));
      return computeRunView(row!);
    }catch(error){
      await this.failComputeRun(created.row,error,Date.now()-started);
      throw error;
    }
  }
  private async failComputeRun(row:ComputeRunRow,error:unknown,durationMs:number):Promise<void>{
    const failure=error as {code?:string;message?:string};
    const code=typeof failure?.code==='string'&&failure.code?failure.code:'COMPUTE_FAILED';
    const evidence:ComputeEvidence={...row.evidence,durationMs,error:{code,message:typeof failure?.message==='string'?failure.message:'计算执行失败。'}};
    // A failed receipt must never mask the execution error the caller needs to see.
    try{await this.transaction(async tx=>{await tx.execute(sql`update metaontoos_data.compute_runs set status='failed',error_code=${code},evidence=${JSON.stringify(evidence)}::jsonb,finished_at=now() where workspace_id=${this.config.workspaceId} and id=${row.id}::uuid and status in ('pending','running')`);return true;},'write');}catch{}
  }
  listComputeRuns(value:unknown={}):Promise<ComputeRunList>{
    const query=computeRunQuery(value);
    return this.transaction(async tx=>{
      const rows=records<ComputeRunRow>(await tx.execute(sql`select ${sql.raw(computeRunColumns)} from metaontoos_data.compute_runs where workspace_id=${this.config.workspaceId}${query.definitionId?sql` and definition_id=${query.definitionId}::uuid`:sql``} order by created_at desc,id desc limit ${query.limit}`));
      return {items:rows.map(computeRunView)};
    });
  }
  getComputeRun(id:string):Promise<ComputeRun>{
    computeId(id);
    return this.transaction(async tx=>{
      const [row]=records<ComputeRunRow>(await tx.execute(sql`select ${sql.raw(computeRunColumns)} from metaontoos_data.compute_runs where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('计算运行不存在。',404,'COMPUTE_RUN_NOT_FOUND');
      return computeRunView(row);
    });
  }
  // ---- Versioned metric definitions and server-compiled queries --------------------------------
  async metricDefinitions():Promise<MetricDefinitionList>{
    return this.transaction(async tx=>{
      const rows=records<MetricDefinitionRow>(await tx.execute(sql`select ${sql.raw(metricDefinitionColumns)} from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} order by updated_at desc,id desc limit ${METRIC_LIMITS.definitions}`));
      return {items:rows.map(metricDefinitionView)};
    });
  }
  async getMetricDefinition(id:string):Promise<MetricDefinitionDetail>{
    metricQueryId(id);
    return this.transaction(async tx=>{
      const [row]=records<MetricDefinitionRow>(await tx.execute(sql`select ${sql.raw(metricDefinitionColumns)} from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('指标定义不存在。',404,'METRIC_DEFINITION_NOT_FOUND');
      const versions=records<MetricVersionRow>(await tx.execute(sql`select ${sql.raw(metricVersionColumns)} from metaontoos_data.metric_definition_versions where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid order by revision desc limit ${METRIC_LIMITS.versions}`));
      return {...metricDefinitionView(row),recentVersions:versions.map(metricVersionSummary)};
    });
  }
  async createMetricDefinition(value:unknown):Promise<MetricDefinitionView>{
    const input=metricDefinitionCreateInput(value);
    return this.transaction(async(tx,state,access)=>{
      const schema=await this.loadComputeSource(tx,input.definition.source,access.hiddenFields,state);
      compileMetricDefinition(input.definition,schema);
      const id=randomUUID(),digest=metricDefinitionDigest(input.definition);
      const [row]=records<MetricDefinitionRow>(await tx.execute(sql`insert into metaontoos_data.metric_definitions(workspace_id,id,name,revision,definition,digest,status,created_by) values(${this.config.workspaceId},${id}::uuid,${input.name},1,${JSON.stringify(input.definition)}::jsonb,${digest},'active',${this.principal}) returning ${sql.raw(metricDefinitionColumns)}`));
      await tx.execute(sql`insert into metaontoos_data.metric_definition_versions(workspace_id,definition_id,revision,definition,digest,created_by) values(${this.config.workspaceId},${id}::uuid,1,${JSON.stringify(input.definition)}::jsonb,${digest},${this.principal})`);
      return metricDefinitionView(row!);
    },'write');
  }
  async updateMetricDefinition(id:string,value:unknown):Promise<MetricDefinitionView>{
    metricQueryId(id);const input=metricDefinitionUpdateInput(value);
    return this.transaction(async(tx,state,access)=>{
      const [row]=records<MetricDefinitionRow>(await tx.execute(sql`select ${sql.raw(metricDefinitionColumns)} from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!row)throw new DomainError('指标定义不存在。',404,'METRIC_DEFINITION_NOT_FOUND');
      if(Number(row.revision)!==input.revision)conflict();
      const definition=input.definition??row.definition;
      if(input.definition){const schema=await this.loadComputeSource(tx,input.definition.source,access.hiddenFields,state);compileMetricDefinition(input.definition,schema);}
      const name=input.name??row.name,status=input.status??row.status,digest=metricDefinitionDigest(definition),revision=Number(row.revision)+1;
      const [updated]=records<MetricDefinitionRow>(await tx.execute(sql`update metaontoos_data.metric_definitions set name=${name},definition=${JSON.stringify(definition)}::jsonb,digest=${digest},status=${status},revision=${revision},updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and revision=${input.revision} returning ${sql.raw(metricDefinitionColumns)}`));
      if(!updated)conflict();
      await tx.execute(sql`insert into metaontoos_data.metric_definition_versions(workspace_id,definition_id,revision,definition,digest,created_by) values(${this.config.workspaceId},${id}::uuid,${revision},${JSON.stringify(definition)}::jsonb,${digest},${this.principal})`);
      return metricDefinitionView(updated!);
    },'write');
  }
  async metricVersions(id:string):Promise<{items:MetricVersionSummary[]}>{
    metricQueryId(id);
    return this.transaction(async tx=>{
      await this.assertMetricDefinition(tx,id);
      const rows=records<MetricVersionRow>(await tx.execute(sql`select ${sql.raw(metricVersionColumns)} from metaontoos_data.metric_definition_versions where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid order by revision desc limit ${METRIC_LIMITS.versions}`));
      return {items:rows.map(metricVersionSummary)};
    });
  }
  async metricVersion(id:string,revisionValue:number):Promise<MetricVersion>{
    metricQueryId(id);const revision=metricRevision(revisionValue);
    return this.transaction(async tx=>{
      await this.assertMetricDefinition(tx,id);
      const [row]=records<MetricVersionRow>(await tx.execute(sql`select ${sql.raw(metricVersionColumns)} from metaontoos_data.metric_definition_versions where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid and revision=${revision}`));
      if(!row)throw new DomainError('指标版本不存在。',404,'METRIC_VERSION_NOT_FOUND');
      return metricVersionView(row);
    });
  }
  /**
   * Compile and execute the requested definition revision. The definition is always re-resolved
   * against the current source structure with this identity's hidden fields removed; callers can
   * only filter declared columns and group by declared dimensions.
   */
  async queryMetric(id:string,value:unknown):Promise<MetricQueryResult>{
    metricQueryId(id);const query=parseMetricQueryInput(value);
    return this.transaction(async(tx,state,access)=>{
      const [row]=records<MetricDefinitionRow>(await tx.execute(sql`select ${sql.raw(metricDefinitionColumns)} from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('指标定义不存在。',404,'METRIC_DEFINITION_NOT_FOUND');
      if(row.status!=='active')throw new DomainError('指标定义已停用，不能查询。',409,'METRIC_DEFINITION_DISABLED');
      const revision=query.revision??Number(row.revision);
      const definition=revision===Number(row.revision)?row.definition:await this.metricDefinitionAt(tx,id,revision);
      return this.executeMetric(tx,definition,revision,query,access.hiddenFields,state);
    },'read');
  }
  async diffMetricVersions(id:string,fromValue:number,toValue:number):Promise<MetricVersionDiff>{
    metricQueryId(id);const from=metricRevision(fromValue),to=metricRevision(toValue);
    return this.transaction(async tx=>{
      await this.assertMetricDefinition(tx,id);
      const [left]=records<MetricVersionRow>(await tx.execute(sql`select ${sql.raw(metricVersionColumns)} from metaontoos_data.metric_definition_versions where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid and revision=${from}`));
      const [right]=records<MetricVersionRow>(await tx.execute(sql`select ${sql.raw(metricVersionColumns)} from metaontoos_data.metric_definition_versions where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid and revision=${to}`));
      if(!left||!right)throw new DomainError('指标版本不存在。',404,'METRIC_VERSION_NOT_FOUND');
      return diffMetricDefinitions(from,to,parseMetricDefinition(left.definition),parseMetricDefinition(right.definition));
    });
  }
  async checkMetricConsistency(id:string,value:unknown):Promise<MetricConsistencyResult>{
    metricQueryId(id);const input=parseMetricConsistencyInput(value);
    return this.transaction(async(tx,state,access)=>{
      const [row]=records<MetricDefinitionRow>(await tx.execute(sql`select ${sql.raw(metricDefinitionColumns)} from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!row)throw new DomainError('指标定义不存在。',404,'METRIC_DEFINITION_NOT_FOUND');
      if(row.status!=='active')throw new DomainError('指标定义已停用，不能做一致性对比。',409,'METRIC_DEFINITION_DISABLED');
      const current=Number(row.revision),a=input.a??Math.max(1,current-1),b=input.b??current;
      const left=await this.compileMetricRevision(tx,row,a,access.hiddenFields,state);
      const right=await this.compileMetricRevision(tx,row,b,access.hiddenFields,state);
      const leftResult=executeMetricQuery(left,resolveMetricQuery(left,input.query),a);
      const rightResult=executeMetricQuery(right,resolveMetricQuery(right,input.query),b);
      return compareMetricResults(leftResult,rightResult);
    },'read');
  }
  private async assertMetricDefinition(tx:OntologyTransaction,id:string):Promise<void>{
    const [row]=records<{id:string}>(await tx.execute(sql`select id::text from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
    if(!row)throw new DomainError('指标定义不存在。',404,'METRIC_DEFINITION_NOT_FOUND');
  }
  private async metricDefinitionAt(tx:OntologyTransaction,id:string,revision:number):Promise<MetricDefinition>{
    const [row]=records<MetricVersionRow>(await tx.execute(sql`select ${sql.raw(metricVersionColumns)} from metaontoos_data.metric_definition_versions where workspace_id=${this.config.workspaceId} and definition_id=${id}::uuid and revision=${revision}`));
    if(!row)throw new DomainError('指标版本不存在。',404,'METRIC_VERSION_NOT_FOUND');
    return parseMetricDefinition(row.definition);
  }
  private async compileMetricRevision(tx:OntologyTransaction,row:MetricDefinitionRow,revision:number,hidden:string[],state:SharedState):Promise<MetricCompiled>{
    const definition=revision===Number(row.revision)?parseMetricDefinition(row.definition):await this.metricDefinitionAt(tx,row.id,revision);
    const schema=await this.loadComputeSource(tx,definition.source,hidden,state);
    return compileMetricDefinition(definition,schema);
  }
  private async executeMetric(tx:OntologyTransaction,definition:MetricDefinition,revision:number,query:MetricQueryInput,hidden:string[],state:SharedState):Promise<MetricQueryResult>{
    const schema=await this.loadComputeSource(tx,definition.source,hidden,state);
    const compiled=compileMetricDefinition(definition,schema);
    return executeMetricQuery(compiled,resolveMetricQuery(compiled,query),revision);
  }
  private async loadComputeSources(tx:OntologyTransaction,sources:ComputeSource[],hidden:string[],state:SharedState):Promise<ComputeSourceSchema[]>{
    const schemas:ComputeSourceSchema[]=[];
    for(const source of sources)schemas.push(await this.loadComputeSource(tx,source,hidden,state));
    return schemas;
  }
  /** Bounded source read shared by validation and execution; never more than 20,000 rows per source. */
  private async loadComputeSource(tx:OntologyTransaction,source:ComputeSource,hidden:string[],state:SharedState):Promise<ComputeSourceSchema>{
    const tooLarge=()=>new DomainError('计算来源超过 2 万行上限，请先缩小来源或改用列式快照。',422,'COMPUTE_SOURCE_TOO_LARGE');
    if(source.kind==='asset'){
      const row=await this.lookup(tx,source.id);
      if(row.kind!=='table')throw new DomainError('计算来源仅支持表格式资产。',422,'COMPUTE_SOURCE_UNAVAILABLE');
      if(row.provider!=='http')await assertStoredAssetEnabled(tx,this.config.workspaceId,row.dataset_id,row.sheet,row.kind);
      else if(row.status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
      const all=columns(row,[]),visible=columns(row,hidden);
      if(!visible.length&&all.length)throw new DomainError('当前身份不能读取此计算来源的字段。',403,'COMPUTE_SOURCE_FORBIDDEN');
      if(!visible.length&&Number(row.row_count))throw new DomainError('计算来源缺少可解释的结构。',422,'COMPUTE_SOURCE_UNAVAILABLE');
      let raw:{row:number;values:unknown[]}[];
      if(row.provider==='http'){
        const runId=row.integration_mode==='copy'?row.integration_current_run_id:row.integration_last_query_run_id;if(!runId)throw new DomainError('来源尚未取得数据，不能执行计算。',409,'COMPUTE_SOURCE_UNAVAILABLE');
        const [run]=records<{status:string;complete:boolean;snapshot:{source:{config:{auth:DataHttpAuth}}}}>(await tx.execute(sql`select status,complete,snapshot from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid and dataset_id=${row.dataset_id}`));
        if(run?.status!=='succeeded'||!run.complete)throw new DomainError('当前运行没有可读取的完整结果。',409,'COMPUTE_SOURCE_UNAVAILABLE');
        if(row.integration_mode==='live'){const [httpSource]=records<{auth:DataHttpAuth}>(await tx.execute(sql`select payload->'config'->'auth' as auth from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and id=${row.integration_source_id}::uuid`));if(!httpSource)unavailable();assertHttpCredentialScope(state,this.principal,httpSource!.auth);assertHttpCredentialScope(state,this.principal,run.snapshot.source.config.auth);}
        raw=records<{row:number;values:unknown[]}>(await tx.execute(sql`select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id=${runId}::uuid order by row_index limit ${COMPUTE_LIMITS.sourceRows+1}`));
      }else{
        raw=records<{row:number;values:unknown[]}>(await tx.execute(sql`select original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id} and sheet=${row.sheet} order by row_index limit ${COMPUTE_LIMITS.sourceRows+1}`));
      }
      if(raw.length>COMPUTE_LIMITS.sourceRows)throw tooLarge();
      const normalized=raw.map(item=>({row:Number(item.row),values:(Array.isArray(item.values)?item.values:[]).map(columnarCell)}));
      const projected=projectRows(normalized,visible),columnsOut=visible.map((column,index)=>({id:column.id,name:column.name,type:inferColumnarType(projected.map(item=>item.values[index]??''))}));
      return {kind:'asset',id:source.id,name:row.name,columns:columnsOut,rows:projected};
    }
    const [dataset]=records<{payload:{mode?:string;status?:string;name?:string}|null;current_run_id:string|null;last_query_run_id:string|null;source_status:string|null}>(await tx.execute(sql`select d.payload,d.current_run_id,d.last_query_run_id,s.payload->>'status' as source_status from metaontoos_data.integration_datasets d left join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${this.config.workspaceId} and d.id=${source.id}`));
    if(!dataset)throw new DomainError('计算来源数据集不存在或不在当前工作区。',404,'COMPUTE_SOURCE_NOT_FOUND');
    const payload=dataset.payload??{};
    if(payload.status!=='active'||dataset.source_status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
    const runId=payload.mode==='copy'?dataset.current_run_id:payload.mode==='live'?dataset.last_query_run_id:null;
    if(!runId)throw new DomainError('数据集尚无完整成功的运行结果。',409,'COMPUTE_SOURCE_UNAVAILABLE');
    const [run]=records<{status:string;complete:boolean;row_count:number;checkpoint:{columns?:{id?:unknown;name?:unknown}[]}|null;snapshot:{columns?:{id?:unknown;name?:unknown}[]}|null}>(await tx.execute(sql`select status,complete,row_count,checkpoint,snapshot from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid and dataset_id=${source.id}`));
    if(!run||run.status!=='succeeded'||!run.complete)throw new DomainError('当前运行没有可读取的完整结果。',409,'COMPUTE_SOURCE_UNAVAILABLE');
    const rawColumns=(run.checkpoint?.columns?.length?run.checkpoint.columns:run.snapshot?.columns??[]);
    const stored=rawColumns.map((column,index)=>({id:typeof column.id==='string'&&column.id?column.id:'column-'+(index+1),name:typeof column.name==='string'?column.name:'',ordinal:columnOrdinal(column.id,index+1)}));
    if(!stored.length)throw new DomainError('当前运行没有可读取的列结构。',409,'COMPUTE_SOURCE_UNAVAILABLE');
    const visible=stored.filter(column=>!hidden.includes(column.name)&&!hidden.includes(column.id));
    if(!visible.length)throw new DomainError('当前身份不能读取此计算来源的字段。',403,'COMPUTE_SOURCE_FORBIDDEN');
    const raw=records<{row:number;values:unknown[]}>(await tx.execute(sql`with recursive chain(id,base) as (
      select id,(checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${runId}::uuid
      union all select r.id,(r.checkpoint->>'baseRunId')::uuid from metaontoos_data.integration_runs r join chain c on r.id=c.base where r.workspace_id=${this.config.workspaceId}
    ) select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${this.config.workspaceId} and run_id in (select id from chain) order by row_index limit ${COMPUTE_LIMITS.sourceRows+1}`));
    if(raw.length>COMPUTE_LIMITS.sourceRows)throw tooLarge();
    if(raw.length!==Number(run.row_count))throw new DomainError('运行记录的行数与运行证据不一致，不能执行计算。',409,'COMPUTE_SOURCE_UNAVAILABLE');
    const rows=raw.map(item=>({row:Number(item.row),values:visible.map(column=>columnarCell(Array.isArray(item.values)?item.values[column.ordinal-1]:undefined))}));
    const columnsOut=visible.map((column,index)=>({id:column.id,name:column.name,type:inferColumnarType(rows.map(item=>item.values[index]??''))}));
    return {kind:'dataset',id:source.id,name:payload.name||source.id,columns:columnsOut,rows};
  }
  /** Persist one run's result as an immutable compute-result Parquet snapshot. */
  private async persistComputeResult(runId:string,columns:DataColumnarColumn[],rows:{row:number;values:string[]}[]):Promise<{id:string;sha256:string;storageKey:string}>{
    const storage=this.storage();if(!storage)throw new DomainError('对象存储尚未配置，不能保存计算结果。',422,'OBJECT_STORAGE_UNAVAILABLE');
    const bytes=encodeColumnar(columns,rows),sha256=columnarDigest(bytes),storageKey=await storage.put(this.config.workspaceId,sha256,bytes,'application/vnd.apache.parquet'),id=randomUUID();
    await this.transaction(async tx=>{
      await tx.execute(sql`insert into metaontoos_data.columnar_snapshots(workspace_id,id,source_kind,source_id,sha256,storage_key,row_count,columns,format) values(${this.config.workspaceId},${id}::uuid,'compute-result',${runId},${sha256},${storageKey},${rows.length},${JSON.stringify(columns)}::jsonb,'parquet')`);
      await tx.execute(sql`insert into metaontoos_storage.objects(workspace_id,sha256,size,content_type,storage_key) values(${this.config.workspaceId},${sha256},${bytes.byteLength},'application/vnd.apache.parquet',${storageKey}) on conflict (workspace_id,sha256) do nothing`);
      return true;
    },'write');
    return {id,sha256,storageKey};
  }
  // ---- Published data services, consumers, quotas and invocation evidence ----------------------
  listDataServices():Promise<DataServiceList>{
    return this.transaction(async tx=>{
      const rows=records<DataServiceRow>(await tx.execute(sql`select ${sql.raw(dataServiceColumns)},(select count(*)::int from metaontoos_data.data_service_invocations i where i.workspace_id=s.workspace_id and i.service_id=s.id) as invocation_count from metaontoos_data.data_services s where s.workspace_id=${this.config.workspaceId} order by s.updated_at desc,s.id desc limit ${SERVICE_LIMITS.services}`));
      return {items:rows.map(row=>dataServiceView(row,Number(row.invocation_count??0)))};
    });
  }
  dataService(id:string):Promise<DataServiceDetail>{
    dataServiceId(id);
    return this.transaction(async tx=>{
      const [row]=records<DataServiceRow>(await tx.execute(sql`select ${sql.raw(dataServiceColumns)},(select count(*)::int from metaontoos_data.data_service_invocations i where i.workspace_id=s.workspace_id and i.service_id=s.id) as invocation_count from metaontoos_data.data_services s where s.workspace_id=${this.config.workspaceId} and s.id=${id}::uuid`));
      if(!row)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      const versions=records<DataServiceVersionRow>(await tx.execute(sql`select ${sql.raw(dataServiceVersionColumns)} from metaontoos_data.data_service_versions where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid order by revision desc limit ${SERVICE_LIMITS.versions}`));
      return {...dataServiceView(row,Number(row.invocation_count??0)),recentVersions:versions.map(dataServiceVersionSummary)};
    });
  }
  createDataService(value:unknown):Promise<DataServiceView>{
    const input=dataServiceCreateInput(value);
    return this.transaction(async(tx,state,access)=>{
      const runtime=await this.loadDataServiceSource(tx,input.definition.source,access.hiddenFields,state);
      this.validateDataServiceContract(input.definition,runtime);
      const id=randomUUID(),digest=dataServiceDefinitionDigest(input.definition);
      const [row]=records<DataServiceRow>(await tx.execute(sql`insert into metaontoos_data.data_services(workspace_id,id,name,revision,definition,digest,status,created_by) values(${this.config.workspaceId},${id}::uuid,${input.name},1,${JSON.stringify(input.definition)}::jsonb,${digest},'draft',${this.principal}) returning ${sql.raw(dataServiceColumns)}`));
      return dataServiceView(row!);
    },'write');
  }
  updateDataService(id:string,value:unknown):Promise<DataServiceView>{
    dataServiceId(id);const input=dataServiceUpdateInput(value);
    return this.transaction(async(tx,state,access)=>{
      const [row]=records<DataServiceRow>(await tx.execute(sql`select ${sql.raw(dataServiceColumns)} from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!row)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      this.assertDataServiceOwner(row,'只有数据服务创建者可以修改契约。');
      if(row.status==='retired')throw new DomainError('数据服务已停用，不能再修改。',409,'SERVICE_RETIRED');
      if(Number(row.revision)!==input.revision)conflict();
      const definition=input.definition??row.definition;
      if(input.definition){
        const runtime=await this.loadDataServiceSource(tx,input.definition.source,access.hiddenFields,state);
        this.validateDataServiceContract(input.definition,runtime);
      }
      const name=input.name??row.name,digest=dataServiceDefinitionDigest(definition),revision=Number(row.revision)+1;
      // Editing a published contract starts the next draft revision; it must be published again.
      const status:DataServiceStatus=row.status==='published'?'draft':row.status;
      const [updated]=records<DataServiceRow>(await tx.execute(sql`update metaontoos_data.data_services set name=${name},definition=${JSON.stringify(definition)}::jsonb,digest=${digest},status=${status},revision=${revision},published_at=${status==='draft'?null:row.published_at},updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and revision=${input.revision} returning ${sql.raw(dataServiceColumns)}`));
      if(!updated)conflict();
      return dataServiceView(updated!);
    },'write');
  }
  publishDataService(id:string):Promise<DataServiceDetail>{
    dataServiceId(id);
    return this.transaction(async(tx,state,access)=>{
      const [row]=records<DataServiceRow>(await tx.execute(sql`select ${sql.raw(dataServiceColumns)} from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!row)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      this.assertDataServiceOwner(row,'只有数据服务创建者可以发布契约。');
      if(row.status==='published')throw new DomainError('数据服务当前修订已发布。',409,'SERVICE_ALREADY_PUBLISHED');
      if(row.status==='retired')throw new DomainError('数据服务已停用，不能发布。',409,'SERVICE_RETIRED');
      const runtime=await this.loadDataServiceSource(tx,row.definition.source,access.hiddenFields,state);
      this.validateDataServiceContract(row.definition,runtime);
      await tx.execute(sql`insert into metaontoos_data.data_service_versions(workspace_id,service_id,revision,definition,digest,created_by) values(${this.config.workspaceId},${id}::uuid,${Number(row.revision)},${JSON.stringify(row.definition)}::jsonb,${row.digest},${this.principal}) on conflict(workspace_id,service_id,revision) do nothing`);
      const [updated]=records<DataServiceRow>(await tx.execute(sql`update metaontoos_data.data_services set status='published',published_at=now(),updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and revision=${Number(row.revision)} returning ${sql.raw(dataServiceColumns)}`));
      const [count]=records<{count:number}>(await tx.execute(sql`select count(*)::int as count from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid`));
      const versions=records<DataServiceVersionRow>(await tx.execute(sql`select ${sql.raw(dataServiceVersionColumns)} from metaontoos_data.data_service_versions where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid order by revision desc limit ${SERVICE_LIMITS.versions}`));
      return {...dataServiceView(updated!,Number(count?.count??0)),recentVersions:versions.map(dataServiceVersionSummary)};
    },'write');
  }
  retireDataService(id:string):Promise<DataServiceView>{
    dataServiceId(id);
    return this.transaction(async tx=>{
      const [row]=records<DataServiceRow>(await tx.execute(sql`select ${sql.raw(dataServiceColumns)} from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!row)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      this.assertDataServiceOwner(row,'只有数据服务创建者可以停用契约。');
      if(row.status==='retired')return dataServiceView(row);
      const [updated]=records<DataServiceRow>(await tx.execute(sql`update metaontoos_data.data_services set status='retired',updated_at=now() where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning ${sql.raw(dataServiceColumns)}`));
      const [count]=records<{count:number}>(await tx.execute(sql`select count(*)::int as count from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid`));
      return dataServiceView(updated!,Number(count?.count??0));
    },'write');
  }
  serviceConsumers(id:string):Promise<DataServiceConsumerList>{
    dataServiceId(id);
    return this.transaction(async tx=>{
      const [service]=records<{created_by:string;status:DataServiceStatus}>(await tx.execute(sql`select created_by,status from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!service)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      const owner=service.created_by===this.principal;
      const scoped=owner?sql``:sql` and c.consumer_id=${this.principal}`,windowStart=quotaWindowStart().toISOString();
      const rows=records<DataServiceConsumerRow>(await tx.execute(sql`select c.service_id::text,c.consumer_id,c.label,c.status,c.quota_per_hour,c.created_by,c.created_at,c.approved_by,c.approved_at,(select count(*)::int from metaontoos_data.data_service_invocations i where i.workspace_id=c.workspace_id and i.service_id=c.service_id and i.consumer_id=c.consumer_id and i.status='succeeded' and i.at > ${windowStart}::timestamptz) as used_last_hour from metaontoos_data.data_service_consumers c where c.workspace_id=${this.config.workspaceId} and c.service_id=${id}::uuid${scoped} order by c.created_at desc,c.consumer_id limit 100`));
      return {items:rows.map(dataServiceConsumerView)};
    });
  }
  registerServiceConsumer(id:string,value:unknown):Promise<DataServiceConsumer>{
    dataServiceId(id);const input=dataServiceConsumerRegisterInput(value);
    return this.transaction(async tx=>{
      const [service]=records<{created_by:string;status:DataServiceStatus}>(await tx.execute(sql`select created_by,status from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!service)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      if(service.status==='retired')throw new DomainError('数据服务已停用，不能注册消费方。',409,'SERVICE_RETIRED');
      const consumerId=input.consumerId??this.principal;
      if(service.created_by!==this.principal&&consumerId!==this.principal)throw new DomainError('只有数据服务创建者可以为其他消费方注册。',403,'SERVICE_FORBIDDEN');
      const [existing]=records<DataServiceConsumerRow>(await tx.execute(sql`select service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at from metaontoos_data.data_service_consumers where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} for update`));
      if(existing&&(existing.status==='pending'||existing.status==='active'))throw new DomainError('该消费方已注册此数据服务。',409,'CONSUMER_ALREADY_REGISTERED');
      const label=input.label??existing?.label??'';
      const quota=input.quotaPerHour??Number(existing?.quota_per_hour??0);
      const [row]=records<DataServiceConsumerRow>(await tx.execute(sql`insert into metaontoos_data.data_service_consumers(workspace_id,service_id,consumer_id,label,status,quota_per_hour,created_by) values(${this.config.workspaceId},${id}::uuid,${consumerId},${label},'pending',${quota},${this.principal}) on conflict(workspace_id,service_id,consumer_id) do update set label=excluded.label,status='pending',quota_per_hour=excluded.quota_per_hour,approved_by=null,approved_at=null returning service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at`));
      return dataServiceConsumerView({...row!,used_last_hour:0});
    },'write');
  }
  approveServiceConsumer(id:string,consumer:string):Promise<DataServiceConsumer>{
    dataServiceId(id);const consumerId=dataServiceConsumerId(consumer);
    return this.transaction(async tx=>{
      const [service]=records<{created_by:string}>(await tx.execute(sql`select created_by from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!service)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      if(service.created_by!==this.principal)throw new DomainError('只有数据服务创建者可以批准消费方。',403,'SERVICE_FORBIDDEN');
      const [existing]=records<DataServiceConsumerRow>(await tx.execute(sql`select service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at from metaontoos_data.data_service_consumers where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} for update`));
      if(!existing)throw new DomainError('消费方尚未注册，不能批准。',404,'CONSUMER_NOT_FOUND');
      if(existing.status==='revoked')throw new DomainError('消费方已被撤销，请重新注册后再批准。',409,'CONSUMER_REVOKED');
      if(existing.status==='active')return dataServiceConsumerView({...existing,used_last_hour:0});
      const [row]=records<DataServiceConsumerRow>(await tx.execute(sql`update metaontoos_data.data_service_consumers set status='active',approved_by=${this.principal},approved_at=now() where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} returning service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at`));
      return dataServiceConsumerView({...row!,used_last_hour:0});
    },'write');
  }
  revokeServiceConsumer(id:string,consumer:string):Promise<DataServiceConsumer>{
    dataServiceId(id);const consumerId=dataServiceConsumerId(consumer);
    return this.transaction(async tx=>{
      const [service]=records<{created_by:string}>(await tx.execute(sql`select created_by from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!service)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      if(service.created_by!==this.principal)throw new DomainError('只有数据服务创建者可以撤销消费方。',403,'SERVICE_FORBIDDEN');
      const [existing]=records<DataServiceConsumerRow>(await tx.execute(sql`select service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at from metaontoos_data.data_service_consumers where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} for update`));
      if(!existing)throw new DomainError('消费方尚未注册。',404,'CONSUMER_NOT_FOUND');
      if(existing.status==='revoked')return dataServiceConsumerView({...existing,used_last_hour:0});
      const [row]=records<DataServiceConsumerRow>(await tx.execute(sql`update metaontoos_data.data_service_consumers set status='revoked' where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} returning service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at`));
      return dataServiceConsumerView({...row!,used_last_hour:0});
    },'write');
  }
  /**
   * Invoke a published service as an approved consumer. The contract revision is frozen at call
   * time; the caller can only add filters over columns the contract/source already exposes. A
   * repeated (service, consumer, requestId) replays the stored outcome and never consumes quota.
   */
  async invokeDataService(id:string,value:unknown):Promise<DataServiceInvokeResult>{
    dataServiceId(id);const input=dataServiceInvokeInput(value);
    const started=Date.now();
    const outcome=await this.transaction(async(tx,state,access):Promise<
      |{kind:'success';row:DataServiceInvocationRow;result:ServiceRunPage;complete:boolean;pagination?:ServicePagePagination}
      |{kind:'replay';row:DataServiceInvocationRow}
      |{kind:'error';row:DataServiceInvocationRow}>=>{
      const [service]=records<DataServiceRow>(await tx.execute(sql`select ${sql.raw(dataServiceColumns)} from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
      if(!service)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      const consumerId=input.consumerId??this.principal;
      dataServiceInvocationKey(id,consumerId,input.requestId);
      if(service.created_by!==this.principal&&consumerId!==this.principal)throw new DomainError('只有数据服务创建者可以代其他消费方调用。',403,'SERVICE_FORBIDDEN');
      const [existing]=records<DataServiceInvocationRow>(await tx.execute(sql`select ${sql.raw(dataServiceInvocationColumns)} from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} and request_id=${input.requestId}`));
      if(existing)return {kind:'replay',row:existing};
      if(service.status==='retired')throw new DomainError('数据服务已退役，不能调用。',410,'SERVICE_RETIRED');
      if(service.status!=='published')throw new DomainError('数据服务尚未发布，不能调用。',409,'SERVICE_NOT_PUBLISHED');
      const [consumer]=records<DataServiceConsumerRow>(await tx.execute(sql`select service_id::text,consumer_id,label,status,quota_per_hour,created_by,created_at,approved_by,approved_at from metaontoos_data.data_service_consumers where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} for update`));
      if(!consumer||consumer.status!=='active')throw new DomainError('消费方尚未获准调用此数据服务。',403,'CONSUMER_NOT_APPROVED');
      const source:DataServiceInvocationEvidence['source']={kind:service.definition.source.kind,id:service.definition.source.id,version:service.definition.source.version??null,...(service.definition.source.modelVersion?{modelVersion:service.definition.source.modelVersion}:{}),...(service.definition.source.typeId?{typeId:service.definition.source.typeId}:{}),digest:''};
      const serviceRef={id:service.id,revision:Number(service.revision),digest:service.digest};
      const quota=Number(consumer.quota_per_hour);
      if(quota>0){
        const [used]=records<{count:number}>(await tx.execute(sql`select count(*)::int as count from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} and status='succeeded' and at > ${quotaWindowStart().toISOString()}::timestamptz`));
        if(!quotaAvailable(quota,Number(used?.count??0))){
          const evidence:DataServiceInvocationEvidence={requestId:input.requestId,service:serviceRef,source,rowCount:0,columns:service.definition.columns,maskedColumns:access.hiddenFields.slice(),durationMs:Date.now()-started,error:{code:'QUOTA_EXCEEDED',message:'消费方每小时调用配额已用尽。',status:429}};
          const [row]=records<DataServiceInvocationRow>(await tx.execute(sql`insert into metaontoos_data.data_service_invocations(workspace_id,id,service_id,service_revision,consumer_id,request_id,status,row_count,duration_ms,error_code,evidence) values(${this.config.workspaceId},${randomUUID()}::uuid,${id}::uuid,${serviceRef.revision},${consumerId},${input.requestId},'quota_exceeded',null,${evidence.durationMs},'QUOTA_EXCEEDED',${JSON.stringify(evidence)}::jsonb) on conflict(workspace_id,service_id,consumer_id,request_id) do nothing returning ${sql.raw(dataServiceInvocationColumns)}`));
          if(row)return {kind:'error',row};
          const [winner]=records<DataServiceInvocationRow>(await tx.execute(sql`select ${sql.raw(dataServiceInvocationColumns)} from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} and request_id=${input.requestId}`));
          return {kind:'replay',row:winner!};
        }
      }
      let runtime:ServiceSourceRuntime|undefined;
      try{
        runtime=await this.loadDataServiceSource(tx,service.definition.source,access.hiddenFields,state);
        this.validateDataServiceContract(service.definition,runtime);
        resolveServiceFilters(input.filters??[],serviceContractColumns(runtime.columns,service.definition.columns,runtime.maskedColumns??[]));
        if((input.page!==undefined||input.pageSize!==undefined)&&service.definition.source.kind==='metric')throw new DomainError('指标来源暂不支持分页；请使用 limit 或改用其他来源。',422,'SERVICE_PAGINATION_UNSUPPORTED');
        if(input.pageSize!==undefined&&input.pageSize>service.definition.maxRows)throw new DomainError(`每页行数不能超过数据服务上限 ${service.definition.maxRows}。`,422,'SERVICE_PAGE_SIZE_EXCEEDED');
        const page=input.page??1,pageSize=input.pageSize??Math.min(input.limit??service.definition.maxRows,service.definition.maxRows);
        const offset=(page-1)*pageSize;
        const result=await runtime.run(service.definition,input.filters??[],pageSize,offset);
        const complete=result.complete!==false;
        let pagination:ServicePagePagination|undefined;
        if(service.definition.source.kind!=='metric'){
          const resolved=servicePagePagination(page,pageSize,result);
          // A partially scanned source cannot prove a later page does not exist, so the page is
          // refused with its own message instead of being reported as an ordinary empty page.
          if(resolved.kind==='out-of-range')throw new DomainError(resolved.truncated?'数据源只扫描了部分行，无法确认该页是否存在；请缩小过滤范围后重试。':'页码超出当前数据范围。',422,'SERVICE_PAGE_OUT_OF_RANGE');
          pagination=resolved.pagination;
        }
        if(Buffer.byteLength(JSON.stringify(result),'utf8')>1_000_000)throw new DomainError('数据服务返回结果超过 1 MiB，请缩小列或行数。',422,'SERVICE_RESULT_TOO_LARGE');
        const durationMs=Date.now()-started;
        const evidence:DataServiceInvocationEvidence={requestId:input.requestId,service:serviceRef,source:{...source,digest:runtime.digest,version:runtime.version??source.version},rowCount:result.rowCount,columns:result.columns.map(column=>column.id),maskedColumns:access.hiddenFields.slice(),durationMs,result:{columns:result.columns,rows:result.rows,...(pagination?{pagination}:{})}};
        const [row]=records<DataServiceInvocationRow>(await tx.execute(sql`insert into metaontoos_data.data_service_invocations(workspace_id,id,service_id,service_revision,consumer_id,request_id,status,row_count,duration_ms,error_code,evidence) values(${this.config.workspaceId},${randomUUID()}::uuid,${id}::uuid,${serviceRef.revision},${consumerId},${input.requestId},'succeeded',${result.rowCount},${durationMs},null,${JSON.stringify(evidence)}::jsonb) on conflict(workspace_id,service_id,consumer_id,request_id) do nothing returning ${sql.raw(dataServiceInvocationColumns)}`));
        if(row)return {kind:'success',row,result,complete,pagination};
        const [winner]=records<DataServiceInvocationRow>(await tx.execute(sql`select ${sql.raw(dataServiceInvocationColumns)} from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} and request_id=${input.requestId}`));
        return {kind:'replay',row:winner!};
      }catch(error){
        const failure=error as {code?:string;message?:string;status?:number};
        const code=typeof failure?.code==='string'&&failure.code?failure.code:'SERVICE_INVOCATION_FAILED';
        const status=typeof failure?.status==='number'?failure.status:422;
        const durationMs=Date.now()-started;
        const evidence:DataServiceInvocationEvidence={requestId:input.requestId,service:serviceRef,source,rowCount:0,columns:service.definition.columns.filter(id=>!access.hiddenFields.includes(id)),maskedColumns:access.hiddenFields.slice(),durationMs,error:{code,message:typeof failure?.message==='string'?failure.message:'数据服务调用失败。',status}};
        const [row]=records<DataServiceInvocationRow>(await tx.execute(sql`insert into metaontoos_data.data_service_invocations(workspace_id,id,service_id,service_revision,consumer_id,request_id,status,row_count,duration_ms,error_code,evidence) values(${this.config.workspaceId},${randomUUID()}::uuid,${id}::uuid,${serviceRef.revision},${consumerId},${input.requestId},${status===403?'denied':'failed'},null,${durationMs},${code},${JSON.stringify(evidence)}::jsonb) on conflict(workspace_id,service_id,consumer_id,request_id) do nothing returning ${sql.raw(dataServiceInvocationColumns)}`));
        if(row)return {kind:'error',row};
        const [winner]=records<DataServiceInvocationRow>(await tx.execute(sql`select ${sql.raw(dataServiceInvocationColumns)} from metaontoos_data.data_service_invocations where workspace_id=${this.config.workspaceId} and service_id=${id}::uuid and consumer_id=${consumerId} and request_id=${input.requestId}`));
        return {kind:'replay',row:winner!};
      }finally{
        if(runtime?.dispose)await runtime.dispose().catch(()=>{});
      }
    },'read',false,'read committed');
    if(outcome.kind==='success')return {invocation:dataServiceInvocationView(outcome.row),columns:outcome.result.columns,rows:outcome.result.rows,replayed:false,complete:outcome.complete,...(outcome.complete?{}:{truncated:true}),...(outcome.pagination?{pagination:outcome.pagination}:{})};
    if(outcome.kind==='replay'&&outcome.row.status==='succeeded'&&outcome.row.evidence.result){
      const pagination=outcome.row.evidence.result.pagination,complete=pagination?.complete!==false;
      return {invocation:dataServiceInvocationView(outcome.row),columns:outcome.row.evidence.result.columns,rows:outcome.row.evidence.result.rows,replayed:true,complete,...(complete?{}:{truncated:true}),...(pagination?{pagination}:{})};
    }
    throw this.dataServiceInvocationFailure(outcome.row);
  }
  serviceInvocations(id:string,value:unknown={}):Promise<DataServiceInvocationList>{
    dataServiceId(id);const query=dataServiceInvocationQuery(value);
    return this.transaction(async tx=>{
      const [service]=records<{created_by:string}>(await tx.execute(sql`select created_by from metaontoos_data.data_services where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
      if(!service)throw new DomainError('数据服务不存在。',404,'DATA_SERVICE_NOT_FOUND');
      if(service.created_by!==this.principal&&query.consumerId!==undefined&&query.consumerId!==this.principal)throw new DomainError('只有数据服务创建者可以查看其他消费方的调用记录。',403,'SERVICE_FORBIDDEN');
      const consumer=service.created_by===this.principal?(query.consumerId??null):this.principal;
      const filters=sql`workspace_id=${this.config.workspaceId} and service_id=${id}::uuid${consumer?sql` and consumer_id=${consumer}`:sql``}${query.from?sql` and at>=${query.from}::timestamptz`:sql``}${query.to?sql` and at<${query.to}::timestamptz`:sql``}${query.status?sql` and status=${query.status}`:sql``}`;
      const [total]=records<{count:number}>(await tx.execute(sql`select count(*)::int as count from metaontoos_data.data_service_invocations where ${filters}`));
      const rows=records<DataServiceInvocationRow>(await tx.execute(sql`select ${sql.raw(dataServiceInvocationColumns)} from metaontoos_data.data_service_invocations where ${filters} order by at desc,id desc limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
      const count=Number(total?.count??0);
      return {items:rows.map(row=>dataServiceInvocationView(row)),pagination:{page:query.page,pageSize:query.pageSize,total:count,totalPages:Math.max(1,Math.ceil(count/query.pageSize))}};
    });
  }
  private assertDataServiceOwner(row:Pick<DataServiceRow,'created_by'>,message:string):void{
    if(row.created_by!==this.principal)throw new DomainError(message,403,'SERVICE_FORBIDDEN');
  }
  private dataServiceInvocationFailure(row:DataServiceInvocationRow):DomainError{
    const error=row.evidence.error;
    if(row.status==='quota_exceeded')return new DomainError(error?.message??'消费方每小时调用配额已用尽。',429,'QUOTA_EXCEEDED',3600);
    return new DomainError(error?.message??'数据服务调用失败。',error?.status??422,row.error_code??'SERVICE_INVOCATION_FAILED');
  }
  private validateDataServiceContract(definition:DataServiceDefinition,runtime:ServiceSourceRuntime):void{
    for(const id of definition.columns)if(!runtime.columns.some(column=>column.id===id)&&!runtime.maskedColumns?.includes(id))throw new DomainError(`输出列 ${id} 不在当前可读来源或输出列中。`,422,'SERVICE_UNKNOWN_COLUMN');
    const contract=serviceContractColumns(runtime.columns,definition.columns,runtime.maskedColumns??[]);
    resolveServiceFilters(definition.filters??[],contract);
  }
  /**
   * Read one unfiltered object window past the semantic table prefix through the published page API.
   * The query is pinned to the data revision the contract was resolved against, so a concurrent write
   * fails the call (`SEMANTIC_REVISION_CHANGED`) instead of mixing two snapshots into one page.
   */
  private async readSemanticWindow(kernel:PlatformKernelService,source:{modelId:string;version:string;typeId:string},dataRevision:string,columns:DataColumnarColumn[],page:number,pageSize:number):Promise<string[][]>{
    const window=await kernel.page(this.session,'objects',{modelId:source.modelId,version:source.version,typeId:source.typeId,page,pageSize,dataRevision});
    // The page API returns whole objects; project them onto the exact visible table header so the
    // row shape matches `semanticTable` (object id, revision, then the authorized property values).
    const items=window.items.filter(isSemanticObject);
    if(items.length!==window.items.length)throw new DomainError('语义内核返回了非对象记录。',502,'SEMANTIC_KERNEL_PROTOCOL');
    return projectSemanticPageRows(items,columns);
  }
  /** Resolve the contract source against the caller's current authorization and field masks. */
  private async loadDataServiceSource(tx:OntologyTransaction,source:DataServiceSource,hidden:string[],state:SharedState):Promise<ServiceSourceRuntime>{
    if(source.kind==='asset'||source.kind==='dataset'){
      const schema=await this.loadComputeSource(tx,{kind:source.kind,id:source.id},hidden,state);
      const digest=metricSourceDigest(schema);
      return {kind:source.kind,id:source.id,version:null,digest,columns:schema.columns,filterColumns:schema.columns,
        run:(definition,invocationFilters,limit,offset)=>{
          const filters=resolveServiceFilters([...(definition.filters??[]),...invocationFilters],schema.columns);
          const rows=filterServiceRows(schema.rows.map(item=>item.values),filters);
          return selectServiceColumns(schema.columns,rows,definition.columns,limit,offset);
        }};
    }
    if(source.kind==='metric'){
      metricQueryId(source.id);
      const [row]=records<MetricDefinitionRow>(await tx.execute(sql`select ${sql.raw(metricDefinitionColumns)} from metaontoos_data.metric_definitions where workspace_id=${this.config.workspaceId} and id=${source.id}::uuid`));
      if(!row)throw new DomainError('数据服务的指标来源不存在。',404,'SERVICE_SOURCE_NOT_FOUND');
      if(row.status!=='active')throw new DomainError('数据服务的指标来源已停用。',409,'SERVICE_SOURCE_DISABLED');
      const current=Number(row.revision),revision=source.version??current;
      const definition=revision===current?parseMetricDefinition(row.definition):await this.metricDefinitionAt(tx,source.id,revision);
      const schema=await this.loadComputeSource(tx,definition.source,hidden,state);
      const compiled=compileMetricDefinition(definition,schema);
      const contractColumns:DataColumnarColumn[]=[
        ...compiled.measures.map(measureContractColumn),
        ...compiled.dimensions.map(dimension=>({id:dimension.id,name:dimension.name,type:'string' as const})),
        ...(compiled.grain?[{id:'time',name:'时间',type:'string' as const}]:[]),
      ];
      if(new Set(contractColumns.map(column=>column.id)).size!==contractColumns.length)throw new DomainError('指标来源的度量与维度标识重复，无法作为数据服务来源。',409,'SERVICE_SOURCE_AMBIGUOUS');
      const seen=new Set<string>(),filterColumns:DataColumnarColumn[]=[];
      for(const column of [...compiled.dimensions.map(dimension=>dimension.column),...compiled.measures.map(measure=>measure.column).filter((column):column is NonNullable<typeof column>=>Boolean(column)),...(compiled.grain?[compiled.grain.column]:[])]){
        if(seen.has(column.id))continue;seen.add(column.id);filterColumns.push({id:column.id,name:column.name,type:column.type});
      }
      const digest=combinationDigest(metricDefinitionDigest(definition),metricSourceDigest(schema));
      return {kind:'metric',id:source.id,version:revision,digest,columns:contractColumns,filterColumns,
        run:(serviceDefinition,invocationFilters,limit,_offset)=>{
          const selected=serviceDefinition.columns.map(id=>{
            const column=contractColumns.find(item=>item.id===id);
            if(!column)throw new DomainError(`输出列 ${id} 不在指标声明中。`,422,'SERVICE_UNKNOWN_COLUMN');
            return column;
          });
          // Definition filters are already compiled into `compiled.filters`; only invocation filters
          // are added here, so a base filter is never applied twice. Invocation filters use contract
          // output ids (dimension/measure/time), which are translated back to the declared source columns.
          const sourceColumnId=(id:string)=>{
            const dimension=compiled.dimensions.find(item=>item.id===id);
            if(dimension)return dimension.column.id;
            const measure=compiled.measures.find(item=>item.id===id);
            if(measure?.column)return measure.column.id;
            if(id==='time'&&compiled.grain)return compiled.grain.column.id;
            return id;
          };
          const translatedFilters=invocationFilters.map(filter=>({...filter,columnId:sourceColumnId(filter.columnId)}));
          const groupBy=serviceDefinition.columns.filter(id=>compiled.dimensions.some(dimension=>dimension.id===id)||(id==='time'&&compiled.grain));
          const resolved=resolveMetricQuery(compiled,{...(translatedFilters.length?{filters:translatedFilters as never}:{}),...(groupBy.length?{groupBy}:{}),limit});
          const result=executeMetricQuery(compiled,resolved,revision);
          return {columns:selected,rows:result.rows.map((row,index)=>({row:index+1,values:serviceDefinition.columns.map(id=>row.dimensions[id]??row.measures[id]??'')})),rowCount:result.rows.length,total:result.rows.length};
        }};
    }
    if(source.kind==='semantic'){
      if(!source.modelVersion||!source.typeId)throw new DomainError('语义来源缺少模型版本或对象类型。',422,'INVALID_DATA_REQUEST');
      const modelVersion=source.modelVersion,typeId=source.typeId;
      const kernel=new PlatformKernelService(this.config,undefined,undefined,undefined,undefined,new PostgresPlatformStateReader(this.config));
      let table:Awaited<ReturnType<PlatformKernelService['semanticTable']>>;
      try{table=await kernel.semanticTable(this.session,{modelId:source.id,version:modelVersion,typeId,limit:SEMANTIC_SCAN_LIMIT});}
      catch(error){await kernel.close().catch(()=>{});throw error;}
      const columns=table.columns.filter(column=>!hidden.includes(column.id));
      const visible=new Set(columns.map(column=>column.id));
      const rows=table.rows.map(item=>({row:item.row,values:item.values.filter((_value,index)=>visible.has(table.columns[index]!.id))}));
      const scanned=Math.min(rows.length,table.total);
      const digest=combinationDigest(table.model.digest,createHash('sha256').update(`${typeId}:${table.dataRevision}`).digest('hex'));
      return {kind:'semantic',id:source.id,version:null,modelVersion,typeId,digest,columns,filterColumns:columns,maskedColumns:hidden,
        dispose:()=>kernel.close().catch(()=>{}),
        run:async(definition,invocationFilters,limit,offset)=>{
          const filters=resolveServiceFilters([...(definition.filters??[]),...invocationFilters],columns);
          const selected=selectVisibleServiceColumns(columns,definition.columns);
          if(!selected.length)throw new DomainError('所有输出列均被字段权限隐藏。',403,'DATA_FIELDS_FORBIDDEN');
          // Filters run inside this process because the kernel has no server-side filter. Scan all
          // pinned pages so a match after the first 1000 rows is still found; the old prefix-only
          // behavior could only refuse the page and never returned later matches.
          if(filters.length&&table.total>scanned){
            const first={columns,rows:rows.map(item=>item.values),total:table.total,dataRevision:table.dataRevision};
            return scanFilteredSemanticPage({
              first,
              filters,
              selected,
              limit,
              offset,
              load:async(pageOffset,pageLimit)=>{
                const page=await kernel.semanticTable(this.session,{modelId:source.id,version:modelVersion,typeId,limit:pageLimit,offset:pageOffset,dataRevision:table.dataRevision});
                const pageColumns=page.columns.filter(column=>visible.has(column.id));
                const pageRows=page.rows.map(item=>({...item,values:item.values.filter((_value,index)=>visible.has(page.columns[index]!.id))})).map(item=>item.values);
                return {columns:pageColumns,rows:pageRows,total:page.total,dataRevision:page.dataRevision};
              },
            });
          }
          const window=semanticServiceWindow({filters:filters.length,total:table.total,scanned,offset,limit});
          if(window.kind==='out-of-range')throw new DomainError(window.truncated?'数据源只扫描了部分行，无法确认该页是否存在；请缩小过滤范围后重试。':'页码超出当前数据范围。',422,'SERVICE_PAGE_OUT_OF_RANGE');
          if(window.kind==='unaligned')throw new DomainError('语义来源分页必须按整页读取。',422,'INVALID_DATA_REQUEST');
          if(window.kind==='prefix')return semanticServicePage({columns,rows:rows.map(item=>item.values),total:table.total,filters,selected,limit,offset});
          // An unfiltered window past the prefix is read through the published page API, pinned to
          // the data revision the contract was resolved against, so the page is never a partial mix.
          const prefix=await this.readSemanticWindow(kernel,{modelId:source.id,version:modelVersion,typeId},table.dataRevision,columns,window.page,window.pageSize);
          const projected=selectServiceColumns(columns,prefix,selected,limit,0);
          return {columns:projected.columns,rows:projected.rows.map(item=>({...item,row:item.row+offset})),rowCount:projected.rowCount,total:table.total,scanned,complete:true};
        }};
    }
    computeId(source.id);
    const [row]=records<ComputeDefinitionRow>(await tx.execute(sql`select ${sql.raw(computeDefinitionColumns)} from metaontoos_data.compute_definitions where workspace_id=${this.config.workspaceId} and id=${source.id}::uuid`));
    if(!row)throw new DomainError('数据服务的计算定义来源不存在。',404,'SERVICE_SOURCE_NOT_FOUND');
    if(row.status!=='active')throw new DomainError('数据服务的计算定义来源已停用。',409,'SERVICE_SOURCE_DISABLED');
    if(source.version!==undefined&&source.version!==Number(row.revision))throw new DomainError('计算定义没有该历史版本；只能引用当前修订。',409,'SERVICE_SOURCE_VERSION_UNAVAILABLE');
    const definition=parseComputeDefinition(row.definition);
    const schemas=await this.loadComputeSources(tx,definition.sources,hidden,state);
    const compiled=compileComputeDefinition(definition,schemas);
    const schemaDigest=createHash('sha256').update(canonicalComputeJson(schemas.map(schema=>({kind:schema.kind,id:schema.id,columns:schema.columns,rowCount:schema.rows.length})))).digest('hex');
    return {kind:'compute',id:source.id,version:Number(row.revision),digest:combinationDigest(computeDefinitionDigest(definition),schemaDigest),columns:compiled.outputColumns,filterColumns:compiled.outputColumns,
      run:(serviceDefinition,invocationFilters,limit,offset)=>{
        const execution=executeComputeDefinition(compiled);
        const filters=resolveServiceFilters([...(serviceDefinition.filters??[]),...invocationFilters],execution.columns);
        const rows=filterServiceRows(execution.rows.map(item=>item.values),filters);
        return selectServiceColumns(execution.columns,rows,serviceDefinition.columns,limit,offset);
      }};
  }
  close():Promise<void>{return this.client.end();}
}
