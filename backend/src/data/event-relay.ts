import {randomUUID} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {EventRelayConfig} from '../config.ts';
import type {EventOutboxClaim} from './event-store.ts';
import type {EventSink} from './event-sink.ts';

/** Minimal operational port; the database store and the unit-test fake implement the same contract. */
export interface EventRelayPort {
  claim(owner:string,leaseMs:number,maxAttempts:number):Promise<EventOutboxClaim|null>;
  delivered(claim:EventOutboxClaim,owner:string):Promise<void>;
  failed(claim:EventOutboxClaim,owner:string,errorCode:string,retryDelayMs:number,maxAttempts:number):Promise<void>;
}
export interface EventRelayOptions {
  port:EventRelayPort;
  config:EventRelayConfig;
  /** A configured controlled HTTP sink. Without one the relay is an internal no-op bus. */
  sink?:EventSink;
  owner?:string;
  clock?:()=>Date;
  onError?:(error:unknown)=>void;
}
const maximumBackoffMs=86_400_000;
function errorCode(error:unknown):string{
  const value=error instanceof DomainError?error.code:(error as {code?:unknown})?.code;
  return typeof value==='string'&&value.length?value.slice(0,80):'EVENT_DELIVERY_FAILED';
}
/**
 * Outbox relay. Claims pending events with a short lease, posts each event once (the sink receives
 * `Idempotency-Key: <event id>`), records the attempt and applies exponential backoff. A failure
 * never touches the business run: the run transaction has already committed. With no `sinkUrl`
 * the relay only marks events delivered — an explicit internal-bus boundary, not an external
 * delivery claim.
 */
export class EventRelay {
  readonly owner:string;
  private readonly clock:()=>Date;
  private readonly onError:(error:unknown)=>void;
  private stopped=false;
  private started=false;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private ticking:Promise<void>|null=null;
  private running=0;
  private lastTickAt:string|null=null;
  constructor(private readonly options:EventRelayOptions){
    this.owner=options.owner??('relay-'+randomUUID());
    this.clock=options.clock??(()=>new Date());
    this.onError=options.onError??(()=>{});
  }
  get state(){return {started:this.started,stopped:this.stopped,running:this.running,lastTickAt:this.lastTickAt,internalOnly:!this.options.sink};}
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
    const tasks:Promise<void>[]=[];
    while(!this.stopped&&this.running<this.options.config.concurrency){
      const claim=await this.options.port.claim(this.owner,60_000,this.options.config.maxAttempts);
      if(!claim)break;
      this.running++;
      const task=this.deliver(claim).finally(()=>{this.running--;});
      tasks.push(task);
      if(this.options.config.concurrency===1)await task;
    }
    await Promise.all(tasks);
  }
  private async deliver(claim:EventOutboxClaim):Promise<void>{
    try{
      // No sink is an explicit internal-bus mode: the event is marked delivered without an
      // external HTTP call. A configured sink must be a controlled, policy-approved origin.
      if(this.options.sink)await this.options.sink.deliver(claim);
      await this.options.port.delivered(claim,this.owner);
    }catch(error){
      const retry=claim.attempt<this.options.config.maxAttempts*(claim.replays+1);
      const delay=retry?Math.min(maximumBackoffMs,this.options.config.backoffMs*2**Math.max(0,claim.attempt-1)):0;
      try{await this.options.port.failed(claim,this.owner,errorCode(error),delay,this.options.config.maxAttempts);}
      catch(leaseError){this.onError(leaseError);}
      this.onError(error);
    }
  }
  async stop():Promise<void>{
    this.stopped=true;
    if(this.timer){clearTimeout(this.timer);this.timer=null;}
    await this.ticking?.catch(error=>this.onError(error));
  }
}
