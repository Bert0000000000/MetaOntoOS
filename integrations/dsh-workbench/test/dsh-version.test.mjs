import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {compareDshVersions,createDshVersionChecker,createDshVersionHandler,createDshVersionStore,dshVersionChannel,parseDshVersion} from '../src/dsh-runtime-host.mjs';

const tags={latest:'0.2.0-rc.2',alpha:'0.2.1-alpha.5',next:'0.2.1-rc.2'};
const response=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
const receiver=()=>({writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=JSON.parse(body);}});

test('official dsh versions use semver prerelease ordering and channel selection',()=>{
  assert.ok(parseDshVersion('0.2.1-alpha.5'));
  assert.equal(parseDshVersion('not-a-version'),null);
  assert.ok(compareDshVersions('0.2.1-alpha.5','0.2.1-alpha.2')>0);
  assert.ok(compareDshVersions('0.2.1-alpha.5','0.2.1-rc.2')<0);
  assert.ok(compareDshVersions('0.2.1','0.2.1-rc.2')>0);
  assert.equal(dshVersionChannel('0.2.1-alpha.2'),'alpha');
  assert.equal(dshVersionChannel('0.2.1-rc.2'),'next');
  assert.equal(dshVersionChannel('0.2.0'),'latest');
});

test('version checker reports and persists the same-channel official update without mutating the runtime',async()=>{
  let calls=0,persisted=null;
  const store={load:async()=>persisted?structuredClone(persisted):null,save:async value=>{persisted=structuredClone(value);}};
  const checker=createDshVersionChecker({packageRoot:new URL('../',import.meta.url).pathname,currentVersion:'0.2.1-alpha.2',intervalMs:60000,now:()=>new Date('2026-10-17T00:00:00Z'),fetchImpl:async()=>{calls++;return response(tags);},loadPersisted:store.load,savePersisted:store.save});
  const initial=await checker.start();
  assert.equal(initial.current,'0.2.1-alpha.2');
  assert.equal(initial.autoCheck.enabled,false);
  assert.equal(initial.persistence,'pending');
  assert.equal(initial.updatedAt,null);
  const checked=await checker.status({refresh:true});
  assert.equal(calls,1);
  assert.equal(checked.status,'update-available');
  assert.equal(checked.updateAvailable,true);
  assert.equal(checked.persistence,'saved');
  assert.equal(checked.updatedAt,'2026-10-17T00:00:00.000Z');
  assert.deepEqual(checked.recommended,{tag:'alpha',version:'0.2.1-alpha.5'});
  assert.deepEqual(checked.official.map(item=>item.tag),['latest','next','alpha']);
  assert.match(checked.message,/0\.2\.1-alpha\.5/);
  assert.equal(persisted.current,'0.2.1-alpha.2');assert.deepEqual(persisted.recommended,{tag:'alpha',version:'0.2.1-alpha.5'});
  const enabled=await checker.setAutoCheck(true);
  assert.equal(enabled.autoCheck.enabled,true);
  assert.equal(enabled.persistence,'saved');
  assert.equal(persisted.autoCheck.enabled,true);
  checker.stop();
  const restarted=createDshVersionChecker({packageRoot:new URL('../',import.meta.url).pathname,currentVersion:'0.2.1-alpha.2',intervalMs:60000,fetchImpl:async()=>response(tags),loadPersisted:store.load,savePersisted:store.save});
  const recovered=await restarted.start();
  assert.equal(recovered.autoCheck.enabled,true);
  assert.equal(recovered.persistence,'saved');
  assert.equal(recovered.status,'update-available');
  assert.deepEqual(recovered.recommended,{tag:'alpha',version:'0.2.1-alpha.5'});
  restarted.stop();
});

test('version checker fails closed and keeps the current version when the registry is unavailable',async()=>{
  let persisted=null;
  const checker=createDshVersionChecker({packageRoot:new URL('../',import.meta.url).pathname,currentVersion:'0.2.1-alpha.2',fetchImpl:async()=>{throw new Error('private network detail');},loadPersisted:async()=>persisted,savePersisted:async value=>{persisted=structuredClone(value);}});
  await checker.start();
  const checked=await checker.status({refresh:true});
  assert.equal(checked.status,'error');
  assert.equal(checked.current,'0.2.1-alpha.2');
  assert.deepEqual(checked.official,[]);
  assert.equal(checked.persistence,'saved');
  assert.equal(persisted.status,'error');
  assert.equal(JSON.stringify(checked).includes('private network detail'),false);
  checker.stop();
});

test('failed persistence keeps the live result but cannot claim a saved auto-check setting',async()=>{
  const checker=createDshVersionChecker({packageRoot:new URL('../',import.meta.url).pathname,currentVersion:'0.2.1-alpha.2',fetchImpl:async()=>response(tags),loadPersisted:async()=>null,savePersisted:async()=>{throw new Error('storage unavailable');}});
  await checker.start();
  const checked=await checker.status({refresh:true});
  assert.equal(checked.status,'update-available');
  assert.equal(checked.persistence,'failed');
  assert.equal(checked.updatedAt,null);
  await assert.rejects(checker.setAutoCheck(true),/未能保存/);
  assert.equal((await checker.status()).autoCheck.enabled,false);
  checker.stop();
});

test('host version store uses only the private internal route and propagates failures',async()=>{
  const calls=[],record={current:'0.2.1-alpha.2',updatedAt:'2026-10-17T00:00:00.000Z'};
  const store=createDshVersionStore({origin:'http://127.0.0.1:3104',token:'host-token'},{origin:'http://127.0.0.1:3103',fetchImpl:async(url,options)=>{calls.push({url,options});return options.method==='GET'?response(null):response(JSON.parse(options.body));}});
  assert.equal(await store.load(),null);
  await store.save(record);
  assert.deepEqual(calls.map(call=>call.url),['http://127.0.0.1:3104/api/internal/dsh/version','http://127.0.0.1:3104/api/internal/dsh/version']);
  assert.equal(calls[0].options.headers.Authorization,'Bearer host-token');
  assert.equal(calls[0].options.headers.Origin,'http://127.0.0.1:3103');
  assert.equal(calls[1].options.method,'POST');assert.deepEqual(JSON.parse(calls[1].options.body),record);
  const unavailable=createDshVersionStore({origin:'http://127.0.0.1:3104',token:'host-token'},{fetchImpl:async()=>new Response('<html>',{status:200,headers:{'Content-Type':'text/html'}})});
  await assert.rejects(unavailable.load(),/persistence/);
  assert.equal(createDshVersionStore(null),undefined);
});

test('version route requires host admission, same origin and admin writes',async()=>{
  const reads=[],writes=[];
  const handler=createDshVersionHandler({
    authorize:req=>req.headers.authorization==='fixture'?undefined:401,
    origin:'http://127.0.0.1:3103',
    administration:true,
    read:async options=>{reads.push(options);return {current:'0.2.1-alpha.2',autoCheck:{enabled:false,intervalMinutes:360,nextCheckAt:null}};},
    update:async input=>{writes.push(input);return {current:'0.2.1-alpha.2',autoCheck:{enabled:input.autoCheck,intervalMinutes:360,nextCheckAt:null}};},
  });
  for(const [method,url,origin,auth,expected] of [
    ['GET','/metaontoos-platform/dsh-version',undefined,undefined,401],
    ['GET','/metaontoos-platform/dsh-runtime','http://127.0.0.1:3103','fixture',404],
    ['GET','/metaontoos-platform/dsh-version','https://outside.invalid','fixture',403],
    ['GET','/metaontoos-platform/dsh-version?check=2','http://127.0.0.1:3103','fixture',400],
    ['GET','/metaontoos-platform/dsh-version?check=1','http://127.0.0.1:3103','fixture',200],
    ['PUT','/metaontoos-platform/dsh-version','http://127.0.0.1:3103','fixture',405],
  ]){
    const res=receiver();await handler({method,url,headers:{origin,authorization:auth}},res);assert.equal(res.status,expected);
  }
  assert.deepEqual(reads,[{refresh:true}]);
  const body=Object.assign(Readable.from([Buffer.from(JSON.stringify({autoCheck:true}))]),{method:'POST',url:'/metaontoos-platform/dsh-version',headers:{origin:'http://127.0.0.1:3103',authorization:'fixture','content-type':'application/json','content-length':String(Buffer.byteLength(JSON.stringify({autoCheck:true})))}});
  const res=receiver();await handler(body,res);
  assert.equal(res.status,200);assert.deepEqual(writes,[{autoCheck:true}]);
  const denied=receiver();const deniedHandler=createDshVersionHandler({authorize:()=>undefined,origin:'http://127.0.0.1:3103',administration:false,read:async()=>({}),update:async()=>({})});
  await deniedHandler({method:'POST',url:'/metaontoos-platform/dsh-version',headers:{origin:'http://127.0.0.1:3103','content-type':'application/json'}},denied);
  assert.equal(denied.status,403);
});
