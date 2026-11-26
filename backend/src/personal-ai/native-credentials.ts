import postgres from 'postgres';
import type {RuntimeConfig} from '../config.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';
import {assertActorSession} from '../shared/actor-session.ts';
import {sealSecret,openSecret} from '../shared/vault.ts';

type Operation='resolve'|'describe'|'set'|'unset'|'get-record'|'set-record'|'delete-record'|'describe-record'|'list-records';
export interface NativeCredentialInput {operation:Operation;key?:string;value?:unknown;expectedVersion?:string}
type Row={version:string;envelope:string|null};
const invalid=()=>new DomainError('原生凭据请求格式无效。',422,'INVALID_REQUEST');
const unauthorized=()=>new DomainError('登录会话已失效。',401,'UNAUTHORIZED');
const reference=/^[A-Za-z_][A-Za-z0-9_]*$/,recordKey=/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/;
function jsonValue(value:unknown,seen=new Set<object>()):boolean{
 if(value===null||typeof value==='string'||typeof value==='boolean')return true;
 if(typeof value==='number')return Number.isFinite(value);
 if(typeof value!=='object'||seen.has(value))return false;
 if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)return false;
 seen.add(value);const valid=Array.isArray(value)?Array.from(value).every(v=>jsonValue(v,seen)):Reflect.ownKeys(value).every(k=>typeof k==='string'&&jsonValue((value as Record<string,unknown>)[k],seen));seen.delete(value);return valid;
}
function validate(input:unknown):NativeCredentialInput{
 if(!input||typeof input!=='object'||Array.isArray(input))throw invalid();
 const value=input as Record<string,unknown>,op=value.operation;
 if(typeof op!=='string'||!['resolve','describe','set','unset','get-record','set-record','delete-record','describe-record','list-records'].includes(op)||Object.keys(value).some(k=>!['operation','key','value','expectedVersion'].includes(k)))throw invalid();
 if(op==='list-records'){if(Object.keys(value).length!==1)throw invalid();return {operation:'list-records'};}
 if(typeof value.key!=='string'||value.key.length>256||!(op.endsWith('record')?recordKey:reference).test(value.key))throw invalid();
 if(op==='set-record'||op==='delete-record'){if(typeof value.expectedVersion!=='string'||! /^(0|[1-9][0-9]{0,18})$/.test(value.expectedVersion)||BigInt(value.expectedVersion)>=9223372036854775807n)throw invalid();}
 else if(Object.hasOwn(value,'expectedVersion'))throw invalid();
 if(op==='set'){if(typeof value.value!=='string'||!value.value||JSON.stringify(value.value).length>16384)throw invalid();}
 else if(op==='set-record'){
  const record=value.value as Record<string,unknown>;
  if(!record||typeof record!=='object'||Array.isArray(record)||!jsonValue(record))throw invalid();
  if(record.kind==='api-key'){
   if(Object.keys(record).some(k=>!['kind','key','env'].includes(k))||record.key!==undefined&&(typeof record.key!=='string'||!record.key)||record.env!==undefined&&(!record.env||typeof record.env!=='object'||Array.isArray(record.env)||Object.entries(record.env).some(([k,v])=>!reference.test(k)||typeof v!=='string')))throw invalid();
  }else if(record.kind!=='grant'||!Object.hasOwn(record,'payload')||Object.keys(record).some(k=>!['kind','payload'].includes(k)))throw invalid();
  if(JSON.stringify(record).length>16384)throw invalid();
 }else if(Object.hasOwn(value,'value'))throw invalid();
 return value as unknown as NativeCredentialInput;
}

/** Private official-provider backing store. Caller identity is never selected by input. */
export class NativeCredentialRepository{
 private readonly client;
 constructor(private readonly config:RuntimeConfig){this.client=postgres(config.databaseUrl,{max:6,onnotice:()=>{}});}
 async execute(actor:VerifiedIdentity,input:unknown):Promise<unknown>{
  const command=validate(input);
  if(!this.config.auth)throw new DomainError('账号服务尚未配置。',503,'IDENTITY_UNAVAILABLE');
  if(!actor?.id||!actor.sessionId)throw unauthorized();
  const sessionId=actor.sessionId;
  return this.client.begin(async tx=>{
   await tx`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('metaontoos.account_id',${actor.id},true)`;
   // Same lock order as IdentityService: workspace, then session. Logout, disabling and policy changes
   // serialize with the entire credential operation rather than racing an earlier guard check.
   const shared=await tx`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`;
   const bindings=await tx`select a.principal_id,a.email,s.created_at,s.expires_at,s.revoked_at from metaontoos_identity.accounts a join metaontoos_identity.sessions s on s.workspace_id=a.workspace_id and s.account_id=a.id where a.workspace_id=${this.config.workspaceId} and a.id=${actor.id} and s.id=${sessionId} for share of s`;
   const state=shared[0]?.state as SharedState|undefined,binding=bindings[0];
   if(!state||!binding||binding.revoked_at||binding.principal_id!==actor.principalId||binding.email!==actor.email||new Date(binding.created_at).toISOString()!==actor.createdAt||new Date(binding.expires_at).getTime()<=Date.now()||!Number.isFinite(Date.parse(actor.expiresAt))||Date.parse(actor.expiresAt)<=Date.now())throw unauthorized();
   const member=state.members.find(m=>m.id===binding.principal_id);
   if(!member||member.kind!=='human'||member.status!=='active')throw new DomainError('当前人员已停用或未绑定。',403,'FORBIDDEN');
   assertActorSession(state,{...this.config,principalId:binding.principal_id,sessionCreatedAt:actor.createdAt});
   // Serialize the absent-row case too. Append-only tombstones retain version uniqueness after deletion.
   await tx`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([this.config.workspaceId,actor.id,'native-credentials'])},0))`;
   // Recheck expiry after waiting for credential exclusion, not only before taking the lock.
   if(new Date(binding.expires_at).getTime()<=Date.now()||Date.parse(actor.expiresAt)<=Date.now())throw unauthorized();
   assertActorSession(state,{...this.config,principalId:binding.principal_id,sessionCreatedAt:actor.createdAt});
   const decode=(row:Row,key:string,domain:string)=>JSON.parse(openSecret(row.envelope!,this.config.vaultKey,JSON.stringify(['native-credentials-v1',this.config.workspaceId,actor.id,domain,key,String(row.version)])));
   if(command.operation==='list-records'){
    const records=await tx<(Row&{reference:string})[]>`select distinct on (reference) reference,version,envelope from metaontoos_personal_ai.native_credentials where workspace_id=${this.config.workspaceId} and account_id=${actor.id} and domain='record' order by reference,version desc`;
    return records.filter(r=>r.envelope).map(r=>({key:r.reference,kind:decode(r,r.reference,'record').kind}));
   }
   const key=command.key!;
   const domain=command.operation.endsWith('record')?'record':'reference';
   const rows=await tx<Row[]>`select version,envelope from metaontoos_personal_ai.native_credentials where workspace_id=${this.config.workspaceId} and account_id=${actor.id} and domain=${domain} and reference=${key} order by version desc limit 1`;
   const row=rows[0],present=!!row?.envelope;
   const aad=(version:string)=>JSON.stringify(['native-credentials-v1',this.config.workspaceId,actor.id,domain,key,version]);
   if(command.operation==='describe')return present?{configured:true,source:'personal-runtime',writable:true}:{configured:false,writable:true};
   if(command.operation==='resolve')return present?decode(row!,key,domain):undefined;
   if(command.operation==='get-record')return {record:present?decode(row!,key,domain):null,version:String(row?.version??'0')};
   if(command.operation==='describe-record')return present?{configured:true,kind:decode(row!,key,domain).kind,writable:true}:{configured:false,writable:true};
   if(domain==='record'&&command.expectedVersion!==String(row?.version??'0'))throw new DomainError('凭据记录已变化，请重新读取。',409,'CREDENTIAL_CONFLICT');
   const deleting=command.operation==='unset'||command.operation==='delete-record';
   if(deleting&&!present)return undefined;
   const version=String(BigInt(row?.version??'0')+1n),envelope=deleting?null:sealSecret(JSON.stringify(command.value),this.config.vaultKey,aad(version));
   await tx`insert into metaontoos_personal_ai.native_credentials(workspace_id,account_id,domain,reference,version,envelope) values(${this.config.workspaceId},${actor.id},${domain},${key},${version},${envelope})`;
   return undefined;
  });
 }
 async close():Promise<void>{await this.client.end();}
}
