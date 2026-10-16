import {and,eq,sql,desc,lt,or} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {SharedState,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import {assertPersistedCurrentSession,type PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {ModelCall,ModelSnapshot,ModelCheckInput,ModelInferenceInput,ModelSelection,ModelCallState} from '../../../frontend/packages/workbench/src/contracts/model-calls.ts';
import {fixedModelBackup} from './model-backup.ts';
import {AiRepository,type Tx} from './repository.ts';
import * as schema from './schema.ts';
import {secrets} from '../shared/schema.ts';
import {openSecret} from '../shared/vault.ts';
import {checkCredential} from '../shared/domain.ts';
import {normalizeModelConfig,resourceId} from './domain.ts';
import {DomainError} from '../ontology/domain.ts';
import {operationInput,activeCall,callFingerprint} from './model-call-domain.ts';
import {boundedPage,pageQuery,cursorCodec,catalogAnchor} from './pagination.ts';
import type {ModelResult} from './model-transport.ts';
export class ModelCallRepository extends AiRepository{
 private session?:PersistedCurrentSessionEvidence;
 override forActor(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>):ModelCallRepository{
  const repository=new ModelCallRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db});
  repository.bindIdentity(actor);
  // Only the trusted server identity projection is carried, never the cookie or tokens.
  repository.session={id:actor.id!,principalId:actor.principalId,email:actor.email!,label:actor.label!,createdAt:actor.createdAt,expiresAt:actor.expiresAt!,sessionAgeMinutes:actor.sessionAgeMinutes!,sessionId:actor.sessionId};return repository;
 }
 protected override transaction<T>(action:SharedAction,run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T>{return super.transaction(action,async(tx,state)=>{
  let assertUnexpired:(()=>void)|undefined;
  if(this.config.auth){if(!this.session?.sessionId)throw new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');assertUnexpired=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,this.session,{id:this.session.sessionId});}
  const result=await run(tx,state);assertUnexpired?.();return result;
 });}
 private where(id:string){return and(eq(schema.modelCalls.workspaceId,this.config.workspaceId),eq(schema.modelCalls.id,resourceId(id)));}
 private async model(tx:Tx,id:string){const [row]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,this.config.workspaceId),eq(schema.resources.id,resourceId(id)))).for('share');if(!row||row.kind!=='model')throw new DomainError('模型不存在。',404,'NOT_FOUND');if(row.status!=='active')throw new DomainError('模型已停用，不能发起后续调用。',409,'RESOURCE_DISABLED');return row;}
 private async snapshot(tx:Tx,id:string,selection:ModelSelection,cas:boolean):Promise<ModelSnapshot>{
  const row=await this.model(tx,id);if(cas&&row.revision!==selection.revision)throw new DomainError('所选草稿修订已变化，请重新读取。',409,'REVISION_CONFLICT');
  if(selection.kind==='draft')return {resourceId:id,selection:{...selection},config:normalizeModelConfig(row.draft)};
  const [version]=await tx.select().from(schema.versions).where(and(eq(schema.versions.workspaceId,this.config.workspaceId),eq(schema.versions.resourceId,id),eq(schema.versions.version,selection.version)));
  if(!version||version.kind!=='model')throw new DomainError('指定模型发布版本不存在。',404,'MODEL_VERSION_NOT_FOUND');return {resourceId:row.id,selection:{...selection,...(!cas?{revision:row.revision}:{})},config:normalizeModelConfig(version.config)};
 }
 private async backup(tx:Tx,state:SharedState,snapshot:ModelSnapshot,input:ModelInferenceInput):Promise<ModelSnapshot|null>{
  const target=await fixedModelBackup(tx,state,this.config.workspaceId,this.actor,snapshot.resourceId,snapshot.config);
  if(target)operationInput(target.config,input);return target;
 }
 private callCredential(state:SharedState,id:string){const checked=checkCredential(state,{id,subjectId:this.actor,resourceId:'ai'});if(!checked.ok)throw new DomainError('当前模型凭据不可用或已撤销。',403,'CREDENTIAL_UNAVAILABLE');return checked.version!;}
 async createCall(id:string,kind:'check'|'inference',input:ModelCheckInput|ModelInferenceInput,workerId:string){return this.transaction('write',async(tx,state)=>{
  // Serialize duplicate keys without locking the shared authorization row exclusively.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([this.config.workspaceId,this.actor,input.idempotencyKey])},0))`);
  const [existing]=await tx.select().from(schema.modelCalls).where(and(eq(schema.modelCalls.workspaceId,this.config.workspaceId),eq(schema.modelCalls.actorId,this.actor),eq(schema.modelCalls.idempotencyKey,input.idempotencyKey)));
  if(existing){operationInput(existing.record.snapshot.config,input);if(existing.fingerprint!==callFingerprint(id,kind,input))throw new DomainError('幂等标识已绑定不同输入或快照。',409,'IDEMPOTENCY_CONFLICT');return {created:false,record:existing.record,operation:null};}
  const snapshot=await this.snapshot(tx,id,input.selection,true),operation=operationInput(snapshot.config,input),fingerprint=callFingerprint(id,kind,input);this.callCredential(state,snapshot.config.credentialRef);const backup=await this.backup(tx,state,snapshot,operation);if(backup)this.callCredential(state,backup.config.credentialRef);
  const at=new Date().toISOString(),record:ModelCall={id:randomUUID(),actorId:this.actor,resourceId:id,kind,snapshot,stateVersion:0,status:'queued',createdAt:at,finishedAt:null,leaseUntil:new Date(Date.now()+30000).toISOString(),errorCode:null,output:null,attempts:[]};
  await tx.insert(schema.modelCalls).values({workspaceId:this.config.workspaceId,id:record.id,resourceId:id,actorId:this.actor,idempotencyKey:input.idempotencyKey,fingerprint,workerId,createdAt:at,record});return {created:true,record,operation};
 });}
 private async lockedCall(tx:Tx,id:string){const [row]=await tx.select().from(schema.modelCalls).where(this.where(id)).for('update');if(!row)throw new DomainError('调用不存在。',404,'NOT_FOUND');return row;}
 private async write(tx:Tx,record:ModelCall){record.stateVersion++;await tx.update(schema.modelCalls).set({record}).where(this.where(record.id));return record;}
 private async recover(tx:Tx,record:ModelCall){if(activeCall(record.status)&&Date.parse(record.leaseUntil)<=Date.now()){record.status='unknown';record.errorCode='WORKER_INTERRUPTED_UNKNOWN';record.finishedAt=new Date().toISOString();for(const a of record.attempts)if(activeCall(a.state)){a.state='unknown';a.errorCode=record.errorCode;a.finishedAt=record.finishedAt;}await this.write(tx,record);}return record;}
 getCall(id:string){return this.transaction('read',async tx=>this.recover(tx,(await this.lockedCall(tx,id)).record));}
 listCalls(id:string,input:unknown={}){return this.transaction('read',async tx=>{
  resourceId(id);const query=pageQuery(input,true),codec=cursorCodec(this.config.apiToken,JSON.stringify(['model-calls-newest-first',this.config.workspaceId,this.actor,id])),anchor=query.cursor?catalogAnchor(codec.decode(query.cursor)):null;
  const rows=await tx.select().from(schema.modelCalls).where(and(eq(schema.modelCalls.workspaceId,this.config.workspaceId),eq(schema.modelCalls.resourceId,id),anchor?or(lt(schema.modelCalls.createdAt,anchor.at),and(eq(schema.modelCalls.createdAt,anchor.at),lt(schema.modelCalls.id,anchor.id))):undefined)).orderBy(desc(schema.modelCalls.createdAt),desc(schema.modelCalls.id)).limit(21).for('update');
  const records:ModelCall[]=[];for(const row of rows)records.push(await this.recover(tx,row.record));const page=boundedPage(records,(calls,nextCursor)=>({calls,nextCursor}),r=>codec.encode({at:r.createdAt,id:r.id}));return {calls:page.items,nextCursor:page.nextCursor};
 });}
 async target(id:string,workerId:string,useBackup:boolean,input:ModelInferenceInput){return this.transaction('write',async(tx,state)=>{
  const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record);if(row.workerId!==workerId||!activeCall(record.status)||record.cancellationRequestedAt)return null;
  await this.model(tx,record.resourceId);const target=useBackup?await this.backup(tx,state,record.snapshot,input):record.snapshot;if(!target)throw new DomainError('固定备用不可用。',422,'MODEL_BACKUP_UNAVAILABLE');await this.model(tx,target.resourceId);operationInput(target.config,input);this.callCredential(state,target.config.credentialRef);record.leaseUntil=new Date(Date.now()+target.config.timeoutMs!+10000).toISOString();await this.write(tx,record);return target;
 });}
 /** Final authorization boundary: current shared lock + resource state + exact vault version, released before network wait. */
 async beginAttempt(id:string,workerId:string,target:ModelSnapshot,input:ModelInferenceInput){return this.transaction('write',async(tx,state)=>{
  const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record);if(row.workerId!==workerId||!activeCall(record.status)||record.cancellationRequestedAt)return null;
  await this.model(tx,record.resourceId);await this.model(tx,target.resourceId);operationInput(target.config,input);
  const version=this.callCredential(state,target.config.credentialRef),[secret]=await tx.select().from(secrets).where(and(eq(secrets.workspaceId,this.config.workspaceId),eq(secrets.id,target.config.credentialRef),eq(secrets.version,version)));
  if(!secret)throw new DomainError('凭据材料不可用。',503,'CREDENTIAL_UNAVAILABLE');const key=openSecret(secret.envelope,this.config.vaultKey,`${this.config.workspaceId}:${target.config.credentialRef}:${version}`);
  if(record.attempts.length>=8)throw new DomainError('调用尝试预算已耗尽。',422,'MODEL_ATTEMPT_LIMIT');const now=new Date().toISOString();record.status='running';record.leaseUntil=new Date(Date.now()+target.config.timeoutMs!+10000).toISOString();record.attempts.push({number:record.attempts.length+1,snapshot:target,credentialVersion:version,startedAt:now,finishedAt:null,state:'running',errorCode:null,requestId:null,usage:null});await this.write(tx,record);return {key,number:record.attempts.length};
 });}
 /** Trusted completion writes must survive revocation; they cannot initiate calls or change a terminal record. */
 private system<T>(run:(tx:Tx)=>Promise<T>){return this.db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);return run(tx);});}
 /** Trusted progress only: one exact owner/attempt, short call-row lock, never a Shared lock or network wait. */
 observeRequestId(id:string,workerId:string,number:number,requestId:string){return this.system(async tx=>{
  if(!/^[\w.-]{1,200}$/.test(requestId))return;
  const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record),attempt=record.attempts.at(-1);
  if(row.workerId!==workerId||!activeCall(record.status)||attempt?.number!==number||!activeCall(attempt.state)||attempt.requestId===requestId)return;
  attempt.requestId=requestId;await this.write(tx,record);
 });}
 /** Poll only small JSON scalar fields. No full snapshots/output or Shared authorization locks. */
 cancellationState(id:string,workerId?:string){return this.system(async tx=>{
  const [value]=await tx.select({status:sql<string>`${schema.modelCalls.record}->>'status'`,requested:sql<string|null>`${schema.modelCalls.record}->>'cancellationRequestedAt'`,leaseUntil:sql<string>`${schema.modelCalls.record}->>'leaseUntil'`}).from(schema.modelCalls).where(and(this.where(id),workerId?eq(schema.modelCalls.workerId,workerId):undefined));return value;
 });}
 private cancelRecord(record:ModelCall,unknown=false){record.status=unknown?'unknown':'cancelled';record.errorCode=unknown?'CANCELLATION_ACK_UNKNOWN':'MODEL_CANCELLED_PROVIDER_MAY_HAVE_EXECUTED';record.finishedAt=new Date().toISOString();record.output=null;for(const a of record.attempts)if(activeCall(a.state)){a.state=record.status;a.finishedAt=record.finishedAt;a.errorCode=record.errorCode;}return record;}
 acknowledgeCancellation(id:string,workerId:string){return this.system(async tx=>{const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record);if(row.workerId===workerId&&activeCall(record.status)&&record.cancellationRequestedAt)await this.write(tx,this.cancelRecord(record));return record;});}
 expireCancellation(id:string){return this.system(async tx=>{const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record);if(activeCall(record.status)&&record.cancellationRequestedAt)await this.write(tx,this.cancelRecord(record,true));return record;});}
 finish(id:string,workerId:string,state:ModelCallState,errorCode:string|null,result?:Partial<ModelResult>,terminal=true){return this.system(async tx=>{
  const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record);if(row.workerId!==workerId||!activeCall(record.status))return record;
  if(record.cancellationRequestedAt){if(errorCode==='PERSISTENCE_OR_WORKER_UNKNOWN'||errorCode==='MODEL_EXECUTION_UNKNOWN')state='unknown';else{state='cancelled';errorCode='MODEL_CANCELLED_PROVIDER_MAY_HAVE_EXECUTED';}terminal=true;}
  const now=new Date().toISOString(),attempt=record.attempts.at(-1);if(attempt&&activeCall(attempt.state)){attempt.state=state;attempt.finishedAt=now;attempt.errorCode=errorCode;attempt.requestId=result?.requestId??attempt.requestId??null;attempt.usage=result?.usage??null;}
  if(terminal){record.status=state;record.errorCode=errorCode;record.output=record.cancellationRequestedAt?null:result?.text??null;record.finishedAt=now;}else{record.status='queued';record.leaseUntil=new Date(Date.now()+30000).toISOString();}return this.write(tx,record);
 });}
 cancel(id:string){return this.transaction('write',async tx=>{const row=await this.lockedCall(tx,id),record=await this.recover(tx,row.record);if(record.actorId!==this.actor)throw new DomainError('只能取消自己发起的调用。',403,'FORBIDDEN');if(activeCall(record.status)&&!record.cancellationRequestedAt){record.cancellationRequestedAt=new Date().toISOString();await this.write(tx,record);}return record;});}
}
