import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {resolveSchedulerConfig,type SchedulerConfig} from '../src/config.ts';
import type {DatasetScheduleItem} from '../src/data/integration-records.ts';
import {SchedulerWorker,type SchedulerPort,type SchedulerRunner} from '../src/data/scheduler-worker.ts';
import type {ScheduleDispatchClaim,ScheduleDispatchDueItem} from '../src/data/scheduler-store.ts';

interface MemoryRecord extends ScheduleDispatchClaim {
  leaseOwner:string|null;
  leaseExpiresAt:number|null;
}
const key=(datasetId:string,slot:string)=>datasetId+':'+slot;
const config=(value:Partial<SchedulerConfig>={}):SchedulerConfig=>({enabled:true,intervalMs:15000,concurrency:2,maxAttempts:3,leaseMs:60000,backoffMs:30000,...value});
/** Synchronous claim body: two concurrent workers cannot both observe the same row. */
class MemoryStore implements SchedulerPort {
  readonly records=new Map<string,MemoryRecord>();
  enqueued=0;
  seed(value:Partial<MemoryRecord>&Pick<MemoryRecord,'datasetId'|'slot'>):MemoryRecord{
    const record:MemoryRecord={requestId:'11111111-1111-4111-8111-111111111111',state:'pending',attempt:0,maxAttempts:3,runId:null,errorCode:null,nextAttemptAt:new Date(0).toISOString(),leaseOwner:null,leaseExpiresAt:null,...value};
    this.records.set(key(record.datasetId,record.slot),record);return record;
  }
  async enqueue(items:ScheduleDispatchDueItem[]):Promise<number>{
    let added=0;
    for(const item of items)if(!this.records.has(key(item.datasetId,item.slot))){this.enqueued++;added++;this.seed({datasetId:item.datasetId,slot:item.slot,requestId:item.requestId});}
    return added;
  }
  async recover():Promise<number>{
    let recovered=0;
    for(const record of this.records.values())if(['leased','running'].includes(record.state)&&record.leaseExpiresAt!==null&&record.leaseExpiresAt<=Date.now()&&record.attempt>=record.maxAttempts){record.state='failed';record.errorCode=record.errorCode??'SCHEDULE_LEASE_EXPIRED';record.leaseOwner=null;record.leaseExpiresAt=null;recovered++;}
    return recovered;
  }
  async claim(owner:string,leaseMs:number,excluded:string[]):Promise<ScheduleDispatchClaim|null>{
    for(const record of [...this.records.values()].sort((a,b)=>Date.parse(a.nextAttemptAt)-Date.parse(b.nextAttemptAt)||a.slot.localeCompare(b.slot))){
      if(record.attempt>=record.maxAttempts||excluded.includes(record.datasetId))continue;
      const now=Date.now();
      const retryable=['pending','failed'].includes(record.state)&&Date.parse(record.nextAttemptAt)<=now;
      const expired=['leased','running'].includes(record.state)&&record.leaseExpiresAt!==null&&record.leaseExpiresAt<=now;
      if(!retryable&&!expired)continue;
      record.state='leased';record.attempt++;record.leaseOwner=owner;record.leaseExpiresAt=now+leaseMs;record.errorCode=null;
      return {...record};
    }
    return null;
  }
  async markRunning(dispatch:ScheduleDispatchClaim,owner:string,_leaseMs:number):Promise<void>{
    const record=this.records.get(key(dispatch.datasetId,dispatch.slot))!;
    if(record.leaseOwner!==owner)throw new DomainError('lease lost',409,'SCHEDULE_LEASE_LOST');
    record.state='running';
  }
  async succeed(dispatch:ScheduleDispatchClaim,owner:string,runId:string):Promise<void>{
    const record=this.records.get(key(dispatch.datasetId,dispatch.slot))!;
    if(record.leaseOwner!==owner)throw new DomainError('lease lost',409,'SCHEDULE_LEASE_LOST');
    record.state='succeeded';record.runId=runId;record.leaseOwner=null;record.leaseExpiresAt=null;
  }
  async fail(dispatch:ScheduleDispatchClaim,owner:string,errorCode:string,retryDelayMs:number):Promise<void>{
    const record=this.records.get(key(dispatch.datasetId,dispatch.slot))!;
    if(record.leaseOwner!==owner)throw new DomainError('lease lost',409,'SCHEDULE_LEASE_LOST');
    record.state='failed';record.errorCode=errorCode;record.leaseOwner=null;record.leaseExpiresAt=null;record.nextAttemptAt=new Date(Date.now()+retryDelayMs).toISOString();
  }
}
const due=(datasetId:string,slot:string,requestId:string):DatasetScheduleItem=>({datasetId,name:'定时数据集',intervalMinutes:5,lastSuccessAt:null,nextDueAt:null,due:true,slot,dueAt:slot,requestId});
const runner=(calls:{datasetId:string;slot:string;requestId:string}[],id='run-1'):SchedulerRunner=>({run:async item=>{calls.push(item);return {id};}});

test('the worker is disabled by default and every configured bound is enforced',()=>{
  const defaults=resolveSchedulerConfig();
  assert.equal(defaults.enabled,false);
  assert.deepEqual(resolveSchedulerConfig({enabled:true,concurrency:1}),{...defaults,enabled:true,concurrency:1});
  for(const value of [{enabled:'yes'},{intervalMs:999},{concurrency:9},{maxAttempts:0},{leaseMs:4999},{backoffMs:0},{unknown:1}])assert.throws(()=>resolveSchedulerConfig(value as never),/scheduler configuration invalid/);
});

test('a due slot is enqueued once, claimed once and linked to the idempotent run request',async()=>{
  const store=new MemoryStore(),calls:{datasetId:string;slot:string;requestId:string}[]=[],worker=new SchedulerWorker({port:store,schedules:async()=>({items:[due('a'.repeat(64),'2026-11-05T00:00:00.000Z','22222222-2222-4222-8222-222222222222')]}),runner:runner(calls,'33333333-3333-4333-8333-333333333333'),config:config({concurrency:1})});
  await worker.tick();
  const record=store.records.get(key('a'.repeat(64),'2026-11-05T00:00:00.000Z'))!;
  assert.equal(calls.length,1);assert.equal(calls[0]!.requestId,'22222222-2222-4222-8222-222222222222');
  assert.equal(record.state,'succeeded');assert.equal(record.runId,'33333333-3333-4333-8333-333333333333');assert.equal(record.attempt,1);
  await worker.tick();
  assert.equal(calls.length,1,'the same missed slot never executes twice');assert.equal(store.enqueued,1);
});

test('two workers competing for one dispatch: exactly one claims and executes it',async()=>{
  const store=new MemoryStore();store.seed({datasetId:'b'.repeat(64),slot:'2026-11-05T00:00:00.000Z'});
  const calls:{datasetId:string;slot:string;requestId:string}[]=[],shared=runner(calls);
  const first=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:shared,config:config({concurrency:1})});
  const second=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:shared,config:config({concurrency:1})});
  await Promise.all([first.tick(),second.tick()]);
  assert.equal(calls.length,1,'SKIP LOCKED equivalence: one owner, one execution');
  assert.equal(store.records.get(key('b'.repeat(64),'2026-11-05T00:00:00.000Z'))!.state,'succeeded');
});

test('runner failures consume attempts with exponential backoff, then stop at the limit',async()=>{
  const store=new MemoryStore();store.seed({datasetId:'c'.repeat(64),slot:'2026-11-05T00:00:00.000Z',maxAttempts:3});
  let attempts=0;
  const failing:SchedulerRunner={run:async()=>{attempts++;throw new DomainError('来源检查失败',409,'DATA_SOURCE_CHECK_REQUIRED');}};
  const worker=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:failing,config:config({maxAttempts:3,backoffMs:1000,concurrency:1})});
  const record=store.records.get(key('c'.repeat(64),'2026-11-05T00:00:00.000Z'))!;
  await worker.tick();
  assert.equal(record.state,'failed');assert.equal(record.attempt,1);assert.equal(record.errorCode,'DATA_SOURCE_CHECK_REQUIRED');
  assert.equal(Date.parse(record.nextAttemptAt)-Date.now()>500,true,'first retry is backed off');
  await worker.tick();assert.equal(attempts,1,'an early retry is not claimed');
  record.nextAttemptAt=new Date(0).toISOString();await worker.tick();
  assert.equal(record.attempt,2);assert.equal(Date.parse(record.nextAttemptAt)-Date.now()>1500,true,'backoff doubles');
  record.nextAttemptAt=new Date(0).toISOString();await worker.tick();
  assert.equal(attempts,3);assert.equal(record.attempt,3);assert.equal(record.state,'failed');
  record.nextAttemptAt=new Date(0).toISOString();await worker.tick();
  assert.equal(attempts,3,'the terminal failure is not claimed again');assert.equal(record.attempt,3);
  record.nextAttemptAt=new Date(0).toISOString();
});

test('an expired lease is reclaimed with the next attempt and the same request id',async()=>{
  const store=new MemoryStore();store.seed({datasetId:'d'.repeat(64),slot:'2026-11-05T00:00:00.000Z',state:'running',attempt:1,maxAttempts:3,leaseOwner:'crashed',leaseExpiresAt:Date.now()-1000});
  const calls:{datasetId:string;slot:string;requestId:string}[]=[],worker=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:runner(calls),config:config({concurrency:1})});
  await worker.tick();
  const record=store.records.get(key('d'.repeat(64),'2026-11-05T00:00:00.000Z'))!;
  assert.equal(calls.length,1);assert.equal(calls[0]!.requestId,record.requestId,'lease recovery must reuse the deterministic request id');
  assert.equal(record.attempt,2);assert.equal(record.state,'succeeded');
});

test('an expired lease at the attempt limit is failed without executing again',async()=>{
  const store=new MemoryStore();store.seed({datasetId:'e'.repeat(64),slot:'2026-11-05T00:00:00.000Z',state:'running',attempt:3,maxAttempts:3,leaseOwner:'crashed',leaseExpiresAt:Date.now()-1000});
  const calls:{datasetId:string;slot:string;requestId:string}[]=[],worker=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:runner(calls),config:config({concurrency:1})});
  await worker.tick();
  const record=store.records.get(key('e'.repeat(64),'2026-11-05T00:00:00.000Z'))!;
  assert.equal(calls.length,0);assert.equal(record.state,'failed');assert.equal(record.errorCode,'SCHEDULE_LEASE_EXPIRED');
});

test('global concurrency is bounded and a dataset never runs two dispatches at once',async()=>{
  const store=new MemoryStore();
  store.seed({datasetId:'f'.repeat(64),slot:'2026-11-05T00:00:00.000Z',requestId:'44444444-4444-4444-8444-444444444444'});
  store.seed({datasetId:'f'.repeat(64),slot:'2026-11-05T00:05:00.000Z',requestId:'55555555-5555-4555-8555-555555555555'});
  store.seed({datasetId:'1'.repeat(64),slot:'2026-11-05T00:00:00.000Z',requestId:'99999999-9999-4999-8999-999999999999'});
  const started:{datasetId:string}[]=[];let active=0,maximum=0,release!:()=>void;
  const gate=new Promise<void>(done=>{release=done;});
  const blocking:SchedulerRunner={run:async item=>{started.push(item);active++;maximum=Math.max(maximum,active);await gate;active--;return {id:'66666666-6666-4666-8666-666666666666'};}};
  const worker=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:blocking,config:config({concurrency:2})});
  const ticking=worker.tick();
  for(let index=0;index<20&&started.length<2;index++)await new Promise(done=>setTimeout(done,5));
  assert.equal(started.length,2,'only the configured concurrency starts');
  assert.equal(maximum,2);
  assert.equal(new Set(started.map(item=>item.datasetId)).size,2,'one active dispatch per dataset');
  release();await ticking;
  assert.equal(store.records.get(key('f'.repeat(64),'2026-11-05T00:05:00.000Z'))!.state,'pending');
  const second=new SchedulerWorker({port:store,schedules:async()=>({items:[]}),runner:{run:async()=>({id:'77777777-7777-4777-8777-777777777777'})},config:config({concurrency:2})});
  await second.tick();
  assert.equal(store.records.get(key('f'.repeat(64),'2026-11-05T00:05:00.000Z'))!.state,'succeeded');
});

test('stopping the worker prevents new passes',async()=>{
  const store=new MemoryStore(),calls:{datasetId:string;slot:string;requestId:string}[]=[],worker=new SchedulerWorker({port:store,schedules:async()=>({items:[due('2'.repeat(64),'2026-11-05T00:00:00.000Z','88888888-8888-4888-8888-888888888888')]}),runner:runner(calls),config:config({concurrency:1})});
  await worker.stop();
  await worker.tick();
  assert.equal(calls.length,0);assert.equal(store.records.size,0);
});
