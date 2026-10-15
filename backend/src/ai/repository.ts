import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {eq,and,or,gt,ilike,sql,asc} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {AiMethodResource,AiCatalog,AiMethodVersion,AiVersionsPage} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import {AI_PAGE_ROWS} from '../../../frontend/packages/workbench/src/contracts/ai-limits.ts';
import {pageQuery,cursorCodec,catalogAnchor,versionAnchor,boundedPage} from './pagination.ts';
import {DomainError} from '../ontology/domain.ts';
import {assertSharedAccess,evaluateAccess} from '../shared/domain.ts';
import {assertActorSession,actorSessionAge} from '../shared/actor-session.ts';
import {validateCreate,validateSave,normalizeMethodConfig,resourceId,validateRevision,assertPublishable} from './domain.ts';
import * as schema from './schema.ts';
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
export class AiRepository{
 private readonly client:ReturnType<typeof postgres>;private readonly db:Database;
 constructor(private readonly config:RuntimeConfig,connection?:{client:ReturnType<typeof postgres>;db:Database}){this.client=connection?.client??postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=connection?.db??drizzle(this.client,{schema});}
 forActor(actor:{principalId:string;createdAt:string}):AiRepository{return new AiRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db});}
 private get actor(){return this.config.principalId??this.config.operatorId;}
 private allowed(state:SharedState,action:SharedAction){const d=evaluateAccess(state,{subjectId:this.actor,resourceId:'ai',action,sessionAgeMinutes:actorSessionAge(this.config)},false);return d.decision==='allow'&&d.scope==='all'&&!d.hiddenFields.length;}
 private transaction<T>(action:SharedAction,run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T>{return this.db.transaction(async tx=>{
  await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
  // Always lock authorization before AI rows. Shared commands lock this same row.
  const [row]=await tx.select().from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId)).for('share');
  if(!row)throw new DomainError('共享授权尚未初始化或工作区不可访问。',403,'FORBIDDEN');
  assertActorSession(row.state,this.config);assertSharedAccess(row.state,this.actor,'ai',action);
  if(!this.allowed(row.state,action)||(action!=='read'&&this.config.sharedReadOnly))throw new DomainError('当前身份没有完整的 AI 资源权限。',403,'FORBIDDEN');
  return run(tx,row.state);
 });}
 private view(row:typeof schema.resources.$inferSelect):AiMethodResource{const {workspaceId:_,...value}=row;return {...value,draft:normalizeMethodConfig(value.draft)};}
 list(input:unknown={}):Promise<AiCatalog>{return this.transaction('read',async(tx,state)=>{
  const query=pageQuery(input),codec=cursorCodec(this.config.apiToken,JSON.stringify(['catalog',this.config.workspaceId,this.actor,query.search])),anchor=query.cursor?catalogAnchor(codec.decode(query.cursor)):null,pattern='%'+query.search.replace(/[\\%_]/g,'\\$&')+'%';
  const rows=(await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),anchor?or(gt(schema.resources.createdAt,anchor.at),and(eq(schema.resources.createdAt,anchor.at),gt(schema.resources.id,anchor.id))):undefined,query.search?or(ilike(schema.resources.name,pattern),ilike(schema.resources.key,pattern),sql`${schema.resources.draft}->>'description' ilike ${pattern}`):undefined)).orderBy(asc(schema.resources.createdAt),asc(schema.resources.id)).limit(AI_PAGE_ROWS+1)).map(row=>this.view(row));
  const permissions={principalId:this.actor,canWrite:!this.config.sharedReadOnly&&this.allowed(state,'write'),canPublish:!this.config.sharedReadOnly&&this.allowed(state,'publish'),canManage:!this.config.sharedReadOnly&&this.allowed(state,'manage')},page=boundedPage(rows,(resources,nextCursor)=>({...permissions,resources,nextCursor}),row=>codec.encode({at:row.createdAt,id:row.id}));return {...permissions,resources:page.items,nextCursor:page.nextCursor};
 });}
 get(id:string):Promise<AiMethodResource>{return this.transaction('read',async tx=>{const [row]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))));if(!row)throw new DomainError('方法不存在。',404,'NOT_FOUND');return this.view(row);});}
 create(input:unknown):Promise<AiMethodResource>{return this.transaction('write',async tx=>{const value=validateCreate(input),at=new Date().toISOString(),record:AiMethodResource={id:randomUUID(),key:value.key,kind:'method',name:value.name,revision:0,status:'active',publishedVersion:null,draft:value.config,createdAt:at,updatedAt:at,createdBy:this.actor,updatedBy:this.actor};
  const inserted=await tx.insert(schema.resources).values({...record,workspaceId:this.config.workspaceId}).onConflictDoNothing().returning();if(!inserted.length)throw new DomainError('此工作区已存在相同方法标识。',409,'DUPLICATE_KEY');
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:record.id,revision:0,at,actorId:this.actor,action:'create',snapshot:record});return record;});}
 save(id:string,input:unknown):Promise<AiMethodResource>{return this.transaction('write',async tx=>{const value=validateSave(input),where=and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))),[old]=await tx.select().from(schema.resources).where(where).for('update');
  if(!old)throw new DomainError('方法不存在。',404,'NOT_FOUND');if(old.revision!==value.revision)throw new DomainError('方法已被修改，输入仍保留；请核对最新版本。',409,'REVISION_CONFLICT');if(old.status!=='active')throw new DomainError('方法已停用。',409,'RESOURCE_DISABLED');
  const draft=validateSave(input,normalizeMethodConfig(old.draft)).config;
  const at=new Date().toISOString(),[row]=await tx.update(schema.resources).set({name:value.name,draft,revision:value.revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,value.revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'save',snapshot:record});return record;});}
 private async locked(tx:Tx,id:string,revision?:number){const where=and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))),[row]=await tx.select().from(schema.resources).where(where).for('update');if(!row)throw new DomainError('方法不存在。',404,'NOT_FOUND');if(revision!==undefined&&row.revision!==revision)throw new DomainError('方法已被修改，请读取最新草稿并重新核对。',409,'REVISION_CONFLICT');return {row,where};}
 private active(row:typeof schema.resources.$inferSelect){if(row.status!=='active')throw new DomainError('方法已停用。',409,'RESOURCE_DISABLED');}
 publish(id:string,input:unknown):Promise<AiMethodResource>{return this.transaction('publish',async tx=>{const {revision}=validateRevision(input),{row:old,where}=await this.locked(tx,id,revision);this.active(old);const config=normalizeMethodConfig(old.draft);assertPublishable(config);const version=(old.publishedVersion??0)+1,at=new Date().toISOString();if(!Number.isSafeInteger(version))throw new DomainError('版本数量超限。');
  await tx.insert(schema.versions).values({workspaceId:this.config.workspaceId,resourceId:id,version,name:old.name,config,at,actorId:this.actor});
  const [row]=await tx.update(schema.resources).set({publishedVersion:version,revision:revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'publish',snapshot:record});return record;});}
 setStatus(id:string,input:unknown):Promise<AiMethodResource>{return this.transaction('manage',async tx=>{const {revision,status}=validateRevision(input,true),{where}=await this.locked(tx,id,revision),at=new Date().toISOString();const [row]=await tx.update(schema.resources).set({status,revision:revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'status',snapshot:record});return record;});}
 versions(id:string,input:unknown={}):Promise<AiVersionsPage>{return this.transaction('read',async tx=>{await this.locked(tx,id);const query=pageQuery(input,true),codec=cursorCodec(this.config.apiToken,JSON.stringify(['versions',this.config.workspaceId,this.actor,id])),anchor=query.cursor?versionAnchor(codec.decode(query.cursor)):null;
  const rows=(await tx.select().from(schema.versions).where(and(eq(schema.versions.workspaceId,this.config.workspaceId),eq(schema.versions.resourceId,id),anchor?gt(schema.versions.version,anchor):undefined)).orderBy(asc(schema.versions.version)).limit(AI_PAGE_ROWS+1)).map(({workspaceId:_,...version})=>({...version,config:normalizeMethodConfig(version.config)})),page=boundedPage(rows,(versions,nextCursor)=>({versions,nextCursor}),row=>codec.encode(row.version));return {versions:page.items,nextCursor:page.nextCursor};
 });}
 /** Resource resolution only: callers must separately enforce delegated execution constraints. */
 resolvePublishedVersion(id:string,version:number):Promise<AiMethodVersion>{return this.transaction('read',async tx=>{const {row}=await this.locked(tx,id);this.active(row);if(!Number.isSafeInteger(version)||version<1||!row.publishedVersion||version>row.publishedVersion)throw new DomainError('已发布版本不存在。',404,'NOT_FOUND');const [found]=await tx.select().from(schema.versions).where(and(eq(schema.versions.workspaceId,this.config.workspaceId),eq(schema.versions.resourceId,id),eq(schema.versions.version,version)));if(!found)throw new DomainError('已发布版本不存在。',404,'NOT_FOUND');const {workspaceId:_,...value}=found;return {...value,config:normalizeMethodConfig(value.config)};});}
 async close(){await this.client.end();}
}
