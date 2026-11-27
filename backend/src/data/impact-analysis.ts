import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {PlatformAuthority,type AuthorizationLease} from '../ontology-kernel/platform-authority.ts';
import {Neo4jKernelStore} from '../ontology-kernel/neo4j/store.ts';
import type {KernelStore,ModelDefinition,ModelRecord} from '../ontology-kernel/contracts.ts';
import {KernelError} from '../ontology-kernel/contracts.ts';
import {canonicalDigest,validateModel} from '../ontology-kernel/validation.ts';
import {publicSemanticId} from '../ontology-kernel/controller.ts';
import {DomainError} from '../ontology/domain.ts';
import {dataPermission,decodeAssetIdentity} from './domain.ts';
import {leaseTx} from '../data-mapping/snapshot.ts';
import type {DataColumn} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {DataImpactAnalysis,DataImpactAsset,DataImpactColumn,DataImpactConsumer,DataImpactDataset,DataImpactMapping,DataImpactModel,DataImpactModelRef,DataImpactObjectType,DataImpactProperty,DataImpactQuery,DataImpactRelationType,DataModelImpact,DataModelImpactAdditive,DataModelImpactBreaking,DataModelImpactRequest} from '../../../frontend/packages/workbench/src/contracts/data-impact.ts';

/** The subset of a mapping plan the report needs; persisted plans contain more keys. */
export interface ImpactPlan {
  datasetId:string;
  sourceRunId?:string;
  model:DataImpactModelRef;
  typeId:string;
  identityColumnId?:string;
  identityColumnIds?:string[];
  fields:{propertyId:string;columnId:string}[];
  relations?:{relationId:string;targetTypeId:string}[];
  assetId?:string;
  assetRevision?:number;
}

export type ImpactColumnSource='run-checkpoint'|'asset-worksheet'|'dataset-current'|'missing';

export interface ImpactRunInput {
  id:string;
  status:string;
  updatedAt:string;
  plan:ImpactPlan;
  /** Source columns the plan was checked against; empty when they cannot be recovered. */
  sourceColumns:{id:string;name:string}[];
  columnSource:ImpactColumnSource;
  /** A file asset's worksheet changed after the run froze its revision. */
  revisionMismatch?:boolean;
}

export interface ImpactModelInput {
  modelId:string;
  version:string;
  digest:string;
  published:boolean;
  definition?:ModelDefinition;
}

export interface ImpactOtherRunInput {
  id:string;
  typeId:string;
  model:{modelId:string;version:string};
}

/** One published data service that may consume the analyzed asset, dataset or semantic type. */
export interface ImpactServiceInput {
  id:string;
  name:string;
  status:string;
  definition:{source:{kind:string;id:string;modelVersion?:string;typeId?:string}};
}

export interface ImpactBuildInput {
  asset:DataImpactAsset;
  dataset:DataImpactDataset;
  runs:ImpactRunInput[];
  models:ImpactModelInput[];
  /** Published model versions that can be scanned for application actions/flows. */
  publishedModels?:ImpactModelInput[];
  otherRuns?:ImpactOtherRunInput[];
  services?:ImpactServiceInput[];
  hiddenFields?:string[];
  warnings?:string[];
  generatedAt?:string;
  /** `unavailable` avoids claiming each model is missing when the kernel itself failed. */
  modelLookup?:'ok'|'unavailable';
  publishedLookup?:'ok'|'unavailable';
}

const modelKey=(model:{modelId:string;version:string})=>model.modelId+'@'+model.version;
const iso=(value:string):string=>{
 const time=Date.parse(value);
 return Number.isFinite(time)?new Date(time).toISOString():new Date(0).toISOString();
};

/**
 * Build the whole report from already-read facts. This is deliberately pure so tests can prove
 * column-level localization and warning behaviour without a database or a semantic kernel.
 */
export function buildImpactAnalysis(input:ImpactBuildInput):DataImpactAnalysis {
 const warnings=[...(input.warnings??[])],warn=(message:string)=>{if(!warnings.includes(message))warnings.push(message);};
 const records=new Map<string,ImpactModelInput>();
 for(const model of [...input.models,...(input.publishedModels??[])]){
  const key=modelKey(model),existing=records.get(key),merged={...existing,...model};
  if(!merged.definition&&existing?.definition)merged.definition=existing.definition;
  records.set(key,merged);
 }
 const definitions=new Map<string,ModelDefinition>();
 for(const [key,model]of records)if(model.definition)definitions.set(key,model.definition);
 const findType=(typeId:string,preferred?:string)=>{
  const preferredType=preferred===undefined?undefined:definitions.get(preferred)?.objectTypes.find(type=>type.id===typeId);
  if(preferredType)return preferredType;
  for(const definition of definitions.values()){const type=definition.objectTypes.find(candidate=>candidate.id===typeId);if(type)return type;}
  return undefined;
 };
 const findRelation=(relationId:string,preferred?:string)=>{
  const preferredType=preferred===undefined?undefined:definitions.get(preferred)?.relationTypes.find(type=>type.id===relationId);
  if(preferredType)return preferredType;
  for(const definition of definitions.values()){const type=definition.relationTypes.find(candidate=>candidate.id===relationId);if(type)return type;}
  return undefined;
 };
 const affectedProperties=new Map<string,Set<string>>(),mappings:DataImpactMapping[]=[];
 let hiddenColumns=0;
 for(const run of input.runs){
  const key=modelKey(run.plan.model),record=records.get(key),definition=definitions.get(key);
  if(!record&&input.modelLookup!=='unavailable')warn(`MODEL_NOT_FOUND: 运行 ${run.id} 引用的模型 ${key} 不在当前工作区。`);
  if(record&&!record.published)warn(`MODEL_NOT_PUBLISHED: 运行 ${run.id} 引用的模型 ${key} 当前不是已发布版本。`);
  if(record&&record.digest!==run.plan.model.digest)warn(`MODEL_DIGEST_MISMATCH: 运行 ${run.id} 记录的模型摘要与当前模型版本不一致。`);
  if(run.columnSource==='dataset-current')warn(`SOURCE_COLUMNS_FALLBACK: 运行 ${run.id} 的来源运行列不可用，已回退到数据集当前列，列名可能已变化。`);
  if(run.revisionMismatch)warn(`ASSET_REVISION_CHANGED: 运行 ${run.id} 冻结的资产修订已变化，列名来自当前工作表。`);
  if(!run.sourceColumns.length&&(run.plan.fields.length||run.plan.identityColumnId||run.plan.identityColumnIds?.length))warn(`SOURCE_COLUMNS_UNAVAILABLE: 运行 ${run.id} 的列名无法从运行检查点或映射运行快照回查。`);
  const type=definition?.objectTypes.find(candidate=>candidate.id===run.plan.typeId);
  const names=new Map(run.sourceColumns.map(column=>[column.id,column.name]));
  const columns:DataImpactColumn[]=run.plan.fields.map(field=>{
   const name=names.get(field.columnId);
   const property=type?.properties.find(candidate=>candidate.id===field.propertyId);
   if(name===undefined)warn(`COLUMN_NAME_UNAVAILABLE: 运行 ${run.id} 的列 ${field.columnId} 无法回查列名。`);
   const hidden=name!==undefined&&(input.hiddenFields??[]).some(value=>value===field.columnId||value===name);
   if(hidden)hiddenColumns++;
   return {...field,columnName:hidden?'':name??'',propertyName:property?.name??field.propertyId};
  });
  const properties=affectedProperties.get(run.plan.typeId)??new Set<string>();
  for(const column of columns)properties.add(column.propertyId);
  affectedProperties.set(run.plan.typeId,properties);
  mappings.push({runId:run.id,model:{...run.plan.model},typeId:run.plan.typeId,status:run.status,completedAt:iso(run.updatedAt),columns});
 }
 if(hiddenColumns)warn(`HIDDEN_COLUMNS: ${hiddenColumns} 个来源列按当前数据权限隐藏，列名不返回。`);
 mappings.sort((a,b)=>a.completedAt<b.completedAt?1:a.completedAt>b.completedAt?-1:a.runId<b.runId?1:-1);

 const objects:DataImpactObjectType[]=[];
 for(const [typeId,propertyIds]of [...affectedProperties].sort(([a],[b])=>a<b?-1:a>b?1:0)){
  const type=findType(typeId);
  const properties:DataImpactProperty[]=[];
  for(const propertyId of [...propertyIds].sort()){
   const property=type?.properties.find(candidate=>candidate.id===propertyId);
   if(!property&&input.modelLookup!=='unavailable')warn(`PROPERTY_NOT_FOUND: 对象类型 ${typeId} 的属性 ${propertyId} 不在当前已发布模型中。`);
   properties.push({propertyId,propertyName:property?.name??propertyId,kind:property?.kind??'unknown'});
  }
  objects.push({typeId,objectTypeName:type?.name??typeId,properties});
 }

 const relationEntries=new Map<string,DataImpactRelationType>();
 for(const run of input.runs)for(const binding of run.plan.relations??[]){
  if(relationEntries.has(binding.relationId))continue;
  const relation=findRelation(binding.relationId,modelKey(run.plan.model));
  if(!relation&&input.modelLookup!=='unavailable')warn(`RELATION_TYPE_NOT_FOUND: 映射运行 ${run.id} 绑定的关系 ${binding.relationId} 不在当前已发布模型中。`);
  relationEntries.set(binding.relationId,{typeId:binding.relationId,name:relation?.name??binding.relationId,roles:(relation?.roles??[]).map(role=>({roleId:role.id,objectTypeIds:[...role.objectTypeIds]})),source:'mapping'});
 }
 for(const definition of definitions.values())for(const relation of definition.relationTypes){
  if(relationEntries.has(relation.id))continue;
  if(!relation.roles.some(role=>role.objectTypeIds.some(typeId=>affectedProperties.has(typeId))))continue;
  relationEntries.set(relation.id,{typeId:relation.id,name:relation.name??relation.id,roles:relation.roles.map(role=>({roleId:role.id,objectTypeIds:[...role.objectTypeIds]})),source:'model'});
 }
 const relations=[...relationEntries.values()].sort((a,b)=>a.typeId<b.typeId?-1:a.typeId>b.typeId?1:0);

 const modelRows:DataImpactModel[]=[];
 for(const model of records.values())modelRows.push({modelId:model.modelId,version:model.version,published:model.published});
 modelRows.sort((a,b)=>{const left=modelKey(a),right=modelKey(b);return left<right?-1:left>right?1:0;});

 const consumerMap=new Map<string,DataImpactConsumer>();
 const consume=(consumer:DataImpactConsumer)=>{const key=consumer.kind+':'+consumer.id;if(!consumerMap.has(key))consumerMap.set(key,consumer);};
 const publishedDefinitions=new Map<string,ModelDefinition>();
 for(const [key,model]of records)if(model.published&&model.definition)publishedDefinitions.set(key,model.definition);
 if(input.modelLookup==='unavailable')warn('KERNEL_UNAVAILABLE: 语义内核读取失败，对象、关系与消费者清单可能不完整。');
 if(input.publishedLookup==='unavailable')warn('APPLICATION_SCAN_UNAVAILABLE: 当前无法读取已发布模型，应用动作与流程未纳入影响分析。');
 for(const [key,definition]of publishedDefinitions){
  const working=(definition.sections as Record<string,unknown>|undefined)?.source as {working?:Record<string,unknown>}|undefined;
  const actions=Array.isArray(working?.working?.actions)?working!.working!.actions as Record<string,unknown>[]:[];
  const flows=Array.isArray(working?.working?.flows)?working!.working!.flows as Record<string,unknown>[]:[];
  const affectedActions=new Set<string>();
  for(const action of actions){
   const objectId=typeof action.objectId==='string'?action.objectId:undefined,id=typeof action.id==='string'?action.id:undefined;
   if(objectId===undefined||id===undefined||!affectedProperties.has(objectId))continue;
   affectedActions.add(id);
   consume({kind:'application-action',id:key+':'+id,name:typeof action.name==='string'?action.name:id,evidence:`模型 ${key} 的动作 ${id} 引用对象类型 ${objectId}。`});
  }
  for(const flow of flows){
   const objectId=typeof flow.objectId==='string'?flow.objectId:undefined,id=typeof flow.id==='string'?flow.id:undefined;
   if(id===undefined)continue;
   const steps=Array.isArray(flow.steps)?flow.steps as Record<string,unknown>[]:[];
   const referencesAction=steps.some(step=>typeof step.actionId==='string'&&affectedActions.has(step.actionId));
   if(!(objectId!==undefined&&affectedProperties.has(objectId))&&!referencesAction)continue;
   consume({kind:'application-flow',id:key+':'+id,name:typeof flow.name==='string'?flow.name:id,evidence:objectId!==undefined&&affectedProperties.has(objectId)?`模型 ${key} 的流程 ${id} 引用对象类型 ${objectId}。`:`模型 ${key} 的流程 ${id} 引用受影响的应用动作。`});
  }
 }
 for(const [key,definition]of publishedDefinitions){
  for(const typeId of affectedProperties.keys())if(definition.objectTypes.some(type=>type.id===typeId)){
   consume({kind:'semantic-query',id:'object:'+key+':'+typeId,name:`${findType(typeId,key)?.name??typeId}（语义对象查询）`,evidence:`已发布模型 ${key} 通过 GET /api/data/semantic/objects 暴露对象类型 ${typeId}。`});
  }
  for(const relation of relationEntries.values())if(definition.relationTypes.some(type=>type.id===relation.typeId)){
   consume({kind:'semantic-query',id:'relation:'+key+':'+relation.typeId,name:`${relation.name}（语义关系查询）`,evidence:`已发布模型 ${key} 通过 GET /api/data/semantic/relations 暴露关系类型 ${relation.typeId}。`});
  }
 }
 for(const run of input.otherRuns??[])consume({kind:'mapping',id:run.id,name:`其他映射运行 · ${run.typeId}`,evidence:`同一模型 ${run.model.modelId}@${run.model.version} 与对象类型 ${run.typeId}；运行 ${run.id}。`});
 // Published data services are read-only consumers too. Match only the source identities the
 // analysis already resolved; a service name is not evidence that it reads this asset.
 for(const service of input.services??[]){
  if(service.status!=='published')continue;
  const source=service.definition?.source,id=source?.id,key=source?.kind==='semantic'&&source.modelVersion?source.id+'@'+source.modelVersion:null;
  if(!source||typeof id!=='string')continue;
  if(source.kind==='asset'&&id===input.asset.id)consume({kind:'data-service',id:service.id,name:`数据服务「${service.name}」`,evidence:`已发布数据服务 ${service.id} 直接读取资产 ${input.asset.name}。`});
  else if(source.kind==='dataset'&&id===input.dataset.id)consume({kind:'data-service',id:service.id,name:`数据服务「${service.name}」`,evidence:`已发布数据服务 ${service.id} 直接读取数据集 ${input.dataset.name}。`});
  else if(source.kind==='semantic'&&key!==null&&records.has(key)&&(typeof source.typeId==='string'&&affectedProperties.has(source.typeId)))consume({kind:'data-service',id:service.id,name:`数据服务「${service.name}」`,evidence:`已发布数据服务 ${service.id} 通过 ${key} 暴露受影响对象类型 ${source.typeId}。`});
 }
 const consumers=[...consumerMap.values()].sort((a,b)=>{const left=a.kind+':'+a.id,right=b.kind+':'+b.id;return left<right?-1:left>right?1:0;});
 const boundedConsumers=consumers.slice(0,200);
 if(consumers.length>boundedConsumers.length)warn(`CONSUMERS_TRUNCATED: 共 ${consumers.length} 项消费者，仅返回前 ${boundedConsumers.length} 项。`);
 const boundedWarnings=warnings.slice(0,100);
 if(warnings.length>boundedWarnings.length)boundedWarnings.push(`WARNINGS_TRUNCATED: 共 ${warnings.length} 条提示，仅返回前 100 条。`);
 return {asset:{...input.asset},dataset:{...input.dataset},mappings,objects,relations,models:modelRows,consumers:boundedConsumers,warnings:boundedWarnings,generatedAt:input.generatedAt??new Date().toISOString()};
}

/** Service-side guard: a run belongs to exactly one asset identity or one non-file dataset. */
export function impactRunScope(plan:ImpactPlan,asset:Pick<DataImpactAsset,'id'|'datasetId'>,query:DataImpactQuery={}):boolean {
 if(query.modelId!==undefined&&plan.model.modelId!==query.modelId)return false;
 if(query.version!==undefined&&plan.model.version!==query.version)return false;
 return typeof plan.assetId==='string'?plan.assetId===asset.id:plan.datasetId===asset.datasetId;
}

export interface ImpactRequest {assetId?:string;datasetId?:string;modelId?:string;version?:string}

/** Validate the route/query envelope before any read happens. */
export function impactRequest(id:unknown,input:unknown):ImpactRequest {
 if(typeof id!=='string'||!id)throw new DomainError('数据资产标识无效。',422,'INVALID_DATA_REQUEST');
 const query=input===undefined?{}:input;
 if(!query||typeof query!=='object'||Array.isArray(query))throw new DomainError('影响分析查询参数无效。',422,'INVALID_DATA_REQUEST');
 const values=query as Record<string,unknown>;
 if(Object.keys(values).some(key=>!['modelId','version'].includes(key)))throw new DomainError('影响分析查询参数无效。',422,'INVALID_DATA_REQUEST');
 const modelId=values.modelId===undefined?undefined:publicSemanticId(values.modelId);
 const version=values.version===undefined?undefined:publicSemanticId(values.version);
 if(version!==undefined&&modelId===undefined)throw new DomainError('按模型版本筛选时必须同时提供模型标识。',422,'INVALID_DATA_REQUEST');
 if(/^[a-f0-9]{64}$/.test(id))return {datasetId:id,...(modelId===undefined?{}:{modelId}),...(version===undefined?{}:{version})};
 decodeAssetIdentity(id);
 return {assetId:id,...(modelId===undefined?{}:{modelId}),...(version===undefined?{}:{version})};
}

export function impactServiceRequest(input:ImpactRequest):ImpactRequest {
 if(!input||typeof input!=='object'||Array.isArray(input))throw new DomainError('影响分析请求格式无效。',422,'INVALID_DATA_REQUEST');
 const assetId=input.assetId,datasetId=input.datasetId;
 if((assetId===undefined)===(datasetId===undefined))throw new DomainError('请提供数据资产或数据集标识。',422,'INVALID_DATA_REQUEST');
 if(assetId!==undefined)decodeAssetIdentity(assetId);
 if(datasetId!==undefined&&!/^[a-f0-9]{64}$/.test(datasetId))throw new DomainError('数据集标识无效。',422,'INVALID_DATA_REQUEST');
 const modelId=input.modelId===undefined?undefined:publicSemanticId(input.modelId);
 const version=input.version===undefined?undefined:publicSemanticId(input.version);
 if(version!==undefined&&modelId===undefined)throw new DomainError('按模型版本筛选时必须同时提供模型标识。',422,'INVALID_DATA_REQUEST');
 return {...input,...(modelId===undefined?{}:{modelId}),...(version===undefined?{}:{version})};
}

interface IntegrationAssetRow {id:string;name:string;mode:string;source_kind:string;source_name:string;current_columns:DataColumn[]}
interface FileAssetRow {id:string;metadata:{tables?:{sheet?:string;columns?:{column:number;name:string}[]}[];blocks?:unknown[];scope?:string};name:string|null;revision:number|string|null;source_name:string|null}
interface MappingRunRow {id:string;status:string;updated_at:string|Date;input:{plan:ImpactPlan}}
interface IntegrationRunRow {id:string;checkpoint:{columns?:{id:string;name:string}[]};snapshot:{columns?:{id:string;name:string}[]}}
interface OtherRunRow {id:string;type_id:string;model_id:string;version:string;asset_id:string|null;dataset_id:string|null}

interface ResolvedAsset {
 asset:DataImpactAsset;
 dataset:DataImpactDataset;
 fileColumns:{id:string;name:string}[];
 currentColumns:{id:string;name:string}[];
 currentRevision:number;
 integration:boolean;
}

type Identity=PersistedCurrentSessionEvidence|undefined;
type Store=KernelStore&{initialize():Promise<void>};

/** Read-only traversal. No write, migration or kernel mutation is performed. */
export class DataImpactService {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;
 private initialized?:Promise<Store>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>Store=config=>new Neo4jKernelStore(config)){this.authority=authority??new PlatformAuthority(config);}
 private ready():Promise<Store>{
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'KERNEL_UNAVAILABLE');
  if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(this.config.ontologyKernel!);await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}
  return this.initialized;
 }
 private async resolvedAsset(lease:AuthorizationLease,request:ImpactRequest):Promise<ResolvedAsset>{
  const tx=leaseTx(lease),identity=request.assetId===undefined?null:decodeAssetIdentity(request.assetId);
  const datasetId=identity?.datasetId??request.datasetId!;
  const integration=identity===null||identity.kind==='table'&&identity.sheet==='接口记录';
  if(integration){
   const rows=await tx.execute(sql`select d.id,coalesce(d.payload->>'name','') as name,coalesce(d.payload->>'mode','copy') as mode,coalesce(s.payload->'connector'->>'type','http-json') as source_kind,coalesce(s.payload->>'name','') as source_name,coalesce(d.current_columns,'[]'::jsonb) as current_columns from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${lease.workspaceId} and d.id=${datasetId}`) as unknown as IntegrationAssetRow[];
   const row=rows[0];
   if(row){
    const sheet='接口记录',assetId=datasetId+'.t.'+Buffer.from(sheet,'utf8').toString('base64url');
    if(identity&&(identity.kind!=='table'||identity.sheet!==sheet))throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');
    const mode=row.mode==='live'?'live':'copy',sourceKind=row.source_kind==='postgresql'?'postgresql':'http-json';
    return {asset:{id:request.assetId??assetId,datasetId,kind:'table',sheet,name:row.name,sourceName:row.source_name},dataset:{id:datasetId,name:row.name,mode,sourceKind},fileColumns:[],currentColumns:Array.isArray(row.current_columns)?row.current_columns.map(column=>({id:column.id,name:column.name})):[],currentRevision:0,integration:true};
   }
  }
  const rows=await tx.execute(sql`select d.id,d.metadata,coalesce(s.name,case when ${identity?.kind??'table'}='table' then ${identity?.sheet??''} else '正文资料' end) as name,coalesce(s.revision,0) as revision,(select f.name from metaontoos_data.file_import_files f join metaontoos_data.file_imports i on i.workspace_id=f.workspace_id and i.id=f.import_id where f.workspace_id=${lease.workspaceId} and f.dataset_id=d.id order by i.created_at,f.file_id limit 1) as source_name from metaontoos_ontology.recognition_data_sets d left join metaontoos_data.asset_settings s on s.workspace_id=d.workspace_id and s.dataset_id=d.id and s.kind=${identity?.kind??'table'} and s.sheet=${identity?.sheet??''} where d.workspace_id=${lease.workspaceId} and d.id=${datasetId}`) as unknown as FileAssetRow[];
  const row=rows[0];if(!row)throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');
  const tables=Array.isArray(row.metadata.tables)?row.metadata.tables:[];
  let kind:'table'|'document',sheet:string;
  if(identity){
   kind=identity.kind;sheet=identity.sheet;
   if(kind==='table'&&!tables.some(table=>table.sheet===sheet))throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');
   if(kind==='document'&&!(Array.isArray(row.metadata.blocks)&&row.metadata.blocks.length))throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');
  }else if(tables.length===1){kind='table';sheet=tables[0]!.sheet??'';}
  else if(tables.length>1)throw new DomainError('该数据集包含多个工作表，请使用数据资产标识查询影响分析。',422,'IMPACT_ASSET_REQUIRED');
  else if(Array.isArray(row.metadata.blocks)&&row.metadata.blocks.length){kind='document';sheet='';}
  else throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');
  const table=kind==='table'?tables.find(candidate=>candidate.sheet===sheet):undefined;
  const columns=kind==='table'?(table?.columns??[]).filter(column=>Number.isSafeInteger(column.column)&&column.column>0).map(column=>({id:'column-'+column.column,name:String(column.name??'')})):[];
  const name=row.name||(kind==='table'?sheet:'正文资料');
  const assetId=request.assetId??datasetId+(kind==='document'?'.d':'.t.'+Buffer.from(sheet,'utf8').toString('base64url'));
  return {asset:{id:assetId,datasetId,kind,sheet,name,sourceName:row.source_name??'已保存文件'},dataset:{id:datasetId,name,mode:'copy',sourceKind:'file'},fileColumns:columns,currentColumns:columns,currentRevision:Number(row.revision??0),integration:false};
 }
 /**
  * Published data services are bounded just like mapping runs. Only source identities are read;
  * the service name is display-only and never used to infer a relationship.
  */
 private async publishedServices(lease:AuthorizationLease,modelId?:string):Promise<ImpactServiceInput[]>{
  const rows=await leaseTx(lease).execute(sql`select id::text as id,name,status,definition from metaontoos_data.data_services where workspace_id=${lease.workspaceId} and status='published'${modelId===undefined?sql``:sql` and definition->'source'->>'kind'='semantic' and definition->'source'->>'id'=${modelId}`} order by updated_at desc,id desc limit 201`) as unknown as {id:string;name:string;status:string;definition:unknown}[];
  const result:ImpactServiceInput[]=[];
  for(const row of rows){
   if(!row.definition||typeof row.definition!=='object')continue;
   const source=(row.definition as {source?:{kind?:unknown;id?:unknown;modelVersion?:unknown;typeId?:unknown}}).source;
   if(!source||typeof source.kind!=='string'||typeof source.id!=='string')continue;
   result.push({id:row.id,name:row.name,status:row.status,definition:{source:{kind:source.kind,id:source.id,...(typeof source.modelVersion==='string'?{modelVersion:source.modelVersion}:{}),...(typeof source.typeId==='string'?{typeId:source.typeId}:{})}}});
  }
  return result;
 }
 private async mappingRuns(lease:AuthorizationLease,resolved:ResolvedAsset,query:ImpactRequest):Promise<MappingRunRow[]>{
  const scope=resolved.integration?sql`input->'plan'->>'datasetId'=${resolved.asset.datasetId} and input->'plan'->>'assetId' is null`:sql`input->'plan'->>'assetId'=${resolved.asset.id}`;
  const model=query.modelId===undefined?sql``:sql` and input->'plan'->'model'->>'modelId'=${query.modelId}${query.version===undefined?sql``:sql` and input->'plan'->'model'->>'version'=${query.version}`}`;
  return leaseTx(lease).execute(sql`select id,status,updated_at,input from metaontoos_data.mapping_runs where workspace_id=${lease.workspaceId} and ${scope}${model} order by created_at desc,id desc limit 201`) as unknown as MappingRunRow[];
 }
 private async otherRuns(lease:AuthorizationLease,resolved:ResolvedAsset,runs:MappingRunRow[]):Promise<ImpactOtherRunInput[]>{
  const combos=new Map<string,{modelId:string;version:string;typeId:string}>();
  for(const run of runs)combos.set(run.input.plan.model.modelId+'@'+run.input.plan.model.version+':'+run.input.plan.typeId,{modelId:run.input.plan.model.modelId,version:run.input.plan.model.version,typeId:run.input.plan.typeId});
  if(!combos.size)return [];
  const conditions=[...combos.values()].map(combo=>sql`(input->'plan'->'model'->>'modelId'=${combo.modelId} and input->'plan'->'model'->>'version'=${combo.version} and input->'plan'->>'typeId'=${combo.typeId})`);
  const rows=await leaseTx(lease).execute(sql`select id,input->'plan'->>'typeId' as type_id,input->'plan'->'model'->>'modelId' as model_id,input->'plan'->'model'->>'version' as version,input->'plan'->>'assetId' as asset_id,input->'plan'->>'datasetId' as dataset_id from metaontoos_data.mapping_runs where workspace_id=${lease.workspaceId} and (${sql.join(conditions,sql` or `)}) order by created_at desc,id desc limit 101`) as unknown as OtherRunRow[];
  const current=new Set(runs.map(run=>run.id));
  return rows.filter(row=>!current.has(row.id)&&row.asset_id!==resolved.asset.id&&!(row.asset_id===null&&row.dataset_id===resolved.asset.datasetId)).slice(0,50).map(row=>({id:row.id,typeId:row.type_id,model:{modelId:row.model_id,version:row.version}}));
 }
 private async kernelFacts(lease:AuthorizationLease,runs:MappingRunRow[]):Promise<{models:ImpactModelInput[];published:ImpactModelInput[];modelLookup:'ok'|'unavailable';publishedLookup:'ok'|'unavailable';warnings:string[]}>{
  const refs=new Map<string,DataImpactModelRef>();
  for(const run of runs)refs.set(modelKey(run.input.plan.model),run.input.plan.model);
  if(!refs.size)return {models:[],published:[],modelLookup:'ok',publishedLookup:'ok',warnings:[]};
  try{
   const store=await this.ready();
   const result=await store.transaction(lease.workspaceId,false,async tx=>{
    const records=new Map<string,ModelRecord>();
    for(const ref of refs.values()){const record=await tx.getModel({modelId:ref.modelId,version:ref.version});if(record)records.set(modelKey(ref),record);}
    let published:ModelRecord[]=[];let publishedOk=true;
    if(tx.listPublishedModels){try{published=await tx.listPublishedModels();}catch{publishedOk=false;}}
    else publishedOk=false;
    return {records,published,publishedOk};
   });
   const toInput=(record:ModelRecord):ImpactModelInput=>({modelId:record.definition.modelId,version:record.definition.version,digest:record.digest,published:record.status==='published',definition:record.definition});
   return {models:[...refs.values()].map(ref=>{const record=result.records.get(modelKey(ref));return record?toInput(record):{...ref,published:false};}),published:result.published.map(toInput),modelLookup:'ok',publishedLookup:result.publishedOk?'ok':'unavailable',warnings:result.publishedOk?[]:['APPLICATION_SCAN_UNAVAILABLE: 当前无法列出已发布模型，应用动作与流程未纳入影响分析。']};
  }catch{
   return {models:[...refs.values()].map(ref=>({...ref,published:false})),published:[],modelLookup:'unavailable',publishedLookup:'unavailable',warnings:['KERNEL_UNAVAILABLE: 语义内核读取失败，对象、关系与消费者清单可能不完整。']};
  }
 }
 async analyze(identity:Identity,input:ImpactRequest):Promise<DataImpactAnalysis>{
  const request=impactServiceRequest(input);
  return this.authority.withLease(identity,async lease=>{
   const [shared]=await leaseTx(lease).execute(sql`select state from metaontoos_shared.workspaces where id=${lease.workspaceId} for key share`) as unknown as {state:Parameters<typeof dataPermission>[0]}[];
   if(!shared)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
   const access=dataPermission(shared.state,{...this.config,principalId:lease.principalId},'read');
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'model:read'});
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read'});
   const resolved=await this.resolvedAsset(lease,request);
   const rows=await this.mappingRuns(lease,resolved,request);
   const warnings:string[]=[];
   const visibleRows=rows.filter(row=>impactRunScope(row.input.plan,resolved.asset,request)).slice(0,200);
   if(rows.length>200)warnings.push(`MAPPING_RUNS_TRUNCATED: 映射运行超过 200 次，仅分析最近 ${visibleRows.length} 次。`);
   const runColumns=new Map<string,{id:string;name:string}[]>();
   if(resolved.integration){
    const ids=[...new Set(visibleRows.map(run=>run.input.plan.sourceRunId).filter((id):id is string=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)))];
    if(ids.length){
     const idList=sql.join(ids.map(id=>sql`${id}::uuid`),sql`, `);
     const evidence=await leaseTx(lease).execute(sql`select id,checkpoint,snapshot from metaontoos_data.integration_runs where workspace_id=${lease.workspaceId} and id in (${idList})`) as unknown as IntegrationRunRow[];
     for(const run of evidence)runColumns.set(run.id,run.checkpoint.columns?.length?run.checkpoint.columns:run.snapshot.columns??[]);
    }
   }
   const runs:ImpactRunInput[]=visibleRows.map(run=>{
    const plan=run.input.plan,isFile=typeof plan.assetId==='string';
    let sourceColumns:{id:string;name:string}[]=[],columnSource:ImpactColumnSource='missing';
    if(isFile){sourceColumns=resolved.fileColumns;columnSource='asset-worksheet';}
    else{
     const columns=runColumns.get(plan.sourceRunId??'');
     if(columns){sourceColumns=columns;columnSource='run-checkpoint';}
     else if(resolved.currentColumns.length){sourceColumns=resolved.currentColumns;columnSource='dataset-current';}
    }
    return {id:run.id,status:run.status,updatedAt:new Date(run.updated_at).toISOString(),plan,sourceColumns,columnSource,...(isFile&&Number(plan.assetRevision)!==resolved.currentRevision?{revisionMismatch:true}:{})};
   });
   const kernel=await this.kernelFacts(lease,visibleRows);
   const others=await this.otherRuns(lease,resolved,visibleRows);
   const services=await this.publishedServices(lease);
   return buildImpactAnalysis({asset:resolved.asset,dataset:resolved.dataset,runs,models:kernel.models,publishedModels:kernel.published,otherRuns:others,services,hiddenFields:access.hiddenFields,warnings:[...warnings,...kernel.warnings],modelLookup:kernel.modelLookup,publishedLookup:kernel.publishedLookup});
  });
 }
 /**
  * Model-level read-only publish impact.
  *
  * The per-asset analysis cannot answer "what breaks if this candidate version is published", so this
  * method scans the workspace mapping runs that reference the model (bounded, latest run per
  * asset/type), reads the current active published definition from the kernel for the baseline digest
  * and compares both against the caller-supplied candidate. Nothing is persisted: the candidate
  * definition arrives in the request body and every read stays model:read / data read scoped.
  */
 async modelAnalyze(identity:Identity,input:unknown):Promise<DataModelImpact>{
  const request=modelImpactRequest(input);
  return this.authority.withLease(identity,async lease=>{
   const [shared]=await leaseTx(lease).execute(sql`select state from metaontoos_shared.workspaces where id=${lease.workspaceId} for key share`) as unknown as {state:Parameters<typeof dataPermission>[0]}[];
   if(!shared)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
   const access=dataPermission(shared.state,{...this.config,principalId:lease.principalId},'read');
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'model:read'});
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read'});
   let candidate:ModelDefinition;
   try{validateModel(request.candidateDefinition,true);candidate=request.candidateDefinition;}
   catch(error){if(error instanceof KernelError)throw new DomainError('候选模型定义无效：'+error.code,422,'INVALID_MODEL_DEFINITION');throw error;}
   const warnings:string[]=[];
   let fromDigest:string|null=null;
   if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
   let active:ModelRecord|null=null;
   try{
    const store=await this.ready();
    active=await store.transaction(lease.workspaceId,false,async tx=>{
     const pointer=await tx.getActiveModel(request.modelId);
     return pointer?tx.getModel({modelId:pointer.modelId,version:pointer.version}):null;
    });
   }catch{throw new DomainError('语义内核读取失败，无法生成影响摘要。',503,'KERNEL_UNAVAILABLE');}
   if(active)fromDigest=active.digest;else warnings.push('BASELINE_UNAVAILABLE: 当前模型尚无 active 已发布版本，breaking 以候选定义本身为基准。');
   const rows=await leaseTx(lease).execute(sql`select r.id,r.status,r.updated_at,r.input->'plan'->>'assetId' as asset_id,r.input->'plan'->>'datasetId' as dataset_id,r.input->'plan'->>'typeId' as type_id,
     coalesce(r.input->'plan'->'fields','[]'::jsonb) as fields,coalesce(r.input->'plan'->'relations','[]'::jsonb) as relations,
     coalesce(d.payload->>'name',r.input->'plan'->>'assetId',r.input->'plan'->>'datasetId') as asset_name
     from metaontoos_data.mapping_runs r
     left join metaontoos_data.integration_datasets d on d.workspace_id=r.workspace_id and d.id=r.input->'plan'->>'datasetId'
     where r.workspace_id=${lease.workspaceId} and r.input->'plan'->'model'->>'modelId'=${request.modelId}
     order by r.created_at desc,r.id desc limit ${MODEL_IMPACT_LIMITS.runs+1}`) as unknown as ModelImpactRunRow[];
   const truncated=rows.length>MODEL_IMPACT_LIMITS.runs;
   if(truncated)warnings.push(`MAPPING_RUNS_TRUNCATED: 引用该模型的映射运行超过 ${MODEL_IMPACT_LIMITS.runs} 次，仅分析最近 ${MODEL_IMPACT_LIMITS.runs} 次。`);
   // Latest run per (asset/dataset, type) is the authoritative existing mapping the publish would affect.
   const seen=new Set<string>(),runs:ModelImpactRunInput[]=[];
   for(const row of rows.slice(0,MODEL_IMPACT_LIMITS.runs)){
    const key=String(row.asset_id??row.dataset_id)+'\0'+String(row.type_id);
    if(seen.has(key))continue;seen.add(key);
    const fields=Array.isArray(row.fields)?row.fields as Record<string,unknown>[]:[];
    const relations=Array.isArray(row.relations)?row.relations as Record<string,unknown>[]:[];
    runs.push({runId:String(row.id),status:String(row.status),updatedAt:new Date(row.updated_at).toISOString(),assetId:typeof row.asset_id==='string'?row.asset_id:null,assetName:String(row.asset_name??row.asset_id??row.dataset_id),datasetId:String(row.dataset_id??''),typeId:String(row.type_id??''),
      propertyIds:fields.map(field=>String(field.propertyId??'')).filter(Boolean),propertyConversions:Object.fromEntries(fields.filter(field=>typeof field.propertyId==='string'&&typeof field.conversion==='string').map(field=>[String(field.propertyId),String(field.conversion)])),
      relations:relations.map(relation=>String(relation.relationId??'')).filter(Boolean).map(relationId=>({relationId,targetTypeId:''}))});
   }
   if(!runs.length)warnings.push('NO_MAPPING_RUNS: 当前工作区没有引用该模型的映射运行，breaking 清单为空只表示没有已登记消费者。');
   const services=await this.publishedServices(lease,request.modelId);
   return buildModelImpactAnalysis({modelId:request.modelId,version:request.version,fromDigest,candidateDefinition:candidate,runs,truncated,services,hiddenFields:access.hiddenFields,warnings,generatedAt:new Date().toISOString()});
  });
 }
 close(){return this.authority.close();}
}

/** Bounded model-level scan limits; every list is capped so one publish check cannot flood the UI. */
export const MODEL_IMPACT_LIMITS={runs:200,consumers:200,additive:200,warnings:100};
export interface ModelImpactRunInput {runId:string;status:string;updatedAt:string;assetId:string|null;assetName:string;datasetId:string;typeId:string;propertyIds:string[];propertyConversions:Record<string,string>;relations:{relationId:string;targetTypeId:string}[]}
interface ModelImpactRunRow {id:string;status:string;updated_at:string|Date;asset_id:string|null;dataset_id:string|null;asset_name:string|null;type_id:string|null;fields:unknown;relations:unknown}

/** Validate the read-only request envelope; the candidate stays in memory only. */
export function modelImpactRequest(input:unknown):DataModelImpactRequest{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new DomainError('模型影响分析请求格式无效。',422,'INVALID_DATA_REQUEST');
 const values=input as Record<string,unknown>;
 if(Object.keys(values).length!==3||!Object.hasOwn(values,'modelId')||!Object.hasOwn(values,'version')||!Object.hasOwn(values,'candidateDefinition'))throw new DomainError('模型影响分析请求字段无效。',422,'INVALID_DATA_REQUEST');
 const modelId=publicSemanticId(values.modelId),version=publicSemanticId(values.version);
 if(!values.candidateDefinition||typeof values.candidateDefinition!=='object'||Array.isArray(values.candidateDefinition))throw new DomainError('候选模型定义无效。',422,'INVALID_MODEL_DEFINITION');
 if(Buffer.byteLength(JSON.stringify(values.candidateDefinition),'utf8')>1024*1024)throw new DomainError('候选模型定义超过 1 MiB。',413,'MODEL_IMPACT_TOO_LARGE');
 const candidate=values.candidateDefinition as Record<string,unknown>;
 if(candidate.modelId!==modelId||candidate.version!==version||!Array.isArray(candidate.objectTypes)||!Array.isArray(candidate.relationTypes))throw new DomainError('候选模型定义与请求标识不一致。',422,'INVALID_MODEL_DEFINITION');
 return {modelId,version,candidateDefinition:values.candidateDefinition as ModelDefinition};
}

/**
 * Pure comparison of a candidate definition against the mapping runs that reference the model.
 * Breaking means an existing plan binds an object property/relation the candidate no longer accepts;
 * additive lists candidate definitions no scanned run uses yet. No numbers are guessed: an empty
 * breaking list is accompanied by the consumer/run evidence that produced it.
 */
export function buildModelImpactAnalysis(input:{modelId:string;version:string;fromDigest:string|null;candidateDefinition:ModelDefinition;runs:ModelImpactRunInput[];truncated:boolean;services?:ImpactServiceInput[];hiddenFields?:string[];warnings?:string[];generatedAt?:string}):DataModelImpact{
 const warnings=[...(input.warnings??[])],warn=(message:string)=>{if(!warnings.includes(message))warnings.push(message);};
 // JSON normalization drops `undefined` optional keys (e.g. absent sections) before digesting the candidate.
 const candidate=JSON.parse(JSON.stringify(input.candidateDefinition)) as ModelDefinition;
 const cryptoDigest=canonicalDigest(candidate);
 const types=new Map(candidate.objectTypes.map(type=>[type.id,type] as const));
 const relations=new Map(candidate.relationTypes.map(relation=>[relation.id,relation] as const));
 const breaking:DataModelImpactBreaking[]=[];
 const affectedTypes=new Set<string>(),affectedRelations=new Set<string>(),usedTypes=new Set<string>(),usedRelations=new Set<string>();
 for(const run of input.runs){
  usedTypes.add(run.typeId);
  const type=types.get(run.typeId);
  if(!type){
   breaking.push({assetId:run.assetId,assetName:run.assetName,datasetId:run.datasetId,typeId:run.typeId,runId:run.runId,collection:'object',item:run.typeId,kind:'object-type-removed',reason:`映射运行 ${run.runId} 绑定的对象类型 ${run.typeId} 不在候选模型中。`});
   affectedTypes.add(run.typeId);
   continue;
  }
  for(const propertyId of run.propertyIds){
   const property=type.properties.find(candidate=>candidate.id===propertyId);
   if(!property){
    breaking.push({assetId:run.assetId,assetName:run.assetName,datasetId:run.datasetId,typeId:run.typeId,runId:run.runId,collection:'property',item:propertyId,kind:'property-removed',reason:`映射运行 ${run.runId} 写入的属性 ${propertyId} 不在候选对象 ${run.typeId} 中。`});
    affectedTypes.add(run.typeId);
    continue;
   }
   const conversion=run.propertyConversions[propertyId];
   if(conversion!==undefined&&conversion!==property.kind){
    breaking.push({assetId:run.assetId,assetName:run.assetName,datasetId:run.datasetId,typeId:run.typeId,runId:run.runId,collection:'property',item:propertyId,kind:'property-kind-changed',reason:`属性 ${run.typeId}.${propertyId} 的类型由 ${conversion} 变为 ${property.kind}，映射转换需重新核对。`});
    affectedTypes.add(run.typeId);
   }
  }
  for(const relation of run.relations){
   usedRelations.add(relation.relationId);
   if(!relations.has(relation.relationId)){
    breaking.push({assetId:run.assetId,assetName:run.assetName,datasetId:run.datasetId,typeId:run.typeId,runId:run.runId,collection:'relation',item:relation.relationId,kind:'relation-removed',reason:`映射运行 ${run.runId} 绑定的关系 ${relation.relationId} 不在候选模型中。`});
    affectedRelations.add(relation.relationId);
   }
  }
 }
 const additive:DataModelImpactAdditive[]=[];
 for(const type of candidate.objectTypes){
  if(!usedTypes.has(type.id))additive.push({collection:'object',item:type.id,kind:'object-type-added',reason:`候选模型新增对象类型 ${type.name??type.id}，当前没有映射运行使用它。`});
  for(const property of type.properties)if(!input.runs.some(run=>run.propertyIds.includes(property.id)))additive.push({collection:'property',item:type.id+'.'+property.id,kind:'property-added',reason:`候选模型新增属性 ${type.id}.${property.name??property.id}，当前没有映射运行写入它。`});
 }
 for(const relation of candidate.relationTypes)if(!usedRelations.has(relation.id))additive.push({collection:'relation',item:relation.id,kind:'relation-added',reason:`候选模型新增关系 ${relation.name??relation.id}，当前没有映射运行绑定它。`});
 const working=(candidate.sections as Record<string,unknown>|undefined)?.source as {working?:Record<string,unknown>}|undefined;
 const actions=Array.isArray(working?.working?.actions)?working!.working!.actions as Record<string,unknown>[]:[];
 const flows=Array.isArray(working?.working?.flows)?working!.working!.flows as Record<string,unknown>[]:[];
 if(!working)warn('APPLICATION_SCAN_UNAVAILABLE: 候选模型缺少 sections.source，应用动作与流程未纳入影响分析。');
 const applicationActions:DataImpactConsumer[]=[],applicationFlows:DataImpactConsumer[]=[];
 for(const action of actions){
  const objectId=typeof action.objectId==='string'?action.objectId:'',id=typeof action.id==='string'?action.id:'';
  if(!id||!affectedTypes.has(objectId))continue;
  applicationActions.push({kind:'application-action',id:input.modelId+':'+id,name:typeof action.name==='string'?action.name:id,evidence:`候选模型动作 ${id} 引用受影响对象类型 ${objectId}。`});
 }
 for(const flow of flows){
  const objectId=typeof flow.objectId==='string'?flow.objectId:'',id=typeof flow.id==='string'?flow.id:'';
  if(!id)continue;
  const steps=Array.isArray(flow.steps)?flow.steps as Record<string,unknown>[]:[];
  const referencesAction=steps.some(step=>typeof step.actionId==='string'&&applicationActions.some(consumer=>consumer.id===input.modelId+':'+step.actionId));
  if(!affectedTypes.has(objectId)&&!referencesAction)continue;
  applicationFlows.push({kind:'application-flow',id:input.modelId+':'+id,name:typeof flow.name==='string'?flow.name:id,evidence:affectedTypes.has(objectId)?`候选模型流程 ${id} 引用受影响对象类型 ${objectId}。`:`候选模型流程 ${id} 引用受影响的应用动作。`});
 }
 const semanticQueries:DataImpactConsumer[]=[];
 for(const typeId of affectedTypes)semanticQueries.push({kind:'semantic-query',id:'object:'+input.modelId+':'+typeId,name:`${types.get(typeId)?.name??typeId}（语义对象查询）`,evidence:`候选模型通过 GET /api/data/semantic/objects 暴露对象类型 ${typeId}。`});
 for(const relationId of affectedRelations)semanticQueries.push({kind:'semantic-query',id:'relation:'+input.modelId+':'+relationId,name:`${relations.get(relationId)?.name??relationId}（语义关系查询）`,evidence:`候选模型通过 GET /api/data/semantic/relations 暴露关系类型 ${relationId}。`});
 const mappings:DataImpactConsumer[]=input.runs.map(run=>({kind:'mapping',id:run.runId,name:`映射运行 · ${run.assetName} / ${run.typeId}`,evidence:`映射运行 ${run.runId} 写入对象类型 ${run.typeId}（资产 ${run.assetName}）。`}));
 // A data service pinned to this model/type is a downstream contract even when no mapping run
 // changes. Keep it visible so publishing a breaking candidate cannot look consumer-free.
 const dataServices=(input.services??[]).filter(service=>{
  const source=service.definition?.source;
  return service.status==='published'&&source?.kind==='semantic'&&source.id===input.modelId&&typeof source.typeId==='string'&&types.has(source.typeId);
 }).map(service=>({kind:'data-service' as const,id:service.id,name:`数据服务「${service.name}」`,evidence:`已发布数据服务 ${service.id} 通过 ${input.modelId}@${service.definition.source.modelVersion??input.version} 暴露对象类型 ${service.definition.source.typeId}；候选版本 ${input.version}。`}));
 const boundedConsumers=(items:DataImpactConsumer[]):DataImpactConsumer[]=>{const selected=items.slice(0,MODEL_IMPACT_LIMITS.consumers);if(items.length>selected.length)warn(`CONSUMERS_TRUNCATED: 共 ${items.length} 项消费者，仅返回前 ${selected.length} 项。`);return selected;};
 const boundedAdditive=additive.slice(0,MODEL_IMPACT_LIMITS.additive);
 if(additive.length>boundedAdditive.length)warn(`ADDITIVE_TRUNCATED: 共 ${additive.length} 项新增定义，仅返回前 ${boundedAdditive.length} 项。`);
 if(input.hiddenFields?.length)warn('HIDDEN_COLUMNS: 部分来源列按当前数据权限隐藏，摘要不返回列名。');
 const boundedWarnings=warnings.slice(0,MODEL_IMPACT_LIMITS.warnings);
 if(warnings.length>boundedWarnings.length)boundedWarnings.push(`WARNINGS_TRUNCATED: 共 ${warnings.length} 条提示，仅返回前 ${boundedWarnings.length} 条。`);
 const assets=new Set(input.runs.map(run=>run.assetId??run.datasetId));
 return {model:{modelId:input.modelId,version:input.version,fromDigest:input.fromDigest,candidateDigest:cryptoDigest},scope:{assets:assets.size,runs:input.runs.length,truncated:input.truncated},breaking:breaking.slice(0,MODEL_IMPACT_LIMITS.consumers),additive:boundedAdditive,consumers:{applicationActions:boundedConsumers(applicationActions),applicationFlows:boundedConsumers(applicationFlows),semanticQueries:boundedConsumers(semanticQueries),dataServices:boundedConsumers(dataServices),mappings:boundedConsumers(mappings)},incomplete:{warnings:boundedWarnings},generatedAt:input.generatedAt??new Date().toISOString()};
}
