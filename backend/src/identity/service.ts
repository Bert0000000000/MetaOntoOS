import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {and,asc,eq,sql} from 'drizzle-orm';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,Principal} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';
import {evaluateAccess} from '../shared/domain.ts';
import {workspaces} from '../shared/schema.ts';
import {sealSecret,openSecret} from '../shared/vault.ts';
import {IdentityProvider,type ProviderUser} from './provider.ts';
import * as schema from './schema.ts';

export interface IdentityConfig {url:string;anonKey:string;serviceRoleKey:string;bootstrapEmail:string;bootstrapTokenHash:string;caFile?:string}
export interface AccountDescription {id:string;principalId:string;email:string}
export interface VerifiedIdentity extends AccountDescription {label:string;createdAt:string;expiresAt:string;sessionAgeMinutes:number;/** Internal live authority; only explicitly projected to HTTP. */dshAdmin:boolean;/** Internal transaction binding; never serialized to HTTP. */sessionId?:string}
export interface IdentitySession {user:AccountDescription&{label:string};expiresAt:string;cookie:string}
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
type Account=typeof schema.accounts.$inferSelect;
const unauthorized=()=>new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');
const forbidden=()=>new DomainError('当前身份没有此操作的权限。',403,'FORBIDDEN');
const unavailable=()=>new DomainError('账号接入尚未完成配置，请联系管理员。',503,'IDENTITY_UNAVAILABLE');
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
function email(value:unknown):string {if(typeof value!=='string'||value.trim().length>254||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim()))throw new DomainError('请输入有效邮箱。');return value.trim().toLowerCase();}
function strongPassword(value:unknown):string {if(typeof value!=='string'||value.length<12||value.length>128||!/[a-z]/.test(value)||!/[A-Z]/.test(value)||!/[0-9]/.test(value)||!/[\W_]/.test(value))throw new DomainError('密码须为12至128字符，并包含大小写字母、数字和符号。',422,'WEAK_PASSWORD');return value;}
function cookieValue(header:string|undefined):string|undefined {
  if(typeof header!=='string'||header.length>8192)return;
  const values=header.split(';').map(part=>part.trim()).filter(part=>part.startsWith('metaontoos_session='));
  if(values.length!==1)return;const value=values[0]!.slice('metaontoos_session='.length);return /^[A-Za-z0-9_-]{43}$/.test(value)?value:undefined;
}

export class IdentityService {
  private readonly client;private readonly db:Database;private readonly auth:IdentityConfig;private readonly provider:IdentityProvider;
  constructor(private readonly config:RuntimeConfig&{auth?:IdentityConfig}){
    const auth=config.auth;
    if(!auth||typeof auth.anonKey!=='string'||!auth.anonKey||typeof auth.serviceRoleKey!=='string'||!auth.serviceRoleKey||!/^[a-f0-9]{64}$/.test(auth.bootstrapTokenHash)||!config.vaultKey||!/^[A-Za-z0-9_-]{43}$/.test(config.vaultKey)||Buffer.from(config.vaultKey,'base64url').length!==32)throw unavailable();
    this.auth={...auth,bootstrapEmail:email(auth.bootstrapEmail)};this.provider=new IdentityProvider(this.auth);
    this.client=postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=drizzle(this.client,{schema});
  }
  private transaction<T>(run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      const [row]=await tx.select({state:workspaces.state}).from(workspaces).where(eq(workspaces.id,this.config.workspaceId)).for('update');
      if(!row)throw unavailable();return run(tx,row.state);
    });
  }
  private member(state:SharedState,principalId:string):Principal {
    const principal=state.members.find(member=>member.id===principalId);
    if(!principal)throw new DomainError('人员尚未登记，请先配置人员。',422,'PRINCIPAL_REQUIRED');
    if(principal.kind!=='human')throw new DomainError('登录账号只能绑定已登记的人员。',422,'HUMAN_REQUIRED');
    if(principal.status!=='active')throw forbidden();return principal;
  }
  private minutes(state:SharedState):number {const minutes=state.identity.effective?.sessionMinutes;if(typeof minutes!=='number'||!Number.isSafeInteger(minutes)||minutes<5||minutes>1440)throw unavailable();return minutes;}
  private match(account:Account,user:ProviderUser):void {if(account.id!==user.id||account.email!==user.email)throw unauthorized();}
  private async authorize(tx:Tx,state:SharedState,actor:VerifiedIdentity):Promise<void>{
    if(!actor||typeof actor.id!=='string'||typeof actor.principalId!=='string')throw forbidden();
    const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.id,actor.id)));
    if(!account||account.principalId!==actor.principalId||account.email!==actor.email)throw forbidden();this.member(state,account.principalId);
    const age=(Date.now()-Date.parse(actor.createdAt))/60000,expires=Date.parse(actor.expiresAt);
    if(!Number.isFinite(age)||age<0||!Number.isFinite(expires)||expires<=Date.now())throw unauthorized();
    const decision=evaluateAccess(state,{subjectId:actor.principalId,resourceId:'shared',action:'manage',sessionAgeMinutes:age},false);
    if(decision.decision!=='allow'||decision.scope!=='all'||decision.hiddenFields.length)throw forbidden();
  }
  private description(account:Account):AccountDescription{return {id:account.id,principalId:account.principalId,email:account.email};}
  async publicConfig():Promise<{mode:'account';bootstrapRequired:boolean;bootstrapEmail:string}>{
    return this.transaction(async tx=>({mode:'account',bootstrapRequired:(await tx.select({id:schema.accounts.id}).from(schema.accounts).where(eq(schema.accounts.workspaceId,this.config.workspaceId)).limit(1)).length===0,bootstrapEmail:this.auth.bootstrapEmail}));
  }
  private async bind(tx:Tx,state:SharedState,principalId:string,address:string,password:string):Promise<Account>{
    this.member(state,principalId);
    const existing=await tx.select({id:schema.accounts.id}).from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),sql`(${schema.accounts.principalId}=${principalId} or ${schema.accounts.email}=${address})`)).limit(1);
    if(existing.length)throw new DomainError('人员或邮箱已绑定登录账号。',409,'ACCOUNT_CONFLICT');
    const user=await this.provider.create(address,password);
    if(user.email!==address)throw new DomainError('账号创建结果无法确认，请联系管理员核对。',503,'ACCOUNT_CREATION_UNCERTAIN');
    const [account]=await tx.insert(schema.accounts).values({workspaceId:this.config.workspaceId,id:user.id,principalId,email:address}).returning();return account!;
  }
  async initialize(input:{email:string;password:string;bootstrapToken:string}):Promise<IdentitySession>{
    if(this.config.sharedReadOnly)throw forbidden();
    const address=email(input.email),password=strongPassword(input.password);
    if(address!==this.auth.bootstrapEmail||typeof input.bootstrapToken!=='string'||input.bootstrapToken.length>1024||!timingSafeEqual(Buffer.from(digest(input.bootstrapToken),'hex'),Buffer.from(this.auth.bootstrapTokenHash,'hex')))throw forbidden();
    await this.transaction(async(tx,state)=>{
      if((await tx.select({id:schema.accounts.id}).from(schema.accounts).where(eq(schema.accounts.workspaceId,this.config.workspaceId)).limit(1)).length)throw new DomainError('管理员账号已初始化，请使用登录。',409,'ALREADY_INITIALIZED');
      const principal=this.member(state,this.config.operatorId),decision=evaluateAccess(state,{subjectId:principal.id,resourceId:'shared',action:'manage'},false);
      if(decision.decision!=='allow'||decision.scope!=='all'||decision.hiddenFields.length)throw forbidden();
      await this.bind(tx,state,principal.id,address,password);
    });
    // Commit an unambiguous binding before login; a token-service outage must not lose ownership.
    return this.login({email:address,password});
  }
  private envelope(tokens:{accessToken:string;refreshToken:string},sessionId:string):string {return sealSecret(JSON.stringify({accessToken:tokens.accessToken,refreshToken:tokens.refreshToken}),this.config.vaultKey,`${this.config.workspaceId}:identity:${sessionId}`);}
  private tokens(envelope:string,sessionId:string):{accessToken:string;refreshToken:string}{
    try{const value=JSON.parse(openSecret(envelope,this.config.vaultKey,`${this.config.workspaceId}:identity:${sessionId}`));if(typeof value.accessToken!=='string'||!value.accessToken||typeof value.refreshToken!=='string'||!value.refreshToken)throw Error();return value;}catch{throw unavailable();}
  }
  async login(input:{email:string;password:string}):Promise<IdentitySession>{
    const address=email(input.email);if(typeof input.password!=='string'||!input.password||input.password.length>128)throw unauthorized();
    return this.transaction(async(tx,state)=>{
      const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.email,address)));
      if(!account)throw unauthorized();const principal=this.member(state,account.principalId),minutes=this.minutes(state);
      const tokens=await this.provider.login(address,input.password);this.match(account,tokens.user);this.match(account,await this.provider.verify(tokens.accessToken));
      const id=randomUUID(),value=randomBytes(32).toString('base64url'),createdAt=new Date().toISOString(),expiresAt=new Date(Date.now()+minutes*60000).toISOString();
      await tx.insert(schema.sessions).values({workspaceId:this.config.workspaceId,id,accountId:account.id,cookieDigest:digest(value),envelope:this.envelope(tokens,id),providerExpiresAt:tokens.expiresAt,createdAt,expiresAt});
      const result={user:{...this.description(account),label:principal.name},expiresAt} as IdentitySession;
      Object.defineProperty(result,'cookie',{value:`metaontoos_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${minutes*60}${this.config.webOrigin?.startsWith('https:')?'; Secure':''}`,enumerable:false});return result;
    });
  }
  async resolve(cookieHeader?:string):Promise<VerifiedIdentity>{
    const value=cookieValue(cookieHeader);if(!value)throw unauthorized();
    const result=await this.transaction(async(tx,state)=>{
      const [session]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.cookieDigest,digest(value)))).for('update');
      if(!session||session.revokedAt)throw unauthorized();
      const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.id,session.accountId)));
      if(!account)throw unauthorized();const principal=this.member(state,account.principalId);
      const now=Date.now(),created=Date.parse(session.createdAt),expires=Math.min(Date.parse(session.expiresAt),created+this.minutes(state)*60000),age=(now-created)/60000;
      if(!Number.isFinite(age)||age<0||!Number.isFinite(expires)||expires<=now){await tx.update(schema.sessions).set({revokedAt:new Date().toISOString()}).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id)));return new DomainError('登录会话已过期，请重新登录。',401,'SESSION_EXPIRED');}
      const tokens=this.tokens(session.envelope,session.id);
      if(Date.parse(session.providerExpiresAt)<=now){
        let refreshed;
        try{
          refreshed=await this.provider.refresh(tokens.refreshToken);this.match(account,refreshed.user);
          this.match(account,await this.provider.verify(refreshed.accessToken));
        }
        catch(error){
          // Rotation may have completed even when no usable response arrived. Never retry an old refresh token.
          await tx.update(schema.sessions).set({revokedAt:new Date().toISOString()}).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id)));
          return error instanceof DomainError?error:new DomainError('身份服务暂时不可用，请重新登录。',503,'IDENTITY_PROVIDER_UNAVAILABLE');
        }
        await tx.update(schema.sessions).set({envelope:this.envelope(refreshed,session.id),providerExpiresAt:refreshed.expiresAt}).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id)));
      }else this.match(account,await this.provider.verify(tokens.accessToken));
      const decision=evaluateAccess(state,{subjectId:principal.id,resourceId:'shared',action:'manage',sessionAgeMinutes:age},false);
      const verified={...this.description(account),label:principal.name,createdAt:new Date(created).toISOString(),expiresAt:new Date(expires).toISOString(),sessionAgeMinutes:age} as VerifiedIdentity;
      Object.defineProperties(verified,{sessionId:{value:session.id,enumerable:false},dshAdmin:{value:decision.decision==='allow'&&decision.scope==='all'&&decision.hiddenFields.length===0,enumerable:false}});return verified;
    });
    if(result instanceof DomainError)throw result;return result;
  }
  /** Re-admit an already verified asynchronous operation using only current platform state.
   * Never refresh/verify provider tokens under the Shared lock. Expired provider admission
   * fails closed; a normal authenticated request may refresh it through resolve(). */
  async assertCurrentSession(cookieHeader:string|undefined,expected:VerifiedIdentity|undefined):Promise<void>{
    const value=cookieValue(cookieHeader);if(!value||!expected)throw unauthorized();
    await this.transaction(async(tx,state)=>{
      const [session]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.cookieDigest,digest(value)))).for('share');
      if(!session||session.revokedAt||session.accountId!==expected.id)throw unauthorized();
      const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.id,session.accountId)));
      if(!account||account.principalId!==expected.principalId||account.email!==expected.email)throw unauthorized();
      this.member(state,account.principalId);
      const now=Date.now(),created=Date.parse(session.createdAt),providerExpiry=Date.parse(session.providerExpiresAt),expires=Math.min(Date.parse(session.expiresAt),created+this.minutes(state)*60000,Date.parse(expected.expiresAt));
      if(!Number.isFinite(created)||created>now||created!==Date.parse(expected.createdAt)||!Number.isFinite(expires)||expires<=now||!Number.isFinite(providerExpiry)||providerExpiry<=now)throw unauthorized();
    });
  }
  async logout(cookieHeader?:string):Promise<void>{
    const value=cookieValue(cookieHeader);if(!value)return;
    const session=await this.transaction(async tx=>{
      const [session]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.cookieDigest,digest(value)))).for('update');
      if(!session||session.revokedAt)return;
      await tx.update(schema.sessions).set({revokedAt:new Date().toISOString()}).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id)));return session;
    });
    // Revocation has committed before best-effort provider logout.
    if(session)try{await this.provider.logout(this.tokens(session.envelope,session.id).accessToken);}catch{}
  }
  async listAccounts(actor:VerifiedIdentity):Promise<{accounts:AccountDescription[]}>{return this.transaction(async(tx,state)=>{await this.authorize(tx,state,actor);const accounts=await tx.select().from(schema.accounts).where(eq(schema.accounts.workspaceId,this.config.workspaceId)).orderBy(asc(schema.accounts.principalId));return {accounts:accounts.map(account=>this.description(account))};});}
  async createAccount(actor:VerifiedIdentity,input:{principalId:string;email:string;password:string}):Promise<AccountDescription>{
    if(this.config.sharedReadOnly)throw forbidden();
    return this.transaction(async(tx,state)=>{
      await this.authorize(tx,state,actor);
      if(typeof input.principalId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(input.principalId))throw new DomainError('人员标识无效。');
      return this.description(await this.bind(tx,state,input.principalId,email(input.email),strongPassword(input.password)));
    });
  }
  async close():Promise<void>{await this.client.end();}
}
