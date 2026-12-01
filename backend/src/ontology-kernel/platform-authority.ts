import type {OntologyTransaction} from '../ontology/repository.ts';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import {evaluateAccess,hasAnyObjectGrant,hasObjectGrant,normalizeSharedState} from '../shared/domain.ts';
import {assertPersistedCurrentSession,type PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import * as schema from '../identity/schema.ts';
import type {SharedState,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {KernelError,type Authorizer} from './contracts.ts';

export function copySessionEvidence(identity:PersistedCurrentSessionEvidence):PersistedCurrentSessionEvidence {
 return {...identity,sessionId:identity.sessionId}; // sessionId is intentionally non-enumerable on VerifiedIdentity.
}
export function platformAuthorizer(state:SharedState,workspaceId:string,identity:PersistedCurrentSessionEvidence,assertUnexpired:()=>void,readOnly=false):Authorizer {
 return async request=>{
  assertUnexpired();
  const deny=()=>{throw new KernelError('FORBIDDEN','Permission denied');};
  if(request.workspaceId!==workspaceId||request.principalId!==identity.principalId)deny();
  const write=request.action.endsWith(':write'),publish=request.action==='model:publish';
  if(readOnly&&(write||publish))deny();
  const sessionAgeMinutes=(Date.now()-Date.parse(identity.createdAt))/60000;
  if((request.action==='object:read'||request.action==='object:write')&&request.resourceId&&hasObjectGrant(state,identity.principalId,request.resourceId)){
   const decision=evaluateAccess(state,{subjectId:identity.principalId,resourceId:`object:${request.resourceId}`,action:request.action==='object:read'?'read':'write',sessionAgeMinutes},false);
   if(decision.decision!=='allow'||decision.scope!=='all'||request.field!==undefined&&decision.hiddenFields.includes(request.field))deny();
   return {revision:String(state.revision)};
  }
  if(request.action==='relation:read'&&hasAnyObjectGrant(state,identity.principalId))return {revision:String(state.revision)};
  const requirements:Array<[string,SharedAction]>=request.action==='model:write'?[['ontology','write']]:publish?[['ontology','publish']]:write?[['ontology','write'],['data','write'],['data','manage']]:[['ontology','read'],['data','read']];
  for(const [resourceId,action] of requirements){
   const decision=evaluateAccess(state,{subjectId:identity.principalId,resourceId,action,sessionAgeMinutes},false);
   if(decision.decision!=='allow'||decision.scope!=='all'||request.field!==undefined&&decision.hiddenFields.includes(request.field))deny();
   // Field masks are partial visibility, not a denial of the whole resource. Model/operation
   // reads expose structure; object reads are filtered per field above. Management is different:
   // a manager must not silently operate on a partially visible resource.
   if(decision.hiddenFields.length&&action==='manage')deny();
  }
  return {revision:String(state.revision)};
 };
}
export interface AuthorizationLease {transaction?:OntologyTransaction;authorizer:Authorizer;principalId:string;workspaceId:string;authorizationRevision:string;assertUnexpired:()=>void}
/** No retry here: Graph owns commit outcome. PG only holds authorization locks. */
export async function withAuthorizationLease<T,L>(transaction:(run:(lease:L)=>Promise<T>)=>Promise<T>,run:(lease:L)=>Promise<T>):Promise<T>{
 let completed=false,result:T;
 try{return await transaction(async lease=>{result=await run(lease);completed=true;return result;});}
 catch(error){if(completed&&result!&&typeof result==='object'&&'state' in result&&['committed','unknown'].includes(String(result.state)))return result;throw error;}
}
export class PlatformAuthority {
 private readonly client;private readonly db;
 constructor(private readonly config:RuntimeConfig){this.client=postgres(config.databaseUrl,{max:4,onnotice:()=>{}});this.db=drizzle(this.client,{schema});}
 async withLease<T>(identity:PersistedCurrentSessionEvidence|undefined,run:(lease:AuthorizationLease)=>Promise<T>):Promise<T>{
  if(!this.config.auth||!identity?.sessionId)throw new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');
  const evidence=copySessionEvidence(identity);
  return withAuthorizationLease<T,AuthorizationLease>(callback=>this.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
   // Authorization only needs a stable snapshot, not a row-level write barrier.
   // `FOR KEY SHARE` coexists with the shared writer's `FOR NO KEY UPDATE`, so long
   // tool calls cannot block configuration saves (and vice versa) until the 15s timeout.
   const rows=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`) as unknown as Array<{state:SharedState}>;
   if(!rows[0])throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
   const state=normalizeSharedState(rows[0].state);
   const assertUnexpired=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,evidence,{id:evidence.sessionId!});
   return callback({transaction:tx as unknown as OntologyTransaction,workspaceId:this.config.workspaceId,principalId:evidence.principalId,authorizationRevision:String(state.revision),assertUnexpired,authorizer:platformAuthorizer(state,this.config.workspaceId,evidence,assertUnexpired,this.config.sharedReadOnly)});
  }),run);
 }
 close(){return this.client.end();}
}
