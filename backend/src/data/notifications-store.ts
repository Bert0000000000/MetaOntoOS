import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import {resolveStaleCheckConfig,type StaleCheckConfig} from '../config.ts';
import type {DataNotification,DataNotificationList,DataNotificationQuery,DataNotificationReadAll} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import {IntegrationStore,type IntegrationConnection} from './integration-store.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import type {VerifiedIdentity} from '../identity/service.ts';
import {dataSessionEvidence} from './integration-session.ts';
import {integrationRecords as rows,integrationUuid} from './integration-records.ts';
import {decodeNotificationCursor,encodeNotificationCursor,notificationView,staleThresholdMinutes,utcDay,type NotificationRow} from './notifications.ts';
import {readNotificationMode,writeStaleNotification} from './notification-writes.ts';

const instant=(value:Date|string)=>new Date(value).toISOString();

export interface StaleScanResult {scanned:number;notified:number;nextId:string|null}

/**
 * In-app inbox storage plus the bounded stale-dataset scan. List/read actions use the normal
 * workspace transaction and data permissions; the worker scan runs as the configured operator.
 */
export class NotificationStore extends IntegrationStore {
 constructor(config:RuntimeConfig,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){super(config,connection,session);}
 forActor(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>){return new NotificationStore({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},this.connection,dataSessionEvidence(actor));}
 private maintenance<T>(run:(tx:OntologyTransaction)=>Promise<T>):Promise<T>{
  return this.connection.db.transaction(async tx=>{
   await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
   return run(tx);
  });
 }
 staleCheckState(){return resolveStaleCheckConfig(this.config.notifications?.staleCheck);}
 private where(query:DataNotificationQuery):{text:ReturnType<typeof sql>;cursor?:{createdAt:string;id:string}}{
  const conditions=[sql`workspace_id=${this.config.workspaceId}`];
  if(query.status)conditions.push(sql`status=${query.status}`);
  if(query.kind)conditions.push(sql`kind=${query.kind}`);
  const cursor=decodeNotificationCursor(query.cursor);
  if(cursor)conditions.push(sql`(created_at,id)<(${cursor.createdAt}::timestamptz,${cursor.id}::uuid)`);
  return {text:sql.join(conditions,sql` and `),cursor};
 }
 list(query:DataNotificationQuery):Promise<DataNotificationList>{
  return this.transaction('read',async tx=>{
   const where=this.where(query).text,limit=query.limit??20;
   const result=rows<NotificationRow>(await tx.execute(sql`select * from metaontoos_data.notifications where ${where} order by created_at desc,id desc limit ${limit}`));
   const [unread]=rows<{n:number}>(await tx.execute(sql`select count(*)::int as n from metaontoos_data.notifications where workspace_id=${this.config.workspaceId} and status='unread'`));
   const nextCursor=result.length===limit?encodeNotificationCursor(result[result.length-1]!):null;
   const stale=this.staleCheckState();
   return {items:result.map(notificationView),nextCursor,unreadCount:Number(unread?.n??0),staleCheck:{enabled:stale.enabled,intervalMs:stale.intervalMs}};
  });
 }
 private async one(tx:OntologyTransaction,id:string):Promise<NotificationRow>{
  const [row]=rows<NotificationRow>(await tx.execute(sql`select * from metaontoos_data.notifications where workspace_id=${this.config.workspaceId} and id=${id}::uuid for update`));
  if(!row)throw new DomainError('通知不存在或不在当前工作区。',404,'NOTIFICATION_NOT_FOUND');
  return row;
 }
 read(id:string):Promise<DataNotification>{
  integrationUuid(id);
  return this.transaction('write',async tx=>{
   const current=await this.one(tx,id);
   if(current.status!=='unread')return notificationView(current);
   const [updated]=rows<NotificationRow>(await tx.execute(sql`update metaontoos_data.notifications set status='read',read_at=clock_timestamp() where workspace_id=${this.config.workspaceId} and id=${id}::uuid and status='unread' returning *`));
   if(!updated)throw new DomainError('通知已被其他操作改变，请重新读取。',409,'REVISION_CONFLICT');
   return notificationView(updated);
  });
 }
 readAll():Promise<DataNotificationReadAll>{
  return this.transaction('write',async tx=>{
   const updated=rows<{id:string}>(await tx.execute(sql`update metaontoos_data.notifications set status='read',read_at=clock_timestamp() where workspace_id=${this.config.workspaceId} and status='unread' returning id`));
   return {read:updated.length};
  });
 }
 dismiss(id:string):Promise<DataNotification>{
  integrationUuid(id);
  return this.transaction('write',async tx=>{
   const current=await this.one(tx,id);
   if(current.status==='dismissed')return notificationView(current);
   const [updated]=rows<NotificationRow>(await tx.execute(sql`update metaontoos_data.notifications set status='dismissed',read_at=coalesce(read_at,clock_timestamp()) where workspace_id=${this.config.workspaceId} and id=${id}::uuid returning *`));
   if(!updated)throw new DomainError('通知已被其他操作改变，请重新读取。',409,'REVISION_CONFLICT');
   return notificationView(updated);
  });
 }
 /**
  * One bounded pass over active datasets that have at least one successful complete run. The
  * keyset cursor (`afterId`) is owned by the worker so more than `batchSize` datasets are covered
  * over successive ticks instead of the same first page every time.
  */
 scanStale(options:{afterId?:string;now?:Date;limit?:number}={}):Promise<StaleScanResult>{
  const now=options.now??new Date(),limit=Math.max(1,Math.min(200,options.limit??200));
  return this.maintenance(async tx=>{
   const mode=await readNotificationMode(tx,this.config.workspaceId);
   if(mode!=='in-app')return {scanned:0,notified:0,nextId:null};
   const result=rows<{id:string;payload:Record<string,unknown>;finished_at:Date|string}>(await tx.execute(sql`
    select d.id,d.payload,r.finished_at
    from metaontoos_data.integration_datasets d
    join lateral(
      select finished_at from metaontoos_data.integration_runs r
      where r.workspace_id=d.workspace_id and r.dataset_id=d.id and r.status='succeeded' and r.complete=true and r.finished_at is not null
      order by r.finished_at desc limit 1
    ) r on true
    where d.workspace_id=${this.config.workspaceId} and coalesce(d.payload->>'status','active')='active' and d.id>${options.afterId??''}
    order by d.id limit ${limit}`));
   let notified=0;
   for(const row of result){
    const lastSuccess=Date.parse(instant(row.finished_at));
    if(!Number.isFinite(lastSuccess))continue;
    const threshold=staleThresholdMinutes(row.payload);
    if(!threshold)continue;
    const ageMinutes=Math.floor((now.getTime()-lastSuccess)/60000);
    if(ageMinutes<=threshold.minutes)continue;
    const name=typeof row.payload.name==='string'?row.payload.name:'';
    const written=await writeStaleNotification(tx,this.config.workspaceId,{datasetId:row.id,datasetName:name,lastSuccessAt:new Date(lastSuccess).toISOString(),ageMinutes,thresholdMinutes:threshold.minutes,thresholdSource:threshold.source},mode,now);
    if(written.created||written.merged)notified++;
   }
   return {scanned:result.length,notified,nextId:result.length===limit?result[result.length-1]!.id:null};
  });
 }
}

export interface StaleNotificationWorkerOptions {store:NotificationStore;config:StaleCheckConfig;owner?:string;clock?:()=>Date;onError?:(error:unknown)=>void}
/**
 * Default-off stale scan loop, following the scheduler worker shape. One tick scans at most
 * `batchSize` datasets; the in-process cursor rotates through the dataset id space.
 */
export class StaleNotificationWorker {
 private readonly clock:()=>Date;
 private readonly onError:(error:unknown)=>void;
 private cursor:string|undefined;
 private stopped=false;
 private started=false;
 private timer:ReturnType<typeof setTimeout>|null=null;
 private ticking:Promise<void>|null=null;
 private lastTickAt:string|null=null;
 private lastNotified=0;
 constructor(private readonly options:StaleNotificationWorkerOptions){
  this.clock=options.clock??(()=>new Date());
  this.onError=options.onError??(()=>{});
 }
 get state(){return {started:this.started,stopped:this.stopped,cursor:this.cursor??null,lastTickAt:this.lastTickAt,lastNotified:this.lastNotified};}
 start():void{
  if(this.started)return;
  this.started=true;this.stopped=false;
  void this.tick().catch(error=>this.onError(error));
  this.schedule();
 }
 private schedule():void{
  if(this.stopped)return;
  this.timer=setTimeout(()=>{this.timer=null;void this.tick().catch(error=>this.onError(error)).finally(()=>this.schedule());},this.options.config.intervalMs);
  (this.timer as {unref?:()=>void}).unref?.();
 }
 tick():Promise<void>{
  if(this.stopped)return Promise.resolve();
  if(this.ticking)return this.ticking;
  this.ticking=this.runTick().finally(()=>{this.ticking=null;});
  return this.ticking;
 }
 private async runTick():Promise<void>{
  this.lastTickAt=this.clock().toISOString();
  const result=await this.options.store.scanStale({afterId:this.cursor,now:this.clock(),limit:this.options.config.batchSize});
  this.lastNotified=result.notified;
  this.cursor=result.nextId??undefined;
 }
 async stop():Promise<void>{
  this.stopped=true;
  if(this.timer){clearTimeout(this.timer);this.timer=null;}
  await this.ticking?.catch(error=>this.onError(error));
 }
}

/** Exported for tests that need the same UTC day without constructing a store. */
export {utcDay};
