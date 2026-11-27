import postgres from 'postgres';
import {sql} from 'drizzle-orm';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import type {RuntimeConfig} from '../config.ts';
import {ensureOntologyWorkspace,type OntologyTransaction} from '../ontology/repository.ts';
import * as schema from '../ontology/schema.ts';
import type {SharedState,AccessDecision} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {normalizeSharedState,checkCredential} from '../shared/domain.ts';
import {openSecret} from '../shared/vault.ts';
import {DomainError} from '../ontology/domain.ts';
import {dataPermission} from './domain.ts';
import {assertPersistedCurrentSession,type PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {integrationRecords as rows,integrationConflict,sourceView,type SourceRow,type DatasetRow,type RunRow} from './integration-records.ts';
import {appendRunEvent} from './lineage-outbox.ts';
import {readNotificationMode,writeRunFailedNotification} from './notification-writes.ts';

type Database=PostgresJsDatabase<typeof schema>;
export interface IntegrationConnection {client:ReturnType<typeof postgres>;db:Database}
export class IntegrationStore {
 readonly connection:IntegrationConnection;
 constructor(readonly config:RuntimeConfig,connection?:IntegrationConnection,readonly sessionEvidence?:PersistedCurrentSessionEvidence){const client=connection?.client??postgres(config.databaseUrl,{max:4,onnotice:()=>{}});this.connection=connection??{client,db:drizzle(client,{schema})};}
 actor(){return this.config.principalId??this.config.operatorId;}
 async transaction<T>(action:'read'|'write',run:(tx:OntologyTransaction,state:SharedState,access:AccessDecision)=>Promise<T>,fullRead=false):Promise<T>{
  for(let attempt=0;;attempt++){try{return await this.connection.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
   const [row]=rows<{state:SharedState}>(await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for key share`));
   if(!row)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
   const state=normalizeSharedState(row.state);let assertUnexpired:(()=>void)|undefined;
   if(this.config.auth){if(!this.sessionEvidence?.sessionId)throw new DomainError('请登录后访问工作区。',401,'UNAUTHORIZED');assertUnexpired=await assertPersistedCurrentSession(tx,state,this.config.workspaceId,this.sessionEvidence,{id:this.sessionEvidence.sessionId});}
   const access=dataPermission(state,this.config,'read');
   if(fullRead&&access.hiddenFields.length)throw new DomainError('此操作包含完整接口结构，需要完整数据读取权限。',403,'FORBIDDEN');
   if(action==='write'){dataPermission(state,this.config,'write');await ensureOntologyWorkspace(tx,this.config);}
   const result=await run(tx,state,access);
   if(Buffer.byteLength(JSON.stringify(result??null),'utf8')>2*1024*1024)throw new DomainError('数据响应过大，请缩小读取范围。',422,'DATA_PAGE_TOO_LARGE');
   assertUnexpired?.();
   return result;
  },{isolationLevel:'repeatable read'});}catch(error){const e=error as {code?:string;cause?:{code?:string}};if(['40001','23505'].includes(e.code??e.cause?.code??'')){if(attempt<2)continue;integrationConflict();}throw error;}}
 }
 async source(tx:OntologyTransaction,id:string,lock=false):Promise<SourceRow>{
  const [row]=rows<SourceRow>(await tx.execute(sql`select * from metaontoos_data.http_sources where workspace_id=${this.config.workspaceId} and id=${id}::uuid ${lock?sql`for update`:sql``}`));
  if(!row)throw new DomainError('数据源不存在或不在当前工作区。',404,'DATA_SOURCE_NOT_FOUND');return row;
 }
 async dataset(tx:OntologyTransaction,id:string,lock=false):Promise<DatasetRow>{
  const [row]=rows<DatasetRow>(await tx.execute(sql`select d.*,s.payload->>'name' as source_name from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id where d.workspace_id=${this.config.workspaceId} and d.id=${id} ${lock?sql`for update of d`:sql``}`));
  if(!row)throw new DomainError('数据集不存在或不在当前工作区。',404,'DATA_DATASET_NOT_FOUND');return row;
 }
 async run(tx:OntologyTransaction,id:string,lock=false):Promise<RunRow>{
  const [row]=rows<RunRow>(await tx.execute(sql`select * from metaontoos_data.integration_runs where workspace_id=${this.config.workspaceId} and id=${id}::uuid ${lock?sql`for update`:sql``}`));
  if(!row)throw new DomainError('运行不存在或不在当前工作区。',404,'DATA_RUN_NOT_FOUND');return row;
 }
 private credentialRef(source:SourceRow):{credentialRef:string}|null{
  const auth=(source.payload.config as {auth?:{kind?:unknown;credentialRef?:unknown}}).auth;
  return auth&&auth.kind!=='none'&&typeof auth.credentialRef==='string'?{credentialRef:auth.credentialRef}:null;
 }
 credentialVersion(state:SharedState,source:SourceRow):number|null{
  const auth=this.credentialRef(source);if(!auth)return null;
  const check=checkCredential(state,{id:auth.credentialRef,subjectId:this.actor(),resourceId:'data'});
  if(!check.ok)throw new DomainError('数据源凭据已失效或不在当前身份的数据授权范围内。',403,'DATA_CREDENTIAL_UNAVAILABLE');return check.version!;
 }
 async secret(tx:OntologyTransaction,state:SharedState,source:SourceRow):Promise<{secret?:string;version:number|null}>{
  const version=this.credentialVersion(state,source),auth=this.credentialRef(source);if(!auth)return {version};
  const [row]=rows<{envelope:string}>(await tx.execute(sql`select envelope from metaontoos_shared.secrets where workspace_id=${this.config.workspaceId} and id=${auth.credentialRef} and version=${version}`));
  if(!row)throw new DomainError('数据源凭据材料暂不可用。',503,'DATA_CREDENTIAL_UNAVAILABLE');
  return {secret:openSecret(row.envelope,this.config.vaultKey,`${this.config.workspaceId}:${auth.credentialRef}:${version}`),version};
 }
 async admission(tx:OntologyTransaction,state:SharedState,dataset:DatasetRow,run?:RunRow):Promise<{source:SourceRow;credentialVersion:number|null}>{
  const source=await this.source(tx,dataset.source_id,true);
  if(source.payload.status!=='active'||dataset.payload.status!=='active')throw new DomainError('来源或数据集已停用。',409,'DATA_INTEGRATION_DISABLED');
  const version=this.credentialVersion(state,source),check=source.payload.check;
  if(!check||check.revision!==Number(source.revision)||check.credentialVersion!==version)throw new DomainError('来源配置或凭据已变化，请重新检查接口。',409,'DATA_SOURCE_CHECK_REQUIRED');
  if(dataset.payload.sourceRevision!==Number(source.revision))throw new DomainError('来源已变化，请核对字段并重新保存数据集。',409,'DATA_SOURCE_CHANGED');
  if(run&&(Number(run.source_revision)!==Number(source.revision)||Number(run.dataset_revision)!==Number(dataset.revision)||run.credential_version!==null&&Number(run.credential_version)!==version||run.credential_version===null&&version!==null))throw new DomainError('本次运行的配置或凭据依据已变化，请核对后创建新运行。',409,'DATA_RUN_SNAPSHOT_CHANGED');
  return {source,credentialVersion:version};
 }
 async authorizeSourceSend(id:string,revision:number){return this.transaction('write',async(tx,state)=>{const source=await this.source(tx,id);if(source.payload.status!=='active')throw new DomainError('数据源已停用。',409,'DATA_INTEGRATION_DISABLED');if(Number(source.revision)!==revision)integrationConflict();return this.secret(tx,state,source);},true);}
 async recoverExpiredRuns():Promise<void>{
  // Maintenance changes only expired operational leases, never configurations, data or a usable version.
  await this.connection.db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
   const recovered=rows<RunRow>(await tx.execute(sql`update metaontoos_data.integration_runs set status=case when cancel_requested then 'cancelled' else 'interrupted' end,finished_at=clock_timestamp(),revision=revision+1,resumable=not cancel_requested and attempt_deadline>clock_timestamp(),elapsed_ms=greatest(elapsed_ms,least(60000,greatest(0,60000-ceil(extract(epoch from(attempt_deadline-clock_timestamp()))*1000)::int))),error=case when attempt_deadline<=clock_timestamp() then jsonb_build_object('code','DATA_RUN_LIMIT','message','上次运行中断且执行预算已耗尽，请核对后新建运行。') else jsonb_build_object('code','DATA_RUN_INTERRUPTED','message','上次运行已中断，可核对检查点后恢复。') end where workspace_id=${this.config.workspaceId} and status in('pending','running') and lease_until<clock_timestamp() returning *`));
   // Lease recovery is a real terminal transition; it emits the same FAIL/ABORT event as an
   // explicit failure, never a synthetic success.
   const mode=recovered.length?await readNotificationMode(tx,this.config.workspaceId):'none';
   for(const run of recovered){
    await appendRunEvent(tx,this.config.workspaceId,run,run.status==='cancelled'?'ABORT':'FAIL');
    if(run.status==='cancelled')continue;
    const [dataset]=rows<{name:string|null}>(await tx.execute(sql`select payload->>'name' as name from metaontoos_data.integration_datasets where workspace_id=${this.config.workspaceId} and id=${run.dataset_id}`));
    await writeRunFailedNotification(tx,this.config.workspaceId,run,dataset?.name??'',mode);
   }
  });
 }
 close(){return this.connection.client.end();}
}
