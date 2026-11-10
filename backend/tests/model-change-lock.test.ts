import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import {MODEL_CHANGE_LOCK_TIMEOUT,PostgresModelChangeLock,modelChangeLockKey,type ModelChangeLockClient,type ModelChangeLockConnection} from '../src/ontology-kernel/model-change-lock.ts';

/**
 * Slice 3A: unit evidence for the PostgreSQL advisory-lock adapter. No database is touched; the
 * fake client below implements only the structural surface the adapter uses. The real
 * multi-process behaviour is covered by the isolated Neo4j + disposable PostgreSQL E2E.
 */
type Connection=ModelChangeLockConnection;

function fakeConnection(events:string[],answers:{locked?:boolean[]}={}){
  const query=async (strings:TemplateStringsArray,..._values:unknown[])=>{
    const text=strings.join('?');
    if(text.includes('pg_try_advisory_lock')){events.push('try');return [{locked:answers.locked?.shift()??true}];}
    if(text.includes('pg_advisory_unlock')){events.push('unlock');return [{unlocked:true}];}
    throw new Error(`unexpected query: ${text}`);
  };
  return Object.assign(query,{release:()=>{events.push('release');}}) satisfies Connection;
}

function fakeClient(events:string[],reserve:()=>Promise<Connection>):ModelChangeLockClient{
  return {reserve,end:async()=>{events.push('end');}};
}

test('the advisory lock key is stable, distinct and int4-sized',()=>{
  const first=modelChangeLockKey('workspace-a','workspace-a'),second=modelChangeLockKey('workspace-a','workspace-a');
  assert.deepEqual(first,second);
  assert.notDeepEqual(modelChangeLockKey('workspace-a','workspace-b'),first);
  assert.notDeepEqual(modelChangeLockKey('workspace-b','workspace-b'),first);
  for(const value of first){assert.ok(Number.isInteger(value)&&value>=-2_147_483_648&&value<=2_147_483_647);}
});

test('run holds the lock for the callback and always unlocks and releases',async()=>{
  const events:string[]=[],connection=fakeConnection(events);
  const lock=new PostgresModelChangeLock({databaseUrl:'postgres://unused'},{client:fakeClient(events,async()=>connection),timeoutMs:500,retryMs:5});
  const result=await lock.run({workspaceId:'w',modelId:'w'},async()=>{events.push('callback');return 7;});
  assert.equal(result,7);
  assert.deepEqual(events,['try','callback','unlock','release']);
});

test('a callback failure still unlocks and releases',async()=>{
  const events:string[]=[],connection=fakeConnection(events);
  const lock=new PostgresModelChangeLock({databaseUrl:'postgres://unused'},{client:fakeClient(events,async()=>connection),timeoutMs:500,retryMs:5});
  await assert.rejects(lock.run({workspaceId:'w',modelId:'w'},async()=>{throw new Error('planning failed');}),/planning failed/);
  assert.deepEqual(events,['try','unlock','release']);
});

test('a contended lock is polled and acquired before the deadline',async()=>{
  const events:string[]=[],connection=fakeConnection(events,{locked:[false,false,true]});
  const lock=new PostgresModelChangeLock({databaseUrl:'postgres://unused'},{client:fakeClient(events,async()=>connection),timeoutMs:1_000,retryMs:5});
  await lock.run({workspaceId:'w',modelId:'w'},async()=>{events.push('callback');});
  assert.deepEqual(events,['try','try','try','callback','unlock','release']);
});

test('a lock that is never granted fails with a bounded, explicit timeout and releases the session',async()=>{
  const events:string[]=[],connection=fakeConnection(events,{locked:[false,false,false,false,false,false,false,false,false,false]});
  const lock=new PostgresModelChangeLock({databaseUrl:'postgres://unused'},{client:fakeClient(events,async()=>connection),timeoutMs:40,retryMs:5});
  let ran=false;
  await assert.rejects(lock.run({workspaceId:'w',modelId:'w'},async()=>{ran=true;}),error=>{
    assert.ok(error instanceof KernelError);
    assert.equal(error.code,MODEL_CHANGE_LOCK_TIMEOUT);
    return true;
  });
  assert.equal(ran,false,'the callback never runs without the lock');
  assert.ok(events.filter(event=>event==='try').length>=2,'the adapter polls instead of blocking forever');
  assert.equal(events.includes('release'),true,'the reserved session is returned to the pool');
});

test('a pool reservation that misses the deadline times out and releases a late connection',async()=>{
  const events:string[]=[];let resolveLate!:()=>void;const late=fakeConnection(events);
  const pending=new Promise<Connection>(resolve=>{resolveLate=()=>resolve(late);});
  const lock=new PostgresModelChangeLock({databaseUrl:'postgres://unused'},{client:fakeClient(events,()=>pending),timeoutMs:30,retryMs:5});
  await assert.rejects(lock.run({workspaceId:'w',modelId:'w'},async()=>{}),{code:MODEL_CHANGE_LOCK_TIMEOUT});
  resolveLate();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(events,['release'],'the late reservation is not leaked');
});
