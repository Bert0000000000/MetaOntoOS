import postgres from 'postgres';
import {createHash} from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { drizzle,type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { and,eq,asc,sql } from 'drizzle-orm';
import {legacyModelingMode,LEGACY_MODELING_RETIRED_MESSAGE,type RuntimeConfig } from '../config.ts';
import type { DraftSaveInput,DraftCompletion } from '../../../frontend/packages/workbench/src/contracts/object-drafts.ts';
import type { OntologySnapshot,OntologyRelease } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type { ModelingCommand,PublicationTarget,DataPreviewRequest } from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import { applyModelingCommand,checkPublication,previewData } from './modeling.ts';
import { emptyModel,makeDraft,copyDraft,saveDraft,changeStatus,completeDraft,validateModel,validateTransition,assertRevision,conflict,DomainError,type OntologyModel,type OntologyObject,type ObjectCreationDraft } from './domain.ts';
import * as schema from './schema.ts';
import {localSourceInformation,type LocalSourceAdoption} from './local-sources.ts';
import {validateLocalPreviewRequest} from './local-data-preview.ts';
import {ensureFileBindings} from './file-bindings.ts';
import {cachedStoredDataSet,dataSetExists,persistParsedData,previewStoredData,sourceDataSetId,storedDataSet,type StoredDataSetCache} from '../data/file-store.ts';
import {parseRecognitionFiles} from '../recognition/parser.ts';
import {formalObjectReleases} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {requireFullDataAccess,includesLegacyData} from '../data/legacy-access.ts';
import {dataPermission} from '../data/domain.ts';
import {assertObjectQueryVisible,maskObjectQueryResult,projectionHiddenFields} from '../data/object-query-mask.ts';
import {openBoundObjectReader,type BoundObjectReader,type BoundSelection} from './bound-data.ts';
import {validateObjectQuery,queryBoundObject} from './object-query.ts';
import {openObjectStateSession,type ObjectStateSession} from '../data/object-state.ts';
import {ensureWorkspaceRoot} from '../shared/workspace-root.ts';
import {projectOntologyModel,restoreOntologyModel} from '../ontology-kernel/model-projection.ts';
import {synthesizeWorkbenchModel} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts';
import {routeRead} from './query-routing.ts';
import {createObjectStore,type ObjectStoreLike} from '../storage/object-store.ts';
import {canonicalDigest,validateModel as validateKernelModel} from '../ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../ontology-kernel/neo4j/store.ts';
import type {ModelDefinition,ModelRecord} from '../ontology-kernel/contracts.ts';
import {INTERNAL_DRAFT_SCAN_LIMIT,INTERNAL_DRAFT_SCAN_PAGE_SIZE,internalDraftVersionName,isPromotedInternalDraft,retargetInternalDefinition,selectInternalDraft} from './write-model-channel.ts';
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
/** Explicit mirror state: the frozen PostgreSQL workbench snapshot holds no model content to project. */
export const KERNEL_MIRROR_SKIPPED_EMPTY='KERNEL_MIRROR_SKIPPED_EMPTY';
/** One flush per workspace at a time: overlapping flushes could each create a different internal draft. */
const modelSyncFlushes=new Map<string,Promise<unknown>>();
/** Last resolved internal draft version; the kernel directory remains the source of truth and is re-probed. */
const internalDrafts=new Map<string,string>();
export type OntologyTransaction=Tx;
export interface ObjectLineageSource{sourceName:string;sourceEntity:string;sourceField:string}
export interface ObjectLineageMeasure{measureId:string;name:string;aggregation:string}
export interface ObjectLineageProperty{propertyId:string;name:string;type:string;origin:string;sources:ObjectLineageSource[];measures:ObjectLineageMeasure[]}
export interface ObjectLineage{objectId:string;objectName:string;mode:'draft'|'published';modelVersion:string|null;revision:number;properties:ObjectLineageProperty[]}
/** Durable workspace anchor only; no business model or Graph semantic data is created.
 * Caller must establish current workspace/session authorization in this transaction first.
 * The shared root is created first so `ontology.workspaces` never exists without it. */
export async function ensureOntologyWorkspace(tx:Tx,config:Pick<RuntimeConfig,'workspaceId'|'operatorId'>):Promise<void>{
  const initial:OntologySnapshot={schemaVersion:1,revision:0,source:'database',updatedAt:new Date().toISOString(),model:emptyModel()};
  await ensureWorkspaceRoot(query=>tx.execute(query),config);
  const inserted=await tx.insert(schema.workspaces).values({id:config.workspaceId,operatorId:config.operatorId,revision:0,snapshot:initial}).onConflictDoNothing().returning();
  if(inserted.length)await tx.insert(schema.modelHistory).values({workspaceId:config.workspaceId,revision:0,snapshot:initial});
}

export class OntologyRepository {
  private readonly client:ReturnType<typeof postgres>;private readonly db:Database;private kernelStore?:Neo4jKernelStore;private objectStore?:ObjectStoreLike;private mirrorEnsured?:Promise<void>;
  constructor(private readonly config:RuntimeConfig,private readonly authorize?:(tx:Tx,action:'read'|'write',scope:RuntimeConfig)=>Promise<void>,connection?:{client?:ReturnType<typeof postgres>;db?:Database;objectStore?:ObjectStoreLike}) {this.objectStore=connection?.objectStore;this.client=connection?.client??postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=connection?.db??drizzle(this.client,{schema});}
  forActor(actor:{principalId:string;createdAt:string}):OntologyRepository{return new OntologyRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},this.authorize,{client:this.client,db:this.db});}
  async ready():Promise<void>{await this.db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);await tx.select({id:schema.workspaces.id}).from(schema.workspaces).limit(1);await tx.select({id:schema.drafts.id}).from(schema.drafts).limit(1);});if(this.config.ontologyKernel){await this.flushModelSync().catch(error=>console.error('MODEL_SYNC_FLUSH_FAILED',error));await this.ensureModelMirror().catch(error=>console.error('KERNEL_MIRROR_ENSURE_FAILED',error));await this.flushModelSync().catch(error=>console.error('MODEL_SYNC_FLUSH_FAILED',error));}}
  /**
   * Startup repair for deployments that enabled the kernel after their last model write: no intent
   * exists, so the dispatcher has nothing to apply and reads would keep falling back to PostgreSQL.
   * Runs once per repository instance; a failure resets the memo so the next health check retries.
   */
  ensureModelMirror():Promise<void>{
    if(!this.config.ontologyKernel)return Promise.resolve();
    return this.mirrorEnsured??=this.enqueueCurrentModel().catch(error=>{this.mirrorEnsured=undefined;throw error;});
  }
  private async enqueueCurrentModel():Promise<void>{
    const [row]=await this.scoped(tx=>tx.execute(sql`select w.revision as revision,w.snapshot as snapshot,(select count(*)::int from metaontoos_ontology.model_sync_intents i where i.workspace_id=w.id and i.revision=w.revision) as intents from metaontoos_ontology.workspaces w where w.id=${this.config.workspaceId}`)) as unknown as {revision:string|number;snapshot:OntologySnapshot;intents:number}[];
    if(!row||Number(row.intents)>0)return;
    const revision=Number(row.revision),snapshot=row.snapshot;
    // ADR 0024 retires the PostgreSQL workbench model, so the frozen snapshot may legitimately hold
    // no objects. Projecting it would fabricate an empty kernel model (`EMPTY_MODEL`) and fail every
    // health check; the mirror is simply not needed for this workspace and is skipped explicitly.
    const objects=snapshot?.model?.working?.objects;
    if(!Array.isArray(objects)||objects.length===0){
      console.info(KERNEL_MIRROR_SKIPPED_EMPTY,{workspace:this.config.workspaceId,revision,snapshotRevision:snapshot?.revision??null});
      return;
    }
    // The frozen snapshot only describes this revision while revision 0 has not advanced past it.
    // Once it has, nothing in this process knows what the current model is; serving the old snapshot
    // would make PostgreSQL a second authority, so fail loudly instead of fabricating a mirror.
    if(Number(snapshot.revision)!==revision){console.error('KERNEL_MIRROR_UNRECOVERABLE',{workspace:this.config.workspaceId,revision,snapshotRevision:snapshot.revision});return;}
    const definition=projectOntologyModel(snapshot.model,{modelId:this.config.workspaceId,version:String(revision)},{revision,updatedAt:snapshot.updatedAt??new Date().toISOString()});
    validateKernelModel(definition,false);
    const digest=canonicalDigest(definition);
    await this.scoped(tx=>tx.execute(sql`insert into metaontoos_ontology.model_sync_intents(workspace_id,revision,status,payload,digest) values(${this.config.workspaceId},${revision},'pending',${JSON.stringify(definition)}::jsonb,${digest}) on conflict (workspace_id,revision) do nothing`));
  }
  /**
   * Applies pending model-mirror intents to Neo4j.
   *
   * D7: the internal channel never names its target after the PostgreSQL revision alone. It appends
   * every internal revision to one reserved draft version, reusing that draft while it exists and
   * creating a new one from the current active published model otherwise. The new workbench writes
   * through kernel commands instead; once the legacy page is retired this channel's only callers are
   * system-internal (recognition adoption, data registration, import).
   */
  async flushModelSync():Promise<{applied:number;superseded:number;failed:number}>{
    const kernel=this.config.ontologyKernel;if(!kernel)return {applied:0,superseded:0,failed:0};
    // Two overlapping flushes could each see "no internal draft yet" and create different versions
    // for the same channel, so flushes are serialized per workspace inside this process.
    const prior=modelSyncFlushes.get(this.channelKey)?.catch(()=>{}),next=(prior??Promise.resolve()).then(()=>this.applyModelSync());
    modelSyncFlushes.set(this.channelKey,next);
    try{return await next;}finally{if(modelSyncFlushes.get(this.channelKey)===next)modelSyncFlushes.delete(this.channelKey);}
  }
  private async applyModelSync():Promise<{applied:number;superseded:number;failed:number}>{
    // Every database step runs in its own short workspace-scoped transaction: without
    // `set_config` the row-level policies hide these rows entirely, and holding one transaction
    // across the kernel calls would keep a workspace connection open for a network round trip.
    const pending=await this.scoped(tx=>tx.execute(sql`select revision,attempts,payload from metaontoos_ontology.model_sync_intents where workspace_id=${this.config.workspaceId} and status='pending' order by revision`)) as unknown as {revision:string|number;attempts:number;payload:ModelDefinition|null}[];
    if(!pending.length)return {applied:0,superseded:0,failed:0};
    const store=this.store(),current=await this.currentRevision();
    // Resolve one target for the whole batch: a backlog must append to the same draft version.
    let draftVersion:string|null=null;
    const fresh=pending.filter(row=>Number(row.revision)>=current);
    if(fresh.length){
      const existing=await this.internalDraft();
      if(existing)draftVersion=existing.version;
      else{
        const version=internalDraftVersionName(Number(fresh[0]!.revision));
        // A published/user model already using the reserved name would make future appends silent
        // no-ops in the graph; fail the flush (and surface it in the mirror status) instead.
        const collision=await store.transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId:this.config.workspaceId,version}));
        if(collision)throw new DomainError('内部模型变更版本已被占用，请人工核对内核目录。',409,'KERNEL_REVISION_CONFLICT');
        draftVersion=version;
      }
    }
    let applied=0,superseded=0,failed=0;
    for(const row of pending){
      const revision=Number(row.revision),attempts=Number(row.attempts);
      // The kernel mirrors the current model, not its history: an intent older than the current
      // revision is superseded rather than replayed with today's content under yesterday's number.
      if(revision<current){if(await this.claimIntent(revision,attempts)){await this.finishIntent(revision,'applied',null);superseded++;}continue;}
      // A write flush and a start-up flush can overlap; only the claim winner touches the kernel.
      if(!await this.claimIntent(revision,attempts))continue;
      try{
        const version=draftVersion!;
        // Intents written under I1c carry the projected definition; older ones fall back to the
        // snapshot, which those deployments still write.
        let definition:ModelDefinition;
        if(row.payload)definition=retargetInternalDefinition(row.payload,this.config.workspaceId,version);
        else{
          const [snapshotRow]=await this.scoped(tx=>tx.execute(sql`select snapshot->'model' as model,snapshot->>'updatedAt' as updated_at from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`)) as unknown as {model:unknown;updated_at:string|null}[];
          definition=projectOntologyModel(snapshotRow.model as never,{modelId:this.config.workspaceId,version},{revision,updatedAt:snapshotRow.updated_at??new Date().toISOString()});
        }
        validateKernelModel(definition,false);
        // The version participates in canonicalDigest, so the final digest is computed after the
        // queued definition was re-pointed at the resolved internal draft version.
        const digest=canonicalDigest(definition);
        await store.transaction(this.config.workspaceId,true,tx=>tx.saveModel({definition,revision,status:'draft',digest}));
        await this.finishIntent(revision,'applied',null,digest);applied++;
      }catch(error){
        failed++;await this.finishIntent(revision,attempts+1>=5?'failed':'pending',String((error as Error)?.message??error).slice(0,500));
      }
    }
    if(applied&&draftVersion)internalDrafts.set(this.channelKey,draftVersion);
    return {applied,superseded,failed};
  }
  private get channelKey():string{return `${this.config.ontologyKernel?.namespace??''}/${this.config.workspaceId}`;}
  /** Kernel directory pages, bounded; `null` means the configured adapter cannot browse the catalog. */
  private async kernelDirectory():Promise<ModelRecord[]|null>{
    const store=this.store(),collected:ModelRecord[]=[];
    for(;;){
      const result=await store.transaction(this.config.workspaceId,false,tx=>typeof tx.listModels==='function'?tx.listModels({offset:collected.length,limit:INTERNAL_DRAFT_SCAN_PAGE_SIZE}):Promise.resolve(null));
      if(!result)return collected.length?collected:null;
      if(!Number.isSafeInteger(result.total)||result.total<0)throw new DomainError('内核模型目录分页信息无效，请人工核对内核存储。',503,'KERNEL_NOT_READY');
      // ADR 0024 makes hundreds of type versions normal, so the ceiling is high; above it an audit is
      // genuinely required and a silent truncation could pick the wrong internal draft.
      if(result.total>INTERNAL_DRAFT_SCAN_LIMIT)throw new DomainError(`内核模型目录包含 ${result.total} 个版本，超过内部变更通道扫描上限 ${INTERNAL_DRAFT_SCAN_LIMIT}，请先审计模型版本。`,503,'KERNEL_NOT_READY');
      if(collected.length>=result.total)return collected;
      // An empty page before `total` is a protocol failure: returning the partial directory would
      // silently omit the internal draft and make the channel guess a target version.
      if(!result.items.length)throw new DomainError('内核模型目录分页不完整，无法确定内部变更通道版本，请人工核对内核存储。',503,'KERNEL_NOT_READY');
      collected.push(...result.items);
      if(collected.length>=result.total)return collected;
    }
  }
  /** The reserved draft the internal channel currently appends to, if one exists. */
  private async internalDraft(modelId:string=this.config.workspaceId):Promise<{version:string;record:ModelRecord}|null>{
    const key=`${this.channelKey}/${modelId}`,cached=internalDrafts.get(key);
    if(cached!==undefined){
      const record=await this.store().transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId,version:cached}));
      if(record&&record.status==='draft'&&!isPromotedInternalDraft(record.definition))return {version:cached,record};
      internalDrafts.delete(key);
    }
    // Exact draft lookup first: catalog-wide directory reads carry every definition and make a
    // plain registration-head read take 17s on a 600+ version workspace.
    const store=this.store();
    const drafts=await store.transaction(this.config.workspaceId,false,tx=>typeof tx.listInternalDrafts==='function'?tx.listInternalDrafts(modelId):Promise.resolve(null));
    if(drafts!==null){
      const live:{version:string;record:ModelRecord}[]=[];
      for(const version of drafts){
        const record=await store.transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId,version}));
        if(record&&record.status==='draft'&&!isPromotedInternalDraft(record.definition))live.push({version,record});
      }
      if(live.length>1)throw new DomainError(`模型 ${modelId} 存在多个内部草稿，无法确定内部变更通道版本，请先审计。`,503,'KERNEL_NOT_READY');
      if(live.length===1){internalDrafts.set(key,live[0]!.version);return live[0]!;}
      return null;
    }
    const directory=await this.kernelDirectory();
    if(!directory)return null;
    const selected=selectInternalDraft(directory,modelId);
    if(selected)internalDrafts.set(key,selected.version);
    return selected;
  }
  /** The model currently published as active; pointer moves do not move PostgreSQL's revision counter. */
  private async activeModelRecord(modelId:string=this.config.workspaceId):Promise<ModelRecord|null>{
    const store=this.store();
    const ref=await store.transaction(this.config.workspaceId,false,tx=>typeof tx.getActiveModel==='function'?tx.getActiveModel(modelId):Promise.resolve(null));
    if(!ref)return null;
    return store.transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId:ref.modelId,version:ref.version}));
  }
  /**
   * The active published model, proven before it is served (#94).
   *
   * `activeModelRecord` intentionally accepts any status because the draft head may observe a
   * pointer that a concurrent publish just moved. A published read cannot: it must prove that the
   * record it serves is a formal model, and a pointer without a record or a non-published record is
   * an explicit error instead of a fallback to the draft head.
   */
  private async activePublishedRecord():Promise<ModelRecord|null>{
    const store=this.store();
    const ref=await store.transaction(this.config.workspaceId,false,tx=>typeof tx.getActiveModel==='function'?tx.getActiveModel(this.config.workspaceId):Promise.resolve(null));
    if(!ref)return null;
    const record=await store.transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId:ref.modelId,version:ref.version}));
    if(!record)throw new DomainError('内核活动模型记录缺失，请人工核对内核目录。',404,'MODEL_NOT_FOUND');
    if(record.status!=='published')throw new DomainError('内核活动模型不是正式版本，请人工核对内核目录。',409,'MODEL_NOT_PUBLISHED');
    return record;
  }
  /** Proves the kernel already holds the content this PostgreSQL revision describes. */
  private async kernelProof(expected:string,revision:number):Promise<ModelRecord|null>{
    const draft=await this.internalDraft();
    if(draft?.record.digest===expected)return draft.record;
    const active=await this.activeModelRecord();
    if(active?.digest===expected)return active;
    // Pre-1.4 mirrors were keyed by the PostgreSQL revision; keep reading them until closed.
    const legacy=await this.store().transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId:this.config.workspaceId,version:String(revision)}));
    return legacy?.digest===expected?legacy:null;
  }
  /** Wait briefly for the asynchronous mirror, then fail loudly instead of serving a stale model. */
  private async waitForChannelRecord(version:string,revision:number):Promise<ModelRecord>{
    const store=this.store();
    for(let attempt=0;attempt<3;attempt++){
      const record=await store.transaction(this.config.workspaceId,false,tx=>tx.getModel({modelId:this.config.workspaceId,version}));
      if(record&&record.revision>=revision)return record;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw new DomainError('本体镜像尚未同步到当前修订，请稍后重试。',503,'KERNEL_NOT_READY');
  }
  /** Publication target for the legacy publish route: the internal draft mirroring the current revision. */
  async internalChannelVersion():Promise<{modelId:string;version:string;digest:string}|null>{
    if(!this.config.ontologyKernel)return null;
    const draft=await this.internalDraft();
    return draft?{modelId:this.config.workspaceId,version:draft.version,digest:draft.record.digest}:null;
  }
  /** Whether the kernel mirror matches the authoritative snapshot. */
  async reconcileModelSync():Promise<{pending:number;inSync:boolean}>{
    const [pendingRow]=await this.scoped(tx=>tx.execute(sql`select count(*)::int as n from metaontoos_ontology.model_sync_intents where workspace_id=${this.config.workspaceId} and status<>'applied'`)) as unknown as {n:number}[];
    const pending=Number(pendingRow?.n??0),kernel=this.config.ontologyKernel;
    if(!kernel||pending)return {pending,inSync:false};
    const [row]=await this.scoped(tx=>tx.execute(sql`select w.revision as revision,w.snapshot->'model' as model,w.snapshot->>'updatedAt' as updated_at,i.digest as digest from metaontoos_ontology.workspaces w left join metaontoos_ontology.model_sync_intents i on i.workspace_id=w.id and i.revision=w.revision where w.id=${this.config.workspaceId}`)) as unknown as {revision:string|number;model:unknown;updated_at:string|null;digest:string|null}[];
    if(!row)return {pending,inSync:false};
    const revision=Number(row.revision);
    // With I1c the snapshot is frozen, so the expected digest comes from the intent recorded for
    // this revision; older deployments still derive it from the snapshot.
    const expected=row.digest??(row.model?canonicalDigest(projectOntologyModel(row.model as never,{modelId:this.config.workspaceId,version:String(revision)},{revision,updatedAt:row.updated_at??new Date().toISOString()})):null);
    if(!expected)return {pending,inSync:false};
    return {pending,inSync:Boolean(await this.kernelProof(expected,revision))};
  }
  /**
   * Writes the kernel's current model back into the PostgreSQL snapshot.
   *
   * I1c stops updating that column, so switching a workspace back to PostgreSQL-only mode would
   * otherwise serve whatever model was frozen there at the cutover — a rollback that silently loses
   * every revision since. This is the step that makes the rollback in I3 real, and it is idempotent
   * so a failed drill can simply be run again.
   */
  async restoreSnapshotFromKernel():Promise<{revision:number}>{
    if(!this.config.ontologyKernel)throw new DomainError('未配置语义内核，无需恢复。',409,'KERNEL_NOT_CONFIGURED');
    const [row]=await this.scoped(tx=>tx.execute(sql`select revision,snapshot from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`)) as unknown as {revision:string|number;snapshot:OntologySnapshot}[];
    if(!row)throw new DomainError('当前操作员无权访问此工作区。',403,'FORBIDDEN');
    const revision=Number(row.revision),model=await this.kernelModel(revision,row.snapshot);
    const snapshot:OntologySnapshot={schemaVersion:1,revision,source:'database',updatedAt:new Date().toISOString(),model};
    const encoded=JSON.stringify(snapshot);
    await this.scoped(async tx=>{
      await tx.execute(sql`update metaontoos_ontology.workspaces set snapshot=${encoded}::jsonb where id=${this.config.workspaceId}`);
      await tx.execute(sql`insert into metaontoos_ontology.model_history(workspace_id,revision,snapshot) values(${this.config.workspaceId},${revision},${encoded}::jsonb) on conflict do nothing`);
    });
    return {revision};
  }
  /**
   * Kernel-served model for a revision.
   *
   * Draft head (`source==='head'`): D7 order — (1) the internal draft the outbox appends PostgreSQL
   * revisions to, (2) the active published model (publish/pointer moves are the authority and do not
   * advance PostgreSQL), and (3) the pre-1.4 mirror keyed by the PostgreSQL revision.
   *
   * Published (`source==='published'`, #94): only the active published model. The kernel publish
   * command writes formal object releases to the active record and never to the internal draft, so a
   * published read that resolves the draft head serves a model without those releases and fails with
   * RELEASE_NOT_FOUND although the release exists. A missing active record is an error, never a
   * silent fallback to the draft head (or to the frozen PostgreSQL snapshot).
   */
  private async kernelModel(revision:number,snapshot:OntologySnapshot,source:'head'|'published'='head'):Promise<OntologyModel>{
    if(source==='published'){
      const active=await this.activePublishedRecord();
      if(active)return restoreOntologyModel(active.definition);
      // Bootstrap: nothing has ever been mirrored for this revision and PostgreSQL still holds exactly
      // it — the same narrow window the draft head bootstraps from, never a general fallback.
      if(snapshot.revision===revision){console.warn('KERNEL_PUBLISHED_BOOTSTRAP',{workspace:this.config.workspaceId,revision});return snapshot.model;}
      throw new DomainError('该工作区尚无已发布的语义内核模型。',404,'MODEL_NOT_ACTIVE');
    }
    const store=this.store(),key={modelId:this.config.workspaceId,version:String(revision)};
    // Undefined means the adapter cannot tell; only an explicit `false` proves the mirror is absent.
    const present=await store.transaction(this.config.workspaceId,false,tx=>tx.hasModelRevision?tx.hasModelRevision(key,revision):Promise.resolve(undefined));
    for(let attempt=0;attempt<3;attempt++){
      const draft=await this.internalDraft();
      if(draft)return restoreOntologyModel((await this.waitForChannelRecord(draft.version,revision)).definition);
      const active=await this.activeModelRecord();
      if(active)return restoreOntologyModel(active.definition);
      if(present!==false){
        const record=await store.transaction(this.config.workspaceId,false,tx=>tx.getModel(key));
        if(record)return restoreOntologyModel(record.definition);
      }
      // An explicit absence cannot become present by waiting: nothing will write that legacy key.
      if(present===false)break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    // Bootstrap: nothing has ever been mirrored for this revision and PostgreSQL still holds exactly
    // it, so the snapshot is that revision's model. Any other absence is a real gap: serving the
    // snapshot there would silently make PostgreSQL a second authority, so fail instead.
    if(present!==true&&snapshot.revision===revision){console.warn('KERNEL_MIRROR_BOOTSTRAP',{workspace:this.config.workspaceId,revision});return snapshot.model;}
    throw new DomainError('本体镜像尚未同步到当前修订，请稍后重试。',503,'KERNEL_NOT_READY');
  }
  /** Observable answer to "is the semantic layer actually serving this workspace from the graph?". */
  async kernelMirrorStatus():Promise<{configured:boolean;source:'neo4j'|'pg-bootstrap'|'none';revision:number;digest:string|null;pending:number;inSync:boolean;hasRevision:boolean}>{
    const [row]=await this.scoped(tx=>tx.execute(sql`select w.revision as revision,w.snapshot->'model' as model,w.snapshot->>'updatedAt' as updated_at,i.digest as digest from metaontoos_ontology.workspaces w left join metaontoos_ontology.model_sync_intents i on i.workspace_id=w.id and i.revision=w.revision where w.id=${this.config.workspaceId}`)) as unknown as {revision:string|number;model:unknown;updated_at:string|null;digest:string|null}[];
    const revision=Number(row?.revision??0);
    if(!this.config.ontologyKernel)return {configured:false,source:'none',revision,digest:null,pending:0,inSync:false,hasRevision:false};
    const expected=row?.digest??(row?.model?canonicalDigest(projectOntologyModel(row.model as never,{modelId:this.config.workspaceId,version:String(revision)},{revision,updatedAt:row.updated_at??new Date().toISOString()})):null);
    const proof=expected?await this.kernelProof(expected,revision):null;
    const {pending,inSync}=await this.reconcileModelSync();
    return {configured:true,source:proof?'neo4j':'pg-bootstrap',revision,digest:expected,pending,inSync,hasRevision:proof!==null};
  }
  private store():Neo4jKernelStore{return this.kernelStore??=new Neo4jKernelStore(this.config.ontologyKernel!);}
  private storage():ObjectStoreLike|null{if(this.objectStore)return this.objectStore;const config=this.config.objectStorage;if(!config)return null;return this.objectStore=createObjectStore(config);}
  private scoped<T>(run:(tx:Tx)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      return run(tx);
    });
  }
  private async currentRevision():Promise<number>{
    const [row]=await this.scoped(tx=>tx.execute(sql`select revision from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`)) as unknown as {revision:string|number}[];
    return Number(row?.revision??-1);
  }
  /** Compare-and-set claim: only one caller may apply an intent, and a retry sees a changed count. */
  private async claimIntent(revision:number,attempts:number):Promise<boolean>{
    const claimed=await this.scoped(tx=>tx.execute(sql`update metaontoos_ontology.model_sync_intents set attempts=attempts+1 where workspace_id=${this.config.workspaceId} and revision=${revision} and status='pending' and attempts=${attempts} returning revision`)) as unknown as unknown[];
    return claimed.length>0;
  }
  private finishIntent(revision:number,status:'applied'|'failed'|'pending',error:string|null,digest:string|null=null):Promise<unknown>{
    // The applied digest is the final one (after the definition was re-pointed at the resolved
    // internal draft version); reconciliation compares it with the kernel record digest.
    return this.scoped(tx=>digest===null
      ?tx.execute(sql`update metaontoos_ontology.model_sync_intents set status=${status},applied_at=case when ${status}='applied' then now() else applied_at end,payload=case when ${status}='applied' then null else payload end,last_error=${error} where workspace_id=${this.config.workspaceId} and revision=${revision}`)
      :tx.execute(sql`update metaontoos_ontology.model_sync_intents set status=${status},applied_at=now(),payload=null,last_error=${error},digest=${digest} where workspace_id=${this.config.workspaceId} and revision=${revision}`));
  }
  /**
   * Legacy modeling retirement gate (plan §2.5). Browser user writes must fail here as well as at the
   * HTTP layer, so a second controller cannot bypass the read-only freeze. The internal change
   * channel (`persistRecognitionModel`, outbox flush) deliberately does not call this gate.
   */
  private assertLegacyWritable():void{
    if(legacyModelingMode(this.config)!=='writable')throw new DomainError(LEGACY_MODELING_RETIRED_MESSAGE,410,'LEGACY_MODELING_RETIRED');
  }
  private get kernelMode():boolean{return Boolean(this.config.ontologyKernel);}
  /** Workspace this repository is scoped to; object storage keys are namespaced by it. */
  get workspaceId():string{return this.config.workspaceId;}
  private async transaction<T>(fn:(tx:Tx,snapshot:OntologySnapshot)=>Promise<T>,action:'read'|'write'='write',modelSource:'head'|'published'='head',internalPublishedWrite=false,skipLegacyFullAccess=false):Promise<T> {
    // Published-source writes are reserved for the trusted demo seed/bootstrap state writer: product
    // writes must keep reading the draft head. The flag is never reachable from HTTP input.
    if(modelSource==='published'&&action==='write'&&!internalPublishedWrite)throw new DomainError('发布读取模式不能用于写事务。',500,'INVALID_MODEL_SOURCE');
    try { const committed=await this.db.transaction(async tx=>{
      await tx.execute(sql`SELECT set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      await this.authorize?.(tx,action,this.config);
      await ensureOntologyWorkspace(tx,this.config);
      // Every write takes the workspace lock before any draft lock. Reads never take it: a read lock
      // would make every read (and the `FOR KEY SHARE` authorization read) queue behind an in-flight
      // write or a slow kernel projection, with no consistency gain over the transaction's MVCC
      // snapshot (#88). Only writers serialize here.
      const [workspace]=action==='write'
        ?await tx.select().from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId)).for('update')
        :await tx.select().from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId));
      if(!workspace) throw new DomainError('当前操作员无权访问此工作区。',403,'FORBIDDEN');
      // I1b: reads are served by the kernel when this deployment has one configured. A configured
      // but unavailable kernel fails the read outright — that is the difference between "this
      // deployment does not use the kernel" and "the kernel is down", and only the first may fall
      // back. Writes keep reading PostgreSQL until I1c removes the snapshot.
      // The revision column keeps advancing after I1c even though the JSON snapshot freezes, so the
      // kernel lookup must follow the column, not the snapshot's own field.
      const liveRevision=Number(workspace.revision);
      const route=routeRead('model',{kernel:this.kernelMode,projection:false});
      // #94: published reads resolve the active published record; every other read keeps the draft
      // head. Swapping the order globally would make draft editing serve the last release.
      const model=route.target==='kernel'?await this.kernelModel(liveRevision,workspace.snapshot,modelSource):workspace.snapshot.model;
      const snapshot=route.target==='kernel'?{...workspace.snapshot,revision:liveRevision,model}:workspace.snapshot;
      const result=await fn(tx,snapshot);
      if(this.authorize&&!skipLegacyFullAccess&&includesLegacyData(result))await requireFullDataAccess(tx,this.config);
      return result;
    });
      // Mirroring happens after the commit, so a slow or unreachable kernel never holds the
      // workspace lock or fails the write; the intent stays queued for the next flush.
      if(action==='write'&&this.config.ontologyKernel)void this.flushModelSync().catch(()=>{});
      return committed;
    } catch(error) {
      const cause=(error as {cause?:{code?:string};code?:string});
      if(cause.code==='23505'||cause.cause?.code==='23505') conflict('唯一标识或修订冲突，请重新读取后核对。');
      throw error;
    }
  }
  private draftWhere(id:string) {return and(eq(schema.drafts.workspaceId,this.config.workspaceId),eq(schema.drafts.id,id));}
  private async lockedDraft(tx:Tx,id:string) {
    const [row]=await tx.select().from(schema.drafts).where(this.draftWhere(id)).for('update');
    if(!row) throw new DomainError('创建草稿不存在。',404,'NOT_FOUND');return row;
  }
  private async writeDraft(tx:Tx,draft:ObjectCreationDraft) {
    const [row]=await tx.update(schema.drafts).set({payload:draft,revision:draft.revision}).where(this.draftWhere(draft.id)).returning();
    await tx.insert(schema.draftHistory).values({workspaceId:this.config.workspaceId,id:draft.id,revision:draft.revision,payload:draft});
    return row!.payload;
  }
  private async writeModel(tx:Tx,model:OntologyModel,current:OntologySnapshot):Promise<OntologySnapshot> {
    const snapshot:OntologySnapshot={schemaVersion:1,revision:current.revision+1,source:'database',updatedAt:new Date().toISOString(),model};
    await tx.delete(schema.objects).where(eq(schema.objects.workspaceId,this.config.workspaceId));
    if(model.working.objects.length) await tx.insert(schema.objects).values(model.working.objects.map(object=>({workspaceId:this.config.workspaceId,id:object.id,key:object.key,name:object.name,parentId:object.parentId,identifier:object.identifier,description:object.description,definition:object})));
    const [row]=await tx.update(schema.workspaces).set(this.kernelMode?{revision:snapshot.revision}:{revision:snapshot.revision,snapshot}).where(and(eq(schema.workspaces.id,this.config.workspaceId),eq(schema.workspaces.revision,current.revision))).returning();
    if(!row) conflict();
    if(this.kernelMode){
      // I1c: the snapshot stops being written; the kernel is the authority. The intent carries the
      // projected definition because nothing else in PostgreSQL still holds this revision's model.
      // Its version is a placeholder: `flushModelSync` re-points it at the resolved internal draft
      // version and records the final digest (the version participates in canonicalDigest).
      const definition=projectOntologyModel(snapshot.model,{modelId:this.config.workspaceId,version:internalDraftVersionName(snapshot.revision)},{revision:snapshot.revision,updatedAt:snapshot.updatedAt});
      await tx.execute(sql`insert into metaontoos_ontology.model_sync_intents(workspace_id,revision,status,payload,digest) values(${this.config.workspaceId},${snapshot.revision},'pending',${JSON.stringify(definition)}::jsonb,${canonicalDigest(definition)}) on conflict (workspace_id,revision) do nothing`);
      return snapshot;
    }
    await tx.insert(schema.modelHistory).values({workspaceId:this.config.workspaceId,revision:snapshot.revision,snapshot});
    // Same transaction as the model write: the mirror can lag, but an intent can never be lost.
    await tx.execute(sql`insert into metaontoos_ontology.model_sync_intents(workspace_id,revision,status) values(${this.config.workspaceId},${snapshot.revision},'pending') on conflict (workspace_id,revision) do nothing`);
    return row.snapshot;
  }
  load(modelSource:'head'|'published'='head'):Promise<OntologySnapshot> {return this.transaction(async(_tx,snapshot)=>snapshot,'read',modelSource);}
  /**
   * Explicit read-only archive of the frozen PostgreSQL snapshot.
   *
   * This is the only product read that still returns the legacy snapshot, and it is deliberately
   * separate from `load()`: no kernel projection, no head resolution, no bootstrap and no write.
   * The snapshot is returned exactly as frozen (its own `revision` is the archived revision, not the
   * live PostgreSQL workspace revision), so it can never be mistaken for the current model. A
   * workspace without a readable frozen snapshot fails explicitly instead of fabricating one.
   */
  async archiveSnapshot():Promise<OntologySnapshot>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      await this.authorize?.(tx,'read',this.config);
      const [row]=await tx.execute(sql`select snapshot from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`) as unknown as {snapshot:OntologySnapshot|null}[];
      const snapshot=row?.snapshot;
      if(!snapshot||snapshot.schemaVersion!==1||!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0||typeof snapshot.updatedAt!=='string'||!Number.isFinite(Date.parse(snapshot.updatedAt))||!snapshot.model||typeof snapshot.model!=='object')throw new DomainError('旧建模归档快照不存在或不可读。',404,'ARCHIVE_SNAPSHOT_UNAVAILABLE');
      // The archive carries the same legacy source rows as the old read; keep full-data authorization
      // (record scope / hidden fields / legacy data masks) identical instead of widening visibility.
      if(this.authorize&&includesLegacyData(snapshot))await requireFullDataAccess(tx,this.config);
      return snapshot;
    });
  }
  /**
   * Read-only registration context: the revision the registration CAS compares against (PostgreSQL
   * workspace revision) plus the current internal working-model head.
   *
   * Head order follows the internal change channel (D7): the reserved `auto-*` draft the outbox is
   * appending to, else the active published model. A workspace without either head is an explicit
   * error instead of a legacy snapshot fallback — data registration must never confirm against a
   * frozen copy. No write, no graph mutation.
   */
  async registrationContext(typeId?:string):Promise<{revision:number;workspaceRevision:number;modelRevision:number;modelId:string;version:string;digest:string;modelVersion:string;modelDigest:string;source:'internal-draft'|'active-published';model:OntologyModel;readAt:string}>{
   if(!this.config.ontologyKernel)throw new DomainError('语义内核未配置，无法读取注册上下文。',503,'KERNEL_NOT_CONFIGURED');
   const modelId=typeId??this.config.workspaceId,snapshot=await this.load(),readAt=new Date().toISOString();
   // A migrated type model may have no lossless `sections.source`; synthesize the checked-in
   // workbench shape from its typed core instead of failing the registration head.
   const typeModel=(definition:Parameters<typeof restoreOntologyModel>[0])=>definition.sections&&typeof definition.sections==='object'&&definition.sections.source?restoreOntologyModel(definition):synthesizeWorkbenchModel(definition);
   // `revision`/`workspaceRevision` are PostgreSQL workspace counters (business metadata);
   // `modelRevision`/`modelVersion`/`modelDigest` are the kernel head the registration CAS uses.
   // They are different counters and must never be substituted for one another.
   const draft=await this.internalDraft(modelId);
   if(draft)return {revision:snapshot.revision,workspaceRevision:snapshot.revision,modelRevision:draft.record.revision,modelId,version:draft.version,digest:draft.record.digest,modelVersion:draft.version,modelDigest:draft.record.digest,source:'internal-draft',model:typeId?typeModel(draft.record.definition):snapshot.model,readAt};
   const active=await this.activeModelRecord(modelId);
   if(active)return {revision:snapshot.revision,workspaceRevision:snapshot.revision,modelRevision:active.revision,modelId,version:active.definition.version,digest:active.digest,modelVersion:active.definition.version,modelDigest:active.digest,source:'active-published',model:typeId?typeModel(active.definition):snapshot.model,readAt};
   throw new DomainError(typeId?'该对象类型没有可登记的模型 head，请先发布对象类型。':'当前工作模型没有可读取的 head，请先发布模型或检查内核同步。',503,'MODEL_HEAD_UNAVAILABLE');
  }
  async queryObject(input:unknown){
    const query=validateObjectQuery(input);
    return this.withBoundObjectReader({objectId:query.objectId,mode:query.mode,...(query.version===undefined?{}:{version:query.version})},async(reader,tx,snapshot)=>{
      // A masked read still requires data-read authorization; hidden fields are projected away
      // instead of refusing the whole page (that refusal is for legacy raw envelopes only).
      const rawHidden=await this.hiddenDataFields(tx);
      assertObjectQueryVisible(query,rawHidden);
      const session=await openObjectStateSession(tx,{scope:this.config,snapshot},reader);
      const result=await queryBoundObject(session?.reader??reader,query);
      // The authorization list may carry display-name tokens for data columns. Map against both
      // the release definition and the projected page so a single missing name source cannot
      // silently normalize to [] and return unmasked values.
      const hiddenIds=projectionHiddenFields([...reader.fields,...result.fields],rawHidden);
      return maskObjectQueryResult(result,hiddenIds,rawHidden);
    },{masked:true});
  }
  /** Hidden field ids for the current actor on the data resource (viewer masks live here). */
  private async hiddenDataFields(tx:Tx):Promise<string[]>{
    const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`) as unknown as {state:SharedState}[];
    if(!row)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
    return dataPermission(row.state,this.config,'read').hiddenFields;
  }
  /** Publication guard probe: does this object type carry any stored platform state (of any version)? */
  async hasObjectState(objectId:string,objectVersion?:string):Promise<boolean>{
    return this.scoped(async tx=>{
      const rows=await tx.execute(sql`select exists(select 1 from metaontoos_data.object_state where workspace_id=${this.config.workspaceId} and object_id=${objectId}${objectVersion===undefined?sql``:sql` and object_version=${objectVersion}`}) as present`) as unknown as {present:boolean}[];
      return rows[0]?.present===true;
    });
  }
  async queryMeasure(input:unknown){
    const b=(input&&typeof input==='object')?input as Record<string,unknown>:{};
    const measureId=b.measureId;if(typeof measureId!=='string'||!measureId.trim()||measureId.length>200)throw new DomainError('度量标识无效。',422,'INVALID_MEASURE_QUERY');
    const mode=b.mode;if(mode!=='draft'&&mode!=='published')throw new DomainError('度量读取模式无效。',422,'INVALID_MEASURE_QUERY');
    const version=b.version;if(version!==undefined&&(typeof version!=='string'||!version.trim()))throw new DomainError('度量版本无效。',422,'INVALID_MEASURE_QUERY');
    const filters=b.filters;if(filters!==undefined&&!Array.isArray(filters))throw new DomainError('度量筛选无效。',422,'INVALID_MEASURE_QUERY');
    // The measure definition must come from the same model version the rows are read from (#94).
    const snapshot=await this.load(mode==='published'?'published':'head');
    const measure=(snapshot.model.working.measures??[]).find(m=>m.id===measureId) as {objectId?:string;propertyId?:string;aggregation?:string;name?:string}|undefined;
    if(!measure)throw new DomainError('度量不存在。',404,'MEASURE_NOT_FOUND');
    const {objectId,propertyId,aggregation}=measure;
    if(typeof objectId!=='string'||!objectId||typeof aggregation!=='string'||!['sum','avg','count','min','max'].includes(aggregation))throw new DomainError('度量定义无效。',422,'INVALID_MEASURE');
    if(aggregation!=='count'&&(typeof propertyId!=='string'||!propertyId))throw new DomainError('度量定义无效。',422,'INVALID_MEASURE');
    const name=typeof measure.name==='string'&&measure.name?measure.name:measureId;
    const base={objectId,mode,...(version===undefined?{}:{version}),...(filters===undefined?{}:{filters})};
    if(aggregation==='count'&&!propertyId){
      const result=await this.queryObject(base);
      return {measureId,name,objectId,aggregation,value:String(result.matchingCount),matchingCount:result.matchingCount,mode,modelVersion:result.modelVersion,revision:result.revision};
    }
    const result=await this.queryObject({...base,aggregates:[{propertyId,op:aggregation}]});
    const value=aggregation==='sum'?result.sums[propertyId!]:result.aggregates[`${aggregation}:${propertyId}`];
    return {measureId,name,objectId,aggregation,propertyId,value,matchingCount:result.matchingCount,mode,modelVersion:result.modelVersion,revision:result.revision};
  }
  async lineage(input:unknown):Promise<ObjectLineage>{
    const b=(input&&typeof input==='object')?input as Record<string,unknown>:{};
    const objectId=b.objectId;if(typeof objectId!=='string'||!objectId.trim()||objectId.length>200)throw new DomainError('对象标识无效。',422,'INVALID_LINEAGE');
    const mode=b.mode===undefined?'draft':b.mode;if(mode!=='draft'&&mode!=='published')throw new DomainError('血缘读取模式无效。',422,'INVALID_LINEAGE');
    const version=b.version;if(version!==undefined&&(typeof version!=='string'||!version.trim()))throw new DomainError('血缘版本无效。',422,'INVALID_LINEAGE');
    return this.transaction(async(_tx,snapshot)=>{
      const model=snapshot.model;
      let working:any=model.working,modelVersion:string|null=null;
      if(mode==='published'){
        const releases=formalObjectReleases(model,objectId);
        const release=version?releases.find(r=>r.version===version):releases.at(-1);
        if(!release||release.deleted)throw new DomainError('指定正式版本不可读取。',404,'RELEASE_NOT_FOUND');
        working=release.snapshot??{};modelVersion=release.version;
      }
      const object=(working.objects??[]).find((o:any)=>o.id===objectId);
      if(!object)throw new DomainError('本体不存在。',404,'OBJECT_NOT_FOUND');
      const bindings=(working.bindings??[]).filter((b:any)=>b.objectId===objectId);
      const measures=(working.measures??[]).filter((m:any)=>m.objectId===objectId);
      const sourceName=(id:unknown)=>{const s=((model as any).sources??[]).find((x:any)=>x.id===id);return typeof s?.name==='string'?s.name:String(id);};
      const properties:ObjectLineageProperty[]=(object.properties??[]).map((p:any)=>{
        const mapped=[] as {sourceName:string;sourceEntity:string;sourceField:string}[];
        for(const binding of bindings)for(const m of (binding.mappings??[]))if(m.propertyId===p.id)mapped.push({sourceName:sourceName(binding.sourceId),sourceEntity:String(binding.sourceEntity??''),sourceField:String(m.sourceField??'')});
        const measuresFor=measures.filter((m:any)=>m.propertyId===p.id).map((m:any)=>({measureId:String(m.id),name:typeof m.name==='string'?m.name:String(m.id),aggregation:String(m.aggregation)}));
        return {propertyId:p.id,name:typeof p.name==='string'?p.name:String(p.id),type:typeof p.type==='string'?p.type:'string',origin:typeof p.origin==='string'?p.origin:'source',sources:mapped,measures:measuresFor};
      });
      return {objectId,objectName:typeof object.name==='string'?object.name:objectId,mode,modelVersion,revision:snapshot.revision,properties};
    },'read',mode==='published'?'published':'head');
  }
  /** Recognition shares the authorization and workspace lock of every model mutation. */
  withRecognitionTransaction<T>(fn:(tx:Tx,snapshot:OntologySnapshot,scope:RuntimeConfig)=>Promise<T>,action:'read'|'write'='write',dataAction:'read'|'write'='read'):Promise<T>{return this.transaction(async(tx,snapshot)=>{if(this.authorize){await requireFullDataAccess(tx,this.config);if(dataAction==='write')await requireFullDataAccess(tx,this.config,'write');}return fn(tx,snapshot,this.config);},action);}
  /**
   * Read-only recognition planning transaction.
   *
   * Kernel-first adoption must read the task/candidates/sources without bootstrapping a workspace,
   * locking the workspace row, reading the legacy snapshot or enqueueing any mirror intent. This
   * opens an authorized, workspace-scoped transaction that only exposes the PostgreSQL revision
   * (business metadata) and the caller's read scope. It writes nothing.
   */
  withRecognitionPlanTransaction<T>(fn:(tx:Tx,scope:RuntimeConfig,workspaceRevision:number)=>Promise<T>,action:'read'|'write'='read'):Promise<T>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      await this.authorize?.(tx,action,this.config);
      if(this.authorize){await requireFullDataAccess(tx,this.config);if(action==='write')await requireFullDataAccess(tx,this.config,'write');}
      const [row]=await tx.execute(sql`select revision from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`) as unknown as {revision:string|number}[];
      if(!row)throw new DomainError('当前操作员无权访问此工作区。',403,'FORBIDDEN');
      return fn(tx,this.config,Number(row.revision));
    });
  }
  /**
   * Write transaction for kernel-first recognition bookkeeping (adoption receipt + task advance).
   *
   * The kernel is already committed when this runs, so it deliberately does not read the kernel or
   * the legacy snapshot and does not enqueue/flush `model_sync_intents`. It takes the workspace lock
   * before the task row so it cannot interleave with a legacy model write, and it never writes
   * `workspaces.snapshot`.
   */
  withRecognitionRecordTransaction<T>(fn:(tx:Tx,scope:RuntimeConfig,workspaceRevision:number)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      await this.authorize?.(tx,'write',this.config);
      if(this.authorize){await requireFullDataAccess(tx,this.config);await requireFullDataAccess(tx,this.config,'write');}
      const [row]=await tx.execute(sql`select revision from metaontoos_ontology.workspaces where id=${this.config.workspaceId} for update`) as unknown as {revision:string|number}[];
      if(!row)throw new DomainError('当前操作员无权访问此工作区。',403,'FORBIDDEN');
      return fn(tx,this.config,Number(row.revision));
    });
  }
  /**
   * Reader and all scan callbacks are confined to this authorized workspace transaction.
   *
   * A published selection resolves the active published model (#94); draft and default selections
   * keep reading the draft head so editing never sees a stale release.
   */
  withBoundObjectReader<T>(selection:BoundSelection,consume:(reader:BoundObjectReader,tx:Tx,snapshot:OntologySnapshot)=>Promise<T>,options:{masked?:boolean}={}):Promise<T>{
    const captured=structuredClone(selection);
    return this.transaction(async(tx,snapshot)=>{
      let active=true;const assertActive=()=>{if(!active)throw new DomainError('来源读取事务已经结束。',409,'BOUND_READER_CLOSED');};
      try{return await consume(await this.boundReader(tx,snapshot,captured,assertActive,options.masked===true),tx,snapshot);}
      finally{active=false;}
    },'read',captured.mode==='published'?'published':'head',false,options.masked===true);
  }
  private boundReader(tx:Tx,snapshot:OntologySnapshot,selection:BoundSelection,assertActive:()=>void=()=>{},masked=false){
    const assertDataRead=masked
      // Masked release reads authorize per field in the caller; the full-data refusal applies only
      // to legacy envelopes that cannot project columns.
      ?async()=>{if(this.authorize)await this.authorize(tx,'read',this.config);}
      :async()=>{if(this.authorize)await requireFullDataAccess(tx,this.config);};
    return openBoundObjectReader(tx,{scope:this.config,snapshot,assertActive,assertDataRead},selection);
  }
  /**
   * Trusted bootstrap only: open the platform-state session for a published object with write
   * admission, so a seed can persist explicit initial state (`expectedRevision: 0`) for the frozen
   * source rows. Product writes go through the application/command paths; this method exists for
   * the demo seed/bootstrap tooling and never by itself authorizes an HTTP caller.
   */
  withObjectStateWriter<T>(selection:BoundSelection,consume:(tx:Tx,session:ObjectStateSession,snapshot:OntologySnapshot)=>Promise<T>):Promise<T>{
    const captured=structuredClone(selection);
    return this.transaction(async(tx,snapshot)=>{
      const reader=await this.boundReader(tx,snapshot,captured);
      const session=await openObjectStateSession(tx,{scope:this.config,snapshot},reader,{mode:'write',assertWrite:async()=>{if(this.authorize)await requireFullDataAccess(tx,this.config,'write');}});
      if(!session)throw new DomainError('该正式版本没有启用平台状态身份规则，无法初始化平台状态。',409,'STATE_IDENTITY_UNAVAILABLE');
      return consume(tx,session,snapshot);
    },'write','published',true);
  }
  persistRecognitionModel(tx:Tx,model:OntologyModel,current:OntologySnapshot):Promise<OntologySnapshot>{validateTransition(current.model,model);return this.writeModel(tx,model,current);}
  private modelingContext() {return {secret:this.config.apiToken,workspaceId:this.config.workspaceId};}
  command(command:ModelingCommand,revision:number):Promise<OntologySnapshot> {
    this.assertLegacyWritable();
    const captured=structuredClone(command);
    return this.transaction(async(tx,current)=>{
      assertRevision(current.revision,revision);const model=applyModelingCommand(current,captured,this.modelingContext());
      if(captured.type==='publish-object'&&!model.releases.at(-1)!.deleted){
        const reader=await this.boundReader(tx,{...current,model},{objectId:captured.objectId,mode:'draft'});
        if(reader.sources.some(source=>source.kind==='file'&&(source.status!=='available'||!source.complete)))throw new DomainError('绑定文件数据不完整，无法固定发布来源。',422,'DATA_NOT_STORED');
        const release=model.releases.at(-1)!;
        release.boundFilePins=[];
        for(const source of reader.sources.filter(source=>source.kind==='file')){
          const file=source.file!,pin={provider:'local-file' as const,taskId:file.taskId,fileId:file.fileId,dataSetId:file.dataSetId!,sha256:file.sha256,sheet:source.sourceEntity,adoptedAt:file.adoptedAt,range:file.tableSelections![0]};
          for(const binding of (release.snapshot.bindings??[]) as Record<string,any>[])if(source.bindingIds.includes(String(binding.id)))release.boundFilePins.push({bindingId:String(binding.id),sourceId:String(binding.sourceId),sourceEntity:String(binding.sourceEntity),assetRef:structuredClone(pin)});
        }
        const information=await this.readLocalSources(tx,{...current,model},captured.objectId),source=information.objects[0];
        source.storage.fields=structuredClone(model.working.objects.find(object=>object.id===captured.objectId)!.properties);source.propertyCount=source.storage.fields.length;
        for(const file of source.files){file.dataSetId=sourceDataSetId(file);if(!await dataSetExists(tx,this.config.workspaceId,file.dataSetId))throw new DomainError('文件解析数据尚未入库，请完成数据补录后再发布。',422,'DATA_NOT_STORED');}
        model.releases.at(-1)!.localSource=source;
      }
      return this.writeModel(tx,model,current);
    });
  }
  check(target:PublicationTarget) {const captured=structuredClone(target);return this.transaction(async(_tx,current)=>checkPublication(current,captured,this.modelingContext()),'read');}
  preview(request:DataPreviewRequest) {const captured=structuredClone(request);return captured?.mode==='draft'?this.draftPreview(captured):this.localPreview(captured);}
  private async draftPreview(request:DataPreviewRequest){
    const result=await this.transaction(async(tx,current)=>{
      const result=previewData(current,request);
      if(['unbound','object-missing'].includes(result.status))return result;
      const reader=await this.boundReader(tx,current,{objectId:request.objectId,mode:'draft'});
      const registered=result.sources;result.sources=[];
      for(const source of reader.sources){
        const rows=source.status==='available'?await reader.readPage(source.key,{offset:0,limit:request.limit??50}):[];
        const missingFields=[...new Set([...source.missingFields,...rows.flatMap(row=>row.missingFields)])];
        const status=source.status==='unavailable'?'unavailable':missingFields.length?'missing-field':source.totalRows===0?'empty':'available';
        result.sources.push({...registered.find(preview=>preview.bindingId===source.key)!,status,message:source.error??'读取规范持久化来源。',missingFields,rows,totalRows:source.complete?source.totalRows:null,complete:source.complete});
      }
      result.status=result.sources.some(s=>s.status==='unavailable')?'unavailable':result.sources.some(s=>s.status==='missing-field')?'missing-field':result.sources.every(s=>s.status==='empty')?'empty':'available';
      return result;
    },'read');
    return this.transaction(async(_tx,current)=>{if(current.revision!==result.revision)throw new DomainError('本体定义已变化，请刷新后重新读取预览。',409,'PREVIEW_STALE');return result;},'read');
  }
  private async localPreview(request:DataPreviewRequest){
    if(request?.mode==='local')validateLocalPreviewRequest(request);
    else{
      if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).some(key=>!['objectId','mode','version','limit','pagination'].includes(key)))throw new DomainError('预览请求无效。');
      validateLocalPreviewRequest({objectId:request.objectId,mode:'local',...(request.limit===undefined?{}:{limit:request.limit}),...(request.pagination===undefined?{}:{pagination:request.pagination})});
    }
    const published=request?.mode!=='local';
    const result=await this.transaction(async(tx,current)=>{
      if(this.authorize)await requireFullDataAccess(tx,this.config);
      const base=published?previewData(current,request):undefined;
      if(base&&(base.status==='unpublished'||base.status==='object-missing'))return base;
      const release=published?formalObjectReleases(current.model,request.objectId).find(release=>release.version===base!.modelVersion):undefined;
      const dataSets:StoredDataSetCache=new Map();
      const information=await this.readLocalSources(tx,current,request.objectId,release,dataSets);
      // File-backed objects have one canonical dataset path, not an appended second source copy.
      if(base&&!information.objects[0].files.length)return information.objects[0].boundDataComplete===false?{...base,status:'unavailable' as const,message:'来源覆盖不完整，无法确认完整数据。'}:base;
      const data=await previewStoredData(tx,this.config.workspaceId,information,request.pagination,request.limit,dataSets);
      if(information.objects[0].boundDataComplete===false){data.status='unavailable';data.message='来源覆盖不完整或存在重叠范围；本预览无法确认完整联合行数。';}
      return base?{...data,mode:'published' as const,modelVersion:base.modelVersion,message:`所选正式版本关联的数据库数据。${data.message}`} :data;
    },'read',published?'published':'head');
    // Recheck revocation/revision before returning any rows.
    return this.transaction(async(_tx,current)=>{if(current.revision!==result.revision)throw new DomainError('本体定义已变化，请刷新后重新读取预览。',409,'PREVIEW_STALE');return result;},'read',published?'published':'head');
  }
  localSources(objectId?:string) {return this.transaction(async(tx,current)=>{if(this.authorize)await requireFullDataAccess(tx,this.config);return this.readLocalSources(tx,current,objectId);},'read');}
  /** Idempotently bind already-adopted file datasets to their object definitions. */
  bindAdoptedFiles(){return this.transaction(async(tx,current)=>{
    const information=await this.readLocalSources(tx,current);
    const datasets=new Map<string,any>();
    for(const object of information.objects)for(const file of object.files){
      const id=file.dataSetId??sourceDataSetId(file);
      if(!datasets.has(id))datasets.set(id,(await storedDataSet(tx,this.config.workspaceId,id))?.metadata??{});
    }
    const captured=information.objects.map(object=>({objectId:object.objectId,files:object.files.map(file=>{
      const id=file.dataSetId??sourceDataSetId(file),metadata=datasets.get(id),sheets=file.tableSheets??file.storedTables?.map(table=>table.sheet)??[];
      const tables:any[]=(metadata?.tables??[]).filter((table:any)=>sheets.includes(table.sheet)).map((table:any)=>({...table,rows:[]}));
      return {...file,tables:file.tables.length?file.tables:tables as any};
    })}));
    const next=ensureFileBindings(current.model,captured);
    if(JSON.stringify(next)===JSON.stringify(current.model))return current;
    return this.writeModel(tx,next,current);
  });}
  private async readLocalSources(tx:Tx,current:OntologySnapshot,objectId?:string,release?:OntologyRelease,dataSets:StoredDataSetCache=new Map()){
    const selected=release?structuredClone((release.snapshot.objects??[]) as OntologyObject[]):undefined;
    if(selected)current={...current,model:{...current.model,working:{...current.model.working,objects:selected}}};
    if(objectId!==undefined&&(typeof objectId!=='string'||!objectId.trim()||objectId.length>200))throw new DomainError('本体标识格式无效。');
    if(objectId!==undefined&&!current.model.working.objects.some(object=>object.id===objectId))throw new DomainError('本体不存在。',404,'NOT_FOUND');
    const objectFilter=objectId===undefined?sql`true`:sql`a.result->'adopted' @> ${JSON.stringify([{kind:'object',id:objectId}])}::jsonb`;
    let adoptions=await tx.execute(sql`select (a.result-'snapshot')||jsonb_build_object('snapshot',jsonb_build_object('updatedAt',a.result#>'{snapshot,updatedAt}')) as result,case when a.result ? 'localSources' and not jsonb_path_exists(a.result,'$.localSources[*].files[*] ? (!exists(@.tableSheets) || !exists(@.textBlockIds))') then null else t.payload end as task from metaontoos_ontology.recognition_adoptions a join metaontoos_ontology.recognition_tasks t on t.workspace_id=a.workspace_id and t.id=a.task_id where a.workspace_id=${this.config.workspaceId} and ${objectFilter}`) as unknown as LocalSourceAdoption[];
    if(release)adoptions=adoptions.filter(adoption=>Number.isFinite(Date.parse(release.publishedAt??''))&&Date.parse(adoption.result.snapshot.updatedAt)<=Date.parse(release.publishedAt!));
    const drafts=(await tx.select({payload:schema.drafts.payload}).from(schema.drafts).where(and(eq(schema.drafts.workspaceId,this.config.workspaceId),objectId===undefined?undefined:sql`${schema.drafts.payload}->>'objectId'=${objectId}`))).map(row=>row.payload);
    const attachments=await tx.execute(sql`select task_id as "taskId",id as "fileId",sha256 from metaontoos_ontology.recognition_attachments where workspace_id=${this.config.workspaceId}`) as unknown as {taskId:string;fileId:string;sha256:string}[];
    const storedObjects=(await tx.select({definition:schema.objects.definition}).from(schema.objects).where(and(eq(schema.objects.workspaceId,this.config.workspaceId),objectId===undefined?undefined:eq(schema.objects.id,objectId)))).map(row=>row.definition);
    const columns=await tx.execute(sql`select column_name as name,data_type as type,(is_nullable='YES') as nullable from information_schema.columns where table_schema='metaontoos_ontology' and table_name='objects' order by ordinal_position`) as unknown as {name:string;type:string;nullable:boolean}[];
    const information=localSourceInformation(current,adoptions,release?drafts.filter(draft=>Date.parse(draft.updatedAt)<=Date.parse(release.publishedAt??'')):drafts,attachments,{objects:selected??storedObjects,columns},objectId);
    if(release?.localSource){const source=structuredClone(release.localSource);source.files=source.files.map(file=>({...file,available:attachments.some(attachment=>attachment.taskId===file.taskId&&attachment.fileId===file.fileId&&attachment.sha256===file.sha256)}));information.objects=[source];}
    const boundSourceKeys=new Map<string,Set<string>>();
    for(const object of information.objects){
      const reader=await this.boundReader(tx,current,{objectId:object.objectId,mode:release?'published':'draft',...(release?{version:release.version}:{})});
      boundSourceKeys.set(object.objectId,new Set(reader.sources.filter(source=>source.kind==='file'&&source.status==='available').map(source=>JSON.stringify([source.dataSetId,source.sourceEntity]))));
      object.boundDataComplete=reader.sources.every(source=>source.status==='available'&&source.complete&&!source.missingFields.length);
      for(const plan of reader.sources.filter(source=>source.kind==='file')){
        if(plan.file&&!object.files.some(file=>sourceDataSetId(file)===plan.file!.dataSetId&&(file.tableSheets??[]).includes(plan.sourceEntity)))object.files.push(plan.file);
      }
      if(object.files.length)object.origin='file';
    }
    if(release){const releaseColumns=await tx.execute(sql`select column_name as name,data_type as type,(is_nullable='YES') as nullable from information_schema.columns where table_schema='metaontoos_ontology' and table_name='workspaces' order by ordinal_position`) as unknown as {name:string;type:string;nullable:boolean}[];information.objects[0].storage={...information.objects[0].storage,table:'metaontoos_ontology.workspaces',columns:releaseColumns};}
    // Receipts are retained evidence, but every advertised table must also belong
    // to the bound fact set before a consumer may add its count to an object total.
    for(const object of information.objects){
     const advertisedRanges=new Map<string,string>();
     for(const file of object.files){
      const id=sourceDataSetId(file);file.dataSetId=id;
      const data=await cachedStoredDataSet(tx,this.config.workspaceId,id,dataSets),sheets=file.tableSheets??file.tables.map(table=>table.sheet);
      file.dataStatus=data?.sha256===file.sha256?'saved':'unavailable';if(file.dataStatus==='saved')file.dataSetId=data!.id;file.storedTables=file.dataStatus==='saved'?data!.metadata.tables.filter(table=>sheets.includes(table.sheet)).map(table=>({sheet:table.sheet,rowCount:table.dataRowCount!,columnCount:table.columnCount})):[];
      if(file.dataStatus!=='saved')object.boundDataComplete=false;
      for(const sheet of sheets){
        const key=JSON.stringify([file.sha256,sheet]),prior=advertisedRanges.get(key);
        if(!boundSourceKeys.get(object.objectId)?.has(JSON.stringify([file.dataSetId,sheet]))||(prior!==undefined&&prior!==file.dataSetId)||data?.metadata.tables.find(table=>table.sheet===sheet)?.scope!=='original')object.boundDataComplete=false;
        advertisedRanges.set(key,file.dataSetId!);
      }
     }
    }
    return information;
  }
  /** Explicit one-time backfill for previously adopted files. Normal previews never call this. */
  async materializeLocalData(){
    const captured=await this.transaction(async(tx,current)=>{
      const information=await this.readLocalSources(tx,current);
      for(const release of formalObjectReleases(current.model).filter(release=>!release.deleted)){
        const historical=await this.readLocalSources(tx,current,release.objectId,release);information.objects.push(...historical.objects);
      }
      const files=[...new Map(information.objects.flatMap(object=>object.files).map(file=>[sourceDataSetId(file),file])).values()],pending=[];
      for(const file of files)if(!await dataSetExists(tx,this.config.workspaceId,sourceDataSetId(file))){
        const [row]=await tx.execute(sql`select sha256,storage_key from metaontoos_ontology.recognition_attachments where workspace_id=${this.config.workspaceId} and task_id=${file.taskId} and id=${file.fileId}`) as unknown as {sha256:string;storage_key:string|null}[];
        if(!row)throw new DomainError('补录所需原文件缺失。',422,'ORIGINAL_UNAVAILABLE');pending.push({file,row});
      }
      return {revision:current.revision,pending};
    });
    const imported=[];
    for(const {file,row} of captured.pending){
      // Prefer the object store when the row was externalised; the bytea column stays as the
      // fallback for rows written before an object store existed.
      const storage=this.storage();
      if(!row.storage_key||!storage)throw new DomainError('补录所需原文件不在对象存储中。',422,'ORIGINAL_UNAVAILABLE');
      const stored=await storage.get(this.config.workspaceId,row.sha256);
      if(!stored)throw new DomainError('补录所需原文件在对象存储中缺失。',422,'ORIGINAL_UNAVAILABLE');
      const bytes=Buffer.from(stored);if(row.sha256!==file.sha256||bytes.length!==file.size||createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw new DomainError('补录原文件完整性校验失败。',422,'ORIGINAL_UNAVAILABLE');
      const parsed=(await parseRecognitionFiles([{name:file.name,base64:bytes.toString('base64')}],{persistRows:true,...(file.tableSelections?.length?{selections:file.tableSelections}:{})})).files[0];
      if(parsed.status!=='parsed')throw new DomainError(parsed.error?.message??'文件补录解析失败。',422,'DATA_IMPORT_FAILED');
      imported.push(await this.transaction(async(tx,current)=>{assertRevision(current.revision,captured.revision);return persistParsedData(tx,this.config.workspaceId,parsed,file.tableSelections,file);}));
    }
    return {importedDataSets:imported.length,ids:imported};
  }
  listDrafts():Promise<ObjectCreationDraft[]> {return this.transaction(async tx=>(await tx.select().from(schema.drafts).where(eq(schema.drafts.workspaceId,this.config.workspaceId)).orderBy(asc(schema.drafts.id))).map(x=>x.payload),'read');}

  private insertDraft(draft:ObjectCreationDraft):Promise<ObjectCreationDraft> {
    this.assertLegacyWritable();
    return this.transaction(async tx=>{
      const [row]=await tx.insert(schema.drafts).values({workspaceId:this.config.workspaceId,id:draft.id,revision:0,payload:draft}).returning();
      await tx.insert(schema.draftHistory).values({workspaceId:this.config.workspaceId,id:draft.id,revision:0,payload:draft});return row!.payload;
    });
  }
  createDraft(parentId=''):Promise<ObjectCreationDraft> {return this.insertDraft(makeDraft(parentId));}
  copyDraft(data:OntologyObject):Promise<ObjectCreationDraft> {return this.insertDraft(copyDraft(data));}
  saveDraft(id:string,input:DraftSaveInput):Promise<ObjectCreationDraft> {this.assertLegacyWritable();return this.transaction(async(tx,snapshot)=>this.writeDraft(tx,saveDraft((await this.lockedDraft(tx,id)).payload,input,snapshot.model)));}
  removeDraft(id:string,revision:number):Promise<ObjectCreationDraft> {this.assertLegacyWritable();return this.transaction(async tx=>this.writeDraft(tx,changeStatus((await this.lockedDraft(tx,id)).payload,revision,'remove')));}
  restoreDraft(id:string,revision:number):Promise<ObjectCreationDraft> {this.assertLegacyWritable();return this.transaction(async tx=>this.writeDraft(tx,changeStatus((await this.lockedDraft(tx,id)).payload,revision,'restore')));}
  completeDraft(id:string,revision:number):Promise<DraftCompletion> {
    this.assertLegacyWritable();
    return this.transaction(async(tx,snapshot)=>{
      const row=await this.lockedDraft(tx,id);
      if(row.payload.status==='completed') {
        if(!row.completionResult || !Number.isSafeInteger(revision)||!([row.completionRevision,row.payload.revision].includes(revision))) conflict();
        return row.completionResult;
      }
      const next=completeDraft(row.payload,revision,snapshot.model);
      const savedSnapshot=await this.writeModel(tx,next.model,snapshot),draft=await this.writeDraft(tx,next.draft);
      const result:DraftCompletion={draft,snapshot:savedSnapshot,objectId:draft.objectId!};
      await tx.update(schema.drafts).set({completionRevision:revision,completionResult:result}).where(this.draftWhere(id));
      return result;
    });
  }
  saveModel(model:OntologyModel,revision:number):Promise<OntologySnapshot> {
    this.assertLegacyWritable();
    const captured=structuredClone(model);
    return this.transaction(async(tx,current)=>{assertRevision(current.revision,revision);validateTransition(current.model,captured);return this.writeModel(tx,captured,current);});
  }
  importModel(model:OntologyModel,revision:number):Promise<OntologySnapshot> {
    this.assertLegacyWritable();
    const captured=structuredClone(model);
    return this.transaction(async(tx,current)=>{
      assertRevision(current.revision,revision);
      const drafts=await tx.select({id:schema.drafts.id}).from(schema.drafts).where(eq(schema.drafts.workspaceId,this.config.workspaceId)).limit(1);
      if(current.revision!==0||!isDeepStrictEqual(current.model,emptyModel())||drafts.length) throw new DomainError('仅允许首次真正空工作区导入。',409,'IMPORT_UNAVAILABLE');
      validateModel(captured);
      // Browser migration carries historical content, never formal publication authority.
      // Preserve every original field as evidence while assigning provenance on the server.
      const importedAt=new Date().toISOString();
      captured.releases=captured.releases.map(release=>({...release,publication:'imported',importProvenance:{kind:'browser-import',importedAt,originalRecord:structuredClone(release)}}));
      return this.writeModel(tx,captured,current);
    });
  }
  async close():Promise<void> {await this.client.end();}
}
