import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {eq,and,desc,sql} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import {brandDefaults,dshFeatures,type BrandSettings,type SharedState,type SharedSnapshot,type SharedCommand,type SharedChange,type AccessRequest,type SharedAction,type DshFlags,type DshVersionRecord} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';
import {initialSharedState,normalizeSharedState,applySharedCommand,assertSharedAccess,evaluateAccess,checkCredential,resolveParameter,dshVersionRecord} from './domain.ts';
import {sealSecret,openSecret} from './vault.ts';
import * as schema from './schema.ts';
import {assertActorSession,actorSessionAge} from './actor-session.ts';
import {diffSharedState} from './history-diff.ts';
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
/** PostgreSQL returns `timestamptz` in its own text form; contracts carry ISO-8601 UTC. */
const iso=(value:Date|string)=>new Date(value).toISOString();
export class SharedRepository {
  private readonly client:ReturnType<typeof postgres>;private readonly db:Database;
  constructor(private readonly config:RuntimeConfig,connection?:{client:ReturnType<typeof postgres>;db:Database}){this.client=connection?.client??postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=connection?.db??drizzle(this.client,{schema});}
  forActor(actor:{principalId:string;createdAt:string}):SharedRepository{return new SharedRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db});}
  prepare():Promise<void>{return this.transaction(async()=>{});}
  private get actorId(){return this.config.principalId??this.config.operatorId;}
  private async transaction<T>(run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T> {
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      const initial=initialSharedState(this.config.operatorId);
      const inserted=await tx.insert(schema.workspaces).values({id:this.config.workspaceId,operatorId:this.config.operatorId,revision:0,state:initial}).onConflictDoNothing().returning();
      // The primary key is immutable; `NO KEY UPDATE` still serializes writers but no
      // longer conflicts with `FOR KEY SHARE` readers used by authorization/tool paths.
      const [row]=await tx.select().from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId)).for('no key update');
      if(!row)throw new DomainError('当前身份无权访问共享工作区。',403,'FORBIDDEN');
      if(inserted.length)await tx.insert(schema.history).values({workspaceId:this.config.workspaceId,revision:0,at:initial.updatedAt,actorId:this.config.operatorId,action:'bootstrap',targetId:this.config.operatorId,snapshot:initial});
      const state=normalizeSharedState(row.state);
      assertActorSession(state,this.config);
      return run(tx,state);
    });
  }
  private snapshot(state:SharedState):SharedSnapshot {return {state,operatorId:this.actorId,canManage:!this.config.sharedReadOnly&&evaluateAccess(state,{subjectId:this.actorId,resourceId:'shared',action:'manage',sessionAgeMinutes:actorSessionAge(this.config)},false).decision==='allow',runtime:{dsh:'host-managed',identity:this.config.principalId?'account':'host-bound'}};}
  load():Promise<SharedSnapshot>{return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.actorId,'shared','read');return this.snapshot(state);});}
  /** Private host reader: fixed RLS scope, no business actor or shared-state bootstrap. */
  readPublishedDshConfig():Promise<{version:number;flags:DshFlags}>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      const rows=await tx.execute(sql`select state->'dsh' as dsh from metaontoos_shared.workspaces where id=${this.config.workspaceId}`) as unknown as {dsh:SharedState['dsh']|null}[];
      const published=rows[0]?.dsh;
      if(!published?.effective)throw new DomainError('已发布的 dsh 配置尚不可用。',503,'DSH_CONFIG_UNAVAILABLE');
      return {version:published.version,flags:published.effective};
    },{accessMode:'read only'});
  }
  /** Private host reader for every signed-in user; never exposes drafts or business records. */
  readPublishedBrand():Promise<{version:number;brand:BrandSettings}>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      const rows=await tx.execute(sql`select state->'brand' as brand from metaontoos_shared.workspaces where id=${this.config.workspaceId}`) as unknown as {brand:SharedState['brand']|null}[];
      const published=rows[0]?.brand;
      if(!published)return {version:0,brand:structuredClone(brandDefaults)};
      if(!published.effective)throw new DomainError('已发布的品牌配置尚不可用。',503,'BRAND_CONFIG_UNAVAILABLE');
      return {version:published.version,brand:structuredClone(published.effective)};
    },{accessMode:'read only'});
  }
  /** Operational metadata is separate from the revisioned configuration state. */
  readDshVersion():Promise<DshVersionRecord|null>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      const [row]=await tx.select({dshVersion:schema.workspaces.dshVersion}).from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId));
      return row?.dshVersion??null;
    },{accessMode:'read only'});
  }
  persistDshVersion(value:unknown):Promise<DshVersionRecord>{
    if(this.config.sharedReadOnly)throw new DomainError('当前服务以只读权限提供共享配置。',403,'FORBIDDEN');
    const record=dshVersionRecord(value);
    return this.transaction(async(tx,_state)=>{
      const [row]=await tx.update(schema.workspaces).set({dshVersion:record}).where(eq(schema.workspaces.id,this.config.workspaceId)).returning({dshVersion:schema.workspaces.dshVersion});
      if(!row)throw new DomainError('共享配置工作区尚未初始化。',503,'SHARED_WORKSPACE_UNAVAILABLE');
      return row.dshVersion!;
    });
  }
  authorize(resourceId:string,action:SharedAction):Promise<void>{return this.transaction(async(_tx,state)=>assertSharedAccess(state,this.actorId,resourceId,action));}
  command(input:SharedCommand):Promise<SharedSnapshot>{
    if(this.config.sharedReadOnly)throw new DomainError('当前服务以只读权限提供共享配置。',403,'FORBIDDEN');
    return this.transaction(async(tx,state)=>{
      // Copy and strip the write-only material before domain validation or history storage.
      const command=structuredClone(input),p=command.payload;
      if(!p||typeof p!=='object'||Array.isArray(p))throw new DomainError('配置内容无效。');
      if(['member-delete','member-save'].includes(command.action)&&typeof p.id==='string'){
        const bindings=await tx.execute(sql`select 1 from metaontoos_identity.accounts where workspace_id=${this.config.workspaceId} and principal_id=${p.id} limit 1`);
        if(bindings.length&&(command.action==='member-delete'||p.kind!=='human'||!state.members.some(member=>member.id===p.id)))throw new DomainError('人员已绑定登录账号，请停用；不能删除或改变身份类型。',409,'ACCOUNT_BOUND');
      }
      const secret=p.secret;delete p.secret;
      const credentialAction=['credential-save','credential-rotate'].includes(command.action);
      if(secret!==undefined&&!credentialAction)throw new DomainError('此操作不能提交凭据材料。');
      if(command.action==='credential-save'&&p.id===undefined)p.id=randomUUID();
      const old=state.credentials.find(x=>x.id===p.id);
      const newSecret=command.action==='credential-rotate'||command.action==='credential-save'&&!old;
      if(!newSecret&&secret!==undefined)throw new DomainError('更换凭据内容请使用轮换操作。');
      const next=applySharedCommand(state,this.actorId,command);
      if(newSecret){const c=next.credentials.find(x=>x.id===p.id)!;
        const envelope=sealSecret(secret,this.config.vaultKey,`${this.config.workspaceId}:${c.id}:${c.version}`);
        await tx.insert(schema.secrets).values({workspaceId:this.config.workspaceId,id:c.id,version:c.version,envelope});
      }
      const [row]=await tx.update(schema.workspaces).set({revision:next.revision,state:next}).where(and(eq(schema.workspaces.id,this.config.workspaceId),eq(schema.workspaces.revision,input.revision))).returning();
      if(!row)throw new DomainError('修订已变化，请重新读取并核对。',409,'REVISION_CONFLICT');
      await tx.insert(schema.history).values({workspaceId:this.config.workspaceId,revision:next.revision,at:next.updatedAt,actorId:this.actorId,action:command.action,targetId:typeof p.id==='string'?p.id:'',snapshot:next});
      return this.snapshot(next);
    });
  }
  /** One official-plugin switch and the shared capability flag are one published value. */
  publishDshFlag(feature:string,enabled:boolean):Promise<{version:number;flags:DshFlags}>{
    if(this.config.sharedReadOnly)throw new DomainError('当前服务以只读权限提供共享配置。',403,'FORBIDDEN');
    if(!dshFeatures.some(item=>item.id===feature)||typeof enabled!=='boolean')throw new DomainError('功能开关无效。');
    return this.transaction(async(tx,state)=>{
      assertSharedAccess(state,this.actorId,'shared','manage');
      let next=applySharedCommand(state,this.actorId,{revision:state.revision,action:'dsh-save',payload:{id:feature,enabled}});
      if(!next.dsh.effective)throw new DomainError('已发布的 dsh 配置尚不可用。',503,'DSH_CONFIG_UNAVAILABLE');
      const effective={...next.dsh.effective,[feature]:enabled};
      if(enabled&&feature==='agentTeams')effective.subagents=false;
      if(enabled&&feature==='subagents')effective.agentTeams=false;
      next.dsh.effective=effective;next.dsh.version++;next.revision++;next.updatedAt=new Date().toISOString();
      const [row]=await tx.update(schema.workspaces).set({revision:next.revision,state:next}).where(and(eq(schema.workspaces.id,this.config.workspaceId),eq(schema.workspaces.revision,state.revision))).returning();
      if(!row)throw new DomainError('修订已变化，请重新读取并核对。',409,'REVISION_CONFLICT');
      await tx.insert(schema.history).values({workspaceId:this.config.workspaceId,revision:next.revision,at:next.updatedAt,actorId:this.actorId,action:'dsh-native-sync',targetId:feature,snapshot:next});
      return {version:next.dsh.version,flags:next.dsh.effective!};
    });
  }
  history(limit=100):Promise<SharedChange[]>{return this.transaction(async(tx,state)=>{assertSharedAccess(state,this.actorId,'shared','read');const rows=await tx.select({revision:schema.history.revision,at:schema.history.at,actorId:schema.history.actorId,action:schema.history.action,targetId:schema.history.targetId,snapshot:schema.history.snapshot}).from(schema.history).where(eq(schema.history.workspaceId,this.config.workspaceId)).orderBy(desc(schema.history.revision)).limit(limit);return rows.map((row,index)=>{const previous=rows[index+1]?.snapshot??null;const {snapshot,...visible}=row;return {...visible,at:iso(row.at),changes:diffSharedState(previous as unknown as Record<string,unknown>|null,snapshot as unknown as Record<string,unknown>)};});});}
  evaluate(input:AccessRequest){return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.actorId,'shared','read');return evaluateAccess(state,input);});}
  credentialCheck(input:{id:string;subjectId:string;resourceId:string}){return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.actorId,'shared','read');return checkCredential(state,input);});}
  parameter(centre:string,key:string){return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.actorId,'shared','read');return resolveParameter(state,centre,key);});}
  /** Trusted provider only. Never register a browser route returning this value. */
  readCredential(id:string,resourceId:string):Promise<string>{return this.transaction(async(tx,state)=>{
    const check=checkCredential(state,{id,subjectId:this.actorId,resourceId});if(!check.ok)throw new DomainError(check.reason,403,'FORBIDDEN');
    assertSharedAccess(state,this.actorId,resourceId,'read');
    const [row]=await tx.select().from(schema.secrets).where(and(eq(schema.secrets.workspaceId,this.config.workspaceId),eq(schema.secrets.id,id),eq(schema.secrets.version,check.version!)));
    if(!row)throw new DomainError('凭据材料不可用。',503,'VAULT_UNAVAILABLE');return openSecret(row.envelope,this.config.vaultKey,`${this.config.workspaceId}:${id}:${check.version}`);
  });}
  async close():Promise<void>{await this.client.end();}
}
