import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import {assertPersistedCurrentSession} from '../identity/current-session.ts';
import {normalizeSharedState} from '../shared/domain.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {APPLICATION_LIMITS,validateApplicationRequest,type ApplicationProposal,type ApplicationAudit,type ApplicationView,type ProposalInput,type ProposalTarget,type ProposalDecision,type ApplicationCapability,type ApplicationEligibility,type ApplicationList} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import * as schema from '../ontology/schema.ts';
import type {OntologyTransaction as Tx} from '../ontology/repository.ts';
import {openBoundObjectReader} from '../ontology/bound-data.ts';
import {openObjectStateSession,type StatefulRow} from '../data/object-state.ts';
import {lockWorkspaceAssets} from '../data/asset-lock.ts';
import {compilePredicates,matchesPredicates,readExactDecimal,addDecimal,decimal,formatDecimal,OBJECT_QUERY_LIMITS} from '../ontology/object-query.ts';
import {applicationAuthority,applicationReadAuthority} from './authority.ts';
import {resolveProvider,assignments,fingerprint,reject} from './provider.ts';
import {createActiveModelReader,type ActiveModelReader} from '../ontology-kernel/model-reader.ts';
import {DomainError} from '../ontology/domain.ts';
export interface ApplicationActor {identity:VerifiedIdentity;invocation:'human'|'agent'}
type Admission={tx:Tx;state:SharedState;snapshot:OntologySnapshot;scope:RuntimeConfig;live:()=>void;actor:ApplicationActor;active:()=>void;commitChecks:(()=>void)[]};
const rows=<T>(v:unknown)=>v as T[];
const bounded=<T>(v:T):T=>{if(Buffer.byteLength(JSON.stringify(v))>APPLICATION_LIMITS.responseBytes)reject('APPLICATION_RESPONSE_LIMIT',422);return v;};
const errorCode=(e:unknown)=>e instanceof DomainError?e.code:'APPLICATION_SQL_FAILED';
export class ApplicationRepository {
 private readonly client;private readonly db;private activeReader?:ActiveModelReader;
 constructor(private readonly config:RuntimeConfig,private readonly providedReader?:ActiveModelReader){this.client=postgres(config.databaseUrl,{max:4,onnotice:()=>{}});this.db=drizzle(this.client,{schema});}
 /** Built lazily so a legacy-only deployment does not open a kernel client/authority pool it never uses. */
 private modelReader():ActiveModelReader{return this.activeReader??=this.providedReader??createActiveModelReader(this.config);}
 private async transaction<T>(actor:ApplicationActor,run:(a:Admission)=>Promise<T>,capability=false):Promise<T>{
  if(!actor?.identity?.sessionId||!this.config.auth||!['human','agent'].includes(actor.invocation))reject('UNAUTHORIZED',401);
  return this.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
   const [shared]=rows<{state:SharedState}>(await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`));
   if(!shared)reject('AUTHORIZATION_UNAVAILABLE',503);
   const state=normalizeSharedState(shared!.state);
   const live=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,actor.identity,{id:actor.identity.sessionId!});
   if(capability)applicationReadAuthority(state,actor.identity.principalId,this.age(actor));else applicationAuthority(state,actor.identity.principalId,'0',this.age(actor));
   const [workspace]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_ontology.workspaces where id=${this.config.workspaceId} for share`));
   if(!workspace)reject('APPLICATION_WORKSPACE_UNAVAILABLE',404);
   // Consumers read the kernel's active published model (D9). The frozen PostgreSQL snapshot stopped
   // being authoritative at I1c, so it is not read on this path and cannot act as a second authority.
   const published=await this.modelReader().readActiveWorkbenchModel(actor.identity,this.config.workspaceId);
   const snapshot:OntologySnapshot={schemaVersion:1,revision:published.revision,source:'database',updatedAt:published.updatedAt??new Date().toISOString(),model:published.model};
   await lockWorkspaceAssets(tx,this.config.workspaceId);live();
   let active=true;const commitChecks:(()=>void)[]=[];
   try{
    const result=await run({tx,state,snapshot,scope:{...this.config,principalId:actor.identity.principalId,sessionCreatedAt:actor.identity.createdAt},live,actor,commitChecks,active:()=>{if(!active)reject('BOUND_READER_CLOSED');}});
    const response=bounded(result);live();for(const check of commitChecks)check();return response;
   }finally{active=false;}
  },{isolationLevel:'read committed'});
 }
 private age(actor:ApplicationActor){return Math.max(0,(Date.now()-Date.parse(actor.identity.createdAt))/60000);}
 private async locked(a:Admission,id:string){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))reject('APPLICATION_NOT_FOUND',404);
  const [row]=rows<{record:ApplicationProposal}>(await a.tx.execute(sql`select record from metaontoos_application.proposals where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
  if(!row)reject('APPLICATION_NOT_FOUND',404);a.live();return row!.record;
 }
 private gate(a:Admission,p:ApplicationProposal,confirm=false){
  a.live();
  const current=applicationAuthority(a.state,a.actor.identity.principalId,p.amount,this.age(a.actor),confirm);
  const initiating=applicationAuthority(a.state,p.proposer.principalId,p.amount);
  if(current.policy!==p.pins.policy||initiating.policy!==p.pins.policy)reject('APPLICATION_POLICY_STALE');
  return current;
 }
 private async scan(a:Admission,input:ProposalInput,assertWrite?:()=>Promise<void>){
  const provider=resolveProvider(a.snapshot,input),after=assignments(provider,input);
  const reader=await openBoundObjectReader(a.tx,{scope:a.scope,snapshot:a.snapshot,assertActive:a.active,assertDataRead:async()=>{a.live();applicationAuthority(a.state,a.actor.identity.principalId,'0',this.age(a.actor));}},{objectId:input.objectId,mode:'published',version:input.version});
  const state=await openObjectStateSession(a.tx,{scope:a.scope,snapshot:a.snapshot},reader,assertWrite?{mode:'write',assertWrite}:{mode:'read'});
  if(!state)reject('APPLICATION_IDENTITY_UNAVAILABLE',422);
  const filters=[...input.filters,...provider.binding.preconditions],predicates=compilePredicates(reader.fields,filters);
  const relevantIds=[...new Set([...filters.map(f=>f.propertyId),...Object.keys(after),...(provider.binding.amount.kind==='sum'?[provider.binding.amount.propertyId]:[])])].sort();
  for(const source of reader.sources)for(const id of relevantIds){const property=reader.fields.find(p=>p.id===id);if(property?.origin!=='platform'&&!source.mappedPropertyIds.includes(id))reject('APPLICATION_PROPERTY_UNMAPPED',422);}
  const targets:ProposalTarget[]=[];let amount=decimal('0');
  await state!.reader.scan({maxRows:OBJECT_QUERY_LIMITS.maxRows},async batch=>{
   for(const row of batch as StatefulRow[]){
    const monetary=provider.binding.amount.kind==='sum'?readExactDecimal(row,provider.binding.amount.propertyId):decimal('0');
    if(!matchesPredicates(row,predicates))continue;
    if(targets.length>=APPLICATION_LIMITS.maxTargets)reject('APPLICATION_TARGET_LIMIT',422);
    amount=addDecimal(amount,monetary);
    targets.push({businessIdentityKey:row.state.businessIdentityKey,canonicalRowId:row.canonicalRowId,revision:row.state.revision,before:Object.fromEntries(Object.keys(after).map(k=>[k,row.values[k]??null])),after,
     relevant:Object.fromEntries(relevantIds.map(k=>[k,{value:row.values[k]??null,raw:row.rawValues[k]??null}])),
     definitionFingerprint:row.state.definitionFingerprint,identitySchemaFingerprint:row.state.identitySchemaFingerprint,platformSchemaFingerprint:row.state.platformSchemaFingerprint});
   }
  });
  targets.sort((x,y)=>x.businessIdentityKey.localeCompare(y.businessIdentityKey));
  if(!targets.length)reject('APPLICATION_NO_TARGETS',422);
  a.live();return {state:state!,targets,amount:formatDecimal(amount),definition:provider.definition,provider:provider.provider,sources:fingerprint(reader.sources)};
 }
 private async audit(a:Admission,p:ApplicationProposal,event:string,code:string|null=null){
  const record:ApplicationAudit={id:randomUUID(),proposalId:p.id,event,actorId:a.actor.identity.principalId,accountId:a.actor.identity.id,invocation:a.actor.invocation,at:new Date().toISOString(),digest:p.digest,errorCode:code,result:structuredClone(p.result)};
  await a.tx.execute(sql`insert into metaontoos_application.audit(workspace_id,id,proposal_id,record) values(${this.config.workspaceId},${record.id}::uuid,${p.id}::uuid,${JSON.stringify(record)}::jsonb)`);
 }
 private async write(a:Admission,p:ApplicationProposal){await a.tx.execute(sql`update metaontoos_application.proposals set record=${JSON.stringify(p)}::jsonb where workspace_id=${this.config.workspaceId} and id=${p.id}::uuid`);}
 private async view(a:Admission,p:ApplicationProposal,currentEligibility=true):Promise<ApplicationView>{
  const audit=rows<{record:ApplicationAudit}>(await a.tx.execute(sql`select record from metaontoos_application.audit where workspace_id=${this.config.workspaceId} and proposal_id=${p.id}::uuid order by record->>'at',id limit 100`)).map(r=>r.record);
  return bounded({proposal:p,audit,eligibility:currentEligibility?this.eligibility(a,p):{canConfirm:false,canExecute:false,code:'APPLICATION_REFRESH_REQUIRED',confirmGroupId:p.pins.policyId}});
 }
 private eligibility(a:Admission,p:ApplicationProposal,stale=false):ApplicationEligibility {
  const confirmGroupId=a.state.policies.find(policy=>policy.id===p.pins.policyId)?.effective?.confirmGroupId??p.pins.policyId;
  const denied=(code:string):ApplicationEligibility=>({canConfirm:false,canExecute:false,code,confirmGroupId});
  if(stale)return denied('APPLICATION_REFRESH_REQUIRED');
  if(a.actor.invocation!=='human')return denied('APPLICATION_HUMAN_REQUIRED');
  try{this.gate(a,p,true);this.unexpired(p);}catch(e){return denied(errorCode(e));}
  if(p.status==='pending')return {canConfirm:true,canExecute:false,code:'HUMAN_CONFIRMATION_REQUIRED',confirmGroupId};
  if(p.status==='confirmed'&&p.confirmation?.accountId===a.actor.identity.id)return {canConfirm:false,canExecute:true,code:'EXPLICIT_EXECUTION_REQUIRED',confirmGroupId};
  return denied(p.status==='confirmed'?'APPLICATION_CONFIRMING_ACCOUNT_REQUIRED':'APPLICATION_TERMINAL');
 }
 private async receipt(a:Admission,key:string,fp:string){
  await a.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['application-key',this.config.workspaceId,a.actor.identity.id,key])},0))`);a.live();
  const [row]=rows<{fingerprint:string;record:ApplicationView}>(await a.tx.execute(sql`select fingerprint,record from metaontoos_application.receipts where workspace_id=${this.config.workspaceId} and account_id=${a.actor.identity.id}::uuid and idempotency_key=${key}`));
  if(row){
   if(row.fingerprint!==fp)reject('IDEMPOTENCY_CONFLICT');this.gate(a,row.record.proposal);
   const current=await this.locked(a,row.record.proposal.id);
   return {...row.record,eligibility:this.eligibility(a,current,current.revision!==row.record.proposal.revision||current.digest!==row.record.proposal.digest||current.status!==row.record.proposal.status)};
  }return null;
 }
 private async saveReceipt(a:Admission,key:string,fp:string,view:ApplicationView){bounded(view);const record={proposal:view.proposal,audit:view.audit};await a.tx.execute(sql`insert into metaontoos_application.receipts(workspace_id,account_id,idempotency_key,fingerprint,proposal_id,record) values(${this.config.workspaceId},${a.actor.identity.id}::uuid,${key},${fp},${view.proposal.id}::uuid,${JSON.stringify(record)}::jsonb)`);return view;}
 /** Safe evidence after a known outer transaction rollback (including expired/revoked admission).
  * This path cannot initiate execution or disclose business values, and never overwrites a receipt.
  * It uses a fresh healthy transaction, not the aborted transaction that rejected the request. */
 private async recordRejectedExecution(actor:ApplicationActor,id:string,request:ProposalDecision,fp:string,code:string){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)||!actor.identity?.sessionId)return;
  await this.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
   await tx.execute(sql`select id from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`);
   const [account]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_identity.accounts where workspace_id=${this.config.workspaceId} and id=${actor.identity.id} and principal_id=${actor.identity.principalId}`));
   if(!account)return;
   await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['application-key',this.config.workspaceId,actor.identity.id,request.idempotencyKey])},0))`);
   const prior=rows(await tx.execute(sql`select fingerprint from metaontoos_application.receipts where workspace_id=${this.config.workspaceId} and account_id=${actor.identity.id}::uuid and idempotency_key=${request.idempotencyKey}`));
   if(prior.length)return;
   const [row]=rows<{record:ApplicationProposal}>(await tx.execute(sql`select record from metaontoos_application.proposals where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
   if(!row)return;const p=row.record;
   // Only the bound confirmer's exact confirmed attempt may terminalize a failed proposal.
   if(p.status!=='confirmed'||p.confirmation?.accountId!==actor.identity.id||p.digest!==request.digest||p.revision!==request.revision)return;
   p.status='failed';p.revision++;p.result={executionId:randomUUID(),finishedAt:new Date().toISOString(),errorCode:code,changes:[]};
   const a={tx,actor} as Admission;
   await this.write(a,p);await this.audit(a,p,'failed',code);await this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p,false));
  });
 }
 capability(actor:ApplicationActor,input:unknown):Promise<ApplicationCapability>{
  const selection=validateApplicationRequest('capability',input);
  return this.transaction(actor,async a=>{
   try{
    let provider:ReturnType<typeof resolveProvider>|undefined;
    try{provider=resolveProvider(a.snapshot,selection);}catch(e){if(!(e instanceof DomainError)||e.code!=='APPLICATION_DEFINITION_ONLY')throw e;}
    if(provider)applicationAuthority(a.state,actor.identity.principalId,'0',this.age(actor));
    const source=await openBoundObjectReader(a.tx,{scope:a.scope,snapshot:a.snapshot,assertActive:a.active,assertDataRead:async()=>{a.live();applicationReadAuthority(a.state,actor.identity.principalId,this.age(actor));}},{objectId:selection.objectId,mode:'published',version:selection.version});
    if(!source.sources.length)return {selection,status:'definition-only',code:'APPLICATION_NO_BOUND_DATA',humanConfirmationRequired:true};
    const state=await openObjectStateSession(a.tx,{scope:a.scope,snapshot:a.snapshot},source);
    if(provider&&!state)reject('APPLICATION_IDENTITY_UNAVAILABLE',422);
    // Capability is read-only and truthful about disabled/incomplete/ambiguous sources.
    // A later proposal still performs its own one complete scan with parameters and predicates.
    await (state?.reader??source).scan({maxRows:OBJECT_QUERY_LIMITS.maxRows},async()=>{});
    return provider?{selection,status:'executable',code:'HUMAN_CONFIRMATION_REQUIRED',humanConfirmationRequired:true,provider:provider.provider}:{selection,status:'queryable',code:'APPLICATION_DEFINITION_ONLY',humanConfirmationRequired:true};
   }catch(e){if(!(e instanceof DomainError))throw e;return {selection,status:'unavailable',code:e.code,humanConfirmationRequired:true};}
  },true);
 }
 create(actor:ApplicationActor,input:unknown){
  const request=validateApplicationRequest('create',input),fp=fingerprint(['create',actor.invocation,request]);
  return this.transaction(actor,async a=>{
   const previous=await this.receipt(a,request.idempotencyKey,fp);if(previous)return previous;
   const scanned=await this.scan(a,request),policy=applicationAuthority(a.state,actor.identity.principalId,scanned.amount,this.age(actor));
   const createdAt=new Date().toISOString(),expiresAt=new Date(Date.now()+policy.minutes*60000).toISOString();
   const p:ApplicationProposal={id:randomUUID(),status:'pending',revision:0,digest:'',request,proposer:{accountId:actor.identity.id,principalId:actor.identity.principalId,invocation:actor.invocation},createdAt,expiresAt,amount:scanned.amount,targets:scanned.targets,
    pins:{definition:scanned.definition,sources:scanned.sources,provider:scanned.provider,policy:policy.policy,policyId:policy.policyId,policyVersion:policy.policyVersion},confirmation:null,result:null};
   p.digest=fingerprint(p);bounded(p);
   a.commitChecks.push(()=>{this.gate(a,p);this.unexpired(p);});
   await a.tx.execute(sql`insert into metaontoos_application.proposals(workspace_id,id,record) values(${this.config.workspaceId},${p.id}::uuid,${JSON.stringify(p)}::jsonb)`);
   await this.audit(a,p,'proposed');return this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p));
  });
 }
 read(actor:ApplicationActor,id:string){return this.transaction(actor,async a=>{const p=await this.locked(a,id);this.gate(a,p);return this.view(a,p);});}
 list(actor:ApplicationActor,input:unknown):Promise<ApplicationList>{
  const request=validateApplicationRequest('list',input);
  return this.transaction(actor,async a=>{
   // Fixed scan bound: an inaccessible/stale entry fails closed as its exact read would.
   // Never scan an unbounded backlog to fill a visible page.
   const records=rows<{record:ApplicationProposal}>(await a.tx.execute(sql`select record from metaontoos_application.proposals where workspace_id=${this.config.workspaceId} and id > ${request.after??'00000000-0000-0000-0000-000000000000'}::uuid order by id limit ${request.limit+1}`));
   for(const {record} of records)this.gate(a,record);
   const items=records.slice(0,request.limit).map(({record:p})=>({id:p.id,status:p.status,revision:p.revision,selection:{objectId:p.request.objectId,version:p.request.version,actionId:p.request.actionId,flowId:p.request.flowId},createdAt:p.createdAt,expiresAt:p.expiresAt,amount:p.amount,targetCount:p.targets.length}));
   return {request,items,nextCursor:records.length>request.limit?items.at(-1)!.id:null};
  });
 }
 private human(actor:ApplicationActor){if(actor.invocation!=='human')reject('APPLICATION_HUMAN_REQUIRED',403);}
 private unexpired(p:ApplicationProposal){if(Date.parse(p.expiresAt)<=Date.now())reject('APPLICATION_PROPOSAL_EXPIRED');if(p.confirmation&&Date.parse(p.confirmation.expiresAt)<=Date.now())reject('APPLICATION_CONFIRMATION_EXPIRED');}
 private decision(p:ApplicationProposal,input:ProposalDecision){if(p.digest!==input.digest||p.revision!==input.revision)reject('APPLICATION_PROPOSAL_STALE');if(Date.parse(p.expiresAt)<=Date.now())reject('APPLICATION_PROPOSAL_EXPIRED');}
 confirm(actor:ApplicationActor,id:string,input:unknown){
  this.human(actor);const request=validateApplicationRequest('confirm',input),fp=fingerprint(['confirm',id,request]);
  return this.transaction(actor,async a=>{
   const previous=await this.receipt(a,request.idempotencyKey,fp);if(previous){this.gate(a,previous.proposal,true);return previous;}
   const p=await this.locked(a,id),policy=this.gate(a,p,true);this.decision(p,request);
   resolveProvider(a.snapshot,p.request);
   if(p.status!=='pending')reject('APPLICATION_NOT_PENDING');
   p.status='confirmed';p.revision++;p.confirmation={accountId:actor.identity.id,principalId:actor.identity.principalId,sessionId:actor.identity.sessionId!,at:new Date().toISOString(),expiresAt:new Date(Math.min(Date.parse(p.expiresAt),Date.now()+policy.minutes*60000)).toISOString(),digest:p.digest};
   a.commitChecks.push(()=>{this.gate(a,p,true);this.unexpired(p);});
   await this.write(a,p);await this.audit(a,p,'confirmed');a.live();this.gate(a,p,true);
   return this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p));
  });
 }
 async execute(actor:ApplicationActor,id:string,input:unknown):Promise<ApplicationView>{
  this.human(actor);const request=validateApplicationRequest('execute',input),fp=fingerprint(['execute',id,request]);
  try{return await this.transaction(actor,async a=>{
   const previous=await this.receipt(a,request.idempotencyKey,fp);if(previous){this.gate(a,previous.proposal,true);return previous;}
   const p=await this.locked(a,id);
   if(p.status!=='confirmed')reject('APPLICATION_NOT_CONFIRMED');
   if(p.confirmation?.accountId!==actor.identity.id)reject('APPLICATION_CONFIRMING_ACCOUNT_REQUIRED',403);
   // A fresh key cannot turn a mismatched decision into an authorized failed attempt.
   // Expiry remains inside the attempt boundary so a valid but expired attempt is durable.
   if(p.digest!==request.digest||p.revision!==request.revision)reject('APPLICATION_PROPOSAL_STALE');
   const admittedRevision=p.revision;
   const executionId=randomUUID();
   // Nested Drizzle transaction is a same-connection savepoint, not an independent transaction.
   try{await a.tx.transaction(async savepoint=>{
    const current={...a,tx:savepoint};
    const assertWrite=async()=>{this.gate(current,p,true);this.decision(p,request);if(!p.confirmation||p.confirmation.digest!==p.digest||Date.parse(p.confirmation.expiresAt)<=Date.now())reject('APPLICATION_CONFIRMATION_EXPIRED');};
    await assertWrite();
    const fresh=await this.scan(current,p.request,assertWrite);
    if(fresh.definition!==p.pins.definition||fresh.provider!==p.pins.provider||fresh.sources!==p.pins.sources)reject('APPLICATION_DEFINITION_STALE');
    if(fresh.amount!==p.amount||fingerprint(fresh.targets)!==fingerprint(p.targets))reject('APPLICATION_TARGETS_STALE');
    const changes=await fresh.state.compareAndSet({executionId,assertWrite},p.targets.map(t=>({businessIdentityKey:t.businessIdentityKey,expectedRevision:t.revision,values:t.after})));
    await assertWrite();
    p.result={executionId,finishedAt:new Date().toISOString(),errorCode:null,changes};p.status='succeeded';p.revision++;
    await this.write(current,p);await this.audit(current,p,'succeeded');
    // Include successful receipt within the savepoint, so SQL/size failure rolls back business writes.
    await this.saveReceipt(current,request.idempotencyKey,fp,await this.view(current,p));
    a.live();this.gate(a,p,true);
    if(Date.parse(p.expiresAt)<=Date.now()||Date.parse(p.confirmation!.expiresAt)<=Date.now())reject('APPLICATION_CONFIRMATION_EXPIRED');
    a.commitChecks.push(()=>{if(p.status==='succeeded'){this.gate(a,p,true);this.unexpired(p);}});
   });}catch(e){
    // The savepoint has been rolled back before writing a durable safe failure.
    // Network/connection failures cannot be represented as known rollback.
    const code=(e as any)?.cause?.code??(e as any)?.code;
    if(!(e instanceof DomainError)&&!(typeof code==='string'&&/^[0-9A-Z]{5}$/.test(code)&&!/^08/.test(code)))throw e;
    p.status='failed';p.revision=admittedRevision+1;p.result={executionId,finishedAt:new Date().toISOString(),errorCode:errorCode(e),changes:[]};
    await this.write(a,p);await this.audit(a,p,'failed',p.result.errorCode);
    await this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p));
   }
   return this.view(a,p);
  });}catch(e){
   if(e instanceof DomainError){await this.recordRejectedExecution(actor,id,request,fp,e.code);throw e;}
   // A disconnect at COMMIT has no safe local outcome. Same-key receipt/read reconciliation only.
   throw new DomainError('执行结果尚未确认；请读取提案并使用相同幂等键核对，不能换键重试。',503,'APPLICATION_COMMIT_UNKNOWN');
  }
 }
 close(){const reader=this.activeReader?.close?.();return Promise.all([this.client.end(),...(reader===undefined?[]:[reader])]).then(()=>undefined);}
}
