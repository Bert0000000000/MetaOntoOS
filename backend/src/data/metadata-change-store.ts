import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import type {
  DataMetadataApplyResult, DataMetadataChangeStatus, DataMetadataChangeKind,
  DataMetadataLogList, DataMetadataLogQuery, DataMetadataProposal, DataMetadataProposalDetail,
  DataMetadataProposalList, DataMetadataProposalQuery, DataMetadataProjectionItem,
  DataMetadataProjectionList, DataMetadataProjectionQuery, DataMetadataRebuildResult,
  DataMetadataReplayResult, DataMetadataSummary, DataMetadataTargetKind,
} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import {IntegrationStore} from './integration-store.ts';
import type {IntegrationConnection} from './integration-store.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {DataIntegrationRepository} from './integration-repository.ts';
import {integrationRecords as rows,integrationUuid} from './integration-records.ts';
import {
  METADATA_REBUILD_TARGET_MAX, METADATA_REPLAY_MAX, applyMetadataChange, datasetInputFromPayload,
  decodeMetadataCursor, encodeMetadataCursor, metadataChangeDigest, metadataChangeEventId,
  metadataChangeEventPayload, metadataLogView, metadataProjectionQuery, metadataProposalQuery,
  metadataReplayEventId, projectionChecksum, validateMetadataApplyInput, validateMetadataChange,
  validateMetadataProposalInput, validateMetadataRebuildInput, validateMetadataRejectInput,
} from './metadata-changes.ts';

interface ProposalRow {
  id:string;target_kind:DataMetadataTargetKind;target_id:string;base_revision:number;change:Record<string,unknown>;
  digest:string;status:DataMetadataChangeStatus;proposed_by:string;proposed_at:Date|string;
  reviewed_by:string|null;reviewed_at:Date|string|null;rejection_reason:string|null;
  applied_revision:number|null;created_at:Date|string;updated_at:Date|string;
}
interface LogRow {
  id:string;proposal_id:string|null;target_kind:DataMetadataTargetKind;target_id:string;version:number;
  change_kind:DataMetadataChangeKind;before_digest:string;after_digest:string;actor_id:string;at:Date|string;
}
interface ProjectionRow {
  target_kind:DataMetadataTargetKind;target_id:string;version:number;digest:string;
  summary:DataMetadataSummary;updated_at:Date|string;
}

const instant=(value:Date|string)=>new Date(value).toISOString();
interface ProjectionKeyRow {target_kind:DataMetadataTargetKind;target_id:string;version:number;digest:string}
const checksumRows=(rows:ProjectionKeyRow[])=>rows.map(row=>({targetKind:row.target_kind,targetId:row.target_id,version:Number(row.version),digest:row.digest}));
const notFound=():never=>{throw new DomainError('元数据变更提案不存在或不在当前工作区。',404,'METADATA_PROPOSAL_NOT_FOUND');};
const conflict=(message:string,code='METADATA_PROPOSAL_STATE_CONFLICT'):never=>{throw new DomainError(message,409,code);};

function proposalView(row:ProposalRow):DataMetadataProposal{
  return {
    id:row.id,targetKind:row.target_kind,targetId:row.target_id,baseRevision:Number(row.base_revision),
    digest:row.digest,status:row.status,proposedBy:row.proposed_by,proposedAt:instant(row.proposed_at),
    reviewedBy:row.reviewed_by,reviewedAt:row.reviewed_at?instant(row.reviewed_at):null,
    rejectionReason:row.rejection_reason,appliedRevision:row.applied_revision===null?null:Number(row.applied_revision),
    createdAt:instant(row.created_at),updatedAt:instant(row.updated_at),
  };
}
function proposalDetailView(row:ProposalRow):DataMetadataProposalDetail{
  return {...proposalView(row),change:validateMetadataChange(row.change)};
}
function projectionView(row:ProjectionRow):DataMetadataProjectionItem{
  return {targetKind:row.target_kind,targetId:row.target_id,version:Number(row.version),digest:row.digest,summary:row.summary,updatedAt:instant(row.updated_at)};
}

/**
 * Proposal state machine, the append-only change log and the derived projection index.
 *
 * Apply runs the existing dataset save inside the caller's transaction, so the dataset payload,
 * the log version, the projection row and the outbox event commit or roll back together. The
 * proposal row and the dataset row are locked in that order, which serializes two applies of the
 * same proposal and any concurrent direct save.
 */
export class MetadataChangeStore extends IntegrationStore {
  constructor(config:RuntimeConfig,private readonly repo:DataIntegrationRepository,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){
    super(config,connection??repo.connection,session);
  }
  private targetFilter(query:{targetKind?:DataMetadataTargetKind;targetId?:string}):ReturnType<typeof sql>[]{
    const conditions:ReturnType<typeof sql>[]=[];
    if(query.targetKind)conditions.push(sql`target_kind=${query.targetKind}`);
    if(query.targetId)conditions.push(sql`target_id=${query.targetId}`);
    return conditions;
  }
  proposals(query:DataMetadataProposalQuery):Promise<DataMetadataProposalList>{
    return this.transaction('read',async tx=>{
      const conditions=[sql`workspace_id=${this.config.workspaceId}`,...this.targetFilter(query)];
      if(query.status)conditions.push(sql`status=${query.status}`);
      const cursor=decodeMetadataCursor(query.cursor);
      if(cursor)conditions.push(sql`(proposed_at,id)<(${cursor.at}::timestamptz,${cursor.id}::uuid)`);
      const result=rows<ProposalRow>(await tx.execute(sql`select * from metaontoos_data.metadata_change_proposals where ${sql.join(conditions,sql` and `)} order by proposed_at desc,id desc limit ${query.limit??50}`));
      const nextCursor=result.length===(query.limit??50)?encodeMetadataCursor({at:instant(result[result.length-1]!.proposed_at),id:result[result.length-1]!.id}):null;
      return {items:result.map(proposalView),nextCursor};
    });
  }
  proposal(id:string):Promise<DataMetadataProposalDetail>{
    integrationUuid(id);
    return this.transaction('read',async tx=>proposalDetailView(await this.locked(tx,id,false)));
  }
  private async locked(tx:OntologyTransaction,id:string,lock:boolean):Promise<ProposalRow>{
    const [row]=rows<ProposalRow>(await tx.execute(sql`select * from metaontoos_data.metadata_change_proposals where workspace_id=${this.config.workspaceId} and id=${id}::uuid ${lock?sql`for update`:sql``}`));
    if(!row)notFound();
    return row;
  }
  create(value:unknown):Promise<DataMetadataProposalDetail>{
    const parsed=validateMetadataProposalInput(value);
    return this.transaction('write',async tx=>{
      const dataset=await this.repo.dataset(tx,parsed.targetId);
      if(Number(dataset.revision)!==parsed.baseRevision)conflict('数据集修订已变化，请基于最新修订重新提交提案。','METADATA_BASE_REVISION_CONFLICT');
      const [row]=rows<ProposalRow>(await tx.execute(sql`
        insert into metaontoos_data.metadata_change_proposals(workspace_id,id,target_kind,target_id,base_revision,change,digest,status,proposed_by,proposed_at,created_at,updated_at)
        values(${this.config.workspaceId},gen_random_uuid(),${parsed.targetKind},${parsed.targetId},${parsed.baseRevision},${JSON.stringify(parsed.change)}::jsonb,${metadataChangeDigest(parsed.change)},${parsed.status},${this.actor()},now(),now(),now())
        returning *`));
      return proposalDetailView(row!);
    },true);
  }
  approve(id:string):Promise<DataMetadataProposalDetail>{
    integrationUuid(id);
    return this.transaction('write',async tx=>{
      const current=await this.locked(tx,id,true);
      if(current.status==='approved')return proposalDetailView(current);
      if(current.status!=='draft'&&current.status!=='submitted')conflict('只有待审批的提案可以批准。');
      const [row]=rows<ProposalRow>(await tx.execute(sql`
        update metaontoos_data.metadata_change_proposals
        set status='approved',reviewed_by=${this.actor()},reviewed_at=now(),updated_at=now()
        where workspace_id=${this.config.workspaceId} and id=${id}::uuid and status in('draft','submitted')
        returning *`));
      if(!row)conflict('提案已被其他操作改变，请重新读取。');
      return proposalDetailView(row);
    },true);
  }
  reject(id:string,value:unknown):Promise<DataMetadataProposalDetail>{
    integrationUuid(id);
    const {reason}=validateMetadataRejectInput(value);
    return this.transaction('write',async tx=>{
      const current=await this.locked(tx,id,true);
      if(current.status==='rejected')return proposalDetailView(current);
      if(current.status==='applied')conflict('已应用的提案不能拒绝。');
      const [row]=rows<ProposalRow>(await tx.execute(sql`
        update metaontoos_data.metadata_change_proposals
        set status='rejected',reviewed_by=${this.actor()},reviewed_at=now(),rejection_reason=${reason},updated_at=now()
        where workspace_id=${this.config.workspaceId} and id=${id}::uuid and status in('draft','submitted','approved')
        returning *`));
      if(!row)conflict('提案已被其他操作改变，请重新读取。');
      return proposalDetailView(row);
    },true);
  }
  /**
   * Compare-and-swap apply. The proposal id is the idempotency key: a repeated apply returns the
   * already-applied proposal instead of writing a second version.
   */
  apply(id:string,value:unknown):Promise<DataMetadataApplyResult>{
    integrationUuid(id);
    validateMetadataApplyInput(value);
    return this.repo.transaction('write',async(tx,state)=>{
      const current=await this.locked(tx,id,true);
      if(current.status==='applied')return {proposal:proposalDetailView(current),datasetRevision:Number(current.applied_revision)};
      if(current.status!=='approved')conflict('只有已批准的提案可以应用。','METADATA_PROPOSAL_NOT_APPROVED');
      const dataset=await this.repo.dataset(tx,current.target_id,true);
      if(Number(dataset.revision)!==Number(current.base_revision))conflict('数据集修订已变化，提案基线不再匹配，请重新读取并提交。','METADATA_BASE_REVISION_CONFLICT');
      const change=validateMetadataChange(current.change);
      const saved=await this.repo.saveDatasetInTransaction(tx,state,current.target_id,{...applyMetadataChange(datasetInputFromPayload(dataset.payload),change),revision:Number(dataset.revision)},{kind:'proposal-apply',proposalId:current.id});
      const [row]=rows<ProposalRow>(await tx.execute(sql`
        update metaontoos_data.metadata_change_proposals
        set status='applied',applied_revision=${saved.detail.dataset.revision},updated_at=now()
        where workspace_id=${this.config.workspaceId} and id=${id}::uuid and status='approved'
        returning *`));
      if(!row)conflict('提案已被其他操作改变，请重新读取。');
      return {proposal:proposalDetailView(row),datasetRevision:saved.detail.dataset.revision};
    },true);
  }
  log(query:DataMetadataLogQuery):Promise<DataMetadataLogList>{
    return this.transaction('read',async tx=>{
      const conditions=[sql`workspace_id=${this.config.workspaceId}`,...this.targetFilter(query)];
      const cursor=decodeMetadataCursor(query.cursor);
      if(cursor)conditions.push(sql`(at,id)<(${cursor.at}::timestamptz,${cursor.id}::uuid)`);
      const limit=query.limit??50;
      const result=rows<LogRow>(await tx.execute(sql`select id,proposal_id,target_kind,target_id,version,change_kind,before_digest,after_digest,actor_id,at from metaontoos_data.metadata_change_log where ${sql.join(conditions,sql` and `)} order by at desc,id desc limit ${limit}`));
      const nextCursor=result.length===limit?encodeMetadataCursor({at:instant(result[result.length-1]!.at),id:result[result.length-1]!.id}):null;
      return {items:result.map(metadataLogView),nextCursor};
    });
  }
  projection(query:DataMetadataProjectionQuery):Promise<DataMetadataProjectionList>{
    return this.transaction('read',async tx=>{
      const conditions=[sql`workspace_id=${this.config.workspaceId}`,...this.targetFilter(query)];
      const limit=query.limit??200,where=sql.join(conditions,sql` and `);
      const result=rows<ProjectionRow>(await tx.execute(sql`select target_kind,target_id,version,digest,summary,updated_at from metaontoos_data.metadata_change_projection where ${where} order by updated_at desc,target_kind,target_id limit ${limit}`));
      const [total]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.metadata_change_projection where ${where}`));
      return {items:result.map(projectionView),nextCursor:null,total:Number(total?.n??0)};
    });
  }
  /**
   * Rebuild the derived index from the append-only log. `dryRun` computes the same checksum without
   * touching rows, so the caller can compare it with the current projection before replacing it.
   */
  async rebuild(value:unknown):Promise<DataMetadataRebuildResult>{
    const {dryRun}=validateMetadataRebuildInput(value);
    const latest=sql`select distinct on (target_kind,target_id) target_kind,target_id,version,after_digest as digest,(event->'summary') as summary,at from metaontoos_data.metadata_change_log where workspace_id=${this.config.workspaceId} order by target_kind,target_id,version desc`;
    if(dryRun)return this.transaction('read',async tx=>{
      const source=checksumRows(rows<ProjectionKeyRow>(await tx.execute(sql`select target_kind,target_id,version,digest from (${latest}) latest`)));
      const bounds=await this.bounds(tx);
      const checksum=projectionChecksum(source);
      const current=checksumRows(rows<ProjectionKeyRow>(await tx.execute(sql`select target_kind,target_id,version,digest from metaontoos_data.metadata_change_projection where workspace_id=${this.config.workspaceId}`)));
      return {targets:source.length,checksum,dryRun:true,rebuilt:0,consistent:projectionChecksum(current)===checksum&&current.length===source.length&&bounds<=METADATA_REBUILD_TARGET_MAX};
    });
    return this.transaction('write',async tx=>{
      const bounds=await this.bounds(tx);
      if(bounds>METADATA_REBUILD_TARGET_MAX)throw new DomainError('投影重建的目标数超过 5000 上限，请缩小工作区或分批处理。',422,'METADATA_REBUILD_TOO_LARGE');
      // Derived data only: the log is the authority and is never touched here.
      await tx.execute(sql`delete from metaontoos_data.metadata_change_projection where workspace_id=${this.config.workspaceId}`);
      const rebuilt=checksumRows(rows<ProjectionKeyRow>(await tx.execute(sql`
        insert into metaontoos_data.metadata_change_projection(workspace_id,target_kind,target_id,version,digest,summary,updated_at)
        select ${this.config.workspaceId},target_kind,target_id,version,digest,coalesce(summary,'{}'::jsonb),now() from (${latest}) latest
        returning target_kind,target_id,version,digest`)));
      return {targets:rebuilt.length,checksum:projectionChecksum(rebuilt),dryRun:false,rebuilt:rebuilt.length,consistent:true};
    });
  }
  private async bounds(tx:OntologyTransaction):Promise<number>{
    const [row]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from (select distinct target_kind,target_id from metaontoos_data.metadata_change_log where workspace_id=${this.config.workspaceId}) targets`));
    return Number(row?.n??0);
  }
  /**
   * Re-deliver one log entry to the outbox. The log and projection are never modified; the
   * deterministic replay event id makes a concurrent duplicate insert a no-op, and the primary
   * event's pending state means an undelivered change needs no replay yet.
   */
  replay(logId:string):Promise<DataMetadataReplayResult>{
    integrationUuid(logId);
    return this.repo.transaction('write',async tx=>{
      const [entry]=rows<{id:string;target_kind:DataMetadataTargetKind;target_id:string;version:number;change_kind:DataMetadataChangeKind;before_digest:string;after_digest:string;actor_id:string;at:Date|string;proposal_id:string|null;event:Record<string,unknown>}>(await tx.execute(sql`select id,target_kind,target_id,version,change_kind,before_digest,after_digest,actor_id,at,proposal_id,event from metaontoos_data.metadata_change_log where workspace_id=${this.config.workspaceId} and id=${logId}::uuid`));
      if(!entry)throw new DomainError('元数据变更记录不存在或不在当前工作区。',404,'METADATA_LOG_NOT_FOUND');
      const primary=metadataChangeEventId(this.config.workspaceId,entry.id);
      const [state]=rows<{status:string}>(await tx.execute(sql`select status from metaontoos_data.event_outbox where workspace_id=${this.config.workspaceId} and id=${primary}::uuid`));
      if(!state)throw new DomainError('该变更尚未写入事件出口，无法重放。',409,'METADATA_EVENT_MISSING');
      const candidates=[1,2,3].map(replay=>({replay,id:metadataReplayEventId(this.config.workspaceId,entry.id,replay)}));
      const existing=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_data.event_outbox where workspace_id=${this.config.workspaceId} and id in(${sql.join(candidates.map(item=>sql`${item.id}::uuid`),sql`,`)} )`));
      const taken=new Set(existing.map(row=>row.id));
      const next=candidates.find(item=>!taken.has(item.id));
      if(!next)throw new DomainError('此变更记录的重放次数已达上限（3）。',409,'METADATA_REPLAY_LIMIT');
      const payload=metadataChangeEventPayload({
        workspaceId:this.config.workspaceId,logId:entry.id,proposalId:entry.proposal_id,targetKind:entry.target_kind,targetId:entry.target_id,
        version:Number(entry.version),changeKind:entry.change_kind,beforeDigest:entry.before_digest,afterDigest:entry.after_digest,
        actorId:entry.actor_id,at:instant(entry.at),changedKeys:Array.isArray(entry.event.changedKeys)?entry.event.changedKeys as string[]:[],summary:entry.event.summary as DataMetadataSummary,
      });
      await tx.execute(sql`
        insert into metaontoos_data.event_outbox(workspace_id,id,occurred_at,event_type,aggregate_kind,aggregate_id,payload,status,attempts,replays,available_at,created_at)
        values(${this.config.workspaceId},${next.id}::uuid,now(),'DATASET','dataset',${entry.target_id},${JSON.stringify({...payload,_replay:next.replay,_sourceEventId:primary})}::jsonb,'pending',0,0,now(),now())
        on conflict (workspace_id,id) do nothing`);
      return {logId:entry.id,replay:next.replay,eventId:next.id};
    },true);
  }
}
