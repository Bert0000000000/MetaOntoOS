import {and,eq} from 'drizzle-orm';
import type {PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {VerifiedIdentity} from './service.ts';
import {DomainError} from '../ontology/domain.ts';
import * as schema from './schema.ts';
export type PersistedCurrentSessionEvidence=Pick<VerifiedIdentity,'id'|'principalId'|'email'|'label'|'createdAt'|'expiresAt'|'sessionAgeMinutes'|'sessionId'>;
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
const unauthorized=()=>new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');

/** Caller holds the Shared workspace lock. Only persisted platform evidence is read;
 * provider verification/refresh and token decryption must stay outside this boundary. */
export async function assertPersistedCurrentSession(tx:Pick<Tx,'select'>,state:SharedState,workspaceId:string,expected:PersistedCurrentSessionEvidence|undefined,binding:{id:string}|{cookieDigest:string}):Promise<()=>void>{
 if(!expected)throw unauthorized();
 const [session]=await tx.select({id:schema.sessions.id,accountId:schema.sessions.accountId,createdAt:schema.sessions.createdAt,expiresAt:schema.sessions.expiresAt,providerExpiresAt:schema.sessions.providerExpiresAt,revokedAt:schema.sessions.revokedAt}).from(schema.sessions).where(and(eq(schema.sessions.workspaceId,workspaceId),'id' in binding?eq(schema.sessions.id,binding.id):eq(schema.sessions.cookieDigest,binding.cookieDigest))).for('share');
 if(!session||session.revokedAt||session.accountId!==expected.id||expected.sessionId&&session.id!==expected.sessionId)throw unauthorized();
 const [account]=await tx.select().from(schema.accounts).where(and(eq(schema.accounts.workspaceId,workspaceId),eq(schema.accounts.id,session.accountId))); // Account bindings are immutable; Shared serializes all supported identity mutations.
 if(!account||account.principalId!==expected.principalId||account.email!==expected.email)throw unauthorized();
 const principal=state.members.find(member=>member.id===account.principalId);
 if(!principal||principal.kind!=='human'||principal.status!=='active')throw new DomainError('当前身份没有此操作的权限。',403,'FORBIDDEN');
 const minutes=state.identity.effective?.sessionMinutes;
 if(typeof minutes!=='number'||!Number.isSafeInteger(minutes)||minutes<5||minutes>1440)throw new DomainError('账号接入尚未完成配置，请联系管理员。',503,'IDENTITY_UNAVAILABLE');
 const created=Date.parse(session.createdAt),providerExpiry=Date.parse(session.providerExpiresAt),expires=Math.min(Date.parse(session.expiresAt),created+minutes*60000,Date.parse(expected.expiresAt));
 // Locks keep persisted evidence current, but elapsed wall time can still expire it
 // while waiting for later resource/call locks. Recheck immediately before commit.
 const assertUnexpired=()=>{const now=Date.now();if(!Number.isFinite(created)||created>now||created!==Date.parse(expected.createdAt)||!Number.isFinite(expires)||expires<=now||!Number.isFinite(providerExpiry)||providerExpiry<=now)throw unauthorized();};
 assertUnexpired();return assertUnexpired;
}
