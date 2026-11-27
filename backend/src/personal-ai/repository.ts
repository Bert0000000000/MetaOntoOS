import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {and,eq,sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {PersonalAiState,PersonalAiSnapshot} from '../../../frontend/packages/workbench/src/contracts/personal-ai.ts';
import {DomainError} from '../ontology/domain.ts';
import {assertActorSession} from '../shared/actor-session.ts';
import {sealSecret,openSecret} from '../shared/vault.ts';
import {initialPersonalAiState,applyPersonalAiCommand,validatePersonalAiCommand} from './domain.ts';
import * as schema from './schema.ts';
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
export class PersonalAiRepository{
 private readonly client;private readonly db:Database;
 constructor(private readonly config:RuntimeConfig){this.client=postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=drizzle(this.client,{schema});}
 private async transaction<T>(actor:VerifiedIdentity,run:(tx:Tx,state:PersonalAiState)=>Promise<T>):Promise<T>{
  if(!this.config.auth)throw new DomainError('账号服务尚未配置。',503,'IDENTITY_UNAVAILABLE');
  if(!actor?.id||!actor.sessionId)throw new DomainError('请登录后访问个人配置。',401,'UNAUTHORIZED');
  return this.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('metaontoos.account_id',${actor.id},true)`);
   // Lock in identity-service order. Current policy/binding/revocation cannot change during a personal write.
   const shared=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`) as unknown as {state:SharedState}[];
   const bindings=await tx.execute(sql`select a.principal_id,a.email,s.created_at,s.expires_at,s.revoked_at from metaontoos_identity.accounts a join metaontoos_identity.sessions s on s.workspace_id=a.workspace_id and s.account_id=a.id where a.workspace_id=${this.config.workspaceId} and a.id=${actor.id} and s.id=${actor.sessionId} for share of s`) as unknown as {principal_id:string;email:string;created_at:Date;expires_at:Date;revoked_at:Date|null}[];
   const binding=bindings[0],state=shared[0]?.state;
   if(!state||!binding||binding.revoked_at||binding.principal_id!==actor.principalId||binding.email!==actor.email||new Date(binding.created_at).toISOString()!==actor.createdAt||new Date(binding.expires_at).getTime()<=Date.now()||Date.parse(actor.expiresAt)<=Date.now())throw new DomainError('登录会话已失效。',401,'UNAUTHORIZED');
   const member=state.members.find(m=>m.id===binding.principal_id);
   if(!member||member.kind!=='human'||member.status!=='active')throw new DomainError('当前人员已停用或未绑定。',403,'FORBIDDEN');
   assertActorSession(state,{...this.config,principalId:binding.principal_id,sessionCreatedAt:actor.createdAt});
   await tx.insert(schema.configs).values({workspaceId:this.config.workspaceId,accountId:actor.id,revision:0,state:initialPersonalAiState()}).onConflictDoNothing();
   const [row]=await tx.select().from(schema.configs).where(and(eq(schema.configs.workspaceId,this.config.workspaceId),eq(schema.configs.accountId,actor.id))).for('update');
   if(!row)throw new DomainError('无权访问个人配置。',403,'FORBIDDEN');
   return run(tx,row.state);
  });
 }
 private snapshot(state:PersonalAiState):PersonalAiSnapshot{return {state,runtime:{status:'not-connected',appliedRevision:null}};}
 load(actor:VerifiedIdentity):Promise<PersonalAiSnapshot>{return this.transaction(actor,async(_tx,state)=>this.snapshot(state));}
 command(actor:VerifiedIdentity,input:unknown):Promise<PersonalAiSnapshot>{
  const command=validatePersonalAiCommand(input);
  return this.transaction(actor,async(tx,state)=>{
   const next=applyPersonalAiCommand(state,command);
   if(command.action==='provider-save'&&command.payload.apiKey!==undefined){
    const provider=next.providers.find(p=>p.id===command.payload.id)!;
    const versions=await tx.execute(sql`select max(version)::int as version from metaontoos_personal_ai.secrets where workspace_id=${this.config.workspaceId} and account_id=${actor.id} and provider_id=${provider.id}`) as unknown as {version:number|null}[];
    provider.credentialVersion=Math.max(provider.credentialVersion,(versions[0]?.version??0)+1);
    const envelope=sealSecret(command.payload.apiKey,this.config.vaultKey,`${this.config.workspaceId}:personal-ai:${actor.id}:${provider.id}:${provider.credentialVersion}`);
    await tx.insert(schema.secrets).values({workspaceId:this.config.workspaceId,accountId:actor.id,providerId:provider.id,version:provider.credentialVersion,envelope});
   }
   const [updated]=await tx.update(schema.configs).set({revision:next.revision,state:next}).where(and(eq(schema.configs.workspaceId,this.config.workspaceId),eq(schema.configs.accountId,actor.id),eq(schema.configs.revision,command.revision))).returning();
   if(!updated)throw new DomainError('修订已变化，请重新读取并核对。',409,'REVISION_CONFLICT');
   return this.snapshot(next);
  });
 }
 /** Internal owner-checked resolver only. Never register an HTTP route returning secrets. */
 readCredential(actor:VerifiedIdentity,id:string):Promise<string>{return this.transaction(actor,async(tx,state)=>{
  const provider=state.providers.find(p=>p.id===id);
  if(!provider?.hasApiKey)throw new DomainError('个人凭据尚未配置。',422,'CREDENTIAL_REQUIRED');
  const [row]=await tx.select().from(schema.secrets).where(and(eq(schema.secrets.workspaceId,this.config.workspaceId),eq(schema.secrets.accountId,actor.id),eq(schema.secrets.providerId,id),eq(schema.secrets.version,provider.credentialVersion)));
  if(!row)throw new DomainError('个人凭据暂不可用。',503,'VAULT_UNAVAILABLE');
  return openSecret(row.envelope,this.config.vaultKey,`${this.config.workspaceId}:personal-ai:${actor.id}:${id}:${provider.credentialVersion}`);
 });}
 async close():Promise<void>{await this.client.end();}
}
