import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {OntologyModel} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {ProjectionError,workbenchModelFromDefinition} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts';
import {DomainError} from '../ontology/domain.ts';
import type {KernelStore,ModelDefinition,ModelRecord,ModelRef} from './contracts.ts';
import {Neo4jKernelStore} from './neo4j/store.ts';
import {PlatformAuthority,type AuthorizationLease} from './platform-authority.ts';

export type Identity = PersistedCurrentSessionEvidence|undefined;
type Store = KernelStore&{initialize():Promise<void>};

/** One authorized read of the workspace's active published model, restored to the workbench shape. */
export interface ActiveWorkbenchModel {
 model:OntologyModel;
 modelRef:ModelRef;
 revision:number;
 updatedAt?:string;
}

export interface ActiveModelReader {
 readActiveWorkbenchModel(identity:Identity,modelId:string):Promise<ActiveWorkbenchModel>;
 /**
  * Read one immutable published model version by version string. This exists only so a legacy
  * whole-model application pin can be reconciled against the model version the app was published
  * with; it is not a second read authority for current definitions.
  */
 readWorkbenchModel?(identity:Identity,modelId:string,version:string):Promise<ActiveWorkbenchModel>;
 close?():Promise<void>;
}

/** Snapshot metadata the projection carries next to the verbatim workbench model. */
function snapshotUpdatedAt(definition:ModelDefinition):string|undefined {
 const sections=definition.sections;
 if(!sections||typeof sections!=='object')return;
 const meta=(sections as Record<string,unknown>).snapshot;
 if(!meta||typeof meta!=='object'||Array.isArray(meta))return;
 const updatedAt=(meta as Record<string,unknown>).updatedAt;
 return typeof updatedAt==='string'&&Number.isFinite(Date.parse(updatedAt))?updatedAt:undefined;
}

/**
 * Kernel-side read model for consumers that must follow the published active model.
 *
 * This is the backend counterpart of the browser's `createHttpOntologyKernelService`: it reads the
 * kernel active pointer, the immutable published revision it names, verifies the digest binding and
 * restores the lossless workbench model from `sections.source`. It never falls back to the frozen
 * PostgreSQL snapshot — that copy stopped being authoritative at I1c, so serving it would create a
 * second read authority (D9 keeps the legacy route only as a transitional, separate adapter).
 */
export class OntologyModelReader implements ActiveModelReader {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;
 private initialized?:Promise<Store>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>Store=config=>new Neo4jKernelStore(config)){this.authority=authority??new PlatformAuthority(config);}
 private ready():Promise<Store> {
  const kernel=this.config.ontologyKernel;
  if(!kernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
  if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(kernel);await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}
  return this.initialized;
 }
 private async published(lane:AuthorizationLease,modelId:string):Promise<{active:ModelRef;record:ModelRecord}> {
  await lane.authorizer({workspaceId:lane.workspaceId,principalId:lane.principalId,action:'model:read',resourceId:modelId});
  const store=await this.ready();
  return store.transaction(lane.workspaceId,false,async tx=>{
   const active=await tx.getActiveModel(modelId);
   if(!active)throw new DomainError('该模型尚未发布 active 版本。',404,'MODEL_NOT_ACTIVE');
   const record=await tx.getModel({modelId:active.modelId,version:active.version});
   if(!record)throw new DomainError('active 模型版本不可读取。',404,'MODEL_NOT_FOUND');
   if(record.status!=='published')throw new DomainError('active 模型版本不是已发布状态。',409,'MODEL_NOT_PUBLISHED');
   if(record.digest!==active.digest)throw new DomainError('active 模型摘要与已发布修订不一致，请重新核对。',409,'MODEL_ACTIVE_MISMATCH');
   // `getModel` returns the immutable revision the active pointer names, so revision and digest stay
   // one consistent pair even if a publish commits while this read is in flight.
   return {active,record};
  });
 }
 async readActiveWorkbenchModel(identity:Identity,modelId:string):Promise<ActiveWorkbenchModel> {
  if(typeof modelId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(modelId))throw new DomainError('模型标识无效。',422,'INVALID_MODEL_ID');
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
  return this.authority.withLease(identity,async lane=>{
   const {active,record}=await this.published(lane,modelId);
   let model:OntologyModel;
   try{model=workbenchModelFromDefinition(record.definition);}
   catch(error){if(error instanceof ProjectionError)throw new DomainError('已发布模型定义无法还原为本体工作模型。',503,'MODEL_DEFINITION_INVALID');throw error;}
   lane.assertUnexpired();
   const updatedAt=snapshotUpdatedAt(record.definition);
   return {model,modelRef:{modelId:active.modelId,version:active.version,digest:active.digest},revision:record.revision,...(updatedAt===undefined?{}:{updatedAt})};
  });
 }
 /**
  * Immutable-version read used only to verify a version-1 (whole-model) application pin. The caller
  * proves the app pin equals the whole-model digest of this record before trusting its scope digest,
  * so a version-2 pin can never be mistaken for a legacy one.
  */
 async readWorkbenchModel(identity:Identity,modelId:string,version:string):Promise<ActiveWorkbenchModel> {
  if(typeof modelId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(modelId))throw new DomainError('模型标识无效。',422,'INVALID_MODEL_ID');
  if(typeof version!=='string'||version.length>160||!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(version))throw new DomainError('模型版本无效。',422,'INVALID_MODEL_VERSION');
  if(!this.config.ontologyKernel)throw new DomainError('语义存储尚未配置。',503,'SEMANTIC_UNCONFIGURED');
  return this.authority.withLease(identity,async lane=>{
   await lane.authorizer({workspaceId:lane.workspaceId,principalId:lane.principalId,action:'model:read',resourceId:modelId});
   const store=await this.ready();
   const record=await store.transaction(lane.workspaceId,false,async tx=>{
    const found=await tx.getModel({modelId,version});
    if(!found)throw new DomainError('指定的模型版本不可读取。',404,'MODEL_NOT_FOUND');
    if(found.status!=='published')throw new DomainError('指定的模型版本不是已发布状态。',409,'MODEL_NOT_PUBLISHED');
    return found;
   });
   let model:OntologyModel;
   try{model=workbenchModelFromDefinition(record.definition);}
   catch(error){if(error instanceof ProjectionError)throw new DomainError('已发布模型定义无法还原为本体工作模型。',503,'MODEL_DEFINITION_INVALID');throw error;}
   lane.assertUnexpired();
   const updatedAt=snapshotUpdatedAt(record.definition);
   return {model,modelRef:{modelId,version,digest:record.digest},revision:record.revision,...(updatedAt===undefined?{}:{updatedAt})};
  });
 }
 close(){return this.authority.close();}
}

/** Convenience factory so a consumer can hold one reader without widening its constructor surface. */
export function createActiveModelReader(config:RuntimeConfig,reader?:ActiveModelReader):ActiveModelReader {
 return reader??new OntologyModelReader(config);
}
