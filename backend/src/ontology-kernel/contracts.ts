export type ModelKey = {modelId:string;version:string};
export type ModelRef = ModelKey & {digest:string};
export type PropertyKind = 'string'|'number'|'boolean'|'date'|'enum'|'reference';
export type PropertyDefinition = {id:string;kind:PropertyKind;required:boolean;name?:string;key?:string;origin?:string;description?:string;primaryKey?:boolean;enumValues?:string[];targetObjectId?:string};
export type ObjectType = {id:string;properties:PropertyDefinition[];name?:string;key?:string;parentId?:string;description?:string};
export type RoleDefinition = {id:string;objectTypeIds:string[];min:number;max:number;maxRelationsPerObject?:number};
export type RelationType = {id:string;roles:RoleDefinition[];properties?:PropertyDefinition[];name?:string;from?:string;to?:string;cardinality?:string;direction?:string;condition?:string;description?:string};
/**
 * Typed contracts for the model partitions the graph core does not model as nodes.
 * They are validated before a draft or a publication reaches the authority, so an action, flow
 * or binding that names a missing type, property, source or step is refused instead of stored
 * as an unusable definition.
 */
export type ActionParameter = {id?:string;key?:string;name:string;type:PropertyKind;required:boolean;propertyId?:string;description?:string};
export type ActionDefinition = {id:string;objectId:string;goal?:string;precondition?:string;expectedResult?:string;failureMeaning?:string;confirmation?:string;compensation?:string;parameters?:ActionParameter[];provider?:string;providerId?:string};
export type FlowStep = {id:string;kind:'start'|'condition'|'action'|'end';nextIds?:string[];actionId?:string;name?:string;propertyId?:string;propertyIds?:string[]};
export type FlowDefinition = {id:string;objectId:string;steps:FlowStep[]};
export type BindingMapping = {propertyId:string;sourceField:string};
export type BindingDefinition = {id:string;objectId:string;sourceId:string;sourceEntity:string;sourceKey?:string;mappings?:BindingMapping[]};
export type RuleDefinition = {id:string;objectId:string;propertyIds?:string[]};
export type IdentityRuleDefinition = {id:string;objectId:string;keys?:string[]};
export type ValueRuleDefinition = {id:string;objectId:string;propertyId:string;authoritativeSourceId?:string};
export type MeasureDefinition = {id:string;objectId:string;propertyId?:string;aggregation:'sum'|'avg'|'count'|'min'|'max';name?:string;description?:string};
/** `sections` carries the partitions the typed core does not model (actions, flows, bindings, rules). */
export type ModelDefinition = ModelKey & {objectTypes:ObjectType[];relationTypes:RelationType[];sections?:Record<string,unknown>};
export type ModelRecord = {definition:ModelDefinition;revision:number;status:'draft'|'published';digest:string};
/** `modelId` scopes the version directory to one object type (versions of that type only). */
export type ModelDirectoryQuery = {page?:number;pageSize?:number;dataRevision?:string;modelId?:string};
/**
 * One directory entry. ADR 0024: a model is an object type, and the kernel keeps one active
 * pointer per `modelId` (the type's latest published version). Several entries can therefore be
 * active at once; there is no workspace-wide current model.
 *
 * - `active` / `activeInModel`: this exact revision is the published record the kernel's
 *   `modelId`-scoped active pointer names. Both fields carry the same fact; `active` is the
 *   original field name kept for older consumers.
 */
export type ModelDirectoryItem = ModelRef & {
  revision:number;status:ModelRecord['status'];active:boolean;activeInModel:boolean;
  /**
   * ADR 0024 directory projection: the object type the model declares, when it declares one.
   * `objectTypeId` is the type the model is named after; `objectTypeName` is absent when the
   * definition carries no label. Both are additive, so a directory consumer that predates them
   * keeps reading the entry unchanged.
   */
  objectTypeId?:string;objectTypeName?:string;
};
export type ModelDirectory = {engine:'neo4j';dataRevision:string;authorizationRevision:string;items:ModelDirectoryItem[];pagination:{page:number;pageSize:number;total:number;totalPages:number}};
/** Every active published object type, read at one pinned data revision for the home overview. */
export type ActiveModelOverviewItem = {model:ModelRef;revision:number;definition:ModelDefinition};
export type ActiveModelOverview = {engine:'neo4j';dataRevision:string;authorizationRevision:string;models:ActiveModelOverviewItem[]};
export type ModelCheck = {model:ModelRef;revision:number;status:ModelRecord['status'];valid:boolean;issues:Array<{code:string}>};
/**
 * Phase 3 recognition adoption (D7): a candidate decision is a model-change request, not a
 * publication. `adopt` adds/links the candidate into the internal model-change channel; `skip`
 * records the review outcome without changing the model. `mode` only applies to `adopt`.
 */
/** One explicit candidate-property → target-property mapping for an existing-object link. */
export type AdoptionPropertyMapping={candidatePropertyId:string;targetPropertyId:string;sourceField:string};
/** Reviewed file/sheet/field plan for linking a candidate to an object that already exists. */
export type AdoptionLinkSource={fileId:string;sheet:string;sourceKey:string;mappings:AdoptionPropertyMapping[]};
export type AdoptionCandidateDecision={candidateId:string;decision:'adopt'|'skip';mode?:'create'|'link-existing';targetObjectId?:string;sources?:AdoptionLinkSource[]};
export type AdoptRecognitionCandidatesPayload={modelId:string;taskId:string;expectedModelRevision:number;candidates:AdoptionCandidateDecision[]};
/**
 * Applies an adoption to the internal model-change channel (PG outbox → kernel saveModel draft on
 * an `auto-*` version). It never publishes: publication stays an explicit `publishModel` command.
 * The executor owns the cross-store idempotency key (the operationId) because the outbox lives in
 * PostgreSQL while the kernel store is a separate transaction.
 */
export interface RecognitionAdoptionExecutor {
  adopt(input:{workspaceId:string;principalId:string;operationId:string;payload:AdoptRecognitionCandidatesPayload}):Promise<{receipt:Receipt}>;
}
export type ObjectInput = {objectId:string;model:ModelRef;typeId:string;values:Record<string,string|number|boolean>};
export type SourceRef={kind:'http-snapshot';datasetId:string;sourceId:string;runId:string;row:number;keyDigest:string;inputDigest:string;mappingRunId:string;batchId?:string;planDigest:string}|{kind:'file-asset';datasetId:string;assetId:string;row:number;keyDigest:string;inputDigest:string;mappingRunId:string;batchId?:string;planDigest:string};
export type ObjectRecord = ObjectInput & {revision:number;source?:SourceRef};
export type RelationValue = string|number|boolean;
export type RelationInput = {relationId:string;model:ModelRef;typeId:string;participants:Array<{roleId:string;objectId:string}>;values?:Record<string,RelationValue>;authority:{kind:'platform'}};
export type RelationRecord = Omit<RelationInput,'participants'> & {revision:number;participants:Array<{roleId:string;objectId:string;objectRevision:number}>};
/** Explicit ownership for a relation write; participant type ids keep equal bare ids unambiguous. */
export type RelationScope = {ownerTypeId:string;participantTypeIds?:string[]};
/** One object-level formal release. The snapshot is the object draft projection captured by the workbench. */
export type ObjectRelease = {
  objectId:string;objectName?:string;objectKey?:string;version:string;note?:string;scope?:string;
  publication:'formal';simulated:false;publishedAt:string;publishedBy:string;
  snapshotVersion:string;snapshotRevision:number;snapshotDigest:string;
  snapshot:Record<string,unknown>;
};
export type PublishObjectReleasePayload = {
  modelId:string;objectId:string;version:string;
  source:{modelId:string;version:string;revision:number};
  release:{objectId:string;objectName?:string;objectKey?:string;version:string;note?:string;scope?:string;publication?:'formal';snapshot:Record<string,unknown>};
};
export type Command = {workspaceId:string;operationId:string;expectedRevision:number} & (
  | {kind:'saveModel';payload:ModelDefinition}|{kind:'publishModel';payload:ModelKey}
  | {kind:'activateModel';payload:ModelKey}
  | {kind:'adoptRecognitionCandidates';payload:AdoptRecognitionCandidatesPayload}
  | {kind:'putObject';payload:ObjectInput}|{kind:'putRelation';payload:RelationInput}
  | {kind:'publishObjectRelease';payload:PublishObjectReleasePayload});
export type Receipt = {kind:Command['kind']|'materializeObjects';entityId:string;revision:number};
export type CommandResult = {state:'committed';operationId:string;receipt:Receipt;already?:true}
  |{state:'rejected';operationId:string;code:string}|{state:'conflict';operationId:string;code:string;actualRevision?:number}
  |{state:'unknown';operationId:string;reconciliationRequired:true};
export type OperationRecord = {operationId:string;principalId:string;digest:string;result:Extract<CommandResult,{state:'committed'}>};
export type Actor = {principalId:string};
export type AuthorizationRequest = Actor & {workspaceId:string;action:'model:read'|'model:write'|'model:publish'|'object:read'|'object:write'|'relation:read'|'relation:write'|'operation:read';resourceId?:string;field?:string};
export type Authorizer = (request:AuthorizationRequest)=>Promise<{revision:string}>;
export class KernelError extends Error {
  constructor(public readonly code:string,message:string,public readonly actualRevision?:number){super(message);this.name='KernelError';}
}
export class StoreOutcomeUnknown extends Error {constructor(){super('Commit outcome requires reconciliation');this.name='StoreOutcomeUnknown';}}
export interface KernelTransaction {
  getModel(key:ModelKey,revision?:number):Promise<ModelRecord|null>;
  /** Whether the exact (model, version, revision) record exists, without loading its definition. */
  hasModelRevision?(key:ModelKey,revision:number):Promise<boolean>;
  saveModel(record:ModelRecord):Promise<void>;
  getActiveModel(modelId:string):Promise<ModelRef|null>;
  /** Optional batched form for read-only catalog screens; avoids one database round trip per model. */
  listActiveModels?():Promise<ModelRef[]>;
  setActiveModel(ref:ModelRef):Promise<void>;
  getObjects?(objectIds:string[],typeId?:string):Promise<ObjectRecord[]>;
  appendObjects?(records:ObjectRecord[]):Promise<void>;
  getObject(objectId:string,revision?:number,typeId?:string):Promise<ObjectRecord|null>;
  /** Every type-local object sharing a bare id; used only to resolve a typed relation participant. */
  getObjectCandidates?(objectId:string):Promise<ObjectRecord[]>;
  /**
   * Optional history browse used by platform record maintenance. Returns revision numbers newest
   * first, bounded by the caller (≤50). Adapters that cannot browse history omit it; the service
   * then reports HISTORY_UNAVAILABLE instead of inventing versions.
   */
  objectRevisionIds?(objectId:string,limit:number,typeId?:string):Promise<number[]>;
  appendObject(record:ObjectRecord):Promise<void>;
  getRelation(relationId:string,revision?:number,ownerTypeId?:string):Promise<RelationRecord|null>;
  appendRelation(record:RelationRecord,scope?:RelationScope):Promise<void>;
  /** Optional batched form used by source import; adapters may fall back to appendRelation. */
  appendRelations?(records:RelationRecord[],scopes?:RelationScope[]):Promise<void>;
  listRelations(ownerTypeId?:string):Promise<RelationRecord[]>;
  getOperation(operationId:string):Promise<OperationRecord|null>;
  saveOperation(record:OperationRecord):Promise<void>;
  /** Optional browse capability; older kernel-only adapters need not implement it. */
  getDataRevision?():Promise<string>;
 listModels?(query:{offset:number;limit:number;modelId?:string}):Promise<{items:ModelRecord[];total:number}>;
  /** ADR 0024: internal `auto-*` drafts of one model, without scanning the whole catalog. */
  listInternalDrafts?(modelId:string):Promise<string[]>;
  listPublishedModels?():Promise<ModelRecord[]>;
  /**
   * ADR 0024: a type-model lists every instance of the type, regardless of the type version the
   * row was written under. `allVersions` is only set by the page reader for type-models; the
   * legacy library model keeps its version-scoped listing.
   */
  listEntityIds?(kind:'objects'|'relations',query:ModelKey&{typeId?:string;allVersions?:boolean;offset:number;limit:number}):Promise<{ids:string[];total:number}>;
}
export interface KernelStore {transaction<T>(workspaceId:string,write:boolean,callback:(tx:KernelTransaction)=>Promise<T>):Promise<T>}
