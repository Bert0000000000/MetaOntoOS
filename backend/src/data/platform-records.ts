import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {DomainError} from '../ontology/domain.ts';
import {PlatformAuthority,type AuthorizationLease} from '../ontology-kernel/platform-authority.ts';
import {Neo4jKernelStore} from '../ontology-kernel/neo4j/store.ts';
import {OntologyKernelService} from '../ontology-kernel/service.ts';
import {KernelError,type Command,type CommandResult,type KernelStore,type ModelDefinition,type ModelRef,type ObjectInput,type ObjectRecord,type OperationRecord} from '../ontology-kernel/contracts.ts';
import {canonicalDigest,validateObject} from '../ontology-kernel/validation.ts';
import type {PlatformRecord,PlatformRecordHistory,PlatformRecordRevision,PlatformRecordWriteInput,PlatformRecordWriteResult} from '../../../frontend/packages/workbench/src/contracts/platform-records.ts';

type Identity=PersistedCurrentSessionEvidence|undefined;
type InitializableStore=KernelStore&{initialize?():Promise<void>};
type ActiveModel={model:ModelRef;definition:ModelDefinition};
type Committed=Extract<CommandResult,{state:'committed'}>;
type Conflict=Extract<CommandResult,{state:'conflict'}>;

/**
 * Public identifiers follow the semantic-service envelope: bounded, trimmed and free of characters
 * that would be re-interpreted by a URL parser. Property keys are slightly wider because a kernel
 * model may declare property ids up to 200 characters.
 */
const publicId=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=128&&value.trim()===value&&value!=='.'&&value!=='..'&&value!=='__proto__'&&!/[\p{Cc}\p{Cs}%\\]/u.test(value);
const propertyKey=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=200&&value.trim()===value&&value!=='.'&&value!=='..'&&value!=='__proto__'&&!/[\p{Cc}\p{Cs}%\\]/u.test(value);
const invalid=(message='平台记录请求格式无效。'):never=>{throw new DomainError(message,422,'INVALID_PLATFORM_RECORD');};

export function platformRecordWriteInput(value:unknown,typeId:string):PlatformRecordWriteInput {
 if(!publicId(typeId))invalid();
 if(!value||typeof value!=='object'||Array.isArray(value))invalid();
 const input=value as Record<string,unknown>;
 if(Object.keys(input).length!==4||Object.keys(input).some(key=>!['objectId','values','expectedRevision','operationId'].includes(key)))invalid();
 if(!publicId(input.objectId))invalid();
 if(!publicId(input.operationId))invalid();
 if(!Number.isSafeInteger(input.expectedRevision)||Number(input.expectedRevision)<0)invalid();
 if(!input.values||typeof input.values!=='object'||Array.isArray(input.values))invalid('平台记录字段必须是键值对象。');
 const entries=Object.entries(input.values as Record<string,unknown>);
 if(entries.length>200)invalid('平台记录字段超过 200 个。');
 const values:Record<string,string|number|boolean>={};
 for(const [key,item] of entries){
  if(!propertyKey(key))invalid('平台记录字段名无效。');
  if(typeof item!=='string'&&typeof item!=='boolean'&&!(typeof item==='number'&&Number.isFinite(item)))invalid('平台记录字段值必须是字符串、数字或布尔值。');
  values[key]=item as string|number|boolean;
 }
 if(Buffer.byteLength(JSON.stringify(values),'utf8')>64*1024)invalid('平台记录内容超过 64 KiB。');
 return {objectId:input.objectId as string,values,expectedRevision:input.expectedRevision as number,operationId:input.operationId as string};
}

function kernelError(error:unknown):never {
 if(error instanceof DomainError)throw error;
 if(error instanceof KernelError){
  const status=error.code==='FORBIDDEN'?403
   :['REVISION_CONFLICT','OPERATION_CONFLICT','AUTHORIZATION_CHANGED','MODEL_NOT_ACTIVE','SOURCE_OBJECT_READ_ONLY'].includes(error.code)?409
   :['KERNEL_UNAVAILABLE','HISTORY_UNAVAILABLE','AUTHORIZATION_UNAVAILABLE'].includes(error.code)?503
   :422;
  const message=status===403?'当前身份没有此操作的权限。'
   :error.code==='SOURCE_OBJECT_READ_ONLY'?'该记录由数据来源物化，普通平台写入不能覆盖。'
   :error.code==='MODEL_NOT_ACTIVE'?'请求的模型版本已不是当前活动版本，请重新读取。'
   :status===409?'平台记录状态已变化，请重新读取后再提交。'
   :status===503?'语义内核或历史读取暂不可用。'
   :'平台记录未通过已发布模型校验。';
  throw new DomainError(message,status,error.code);
 }
 throw error;
}

function rejected(code:string):DomainError {
 if(code==='FORBIDDEN')return new DomainError('当前身份没有此操作的权限。',403,code);
 if(code==='MODEL_NOT_ACTIVE')return new DomainError('请求的模型版本已不是当前活动版本，请重新读取。',409,code);
 if(code==='SOURCE_OBJECT_READ_ONLY')return new DomainError('该记录由数据来源物化，普通平台写入不能覆盖。',409,code);
 return new DomainError('平台记录未通过已发布模型校验。',422,code);
}

/**
 * Data-center side of T5.1. It owns request validation and model resolution, but every fact and
 * revision is written through `OntologyKernelService.execute` — there is no direct object write.
 * Reads go through `readObject` so the kernel's object:read field projection still applies.
 */
export class PlatformRecordService {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;private initialized?:Promise<InitializableStore>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>InitializableStore=config=>new Neo4jKernelStore(config)){this.authority=authority??new PlatformAuthority(config);}
 private ready():Promise<InitializableStore>{
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'KERNEL_UNAVAILABLE');
  if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(this.config.ontologyKernel!);if(store.initialize)await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}
  return this.initialized;
 }
 private async run<T>(identity:Identity,callback:(lease:AuthorizationLease,store:InitializableStore,kernel:OntologyKernelService)=>Promise<T>):Promise<T>{
  return this.authority.withLease(identity,async lease=>{
   const store=await this.ready();
   try{const result=await callback(lease,store,new OntologyKernelService(store,lease.authorizer));lease.assertUnexpired();return result;}catch(error){kernelError(error);}
  });
 }
 /**
  * A write names only a type id, so the target model is the unique active model that declares that
  * type. Two active models declaring the same type would make the write target ambiguous; refusing
  * is safer than guessing because the object would silently land in the wrong model.
  */
 private async resolveActiveModel(store:KernelStore,lease:AuthorizationLease,typeId:string):Promise<ActiveModel>{
  const matches=await store.transaction(lease.workspaceId,false,async tx=>{
   if(!tx.listPublishedModels)throw new KernelError('KERNEL_UNAVAILABLE','Model browsing unavailable');
   const published=await tx.listPublishedModels(),ids=[...new Set(published.map(record=>record.definition.modelId))].sort(),found:ActiveModel[]=[];
   for(const modelId of ids){
    const active=await tx.getActiveModel(modelId);if(!active)continue;
    const record=await tx.getModel({modelId:active.modelId,version:active.version});
    if(!record||record.status!=='published'||record.digest!==active.digest)continue;
    if(record.definition.objectTypes.some(type=>type.id===typeId))found.push({model:active,definition:record.definition});
   }
   return found;
  });
  if(!matches.length)throw new DomainError('当前已发布模型中不存在该对象类型。',404,'PLATFORM_OBJECT_TYPE_NOT_FOUND');
  if(matches.length>1)throw new DomainError('多个活动模型包含该对象类型，写入目标不唯一。',409,'PLATFORM_OBJECT_TYPE_AMBIGUOUS');
  return matches[0]!;
 }
 private async readRecord(lease:AuthorizationLease,kernel:OntologyKernelService,typeId:string,objectId:string):Promise<PlatformRecord|null>{
  const record=await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId,typeId});
  return record&&record.typeId===typeId?record as PlatformRecord:null;
 }
 /**
  * Replaying an operation must return the original receipt even if the active model moved on. The
  * immutable revision created by the operation is the source of the original payload; the caller's
  * supplied values and expected revision are compared against it so a different payload under the
  * same operation id still conflicts instead of silently replaying.
  */
 private async replay(lease:AuthorizationLease,store:KernelStore,kernel:OntologyKernelService,typeId:string,request:PlatformRecordWriteInput,prior:OperationRecord):Promise<PlatformRecordWriteResult>{
  if(prior.principalId!==lease.principalId)throw new DomainError('当前身份不能重放其他人员的操作。',403,'FORBIDDEN');
  const receipt=prior.result.receipt;
  if(receipt.kind!=='putObject'||receipt.entityId!==request.objectId)throw new DomainError('同一操作标识已用于不同的记录写入。',409,'OPERATION_CONFLICT');
  const previousRevision=receipt.revision-1;
  const previous=await store.transaction(lease.workspaceId,false,tx=>tx.getObject(request.objectId,receipt.revision,typeId));
  if(!previous||previous.revision!==receipt.revision)throw new DomainError('操作历史不可读，无法确认重放内容。',503,'HISTORY_UNAVAILABLE');
  if(previous.typeId!==typeId||request.expectedRevision!==previousRevision||canonicalDigest(previous.values)!==canonicalDigest(request.values))throw new DomainError('同一操作标识不能更换写入内容。',409,'OPERATION_CONFLICT');
  const command:Command={workspaceId:lease.workspaceId,operationId:request.operationId,expectedRevision:previousRevision,kind:'putObject',payload:{objectId:request.objectId,model:previous.model,typeId:previous.typeId,values:previous.values}};
  const result=await kernel.execute(lease,command);
  if(result.state==='unknown')throw new DomainError('平台记录写入结果未知，请用同一操作标识重试或读回核对。',503,'PLATFORM_RECORD_COMMIT_UNKNOWN');
  if(result.state==='conflict')throw this.conflict(result);
  if(result.state==='rejected')throw rejected(result.code);
  const record=await this.readRecord(lease,kernel,typeId,request.objectId);
  if(!record)throw new DomainError('平台记录写入后无法读回。',503,'PLATFORM_RECORD_READBACK_FAILED');
  return {state:'committed',operationId:request.operationId,receipt:{kind:'putObject',entityId:receipt.entityId,revision:receipt.revision},model:previous.model,record,replayed:true};
 }
 private conflict(result:Conflict):DomainError {
  return result.code==='OPERATION_CONFLICT'
   ?new DomainError('同一操作标识已用于不同的写入内容。',409,result.code)
   :new DomainError('记录修订已变化，请重新读取后再提交。',409,result.code);
 }
 async write(identity:Identity,typeId:string,input:unknown):Promise<PlatformRecordWriteResult>{
  const request=platformRecordWriteInput(input,typeId);
  return this.run(identity,async(lease,store,kernel)=>{
   // Authorize before probing the operation marker: an unauthorized caller must not be able to
   // distinguish an existing operation id from an unknown one.
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:write',resourceId:request.objectId});
   const prior=await store.transaction(lease.workspaceId,false,tx=>tx.getOperation(request.operationId));
   if(prior)return this.replay(lease,store,kernel,typeId,request,prior);
   const active=await this.resolveActiveModel(store,lease,typeId);
   const object:ObjectInput={objectId:request.objectId,model:active.model,typeId,values:request.values};
   try{validateObject(object,active.definition);}catch(error){kernelError(error);}
   const result=await kernel.execute(lease,{workspaceId:lease.workspaceId,operationId:request.operationId,expectedRevision:request.expectedRevision,kind:'putObject',payload:object});
   if(result.state==='unknown')throw new DomainError('平台记录写入结果未知，请用同一操作标识重试或读回核对。',503,'PLATFORM_RECORD_COMMIT_UNKNOWN');
   if(result.state==='conflict')throw this.conflict(result);
   if(result.state==='rejected')throw rejected(result.code);
   const record=await this.readRecord(lease,kernel,typeId,request.objectId);
   if(!record)throw new DomainError('平台记录写入后无法读回。',503,'PLATFORM_RECORD_READBACK_FAILED');
   return {state:'committed',operationId:request.operationId,receipt:{kind:'putObject',entityId:result.receipt.entityId,revision:result.receipt.revision},model:active.model,record,replayed:false};
  });
 }
 async read(identity:Identity,typeId:string,objectId:string):Promise<PlatformRecord>{
  if(!publicId(typeId)||!publicId(objectId))invalid('平台记录标识无效。');
  return this.run(identity,async(lease,_store,kernel)=>{
   const record=await this.readRecord(lease,kernel,typeId,objectId);
   if(!record)throw new DomainError('平台记录不存在或当前身份不可读取。',404,'PLATFORM_RECORD_NOT_FOUND');
   return record;
  });
 }
 async history(identity:Identity,typeId:string,objectId:string,limit:number):Promise<PlatformRecordHistory>{
  if(!publicId(typeId)||!publicId(objectId))invalid('平台记录标识无效。');
  if(!Number.isSafeInteger(limit)||limit<1||limit>20)invalid('历史读取条数必须在 1 到 20 之间。');
  return this.run(identity,async(lease,store,kernel)=>{
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:read',resourceId:objectId});
   const current=await this.readRecord(lease,kernel,typeId,objectId);
   if(!current)throw new DomainError('平台记录不存在或当前身份不可读取。',404,'PLATFORM_RECORD_NOT_FOUND');
   const ids=await store.transaction(lease.workspaceId,false,async tx=>{
    if(!tx.objectRevisionIds)throw new KernelError('HISTORY_UNAVAILABLE','History browsing unavailable');
    return tx.objectRevisionIds(objectId,limit);
   });
   if(!ids.length)throw new DomainError('平台记录没有可读取的历史修订。',404,'PLATFORM_RECORD_NOT_FOUND');
   const revisions:PlatformRecordRevision[]=[];
   for(const revision of ids){
    const value=await kernel.readObject(lease,{workspaceId:lease.workspaceId,objectId,revision});
    if(!value)throw new DomainError('历史修订不可读或已缺失。',503,'HISTORY_UNAVAILABLE');
    revisions.push({revision:value.revision,typeId:value.typeId,model:value.model,values:value.values,...(value.source?{source:value.source}:{})});
   }
   return {objectId,typeId,limit,truncated:ids.length===limit,revisions};
  });
 }
 /**
  * The kernel command set has no delete verb. Faking a delete by rewriting the store would create an
  * unaudited second write authority, so this round refuses explicitly. Extending `Command` needs an
  * ADR because removal semantics (tombstone, relation handling, history retention) are a design
  * decision, not an adapter detail.
  */
 async remove(identity:Identity,typeId:string,objectId:string):Promise<never>{
  if(!publicId(typeId)||!publicId(objectId))invalid('平台记录标识无效。');
  return this.run(identity,async lease=>{
   await lease.authorizer({workspaceId:lease.workspaceId,principalId:lease.principalId,action:'object:write',resourceId:objectId});
   throw new DomainError('语义内核尚无删除命令，本轮不支持删除平台记录；需先扩展内核命令并补充 ADR。',501,'PLATFORM_RECORD_DELETE_UNSUPPORTED');
  });
 }
 close(){return this.authority.close();}
}
