import test from 'node:test';
import assert from 'node:assert/strict';
import {Context} from '@deepseek-ai/cordis';
import {CredentialProvider} from '@deepseek-ai/dsh-credentials';
import PersonalCredentials from '../personal-runtime/credentials.mjs';

function fixture() {
  const records = new Map(), refs = new Map(), events = [], calls = [];
  let version = 0, failWrite = false;
  const ctx = new Context();
  ctx.on('credentials/reference-updated', key => events.push(['ref',key]));
  ctx.on('credentials/record-updated', key => events.push(['record',key]));
  const fetch = async (url, init) => {
    assert.equal(url, 'http://broker.test/private/credentials');
    assert.equal(init.headers.Authorization, 'Bearer own-capability');
    const input = JSON.parse(init.body); calls.push(input);
    const {operation,key,value,expectedVersion} = input;
    if (failWrite && ['set','unset','set-record','delete-record'].includes(operation)) return new Response('secret denied', {status:409});
    let result = null;
    if(operation==='resolve') result=refs.get(key)??null;
    if(operation==='describe') result={configured:refs.has(key),writable:true};
    if(operation==='set') refs.set(key,value);
    if(operation==='unset') refs.delete(key);
    if(operation==='get-record') result={record:records.get(key)??null,version:String(version)};
    if(operation==='describe-record') result={configured:records.has(key),writable:true};
    if(operation==='list-records') result=[...records].map(([key,value])=>({key,kind:value.kind}));
    if(operation==='set-record'||operation==='delete-record') {
      assert.equal(expectedVersion,String(version)); version++;
      if(operation==='set-record') records.set(key,value); else records.delete(key);
    }
    return Response.json(result);
  };
  const provider = new PersonalCredentials(ctx,{brokerOrigin:'http://broker.test/private',capability:'own-capability',fetch});
  return {provider,records,refs,events,calls,set failWrite(value){failWrite=value;}};
}
test('official provider resolves only scoped broker values and emits after durable writes',async()=>{
  const f=fixture(); assert.ok(f.provider instanceof CredentialProvider);
  process.env.PERSONAL_FIXTURE_KEY='host-must-not-resolve';
  try {
    assert.equal(await f.provider.resolve('PERSONAL_FIXTURE_KEY'),undefined);
    await f.provider.set('PERSONAL_FIXTURE_KEY','personal');
    assert.deepEqual(await f.provider.resolve('PERSONAL_FIXTURE_KEY'),{value:'personal',source:'personal-runtime'});
    assert.deepEqual(f.events,[['ref','PERSONAL_FIXTURE_KEY']]);
    f.failWrite=true;
    await assert.rejects(f.provider.unset('PERSONAL_FIXTURE_KEY'),error=>error.message==='Personal credential operation failed.'&&!error.message.includes('secret'));
    assert.equal(f.events.length,1);
  } finally {delete process.env.PERSONAL_FIXTURE_KEY;}
});
test('record callback remains exclusive through asynchronous refresh and undefined leaves unchanged',async()=>{
  const f=fixture(); let release, entered; const held=new Promise(r=>release=r), firstEntered=new Promise(r=>entered=r);
  const one=f.provider.modifyRecord('llm-pi-ai/route',async()=>{entered();await held;return {kind:'grant',payload:{n:1}};});
  await firstEntered;
  const two=f.provider.modifyRecord('llm-pi-ai/route',async current=>({kind:'grant',payload:{n:current.payload.n+1}}));
  await new Promise(r=>setImmediate(r)); assert.equal(f.calls.filter(c=>c.operation==='get-record').length,1);
  release(); await Promise.all([one,two]);
  assert.deepEqual(await f.provider.readRecord('llm-pi-ai/route'),{kind:'grant',payload:{n:2}});
  const before=f.events.length;
  assert.deepEqual(await f.provider.modifyRecord('llm-pi-ai/route',async()=>undefined),{kind:'grant',payload:{n:2}});
  assert.equal(f.events.length,before);
});
test('CAS failure never retries a rotating callback and queue recovers',async()=>{
  const f=fixture();f.failWrite=true;let callbacks=0;
  await assert.rejects(f.provider.modifyRecord('client-connection/browser-session',async()=>{callbacks++;return {kind:'grant',payload:{token:'fixture'}};}),/Personal credential operation failed/);
  assert.equal(callbacks,1);assert.equal(f.events.length,0);
  f.failWrite=false; await f.provider.modifyRecord('client-connection/browser-session',async()=>({kind:'grant',payload:{token:'new'}}));
  assert.equal(f.events.length,1);await f.provider.deleteRecord('client-connection/browser-session');
  assert.equal(await f.provider.readRecord('client-connection/browser-session'),undefined);
});
