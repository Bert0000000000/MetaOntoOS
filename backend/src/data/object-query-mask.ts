import {DomainError} from '../ontology/domain.ts';

export interface MaskableObjectQuery{
 filters?:Array<{propertyId:string}>;
 aggregates?:Array<{propertyId:string}>;
}
export interface MaskableObjectQueryResult{
 fields:Array<{id:string;name?:string}>;
 rows:Array<{values:Record<string,unknown>;rawValues:Record<string,string>;missingFields?:string[]}>;
 sums:Record<string,string>;
 aggregates:Record<string,string>;
 /** Authoritative mask signal: projection-scope field ids, never raw authorization tokens. */
 hiddenFields?:string[];
}

/**
 * Normalize the data permission's hidden tokens to the field ids of the projection being read.
 * A role may hide an object property by id and a data column by display name; only the ids that
 * actually exist in this release projection belong in the object-query response signal.
 */
export function projectionHiddenFields(
 fields:readonly {id:string;name?:string}[],
 hiddenFields:readonly string[],
):string[]{
 const byToken=new Map<string,string>();
 for(const field of fields){byToken.set(field.id,field.id);if(field.name)byToken.set(field.name,field.id);}
 return [...new Set(hiddenFields.map(token=>byToken.get(token)).filter((id):id is string=>Boolean(id)))].sort();
}

/**
 * A viewer may read the release data plane, but only through field masking. A filter or aggregate
 * on a hidden field would disclose its value by comparison, so those requests are refused rather
 * than silently evaluated on data the caller cannot see.
 */
export function assertObjectQueryVisible(query:MaskableObjectQuery,hiddenFields:readonly string[]):void{
 const hidden=new Set(hiddenFields);
 if(!hidden.size)return;
 for(const filter of query.filters??[])if(hidden.has(filter.propertyId))throw new DomainError('筛选条件包含当前身份不可见字段。',403,'QUERY_FIELD_FORBIDDEN');
 for(const aggregate of query.aggregates??[])if(hidden.has(aggregate.propertyId))throw new DomainError('聚合字段包含当前身份不可见字段。',403,'QUERY_FIELD_FORBIDDEN');
}

/** Remove hidden fields from the projected page: columns, values, raw values, sums and aggregates. */
export function maskObjectQueryResult<T extends MaskableObjectQueryResult>(result:T,hiddenFields:readonly string[]):T&{hiddenFields:string[]}{
 const hidden=new Set(hiddenFields);
 if(!hidden.size)return {...result,hiddenFields:[]};
 const masked=structuredClone(result) as T&{hiddenFields:string[]};
 masked.fields=masked.fields.filter(field=>!hidden.has(field.id));
 for(const row of masked.rows){
  for(const id of hidden){delete row.values?.[id];delete row.rawValues?.[id];}
  if(row.missingFields)row.missingFields=row.missingFields.filter(id=>!hidden.has(id));
 }
 for(const id of hidden){
  delete masked.sums?.[id];
  for(const key of Object.keys(masked.aggregates??{}))if(key.endsWith(`:${id}`))delete masked.aggregates[key];
 }
 // The mask signal must come from the authorization decision, never from a frontend set difference.
 masked.hiddenFields=[...hidden].sort();
 return masked;
}
