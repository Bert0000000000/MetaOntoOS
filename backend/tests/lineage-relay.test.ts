import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {eventRelayDefaults,resolveEventRelayConfig,type EventRelayConfig} from '../src/config.ts';
import {EventRelay,type EventRelayPort} from '../src/data/event-relay.ts';
import type {EventOutboxClaim} from '../src/data/event-store.ts';
import type {EventSink} from '../src/data/event-sink.ts';

interface MemoryRecord extends EventOutboxClaim {status:'pending'|'delivered'|'failed';availableAt:number;leaseUntil:number|null;lastError:string|null;deliveries:string[]}
const config=(value:Partial<EventRelayConfig>={}):EventRelayConfig=>({...eventRelayDefaults,enabled:true,maxAttempts:3,backoffMs:1000,concurrency:2,...value});
class MemoryPort implements EventRelayPort {
  readonly records=new Map<string,MemoryRecord>();
  seed(value:Partial<MemoryRecord>&Pick<MemoryRecord,'id'>):MemoryRecord{
    const record:MemoryRecord={eventType:'COMPLETE',aggregateKind:'run',aggregateId:'run-1',payload:{eventType:'COMPLETE'},attempt:0,replays:0,status:'pending',availableAt:0,leaseUntil:null,lastError:null,deliveries:[],...value};
    this.records.set(record.id,record);return record;
  }
  async claim(_owner:string,leaseMs:number,maxAttempts:number):Promise<EventOutboxClaim|null>{
    const now=Date.now();
    for(const record of [...this.records.values()].sort((left,right)=>left.availableAt-right.availableAt||left.id.localeCompare(right.id))){
      if(record.status!=='pending'||record.attempt>=maxAttempts*(record.replays+1)||record.availableAt>now||record.leaseUntil!==null&&record.leaseUntil>now)continue;
      record.attempt++;record.leaseUntil=now+leaseMs;
      return {id:record.id,eventType:record.eventType,aggregateKind:record.aggregateKind,aggregateId:record.aggregateId,payload:record.payload,attempt:record.attempt,replays:record.replays};
    }
    return null;
  }
  async delivered(claim:EventOutboxClaim):Promise<void>{
    const record=this.records.get(claim.id)!;record.status='delivered';record.leaseUntil=null;record.deliveries.push('delivered');
  }
  async failed(claim:EventOutboxClaim,_owner:string,errorCode:string,retryDelayMs:number,maxAttempts:number):Promise<void>{
    const record=this.records.get(claim.id)!;record.lastError=errorCode;record.deliveries.push('failed');
    if(claim.attempt>=maxAttempts*(claim.replays+1))record.status='failed';
    else{record.status='pending';record.availableAt=Date.now()+retryDelayMs;}
    record.leaseUntil=null;
  }
}
const sink=(calls:string[],behavior:()=>Promise<void>=async()=>{}):EventSink=>({deliver:async event=>{calls.push(event.id);await behavior();}});

test('the relay is disabled by default, every bound is enforced and the sink must be a controlled URL',()=>{
  assert.equal(resolveEventRelayConfig().enabled,false);
  assert.deepEqual(resolveEventRelayConfig({enabled:true,concurrency:1}),{...eventRelayDefaults,enabled:true,concurrency:1});
  for(const value of [{enabled:'yes'},{intervalMs:999},{concurrency:9},{maxAttempts:0},{backoffMs:0},{unknown:1},{sinkUrl:'http://sink.example.test/events'},{sinkUrl:'https://user:pass@sink.example.test/events'},{sinkUrl:'https://sink.example.test/events?x=1'}])assert.throws(()=>resolveEventRelayConfig(value as never),/event relay configuration invalid/);
  assert.equal(resolveEventRelayConfig({sinkUrl:'http://127.0.0.1:4567/events'}).sinkUrl,'http://127.0.0.1:4567/events');
  assert.equal(resolveEventRelayConfig({sinkUrl:'https://sink.example.test/events'}).sinkUrl,'https://sink.example.test/events');
});

test('a pending event is delivered once with its stable idempotency key and marked delivered',async()=>{
  const port=new MemoryPort(),calls:string[]=[],record=port.seed({id:'11111111-1111-4111-8111-111111111111'});
  const relay=new EventRelay({port,config:config({concurrency:1}),sink:sink(calls)});
  await relay.tick();
  assert.deepEqual(calls,[record.id]);assert.equal(record.status,'delivered');assert.equal(record.attempt,1);assert.deepEqual(record.deliveries,['delivered']);
  await relay.tick();
  assert.deepEqual(calls,[record.id],'a delivered event is never claimed again');
});

test('without a configured sink the relay is an explicit internal bus that only marks delivered',async()=>{
  const port=new MemoryPort(),record=port.seed({id:'22222222-2222-4222-8222-222222222222'});
  const relay=new EventRelay({port,config:config({concurrency:1})});
  assert.equal(relay.state.internalOnly,true);
  await relay.tick();
  assert.equal(record.status,'delivered');assert.equal(record.attempt,1);
});

test('a sink failure consumes attempts with exponential backoff and becomes terminal at the limit',async()=>{
  const port=new MemoryPort(),calls:string[]=[],record=port.seed({id:'33333333-3333-4333-8333-333333333333'});
  const relay=new EventRelay({port,config:config({concurrency:1,maxAttempts:3,backoffMs:1000}),sink:sink(calls,async()=>{throw new DomainError('sink down',502,'EVENT_SINK_STATUS');})});
  await relay.tick();
  assert.equal(record.status,'pending');assert.equal(record.attempt,1);assert.equal(record.lastError,'EVENT_SINK_STATUS');assert.ok(record.availableAt-Date.now()>500);
  await relay.tick();assert.equal(record.attempt,1,'a backed-off event is not claimed early');
  record.availableAt=0;await relay.tick();
  assert.equal(record.attempt,2);assert.ok(record.availableAt-Date.now()>1500,'backoff doubles');
  record.availableAt=0;await relay.tick();
  assert.equal(record.attempt,3);assert.equal(record.status,'failed');assert.equal(calls.length,3);
  record.availableAt=0;await relay.tick();
  assert.equal(record.attempt,3,'a terminal failure is not claimed again');assert.equal(calls.length,3);
});

test('a failed event retries with the same idempotency key, so the sink can deduplicate',async()=>{
  const port=new MemoryPort(),calls:string[]=[];let succeed=false;
  const record=port.seed({id:'44444444-4444-4444-8444-444444444444'});
  const relay=new EventRelay({port,config:config({concurrency:1,maxAttempts:2,backoffMs:1000}),sink:sink(calls,async()=>{if(!succeed)throw new Error('not ready');})});
  await relay.tick();record.availableAt=0;succeed=true;await relay.tick();
  assert.deepEqual(calls,[record.id,record.id]);assert.equal(new Set(calls).size,1);assert.equal(record.status,'delivered');assert.equal(record.attempt,2);
});

test('concurrency is bounded and two concurrent relays never claim the same event',async()=>{
  const port=new MemoryPort();
  port.seed({id:'55555555-5555-4555-8555-555555555551'});port.seed({id:'55555555-5555-4555-8555-555555555552'});
  const started:string[]=[];let active=0,maximum=0,release!:()=>void;const gate=new Promise<void>(done=>{release=done;});
  const blocking:EventSink={deliver:async event=>{started.push(event.id);active++;maximum=Math.max(maximum,active);await gate;active--;}};
  const first=new EventRelay({port,config:config({concurrency:2}),sink:blocking}),second=new EventRelay({port,config:config({concurrency:2}),sink:blocking});
  const ticking=first.tick();
  for(let index=0;index<20&&started.length<2;index++)await new Promise(done=>setTimeout(done,5));
  assert.equal(started.length,2,'only the configured concurrency starts');
  assert.equal(maximum,2);
  await second.tick();
  assert.equal(started.length,2,'the in-flight leases are not claimed twice');
  release();await ticking;
});

test('stopping the relay prevents new passes',async()=>{
  const port=new MemoryPort(),calls:string[]=[];port.seed({id:'66666666-6666-4666-8666-666666666666'});
  const relay=new EventRelay({port,config:config({concurrency:1}),sink:sink(calls)});
  await relay.stop();await relay.tick();
  assert.equal(calls.length,0);assert.equal([...port.records.values()][0]!.status,'pending');
});
