import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {RuntimeConfig} from '../config.ts';
import type {OntologySnapshot,OntologyProperty,OntologyObjectReleaseSnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {OBJECT_STATE_LIMITS,validateDefaultRule,validateIdentityRuntime,validatePlatformValue,enumValues,type ObjectStateEvidence,type PlatformValue} from '../../../frontend/packages/workbench/src/contracts/object-state.ts';
import {formalObjectReleases} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import type {BoundObjectReader,BoundRow} from '../ontology/bound-data.ts';
import {decimal,formatDecimal,OBJECT_QUERY_LIMITS} from '../ontology/object-query.ts';
import {DomainError} from '../ontology/domain.ts';

export interface StatefulRow extends BoundRow {state:ObjectStateEvidence}
export interface ObjectStateUpdate {businessIdentityKey:string;expectedRevision:number;values:Record<string,PlatformValue>}
/** Constructed by the application service under its current actor/policy/session locks, never HTTP input. */
export interface ObjectStateExecution {executionId:string;assertWrite:()=>Promise<void>}
/** Explicit trusted writer admission, acquired before state reads. Omission is read-only.
 * Writer transactions must use READ COMMITTED, so lock waiters read the committed population. */
export type ObjectStateAdmission={mode:'read'}|{mode:'write';assertWrite:()=>Promise<void>};
export interface AppliedObjectState {businessIdentityKey:string;revision:number;values:Record<string,PlatformValue>;updatedAt:string}
export interface ObjectStateSession {reader:BoundObjectReader;compareAndSet:(execution:ObjectStateExecution,updates:ObjectStateUpdate[])=>Promise<AppliedObjectState[]>}
interface StoredState {business_identity_key:string;identity_schema_fingerprint:string;platform_schema_fingerprint:string;platform_values:Record<string,PlatformValue>;revision:number|string;updated_at:Date|string}
const fail=(message:string,code:string,status=422):never=>{throw new DomainError(message,status,code);};
/**
 * A formal release freezes its source rows, so a release whose frozen population collides on the
 * enabled identity rule can never be repaired in place. Reads cannot silently drop or merge the
 * colliding rows (they are distinct source records and may carry different facts), so name the
 * release and the remediation instead of returning the generic state-guard message.
 */
const duplicateIdentity=(objectId:string,releaseVersion:string,ruleId:string,keys:string[]):never=>fail(
 `正式对象版本 ${objectId}@${releaseVersion} 的冻结来源行存在重复业务身份（身份规则 ${ruleId}，键 ${keys.join('、')}），无法安全叠加平台状态。该版本不可用；请读取该对象的其他已发布版本，或修正来源数据后重新发布；已发布版本不可原地修改。`,
 'STATE_IDENTITY_DUPLICATE',
);
export const objectStateHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const objectRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validate=(run:()=>void)=>{try{run();}catch(e){fail((e as Error).message,'STATE_SCHEMA_INVALID');}};
export function objectStateIdentityKey(row:Pick<BoundRow,'values'|'rawValues'>,keys:OntologyProperty[]):string{
 const tuple=keys.map(property=>{
  const value=row.values[property.id];
  if(value===null||value===undefined||value==='')return fail('完整来源行存在缺失业务身份。','STATE_IDENTITY_MISSING');
  if(property.type==='number'){
   if(!Object.hasOwn(row.rawValues,property.id))return fail('身份缺少原始十进制值。','STATE_IDENTITY_MISSING');
   return [property.id,'number',formatDecimal(decimal(row.rawValues[property.id]))];
  }
  if(typeof value!==(property.type==='boolean'?'boolean':'string'))return fail('业务身份类型不匹配。','STATE_IDENTITY_INVALID');
  return [property.id,property.type,value];
 });
 const result=JSON.stringify(tuple);
 if(Buffer.byteLength(result,'utf8')>OBJECT_STATE_LIMITS.identityBytes)fail('业务身份超过 UTF-8 长度限制。','STATE_IDENTITY_INVALID');
 return result;
}
/** Fingerprint contract shared by the object-state session, the guard and the semantic reader. */
export interface PlatformStateFingerprints{
 identitySchemaFingerprint:string;platformSchemaFingerprint:string;definitionFingerprint:string;
 keys:OntologyProperty[];platform:OntologyProperty[];
}
export function platformStateFingerprints(rule:{id:string;keys:string[]},fields:OntologyProperty[],semantics:readonly unknown[]):PlatformStateFingerprints{
 const keys=rule.keys.map(id=>fields.find(p=>p.id===id)!);
 const platform=fields.filter(p=>p.origin==='platform');
 const identitySchemaFingerprint=objectStateHash([rule.id,['exact-tuple',1],keys.map(p=>[p.id,p.type])]);
 const platformSchema=platform.map(p=>[p.id,p.type,p.required,p.type==='enum'?enumValues(p,semantics as never).slice().sort():null]).sort((a,b)=>String(a[0])<String(b[0])?-1:String(a[0])>String(b[0])?1:0);
 const platformSchemaFingerprint=objectStateHash(platformSchema);
 const definitionFingerprint=objectStateHash([identitySchemaFingerprint,platformSchema,platform.map(p=>[p.id,p.defaultRule==null?null:['literal',p.defaultRule.value]]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
 return {identitySchemaFingerprint,platformSchemaFingerprint,definitionFingerprint,keys,platform};
}
/**
 * Same AppTx only. Uses the pinned formal snapshot and one complete canonical scan.
 * Undefined means legacy source-only mode (no enabled identity, no explicit defaults, no stored state).
 * Caller owns current ontology/data/session/source admission and earlier lock ordering.
 * Every accepted writer takes the same workspace/object lock before the initial state SELECT.
 * It is independent of version and identity fingerprint and lasts until transaction completion.
 */
export async function openObjectStateSession(
 tx:OntologyTransaction,context:{scope:RuntimeConfig;snapshot:OntologySnapshot},source:BoundObjectReader,admission:ObjectStateAdmission={mode:'read'},
):Promise<ObjectStateSession|undefined>{
 const active=()=>{void source.selection;};active();
 const selection=source.selection;
 if(selection.mode!=='published')return undefined;
 const release=formalObjectReleases(context.snapshot.model,selection.objectId).find(r=>r.version===source.modelVersion);
 if(!release||release.deleted)fail('状态需要固定的正式对象版本。','STATE_DEFINITION_UNAVAILABLE');
 const definition=release!.snapshot as unknown as OntologyObjectReleaseSnapshot;
 const fields=source.fields,platform=fields.filter(p=>p.origin==='platform'),semantics=definition.semantics?.items??[];
 const rules=definition.identityRules.filter(rule=>rule.objectId===selection.objectId&&rule.runtime!=null);
 if(!admission||!['read','write'].includes(admission.mode)||admission.mode==='write'&&typeof admission.assertWrite!=='function')fail('缺少可信状态写入准入。','STATE_WRITE_ADMISSION_REQUIRED');
 const assertAdmission=admission.mode==='write'?admission.assertWrite:undefined;
 if(assertAdmission){
  await assertAdmission();active();
  const [isolation]=await tx.execute(sql`select current_setting('transaction_isolation') as level`) as unknown as {level:string}[];
  if(isolation?.level!=='read committed')fail('状态写事务必须使用 READ COMMITTED，避免锁等待后的旧快照。','STATE_WRITE_ISOLATION_REQUIRED');
  const lockKey=JSON.stringify(['object-state-writer-v1',context.scope.workspaceId,selection.objectId]);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey},0))`);
  await assertAdmission();active();
 }
 const stored=await tx.execute(sql`select business_identity_key,identity_schema_fingerprint,platform_schema_fingerprint,platform_values,revision,updated_at from metaontoos_data.object_state where workspace_id=${context.scope.workspaceId} and object_id=${selection.objectId} order by identity_schema_fingerprint,business_identity_key limit ${OBJECT_QUERY_LIMITS.maxRows+1}`) as unknown as StoredState[];
 active();
 if(!rules.length){
  if(stored.length||platform.some(p=>p.defaultRule!=null))fail('平台状态需要显式启用的正式身份规则。','STATE_IDENTITY_UNAVAILABLE');
  return undefined;
 }
 if(rules.length!==1)fail('正式身份规则存在歧义。','STATE_IDENTITY_AMBIGUOUS');
 if([context.scope.workspaceId,selection.objectId].some(id=>Buffer.byteLength(id,'utf8')>OBJECT_STATE_LIMITS.scopeBytes))fail('状态工作区或对象标识超过 UTF-8 长度限制。','STATE_IDENTITY_INVALID');
 const rule=rules[0];validate(()=>validateIdentityRuntime(rule,fields));
 for(const p of fields)validate(()=>validateDefaultRule(p,semantics));
 const fingerprints=platformStateFingerprints(rule as {id:string;keys:string[]},fields,semantics);
 const {keys,identitySchemaFingerprint,platformSchemaFingerprint,definitionFingerprint}=fingerprints;
 if(source.sources.some(s=>keys.some(p=>!s.mappedPropertyIds.includes(p.id))))fail('身份字段缺少完整来源映射。','STATE_IDENTITY_MISSING');
 if(stored.length>OBJECT_QUERY_LIMITS.maxRows)fail('状态读取超过明确上限。','STATE_LIMIT');
 const state=new Map<string,StoredState>();
 for(const row of stored){
  if(row.identity_schema_fingerprint!==identitySchemaFingerprint)fail('身份定义与已有状态不兼容，需要显式迁移。','STATE_IDENTITY_SCHEMA_CHANGED',409);
  if(row.platform_schema_fingerprint!==platformSchemaFingerprint)fail('平台属性结构与已有状态不兼容，需要显式迁移。','STATE_PROPERTY_SCHEMA_CHANGED',409);
  validateValues(row.platform_values);state.set(row.business_identity_key,row);
 }
 function validateValues(values:unknown):asserts values is Record<string,PlatformValue>{
  if(!objectRecord(values)||!Object.keys(values).length)return fail('平台状态需要明确属性值。','STATE_VALUES_INVALID');
  for(const [id,value] of Object.entries(values)){
   const property=platform.find(p=>p.id===id);
   if(!property)fail('只能写入所选正式版本的平台属性。','STATE_PROPERTY_FORBIDDEN');
   validate(()=>validatePlatformValue(property!,value,semantics));
  }
 }
 const population=new Map<string,StatefulRow>();let scanned=false,complete=false,writing=false;
 const reader:BoundObjectReader={
  get selection(){return source.selection;},get fields(){return source.fields;},
  revision:source.revision,modelVersion:source.modelVersion,
  sources:source.sources.map(s=>({...s,mappedPropertyIds:[...new Set([...s.mappedPropertyIds,...platform.map(p=>p.id)])]})),
  readPage:async()=>fail('状态组合需要完整扫描。','STATE_SCAN_REQUIRED'),
  scan:async(options,consume)=>{
   active();if(scanned)fail('状态会话只允许一次完整来源扫描。','STATE_SCAN_REUSED');scanned=true;
   const evidence=await source.scan(options,async rows=>{
    const composed:StatefulRow[]=rows.map(row=>{
     const businessIdentityKey=objectStateIdentityKey(row,keys);
     if(population.has(businessIdentityKey))duplicateIdentity(selection.objectId,release!.version,String(rule.id),keys.map(p=>p.id));
     const prior=state.get(businessIdentityKey),values={...row.values},rawValues={...row.rawValues};
     for(const p of platform){
      const value=prior&&Object.hasOwn(prior.platform_values,p.id)?prior.platform_values[p.id]:p.defaultRule?.value??null;
      values[p.id]=value;delete rawValues[p.id];if(value!==null)rawValues[p.id]=String(value);
     }
     const result:StatefulRow={...row,values,rawValues,state:{businessIdentityKey,identitySchemaFingerprint,platformSchemaFingerprint,definitionFingerprint,revision:prior?Number(prior.revision):0,updatedAt:prior?new Date(prior.updated_at).toISOString():null}};
     population.set(businessIdentityKey,structuredClone(result));return result;
    });
    await consume(composed);
   });
   active();complete=true;return evidence;
  },
 };
 return {reader,compareAndSet:async(execution,updates)=>{
  active();
  if(!assertAdmission)fail('只读状态会话不能升级为写入；请先建立写入准入。','STATE_WRITE_ADMISSION_REQUIRED');
  if(!complete)fail('必须完成整个规范身份集合的验证后才能写入。','STATE_SCAN_REQUIRED');
  if(writing)fail('状态写入尚未结束。','STATE_WRITE_IN_PROGRESS',409);
  if(!execution||typeof execution.assertWrite!=='function'||typeof execution.executionId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(execution.executionId))fail('缺少可信执行准入和执行编号。','STATE_EXECUTION_REQUIRED');
  if(!Array.isArray(updates)||!updates.length||updates.length>OBJECT_QUERY_LIMITS.maxRows)fail('状态修改数量无效。','STATE_VALUES_INVALID');
  const captured=structuredClone(updates),seen=new Set<string>();
  for(const update of captured){
   if(!objectRecord(update)||Object.keys(update).sort().join(',')!=='businessIdentityKey,expectedRevision,values'||typeof update.businessIdentityKey!=='string'||seen.has(update.businessIdentityKey)||!population.has(update.businessIdentityKey))fail('修改目标不属于唯一完整身份集合。','STATE_IDENTITY_INVALID');
   seen.add(update.businessIdentityKey);
   if(!Number.isSafeInteger(update.expectedRevision)||update.expectedRevision<0||update.expectedRevision>=Number.MAX_SAFE_INTEGER)fail('状态修订无效。','STATE_REVISION_INVALID');
   validateValues(update.values);
  }
  captured.sort((a,b)=>a.businessIdentityKey<b.businessIdentityKey?-1:a.businessIdentityKey>b.businessIdentityKey?1:0);
  writing=true;
  try{
   await assertAdmission!();await execution.assertWrite();active();
   // PostgreSQL savepoint in the SAME AppTx: a caught target conflict still rolls back the whole batch.
   const result=await tx.transaction(async savepoint=>{
    const applied:AppliedObjectState[]=[];
    for(const update of captured){
     active();
     const prior=population.get(update.businessIdentityKey)!;
     if(prior.state.revision!==update.expectedRevision)fail('业务状态修订已变化。','STATE_REVISION_CONFLICT',409);
     const values={...(state.get(update.businessIdentityKey)?.platform_values??{}),...update.values};
     const changed=update.expectedRevision===0
      ?await savepoint.execute(sql`insert into metaontoos_data.object_state(workspace_id,object_id,identity_schema_fingerprint,business_identity_key,platform_schema_fingerprint,platform_values,revision,updated_by,execution_id,object_version) values(${context.scope.workspaceId},${selection.objectId},${identitySchemaFingerprint},${update.businessIdentityKey},${platformSchemaFingerprint},${JSON.stringify(values)}::jsonb,1,${context.scope.principalId??context.scope.operatorId},${execution.executionId}::uuid,${source.modelVersion!}) on conflict do nothing returning revision,updated_at`)
      :await savepoint.execute(sql`update metaontoos_data.object_state set platform_values=${JSON.stringify(values)}::jsonb,revision=revision+1,updated_by=${context.scope.principalId??context.scope.operatorId},updated_at=now(),execution_id=${execution.executionId}::uuid,object_version=${source.modelVersion!} where workspace_id=${context.scope.workspaceId} and object_id=${selection.objectId} and identity_schema_fingerprint=${identitySchemaFingerprint} and business_identity_key=${update.businessIdentityKey} and revision=${update.expectedRevision} returning revision,updated_at`);
     const row=(changed as unknown as {revision:string|number;updated_at:Date|string}[])[0];
     if(!row)fail('业务状态修订已变化。','STATE_REVISION_CONFLICT',409);
     applied.push({businessIdentityKey:update.businessIdentityKey,revision:Number(row.revision),values,updatedAt:new Date(row.updated_at).toISOString()});
    }
    await assertAdmission!();await execution.assertWrite();active();return applied;
   });
   for(const applied of result){state.set(applied.businessIdentityKey,{business_identity_key:applied.businessIdentityKey,identity_schema_fingerprint:identitySchemaFingerprint,platform_schema_fingerprint:platformSchemaFingerprint,platform_values:applied.values,revision:applied.revision,updated_at:applied.updatedAt});population.get(applied.businessIdentityKey)!.state.revision=applied.revision;}
   return structuredClone(result);
  }finally{writing=false;}
 }};
}
