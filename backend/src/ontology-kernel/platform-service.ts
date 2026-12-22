import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {SemanticCatalog,SemanticPage,SemanticObject,SemanticRelation,SemanticQuery,SemanticStatus,SemanticPathQuery,SemanticPaths,SemanticPath} from '../../../frontend/packages/workbench/src/contracts/semantic-data.ts';
import {DomainError} from '../ontology/domain.ts';
import {KernelError,type AuthorizationRequest,type Command,type CommandResult,type KernelStore,type KernelTransaction,type ModelDirectoryQuery,type ModelDirectory,type ModelCheck,type ModelRecord,type RecognitionAdoptionExecutor,type ActiveModelOverview,type ModelDefinition,type ObjectRecord,type RelationRecord} from './contracts.ts';
import {identifier,revision,validateModel} from './validation.ts';
import {PATH_LIMITS,findObjectPaths} from './path-query.ts';
import {Neo4jKernelStore} from './neo4j/store.ts';
import {DerivedProjection} from './neo4j/projection.ts';
import {OntologyKernelService} from './service.ts';
import {PlatformAuthority,type AuthorizationLease} from './platform-authority.ts';
import type {ReleaseDataGuard} from './release-data-guard.ts';
import {publicModelWriteRejection} from './public-model-guard.ts';
import {isCanonicalTypeModel,readPublishBase,withPublishBase,type PublishBase} from './publish-baseline.ts';
import {typePublishDataConflict,type TypePublishDataConflict} from './type-publish-guard.ts';
import {composeObjectRelease} from './object-release.ts';
import type {PublishConsumerGuardLike,PublishConsumerVerdict} from './publish-consumer-guard.ts';
import {relationOwnerTypeId} from './type-keys.ts';

type BrowseTransaction=KernelTransaction&Required<Pick<KernelTransaction,'getDataRevision'|'listPublishedModels'|'listEntityIds'>>;
type InitializableStore=KernelStore&{initialize():Promise<void>};
type ProjectionStore={count(workspaceId:string):Promise<number>;rebuild(workspaceId:string):Promise<{facts:number}>};
type Identity=PersistedCurrentSessionEvidence|undefined;
type DistributiveOmit<T,K extends PropertyKey>=T extends unknown?Omit<T,K>:never;
type CommandRequest=DistributiveOmit<Command,'workspaceId'>;
function browse(tx:KernelTransaction):BrowseTransaction {if(!tx.getDataRevision||!tx.listPublishedModels||!tx.listEntityIds)throw new KernelError('KERNEL_UNAVAILABLE','Browse unavailable');return tx as BrowseTransaction;}
async function validActivePublication(tx:KernelTransaction,modelId:string){
 const ref=await tx.getActiveModel(modelId);if(!ref)return null;
 const record=await tx.getModel({modelId:ref.modelId,version:ref.version});
 if(!record||record.status!=='published'||record.digest!==ref.digest||record.definition.modelId!==modelId)return null;
 return {active:{modelId:ref.modelId,version:ref.version,digest:ref.digest},definition:record.definition,record};
}
export function boundedSemanticResult<T>(value:T):T {if(Buffer.byteLength(JSON.stringify(value??null),'utf8')>2*1024*1024)throw new DomainError('响应过大，请缩小读取范围。',413,'SEMANTIC_RESPONSE_TOO_LARGE');return value;}
const changed=()=>{throw new DomainError('数据已变化，请重新读取。',409,'SEMANTIC_REVISION_CHANGED');};
/**
 * A directory label is free text taken from a definition, while the workbench directory contract
 * only accepts a bounded, control-free label. An unusable legacy value is omitted instead of
 * making the whole directory fail contract validation downstream.
 */
const directoryLabel=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256&&!/[\p{Cc}\p{Cs}]/u.test(value);
const modelValidationCodes=new Set(['INVALID_JSON','INVALID_SHAPE','UNKNOWN_FIELD','INVALID_IDENTIFIER','INVALID_DEFINITION','EMPTY_MODEL','TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES','DUPLICATE_DEFINITION','INVALID_PROPERTY','INVALID_RELATION_PROPERTY','EMPTY_ROLES','CARDINALITY','UNKNOWN_OBJECT_TYPE','INVALID_SECTIONS','INVALID_RULE','INVALID_ACTION','INVALID_FLOW','INVALID_BINDING','FLOW_CYCLE','FLOW_ENTRY','UNKNOWN_ACTION','UNKNOWN_PROPERTY','UNKNOWN_SOURCE','UNKNOWN_SOURCE_ENTITY','UNKNOWN_SOURCE_FIELD','UNKNOWN_SEMANTIC']);
function modelPage(query:ModelDirectoryQuery){
 if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(key=>!['page','pageSize','dataRevision','modelId'].includes(key)))throw new DomainError('模型目录查询无效。',422,'INVALID_REQUEST');
 const page=query.page===undefined?1:query.page,pageSize=query.pageSize===undefined?20:query.pageSize;
 if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50||query.dataRevision!==undefined&&(typeof query.dataRevision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(query.dataRevision)))throw new DomainError('模型目录查询无效。',422,'INVALID_REQUEST');
 return {page,pageSize};
}
function modelRevision(tx:KernelTransaction){if(!tx.getDataRevision)throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');return tx.getDataRevision();}
function pathQuery(query:SemanticPathQuery){
 if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(key=>!['modelId','version','from','to','maxDepth','limit','dataRevision'].includes(key)))throw new DomainError('路径查询无效。',422,'INVALID_PATH_QUERY');
 const maxDepth=query.maxDepth===undefined?3:query.maxDepth,limit=query.limit===undefined?10:query.limit;
 if(!Number.isSafeInteger(maxDepth)||maxDepth<1||maxDepth>PATH_LIMITS.maxDepth||!Number.isSafeInteger(limit)||limit<1||limit>PATH_LIMITS.maxPaths)throw new DomainError('路径查询超出深度或数量上限。',422,'INVALID_PATH_QUERY');
 if(typeof query.from!=='string'||typeof query.to!=='string'||query.from===query.to)throw new DomainError('路径查询的起点与终点必须不同。',422,'INVALID_PATH_QUERY');
 if(query.dataRevision!==undefined&&(typeof query.dataRevision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(query.dataRevision)))throw new DomainError('路径查询无效。',422,'INVALID_PATH_QUERY');
 return {modelId:query.modelId,version:query.version,from:query.from,to:query.to,maxDepth,limit,dataRevision:query.dataRevision};
}
export class PlatformKernelService {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;private initialized?:Promise<InitializableStore>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>InitializableStore=config=>new Neo4jKernelStore(config),private readonly makeProjection:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>ProjectionStore=config=>new DerivedProjection(config),private readonly adoptionExecutor?:RecognitionAdoptionExecutor,private readonly releaseDataGuard?:Pick<ReleaseDataGuard,'verify'>,private readonly publishConsumerGuard?:PublishConsumerGuardLike){this.authority=authority??new PlatformAuthority(config);}
 private ready():Promise<InitializableStore>{
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
  if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(this.config.ontologyKernel!);await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}
  return this.initialized;
 }
 private async run<T>(identity:Identity,callback:(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService)=>Promise<T>,action:AuthorizationRequest['action']='object:read',resourceId?:string):Promise<T>{
  return this.authority.withLease(identity,async lease=>{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action,...(resourceId===undefined?{}:{resourceId})});const store=await this.ready();return boundedSemanticResult(await callback(lease,store,new OntologyKernelService(store,lease.authorizer,this.adoptionExecutor)));});
 }
 private readAccess(lease:AuthorizationLease){return lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read'});}
 private projection():ProjectionStore{if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');return this.makeProjection(this.config.ontologyKernel);}
 /**
  * Derived facts are rebuildable, so reading them needs only model read access; rebuilding writes
  * only `:OntoKernelDerived` nodes and therefore requires model write, like any other graph write.
  */
 async projectionStatus(identity:Identity):Promise<{facts:number}>{
  return this.authority.withLease(identity,async lease=>{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'model:read'});const facts=await this.projection().count(lease.workspaceId);lease.assertUnexpired();return {facts};});
 }
 async rebuildProjection(identity:Identity):Promise<{facts:number}>{
  return this.authority.withLease(identity,async lease=>{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'model:write'});const result=await this.projection().rebuild(lease.workspaceId);lease.assertUnexpired();return result;});
 }
 /**
  * Publishing is explicit: the mirror is stored as a draft, and only this action makes a version
  * readable by external callers. A version already published is reported as such instead of
  * failing with the kernel's MODEL_IMMUTABLE, so the button is safe to press twice.
  */
 async publishModelVersion(identity:Identity,modelId:string,version:string):Promise<{published:true;already:boolean;modelId:string;version:string;revision:number;digest:string}>{
  identifier(modelId);identifier(version);
  if(version.startsWith('auto-'))throw new DomainError('以 auto- 开头的版本是内部工作副本，不能通过用户发布端点发布。',409,'RESERVED_INTERNAL_VERSION');
  return this.run(identity,async(lease,store,kernel)=>{
   const current=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
   if(!current)throw new DomainError('语义内核中没有该模型版本，请先同步。',503,'KERNEL_NOT_READY');
   if(current.status==='published')return {published:true as const,already:true,modelId,version,revision:current.revision,digest:current.digest};
   if(current.status==='draft'&&isCanonicalTypeModel(current.definition)){
    const baselineFailure=await this.verifyTypePublishBaseline(lease,store,current);
    if(baselineFailure)throw new DomainError(baselineFailure==='PUBLISH_BASE_REQUIRED'?'该草稿缺少创建时的生效版本基线，请从当前生效版本重新创建后再发布。':'草稿基于较早的生效版本，请从当前生效版本重新创建后再发布。',409,baselineFailure);
   }
   const dataConflict=await this.verifyTypePublishData(lease,store,current.definition);
   if(dataConflict)throw new DomainError(dataConflict.message,409,dataConflict.code);
   const commit=async()=>{
    const result=await kernel.execute(lease,{workspaceId:lease.workspaceId,operationId:'publish-model:'+modelId+':'+version,expectedRevision:current.revision,kind:'publishModel',payload:{modelId,version}});
    if(result.state==='unknown')throw new DomainError('发布结果未知，请稍后重新读取核对。',503,'APPLICATION_COMMIT_UNKNOWN');
    if(result.state!=='committed')throw new DomainError(result.state==='conflict'?'模型版本已变化，请重新读取。':'发布请求被拒绝。',result.state==='conflict'?409:422,result.code);
    const published=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
    return {published:true as const,already:false,modelId,version,revision:published?.revision??current.revision+1,digest:published?.digest??current.digest};
   };
   if(!this.publishConsumerGuard)return commit();
   let entered=false;
   try{
    return await this.publishConsumerGuard.withPublicationLock(lease.workspaceId,async()=>{
      entered=true;
      try{
       const fresh=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
       // Another publisher may have completed while this request waited for the workspace lock.
       // Keep the endpoint's "publishing an already published version is safe" contract instead of
       // reporting a revision conflict for the work this same logical request just completed.
       if(fresh?.status==='published')return {published:true as const,already:true,modelId,version,revision:fresh.revision,digest:fresh.digest};
       if(fresh?.status==='draft'&&fresh.revision===current.revision){
       const previous=await store.transaction(lease.workspaceId,false,tx=>validActivePublication(tx,modelId));
       const verdict=await this.consumerVerdict(lease,store,previous?.definition??null,fresh.definition);
        if(verdict)throw new DomainError(verdict.message,verdict.code==='PUBLISH_APPLICATION_IN_USE'||verdict.code==='PUBLISH_MAPPING_RUN_IN_USE'?409:503,verdict.code);
      }
     }catch(error){
      if(error instanceof DomainError)throw error;
      console.error('PUBLISH_CONSUMER_GUARD_FAILURE',JSON.stringify({operationId:'publish-model:'+modelId+':'+version,error:String((error as Error)?.message??error)}));
       throw new DomainError('无法核对已发布应用和待应用映射运行的兼容性，本次发布已拒绝，请稍后重试。',503,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');
     }
     return await commit();
    });
   }catch(error){
    if(entered)throw error;
    console.error('PUBLISH_CONSUMER_GUARD_UNAVAILABLE',JSON.stringify({operationId:'publish-model:'+modelId+':'+version,error:String((error as Error)?.message??error)}));
    throw new DomainError('无法核对已发布应用和待应用映射运行的兼容性，本次发布已拒绝，请稍后重试。',503,'PUBLISH_CONSUMER_CHECK_UNAVAILABLE');
   }
  },'model:publish');
 }
 async status(identity:Identity):Promise<SemanticStatus>{
  return this.authority.withLease(identity,async lease=>{await this.readAccess(lease);if(!this.config.ontologyKernel)return {engine:'neo4j',state:'unconfigured'};
   try{const store=await this.ready();await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision());lease.assertUnexpired();return {engine:'neo4j',state:'ready'};}catch(error){lease.assertUnexpired();return {engine:'neo4j',state:'unavailable'};}
  });
 }
 async catalog(identity:Identity):Promise<SemanticCatalog>{return this.run(identity,async(lease,store)=>{
  await this.readAccess(lease);const dataRevision=await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision());
  const models=await store.transaction(lease.workspaceId,false,async tx=>{const activeRefs=tx.listActiveModels?new Map((await tx.listActiveModels()).map(ref=>[ref.modelId,ref])):null,models=[];for(const record of await browse(tx).listPublishedModels()){
    const d=record.definition,active=activeRefs?activeRefs.get(d.modelId):await tx.getActiveModel(d.modelId),objectTypes=[];
   // `active` keeps its original per-modelId pointer meaning. The explicit fields separate that
   // fact from the platform's current workspace model: several model ids may be active here, but
   // only the bound workspace id is "current".
   const activeInModel=active?.version===d.version&&active.digest===record.digest;
   for(const type of d.objectTypes){let propertyCount=0;for(const p of type.properties){try{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read',field:p.id});propertyCount++;}catch(error){if(!(error instanceof KernelError&&error.code==='FORBIDDEN'))throw error;}}objectTypes.push({id:type.id,propertyCount});}
    // ADR 0024: every model is an object type with its own active pointer. There is no workspace
    // model, so no entry is marked as the platform-wide current model.
    models.push({model:{modelId:d.modelId,version:d.version,digest:record.digest},active:activeInModel,activeInModel,objectTypes,relationTypes:d.relationTypes.map(type=>({id:type.id,...(type.from?{from:type.from}:{}),roles:type.roles.map(role=>({id:role.id,objectTypeIds:role.objectTypeIds,min:role.min,max:role.max}))}))});
  }return models;});
  if(dataRevision!==await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision()))changed();lease.assertUnexpired();return {engine:'neo4j',dataRevision,authorizationRevision:lease.authorizationRevision,models};
 });}
  async page(identity:Identity,kind:'objects'|'relations',query:SemanticQuery):Promise<SemanticPage<SemanticObject|SemanticRelation>>{return this.run(identity,async(lease,store,kernel)=>{
  await this.readAccess(lease);const page=query.page??1,pageSize=query.pageSize??20;
  const start=await store.transaction(lease.workspaceId,false,async tx=>{const dataRevision=await browse(tx).getDataRevision();if(query.dataRevision!==undefined&&query.dataRevision!==dataRevision)changed();const model=await tx.getModel(query);if(!model||model.status!=='published')throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');const typeModel=model.definition.objectTypes.length===1&&model.definition.objectTypes[0]?.id===model.definition.modelId;const selected=await browse(tx).listEntityIds(kind,{modelId:query.modelId,version:query.version,...(typeModel?{allVersions:true}:{}),...(query.typeId?{typeId:query.typeId}:{}),...(query.search?{search:query.search}:{}),offset:(page-1)*pageSize,limit:pageSize});
   const relationType=kind==='relations'&&query.typeId?model.definition.relationTypes.find(item=>item.id===query.typeId):undefined;
   const typeId=kind==='objects'?(query.typeId??(typeModel?query.modelId:undefined)):undefined;
   const ownerTypeId=kind==='relations'?(typeModel?query.modelId:relationType?relationOwnerTypeId(relationType):undefined):undefined;
   return {dataRevision,typeModel,scope:{...(typeId?{typeId}:{}),...(ownerTypeId?{ownerTypeId}:{})},model:{modelId:query.modelId,version:query.version,digest:model.digest},...selected};});
  const totalPages=Math.max(1,Math.ceil(start.total/pageSize));if(page>totalPages)throw new DomainError('页码超出当前范围。',422,'SEMANTIC_PAGE_OUT_OF_RANGE');
  const items:Array<SemanticObject|SemanticRelation>=[];
  for(const id of start.ids){const value=kind==='objects'?await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id,...(start.scope.typeId?{typeId:start.scope.typeId}:{})}):await kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:id,...(start.scope.ownerTypeId?{ownerTypeId:start.scope.ownerTypeId}:{})});if(!value)changed();items.push(value!);}
  // ADR 0024: a type-model reads its instances across the type's versions. The row's stored model
  // remains the provenance authority in the graph revision, but the page is the requested type
  // version so the semantic contract stays self-consistent.
  if(start.typeModel)for(const item of items)item.model=start.model;
  if(start.dataRevision!==await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision()))changed();lease.assertUnexpired();
  return {items,model:start.model,dataRevision:start.dataRevision,authorizationRevision:lease.authorizationRevision,pagination:{page,pageSize,total:start.total,totalPages}};
 });}
 /**
  * Multi-hop path search. Candidates are found over the requested published model version only;
  * then every intermediate object and relation is read through the same authorizer as a single read,
  * so a path that touches an unreadable node is dropped whole. Returning the readable part of such a
  * path would disclose both the node and its position, which is exactly what a hidden node forbids.
  */
 async paths(identity:Identity,query:SemanticPathQuery):Promise<SemanticPaths>{const q=pathQuery(query);identifier(q.modelId);identifier(q.version);identifier(q.from);identifier(q.to);return this.run(identity,async(lease,store,kernel)=>{
  const start=await store.transaction(lease.workspaceId,false,async tx=>{
   const dataRevision=await modelRevision(tx);if(q.dataRevision!==undefined&&q.dataRevision!==dataRevision)changed();
   const model=await tx.getModel({modelId:q.modelId,version:q.version});if(!model||model.status!=='published')throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');
   const relations=(await tx.listRelations()).filter(relation=>relation.model.modelId===q.modelId&&relation.model.version===q.version);
   const owners=new Map(relations.map(relation=>{
    const type=model.definition.relationTypes.find(item=>item.id===relation.typeId);
    return [relation.relationId,type?relationOwnerTypeId(type):undefined] as const;
   }));
   const objectTypeId=model.definition.objectTypes.length===1?model.definition.objectTypes[0]!.id:undefined;
   return {dataRevision,digest:model.digest,relations,owners,objectTypeId};
  });
  const found=findObjectPaths(start.relations,{from:q.from,to:q.to,maxDepth:q.maxDepth,limit:q.limit});
  const hidden=(error:unknown)=>error instanceof KernelError&&error.code==='FORBIDDEN';
  const paths:SemanticPath[]=[];
  for(const candidate of found.paths){
   const objects:SemanticObject[]=[];let visible=true;
   for(const objectId of candidate.objects){
     try{const object=await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId,...(start.objectTypeId?{typeId:start.objectTypeId}:{})});if(!object){visible=false;break;}objects.push(object);}
    catch(error){if(hidden(error)){visible=false;break;}throw error;}
   }
   if(!visible)continue;
   const relations:SemanticRelation[]=[];
   for(const relation of candidate.relations){
    try{const ownerTypeId=start.owners.get(relation.relationId);const value=await kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:relation.relationId,...(ownerTypeId?{ownerTypeId}:{})});if(!value){visible=false;break;}relations.push(value);}
    catch(error){if(hidden(error)){visible=false;break;}throw error;}
   }
   if(!visible)continue;
   paths.push({objects,relations});
  }
  if(start.dataRevision!==await store.transaction(lease.workspaceId,false,modelRevision))changed();lease.assertUnexpired();
  return {engine:'neo4j',model:{modelId:q.modelId,version:q.version,digest:start.digest},dataRevision:start.dataRevision,authorizationRevision:lease.authorizationRevision,paths,truncated:found.truncated,limits:{maxDepth:q.maxDepth,limit:q.limit}};
 },'object:read',q.from);}
  object(identity:Identity,id:string,revision?:number,typeId?:string){return this.run(identity,(lease,_store,kernel)=>kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id,revision,...(typeId?{typeId}:{})}),'object:read',id);}
 /**
  * Read one published object type as a bounded tabular projection for a data service. Field
  * authorization runs inside the same lease as the object reads: a property hidden from the
  * caller is omitted from the columns instead of becoming an empty/null cell. The raw store is
  * never exposed, so a data-service source cannot bypass semantic field permissions.
  */
 async semanticTable(identity:Identity,query:{modelId:string;version:string;typeId:string;limit:number;offset?:number;dataRevision?:string}):Promise<{
  model:{modelId:string;version:string;digest:string};dataRevision:string;
  columns:Array<{id:string;name:string;type:'string'|'number'|'boolean'}>;
  rows:Array<{row:number;values:string[]}>;total:number;
 }>{
  identifier(query.modelId);identifier(query.version);identifier(query.typeId);
  if(!Number.isSafeInteger(query.limit)||query.limit<1||query.limit>1000)throw new DomainError('语义数据服务行数上限必须是 1–1000。',422,'INVALID_REQUEST');
  const offset=query.offset??0;
  if(!Number.isSafeInteger(offset)||offset<0)throw new DomainError('语义数据服务偏移量必须是非负整数。',422,'INVALID_REQUEST');
  return this.run(identity,async(lease,store,kernel)=>{
   const snapshot=await store.transaction(lease.workspaceId,false,async tx=>{
    const dataRevision=await browse(tx).getDataRevision();
    if(query.dataRevision!==undefined&&query.dataRevision!==dataRevision)throw new DomainError('语义数据在分页读取期间发生变化，请重试。',409,'SEMANTIC_REVISION_CHANGED');
    const model=await tx.getModel({modelId:query.modelId,version:query.version});
    if(!model||model.status!=='published')throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');
    const type=model.definition.objectTypes.find(item=>item.id===query.typeId);
    if(!type)throw new DomainError('语义对象类型不存在。',404,'OBJECT_TYPE_NOT_FOUND');
    // ADR 0024: a type model owns every instance of its type across versions, exactly like the
    // paged object read; a library model keeps the version-scoped listing it had before.
    const typeModel=model.definition.objectTypes.length===1&&model.definition.objectTypes[0]?.id===model.definition.modelId;
    const selected=await browse(tx).listEntityIds('objects',{modelId:query.modelId,version:query.version,typeId:query.typeId,...(typeModel?{allVersions:true}:{}),offset,limit:query.limit});
    return {dataRevision,model,type,ids:selected.ids,total:selected.total};
   });
   const columns:Array<{id:string;name:string;type:'string'|'number'|'boolean'}>=[
    {id:'objectId',name:'对象ID',type:'string'},
    {id:'revision',name:'修订',type:'number'},
   ];
   const used=new Set(columns.map(column=>column.id));
   for(const property of snapshot.type.properties){
    if(used.has(property.id))continue;
    try{
     await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read',field:property.id});
    }catch(error){if(error instanceof KernelError&&error.code==='FORBIDDEN')continue;throw error;}
    used.add(property.id);
    columns.push({id:property.id,name:property.name??property.id,type:property.kind==='number'?'number':property.kind==='boolean'?'boolean':'string'});
   }
   const rows:Array<{row:number;values:string[]}>=[];
   for(const id of snapshot.ids){
    const object=await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id,typeId:query.typeId});
    if(!object)throw new DomainError('语义对象已变化，请重新读取。',409,'SEMANTIC_REVISION_CHANGED');
    const values:Record<string,string|number|boolean>=object.values??{};
    rows.push({row:rows.length+1,values:columns.map(column=>{
     if(column.id==='objectId')return object.objectId;
     if(column.id==='revision')return String(object.revision);
     const value=values[column.id];return value===undefined||value===null?'':String(value);
    })});
   }
   if(snapshot.dataRevision!==await store.transaction(lease.workspaceId,false,modelRevision))changed();
   lease.assertUnexpired();
   // A cross-version read stays self-consistent with the paged contract: the projection names the
   // requested type version, not the stored version of each row.
   return boundedSemanticResult({model:{modelId:query.modelId,version:query.version,digest:snapshot.model.digest},dataRevision:snapshot.dataRevision,columns,rows,total:snapshot.total});
  },'object:read');
 }
 relation(identity:Identity,id:string,revision?:number,ownerTypeId?:string){return this.run(identity,(lease,_store,kernel)=>kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:id,revision,...(ownerTypeId?{ownerTypeId}:{})}));}
 model(identity:Identity,modelId:string,version:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readModel(lease,{workspaceId:lease.workspaceId,key:{modelId,version},revision}),'model:read');}
 /**
  * Read the active published model. ADR 0024: a caller may name one object type explicitly; without
  * an id the legacy workspace-wide pointer is read (which is normally absent after retirement).
  * The kernel pointer remains per-modelId, so a type identity is an exact lookup, not a directory scan.
  */
 activeModel(identity:Identity,typeId?:string):Promise<ModelRecord|null>{return this.run(identity,async(lease,store,kernel)=>{
  const ref=await store.transaction(lease.workspaceId,false,tx=>tx.getActiveModel(typeId??this.config.workspaceId));
  return ref?kernel.readModel(lease,{workspaceId:lease.workspaceId,key:{modelId:ref.modelId,version:ref.version}}):null;
 },'model:read',typeId);}
 /**
  * Read every active published object type at one pinned data revision. ADR 0024 has no
  * workspace-wide current model; the home overview must therefore aggregate the whole active
  * library instead of guessing one type and presenting it as the ontology. Only the active
  * version selected by each model's own pointer is returned, never drafts or history.
  */
  async activeModelOverview(identity:Identity):Promise<ActiveModelOverview>{return this.run(identity,async(lease,store)=>{
   const start=await store.transaction(lease.workspaceId,false,async tx=>{
    const dataRevision=await modelRevision(tx);
    const activeRefs=tx.listActiveModels?new Map((await tx.listActiveModels()).map(ref=>[ref.modelId,ref])):null;
    const models:ActiveModelOverview['models']=[];
    for(const record of await browse(tx).listPublishedModels()){
     const d=record.definition,active=activeRefs?activeRefs.get(d.modelId):await tx.getActiveModel(d.modelId);
    if(active?.version===d.version&&active.digest===record.digest)models.push({model:{modelId:d.modelId,version:d.version,digest:record.digest},revision:record.revision,definition:d});
   }
   models.sort((a,b)=>a.model.modelId<b.model.modelId?-1:a.model.modelId>b.model.modelId?1:0);
   return {dataRevision,models};
  });
  await this.modelAccess(lease);for(const item of start.models)await this.modelAccess(lease,item.model.modelId);
  if(start.dataRevision!==await store.transaction(lease.workspaceId,false,modelRevision))changed();
  lease.assertUnexpired();
  return {engine:'neo4j',authorizationRevision:lease.authorizationRevision,...start};
 },'model:read');}
 private async modelAccess(lease:AuthorizationLease,resourceId?:string){
  const decision=await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'model:read',...(resourceId===undefined?{}:{resourceId})});
  if(decision.revision!==lease.authorizationRevision)throw new KernelError('AUTHORIZATION_CHANGED','Authorization changed');
 }
 async models(identity:Identity,query:ModelDirectoryQuery={}):Promise<ModelDirectory>{
   const {page,pageSize}=modelPage(query);
   if(query.modelId!==undefined)identifier(query.modelId);
   return this.run(identity,async(lease,store)=>{
   const start=await store.transaction(lease.workspaceId,false,async tx=>{
    const dataRevision=await modelRevision(tx);if(query.dataRevision!==undefined&&query.dataRevision!==dataRevision)changed();
    if(!tx.listModels)throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');
    const selected=await tx.listModels({offset:(page-1)*pageSize,limit:pageSize,...(query.modelId===undefined?{}:{modelId:query.modelId})});
    const totalPages=Math.max(1,Math.ceil(selected.total/pageSize));if(page>totalPages)throw new DomainError('页码超出当前范围。',422,'SEMANTIC_PAGE_OUT_OF_RANGE');
    const activeRefs=tx.listActiveModels?new Map((await tx.listActiveModels()).map(ref=>[ref.modelId,ref])):null;
    const items:ModelDirectory['items']=[];
    for(const record of selected.items){const d=record.definition;await this.modelAccess(lease,d.modelId);const active=activeRefs?activeRefs.get(d.modelId):await tx.getActiveModel(d.modelId);
     // `active` is the kernel's per-modelId pointer and must keep its existing meaning. The
     // explicit fields separate that fact from the platform-wide workspace model: several model
     // ids may each be active in one workspace, but only the bound workspace id is "current".
     const activeInModel=record.status==='published'&&active?.version===d.version&&active.digest===record.digest;
     // ADR 0024: a model is an object type, so the directory labels the type it declares. Both
     // fields are additive; a name is projected only when it is a usable label, and an older
     // backend simply omits both.
     const primary=d.objectTypes[0];
      items.push({modelId:d.modelId,version:d.version,digest:record.digest,revision:record.revision,status:record.status,active:activeInModel,activeInModel,...(primary===undefined?{}:{objectTypeId:primary.id}),...(primary!==undefined&&directoryLabel(primary.name)?{objectTypeName:primary.name}:{})});
    }
    return {dataRevision,items,pagination:{page,pageSize,total:selected.total,totalPages}};
   });
   await this.modelAccess(lease);for(const item of start.items)await this.modelAccess(lease,item.modelId);
   if(start.dataRevision!==await store.transaction(lease.workspaceId,false,modelRevision))changed();lease.assertUnexpired();
   return {engine:'neo4j',authorizationRevision:lease.authorizationRevision,...start};
  },'model:read');
 }
 async checkModel(identity:Identity,modelId:string,version:string,expectedRevision:number):Promise<ModelCheck>{
  identifier(modelId);identifier(version);revision(expectedRevision);
  return this.run(identity,async(lease,store)=>{
   await this.modelAccess(lease,modelId);
   const {dataRevision,record}=await store.transaction(lease.workspaceId,false,async tx=>{
    const dataRevision=await modelRevision(tx),record=await tx.getModel({modelId,version});
    if(!record)throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');
    if(record.revision!==expectedRevision)throw new KernelError('REVISION_CONFLICT','Model revision changed',record.revision);
    return {dataRevision,record};
   });
   const issues:ModelCheck['issues']=[];
   try{validateModel(record.definition,true);}catch(error){if(!(error instanceof KernelError)||!modelValidationCodes.has(error.code))throw error;issues.push({code:error.code});}
   await this.modelAccess(lease,modelId);
   if(dataRevision!==await store.transaction(lease.workspaceId,false,modelRevision))changed();lease.assertUnexpired();
   return {model:{modelId,version,digest:record.digest},revision:record.revision,status:record.status,valid:issues.length===0,issues};
  },'model:read');
 }
 operation(identity:Identity,operationId:string){return this.run(identity,(lease,_store,kernel)=>kernel.readOperation(lease,{workspaceId:lease.workspaceId,operationId}),'operation:read');}
 private async activePublication(lease:AuthorizationLease,store:InitializableStore){
  return store.transaction(lease.workspaceId,false,async tx=>{
   const ref=await tx.getActiveModel(this.config.workspaceId);
   if(!ref)return null;
   const record=await tx.getModel({modelId:ref.modelId,version:ref.version});
   return record?{active:{modelId:ref.modelId,version:ref.version,digest:ref.digest},definition:record.definition,record}:null;
  });
 }
  /** Compatibility preflight for active-snapshot consumers, shared by direct publish and kernel commands. */
  private async consumerVerdict(lease:AuthorizationLease,store:InitializableStore,previous:ModelDefinition|null,next:ModelDefinition):Promise<Extract<PublishConsumerVerdict,{ok:false}>|null>{
   if(!this.publishConsumerGuard||!previous)return null;
   const verdict=await this.publishConsumerGuard.verify({
    workspaceId:lease.workspaceId,modelId:next.modelId,previousDefinition:previous,nextDefinition:next,
    readLegacy:async(modelId,version)=>{
     const record=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
     return record?.status==='published'?record.definition:null;
    },
   });
   return verdict.ok?null:verdict;
  }
  /**
   * The candidate is computed inside the exclusive publication lock so previous/next describe the
   * exact state a successful kernel command can observe. Invalid commands return null here and are
   * left to the kernel's existing validation and error envelopes.
   */
  private async consumerCandidate(lease:AuthorizationLease,store:InitializableStore,input:CommandRequest):Promise<{previous:ModelDefinition|null;next:ModelDefinition}|null>{
   if(input.kind==='publishModel'){
    const payload=input.payload;
    return store.transaction(lease.workspaceId,false,async tx=>{
     const prior=await tx.getModel(payload);
     if(!prior||prior.status!=='draft')return null;
     const previous=await validActivePublication(tx,payload.modelId);
     return {previous:previous?.definition??null,next:prior.definition};
    });
   }
   if(input.kind==='activateModel'){
    const payload=input.payload;
    return store.transaction(lease.workspaceId,false,async tx=>{
     const target=await tx.getModel(payload);
     if(!target||target.status!=='published')return null;
     const previous=await validActivePublication(tx,payload.modelId);
     return {previous:previous?.definition??null,next:target.definition};
    });
   }
   if(input.kind==='publishObjectRelease'){
    const payload=input.payload;
    return store.transaction(lease.workspaceId,false,async tx=>{
     const active=await validActivePublication(tx,payload.modelId);
     if(!active||active.record.revision!==input.expectedRevision)return null;
     try{
      const next=await composeObjectRelease(tx,payload,active.record,lease.principalId);
      return {previous:active.definition,next:next.definition};
     }catch(error){
      if(error instanceof KernelError)return null;
      throw error;
     }
    });
   }
   return null;
  }
  /**
   * Serialise a real activation against application publication, verify before committing, and keep
   * the existing release-data post-check inside the same critical section. Lock/verification
   * failures fail closed; errors thrown by the kernel/release post-check keep their existing path.
   */
  private async executeGuardedCommand(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService,effectiveInput:CommandRequest):Promise<CommandResult>{
   const execute=async():Promise<CommandResult>=>{
    const guarded=effectiveInput.kind==='publishObjectRelease'&&this.releaseDataGuard;
    const before=guarded?await this.activePublication(lease,store):null;
    const result=await kernel.execute(lease,{...effectiveInput,workspaceId:lease.workspaceId} as Command);
    if(guarded&&result.state==='committed')await this.verifyReleaseData(lease,store,kernel,effectiveInput.operationId,before);
    return result;
   };
   const guard=this.publishConsumerGuard;
   const publicationKind=effectiveInput.kind==='publishModel'||effectiveInput.kind==='activateModel'||effectiveInput.kind==='publishObjectRelease';
   if(!guard||!publicationKind)return execute();
   const rejectedUnavailable=()=>console.error('PUBLISH_CONSUMER_GUARD_UNAVAILABLE',JSON.stringify({operationId:effectiveInput.operationId}));
   let entered=false;
   try{
    return await guard.withPublicationLock(lease.workspaceId,async()=>{
     entered=true;
     let candidate;
     try{candidate=await this.consumerCandidate(lease,store,effectiveInput);}
     catch(error){rejectedUnavailable();console.error('PUBLISH_CONSUMER_GUARD_FAILURE',JSON.stringify({operationId:effectiveInput.operationId,error:String((error as Error)?.message??error)}));return {state:'rejected' as const,operationId:effectiveInput.operationId,code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'};}
     if(candidate){
      let verdict;
      try{verdict=await this.consumerVerdict(lease,store,candidate.previous,candidate.next);}
      catch(error){rejectedUnavailable();console.error('PUBLISH_CONSUMER_GUARD_FAILURE',JSON.stringify({operationId:effectiveInput.operationId,error:String((error as Error)?.message??error)}));return {state:'rejected' as const,operationId:effectiveInput.operationId,code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'};}
      if(verdict)return {state:'rejected' as const,operationId:effectiveInput.operationId,code:verdict.code};
     }
     return await execute();
    });
   }catch(error){
    if(entered)throw error;
    rejectedUnavailable();console.error('PUBLISH_CONSUMER_GUARD_FAILURE',JSON.stringify({operationId:effectiveInput.operationId,error:String((error as Error)?.message??error)}));
    return {state:'rejected' as const,operationId:effectiveInput.operationId,code:'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'};
   }
  }
 /** Type-first data compatibility preflight; legacy stores without entity scans keep prior behavior. */
 private async verifyTypePublishData(lease:AuthorizationLease,store:InitializableStore,next:ModelDefinition):Promise<TypePublishDataConflict|null>{
  if(!isCanonicalTypeModel(next))return null;
  return store.transaction(lease.workspaceId,false,async tx=>{
   const ref=await tx.getActiveModel(next.modelId);if(!ref)return null;
   const active=await tx.getModel({modelId:ref.modelId,version:ref.version});
   if(!active||active.status!=='published'||active.digest!==ref.digest||!isCanonicalTypeModel(active.definition))return null;
   if(!tx.listEntityIds)return null;
   const page=await tx.listEntityIds('objects',{modelId:next.modelId,version:active.definition.version,typeId:next.modelId,allVersions:true,offset:0,limit:5001});
   const relationPage=await tx.listEntityIds('relations',{modelId:next.modelId,version:active.definition.version,allVersions:true,offset:0,limit:5001});
   if(page.total===0&&relationPage.total===0)return null;
   const ids=page.ids.slice(0,5000),relationIds=relationPage.ids.slice(0,5000);
   const objects:ObjectRecord[]=tx.getObjects?await tx.getObjects(ids,next.modelId):(await Promise.all(ids.map(id=>tx.getObject(id,undefined,next.modelId)))).filter((entry):entry is ObjectRecord=>Boolean(entry));
   const relations:RelationRecord[]=(await Promise.all(relationIds.map(id=>tx.getRelation(id,undefined,next.modelId)))).filter((entry):entry is RelationRecord=>Boolean(entry));
   return typePublishDataConflict(active.definition,next,objects,relations,{truncated:page.total>ids.length||relationPage.total>relationIds.length});
  });
 }
 /** Compare a canonical type draft with the current active pointer, including stale/missing baselines. */
 private async verifyTypePublishBaseline(lease:AuthorizationLease,store:InitializableStore,prior:ModelRecord):Promise<'PUBLISH_BASE_REQUIRED'|'PUBLISH_BASE_CONFLICT'|null>{
  if(prior.status!=='draft'||!isCanonicalTypeModel(prior.definition))return null;
  return store.transaction(lease.workspaceId,false,async tx=>{
   const ref=await tx.getActiveModel(prior.definition.modelId);if(!ref)return null;
   const active=await tx.getModel({modelId:ref.modelId,version:ref.version});
   if(!active||active.status!=='published'||active.digest!==ref.digest)return null;
   const baseline=readPublishBase(prior.definition);
   if(!baseline)return 'PUBLISH_BASE_REQUIRED' as const;
   if(active.definition.version!==baseline.version||active.revision!==baseline.revision||active.digest!==baseline.digest)return 'PUBLISH_BASE_CONFLICT' as const;
   return null;
  });
 }
 private async rollbackPublication(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService,before:NonNullable<Awaited<ReturnType<PlatformKernelService['activePublication']>>>,operationId:string):Promise<boolean>{
  try{
   const current=await this.activePublication(lease,store);
   if(!current)throw new Error('active publication unavailable');
   const rollback=await kernel.execute(lease,{workspaceId:lease.workspaceId,operationId:`release-data-guard-rollback:${operationId}`,expectedRevision:current.record.revision,kind:'activateModel',payload:{modelId:before.active.modelId,version:before.active.version}} as Command);
   if(rollback.state!=='committed')throw new Error(rollback.state);
   return true;
  }catch(error){console.error('RELEASE_ROLLBACK_FAILED',JSON.stringify({operationId,error:String((error as Error)?.message??error)}));return false;}
 }
 private async verifyReleaseData(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService,operationId:string,before:NonNullable<Awaited<ReturnType<PlatformKernelService['activePublication']>>|null>|null){
  if(!this.releaseDataGuard)return;
  const next=await this.activePublication(lease,store);
  if(!next)return;
  let verdict;
  try{verdict=await this.releaseDataGuard.verify({workspaceId:lease.workspaceId,modelId:this.config.workspaceId,newVersion:next.definition.version,previousActive:before?.active??null,previousDefinition:before?.definition??null,nextDefinition:next.definition});}
  catch(error){
   console.error('RELEASE_DATA_GUARD_UNAVAILABLE',JSON.stringify({operationId,error:String((error as Error)?.message??error)}));
   if(before&&!await this.rollbackPublication(lease,store,kernel,before,operationId))throw new DomainError('发布后数据校验不可用，且回滚未完成，请立即人工核对。',503,'RELEASE_ROLLBACK_FAILED');
   throw new DomainError('发布后数据校验不可用，已回滚到上一生效版本。',503,'RELEASE_DATA_GUARD_UNAVAILABLE');
  }
  if(verdict.ok)return;
  console.error('RELEASE_DATA_GUARD_BLOCKED',JSON.stringify({operationId,code:verdict.code,details:verdict.details}));
  if(before&&!await this.rollbackPublication(lease,store,kernel,before,operationId))throw new DomainError('发布后数据校验失败，且回滚未完成，请立即人工核对。',503,'RELEASE_ROLLBACK_FAILED');
  const message=verdict.code==='RELEASE_DATA_UNAVAILABLE'?'发布后目标对象数据为空，已回滚到上一生效版本。':verdict.code==='RELEASE_TYPE_REMOVAL_REQUIRES_MIGRATION'?'发布删除了仍有实例的对象类型，需要先迁移或退役，已回滚。':'发布改变了平台状态结构且已有状态数据，需要显式迁移，已回滚。';
  throw new DomainError(message,409,verdict.code);
 }
 command(identity:Identity,input:Omit<Command,'workspaceId'>){
  const action={saveModel:'model:write',publishModel:'model:publish',activateModel:'model:publish',adoptRecognitionCandidates:'model:write',putObject:'object:write',putRelation:'relation:write',publishObjectRelease:'model:publish'} as const;
  return this.run(identity,async(lease,store,kernel)=>{
   let effectiveInput=input;
   if(input.kind==='activateModel'){
    const prefix=publicModelWriteRejection(input);
    if(prefix)return {state:'rejected' as const,operationId:input.operationId,code:prefix.code};
   }
   if(input.kind==='saveModel'||input.kind==='publishModel'){
     const payload=input.payload as {modelId?:unknown;version?:unknown};
     if(typeof payload?.modelId==='string'&&typeof payload?.version==='string'){
      const modelId=payload.modelId,version=payload.version;
      const prior=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
      const violation=publicModelWriteRejection(input,prior?.definition);
      if(violation)return {state:'rejected' as const,operationId:input.operationId,code:violation.code};
      const readActive=()=>store.transaction(lease.workspaceId,false,async tx=>{
       const ref=await tx.getActiveModel(modelId);if(!ref)return undefined;
       const record=await tx.getModel({modelId:ref.modelId,version:ref.version});
       if(!record||record.status!=='published'||record.digest!==ref.digest)return undefined;
       return {version:ref.version,revision:record.revision,digest:record.digest};
      });
      if(input.kind==='saveModel'){
       const incoming=input.payload as ModelDefinition;
       if(isCanonicalTypeModel(incoming)){
        // First save of a next-version draft captures the active publication it is based on.
        // Subsequent edits keep the stored baseline and override any client-supplied section.
        const baseline:PublishBase|undefined=prior?readPublishBase(prior.definition):await readActive();
        if(baseline)effectiveInput={...input,payload:withPublishBase(incoming,baseline)};
       }
      }else if(prior?.status==='draft'&&isCanonicalTypeModel(prior.definition)){
       const baselineFailure=await this.verifyTypePublishBaseline(lease,store,prior);
       if(baselineFailure)return {state:'rejected' as const,operationId:input.operationId,code:baselineFailure};
      }
      if(input.kind==='publishModel'&&prior?.status==='draft'){
       const conflict=await this.verifyTypePublishData(lease,store,prior.definition);
       if(conflict)return {state:'rejected' as const,operationId:input.operationId,code:conflict.code};
      }
     }
    }
   return this.executeGuardedCommand(lease,store,kernel,effectiveInput as CommandRequest);
  },action[input.kind]);
 }
  async close(){await Promise.all([this.authority.close(),this.publishConsumerGuard?.close?.()]);}
}
