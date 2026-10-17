import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {eq,and,or,gt,ilike,sql,asc} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {AiResource,AiCatalog,AiVersion,AiVersionsPage,AiCredentialOption} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import type {AiRuntimeEmployeeList,AiRuntimeEmployeeVersion} from '../../../frontend/packages/workbench/src/contracts/employee-runtime-api.ts';
import type {EmployeeConfig} from '../../../frontend/packages/workbench/src/contracts/employee-config.ts';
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
export class AiRepository{
 protected readonly client:ReturnType<typeof postgres>;protected readonly db:Database;
 constructor(protected readonly config:RuntimeConfig,connection?:{client:ReturnType<typeof postgres>;db:Database}){this.client=connection?.client??postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=connection?.db??drizzle(this.client,{schema});}
 protected sessionEvidence?:PersistedCurrentSessionEvidence;
 protected bindIdentity(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>){this.sessionEvidence={id:actor.id!,principalId:actor.principalId,email:actor.email!,label:actor.label!,createdAt:actor.createdAt,expiresAt:actor.expiresAt!,sessionAgeMinutes:actor.sessionAgeMinutes!,sessionId:actor.sessionId};}
 forActor(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>):AiRepository{const repository=new AiRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db});repository.bindIdentity(actor);return repository;}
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
 private view(row:typeof schema.resources.$inferSelect):AiResource{const {workspaceId:_,...value}=row;return {...value,draft:normalizeConfig(value.kind,value.draft)} as AiResource;}
 private versionView(row:typeof schema.versions.$inferSelect,kind:AiKind):AiVersion{if(row.kind!==kind)throw new DomainError('版本配置类型不匹配。',422,'INVALID_KIND');const {workspaceId:_,kind:storedKind,...value}=row;return (storedKind!=='method'?{...value,kind:storedKind,config:normalizeConfig(storedKind,value.config)}:{...value,config:normalizeConfig(storedKind,value.config)}) as AiVersion;}
 private credential(state:SharedState,id:string){const check=checkCredential(state,{id,subjectId:this.actor,resourceId:'ai'});if(!check.ok)throw new DomainError('模型凭据引用不可用或不在当前身份与 AI 资源范围内。',403,'CREDENTIAL_UNAVAILABLE');}
 modelCredentials(input:unknown={}):Promise<{credentials:AiCredentialOption[]}>{return this.transaction('read',async(_tx,state)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)throw new DomainError('凭据选项不接受查询参数。');return {credentials:state.credentials.filter(c=>checkCredential(state,{id:c.id,subjectId:this.actor,resourceId:'ai'}).ok).map(({id,name,version})=>({id,name,version}))};});}
 list(input:unknown={}):Promise<AiCatalog>{return this.transaction('read',async(tx,state)=>{
  const query=pageQuery(input),codec=cursorCodec(this.config.apiToken,JSON.stringify(['catalog',this.config.workspaceId,this.actor,query.kind,query.search])),anchor=query.cursor?catalogAnchor(codec.decode(query.cursor)):null,pattern='%'+query.search.replace(/[\\%_]/g,'\\$&')+'%';
  const rows=(await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.kind,query.kind),anchor?or(gt(schema.resources.createdAt,anchor.at),and(eq(schema.resources.createdAt,anchor.at),gt(schema.resources.id,anchor.id))):undefined,query.search?or(ilike(schema.resources.name,pattern),ilike(schema.resources.key,pattern),sql`${schema.resources.draft}->>'description' ilike ${pattern}`):undefined)).orderBy(asc(schema.resources.createdAt),asc(schema.resources.id)).limit(AI_PAGE_ROWS+1)).map(row=>this.view(row));
  const permissions={principalId:this.actor,canWrite:!this.config.sharedReadOnly&&this.allowed(state,'write'),canPublish:!this.config.sharedReadOnly&&this.allowed(state,'publish'),canManage:!this.config.sharedReadOnly&&this.allowed(state,'manage')},page=boundedPage(rows,(resources,nextCursor)=>({...permissions,resources,nextCursor}),row=>codec.encode({at:row.createdAt,id:row.id}));return {...permissions,resources:page.items,nextCursor:page.nextCursor};
 });}
 get(id:string):Promise<AiResource>{return this.transaction('read',async tx=>{const [row]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))));if(!row)throw new DomainError('AI 资源不存在。',404,'NOT_FOUND');return this.view(row);});}
 create(input:unknown):Promise<AiResource>{return this.transaction('write',async(tx,state)=>{const value=validateCreate(input);if(value.kind==='model')this.credential(state,value.config.credentialRef);const at=new Date().toISOString(),record:AiResource={id:randomUUID(),key:value.key,kind:value.kind,name:value.name,revision:0,status:'active',publishedVersion:null,draft:value.config,createdAt:at,updatedAt:at,createdBy:this.actor,updatedBy:this.actor} as AiResource;
  const inserted=await tx.insert(schema.resources).values({...record,workspaceId:this.config.workspaceId}).onConflictDoNothing().returning();if(!inserted.length)throw new DomainError('此工作区已存在相同资源标识。',409,'DUPLICATE_KEY');
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:record.id,revision:0,at,actorId:this.actor,action:'create',snapshot:record});return record;});}
 save(id:string,input:unknown):Promise<AiResource>{return this.transaction('write',async(tx,state)=>{const where=and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))),[old]=await tx.select().from(schema.resources).where(where).for('update');
  if(!old)throw new DomainError('AI 资源不存在。',404,'NOT_FOUND');const current=this.view(old),value=validateSave(input,current.draft,current.kind);if(old.revision!==value.revision)throw new DomainError('AI 资源已被修改，输入仍保留；请核对最新版本。',409,'REVISION_CONFLICT');if(old.status!=='active')throw new DomainError('AI 资源已停用。',409,'RESOURCE_DISABLED');
  const draft=value.config;if(current.kind==='model')this.credential(state,(draft as typeof current.draft).credentialRef);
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
  const {row:old,where}=await this.locked(tx,id,revision);this.active(old);const current=this.view(old),config=current.draft;if(current.kind==='method')assertPublishable(current.draft);else if(current.kind==='employee')assertEmployeePublishable(current.draft);else {this.credential(state,current.draft.credentialRef);assertModelParametersSupported(current.draft);await fixedModelBackup(tx,state,this.config.workspaceId,this.actor,id,current.draft);}const version=(old.publishedVersion??0)+1,at=new Date().toISOString();if(!Number.isSafeInteger(version))throw new DomainError('版本数量超限。');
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
  const rows=await tx.select({id:schema.resources.id,key:schema.resources.key,name:schema.resources.name,publishedVersion:schema.resources.publishedVersion,config:schema.versions.config,publishedAt:schema.versions.at})
   .from(schema.resources)
   .innerJoin(schema.versions,and(eq(schema.versions.workspaceId,schema.resources.workspaceId),eq(schema.versions.resourceId,schema.resources.id),eq(schema.versions.version,schema.resources.publishedVersion)))
   .where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.kind,'employee'),eq(schema.resources.status,'active'),sql`${schema.resources.publishedVersion} is not null`))
   .orderBy(asc(schema.resources.name),asc(schema.resources.id)).limit(101);
  if(rows.length>100)throw new DomainError('数字员工运行时目录超出上限。',413,'RUNTIME_DIRECTORY_TOO_LARGE');
  return {employees:rows.map(row=>{const config=normalizeConfig('employee',row.config) as EmployeeConfig;return {id:row.id,key:row.key,name:row.name,role:config.role,description:config.description,publishedVersion:row.publishedVersion!,publishedAt:row.publishedAt};})};
 });}
 /** One active immutable employee version for a personal runtime member. */
 runtimeEmployeeVersion(id:string,version:number):Promise<AiRuntimeEmployeeVersion>{return this.resolvePublishedVersion(id,version).then(fixed=>{
  if(fixed.kind!=='employee')throw new DomainError('该资源不是数字员工。',422,'INVALID_KIND');
  return {employeeId:fixed.resourceId,version:fixed.version,name:fixed.name,config:fixed.config,publishedAt:fixed.at};
 });}
 async close(){await this.client.end();}
}
