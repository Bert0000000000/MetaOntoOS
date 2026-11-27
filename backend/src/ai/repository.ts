import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {eq,and,or,gt,ilike,sql,asc,desc} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {AiResource,AiCatalog,AiVersion,AiVersionsPage,AiCredentialOption} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import type {AiRuntimeEmployeeList,AiRuntimeEmployeeVersion} from '../../../frontend/packages/workbench/src/contracts/employee-runtime-api.ts';
import type {EmployeeConfig,EmployeeOntologyBinding} from '../../../frontend/packages/workbench/src/contracts/employee-config.ts';
import {createActiveModelReader,type ActiveModelReader} from '../ontology-kernel/model-reader.ts';
import {PlatformKernelService} from '../ontology-kernel/platform-service.ts';
import {AI_RUN_DETAIL_EVENTS,AI_RUN_EVENT_BATCH_LIMIT,AI_RUN_EVENT_BYTES,parseAiRun,parseAiRunEventInput,parseAiRunEventView,type AiRun,type AiRunDetail,type AiRunEventInput,type AiRunPage,type AiRunSummary} from '../../../frontend/packages/workbench/src/contracts/ai-runs.ts';
import {AI_PAGE_ROWS} from '../../../frontend/packages/workbench/src/contracts/ai-limits.ts';
import {pageQuery,cursorCodec,catalogAnchor,versionAnchor,boundedPage} from './pagination.ts';
import {DomainError} from '../ontology/domain.ts';
import {assertSharedAccess,evaluateAccess,checkCredential} from '../shared/domain.ts';
import {assertActorSession,actorSessionAge} from '../shared/actor-session.ts';
import {validateCreate,validateSave,normalizeConfig,resourceId,validateRevision,assertPublishable,assertEmployeePublishable,assertModelParametersSupported,normalizeModelConfig} from './domain.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import {assertPersistedCurrentSession,type PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {AiKind} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import * as schema from './schema.ts';
import {fixedModelBackup} from './model-backup.ts';
import {hasModelExecution} from '../../../frontend/packages/workbench/src/contracts/model-config.ts';
export type Database=PostgresJsDatabase<typeof schema>;
export type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
/**
 * A binding may name any published model version, not only the workspace's current active one.
 * The active reader answers the fast path; the catalog answers historical published versions so a
 * partner release pinned to an older ontology can still be matched without switching the active
 * workspace model.
 */
type EmployeeOntologyLookup={findPublished(identity:PersistedCurrentSessionEvidence|undefined,modelId:string,version:string):Promise<{digest:string}|null>;close?():void|Promise<void>};
class KernelEmployeeOntologyLookup implements EmployeeOntologyLookup{
 private service?:PlatformKernelService;
 constructor(private readonly config:RuntimeConfig){}
 private kernel(){return this.service??=new PlatformKernelService(this.config);}
 async findPublished(identity:PersistedCurrentSessionEvidence|undefined,modelId:string,version:string){const catalog=await this.kernel().catalog(identity);const found=catalog.models.find(model=>model.model.modelId===modelId&&model.model.version===version);return found?{digest:found.model.digest}:null;}
 async close(){await this.service?.close();}
}
/** PostgreSQL returns `timestamptz` in its own text form; contracts carry ISO-8601 UTC. */
const iso=(value:Date|string)=>new Date(value).toISOString();
export class AiRepository{
 protected readonly client:ReturnType<typeof postgres>;protected readonly db:Database;
 private readonly modelReader:ActiveModelReader;private readonly ownsModelReader:boolean;
 private readonly publishedLookup:EmployeeOntologyLookup;private readonly ownsPublishedLookup:boolean;
 constructor(protected readonly config:RuntimeConfig,connection?:{client:ReturnType<typeof postgres>;db:Database},providedReader?:ActiveModelReader,providedLookup?:EmployeeOntologyLookup){this.client=connection?.client??postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=connection?.db??drizzle(this.client,{schema});this.ownsModelReader=providedReader===undefined;this.modelReader=providedReader??createActiveModelReader(config);this.ownsPublishedLookup=providedLookup===undefined;this.publishedLookup=providedLookup??new KernelEmployeeOntologyLookup(config);}
 protected sessionEvidence?:PersistedCurrentSessionEvidence;
 protected bindIdentity(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>){this.sessionEvidence={id:actor.id!,principalId:actor.principalId,email:actor.email!,label:actor.label!,createdAt:actor.createdAt,expiresAt:actor.expiresAt!,sessionAgeMinutes:actor.sessionAgeMinutes!,sessionId:actor.sessionId};}
 forActor(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>):AiRepository{const repository=new AiRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db},this.modelReader,this.publishedLookup);repository.bindIdentity(actor);return repository;}
 /**
  * An employee version is a fixed semantic context. The binding must name a published model
  * version: the active reader validates the current pointer, and the published catalog validates
  * older versions that stay published for existing partner releases. Once published, the stored
  * binding never follows a later active switch.
  */
 private async assertOntologyBinding(binding:EmployeeOntologyBinding):Promise<void>{
  let readerError:unknown;
  try{
   const active=await this.modelReader.readActiveWorkbenchModel(this.sessionEvidence,binding.modelId);
   if(active.modelRef.modelId===binding.modelId&&active.modelRef.version===binding.version)return;
  }catch(error){if(!(error instanceof DomainError))throw error;readerError=error;}
  try{
   const published=await this.publishedLookup.findPublished(this.sessionEvidence,binding.modelId,binding.version);
   if(published)return;
  }catch(error){
   if(error instanceof DomainError&&error.code==='SEMANTIC_UNCONFIGURED')throw new DomainError('语义存储尚未配置，无法校验数字员工的本体绑定。',503,'ONTOLOGY_BINDING_UNAVAILABLE');
   if(readerError instanceof DomainError&&['UNAUTHORIZED','FORBIDDEN'].includes(readerError.code))throw readerError;
   throw error;
  }
  if(readerError instanceof DomainError&&['UNAUTHORIZED','FORBIDDEN'].includes(readerError.code))throw readerError;
  if(readerError instanceof DomainError&&readerError.code==='SEMANTIC_UNCONFIGURED')throw new DomainError('语义存储尚未配置，无法校验数字员工的本体绑定。',503,'ONTOLOGY_BINDING_UNAVAILABLE');
  throw new DomainError(`数字员工绑定的本体 ${binding.modelId}@${binding.version} 不存在或尚未发布。`,422,'ONTOLOGY_BINDING_INVALID');
 }
 private async validateEmployeeOntology(config:EmployeeConfig):Promise<void>{if(config.ontology)await this.assertOntologyBinding(config.ontology);}
 protected get actor(){return this.config.principalId??this.config.operatorId;}
 private allowed(state:SharedState,action:SharedAction){const d=evaluateAccess(state,{subjectId:this.actor,resourceId:'ai',action,sessionAgeMinutes:actorSessionAge(this.config)},false);return d.decision==='allow'&&d.scope==='all'&&!d.hiddenFields.length;}
 protected transaction<T>(action:SharedAction,run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T>{return this.db.transaction(async tx=>{
  await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
  // Always lock authorization before AI rows. Shared commands lock this same row.
  const [row]=await tx.select().from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId)).for('share');
  if(!row)throw new DomainError('共享授权尚未初始化或工作区不可访问。',403,'FORBIDDEN');
  assertActorSession(row.state,this.config);assertSharedAccess(row.state,this.actor,'ai',action);
  if(!this.allowed(row.state,action)||(action!=='read'&&this.config.sharedReadOnly))throw new DomainError('当前身份没有完整的 AI 资源权限。',403,'FORBIDDEN');
  let assertUnexpired:(()=>void)|undefined;
  if(this.config.auth){if(!this.sessionEvidence?.sessionId)throw new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');assertUnexpired=await assertPersistedCurrentSession(tx,row.state,this.config.workspaceId,this.sessionEvidence,{id:this.sessionEvidence.sessionId});}
  const result=await run(tx,row.state);assertUnexpired?.();return result;
 });}
 private view(row:typeof schema.resources.$inferSelect):AiResource{const {workspaceId:_,...value}=row;return {...value,createdAt:iso(value.createdAt),updatedAt:iso(value.updatedAt),draft:normalizeConfig(value.kind,value.draft)} as AiResource;}
 private versionView(row:typeof schema.versions.$inferSelect,kind:AiKind):AiVersion{if(row.kind!==kind)throw new DomainError('版本配置类型不匹配。',422,'INVALID_KIND');const {workspaceId:_,kind:storedKind,...value}=row;return (storedKind!=='method'?{...value,kind:storedKind,at:iso(value.at),config:normalizeConfig(storedKind,value.config)}:{...value,at:iso(value.at),config:normalizeConfig(storedKind,value.config)}) as AiVersion;}
 private credential(state:SharedState,id:string){const check=checkCredential(state,{id,subjectId:this.actor,resourceId:'ai'});if(!check.ok)throw new DomainError('模型凭据引用不可用或不在当前身份与 AI 资源范围内。',403,'CREDENTIAL_UNAVAILABLE');}
 modelCredentials(input:unknown={}):Promise<{credentials:AiCredentialOption[]}>{return this.transaction('read',async(_tx,state)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)throw new DomainError('凭据选项不接受查询参数。');return {credentials:state.credentials.filter(c=>checkCredential(state,{id:c.id,subjectId:this.actor,resourceId:'ai'}).ok).map(({id,name,version})=>({id,name,version}))};});}
 list(input:unknown={}):Promise<AiCatalog>{return this.transaction('read',async(tx,state)=>{
  const query=pageQuery(input),codec=cursorCodec(this.config.apiToken,JSON.stringify(['catalog',this.config.workspaceId,this.actor,query.kind,query.search])),anchor=query.cursor?catalogAnchor(codec.decode(query.cursor)):null,pattern='%'+query.search.replace(/[\\%_]/g,'\\$&')+'%';
  const rows=(await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.kind,query.kind),anchor?or(gt(schema.resources.createdAt,anchor.at),and(eq(schema.resources.createdAt,anchor.at),gt(schema.resources.id,anchor.id))):undefined,query.search?or(ilike(schema.resources.name,pattern),ilike(schema.resources.key,pattern),sql`${schema.resources.draft}->>'description' ilike ${pattern}`):undefined)).orderBy(asc(schema.resources.createdAt),asc(schema.resources.id)).limit(AI_PAGE_ROWS+1)).map(row=>this.view(row));
  const permissions={principalId:this.actor,canWrite:!this.config.sharedReadOnly&&this.allowed(state,'write'),canPublish:!this.config.sharedReadOnly&&this.allowed(state,'publish'),canManage:!this.config.sharedReadOnly&&this.allowed(state,'manage')},page=boundedPage(rows,(resources,nextCursor)=>({...permissions,resources,nextCursor}),row=>codec.encode({at:row.createdAt,id:row.id}));return {...permissions,resources:page.items,nextCursor:page.nextCursor};
 });}
 get(id:string):Promise<AiResource>{return this.transaction('read',async tx=>{const [row]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))));if(!row)throw new DomainError('AI 资源不存在。',404,'NOT_FOUND');return this.view(row);});}
 create(input:unknown):Promise<AiResource>{return this.transaction('write',async(tx,state)=>{const value=validateCreate(input);if(value.kind==='model')this.credential(state,value.config.credentialRef);if(value.kind==='employee')await this.validateEmployeeOntology(value.config);const at=new Date().toISOString(),record:AiResource={id:randomUUID(),key:value.key,kind:value.kind,name:value.name,revision:0,status:'active',publishedVersion:null,draft:value.config,createdAt:at,updatedAt:at,createdBy:this.actor,updatedBy:this.actor} as AiResource;
  const inserted=await tx.insert(schema.resources).values({...record,workspaceId:this.config.workspaceId}).onConflictDoNothing().returning();if(!inserted.length)throw new DomainError('此工作区已存在相同资源标识。',409,'DUPLICATE_KEY');
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:record.id,revision:0,at,actorId:this.actor,action:'create',snapshot:record});return record;});}
 save(id:string,input:unknown):Promise<AiResource>{return this.transaction('write',async(tx,state)=>{const where=and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))),[old]=await tx.select().from(schema.resources).where(where).for('update');
  if(!old)throw new DomainError('AI 资源不存在。',404,'NOT_FOUND');const current=this.view(old),value=validateSave(input,current.draft,current.kind);if(old.revision!==value.revision)throw new DomainError('AI 资源已被修改，输入仍保留；请核对最新版本。',409,'REVISION_CONFLICT');if(old.status!=='active')throw new DomainError('AI 资源已停用。',409,'RESOURCE_DISABLED');
  const draft=value.config;if(current.kind==='model')this.credential(state,(draft as typeof current.draft).credentialRef);if(current.kind==='employee')await this.validateEmployeeOntology(draft as EmployeeConfig);
  const at=new Date().toISOString(),[row]=await tx.update(schema.resources).set({name:value.name,draft,revision:value.revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,value.revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'save',snapshot:record});return record;});}
 private async locked(tx:Tx,id:string,revision?:number){const where=and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))),[row]=await tx.select().from(schema.resources).where(where).for('update');if(!row)throw new DomainError('AI 资源不存在。',404,'NOT_FOUND');if(revision!==undefined&&row.revision!==revision)throw new DomainError('AI 资源已被修改，请读取最新草稿并重新核对。',409,'REVISION_CONFLICT');return {row,where};}
 private active(row:typeof schema.resources.$inferSelect){if(row.status!=='active')throw new DomainError('AI 资源已停用。',409,'RESOURCE_DISABLED');}
 publish(id:string,input:unknown):Promise<AiResource>{return this.transaction('publish',async(tx,state)=>{const {revision}=validateRevision(input);
  // Discover the revision's dependency before taking any model lock, then lock
  // only these resource rows in UUID order. Crossed older-version references
  // cannot invert publication locks. The locked CAS below rejects a changed draft.
  const [candidate]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))));
  if(candidate&&candidate.revision!==revision)throw new DomainError('AI 资源已被修改，请读取最新草稿并重新核对。',409,'REVISION_CONFLICT');
  const draft=candidate?.kind==='model'?normalizeModelConfig(candidate.draft):null;
  const primaryId=resourceId(id).toLowerCase(),ids=new Set([primaryId]);if(draft&&hasModelExecution(draft)&&draft.allowBackup)ids.add(resourceId(draft.backup!.resourceId).toLowerCase());
  // Dependencies need only SHARE: UPDATE there would deadlock with runtime's
  // compatible primary-then-backup reads. Only the published row is mutated.
  for(const lockId of [...ids].sort())await tx.select({id:schema.resources.id}).from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,lockId))).for(lockId===primaryId?'update':'share');
  const {row:old,where}=await this.locked(tx,id,revision);this.active(old);const current=this.view(old),config=current.draft;if(current.kind==='method')assertPublishable(current.draft);else if(current.kind==='employee'){assertEmployeePublishable(current.draft);await this.assertOntologyBinding(current.draft.ontology!);}else {this.credential(state,current.draft.credentialRef);assertModelParametersSupported(current.draft);await fixedModelBackup(tx,state,this.config.workspaceId,this.actor,id,current.draft);}const version=(old.publishedVersion??0)+1,at=new Date().toISOString();if(!Number.isSafeInteger(version))throw new DomainError('版本数量超限。');
  await tx.insert(schema.versions).values({workspaceId:this.config.workspaceId,resourceId:id,version,kind:old.kind,name:old.name,config,at,actorId:this.actor});
  const [row]=await tx.update(schema.resources).set({publishedVersion:version,revision:revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'publish',snapshot:record});return record;});}
 setStatus(id:string,input:unknown):Promise<AiResource>{return this.transaction('manage',async tx=>{const {revision,status}=validateRevision(input,true),{row:old,where}=await this.locked(tx,id,revision);this.view(old);const at=new Date().toISOString();const [row]=await tx.update(schema.resources).set({status,revision:revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'status',snapshot:record});return record;});}
 versions(id:string,input:unknown={}):Promise<AiVersionsPage>{return this.transaction('read',async tx=>{const {row:resource}=await this.locked(tx,id);this.view(resource);const query=pageQuery(input,true),codec=cursorCodec(this.config.apiToken,JSON.stringify(['versions',this.config.workspaceId,this.actor,id])),anchor=query.cursor?versionAnchor(codec.decode(query.cursor)):null;
  const rows=(await tx.select().from(schema.versions).where(and(eq(schema.versions.workspaceId,this.config.workspaceId),eq(schema.versions.resourceId,id),anchor?gt(schema.versions.version,anchor):undefined)).orderBy(asc(schema.versions.version)).limit(AI_PAGE_ROWS+1)).map(version=>this.versionView(version,resource.kind)),page=boundedPage(rows,(versions,nextCursor)=>({versions,nextCursor}),row=>codec.encode(row.version));return {versions:page.items,nextCursor:page.nextCursor};
 });}
 /** Resource resolution only: callers must separately enforce delegated execution constraints. */
 resolvePublishedVersion(id:string,version:number):Promise<AiVersion>{return this.transaction('read',async tx=>{const {row}=await this.locked(tx,id);this.active(row);this.view(row);if(!Number.isSafeInteger(version)||version<1||!row.publishedVersion||version>row.publishedVersion)throw new DomainError('已发布版本不存在。',404,'NOT_FOUND');const [found]=await tx.select().from(schema.versions).where(and(eq(schema.versions.workspaceId,this.config.workspaceId),eq(schema.versions.resourceId,id),eq(schema.versions.version,version)));if(!found)throw new DomainError('已发布版本不存在。',404,'NOT_FOUND');return this.versionView(found,row.kind);});}
 /** Runtime directory reads the published snapshot, never the newer editable draft. */
 runtimeEmployees():Promise<AiRuntimeEmployeeList>{return this.transaction('read',async tx=>{
  const rows=await tx.select({id:schema.resources.id,key:schema.resources.key,name:schema.versions.name,publishedVersion:schema.resources.publishedVersion,config:schema.versions.config,publishedAt:schema.versions.at})
   .from(schema.resources)
   .innerJoin(schema.versions,and(eq(schema.versions.workspaceId,schema.resources.workspaceId),eq(schema.versions.resourceId,schema.resources.id),eq(schema.versions.version,schema.resources.publishedVersion)))
   .where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.kind,'employee'),eq(schema.resources.status,'active'),sql`${schema.resources.publishedVersion} is not null`))
   .orderBy(asc(schema.versions.name),asc(schema.resources.id)).limit(101);
  if(rows.length>100)throw new DomainError('数字员工运行时目录超出上限。',413,'RUNTIME_DIRECTORY_TOO_LARGE');
  return {employees:rows.map(row=>{const config=normalizeConfig('employee',row.config) as EmployeeConfig;return {id:row.id,key:row.key,name:row.name,role:config.role,description:config.description,publishedVersion:row.publishedVersion!,publishedAt:iso(row.publishedAt),ontology:config.ontology??null};})};
 });}
 /** One active immutable employee version for a personal runtime member. */
 runtimeEmployeeVersion(id:string,version:number):Promise<AiRuntimeEmployeeVersion>{return this.resolvePublishedVersion(id,version).then(fixed=>{
  if(fixed.kind!=='employee')throw new DomainError('该资源不是数字员工。',422,'INVALID_KIND');
  return {employeeId:fixed.resourceId,version:fixed.version,name:fixed.name,config:fixed.config,publishedAt:fixed.at,ontology:fixed.config.ontology??null};
 });}
 /** One Team Lead run snapshot plus its append-only event ledger. */
 ingestRunEvents(input:unknown):Promise<{accepted:number;duplicates:number;latestSeq:number}>{return this.transaction('write',async tx=>{
  const events=runEventBatch(input);let accepted=0,duplicates=0,latestSeq=0;
  for(const event of events){
   const [existing]=await tx.select({runId:schema.runEvents.runId}).from(schema.runEvents).where(and(eq(schema.runEvents.workspaceId,this.config.workspaceId),eq(schema.runEvents.eventId,event.eventId))).limit(1);
   if(existing){if(existing.runId!==event.runId)throw new DomainError('运行事件身份冲突。',409,'RUN_EVENT_CONFLICT');duplicates++;continue;}
   const [run]=await tx.select().from(schema.runs).where(and(eq(schema.runs.workspaceId,this.config.workspaceId),eq(schema.runs.id,event.runId))).for('update');
   if(!run){
    if(event.kind!=='run.started')throw new DomainError('运行尚未开始。',409,'RUN_NOT_STARTED');
    const snapshot=event.snapshot;
    const [inserted]=await tx.insert(schema.runs).values({workspaceId:this.config.workspaceId,id:event.runId,actorId:this.actor,hostId:snapshot.hostId,sessionId:snapshot.sessionId,teamId:snapshot.teamId,objective:snapshot.objective,status:snapshot.status,startedAt:snapshot.startedAt,updatedAt:snapshot.updatedAt,endedAt:snapshot.endedAt,latestEventSeq:event.seq,record:snapshot}).onConflictDoNothing().returning({id:schema.runs.id});
    if(!inserted)throw new DomainError('运行身份冲突。',409,'RUN_CONFLICT');
   }else{
    if(event.kind==='run.started')throw new DomainError('运行已开始。',409,'RUN_ALREADY_STARTED');
    if(event.seq<=run.latestEventSeq)throw new DomainError('运行事件序号已过期。',409,'RUN_EVENT_STALE');
    if(event.seq!==run.latestEventSeq+1)throw new DomainError('运行事件序号不连续。',409,'RUN_EVENT_GAP');
    if(['completed','failed','cancelled'].includes(run.status)&&event.snapshot.status!==run.status)throw new DomainError('运行已结束，不能改回活动状态。',409,'RUN_TERMINAL');
    const snapshot=event.snapshot;
    await tx.update(schema.runs).set({objective:snapshot.objective,status:snapshot.status,updatedAt:snapshot.updatedAt,endedAt:snapshot.endedAt,latestEventSeq:event.seq,record:snapshot}).where(and(eq(schema.runs.workspaceId,this.config.workspaceId),eq(schema.runs.id,event.runId)));
   }
   const inserted=await tx.insert(schema.runEvents).values({workspaceId:this.config.workspaceId,runId:event.runId,seq:event.seq,eventId:event.eventId,kind:event.kind,at:event.at,payload:event.payload}).onConflictDoNothing().returning({seq:schema.runEvents.seq});
   if(!inserted.length)throw new DomainError('运行事件序号冲突。',409,'RUN_EVENT_CONFLICT');
   accepted++;latestSeq=event.seq;
  }
  return {accepted,duplicates,latestSeq};
 });}
 listRuns(input:unknown={}):Promise<AiRunPage>{const limit=runQueryLimit(input);return this.transaction('read',async tx=>{
  const rows=await tx.select({record:schema.runs.record}).from(schema.runs).where(eq(schema.runs.workspaceId,this.config.workspaceId)).orderBy(desc(schema.runs.updatedAt),desc(schema.runs.id)).limit(limit);
  const runs=rows.map(row=>runSummary(runRecord(row.record)));return {runs,nextCursor:null};
 });}
 getRun(id:string):Promise<AiRunDetail>{return this.transaction('read',async tx=>{
  const [row]=await tx.select().from(schema.runs).where(and(eq(schema.runs.workspaceId,this.config.workspaceId),eq(schema.runs.id,resourceId(id))));
  if(!row)throw new DomainError('运行记录不存在。',404,'NOT_FOUND');
  const run=runRecord(row.record);
  const rows=await tx.select({eventId:schema.runEvents.eventId,runId:schema.runEvents.runId,seq:schema.runEvents.seq,kind:schema.runEvents.kind,at:schema.runEvents.at,payload:schema.runEvents.payload}).from(schema.runEvents).where(and(eq(schema.runEvents.workspaceId,this.config.workspaceId),eq(schema.runEvents.runId,run.id))).orderBy(desc(schema.runEvents.seq)).limit(AI_RUN_DETAIL_EVENTS);
  const events=rows.reverse().map(event=>{const parsed=parseAiRunEventView({...event,kind:event.kind,at:iso(event.at)});if(!parsed)throw new DomainError('运行事件记录无效。',500,'RUN_EVENT_INVALID');return parsed;});
  return {run,events};
 });}
 async close(){if(this.ownsModelReader)await this.modelReader.close?.();if(this.ownsPublishedLookup)await this.publishedLookup.close?.();await this.client.end();}
}

function runRecord(value:unknown):AiRun{const run=parseAiRun(value);if(!run)throw new DomainError('运行记录无效。',500,'RUN_RECORD_INVALID');return run;}
function runSummary(run:AiRun):AiRunSummary{return {id:run.id,objective:run.objective,status:run.status,startedAt:run.startedAt,updatedAt:run.updatedAt,...(run.endedAt===undefined?{}:{endedAt:run.endedAt}),hostId:run.hostId,sessionId:run.sessionId,...(run.teamId===undefined?{}:{teamId:run.teamId}),memberCount:run.members.length,taskCount:run.tasks.filter(task=>task.status!=='deleted').length,artifactCount:run.artifacts.length,latestEventSeq:run.latestEventSeq};}
export function runQueryLimit(input:unknown):number{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='limit'))throw new DomainError('运行查询参数无效。',422,'INVALID_RUN_QUERY');const value=(input as Record<string,unknown>).limit;if(value===undefined)return 30;const limit=typeof value==='string'&&/^[1-9][0-9]{0,3}$/.test(value)?Number(value):value;if(!Number.isSafeInteger(limit)||Number(limit)<1||Number(limit)>50)throw new DomainError('运行查询参数无效。',422,'INVALID_RUN_QUERY');return Number(limit);}
function runEventBatch(input:unknown):AiRunEventInput[]{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!Object.hasOwn(input,'events')||!Array.isArray((input as Record<string,unknown>).events))throw new DomainError('运行事件批次无效。',422,'INVALID_RUN_EVENTS');const values=(input as {events:unknown[]}).events;if(values.length<1||values.length>AI_RUN_EVENT_BATCH_LIMIT||Buffer.byteLength(JSON.stringify(input))>AI_RUN_EVENT_BYTES)throw new DomainError('运行事件批次超出范围。',413,'RUN_EVENTS_TOO_LARGE');const events=values.map(parseAiRunEventInput);if(events.some(event=>!event))throw new DomainError('运行事件字段无效。',422,'INVALID_RUN_EVENTS');return events as AiRunEventInput[];}
