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
import type {PlatformValue} from '../../../frontend/packages/workbench/src/contracts/object-state.ts';
import {APPLICATION_LIMITS,validateApplicationRequest,type ApplicationProposal,type ApplicationAudit,type ApplicationView,type ProposalInput,type ProposalTarget,type ProposalDecision,type ApplicationCapability,type ApplicationEligibility,type ApplicationList,type ApplicationApp,type ApplicationAppSummary,type ApplicationAppList,type ApplicationAppVersion,type ApplicationAppVersionSummary,type ApplicationAppVersionList,type ApplicationAppVersionView,type ApplicationRun,type ApplicationRunEvent,type ApplicationRunEventInput,type ApplicationRunSummary,type ApplicationRunList,type ApplicationRunView,type ApplicationBuilderTrigger,type ApplicationSelection,type ApplicationAuthoringCatalog} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import * as schema from '../ontology/schema.ts';
import type {OntologyTransaction as Tx} from '../ontology/repository.ts';
import {openBoundObjectReader} from '../ontology/bound-data.ts';
import {openObjectStateSession,type StatefulRow} from '../data/object-state.ts';
import {readAfterSharedAssetLock} from '../data/asset-lock.ts';
import {compilePredicates,matchesPredicates,readExactDecimal,addDecimal,decimal,formatDecimal,OBJECT_QUERY_LIMITS} from '../ontology/object-query.ts';
import {applicationAuthority,applicationAuthoringAuthority,applicationReadAuthority} from './authority.ts';
import {applicationAuthoringCatalog,applicationDraftFromSelection} from './authoring.ts';
import {resolveProvider,assignments,fingerprint,reject,DEFINITION_PIN_VERSION,wholeModelDefinition,definitionScope,actionFormCoversParameters} from './provider.ts';
import {createActiveModelReader,type ActiveModelReader} from '../ontology-kernel/model-reader.ts';
import {DomainError} from '../ontology/domain.ts';
export interface ApplicationActor {identity:VerifiedIdentity;invocation:'human'|'agent'}
/** Persisted per-binding pins of a builder-v2 published app (stored inside the app JSONB record). */
type PublishedBinding={id:string;selection:ApplicationSelection;definition:string;provider:string};
type PublishedApplicationApp=ApplicationApp&{publishedBindings?:PublishedBinding[]};
/** Whole-app pin: order-independent digest over every bound selection and its executable definition. */
const publishedBindingsDigest=(bindings:readonly{id:string;selection:ApplicationSelection;definition:string}[])=>fingerprint(bindings.map(({id,selection,definition})=>({id,selection,definition})).sort((left,right)=>left.id<right.id?-1:left.id>right.id?1:0));
type Admission={tx:Tx;state:SharedState;snapshot:OntologySnapshot;modelRef:{modelId:string;version:string};scope:RuntimeConfig;live:()=>void;actor:ApplicationActor;active:()=>void;commitChecks:(()=>void)[]};
const rows=<T>(v:unknown)=>v as T[];
const bounded=<T>(v:T):T=>{if(Buffer.byteLength(JSON.stringify(v))>APPLICATION_LIMITS.responseBytes)reject('APPLICATION_RESPONSE_LIMIT',422);return v;};
const errorCode=(e:unknown)=>e instanceof DomainError?e.code:'APPLICATION_SQL_FAILED';
/** Listing is a read: these codes surface as a per-item refresh hint instead of failing the page. */
const REFRESH_REQUIRED:ReadonlySet<string>=new Set(['APPLICATION_REFRESH_REQUIRED','APPLICATION_POLICY_STALE','APPLICATION_PROPOSAL_EXPIRED','APPLICATION_CONFIRMATION_EXPIRED']);
/** Transient SQLSTATEs (serialization/deadlock/statement timeout) are rolled back, not durable
 * failures: the same idempotency key must be able to retry instead of replaying a failed receipt. */
const retryableSqlState=(code:string)=>code==='57014'||code.startsWith('40');
/** Lifecycle events are evidence of a proposal state; they cannot relabel an arbitrary transition. */
const PROPOSAL_RUN_STATUS:Partial<Record<ApplicationBuilderTrigger,ApplicationProposal['status']>>={'proposal-created':'pending','proposal-confirmed':'confirmed','proposal-succeeded':'succeeded','proposal-failed':'failed','proposal-compensated':'compensated'};
class ApplicationRetryableError extends DomainError {
 constructor(readonly sqlState:string){super('本次执行未取得完成结果；请使用相同幂等键重试。',503,'APPLICATION_RETRYABLE');}
}
export class ApplicationRepository {
 private readonly client;private readonly db;private activeReader?:ActiveModelReader;
 constructor(private readonly config:RuntimeConfig,private readonly providedReader?:ActiveModelReader){this.client=postgres(config.databaseUrl,{max:4,onnotice:()=>{}});this.db=drizzle(this.client,{schema});}
 /** Built lazily so a legacy-only deployment does not open a kernel client/authority pool it never uses. */
 private modelReader():ActiveModelReader{return this.activeReader??=this.providedReader??createActiveModelReader(this.config);}
 private async transaction<T>(actor:ApplicationActor,run:(a:Admission)=>Promise<T>,capability=false,authoring=false):Promise<T>{
  if(!actor?.identity?.sessionId||!this.config.auth||!['human','agent'].includes(actor.invocation))reject('UNAUTHORIZED',401);
  return this.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
   const [shared]=rows<{state:SharedState}>(await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`));
   if(!shared)reject('AUTHORIZATION_UNAVAILABLE',503);
   const state=normalizeSharedState(shared!.state);
   const live=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,actor.identity,{id:actor.identity.sessionId!});
   if(capability)applicationReadAuthority(state,actor.identity.principalId,this.age(actor));else if(authoring)applicationAuthoringAuthority(state,actor.identity.principalId,this.age(actor),true);else applicationAuthority(state,actor.identity.principalId,'0',this.age(actor));
   const [workspace]=rows<{id:string}>(await tx.execute(sql`select id from metaontoos_ontology.workspaces where id=${this.config.workspaceId} for share`));
   if(!workspace)reject('APPLICATION_WORKSPACE_UNAVAILABLE',404);
    // Consumers read the kernel's active published model (D9). Hold the shared application-assets
    // lock before reading it, so a model publication cannot commit between this snapshot and the
    // application write admitted under the same lock. The kernel's publication guard takes the
    // exclusive form of this lock. The frozen PostgreSQL snapshot stopped being authoritative at
    // I1c, so it is not read on this path and cannot act as a second authority.
    const published=await readAfterSharedAssetLock(tx,this.config.workspaceId,async()=>{
      live();
      return this.modelReader().readActiveWorkbenchModel(actor.identity,this.config.workspaceId);
    });
    const snapshot:OntologySnapshot={schemaVersion:1,revision:published.revision,source:'database',updatedAt:published.updatedAt??new Date().toISOString(),model:published.model};
   let active=true;const commitChecks:(()=>void)[]=[];
   try{
    const result=await run({tx,state,snapshot,modelRef:{modelId:published.modelRef.modelId,version:published.modelRef.version},scope:{...this.config,principalId:actor.identity.principalId,sessionCreatedAt:actor.identity.createdAt},live,actor,commitChecks,active:()=>{if(!active)reject('BOUND_READER_CLOSED');}});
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
  return bounded({proposal:p,audit,eligibility:currentEligibility?this.eligibility(a,p):{canConfirm:false,canExecute:false,canCompensate:false,code:'APPLICATION_REFRESH_REQUIRED',confirmGroupId:p.pins.policyId}});
 }
 private eligibility(a:Admission,p:ApplicationProposal,stale=false):ApplicationEligibility {
  const confirmGroupId=a.state.policies.find(policy=>policy.id===p.pins.policyId)?.effective?.confirmGroupId??p.pins.policyId;
  const denied=(code:string):ApplicationEligibility=>({canConfirm:false,canExecute:false,canCompensate:false,code,confirmGroupId});
  if(stale)return denied('APPLICATION_REFRESH_REQUIRED');
  if(a.actor.invocation!=='human')return denied('APPLICATION_HUMAN_REQUIRED');
  try{this.gate(a,p,true);}catch(e){return denied(errorCode(e));}
  if(p.status==='pending'){
   try{this.unexpired(p);}catch(e){return denied(errorCode(e));}
   return {canConfirm:true,canExecute:false,canCompensate:false,code:'HUMAN_CONFIRMATION_REQUIRED',confirmGroupId};
  }
  if(p.status==='confirmed'){
   try{this.unexpired(p);}catch(e){return denied(errorCode(e));}
   if(p.confirmation?.accountId===a.actor.identity.id)return {canConfirm:false,canExecute:true,canCompensate:false,code:'EXPLICIT_EXECUTION_REQUIRED',confirmGroupId};
   return denied('APPLICATION_CONFIRMING_ACCOUNT_REQUIRED');
  }
  // Compensation is a durable reversal, not an execution: it remains possible after the proposal window closes.
  if(p.status==='succeeded'&&p.confirmation?.accountId===a.actor.identity.id)return {canConfirm:false,canExecute:false,canCompensate:true,code:'EXPLICIT_COMPENSATION_REQUIRED',confirmGroupId};
  return denied(p.status==='succeeded'?'APPLICATION_CONFIRMING_ACCOUNT_REQUIRED':'APPLICATION_TERMINAL');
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
  const request=validateApplicationRequest('capability',input),selection={objectId:request.objectId,version:request.version,actionId:request.actionId,flowId:request.flowId};
  return this.transaction(actor,async a=>{
   try{
    let app:ApplicationApp|undefined;
    if(request.appId){app=await this.appRow(a,request.appId);this.assertPublishedApp(app,request);}
    let provider:ReturnType<typeof resolveProvider>|undefined;
    try{provider=resolveProvider(a.snapshot,selection);}catch(e){if(!(e instanceof DomainError)||e.code!=='APPLICATION_DEFINITION_ONLY')throw e;}
    if(provider)applicationAuthority(a.state,actor.identity.principalId,'0',this.age(actor));
    if(provider&&app&&!await this.definitionPinCurrent(a,app,selection,provider.definition))reject('APPLICATION_APP_STALE',409);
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
   const scanned=await this.scan(a,request);
   if(request.appId){const app=await this.appRow(a,request.appId);this.assertPublishedApp(app,request);if(!await this.definitionPinCurrent(a,app,{objectId:request.objectId,version:request.version,actionId:request.actionId,flowId:request.flowId},scanned.definition))reject('APPLICATION_APP_STALE',409);}
   const policy=applicationAuthority(a.state,actor.identity.principalId,scanned.amount,this.age(actor));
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
   // Fixed scan bound: never scan an unbounded backlog to fill a visible page.
   const records=rows<{record:ApplicationProposal}>(await a.tx.execute(sql`select record from metaontoos_application.proposals where workspace_id=${this.config.workspaceId} and id > ${request.after??'00000000-0000-0000-0000-000000000000'}::uuid order by id limit ${request.limit+1}`));
   // One stale policy, revoked proposer or expired window must not fail the whole page.
   // Each entry reports its current eligibility/refresh flag; read/confirm/execute stay strict.
   const items=records.slice(0,request.limit).map(({record:p})=>{
    const eligibility=this.eligibility(a,p);
    return {id:p.id,status:p.status,revision:p.revision,selection:{objectId:p.request.objectId,version:p.request.version,actionId:p.request.actionId,flowId:p.request.flowId},createdAt:p.createdAt,expiresAt:p.expiresAt,amount:p.amount,targetCount:p.targets.length,eligibility,refreshRequired:REFRESH_REQUIRED.has(eligibility.code)};
   });
   return {request,items,nextCursor:records.length>request.limit?items.at(-1)!.id:null};
  });
 }
 private async appRow(a:Admission,id:string){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))reject('APPLICATION_APP_NOT_FOUND',404);
  const [row]=rows<{record:ApplicationApp}>(await a.tx.execute(sql`select record from metaontoos_application.apps where workspace_id=${this.config.workspaceId} and id=${id}::uuid`));
  if(!row)reject('APPLICATION_APP_NOT_FOUND',404);a.live();return row!.record;
 }
 private async appLocked(a:Admission,id:string){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))reject('APPLICATION_APP_NOT_FOUND',404);
  const [row]=rows<{record:ApplicationApp}>(await a.tx.execute(sql`select record from metaontoos_application.apps where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
  if(!row)reject('APPLICATION_APP_NOT_FOUND',404);a.live();return row!.record;
 }
 private assertPublishedApp(app:ApplicationApp,request:{objectId:string;version:string;actionId:string;flowId:string}){
  if(app.status==='retired')reject('APPLICATION_APP_RETIRED',422);
  if(app.status!=='published')reject('APPLICATION_APP_NOT_PUBLISHED',422);
  const bindings=(app as PublishedApplicationApp).publishedBindings;
  if(bindings?.length){
   // A v2 app may be used through any binding it published, never through an unrelated selection.
   if(!bindings.some(binding=>binding.selection.objectId===request.objectId&&binding.selection.version===request.version&&binding.selection.actionId===request.actionId&&binding.selection.flowId===request.flowId))reject('APPLICATION_APP_SELECTION_MISMATCH',422);
   return;
  }
  if(app.objectId!==request.objectId||app.objectVersion!==request.version||app.actionId!==request.actionId||app.flowId!==request.flowId)reject('APPLICATION_APP_SELECTION_MISMATCH',422);
 }
 /**
  * Version-2 pins hash only the selected object's executable definition. Apps published before that
  * recipe carry a version-1 whole-model digest and would otherwise stay stale forever, because a
  * published app is immutable and the old digest can never equal the new recipe.
  *
  * A version-1 pin is accepted only when the immutable model version the app names proves both that
  * the pin really is that version's whole-model digest and that its object-scoped digest equals the
  * current definition. Any doubt or unreadable version fails closed as APPLICATION_APP_STALE; a
  * version-2 pin is never re-interpreted as version 1.
  */
 private async definitionPinCurrent(a:Admission,app:ApplicationApp,selection:{objectId:string;version:string;actionId:string;flowId:string},current:string):Promise<boolean>{
  const bindings=(app as PublishedApplicationApp).publishedBindings;
  if(bindings?.length){
   if(!app.publishedDefinition)return false;
   // Any bound selection drifting from its published definition stales the whole app, not only that binding.
   // The stored bindings must also re-hash to the published aggregate, so tampering one record is detected.
   if(publishedBindingsDigest(bindings)!==app.publishedDefinition)return false;
   for(const binding of bindings)if(binding.definition!==fingerprint(definitionScope(a.snapshot,binding.selection)))return false;
   const stored=bindings.find(binding=>binding.selection.objectId===selection.objectId&&binding.selection.version===selection.version&&binding.selection.actionId===selection.actionId&&binding.selection.flowId===selection.flowId);
   return !!stored&&stored.definition===current;
  }
  if(app.publishedDefinition===current)return true;
  if(!app.publishedDefinition)return false;
  if((app.publishedDefinitionVersion??1)>=DEFINITION_PIN_VERSION)return false;
  if(app.publishedDefinition===wholeModelDefinition(a.snapshot))return true;
  const reader=this.modelReader();
  if(!reader.readWorkbenchModel)return false;
  let pinned;
  try{pinned=await reader.readWorkbenchModel(a.actor.identity,app.modelId,app.modelVersion);}
  catch(e){if(e instanceof DomainError&&(e.status===404||e.status===409||e.status===422))return false;throw e;}
  if(app.publishedDefinition!==wholeModelDefinition({...a.snapshot,model:pinned.model}))return false;
  return fingerprint(definitionScope({...a.snapshot,model:pinned.model},selection))===current;
 }
 private async writeApp(a:Admission,app:ApplicationApp){await a.tx.execute(sql`insert into metaontoos_application.apps(workspace_id,id,record) values(${this.config.workspaceId},${app.id}::uuid,${JSON.stringify(app)}::jsonb) on conflict(workspace_id,id) do update set record=excluded.record`);a.live();}
 private summary(app:ApplicationApp):ApplicationAppSummary{return {id:app.id,name:app.name,status:app.status,revision:app.revision,modelId:app.modelId,modelVersion:app.modelVersion,objectId:app.objectId,objectVersion:app.objectVersion,actionId:app.actionId,flowId:app.flowId,updatedAt:app.updatedAt};}
 appsList(actor:ApplicationActor,input:unknown):Promise<ApplicationAppList>{
  const request=validateApplicationRequest('apps-list',input);
  return this.transaction(actor,async a=>{
   const records=rows<{record:ApplicationApp}>(await a.tx.execute(sql`select record from metaontoos_application.apps where workspace_id=${this.config.workspaceId} and id > ${request.after??'00000000-0000-0000-0000-000000000000'}::uuid order by id limit ${request.limit+1}`));
   const items=records.slice(0,request.limit).map(({record})=>this.summary(record));
   return {request,items,nextCursor:records.length>request.limit?items.at(-1)!.id:null};
  },true);
 }
 appRead(actor:ApplicationActor,id:string){return this.transaction(actor,async a=>({app:await this.appRow(a,id)}),true);}
 appSave(actor:ApplicationActor,input:unknown){
  this.human(actor);const request=validateApplicationRequest('app-save',input);
  return this.transaction(actor,async a=>{
   const now=new Date().toISOString(),who={accountId:actor.identity.id,principalId:actor.identity.principalId};
   let app:ApplicationApp;
   if(request.id){
    app=await this.appLocked(a,request.id);
    if(app.status!=='draft')reject('APPLICATION_APP_NOT_EDITABLE',409);
    if(app.revision!==request.revision)reject('APPLICATION_APP_STALE',409);
    app={...app,...structuredClone(request.app),revision:app.revision+1,updatedAt:now};
   }else app={id:randomUUID(),...structuredClone(request.app),status:'draft',revision:0,createdAt:now,updatedAt:now,createdBy:who,publishedAt:null,publishedBy:null,publishedDefinition:null,provider:null,retiredAt:null,retiredBy:null};
   bounded(app);await this.writeApp(a,app);return {app};
  },false,true);
 }
 /** Authoring-only catalog: the assistant sees exactly the formal tuples it could publish. Read authority suffices. */
 authoringCatalog(actor:ApplicationActor,input:unknown):Promise<ApplicationAuthoringCatalog>{
  const request=validateApplicationRequest('authoring-catalog',input);
  return this.transaction(actor,async a=>bounded(applicationAuthoringCatalog(a.snapshot,a.modelRef,request.objectId)),true);
 }
 /**
  * Generates a first app draft from one formally resolvable action tuple and, unless publish=false,
  * publishes it through the same validation/version pin path as the workbench. This authors a
  * definition only; it creates no business proposal and mutates no business record.
  */
 appGenerate(actor:ApplicationActor,input:unknown):Promise<{app:ApplicationApp}>{
  const request=validateApplicationRequest('app-generate',input);
  return this.transaction(actor,async a=>{
   const now=new Date().toISOString(),who={accountId:actor.identity.id,principalId:actor.identity.principalId};
   const draft=applicationDraftFromSelection(a.snapshot,a.modelRef,request);
   let app:ApplicationApp={id:randomUUID(),...structuredClone(draft),status:'draft',revision:0,createdAt:now,updatedAt:now,createdBy:who,publishedAt:null,publishedBy:null,publishedDefinition:null,provider:null,retiredAt:null,retiredBy:null};
   bounded(app);await this.writeApp(a,app);
   if(request.publish!==false)app=(await this.publishLocked(a,actor,app.id,{revision:app.revision})).app;
   return {app};
  },false,true);
 }
 appPublish(actor:ApplicationActor,id:string,input:unknown){
  this.human(actor);const request=validateApplicationRequest('app-publish',input);
  return this.transaction(actor,async a=>this.publishLocked(a,actor,id,request),false,true);
 }
 private async publishLocked(a:Admission,actor:ApplicationActor,id:string,request:{revision:number}):Promise<{app:ApplicationApp}>{
   const app=await this.appLocked(a,id);
   if(app.status!=='draft')reject('APPLICATION_APP_NOT_EDITABLE',409);
   if(app.revision!==request.revision)reject('APPLICATION_APP_STALE',409);
   let active;
   try{active=await this.modelReader().readActiveWorkbenchModel(actor.identity,app.modelId);}
   catch(e){if(e instanceof DomainError&&e.status!==401&&e.status!==403)reject('APPLICATION_APP_MODEL_REFERENCE_INVALID',422);throw e;}
   if(active.modelRef.version!==app.modelVersion)reject('APPLICATION_APP_MODEL_STALE',422);
   const snapshot:OntologySnapshot={schemaVersion:1,revision:active.revision,source:'database',updatedAt:active.updatedAt??new Date().toISOString(),model:active.model};
    const builder=app.builder;
    // A tampered persisted v2 builder must fail closed instead of crashing (empty bindings) or
    // silently falling through to the v1 single-action path (missing/non-array bindings).
    const multi=builder&&builder.version===2?(Array.isArray(builder.bindings)&&builder.bindings.length>0?builder.bindings:null):null;
    if(builder&&builder.version===2&&!multi)reject('APPLICATION_APP_BUILDER_INVALID',422);
    // Builder v2 binds several typed selections into one app. The top-level selection stays a mirror of
    // bindings[0]; the frontend contract guards drafts, but publishing re-checks it on the server.
    if(multi){
     const first=multi[0]!;
     if(first.objectId!==app.objectId||first.objectVersion!==app.objectVersion||first.actionId!==app.actionId||first.flowId!==app.flowId)reject('APPLICATION_APP_BUILDER_INVALID',422);
    }
    let resolved:ReturnType<typeof resolveProvider>;
    let bindings:{id:string;selection:ApplicationSelection;resolved:ReturnType<typeof resolveProvider>}[]|null=null;
    if(multi){
     bindings=multi.map(binding=>{
      const selection:ApplicationSelection={objectId:binding.objectId,version:binding.objectVersion,actionId:binding.actionId,flowId:binding.flowId};
      let value:ReturnType<typeof resolveProvider>;
      try{value=resolveProvider(snapshot,selection);}
      catch(e){if(e instanceof DomainError&&e.status!==422&&e.status!==403&&e.status!==401)throw new DomainError(e.message,422,e.code);throw e;}
      return {id:binding.id,selection,resolved:value};
     });
     resolved=bindings[0]!.resolved;
    }else{
     try{resolved=resolveProvider(snapshot,{objectId:app.objectId,version:app.objectVersion,actionId:app.actionId,flowId:app.flowId});}
     catch(e){if(e instanceof DomainError&&e.status!==422&&e.status!==403&&e.status!==401)throw new DomainError(e.message,422,e.code);throw e;}
    }
    const bound=(bindingId:string|undefined)=>{
     if(!bindings)return {resolved};
     return bindingId===undefined?undefined:bindings.find(item=>item.id===bindingId);
    };
    for(const form of app.forms){
     const target=bound(form.bindingId);
     if(!target)return reject('APPLICATION_APP_FORM_INVALID',422);
     for(const field of form.fields){
      const property=target.resolved.object.properties.find(p=>p.id===field.propertyId);
      if(!property||property.origin!=='platform'||property.type==='reference')reject('APPLICATION_APP_FORM_INVALID',422);
     }
    }
    if(app.builder){
     const platform=(object:ReturnType<typeof resolveProvider>['object'])=>new Set(object.properties.filter(property=>property.origin==='platform'&&property.type!=='reference').map(property=>property.id));
     for(const page of app.builder.pages){
      const target=bound(page.bindingId);
      if(!target)return reject('APPLICATION_APP_BUILDER_INVALID',422);
      const columns=platform(target.resolved.object);
      for(const block of page.blocks){
       if(block.type==='table'&&block.columns.some(column=>!columns.has(column)))reject('APPLICATION_APP_BUILDER_INVALID',422);
      }
     }
     // Every action entry must collect the complete formal parameter set of its own binding. The provider
     // rejects partial parameter maps, so publishing a form that omits or weakens a parameter would fail at submit time.
     for(const entry of app.builder.actions){
      const form=app.forms.find(item=>item.id===entry.formId);
      const target=bound(form?.bindingId);
      if(!target||!actionFormCoversParameters(form,target.resolved.binding.assignments,target.resolved.parameters))reject('APPLICATION_APP_BUILDER_INVALID',422);
     }
     // A bound selection no page shows and no action submits could never be used from the published app.
     if(bindings)for(const binding of bindings){
      const visible=app.builder.pages.some(page=>page.bindingId===binding.id);
      const actionable=app.builder.actions.some(entry=>app.forms.find(form=>form.id===entry.formId)?.bindingId===binding.id);
      if(!visible||!actionable)reject('APPLICATION_APP_BUILDER_INVALID',422);
     }
    }
    const now=new Date().toISOString();
    const publishedVersion=Math.max(app.publishedVersion??0,await this.versionMax(a,app.id))+1;
    app.status='published';app.revision++;app.updatedAt=now;app.publishedAt=now;app.publishedBy={accountId:actor.identity.id,principalId:actor.identity.principalId};app.publishedDefinitionVersion=DEFINITION_PIN_VERSION;app.publishedVersion=publishedVersion;
    if(bindings){
     const record=app as PublishedApplicationApp,publishedBindings:PublishedBinding[]=bindings.map(({id,selection,resolved})=>({id,selection,definition:resolved.definition,provider:resolved.provider}));
     if(new Set(publishedBindings.map(item=>item.provider)).size!==1)reject('APPLICATION_APP_BUILDER_INVALID',422);
     record.publishedBindings=publishedBindings;app.publishedDefinition=publishedBindingsDigest(publishedBindings);app.provider=publishedBindings[0]!.provider;
    }else{
     app.publishedDefinition=resolved.definition;app.provider=resolved.provider;
    }
    bounded(app);await this.writeApp(a,app);
    // The immutable snapshot is captured from the final published record in the same transaction as
    // the draft→published transition: a client can never observe a published app without its version.
    const version=this.versionRecord(app);bounded(version);
    await this.writeVersion(a,version);
    return {app};
 }
 private async versionMax(a:Admission,appId:string):Promise<number>{
  const [row]=rows<{version:number|null}>(await a.tx.execute(sql`select max(version)::int as version from metaontoos_application.versions where workspace_id=${this.config.workspaceId} and app_id=${appId}::uuid`));
  return row?.version??0;
 }
 private async versionRow(a:Admission,appId:string,version:number){
  const [row]=rows<{record:ApplicationAppVersion}>(await a.tx.execute(sql`select record from metaontoos_application.versions where workspace_id=${this.config.workspaceId} and app_id=${appId}::uuid and version=${version}`));
  return row?.record;
 }
 /** Builds the stored immutable version: its summary is derived from the final published app record. */
 private versionRecord(app:ApplicationApp):ApplicationAppVersion{
  const snapshot=structuredClone(app);
  // Legacy version-1 apps predate the recipe marker; the snapshot records the recipe it was pinned with.
  if(snapshot.publishedDefinitionVersion===undefined)snapshot.publishedDefinitionVersion=1;
  return {appId:app.id,version:app.publishedVersion!,appRevision:app.revision,appName:app.name,definition:app.publishedDefinition!,definitionVersion:snapshot.publishedDefinitionVersion,provider:app.provider!,publishedAt:app.publishedAt!,publishedBy:app.publishedBy!,snapshot};
 }
 private async writeVersion(a:Admission,record:ApplicationAppVersion){
  await a.tx.execute(sql`insert into metaontoos_application.versions(workspace_id,app_id,version,record) values(${this.config.workspaceId},${record.appId}::uuid,${record.version},${JSON.stringify(record)}::jsonb)`);a.live();
 }
 private versionSummary(record:ApplicationAppVersion):ApplicationAppVersionSummary{return {appId:record.appId,version:record.version,appRevision:record.appRevision,appName:record.appName,definition:record.definition,definitionVersion:record.definitionVersion,provider:record.provider,publishedAt:record.publishedAt,publishedBy:record.publishedBy};}
 /** Published versions are read-only evidence: read authority suffices, no authoring capability required. */
 appVersions(actor:ApplicationActor,id:string):Promise<ApplicationAppVersionList>{
  return this.transaction(actor,async a=>{
   await this.appRow(a,id);
   const records=rows<{record:ApplicationAppVersion}>(await a.tx.execute(sql`select record from metaontoos_application.versions where workspace_id=${this.config.workspaceId} and app_id=${id}::uuid order by version desc`));
   return {appId:id,items:records.map(({record})=>this.versionSummary(record))};
  },true);
 }
 appVersionRead(actor:ApplicationActor,id:string,versionInput:string):Promise<ApplicationAppVersionView>{
  return this.transaction(actor,async a=>{
   await this.appRow(a,id);
   if(!/^[1-9][0-9]{0,9}$/.test(versionInput)||Number(versionInput)>2147483647)reject('APPLICATION_APP_VERSION_NOT_FOUND',404);
   const version=Number(versionInput),record=await this.versionRow(a,id,version);
   // Both the version envelope and its snapshot must name exactly the requested app and version.
   if(!record||record.appId!==id||record.version!==version||record.snapshot?.id!==id||record.snapshot?.publishedVersion!==version)reject('APPLICATION_APP_VERSION_NOT_FOUND',404);
   return {version:record};
  },true);
 }
 /** A published app without a version row is a pre-version legacy row: snapshot it once as v1. */
 private async ensurePublishedVersion(a:Admission,app:ApplicationApp):Promise<ApplicationAppVersion>{
  if(app.publishedVersion!==undefined&&app.publishedVersion!==null){
   const existing=await this.versionRow(a,app.id,app.publishedVersion);
   if(!existing)reject('APPLICATION_APP_VERSION_NOT_FOUND',404);
   // A new session may only pin a version that is still the app's current published definition.
   if(existing.definition!==app.publishedDefinition)reject('APPLICATION_APP_STALE',409);
   return existing;
  }
  const version=await this.versionMax(a,app.id)+1,updated:ApplicationApp={...app,publishedVersion:version},record=this.versionRecord(updated);
  bounded(updated);bounded(record);await this.writeApp(a,updated);await this.writeVersion(a,record);return record;
 }
 appRetire(actor:ApplicationActor,id:string,input:unknown){
  this.human(actor);const request=validateApplicationRequest('app-retire',input);
  return this.transaction(actor,async a=>{
   const app=await this.appLocked(a,id);
   if(app.status!=='published')reject('APPLICATION_APP_NOT_PUBLISHED',409);
   if(app.revision!==request.revision)reject('APPLICATION_APP_STALE',409);
   const now=new Date().toISOString();
   app.status='retired';app.revision++;app.updatedAt=now;app.retiredAt=now;app.retiredBy={accountId:actor.identity.id,principalId:actor.identity.principalId};
   bounded(app);await this.writeApp(a,app);return {app};
  },false,true);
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
    // Serialization/deadlock/timeout never became a deterministic outcome: keep the attempt open.
    if(!(e instanceof DomainError)&&typeof code==='string'&&retryableSqlState(code))throw new ApplicationRetryableError(code);
    if(!(e instanceof DomainError)&&!(typeof code==='string'&&/^[0-9A-Z]{5}$/.test(code)&&!/^08/.test(code)))throw e;
    p.status='failed';p.revision=admittedRevision+1;p.result={executionId,finishedAt:new Date().toISOString(),errorCode:errorCode(e),changes:[]};
    await this.write(a,p);await this.audit(a,p,'failed',p.result.errorCode);
    await this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p));
   }
   return this.view(a,p);
  });}catch(e){
   // A retryable SQLSTATE never wrote a receipt or failed the proposal, so the same key may retry.
   if(e instanceof ApplicationRetryableError)throw e;
   const sqlState=(e as any)?.cause?.code??(e as any)?.code;
   if(!(e instanceof DomainError)&&typeof sqlState==='string'&&retryableSqlState(sqlState))throw new ApplicationRetryableError(sqlState);
   if(e instanceof DomainError){await this.recordRejectedExecution(actor,id,request,fp,e.code);throw e;}
   // A disconnect at COMMIT has no safe local outcome. Same-key receipt/read reconciliation only.
   throw new DomainError('执行结果尚未确认；请读取提案并使用相同幂等键核对，不能换键重试。',503,'APPLICATION_COMMIT_UNKNOWN');
  }
 }
  async compensate(actor:ApplicationActor,id:string,input:unknown):Promise<ApplicationView>{
  this.human(actor);const request=validateApplicationRequest('compensate',input),fp=fingerprint(['compensate',id,request]);
  try{return await this.transaction(actor,async a=>{
   const previous=await this.receipt(a,request.idempotencyKey,fp);if(previous){this.gate(a,previous.proposal,true);return previous;}
   const p=await this.locked(a,id);
   if(p.status!=='succeeded')reject('APPLICATION_NOT_COMPENSABLE',409);
   if(p.digest!==request.digest||p.revision!==request.revision)reject('APPLICATION_PROPOSAL_STALE',409);
   if(p.confirmation?.accountId!==actor.identity.id)reject('APPLICATION_CONFIRMING_ACCOUNT_REQUIRED',403);
   this.gate(a,p,true);
   const provider=resolveProvider(a.snapshot,p.request);
   if(provider.definition!==p.pins.definition||provider.provider!==p.pins.provider)reject('APPLICATION_DEFINITION_STALE',409);
   const source=await openBoundObjectReader(a.tx,{scope:a.scope,snapshot:a.snapshot,assertActive:a.active,assertDataRead:async()=>{a.live();applicationReadAuthority(a.state,actor.identity.principalId,this.age(actor));}},{objectId:p.request.objectId,mode:'published',version:p.request.version});
   if(fingerprint(source.sources)!==p.pins.sources)reject('APPLICATION_SOURCES_STALE',409);
   const assertWrite=async()=>{a.live();this.gate(a,p,true);};
   const session=await openObjectStateSession(a.tx,{scope:a.scope,snapshot:a.snapshot},source,{mode:'write',assertWrite});
   if(!session)throw new DomainError('缺少可用的对象身份规则。',422,'APPLICATION_IDENTITY_UNAVAILABLE');
   // A complete canonical scan is required before compareAndSet; it also proves the executed rows still exist.
   const population=new Map<string,StatefulRow>();
   await session.reader.scan({maxRows:OBJECT_QUERY_LIMITS.maxRows},async batch=>{for(const row of batch as StatefulRow[])population.set(row.state.businessIdentityKey,row);});
   const updates=p.targets.map(target=>{
    const applied=p.result!.changes.find(change=>change.businessIdentityKey===target.businessIdentityKey),row=population.get(target.businessIdentityKey);
    if(!applied||!row||row.state.revision!==applied.revision)reject('APPLICATION_COMPENSATION_CONFLICT',409);
    for(const key of Object.keys(target.after))if((row!.values[key]??null)!==(target.after[key]??null))reject('APPLICATION_COMPENSATION_CONFLICT',409);
    return {businessIdentityKey:target.businessIdentityKey,expectedRevision:applied!.revision,values:Object.fromEntries(Object.keys(target.after).map(key=>[key,target.before[key]??null])) as Record<string,PlatformValue>};
   });
   const executionId=randomUUID(),now=new Date().toISOString();
   const reverted=await session.compareAndSet({executionId,assertWrite},updates);
   p.status='compensated';p.revision++;
   p.compensation={executionId,finishedAt:now,at:now,accountId:actor.identity.id,principalId:actor.identity.principalId,reverted};
   await this.write(a,p);await this.audit(a,p,'compensated');a.live();
   return this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p));
  });}catch(e){
   if(e instanceof DomainError)throw e;
   // The reversal is idempotent and fully inside one transaction; a lost COMMIT is reconciled by reading the same key.
   throw new DomainError('补偿结果尚未确认；请读取提案核对，不能换键重试。',503,'APPLICATION_COMPENSATION_UNKNOWN');
  }
 }
 /** Runtime sessions are an account-scoped audit log, not an execution authority. */
 private async runtimeApp(a:Admission,id:string,lock=false){
  const app=lock?await this.appLocked(a,id):await this.appRow(a,id);
  if(app.status==='retired')reject('APPLICATION_APP_RETIRED',422);
  if(app.status!=='published'||!app.publishedDefinition)reject('APPLICATION_APP_NOT_PUBLISHED',422);
  return app;
 }
 private async runRow(a:Admission,id:string,accountId:string,lock=false){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))reject('APPLICATION_RUN_NOT_FOUND',404);
  const [row]=rows<{record:ApplicationRun}>(await a.tx.execute(sql`select record from metaontoos_application.runs where workspace_id=${this.config.workspaceId} and id=${id}::uuid and account_id=${accountId}::uuid ${lock?sql`for update`:sql``}`));
  if(!row)reject('APPLICATION_RUN_NOT_FOUND',404);a.live();return row!.record;
 }
 private runSummary(run:ApplicationRun):ApplicationRunSummary{return {id:run.id,appId:run.appId,appName:run.appName,appRevision:run.appRevision,appVersion:run.appVersion??null,status:run.status,startedAt:run.startedAt,updatedAt:run.updatedAt,closedAt:run.closedAt,eventCount:run.eventCount,lastTrigger:run.lastTrigger};}
 /** Startup-time immutable snapshot of the version a run is pinned to; legacy runs predate pinning. */
 private async runView(a:Admission,run:ApplicationRun):Promise<ApplicationRunView>{
  if(run.appVersion===undefined||run.appVersion===null)return {run};
  const version=await this.versionRow(a,run.appId,run.appVersion);
  if(!version||version.definition!==run.appDefinition)reject('APPLICATION_APP_VERSION_NOT_FOUND',404);
  return {run,appSnapshot:version.snapshot};
 }
 /** Resolves the startup rules for an event: pinned runs read their version, never the live app row. */
 private async startupSnapshot(a:Admission,run:ApplicationRun):Promise<ApplicationApp>{
  if(run.appVersion!==undefined&&run.appVersion!==null){
   const version=await this.versionRow(a,run.appId,run.appVersion);
   if(!version)reject('APPLICATION_APP_VERSION_NOT_FOUND',404);
   if(version.definition!==run.appDefinition)reject('APPLICATION_APP_STALE',409);
   return version.snapshot;
  }
  // Pre-version runs captured no snapshot: their definition hash must still match the app record.
  const app=await this.appRow(a,run.appId);
  if(!app.publishedDefinition||app.publishedDefinition!==run.appDefinition)reject('APPLICATION_APP_STALE',409);
  return app;
 }
 async runStart(actor:ApplicationActor,input:unknown):Promise<ApplicationRunView>{
  const request=validateApplicationRequest('run-start',input);
  return this.transaction(actor,async a=>{
   // Serialize retirement against session creation by taking the same app-row lock as appRetire.
   const app=await this.appLocked(a,request.appId);
   if(app.status!=='published'&&app.status!=='retired')reject('APPLICATION_APP_NOT_PUBLISHED',422);
   if(!app.publishedDefinition)reject('APPLICATION_APP_NOT_PUBLISHED',422);
   await a.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['application-run',this.config.workspaceId,actor.identity.id,app.id])},0))`);a.live();
   // Runs pin the published version, never the mutable draft/app row. Legacy published apps get their
   // first immutable snapshot here, exactly once, under the same lock, and keep running afterwards.
   const version=await this.ensurePublishedVersion(a,app);
   // Lock an existing active run so a concurrent close cannot commit between this read and the
   // returned view (which would hand back an already closed run). A retired app may still resume
   // its active pinned session; only a brand-new session is refused below.
   const [existing]=rows<{record:ApplicationRun}>(await a.tx.execute(sql`select record from metaontoos_application.runs where workspace_id=${this.config.workspaceId} and account_id=${actor.identity.id}::uuid and app_id=${app.id}::uuid and status='active' limit 1 for update`));
   if(existing)return this.runView(a,existing.record);
   if(app.status==='retired')reject('APPLICATION_APP_RETIRED',422);
   const now=new Date().toISOString();
   const run:ApplicationRun={id:randomUUID(),appId:app.id,appName:version.appName,appRevision:version.appRevision,appVersion:version.version,appDefinition:version.definition,status:'active',revision:0,startedAt:now,updatedAt:now,closedAt:null,eventCount:0,lastTrigger:null,events:[]};
   await a.tx.execute(sql`insert into metaontoos_application.runs(workspace_id,id,account_id,app_id,status,record) values(${this.config.workspaceId},${run.id}::uuid,${actor.identity.id}::uuid,${app.id}::uuid,'active',${JSON.stringify(run)}::jsonb)`);
   return {run,appSnapshot:version.snapshot};
  },true);
 }
 runRead(actor:ApplicationActor,id:string):Promise<ApplicationRunView>{
  return this.transaction(actor,async a=>this.runView(a,await this.runRow(a,id,actor.identity.id)),true);
 }
 runList(actor:ApplicationActor,input:unknown):Promise<ApplicationRunList>{
  const request=validateApplicationRequest('run-list',input);
  return this.transaction(actor,async a=>{
   const cursor=request.after?sql`and id < ${request.after}::uuid`:sql``;
   const filter=request.appId?sql`and app_id=${request.appId}::uuid`:sql``;
   const records=rows<{record:ApplicationRun}>(await a.tx.execute(sql`select record from metaontoos_application.runs where workspace_id=${this.config.workspaceId} and account_id=${actor.identity.id}::uuid ${cursor} ${filter} order by id desc limit ${request.limit+1}`));
   const items=records.slice(0,request.limit).map(({record})=>this.runSummary(record));
   return {request,items,nextCursor:records.length>request.limit?items.at(-1)!.id:null};
  },true);
 }
 runClose(actor:ApplicationActor,id:string,input:unknown):Promise<{run:ApplicationRun}>{
  const request=validateApplicationRequest('run-close',input);
  return this.transaction(actor,async a=>{
   const run=await this.runRow(a,id,actor.identity.id,true);
   if(run.status==='closed')return {run};
   const now=new Date().toISOString();
   const next:ApplicationRun={...run,status:'closed',closedAt:now,updatedAt:now,revision:run.revision+1};
   await a.tx.execute(sql`update metaontoos_application.runs set status='closed',record=${JSON.stringify(next)}::jsonb where workspace_id=${this.config.workspaceId} and id=${run.id}::uuid and account_id=${actor.identity.id}::uuid`);a.live();
   return {run:next};
  },true);
 }
 runEvent(actor:ApplicationActor,id:string,input:unknown):Promise<{run:ApplicationRun}>{
  const request=validateApplicationRequest('run-event',input);
  return this.transaction(actor,async a=>{
   const run=await this.runRow(a,id,actor.identity.id,true);
   if(run.status!=='active')reject('APPLICATION_RUN_CLOSED',409);
   // A started run keeps its startup version: retiring the app or publishing a different definition
   // afterwards must not change or interrupt the rules this session was started with.
   const snapshot=await this.startupSnapshot(a,run);
   let proposalId: string|null=null,proposalStatus:ApplicationProposal['status']|null=null;
   if(request.proposalId){
    const [proposal]=rows<{record:ApplicationProposal}>(await a.tx.execute(sql`select record from metaontoos_application.proposals where workspace_id=${this.config.workspaceId} and id=${request.proposalId}::uuid`));
    if(!proposal||proposal.record.request.appId!==run.appId||proposal.record.proposer.accountId!==actor.identity.id)reject('APPLICATION_RUN_PROPOSAL_MISMATCH',422);
    proposalId=request.proposalId;proposalStatus=proposal.record.status;
   }
   const expected=PROPOSAL_RUN_STATUS[request.trigger];
   if(expected&&proposalStatus!==expected)reject('APPLICATION_RUN_EVENT_STATE_MISMATCH',409);
   const rules=(snapshot.builder?.events??[]).filter(event=>event.trigger===request.trigger).map(event=>({ruleId:event.id,effect:event.effect,message:event.message}));
   const seq=run.eventCount+1,now=new Date().toISOString();
   const event:ApplicationRunEvent={id:randomUUID(),seq,at:now,trigger:request.trigger,rules,proposalId,proposalStatus};
   const next:ApplicationRun={...run,events:[...run.events,event].slice(-APPLICATION_LIMITS.maxRunEvents),eventCount:seq,lastTrigger:request.trigger,revision:run.revision+1,updatedAt:now};
   await a.tx.execute(sql`update metaontoos_application.runs set record=${JSON.stringify(next)}::jsonb where workspace_id=${this.config.workspaceId} and id=${run.id}::uuid and account_id=${actor.identity.id}::uuid`);a.live();
   return {run:next};
  },true);
 }
 close(){const reader=this.activeReader?.close?.();return Promise.all([this.client.end(),...(reader===undefined?[]:[reader])]).then(()=>undefined);}
}
