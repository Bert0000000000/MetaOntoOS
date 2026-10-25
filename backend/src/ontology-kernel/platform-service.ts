import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {SemanticCatalog,SemanticPage,SemanticObject,SemanticRelation,SemanticQuery,SemanticStatus} from '../../../frontend/packages/workbench/src/contracts/semantic-data.ts';
import {DomainError} from '../ontology/domain.ts';
import {KernelError,type AuthorizationRequest,type Command,type KernelStore,type KernelTransaction} from './contracts.ts';
import {Neo4jKernelStore} from './neo4j/store.ts';
import {OntologyKernelService} from './service.ts';
import {PlatformAuthority,type AuthorizationLease} from './platform-authority.ts';

type BrowseTransaction=KernelTransaction&Required<Pick<KernelTransaction,'getDataRevision'|'listPublishedModels'|'listEntityIds'>>;
type InitializableStore=KernelStore&{initialize():Promise<void>};
type Identity=PersistedCurrentSessionEvidence|undefined;
function browse(tx:KernelTransaction):BrowseTransaction {if(!tx.getDataRevision||!tx.listPublishedModels||!tx.listEntityIds)throw new KernelError('KERNEL_UNAVAILABLE','Browse unavailable');return tx as BrowseTransaction;}
export function boundedSemanticResult<T>(value:T):T {if(Buffer.byteLength(JSON.stringify(value??null),'utf8')>2*1024*1024)throw new DomainError('响应过大，请缩小读取范围。',422,'SEMANTIC_RESPONSE_TOO_LARGE');return value;}
const changed=()=>{throw new DomainError('数据已变化，请重新读取。',409,'SEMANTIC_REVISION_CHANGED');};
export class PlatformKernelService {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;private initialized?:Promise<InitializableStore>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>InitializableStore=config=>new Neo4jKernelStore(config)){this.authority=authority??new PlatformAuthority(config);}
 private ready():Promise<InitializableStore>{
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
  if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(this.config.ontologyKernel!);await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}
  return this.initialized;
 }
 private async run<T>(identity:Identity,callback:(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService)=>Promise<T>,action:AuthorizationRequest['action']='object:read'):Promise<T>{
  return this.authority.withLease(identity,async lease=>{await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action});const store=await this.ready();return boundedSemanticResult(await callback(lease,store,new OntologyKernelService(store,lease.authorizer)));});
 }
 private readAccess(lease:AuthorizationLease){return lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read'});}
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
  const start=await store.transaction(lease.workspaceId,false,async tx=>{const dataRevision=await browse(tx).getDataRevision();if(query.dataRevision!==undefined&&query.dataRevision!==dataRevision)changed();const model=await tx.getModel(query);if(!model||model.status!=='published')throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');const selected=await browse(tx).listEntityIds(kind,{modelId:query.modelId,version:query.version,...(query.typeId?{typeId:query.typeId}:{}),offset:(page-1)*pageSize,limit:pageSize});return {dataRevision,model:{modelId:query.modelId,version:query.version,digest:model.digest},...selected};});
  const totalPages=Math.max(1,Math.ceil(start.total/pageSize));if(page>totalPages)throw new DomainError('页码超出当前范围。',422,'SEMANTIC_PAGE_OUT_OF_RANGE');
  const items:Array<SemanticObject|SemanticRelation>=[];
  for(const id of start.ids){const value=kind==='objects'?await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id}):await kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:id});if(!value)changed();items.push(value!);}
  if(start.dataRevision!==await store.transaction(lease.workspaceId,false,tx=>browse(tx).getDataRevision()))changed();lease.assertUnexpired();
  return {items,model:start.model,dataRevision:start.dataRevision,authorizationRevision:lease.authorizationRevision,pagination:{page,pageSize,total:start.total,totalPages}};
 });}
 object(identity:Identity,id:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId:id,revision}));}
 relation(identity:Identity,id:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readRelation(lease,{workspaceId:lease.workspaceId,relationId:id,revision}));}
 model(identity:Identity,modelId:string,version:string,revision?:number){return this.run(identity,(lease,_store,kernel)=>kernel.readModel(lease,{workspaceId:lease.workspaceId,key:{modelId,version},revision}),'model:read');}
 operation(identity:Identity,operationId:string){return this.run(identity,(lease,_store,kernel)=>kernel.readOperation(lease,{workspaceId:lease.workspaceId,operationId}),'operation:read');}
 command(identity:Identity,input:Omit<Command,'workspaceId'>){const action={saveModel:'model:write',publishModel:'model:publish',putObject:'object:write',putRelation:'relation:write'} as const;return this.run(identity,(lease,_store,kernel)=>kernel.execute(lease,{...input,workspaceId:lease.workspaceId} as Command),action[input.kind]);}
 close(){return this.authority.close();}
}
