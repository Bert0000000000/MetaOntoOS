import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {and,asc,eq,isNull,sql} from 'drizzle-orm';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,Principal} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';
import {evaluateAccess} from '../shared/domain.ts';
import {workspaces} from '../shared/schema.ts';
import {sealSecret,openSecret} from '../shared/vault.ts';
import {IdentityProvider,type ProviderUser} from './provider.ts';
import * as schema from './schema.ts';
import {assertPersistedCurrentSession} from './current-session.ts';

export interface IdentityConfig {url:string;anonKey:string;serviceRoleKey:string;bootstrapEmail:string;bootstrapTokenHash:string;caFile?:string;/** Local-only development shortcut; absent unless the private runtime configuration enables it. */devLogin?:{email:string;password:string}}
export interface AccountDescription {id:string;principalId:string;email:string}
export interface VerifiedIdentity extends AccountDescription {label:string;createdAt:string;expiresAt:string;sessionAgeMinutes:number;/** Internal live authority; only explicitly projected to HTTP. */dshAdmin:boolean;/** Internal transaction binding; never serialized to HTTP. */sessionId?:string}
export interface IdentitySession {user:AccountDescription&{label:string};expiresAt:string;cookie:string}
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
type Account=typeof schema.accounts.$inferSelect;
type Session=typeof schema.sessions.$inferSelect;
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
  private readonly refreshInFlight=new Map<string,Promise<Session>>();
  private readonly resolveInFlight=new Map<string,Promise<VerifiedIdentity>>();
  constructor(private readonly config:RuntimeConfig&{auth?:IdentityConfig}){
    const auth=config.auth;
    if(!auth||typeof auth.anonKey!=='string'||!auth.anonKey||typeof auth.serviceRoleKey!=='string'||!auth.serviceRoleKey||!/^[a-f0-9]{64}$/.test(auth.bootstrapTokenHash)||!config.vaultKey||!/^[A-Za-z0-9_-]{43}$/.test(config.vaultKey)||Buffer.from(config.vaultKey,'base64url').length!==32)throw unavailable();
    this.auth={...auth,bootstrapEmail:email(auth.bootstrapEmail)};this.provider=new IdentityProvider(this.auth);
    this.client=postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=drizzle(this.client,{schema});
  }
  private async scope(tx:Tx):Promise<void>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
  }
  /** Durable Shared write: serializes configuration changes, so callers must not do network work here. */
  private transaction<T>(run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{
      await this.scope(tx);
      const [row]=await tx.select({state:workspaces.state}).from(workspaces).where(eq(workspaces.id,this.config.workspaceId)).for('update');
      if(!row)throw unavailable();return run(tx,row.state);
    });
  }
  /** Lock-free read of workspace evidence: plain MVCC, never `FOR UPDATE`/`FOR SHARE` on the
   * workspace row. Authentication (#88) and its authorization readers must not queue behind writers,
   * and must never hold a row lock across a provider call. */
  private readOnly<T>(run:(tx:Tx)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{await this.scope(tx);return run(tx);},{accessMode:'read only'});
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
  /** Anonymous onboarding state. The administrator address is only returned while the workspace
   * still needs its first account: once initialized the response carries no address at all
   * (PUB-01), so an unauthenticated config read cannot disclose the operator identity. */
  async publicConfig():Promise<{mode:'account';bootstrapRequired:boolean;bootstrapEmail?:string}>{
    return this.transaction(async tx=>{
      const bootstrapRequired=(await tx.select({id:schema.accounts.id}).from(schema.accounts).where(eq(schema.accounts.workspaceId,this.config.workspaceId)).limit(1)).length===0;
      return bootstrapRequired?{mode:'account' as const,bootstrapRequired,bootstrapEmail:this.auth.bootstrapEmail}:{mode:'account' as const,bootstrapRequired};
    });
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
    // Sign-in is a pure insert of a new session row, so no Shared row lock is needed. Read the
    // authorization evidence first, call the provider without holding any lock, then persist the
    // session in a short transaction; concurrent sign-ins no longer serialize on the workspace row.
    const grant=await this.readOnly(async tx=>{
      const [row]=await tx.select({state:workspaces.state}).from(workspaces).where(eq(workspaces.id,this.config.workspaceId));
      if(!row)throw unavailable();
      const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.email,address)));
      if(!account)throw unauthorized();
      return {account,principal:this.member(row.state,account.principalId),minutes:this.minutes(row.state)};
    });
    const tokens=await this.provider.login(address,input.password);this.match(grant.account,tokens.user);this.match(grant.account,await this.provider.verify(tokens.accessToken));
    const id=randomUUID(),value=randomBytes(32).toString('base64url'),createdAt=new Date().toISOString(),expiresAt=new Date(Date.now()+grant.minutes*60000).toISOString();
    await this.db.transaction(async tx=>{
      await this.scope(tx);
      await tx.insert(schema.sessions).values({workspaceId:this.config.workspaceId,id,accountId:grant.account.id,cookieDigest:digest(value),envelope:this.envelope(tokens,id),providerExpiresAt:tokens.expiresAt,createdAt,expiresAt});
    });
    const result={user:{...this.description(grant.account),label:grant.principal.name},expiresAt} as IdentitySession;
    Object.defineProperty(result,'cookie',{value:`metaontoos_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${grant.minutes*60}${this.config.webOrigin?.startsWith('https:')?'; Secure':''}`,enumerable:false});return result;
  }
  /** Issue a session for the configured operator account without a password.
   * Only the loopback host may reach this route, and only while the private
   * runtime configuration carries an explicit `auth.devLogin` entry. */
  async devSession():Promise<IdentitySession>{
    const dev=this.auth.devLogin;if(!dev)throw new DomainError('本机一键登录未开启。',404,'DEV_LOGIN_DISABLED');
    return this.login(dev);
  }
  private sessionLifetime(session:Session,state:SharedState):{created:number;expires:number;age:number;expired:boolean}{
    const created=Date.parse(session.createdAt),expires=Math.min(Date.parse(session.expiresAt),created+this.minutes(state)*60000),age=(Date.now()-created)/60000;
    return {created,expires,age,expired:!Number.isFinite(age)||age<0||!Number.isFinite(expires)||expires<=Date.now()};
  }
  /** Hot-path evidence read: plain MVCC inside a read-only transaction. No workspace row lock and
   * no network, so authenticated requests never queue behind a writer (#88). */
  private async readResolveContext(cookieDigest:string):Promise<{state:SharedState;session:Session;account:Account}>{
    return this.readOnly(async tx=>{
      const [row]=await tx.select({state:workspaces.state}).from(workspaces).where(eq(workspaces.id,this.config.workspaceId));
      if(!row)throw unavailable();
      const [session]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.cookieDigest,cookieDigest)));
      if(!session||session.revokedAt)throw unauthorized();
      const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.id,session.accountId)));
      if(!account)throw unauthorized();
      return {state:row.state,session,account};
    });
  }
  private async readSession(id:string):Promise<Session|undefined>{
    return this.readOnly(async tx=>{
      const [session]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,id)));
      return session;
    });
  }
  /** Optimistic revocation: only the session row is written, so logout/expiry never wait for writers. */
  private async revokeSession(id:string):Promise<void>{
    await this.db.transaction(async tx=>{
      await this.scope(tx);
      await tx.update(schema.sessions).set({revokedAt:new Date().toISOString()}).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,id),isNull(schema.sessions.revokedAt)));
    });
  }
  /** One rotation per session at a time: concurrent requests share the refreshed session instead of
   * spending the same rotating refresh token more than once. */
  private refreshSession(session:Session,account:Account):Promise<Session>{
    const existing=this.refreshInFlight.get(session.id);if(existing)return existing;
    let operation:Promise<Session>;
    operation=this.performRefresh(session,account).finally(()=>{if(this.refreshInFlight.get(session.id)===operation)this.refreshInFlight.delete(session.id);});
    this.refreshInFlight.set(session.id,operation);return operation;
  }
  private async performRefresh(session:Session,account:Account):Promise<Session>{
    const tokens=this.tokens(session.envelope,session.id);
    let refreshed;
    try{
      refreshed=await this.provider.refresh(tokens.refreshToken);this.match(account,refreshed.user);
      this.match(account,await this.provider.verify(refreshed.accessToken));
    }catch(error){
      // Rotation may have committed in another process even when no usable response arrived. Adopt
      // that evidence only when it advanced past the snapshot this attempt started from (a trusted,
      // already verified write); otherwise never retry the old token and revoke first.
      const persisted=await this.readSession(session.id);
      if(persisted&&!persisted.revokedAt&&persisted.providerExpiresAt!==session.providerExpiresAt&&Date.parse(persisted.providerExpiresAt)>Date.now())return persisted;
      await this.revokeSession(session.id);
      throw error instanceof DomainError?error:new DomainError('身份服务暂时不可用，请重新登录。',503,'IDENTITY_PROVIDER_UNAVAILABLE');
    }
    return this.commitRefresh(session,this.envelope(refreshed,session.id),refreshed.expiresAt);
  }
  /** Short `FOR UPDATE` on this session row only: ignore a rotation that another writer already won. */
  private async commitRefresh(session:Session,envelope:string,providerExpiresAt:string):Promise<Session>{
    return this.db.transaction(async tx=>{
      await this.scope(tx);
      const [current]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id))).for('update');
      if(!current||current.revokedAt)throw unauthorized();
      if(current.providerExpiresAt!==session.providerExpiresAt){
        if(Date.parse(current.providerExpiresAt)<=Date.now())throw unauthorized();
        return current;
      }
      await tx.update(schema.sessions).set({envelope,providerExpiresAt}).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id)));
      return {...current,envelope,providerExpiresAt};
    });
  }
  /** Final admission: `FOR SHARE` on this one session row is the only lock, it is held without any
   * network call, and a concurrent logout/rotation serializes with it so a committed revocation can
   * never be raced past. Workspace authority is re-read here (never reused from before the provider
   * call), so a role change committed while verification was in flight still decides this request. */
  private async admit(session:Session,account:Account):Promise<VerifiedIdentity>{
    const verified=await this.db.transaction(async tx=>{
      await this.scope(tx);
      const [persisted]=await tx.select().from(schema.sessions).where(and(eq(schema.sessions.workspaceId,this.config.workspaceId),eq(schema.sessions.id,session.id))).for('share');
      if(!persisted||persisted.revokedAt)throw unauthorized();
      if(persisted.accountId!==account.id)throw unauthorized();
      // Accounts are immutable, but re-read so a stale context can never authorize a re-bound row.
      const [live]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,this.config.workspaceId),eq(schema.accounts.id,account.id)));
      if(!live||live.principalId!==account.principalId||live.email!==account.email)throw unauthorized();
      const [workspace]=await tx.select({state:workspaces.state}).from(workspaces).where(eq(workspaces.id,this.config.workspaceId));
      if(!workspace)throw unavailable();
      const state=workspace.state;
      const lifetime=this.sessionLifetime(persisted,state);
      if(lifetime.expired)return null;
      if(Date.parse(persisted.providerExpiresAt)<=Date.now())throw unauthorized();
      const principal=this.member(state,account.principalId);
      const decision=evaluateAccess(state,{subjectId:principal.id,resourceId:'shared',action:'manage',sessionAgeMinutes:lifetime.age},false);
      const identity={...this.description(account),label:principal.name,createdAt:new Date(lifetime.created).toISOString(),expiresAt:new Date(lifetime.expires).toISOString(),sessionAgeMinutes:lifetime.age} as VerifiedIdentity;
      Object.defineProperties(identity,{sessionId:{value:persisted.id,enumerable:false},dshAdmin:{value:decision.decision==='allow'&&decision.scope==='all'&&decision.hiddenFields.length===0,enumerable:false}});return identity;
    });
    if(verified===null){await this.revokeSession(session.id);throw new DomainError('登录会话已过期，请重新登录。',401,'SESSION_EXPIRED');}
    return verified;
  }
  async resolve(cookieHeader?:string):Promise<VerifiedIdentity>{
    const value=cookieValue(cookieHeader);if(!value)throw unauthorized();
    const key=digest(value),existing=this.resolveInFlight.get(key);if(existing)return existing;
    let pending:Promise<VerifiedIdentity>;
    pending=this.resolveValue(value).finally(()=>{if(this.resolveInFlight.get(key)===pending)this.resolveInFlight.delete(key);});
    this.resolveInFlight.set(key,pending);return pending;
  }
  private async resolveValue(value:string):Promise<VerifiedIdentity>{
    const {state,session,account}=await this.readResolveContext(digest(value));
    if(this.sessionLifetime(session,state).expired){await this.revokeSession(session.id);throw new DomainError('登录会话已过期，请重新登录。',401,'SESSION_EXPIRED');}
    let active=session;
    if(Date.parse(session.providerExpiresAt)<=Date.now())active=await this.refreshSession(session,account);
    else this.match(account,await this.provider.verify(this.tokens(session.envelope,session.id).accessToken));
    return this.admit(active,account);
  }
  /** Re-admit an already verified asynchronous operation using only current platform state.
   * Never refresh/verify provider tokens under the Shared lock. Expired provider admission
   * fails closed; a normal authenticated request may refresh it through resolve(). */
  async assertCurrentSession(cookieHeader:string|undefined,expected:VerifiedIdentity|undefined):Promise<void>{
    const value=cookieValue(cookieHeader);if(!value||!expected)throw unauthorized();
    await this.transaction((tx,state)=>assertPersistedCurrentSession(tx,state,this.config.workspaceId,expected,{cookieDigest:digest(value)}));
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
  async listAccounts(actor:VerifiedIdentity):Promise<{accounts:AccountDescription[]}>{return this.transaction(async(tx,state)=>{await this.authorize(tx,state,actor);if(!actor.sessionId)throw unauthorized();const assertUnexpired=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,actor,{id:actor.sessionId});const accounts=await tx.select().from(schema.accounts).where(eq(schema.accounts.workspaceId,this.config.workspaceId)).orderBy(asc(schema.accounts.principalId));assertUnexpired();return {accounts:accounts.map(account=>this.description(account))};});}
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
