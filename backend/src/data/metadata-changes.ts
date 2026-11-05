import {createHash,randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {
  DataDatasetContractRequest, DataDatasetInput, DataDatasetPartitioning, DataMetadataChange,
  DataMetadataChangeKind, DataMetadataLogItem, DataMetadataLogList, DataMetadataProposalList,
  DataMetadataProposalQuery, DataMetadataProjectionList, DataMetadataProjectionQuery,
  DataMetadataSummary, DataMetadataTargetKind, DataQualityPolicy, DataSloConfig,
} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {integrationRecords as rows,type DatasetPayload} from './integration-records.ts';
import {validateQualityPolicy, validateQualityRulesShape} from './dataset-quality.ts';
import {validateSloConfig} from './dataset-slo.ts';

/** The bounded declaration accepted by `POST /metadata-changes/proposals`. */
export const METADATA_CHANGE_MAX_BYTES=16*1024;
/** List pages stay small; the log never returns its bounded event payload. */
export const METADATA_LOG_PAGE_MAX=100;
export const METADATA_PROPOSAL_PAGE_MAX=100;
export const METADATA_PROJECTION_PAGE_MAX=1000;
/** Rebuild refuses to scan an unbounded workspace instead of timing out mid-rebuild. */
export const METADATA_REBUILD_TARGET_MAX=5000;
/** One log entry can be replayed at most three times for consumer recovery. */
export const METADATA_REPLAY_MAX=3;
/** Outbox payload ceiling shared with 0042; the metadata facet is truncated before this. */
export const METADATA_EVENT_MAX_BYTES=60*1024;

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DATASET_ID=/^[a-f0-9]{64}$/;
const TARGET_KINDS:DataMetadataTargetKind[]=['dataset'];
const PROPOSAL_STATUSES=['draft','submitted','approved','rejected','applied'] as const;
const CHANGE_KINDS:DataMetadataChangeKind[]=['direct-save','proposal-apply'];
/** Only user-editable dataset metadata; server-owned evidence and business rows are never proposals. */
export const METADATA_CHANGE_KEYS=['name','description','contract','partitioning','qualityRules','qualityPolicy','slo'] as const;
/** Fields whose divergence from the previous payload creates a `direct-save` log entry. */
const METADATA_DIGEST_KEYS=['name','description','contract','partitioning','qualityRules','qualityPolicy','slo','schema'] as const;

const fail=(code:string,message:string):never=>{throw new DomainError(message,422,code);};
function object(value:unknown,code:string,what:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail(code,what+'格式无效。');
  return value as Record<string,unknown>;
}
function strictKeys(input:Record<string,unknown>,allowed:readonly string[],code:string,what:string):void{
  if(Reflect.ownKeys(input).some(key=>typeof key!=='string'||!allowed.includes(key)))fail(code,what+'包含不支持的参数。');
}
/**
 * HTTP query objects come from the framework adapter and are not guaranteed to have
 * `Object.prototype` as their prototype. Copy their own enumerable string keys into a plain record
 * before the strict-key validation, without relaxing the checks used for JSON bodies.
 */
function queryObject(value:unknown,code:string,what:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))fail(code,what+'格式无效。');
  return {...(value as Record<string,unknown>)};
}
function instant(value:unknown):boolean{return typeof value==='string'&&Number.isFinite(Date.parse(value));}
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value!==null&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
const digestOf=(value:unknown):string=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

/** Deterministic proposal digest: the same declaration always has the same digest. */
export function metadataChangeDigest(change:DataMetadataChange):string{return digestOf(change);}

/** The metadata subset that defines a target version, excluding run/quality/SLO evidence. */
export function metadataDigest(payload:Pick<DatasetPayload,'name'|'description'|'contract'|'partitioning'|'qualityRules'|'qualityPolicy'|'slo'|'schema'>):string{
  return digestOf({name:payload.name,description:payload.description,contract:payload.contract??null,partitioning:payload.partitioning??null,qualityRules:payload.qualityRules??[],qualityPolicy:payload.qualityPolicy??'off',slo:payload.slo??null,schema:payload.schema??null});
}

/** Bounded, stable projection summary derived from the payload that produced the version. */
export function metadataSummary(payload:Pick<DatasetPayload,'name'|'description'|'contract'|'partitioning'|'qualityRules'|'qualityPolicy'|'slo'|'schema'>):DataMetadataSummary{
  return {
    name:payload.name,
    description:payload.description,
    contractVersion:payload.contract?Number(payload.contract.version):null,
    contractPolicy:payload.contract?payload.contract.compatPolicy:null,
    partitioning:payload.partitioning?payload.partitioning.columnId+'/'+payload.partitioning.unit:null,
    qualityRuleCount:Array.isArray(payload.qualityRules)?payload.qualityRules.length:0,
    qualityPolicy:payload.qualityPolicy??'off',
    slo:Boolean(payload.slo),
    schemaColumns:payload.schema?payload.schema.columns.length:null,
  };
}

/** Which metadata keys a save actually changed; empty means the save was not a metadata change. */
export function changedMetadataKeys(before:DatasetPayload,after:DatasetPayload):string[]{
  return METADATA_DIGEST_KEYS.filter(key=>JSON.stringify(canonical((before as unknown as Record<string,unknown>)[key]??null))!==JSON.stringify(canonical((after as unknown as Record<string,unknown>)[key]??null)));
}

function contractRequest(value:unknown):DataDatasetContractRequest{
  const code='INVALID_METADATA_CHANGE',input=object(value,code,'契约变更');
  strictKeys(input,['compatPolicy'],code,'契约变更');
  if(input.compatPolicy!==undefined&&input.compatPolicy!=='strict'&&input.compatPolicy!=='additive')fail(code,'契约兼容策略须为 strict 或 additive。');
  return input.compatPolicy===undefined?{}:{compatPolicy:input.compatPolicy as 'strict'|'additive'};
}
function partitioningRequest(value:unknown):DataDatasetPartitioning{
  const code='INVALID_METADATA_CHANGE',input=object(value,code,'分区变更');
  strictKeys(input,['columnId','unit'],code,'分区变更');
  const columnId=input.columnId;
  if(typeof columnId!=='string'||!/^column-[1-9]\d{0,2}$/.test(columnId)||input.unit!=='day')fail(code,'分区变更须包含有效的分区列与 day 单位。');
  return {columnId:columnId as string,unit:'day'};
}

/**
 * Strict, closed-key validation of a metadata change declaration.
 *
 * A change is a partial object: every present key replaces the corresponding dataset metadata
 * value, and absent keys are untouched. There is no arbitrary JSON/SQL field, no business-row
 * write, and a key outside the user-editable set is rejected rather than ignored.
 */
export function validateMetadataChange(value:unknown):DataMetadataChange{
  const code='INVALID_METADATA_CHANGE',input=object(value,code,'元数据变更');
  strictKeys(input,METADATA_CHANGE_KEYS,code,'元数据变更');
  if(reflectSize(input)===0)fail('METADATA_CHANGE_EMPTY','元数据变更至少需要包含一个允许修改的字段。');
  if(Buffer.byteLength(JSON.stringify(input),'utf8')>METADATA_CHANGE_MAX_BYTES)fail('METADATA_CHANGE_TOO_LARGE','元数据变更不能超过 16 KiB。');
  const change:DataMetadataChange={},name=input.name,description=input.description;
  if(name!==undefined){
    if(typeof name!=='string'||name.trim().length<1||name.trim().length>120||/[\u0000-\u001f\u007f]/.test(name))fail(code,'数据集名称须为一至一百二十个不含控制字符的字符。');
    change.name=(name as string).trim();
  }
  if(description!==undefined){
    if(typeof description!=='string'||description.length>2000||/[\u0000\u007f]/.test(description))fail(code,'数据集说明不能超过 2000 个字符。');
    change.description=description as string;
  }
  if(input.contract!==undefined)change.contract=contractRequest(input.contract);
  if(input.partitioning!==undefined)change.partitioning=partitioningRequest(input.partitioning);
  if(input.qualityRules!==undefined)change.qualityRules=validateQualityRulesShape(input.qualityRules);
  if(input.qualityPolicy!==undefined)change.qualityPolicy=validateQualityPolicy(input.qualityPolicy) as DataQualityPolicy;
  if(input.slo!==undefined){
    const slo:DataSloConfig|undefined=validateSloConfig(input.slo);
    if(!slo)fail(code,'SLO 变更须至少包含一项阈值。');
    change.slo=slo;
  }
  return change;
}
function reflectSize(input:Record<string,unknown>):number{return Reflect.ownKeys(input).length;}

/** Rebuild the full request value the existing save path validates and stores. */
export function datasetInputFromPayload(payload:DatasetPayload):DataDatasetInput{
  return {
    name:payload.name,description:payload.description,sourceId:payload.sourceId,sourceRevision:payload.sourceRevision,
    mode:payload.mode,fields:payload.fields,status:payload.status,
    ...(payload.schedule?{schedule:payload.schedule}:{}),
    ...(payload.postgres?{postgres:payload.postgres}:{}),
    ...(payload.incremental?{incremental:payload.incremental}:{}),
    ...(payload.partitioning?{partitioning:payload.partitioning}:{}),
    ...(payload.qualityRules!==undefined?{qualityRules:payload.qualityRules}:{}),
    ...(payload.qualityPolicy!==undefined?{qualityPolicy:payload.qualityPolicy}:{}),
    ...(payload.slo!==undefined?{slo:payload.slo}:{}),
  };
}
/** Merge a validated declaration over the current dataset input for a proposal apply. */
export function applyMetadataChange(input:DataDatasetInput,change:DataMetadataChange):DataDatasetInput{
  const merged:DataDatasetInput={...input};
  if(change.name!==undefined)merged.name=change.name;
  if(change.description!==undefined)merged.description=change.description;
  if(change.contract!==undefined)merged.contract=change.contract;
  if(change.partitioning!==undefined)merged.partitioning=change.partitioning;
  if(change.qualityRules!==undefined)merged.qualityRules=change.qualityRules;
  if(change.qualityPolicy!==undefined)merged.qualityPolicy=change.qualityPolicy;
  if(change.slo!==undefined)merged.slo=change.slo;
  return merged;
}

function target(value:unknown,code:string):{targetKind:DataMetadataTargetKind;targetId:string}{
  const item=object(value,code,'变更目标'),kind=String(item.targetKind),id=item.targetId;
  if(!TARGET_KINDS.includes(kind as DataMetadataTargetKind))fail(code,'当前仅支持数据集元数据变更。');
  if(typeof id!=='string'||!DATASET_ID.test(id))fail(code,'数据集标识格式无效。');
  return {targetKind:kind as DataMetadataTargetKind,targetId:id as string};
}

export interface ParsedMetadataProposal {targetKind:DataMetadataTargetKind;targetId:string;baseRevision:number;change:DataMetadataChange;status:'draft'|'submitted'}
/** `POST /metadata-changes/proposals` body. */
export function validateMetadataProposalInput(value:unknown):ParsedMetadataProposal{
  const code='INVALID_METADATA_CHANGE',input=object(value,code,'变更提案');
  strictKeys(input,['targetKind','targetId','baseRevision','change','status'],code,'变更提案');
  if(!Number.isSafeInteger(input.baseRevision)||Number(input.baseRevision)<0)fail(code,'提案基线修订号无效。');
  const status=(input.status===undefined?'draft':String(input.status)) as 'draft'|'submitted';
  if(status!=='draft'&&status!=='submitted')fail(code,'新提案状态须为 draft 或 submitted。');
  const destination=target(input,code);
  return {...destination,baseRevision:Number(input.baseRevision),change:validateMetadataChange(input.change),status:status as 'draft'|'submitted'};
}

export function validateMetadataApproveInput(value:unknown):Record<string,never>{
  const input=value===undefined?{}:object(value,'INVALID_METADATA_CHANGE','提案批准');
  strictKeys(input,[],'INVALID_METADATA_CHANGE','提案批准');
  return {};
}
export function validateMetadataRejectInput(value:unknown):{reason:string}{
  const code='INVALID_METADATA_CHANGE',input=object(value,code,'提案拒绝');
  strictKeys(input,['reason'],code,'提案拒绝');
  const reason=input.reason;
  if(typeof reason!=='string'||reason.trim().length<1||reason.trim().length>500||/[\u0000-\u001f\u007f]/.test(reason))fail(code,'拒绝原因须为一至五百个不含控制字符的字符。');
  return {reason:(reason as string).trim()};
}
export function validateMetadataApplyInput(value:unknown):{operationId?:string}{
  const code='INVALID_METADATA_CHANGE',input=value===undefined?{}:object(value,code,'提案应用');
  strictKeys(input,['operationId'],code,'提案应用');
  const operationId=input.operationId;
  if(operationId!==undefined&&(typeof operationId!=='string'||!UUID.test(operationId)))fail(code,'操作标识格式无效。');
  return operationId===undefined?{}:{operationId:operationId as string};
}

const CURSOR=/^[A-Za-z0-9_-]{1,200}$/;
function cursorValue(value:unknown):string|undefined{
  if(value===undefined)return undefined;
  if(typeof value!=='string'||!CURSOR.test(value))fail('INVALID_METADATA_CHANGE','元数据变更游标格式无效。');
  return value as string;
}
function pageLimit(value:unknown,fallback:number,max:number):number{
  if(value===undefined)return fallback;
  if(typeof value!=='string'||!/^[1-9]\d*$/.test(value)||Number(value)>max)fail('INVALID_METADATA_CHANGE','分页参数无效。');
  return Number(value);
}
function queryTarget(query:Record<string,unknown>,label:string):{targetKind?:DataMetadataTargetKind;targetId?:string}{
  const kind=query.targetKind===undefined?undefined:String(query.targetKind);
  const id=query.targetId===undefined?undefined:String(query.targetId);
  if(kind!==undefined&&!TARGET_KINDS.includes(kind as DataMetadataTargetKind))fail('INVALID_METADATA_CHANGE',label+'目标类型无效。');
  if(id!==undefined&&!DATASET_ID.test(id))fail('INVALID_METADATA_CHANGE',label+'目标标识无效。');
  if((kind===undefined)!==(id===undefined))fail('INVALID_METADATA_CHANGE',label+'目标类型与标识须同时提供。');
  return {...(kind!==undefined?{targetKind:kind as DataMetadataTargetKind}:{}),...(id!==undefined?{targetId:id as string}:{})};
}
/** `GET /metadata-changes/proposals` query. */
export function metadataProposalQuery(value:unknown):DataMetadataProposalQuery{
  const query=value===undefined?{}:queryObject(value,'INVALID_METADATA_CHANGE','提案查询');
  strictKeys(query,['limit','cursor','targetKind','targetId','status'],'INVALID_METADATA_CHANGE','提案查询');
  const status=query.status===undefined?undefined:String(query.status);
  if(status!==undefined&&!PROPOSAL_STATUSES.includes(status as never))fail('INVALID_METADATA_CHANGE','提案状态筛选无效。');
  return {limit:pageLimit(query.limit,50,METADATA_PROPOSAL_PAGE_MAX),...(status?{status:status as DataMetadataProposalQuery['status']}:{}),...(cursorValue(query.cursor)?{cursor:String(query.cursor)}:{}),...queryTarget(query,'提案')};
}
/** `GET /metadata-changes/log` query. */
export function metadataLogQuery(value:unknown):DataMetadataLogQueryResult{
  const query=value===undefined?{}:queryObject(value,'INVALID_METADATA_CHANGE','变更日志查询');
  strictKeys(query,['limit','cursor','targetKind','targetId'],'INVALID_METADATA_CHANGE','变更日志查询');
  return {limit:pageLimit(query.limit,50,METADATA_LOG_PAGE_MAX),...(cursorValue(query.cursor)?{cursor:String(query.cursor)}:{}),...queryTarget(query,'变更日志')};
}
export interface DataMetadataLogQueryResult {limit:number;targetKind?:DataMetadataTargetKind;targetId?:string;cursor?:string}
/** `GET /metadata-changes/projects` query. */
export function metadataProjectionQuery(value:unknown):DataMetadataProjectionQuery{
  const query=value===undefined?{}:queryObject(value,'INVALID_METADATA_CHANGE','投影查询');
  strictKeys(query,['limit','targetKind','targetId'],'INVALID_METADATA_CHANGE','投影查询');
  return {limit:pageLimit(query.limit,METADATA_PROJECTION_PAGE_MAX,METADATA_PROJECTION_PAGE_MAX),...queryTarget(query,'投影')};
}
/** `POST /metadata-changes/rebuild` body. */
export function validateMetadataRebuildInput(value:unknown):{dryRun:boolean}{
  const code='INVALID_METADATA_CHANGE',input=value===undefined?{}:object(value,code,'投影重建');
  strictKeys(input,['dryRun'],code,'投影重建');
  if(input.dryRun!==undefined&&typeof input.dryRun!=='boolean')fail(code,'dryRun 须为布尔值。');
  return {dryRun:input.dryRun===true};
}

/** Cursor over `(at,id)`, the same shape used by the OpenLineage outbox list. */
export function encodeMetadataCursor(row:{at:string;id:string}):string{return Buffer.from(JSON.stringify([row.at,row.id]),'utf8').toString('base64url');}
export function decodeMetadataCursor(value:string|undefined):{at:string;id:string}|undefined{
  if(value===undefined)return undefined;
  try{
    const parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
    if(!Array.isArray(parsed)||parsed.length!==2||!instant(parsed[0])||typeof parsed[1]!=='string'||!UUID.test(parsed[1]))throw Error();
    return {at:new Date(Date.parse(parsed[0])).toISOString(),id:parsed[1]};
  }catch{fail('INVALID_METADATA_CHANGE','元数据变更游标格式无效。');}
}

/** Deterministic outbox id: a replayed log entry can never create a duplicate event. */
export function metadataReplayEventId(workspaceId:string,logId:string,replay:number):string{
  const digest=createHash('sha256').update(workspaceId+':metadata-change-replay:'+logId+':'+replay).digest('hex');
  return `${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-8${digest.slice(17,20)}-${digest.slice(20,32)}`;
}
/** Deterministic primary event id, shared by the write path and replay idempotency. */
export function metadataChangeEventId(workspaceId:string,logId:string):string{
  const digest=createHash('sha256').update(workspaceId+':metadata-change-event:'+logId).digest('hex');
  return `${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-8${digest.slice(17,20)}-${digest.slice(20,32)}`;
}

export interface MetadataLogEvent {changeKind:DataMetadataChangeKind;version:number;beforeDigest:string;afterDigest:string;summary:DataMetadataSummary}
export interface MetadataEventInput extends MetadataLogEvent {
  workspaceId:string;logId:string;proposalId:string|null;targetKind:DataMetadataTargetKind;targetId:string;
  actorId:string;at:string;changedKeys:string[];
}
/**
 * OpenLineage DatasetEvent-shaped payload, reusing the 0042 envelope. The metadata facet is
 * dropped (and `_truncated` set) before the 64 KiB outbox ceiling is reached.
 */
export function metadataChangeEventPayload(input:MetadataEventInput):Record<string,unknown>{
  const full:Record<string,unknown>={
    eventType:'DATASET',eventTime:input.at,producer:'https://metaontoos.local/data-center',
    schemaURL:'https://openlineage.io/spec/2-0-2/DatasetEvent.json',
    dataset:{namespace:input.workspaceId,name:input.targetKind+':'+input.targetId},
    _metaontoos:{
      logId:input.logId,proposalId:input.proposalId,targetKind:input.targetKind,targetId:input.targetId,
      version:input.version,changeKind:input.changeKind,beforeDigest:input.beforeDigest,afterDigest:input.afterDigest,
      actorId:input.actorId,changedKeys:input.changedKeys,summary:input.summary,
    },
  };
  if(Buffer.byteLength(JSON.stringify(full),'utf8')<=METADATA_EVENT_MAX_BYTES)return full;
  return {...full,_truncated:true,_metaontoos:{logId:input.logId,proposalId:input.proposalId,targetKind:input.targetKind,targetId:input.targetId,version:input.version,changeKind:input.changeKind,beforeDigest:input.beforeDigest,afterDigest:input.afterDigest,actorId:input.actorId}};
}

/** Stable checksum of a projection: target count is returned separately for operator display. */
export function projectionChecksum(rows:{targetKind:string;targetId:string;version:number;digest:string}[]):string{
  const ordered=[...rows].sort((a,b)=>a.targetKind===b.targetKind?a.targetId<b.targetId?-1:a.targetId>b.targetId?1:0:a.targetKind<b.targetKind?-1:1);
  return digestOf(ordered.map(row=>({targetKind:row.targetKind,targetId:row.targetId,version:Number(row.version),digest:row.digest})));
}

export function metadataLogView(row:{id:string;proposal_id:string|null;target_kind:DataMetadataTargetKind;target_id:string;version:number;change_kind:DataMetadataChangeKind;before_digest:string;after_digest:string;actor_id:string;at:Date|string}):DataMetadataLogItem{
  return {id:row.id,proposalId:row.proposal_id,targetKind:row.target_kind,targetId:row.target_id,version:Number(row.version),changeKind:row.change_kind,beforeDigest:row.before_digest,afterDigest:row.after_digest,actorId:row.actor_id,at:new Date(row.at).toISOString()};
}
export type {DataMetadataLogList,DataMetadataProposalList,DataMetadataProjectionList};

export interface MetadataLogInput {
  workspaceId:string;targetKind:DataMetadataTargetKind;targetId:string;
  changeKind:DataMetadataChangeKind;proposalId:string|null;actorId:string;
  beforeDigest:string;afterDigest:string;summary:DataMetadataSummary;changedKeys:string[];
}
/**
 * Append one version to the log, refresh the projection and write the outbox event, all inside the
 * caller's transaction. The caller already holds the target row lock, so the version sequence is
 * serialized; the unique constraint is the last line of defence.
 */
export async function appendMetadataChange(tx:OntologyTransaction,input:MetadataLogInput):Promise<DataMetadataLogItem>{
  const [current]=rows<{version:number|null}>(await tx.execute(sql`select max(version) as version from metaontoos_data.metadata_change_log where workspace_id=${input.workspaceId} and target_kind=${input.targetKind} and target_id=${input.targetId}`));
  const version=Number(current?.version??0)+1,id=randomUUID(),at=new Date().toISOString();
  const [row]=rows<{id:string;proposal_id:string|null;target_kind:DataMetadataTargetKind;target_id:string;version:number;change_kind:DataMetadataChangeKind;before_digest:string;after_digest:string;actor_id:string;at:Date|string}>(await tx.execute(sql`
    insert into metaontoos_data.metadata_change_log(workspace_id,id,proposal_id,target_kind,target_id,version,change_kind,before_digest,after_digest,actor_id,at,event)
    values(${input.workspaceId},${id}::uuid,${input.proposalId}::uuid,${input.targetKind},${input.targetId},${version},${input.changeKind},${input.beforeDigest},${input.afterDigest},${input.actorId},${at}::timestamptz,${JSON.stringify({changeKind:input.changeKind,version,beforeDigest:input.beforeDigest,afterDigest:input.afterDigest,changedKeys:input.changedKeys,summary:input.summary})}::jsonb)
    returning id,proposal_id,target_kind,target_id,version,change_kind,before_digest,after_digest,actor_id,at`));
  // The projection only indexes the newest version; history stays in the log.
  await tx.execute(sql`
    insert into metaontoos_data.metadata_change_projection(workspace_id,target_kind,target_id,version,digest,summary,updated_at)
    values(${input.workspaceId},${input.targetKind},${input.targetId},${version},${input.afterDigest},${JSON.stringify(input.summary)}::jsonb,${at}::timestamptz)
    on conflict (workspace_id,target_kind,target_id) do update
    set version=excluded.version,digest=excluded.digest,summary=excluded.summary,updated_at=excluded.updated_at`);
  const eventId=metadataChangeEventId(input.workspaceId,id);
  const payload=metadataChangeEventPayload({...input,logId:id,version,at});
  await tx.execute(sql`
    insert into metaontoos_data.event_outbox(workspace_id,id,occurred_at,event_type,aggregate_kind,aggregate_id,payload,status,attempts,available_at,created_at)
    values(${input.workspaceId},${eventId}::uuid,${at}::timestamptz,'DATASET','dataset',${input.targetId},${JSON.stringify(payload)}::jsonb,'pending',0,now(),now())
    on conflict (workspace_id,id) do nothing`);
  return metadataLogView(row!);
}
