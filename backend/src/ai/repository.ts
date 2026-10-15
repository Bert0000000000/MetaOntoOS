import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {eq,and,sql,asc} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {AiMethodResource,AiCatalog} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import {DomainError} from '../ontology/domain.ts';
import {assertSharedAccess,evaluateAccess} from '../shared/domain.ts';
import {assertActorSession,actorSessionAge} from '../shared/actor-session.ts';
import {validateCreate,validateSave,normalizeMethodConfig,resourceId} from './domain.ts';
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
 list():Promise<AiCatalog>{return this.transaction('read',async(tx,state)=>({resources:(await tx.select().from(schema.resources).where(eq(schema.resources.workspaceId,this.config.workspaceId)).orderBy(asc(schema.resources.createdAt),asc(schema.resources.id))).map(row=>this.view(row)),principalId:this.actor,canWrite:!this.config.sharedReadOnly&&this.allowed(state,'write'),canPublish:!this.config.sharedReadOnly&&this.allowed(state,'publish')}));}
 get(id:string):Promise<AiMethodResource>{return this.transaction('read',async tx=>{const [row]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))));if(!row)throw new DomainError('方法不存在。',404,'NOT_FOUND');return this.view(row);});}
 create(input:unknown):Promise<AiMethodResource>{return this.transaction('write',async tx=>{const value=validateCreate(input),at=new Date().toISOString(),record:AiMethodResource={id:randomUUID(),key:value.key,kind:'method',name:value.name,revision:0,status:'active',publishedVersion:null,draft:value.config,createdAt:at,updatedAt:at,createdBy:this.actor,updatedBy:this.actor};
  const inserted=await tx.insert(schema.resources).values({...record,workspaceId:this.config.workspaceId}).onConflictDoNothing().returning();if(!inserted.length)throw new DomainError('此工作区已存在相同方法标识。',409,'DUPLICATE_KEY');
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:record.id,revision:0,at,actorId:this.actor,action:'create',snapshot:record});return record;});}
 save(id:string,input:unknown):Promise<AiMethodResource>{return this.transaction('write',async tx=>{const value=validateSave(input),where=and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id))),[old]=await tx.select().from(schema.resources).where(where).for('update');
  if(!old)throw new DomainError('方法不存在。',404,'NOT_FOUND');if(old.revision!==value.revision)throw new DomainError('方法已被修改，输入仍保留；请核对最新版本。',409,'REVISION_CONFLICT');if(old.status!=='active')throw new DomainError('方法已停用。',409,'RESOURCE_DISABLED');
  const draft=validateSave(input,normalizeMethodConfig(old.draft)).config;
  const at=new Date().toISOString(),[row]=await tx.update(schema.resources).set({name:value.name,draft,revision:value.revision+1,updatedAt:at,updatedBy:this.actor}).where(and(where,eq(schema.resources.revision,value.revision))).returning();if(!row)throw new DomainError('修订冲突。',409,'REVISION_CONFLICT');const record=this.view(row);
  await tx.insert(schema.changes).values({workspaceId:this.config.workspaceId,resourceId:id,revision:record.revision,at,actorId:this.actor,action:'save',snapshot:record});return record;});}
 async close(){await this.client.end();}
}
