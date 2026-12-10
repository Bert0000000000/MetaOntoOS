import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {ModelDefinition} from './contracts.ts';
import {OBJECT_STATE_LIMITS,validatePlatformValue,type PlatformValue} from '../../../frontend/packages/workbench/src/contracts/object-state.ts';
import {objectStateIdentityKey,type PlatformStateFingerprints} from '../data/object-state.ts';
import {latestFormalRelease,releaseLog,releaseStateSchema,type ReleaseStateSchema} from './platform-state-schema.ts';

/**
 * Hardened platform-state reader for the semantic instance plane.
 *
 * It is intentionally *not* used by the business-object page: that page reads the object release
 * data plane (`ObjectQuery`), which composes state inside the same authorized transaction. This
 * reader exists for consumers that still read kernel instances and ask for platform values, and it
 * enforces, in order:
 *
 * 1. identity + platform schema fingerprints produced by the same function as the writer;
 * 2. the release version the instances were materialized from (`object_version`);
 * 3. exact business identity keys from the caller's page rows (never a type-wide scan);
 * 4. field authorization (hidden fields never come back from the overlay);
 * 5. strict value validation and fail-closed skipping of damaged rows;
 * 6. a bounded key batch.
 */
export interface PlatformStateRow{
 businessIdentityKey:string;platformValues:Record<string,PlatformValue>;revision:number;updatedAt:string;
}
export interface PlatformStateReadInput{
 workspaceId:string;schema:ReleaseStateSchema;objectVersion:string;identityKeys:string[];
}
export interface PlatformStateReadResult{rows:Map<string,PlatformStateRow>;skipped:number}
interface StoredRow{
 business_identity_key:string;identity_schema_fingerprint:string;platform_schema_fingerprint:string;
 platform_values:unknown;revision:string|number;updated_at:Date|string;object_version:string;
}
const MAX_KEYS=1000;
const isRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);

export class PostgresPlatformStateReader{
 constructor(private readonly options:{maxKeys?:number}={}){}
 async read(tx:OntologyTransaction,input:PlatformStateReadInput):Promise<PlatformStateReadResult>{
  const schema=input.schema;
  const keys=[...new Set(input.identityKeys)];
  if(!keys.length)return {rows:new Map(),skipped:0};
  const limit=this.options.maxKeys??MAX_KEYS;
  if(keys.length>limit)throw Object.assign(new Error('平台状态读取超过明确上限。'),{status:422,code:'STATE_LIMIT'});
  if(Buffer.byteLength(schema.objectId,'utf8')>OBJECT_STATE_LIMITS.scopeBytes)throw Object.assign(new Error('对象标识超过 UTF-8 长度限制。'),{status:422,code:'STATE_IDENTITY_INVALID'});
  const list=sql.join(keys.map(key=>sql`${key}`),sql`, `);
  const rows=await tx.execute(sql`select business_identity_key,identity_schema_fingerprint,platform_schema_fingerprint,platform_values,revision,updated_at,object_version
   from metaontoos_data.object_state
   where workspace_id=${input.workspaceId} and object_id=${schema.objectId}
     and identity_schema_fingerprint=${schema.identitySchemaFingerprint}
     and platform_schema_fingerprint=${schema.platformSchemaFingerprint}
     and object_version=${input.objectVersion}
     and business_identity_key in (${list})
   order by business_identity_key,revision desc`) as unknown as StoredRow[];
  const result=new Map<string,PlatformStateRow>();
  let skipped=0;
  for(const row of rows){
   // The WHERE clause is the contract; re-check here so a fake/legacy executor cannot smuggle rows.
   if(row.identity_schema_fingerprint!==schema.identitySchemaFingerprint||row.platform_schema_fingerprint!==schema.platformSchemaFingerprint||row.object_version!==input.objectVersion){skipped++;continue;}
   if(result.has(row.business_identity_key))continue;
   if(!isRecord(row.platform_values)){skipped++;continue;}
   const values:Record<string,PlatformValue>={};
   let valid=true;
   for(const [id,value] of Object.entries(row.platform_values)){
    const property=schema.platform.find(field=>field.id===id);
    if(!property){skipped++;continue;} // unknown platform field: never surface it
    try{validatePlatformValue(property,value,schema.semantics as never);}
    catch{valid=false;break;}
    values[id]=value as PlatformValue;
   }
   if(!valid){skipped++;continue;}
   result.set(row.business_identity_key,{businessIdentityKey:row.business_identity_key,platformValues:values,revision:Number(row.revision),updatedAt:new Date(row.updated_at).toISOString()});
  }
  return {rows:result,skipped};
 }
 /** Visible platform values only; hidden fields are dropped here, not filtered later. */
 overlay(visibleFields:ReadonlySet<string>,row:PlatformStateRow|undefined):Record<string,PlatformValue>{
  if(!row)return {};
  return Object.fromEntries(Object.entries(row.platformValues).filter(([id])=>visibleFields.has(id)));
 }
}

/** Release schema for a pinned published version (explicit version wins over latest). */
export function releaseStateFor(model:ModelDefinition,objectId:string,version:string):ReleaseStateSchema|null{
 const releases=releaseLog(model).filter(release=>release.objectId===objectId&&String(release.version)===version&&release.deleted!==true);
 const release=releases.at(-1)??latestFormalRelease(model,objectId);
 return releaseStateSchema(release??null,objectId);
}

/**
 * Business identity key from kernel instance values.
 *
 * Number identities require an exact decimal representation. Kernel instances carry JSON numbers,
 * so only safe integers (and exact decimal strings) are accepted; anything else returns null and
 * the caller must not overlay that row (fail closed rather than mismatch a row silently).
 */
export function identityKeyFromValues(schema:PlatformStateFingerprints,values:Record<string,unknown>):string|null{
 const rawValues:Record<string,string>={};
 for(const key of schema.keys){
  const value=values[key.id];
  if(value===undefined||value===null||value==='')return null;
  if(key.type==='number'){
   if(typeof value==='number'&&Number.isSafeInteger(value))rawValues[key.id]=String(value);
   else if(typeof value==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))rawValues[key.id]=value.trim();
   else return null;
  }
 }
 try{return objectStateIdentityKey({values,rawValues},schema.keys);}
 catch{return null;}
}
