import type {SemanticModelRef} from './semantic-data.js';
export type MappingValueConversion='string'|'number'|'boolean'|'date'|'enum'|'reference';
/** Optional, additive transforms. A plan without them keeps its previous meaning. */
export type MappingFieldTransform={
  /** Used when the source column is empty or missing; must match the property kind. */
  defaultValue?:string|number|boolean;
  /** Controlled value table applied after the base conversion; `from` is unique. */
  lookup?:{from:string;to:string}[];
  /** Number-only explicit scale; `from`/`to` are audit labels, not a unit registry. */
  unitScale?:{factor:number;offset?:number;from?:string;to?:string};
};
export type MappingField=MappingFieldTransform&{propertyId:string;columnId:string;conversion:MappingValueConversion};
export type MappingRelationValue=MappingFieldTransform&{propertyId:string;columnId:string;conversion:MappingValueConversion};
export type MappingRelationBinding={relationId:string;foreignKeyColumnId:string;targetTypeId:string;targetIdentityColumnId:string;values?:MappingRelationValue[]};
/** Exactly one of identityColumnId (legacy single column) or identityColumnIds (ordered 1–8 columns). */
export type MappingPlan={datasetId:string;sourceRunId:string;model:SemanticModelRef;typeId:string;identityColumnId?:string;identityColumnIds?:string[];fields:MappingField[];ruleIds?:string[];relations?:MappingRelationBinding[];assetId?:string;assetRevision?:number};
export type MappingIssue={row:number;code:string;field?:string;message:string;objectId?:string};
export type MappingOutcome={state:'committed';operationId:string;receipt:{kind:'materializeObjects';entityId:string;revision:1}}|{state:'rejected';operationId:string;code:string}|{state:'conflict';operationId:string;code:string;actualRevision?:number}|{state:'unknown';operationId:string;reconciliationRequired:true};
export type MappingStatus='blocked'|'ready'|'committed'|'rejected'|'conflict'|'unknown'|'not_committed';
export type MappingSource={sourceId:string;datasetRevision:number;sourceRevision:number;rowCount:number;inputDigest:string}|{assetId:string;assetRevision:number;rowCount:number;inputDigest:string};
export type MappingRun={id:string;revision:number;createdAt:string;updatedAt:string;canAct:boolean;plan:MappingPlan;source:MappingSource;graphRevision:string;status:MappingStatus;summary:{totalRows:number;validRows:number;issueCount:number;createCount:number;updateCount:number};issues:MappingIssue[];issuesTruncated:boolean;comparison:{previousRunId:string;resolved:number;remaining:number;unmatched:number}|null;operationId:string;outcome:MappingOutcome|null};
export type MappingContextSource={datasetId:string;datasetName:string;sourceName:string;runId:string;rowCount:number;columns:{id:string;name:string}[];kind?:'http'|'asset';assetId?:string;assetRevision?:number};
export type MappingContextRelationType={id:string;name?:string;from?:string;to?:string;properties?:{id:string;kind:MappingValueConversion;required:boolean}[];roles:{id:string;objectTypeIds:string[];min:number;max:number}[]};
export type MappingContextRule={id:string;name:string;kind:'identity'|'value'|'business';objectId:string;executable:boolean;requiresSourceIdentity?:boolean;reason?:string};
export type MappingContext={canManage:boolean;sources:MappingContextSource[];targets:{model:SemanticModelRef;objectTypes:{id:string;properties:{id:string;kind:'string'|'number'|'boolean'|'date'|'enum'|'reference';required:boolean}[]}[];relationTypes?:MappingContextRelationType[];rules?:MappingContextRule[]}[]};
export interface MappingCoverage {assetId:string;typeId:string;status:MappingStatus;issueCount:number;updatedAt:string}
export interface DataMappingService {
 context(signal?:AbortSignal):Promise<MappingContext>;
 runs(query?:{page?:number;pageSize?:number;datasetId?:string;assetId?:string;status?:MappingStatus},signal?:AbortSignal):Promise<{items:MappingRun[];page:number;pageSize:number;total:number}>;
 coverage(assetIds:string[],signal?:AbortSignal):Promise<{items:MappingCoverage[]}>;
 check(input:{requestId:string;plan:MappingPlan;previousRunId?:string},signal?:AbortSignal):Promise<MappingRun>;
 run(id:string,signal?:AbortSignal):Promise<MappingRun>;
 apply(id:string,input:{revision:number},signal?:AbortSignal):Promise<MappingOutcome>;
 reconcile(id:string,input:{revision:number},signal?:AbortSignal):Promise<MappingOutcome>;
}
