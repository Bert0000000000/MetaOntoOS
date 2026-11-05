import {randomUUID} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {SchedulerConfig} from '../config.ts';
import type {DatasetScheduleItem} from './integration-records.ts';
import type {ScheduleDispatchClaim,ScheduleDispatchDueItem} from './scheduler-store.ts';

/** Minimal operational port; the database store and the unit-test fake implement the same contract. */
export interface SchedulerPort {
  enqueue(items:ScheduleDispatchDueItem[],maxAttempts:number):Promise<number>;
  recover():Promise<number>;
  claim(owner:string,leaseMs:number,excludeDatasetIds:string[]):Promise<ScheduleDispatchClaim|null>;
  markRunning(dispatch:ScheduleDispatchClaim,owner:string,leaseMs:number):Promise<void>;
  succeed(dispatch:ScheduleDispatchClaim,owner:string,runId:string):Promise<void>;
  fail(dispatch:ScheduleDispatchClaim,owner:string,errorCode:string,retryDelayMs:number):Promise<void>;
}
export interface SchedulerRunner {run(item:{datasetId:string;slot:string;requestId:string}):Promise<{id:string}>}
export interface SchedulerWorkerOptions {
  port:SchedulerPort;
  /** Same enabled-schedule projection used by the external cron contract. */
  schedules:()=>Promise<{items:DatasetScheduleItem[]}>;
  runner:SchedulerRunner;
  config:SchedulerConfig;
  owner?:string;
  clock?:()=>Date;
  onError?:(error:unknown)=>void;
}
const maximumDueItems=500,maximumBackoffMs=86_400_000;
function errorCode(error:unknown):string{
  const value=error instanceof DomainError?error.code:(error as {code?:unknown})?.code;
  return typeof value==='string'&&value.length?value.slice(0,80):'SCHEDULE_RUN_FAILED';
}
/**
 * Built-in dispatch loop: enqueue due slots, recover lost leases, claim with a bounded concurrency
 * (one active dispatch per dataset), then run the same idempotent path as `POST /schedules/run`.
 *
 * A dispatch is marked succeeded when the run request is accepted or reused. The data run itself
 * continues asynchronously and keeps its own status/resume semantics; the dispatch `run_id` links
 * the operator to that run. Runner failures (base errors such as a disabled dataset or a missing
 * credential) retry with exponential backoff until `maxAttempts`.
 */
export class SchedulerWorker {
  readonly owner:string;
  private readonly clock:()=>Date;
  private readonly onError:(error:unknown)=>void;
  private stopped=false;
  private started=false;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private ticking:Promise<void>|null=null;
  private running=0;
  private lastTickAt:string|null=null;
  private readonly active=new Set<string>();
  constructor(private readonly options:SchedulerWorkerOptions){
    this.owner=options.owner??('scheduler-'+randomUUID());
    this.clock=options.clock??(()=>new Date());
    this.onError=options.onError??(()=>{});
  }
  get state(){return {started:this.started,stopped:this.stopped,running:this.running,lastTickAt:this.lastTickAt};}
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
  /** Run one deterministic pass. Concurrent calls share the same pass. */
  tick():Promise<void>{
    if(this.stopped)return Promise.resolve();
    if(this.ticking)return this.ticking;
    this.ticking=this.runTick().finally(()=>{this.ticking=null;});
    return this.ticking;
  }
  private async runTick():Promise<void>{
    this.lastTickAt=this.clock().toISOString();
    const due=(await this.options.schedules()).items.filter(item=>item.due&&Boolean(item.slot)).slice(0,maximumDueItems);
    if(due.length)await this.options.port.enqueue(due.map(item=>({datasetId:item.datasetId,slot:item.slot,requestId:item.requestId})),this.options.config.maxAttempts);
    await this.options.port.recover();
    const tasks:Promise<void>[]=[];
    while(!this.stopped&&this.running<this.options.config.concurrency){
      const claim=await this.options.port.claim(this.owner,this.options.config.leaseMs,[...this.active]);
      if(!claim)break;
      this.running++;this.active.add(claim.datasetId);
      const task=this.execute(claim).finally(()=>{this.running--;this.active.delete(claim.datasetId);});
      tasks.push(task);
      if(this.options.config.concurrency===1)await task;
    }
    await Promise.all(tasks);
  }
  private async execute(claim:ScheduleDispatchClaim):Promise<void>{
    try{
      await this.options.port.markRunning(claim,this.owner,this.options.config.leaseMs);
      let run:{id:string};
      try{
        run=await this.options.runner.run({datasetId:claim.datasetId,slot:claim.slot,requestId:claim.requestId});
      }catch(error){
        const retry=claim.attempt<claim.maxAttempts;
        const delay=retry?Math.min(maximumBackoffMs,this.options.config.backoffMs*2**Math.max(0,claim.attempt-1)):0;
        await this.options.port.fail(claim,this.owner,errorCode(error),delay);
        this.onError(error);
        return;
      }
      await this.options.port.succeed(claim,this.owner,run.id);
    }catch(error){
      // A lost lease means another worker owns the row; never overwrite its evidence.
      this.onError(error);
    }
  }
  async stop():Promise<void>{
    this.stopped=true;
    if(this.timer){clearTimeout(this.timer);this.timer=null;}
    await this.ticking?.catch(error=>this.onError(error));
  }
}
