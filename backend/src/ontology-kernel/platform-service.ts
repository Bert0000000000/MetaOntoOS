import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {SemanticCatalog,SemanticPage,SemanticObject,SemanticRelation,SemanticQuery,SemanticStatus} from '../../../frontend/packages/workbench/src/contracts/semantic-data.ts';
import {DomainError} from '../ontology/domain.ts';
import {KernelError,type AuthorizationRequest,type Command,type KernelStore,type KernelTransaction,type ModelDirectoryQuery,type ModelDirectory,type ModelCheck} from './contracts.ts';
import {identifier,revision,validateModel} from './validation.ts';
import {Neo4jKernelStore} from './neo4j/store.ts';
import {DerivedProjection} from './neo4j/projection.ts';
import {OntologyKernelService} from './service.ts';
import {PlatformAuthority,type AuthorizationLease} from './platform-authority.ts';

type BrowseTransaction=KernelTransaction&Required<Pick<KernelTransaction,'getDataRevision'|'listPublishedModels'|'listEntityIds'>>;
type InitializableStore=KernelStore&{initialize():Promise<void>};
type ProjectionStore={count(workspaceId:string):Promise<number>;rebuild(workspaceId:string):Promise<{facts:number}>};
type Identity=PersistedCurrentSessionEvidence|undefined;
function browse(tx:KernelTransaction):BrowseTransaction {if(!tx.getDataRevision||!tx.listPublishedModels||!tx.listEntityIds)throw new KernelError('KERNEL_UNAVAILABLE','Browse unavailable');return tx as BrowseTransaction;}
export function boundedSemanticResult<T>(value:T):T {if(Buffer.byteLength(JSON.stringify(value??null),'utf8')>2*1024*1024)throw new DomainError('响应过大，请缩小读取范围。',413,'SEMANTIC_RESPONSE_TOO_LARGE');return value;}
const changed=()=>{throw new DomainError('数据已变化，请重新读取。',409,'SEMANTIC_REVISION_CHANGED');};
const modelValidationCodes=new Set(['INVALID_JSON','INVALID_SHAPE','UNKNOWN_FIELD','INVALID_IDENTIFIER','INVALID_DEFINITION','EMPTY_MODEL','DUPLICATE_DEFINITION','INVALID_PROPERTY','EMPTY_ROLES','CARDINALITY','UNKNOWN_OBJECT_TYPE']);
function modelPage(query:ModelDirectoryQuery){
 if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(key=>!['page','pageSize','dataRevision'].includes(key)))throw new DomainError('模型目录查询无效。',422,'INVALID_REQUEST');
 const page=query.page===undefined?1:query.page,pageSize=query.pageSize===undefined?20:query.pageSize;
 if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50||query.dataRevision!==undefined&&(typeof query.dataRevision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(query.dataRevision)))throw new DomainError('模型目录查询无效。',422,'INVALID_REQUEST');
 return {page,pageSize};
}
function modelRevision(tx:KernelTransaction){if(!tx.getDataRevision)throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');return tx.getDataRevision();}
export class PlatformKernelService {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;private initialized?:Promise<InitializableStore>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>InitializableStore=config=>new Neo4jKernelStore(config),private readonly makeProjection:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>ProjectionStore=config=>new DerivedProjection(config)){this.authority=authority??new PlatformAuthority(config);}
 private ready():Promise<InitializableStore>{
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
  if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(this.config.ontologyKernel!);await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}
  return this.initialized;
 }
 private async run<T>(identity:Identity,callback:(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService)=>Promise<T>,action:AuthorizationRequest['action']='object:read'):Promise<T>{
  return this.authority.withLease(identity,async lease=>{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action});const store=await this.ready();return boundedSemanticResult(await callback(lease,store,new OntologyKernelService(store,lease.authorizer)));});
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
  return this.run(identity,async(lease,store,kernel)=>{
   const current=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
   if(!current)throw new DomainError('语义内核中没有该模型版本，请先同步。',503,'KERNEL_NOT_READY');
   if(current.status==='published')return {published:true as const,already:true,modelId,version,revision:current.revision,digest:current.digest};
   const result=await kernel.execute(lease,{workspaceId:lease.workspaceId,operationId:'publish-model:'+modelId+':'+version,expectedRevision:current.revision,kind:'publishModel',payload:{modelId,version}});
   if(result.state==='unknown')throw new DomainError('发布结果未知，请稍后重新读取核对。',503,'APPLICATION_COMMIT_UNKNOWN');
   if(result.state!=='committed')throw new DomainError(result.state==='conflict'?'模型版本已变化，请重新读取。':'发布请求被拒绝。',result.state==='conflict'?409:422,result.code);
   const published=await store.transaction(lease.workspaceId,false,tx=>tx.getModel({modelId,version}));
   return {published:true as const,already:false,modelId,version,revision:published?.revision??current.revision+1,digest:published?.digest??current.digest};
  },'model:publish');
 }
 async status(identity:Identity):Promise<SemanticStatus>{
  return this.authority.withLease(identity,async lease=>{await this.readAccess(lease);if(!this.config.ontologyKernel)return {engine:'neo4j',state:'unconfigured'};
   try{const store=await this.ready();await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision());lease.assertUnexpired();return {engine:'neo4j',state:'ready'};}catch(error){lease.assertUnexpired();return {engine:'neo4j',state:'unavailable'};}
  });
 }
 async catalog(identity:Identity):Promise<SemanticCatalog>{return this.run(identity,async(lease,store)=>{
  await this.readAccess(lease);const dataRevision=await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision());
  const models=await store.transaction(lease.workspaceId,false,async tx=>{const models=[];for(const record of await browse(tx).listPublishedModels()){
   const d=record.definition,active=await tx.getActiveModel(d.modelId),objectTypes=[];
   for(const type of d.objectTypes){let propertyCount=0;for(const p of type.properties){try{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read',field:p.id});propertyCount++;}catch(error){if(!(error instanceof KernelError&&error.code==='FORBIDDEN'))throw error;}}objectTypes.push({id:type.id,propertyCount});}
   models.push({model:{modelId:d.modelId,version:d.version,digest:record.digest},active:active?.version===d.version&&active.digest===record.digest,objectTypes,relationTypes:d.relationTypes.map(type=>({id:type.id,roles:type.roles.map(role=>({id:role.id,objectTypeIds:role.objectTypeIds,min:role.min,max:role.max}))}))});
  }return models;});
  if(dataRevision!==await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision()))changed();lease.assertUnexpired();return {engine:'neo4j',dataRevision,authorizationRevision:lease.authorizationRevision,models};
 });}
 async page(identity:Identity,kind:'objects'|'relations',query:SemanticQuery):Promise<SemanticPage<SemanticObject|SemanticRelation>>{return this.run(identity,async(lease,store,kernel)=>{
  await this.readAccess(lease);const page=query.page??1,pageSize=query.pageSize??20;
  const start=await store.transaction(lease.workspaceId,false,async tx=>{const dataRevision=await browse(tx).getDataRevision();if(query.dataRevision!==undefined&&query.dataRevision!==dataRevision)changed();const model=await tx.getModel(query);if(!model||model.status!=='published')throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');const selected=await browse(tx).listEntityIds(kind,{modelId:query.modelId,version:query.version,...(query.typeId?{typeId:query.typeId}:{}),...(query.search?{search:query.search}:{}),offset:(page-1)*pageSize,limit:pageSize});return {dataRevision,model:{modelId:query.modelId,version:query.version,digest:model.digest},...selected};});
  const totalPages=Math.max(1,Math.ceil(start.total/pageSize));if(page>totalPages)throw new DomainError('页码超出当前范围。',422,'SEMANTIC_PAGE_OUT_OF_RANGE');
  const items:Array<SemanticObject|SemanticRelation>=[];
  for(const id of start.ids){const value=kind==='objects'?await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id}):await kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:id});if(!value)changed();items.push(value!);}
  if(start.dataRevision!==await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision()))changed();lease.assertUnexpired();
  return {items,model:start.model,dataRevision:start.dataRevision,authorizationRevision:lease.authorizationRevision,pagination:{page,pageSize,total:start.total,totalPages}};
 });}
 object(identity:Identity,id:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id,revision}));}
 relation(identity:Identity,id:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:id,revision}));}
 model(identity:Identity,modelId:string,version:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readModel(lease,{workspaceId:lease.workspaceId,key:{modelId,version},revision}),'model:read');}
 private async modelAccess(lease:AuthorizationLease,resourceId?:string){
  const decision=await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'model:read',...(resourceId===undefined?{}:{resourceId})});
  if(decision.revision!==lease.authorizationRevision)throw new KernelError('AUTHORIZATION_CHANGED','Authorization changed');
 }
 async models(identity:Identity,query:ModelDirectoryQuery={}):Promise<ModelDirectory>{
  const {page,pageSize}=modelPage(query);
  return this.run(identity,async(lease,store)=>{
   const start=await store.transaction(lease.workspaceId,false,async tx=>{
    const dataRevision=await modelRevision(tx);if(query.dataRevision!==undefined&&query.dataRevision!==dataRevision)changed();
    if(!tx.listModels)throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');
    const selected=await tx.listModels({offset:(page-1)*pageSize,limit:pageSize});
    const totalPages=Math.max(1,Math.ceil(selected.total/pageSize));if(page>totalPages)throw new DomainError('页码超出当前范围。',422,'SEMANTIC_PAGE_OUT_OF_RANGE');
    const items:ModelDirectory['items']=[];
    for(const record of selected.items){const d=record.definition;await this.modelAccess(lease,d.modelId);const active=await tx.getActiveModel(d.modelId);
     items.push({modelId:d.modelId,version:d.version,digest:record.digest,revision:record.revision,status:record.status,active:record.status==='published'&&active?.version===d.version&&active.digest===record.digest});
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
 command(identity:Identity,input:Omit<Command,'workspaceId'>){const action={saveModel:'model:write',publishModel:'model:publish',putObject:'object:write',putRelation:'relation:write'} as const;return this.run(identity,(lease,_store,kernel)=>kernel.execute(lease,{...input,workspaceId:lease.workspaceId} as Command),action[input.kind]);}
 close(){return this.authority.close();}
}
