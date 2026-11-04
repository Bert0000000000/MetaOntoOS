import {randomUUID} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {RuntimeConfig} from '../config.ts';
import type {DataIntegrationService,DataSourceInspection} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {DataIntegrationRepository} from './integration-repository.ts';
import {DataIntegrationRunStore} from './integration-runs.ts';
import {readHttpPage} from './http-transport.ts';
import {discoverHttpFields,projectHttpRecords} from './http-domain.ts';
import {connectorCatalog} from './connector-capabilities.ts';
import {integrationObject,integrationUuid,integrationDatasetId,integrationRevision,integrationLimits} from './integration-records.ts';

export class DataIntegrationRuntime {
 readonly owner=randomUUID();private closing=false;private readonly tasks=new Map<string,{controller:AbortController;promise:Promise<void>;queued?:((signal:AbortSignal)=>Promise<void>);sourceId?:string;datasetId?:string}>();
 schedule(key:string,work:(signal:AbortSignal)=>Promise<void>){if(this.closing)return;const old=this.tasks.get(key);if(old){old.queued=work;return;}if(this.tasks.size>=8)throw new DomainError('数据执行器当前繁忙，请稍后恢复运行。',503,'DATA_EXECUTOR_BUSY');
  const controller=new AbortController(),task:{controller:AbortController;promise:Promise<void>;queued?:((signal:AbortSignal)=>Promise<void>)}={controller,promise:Promise.resolve()};
  task.promise=Promise.resolve().then(()=>work(controller.signal)).finally(()=>{this.tasks.delete(key);if(task.queued&&!this.closing)this.schedule(key,task.queued);});this.tasks.set(key,task);void task.promise.catch(()=>{});
 }
 cancel(key:string){this.tasks.get(key)?.controller.abort();}
 tag(key:string,sourceId:string,datasetId:string){const task=this.tasks.get(key);if(task){task.sourceId=sourceId;task.datasetId=datasetId;}}
 cancelSource(workspace:string,id:string){for(const [key,task]of this.tasks)if(key.startsWith(workspace+':')&&task.sourceId===id)task.controller.abort();}
 cancelDataset(workspace:string,id:string){for(const [key,task]of this.tasks)if(key.startsWith(workspace+':')&&task.datasetId===id)task.controller.abort();}
 isClosing(){return this.closing;}
 async close(){this.closing=true;for(const task of this.tasks.values())task.controller.abort();await Promise.allSettled([...this.tasks.values()].map(t=>t.promise));this.tasks.clear();}
}
export class DataIntegrationServiceImpl implements DataIntegrationService {
 private readonly runStore:DataIntegrationRunStore;
 constructor(private readonly repo:DataIntegrationRepository,private readonly runtime:DataIntegrationRuntime,private readonly config:RuntimeConfig,private readonly assertSession:()=>Promise<void>=async()=>{}){this.runStore=new DataIntegrationRunStore(config,repo.connection,repo.sessionEvidence);}
 sources:DataIntegrationService['sources']=()=>this.repo.sources();
 createSource:DataIntegrationService['createSource']=input=>this.repo.createSource(input);
 saveSource:DataIntegrationService['saveSource']=async(id,input)=>{const source=await this.repo.saveSource(id,input);if(source.status==='disabled')this.runtime.cancelSource(this.config.workspaceId,id);return source;};
 connectors:DataIntegrationService['connectors']=async()=>connectorCatalog();
 datasets:DataIntegrationService['datasets']=()=>this.repo.datasets();
 schedules:DataIntegrationService['schedules']=()=>this.repo.schedules();
 runs:DataIntegrationService['runs']=(query,_signal)=>this.repo.listRuns({page:query?.page??1,pageSize:query?.pageSize??20,datasetId:query?.datasetId,status:query?.status});
 createDataset:DataIntegrationService['createDataset']=input=>this.repo.createDataset(input);
 saveDataset:DataIntegrationService['saveDataset']=async(id,input)=>{const detail=await this.repo.saveDataset(id,input);if(detail.dataset.status==='disabled')this.runtime.cancelDataset(this.config.workspaceId,id);return detail;};
 getDataset:DataIntegrationService['getDataset']=id=>this.repo.getDataset(id);
 rows:DataIntegrationService['rows']=(id,input)=>this.repo.rows(id,input);
 importFiles:DataIntegrationService['importFiles']=(input,signal)=>this.repo.importFiles(input,signal);
 getRun:DataIntegrationService['getRun']=async id=>{integrationUuid(id);await this.runStore.getRun(id);await this.repo.recoverExpiredRuns();return this.runStore.getRun(id);};
 inspectSource:DataIntegrationService['inspectSource']=async(id,input,signal)=>{
  integrationUuid(id);integrationObject(input,['revision']);const revision=integrationRevision(input.revision),admitted=await this.repo.inspectionSource(id,revision);let credentialVersion=admitted.credentialVersion;
  const page=await readHttpPage(admitted.source.config,{policy:this.config.dataNetwork,position:{index:0,cursor:null},signal:signal??AbortSignal.timeout(12000),beforeSend:async()=>{await this.assertSession();const auth=await this.repo.authorizeSourceSend(id,revision);credentialVersion=auth.version;return auth.secret;}});
  const fields=discoverHttpFields(page.records.slice(0,20));
  const projected=fields.length?projectHttpRecords(page.records.slice(0,20),fields):{columns:[],rows:page.records.slice(0,20).map((_record,index)=>({row:index+1,values:[]}))};
  const result:DataSourceInspection={sourceId:id,revision,credentialVersion,checkedAt:new Date().toISOString(),fields,sampleCount:Math.min(page.records.length,20),columns:projected.columns,rows:projected.rows};await this.assertSession();return this.repo.saveInspection(id,result);
 };
 private key(id:string){return this.config.workspaceId+':'+id;}
 private schedule(id:string){this.runtime.schedule(this.key(id),signal=>this.execute(id,signal));}
 startRun:DataIntegrationService['startRun']=async(id,input)=>{integrationDatasetId(id);integrationObject(input,['requestId','revision','kind']);integrationUuid(input.requestId);integrationRevision(input.revision);if(!['sync','query'].includes(input.kind))throw new DomainError('运行方式无效。',422,'INVALID_DATA_RUN_KIND');await this.repo.transaction(input.kind==='sync'?'write':'read',async()=>true,input.kind==='sync');await this.repo.recoverExpiredRuns();const run=await this.runStore.createRun(id,input,this.runtime.owner);if(['pending','running'].includes(run.status))this.schedule(run.id);return run;};
 cancelRun:DataIntegrationService['cancelRun']=async(id,input)=>{const run=await this.runStore.cancel(id,input);this.runtime.cancel(this.key(id));return run;};
 resumeRun:DataIntegrationService['resumeRun']=async(id,input)=>{integrationUuid(id);integrationObject(input,['revision']);integrationRevision(input.revision);await this.runStore.getRun(id);await this.repo.recoverExpiredRuns();const run=await this.runStore.resume(id,input,this.runtime.owner);this.schedule(id);return run;};
 private async execute(id:string,externalSignal:AbortSignal):Promise<void>{let pageStarted=Date.now();
  try{
   let run=await this.runStore.execution(id,this.runtime.owner);if(!run)return;
   this.runtime.tag(this.key(id),run.snapshot.source.id,run.dataset_id);
   const remaining=Math.min(integrationLimits.runMs-run.elapsed_ms,new Date(run.attempt_deadline).getTime()-Date.now());if(remaining<=0)throw new DomainError('运行执行时间预算已耗尽。',422,'DATA_RUN_LIMIT');
   const signal=AbortSignal.any([externalSignal,AbortSignal.timeout(remaining)]);
   for(;;){
    if(signal.aborted)throw new DomainError('数据运行已取消或超过执行时限。',409,'DATA_RUN_CANCELLED');
    if(run.checkpoint.done){await this.assertSession();await this.runStore.succeed(id,this.runtime.owner);break;}
    pageStarted=Date.now();
    const page=await readHttpPage(run.snapshot.source.config,{policy:this.config.dataNetwork,position:{index:run.checkpoint.index,cursor:run.checkpoint.cursor},signal,beforeSend:async()=>{await this.assertSession();return this.runStore.authorizeSend(id,this.runtime.owner);}});
    const projected=projectHttpRecords(page.records,run.snapshot.fields,run.row_count+1);
    await this.assertSession();run=await this.runStore.appendPage(id,this.runtime.owner,page,projected,Date.now()-pageStarted);pageStarted=Date.now();
    if(page.done){await this.assertSession();await this.runStore.succeed(id,this.runtime.owner);break;}
   }
  }catch(error){
   const known=error instanceof DomainError,errorCode=known?error.code:'DATA_RUN_FAILED';
   const closing=this.runtime.isClosing(),cancelled=!closing&&(externalSignal.aborted||errorCode==='DATA_INTEGRATION_DISABLED');
   const status=closing?'interrupted':cancelled?'cancelled':'failed';
   const safe={code:closing?'DATA_RUN_INTERRUPTED':cancelled?'DATA_RUN_CANCELLED':errorCode,message:closing?'执行器关闭，本次运行中断，可核对检查点后恢复。':cancelled?'运行已取消，未更新可用版本。':known?error.message:'数据获取失败，未更新可用版本。'};
   const retryable=closing||['DATA_HTTP_TIMEOUT','DATA_HTTP_NETWORK_ERROR','DATA_HTTP_RATE_LIMITED','DATA_HTTP_UNAVAILABLE'].includes(errorCode);
   await this.runStore.fail(id,this.runtime.owner,status,safe,retryable,Date.now()-pageStarted);
  }
 }
}
