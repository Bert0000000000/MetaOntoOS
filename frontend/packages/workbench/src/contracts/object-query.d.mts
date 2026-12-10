import type {OntologyProperty} from './ontology.ts';
export interface ObjectFilter {propertyId:string;op:'eq'|'gt'|'gte'|'lt'|'lte';value:string|number|boolean}
export interface ObjectAggregate {propertyId:string;op:'sum'|'avg'|'count'|'min'|'max'}
export interface ObjectQuery {objectId:string;mode:'draft'|'published';version?:string;filters?:ObjectFilter[];page?:number;pageSize?:number;aggregates?:ObjectAggregate[]}
export type ValidatedObjectQuery=ObjectQuery&{filters:ObjectFilter[];aggregates:ObjectAggregate[];page:number;pageSize:number};
export interface ObjectQueryRow {
 state?:import('./object-state.ts').ObjectStateEvidence;
 /** Platform numeric state is a lexical decimal string; rawValues is the exact comparison source. */
 recordId:string;canonicalRowId:string;values:Record<string,unknown>;rawValues:Record<string,string>;
 identityStatus:'present'|'missing';missingFields:string[];updatedAt?:string;
 provenance:{dataSetId?:string;sha256?:string;sheet:string;originalRow?:number;bindingIds:string[];sourceId:string};
}
export interface ObjectQueryResult {
 objectId:string;mode:'draft'|'published';modelVersion:string|null;revision:number;readAt:string;complete:true;
 page:number;pageSize:number;totalRows:number;matchingCount:number;rows:ObjectQueryRow[];sums:Record<string,string>;aggregates:Record<string,string>;
 fields:Pick<OntologyProperty,'id'|'key'|'name'|'type'|'origin'>[];
 /** Projection-scope field IDs removed from this result, deduplicated and sorted; never raw authorization tokens or display names. */
 hiddenFields?:string[];
 evidence:{scannedRows:number;totalRows:number;complete:true;duplicateRecordIds:string[];missingIdentityRows:number;
  sources:{key:string;bindingIds:string[];sourceId:string;sourceEntity:string;kind:'file'|'inline';dataSetId?:string;sha256?:string;scope:string}[]};
 limits:typeof OBJECT_QUERY_LIMITS;
}
/**
 * The business-object surface reads one object release at a time. The data
 * version is the page-level release version; rows intentionally carry no
 * `model` field (their source model would otherwise be mistaken for the
 * page's release and trigger a false contract rejection).
 */
export interface ReleaseObjectPage {
 typeId:string;typeName:string;releaseVersion:string;activeModelVersion:string;snapshotRevision:number;
 page:number;pageSize:number;matchingCount:number;totalRows:number;
 rows:ObjectQueryRow[];fields:ObjectQueryResult['fields'];evidence:ObjectQueryResult['evidence'];limits:ObjectQueryResult['limits'];
 /** Same projection-scoped IDs as ObjectQueryResult.hiddenFields. */
 hiddenFields?:string[];
}
export const OBJECT_QUERY_LIMITS:Readonly<{maxFilters:10;maxAggregates:10;maxRows:50000;maxPageSize:100;requestBytes:16384;responseBytes:number;decimalDigits:100;decimalScale:100;decimalExponent:100;sumDigits:110}>;
export const objectQueryParameters:Readonly<Record<string,unknown>>;
export function validateObjectQueryShape(input:unknown):ValidatedObjectQuery;
export function validateObjectQueryEnvelope(input:unknown):ObjectQuery;
