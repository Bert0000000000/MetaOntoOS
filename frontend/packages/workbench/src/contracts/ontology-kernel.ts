/** Public model authoring DTOs. The browser never supplies account or workspace authority. */
export type ModelKey={modelId:string;version:string};
export type ModelRef=ModelKey&{digest:string};
export type PropertyKind='string'|'number'|'boolean'|'date'|'enum'|'reference';
export type PropertyDefinition={id:string;kind:PropertyKind;required:boolean;name?:string;key?:string;origin?:string;description?:string};
export type ObjectType={id:string;properties:PropertyDefinition[];name?:string;key?:string;parentId?:string;description?:string};
export type RoleDefinition={id:string;objectTypeIds:string[];min:number;max:number;maxRelationsPerObject?:number};
export type RelationType={id:string;roles:RoleDefinition[];properties?:PropertyDefinition[];name?:string;from?:string;to?:string;cardinality?:string;direction?:string;condition?:string;description?:string};
export type ModelDefinition=ModelKey&{objectTypes:ObjectType[];relationTypes:RelationType[];sections?:Record<string,unknown>};
export type ModelRecord={definition:ModelDefinition;revision:number;status:'draft'|'published';digest:string};
export type ModelDirectoryQuery={page?:number;pageSize?:number;dataRevision?:string;modelId?:string};
/**
 * One directory entry. `active` is the kernel's per-`modelId` active pointer. `workspaceActive`
 * is optional so an older backend remains readable; when present it marks exactly one entry as the
 * bound workspace's current model, and `workspaceActive === true` implies `active === true`.
 */
/**
 * ADR 0024: a model is an object type, so an entry may name the type its definition declares.
 * `objectTypeId`/`objectTypeName` are optional and additive: an older backend omits both, and a
 * consumer that predates them keeps reading the entry unchanged.
 */
export type ModelDirectoryItem=ModelRef&{revision:number;status:ModelRecord['status'];active:boolean;activeInModel?:boolean;workspaceActive?:boolean;objectTypeId?:string;objectTypeName?:string};
export type ModelDirectory={engine:'neo4j';dataRevision:string;authorizationRevision:string;items:ModelDirectoryItem[];pagination:{page:number;pageSize:number;total:number;totalPages:number}};
/** One active published model definition at a pinned revision; used by the library directory summary. */
export type ActiveModelOverviewItem={model:ModelRef;revision:number;definition:ModelDefinition};
export type ActiveModelOverview={engine:'neo4j';dataRevision:string;authorizationRevision:string;models:ActiveModelOverviewItem[]};
export type ModelCheck={model:ModelRef;revision:number;status:ModelRecord['status'];valid:boolean;issues:Array<{code:string}>};
/** Recognition candidate decisions are model-change requests; publication stays a separate command. */
export type AdoptionPropertyMapping={candidatePropertyId:string;targetPropertyId:string;sourceField:string};
/** Reviewed file/sheet/field plan for linking an object candidate onto an existing object. */
export type AdoptionLinkSource={fileId:string;sheet:string;sourceKey:string;mappings:AdoptionPropertyMapping[]};
export type AdoptionCandidateDecision={candidateId:string;decision:'adopt'|'skip';mode?:'create'|'link-existing';targetObjectId?:string;sources?:AdoptionLinkSource[]};
export type AdoptRecognitionCandidatesPayload={modelId:string;taskId:string;expectedModelRevision:number;candidates:AdoptionCandidateDecision[]};
/** A single object-level formal release on top of the active whole-model snapshot. */
export type PublishObjectReleasePayload={modelId:string;objectId:string;version:string;source:{modelId:string;version:string;revision:number};release:{objectId:string;objectName?:string;objectKey?:string;version:string;note?:string;scope?:string;publication?:'formal';snapshot:Record<string,unknown>}};
export type ModelCommand={operationId:string;expectedRevision:number}&({kind:'saveModel';payload:ModelDefinition}|{kind:'publishModel';payload:ModelKey}|{kind:'activateModel';payload:ModelKey}|{kind:'adoptRecognitionCandidates';payload:AdoptRecognitionCandidatesPayload}|{kind:'publishObjectRelease';payload:PublishObjectReleasePayload});
export type ModelReceipt={kind:ModelCommand['kind'];entityId:string;revision:number};
export type ModelCommandResult={state:'committed';operationId:string;receipt:ModelReceipt;already?:true}|{state:'rejected';operationId:string;code:string}|{state:'conflict';operationId:string;code:string;actualRevision?:number}|{state:'unknown';operationId:string;reconciliationRequired:true};
export type ModelOperation={operationId:string;principalId:string;digest:string;result:Extract<ModelCommandResult,{state:'committed'}>};
export interface OntologyKernelService {
 /** The workspace-bound published active model, exactly as the platform home/semantic APIs resolve it. */
 activeModel?(signal?:AbortSignal):Promise<ModelRecord|null>;
 /** Every active published object type at one pinned data revision, in one bounded read. */
 activeModelOverview?(signal?:AbortSignal):Promise<ActiveModelOverview>;
 models(query:ModelDirectoryQuery,signal?:AbortSignal):Promise<ModelDirectory>;
 model(modelId:string,version:string,revision?:number,signal?:AbortSignal):Promise<ModelRecord|null>;
 checkModel(modelId:string,version:string,expectedRevision:number,signal?:AbortSignal):Promise<ModelCheck>;
 command(command:ModelCommand,signal?:AbortSignal):Promise<ModelCommandResult>;
 operation(operationId:string,signal?:AbortSignal):Promise<ModelOperation|null>;
}
