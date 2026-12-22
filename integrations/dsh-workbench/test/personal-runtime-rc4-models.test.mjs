import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
import {permitNativeRpc} from '../src/personal-runtime-policy.mjs';
import {requestPersonalModelCatalog} from '../src/personal-runtime-model-catalog.mjs';
const {WebSocket,WebSocketServer}=createRequire(new URL('../.local/package.json',import.meta.url))('ws');
const {createPersonalGateway}=await import('../src/personal-runtime-gateway.mjs');

// DSH 0.3.0-rc.4 replaces session/modelCatalog and
// session/initializeDefaultModel with the settings controller's no-argument
// models/* operations. The compatibility layer must serve rc.4 without
// dropping 0.2.3-alpha.2 support or widening the gateway beyond those two reads.

test('client model catalog prefers rc.4 remote.models.catalog and keeps the pinned runtime fallback',async()=>{
 const calls=[];
 const rc4Catalog={default:{provider:'owner-provider',model:'owner-model'},routableProviders:['owner-provider'],groups:[{id:'owner-provider',name:'Owner',models:[{id:'owner-model',name:'Owner Model'}]}],failures:[]};
 const models={async catalog(){calls.push(['models.catalog',this]);return {ok:true,value:rc4Catalog};}};
 const session={async modelCatalog(){calls.push(['session.modelCatalog',this]);return {ok:true,value:{...rc4Catalog,legacy:true}};}};
 assert.deepEqual(await requestPersonalModelCatalog({models,session}),{ok:true,value:rc4Catalog});
 assert.equal(calls.length,1);assert.equal(calls[0][0],'models.catalog');assert.equal(calls[0][1],models);
 calls.length=0;
 const legacyResult=await requestPersonalModelCatalog({session});
 assert.equal(legacyResult.ok,true);assert.equal(legacyResult.value.legacy,true);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'session.modelCatalog');assert.equal(calls[0][1],session);
 calls.length=0;
 const unavailable={async catalog(){calls.push('unavailable');return {ok:false};}};
 assert.deepEqual(await requestPersonalModelCatalog({models:unavailable}),{ok:false});
 assert.deepEqual(calls,['unavailable'],'a present rc.4 catalog must not be bypassed by the legacy path');
 assert.throws(()=>requestPersonalModelCatalog({}),/未提供模型目录接口/);
 assert.throws(()=>requestPersonalModelCatalog(undefined),/未提供模型目录接口/);
});

test('client model catalog resolves rc.4 remote.models through ctx.get without reading a guarded property',async()=>{
 const calls=[];
 const models={async catalog(){calls.push(['models.catalog',this]);return {ok:true,value:{default:{provider:'owner-provider',model:'owner-model'}}};}};
 const legacySession={async modelCatalog(){calls.push(['session.modelCatalog',this]);return {ok:true,value:{legacy:true}};}};
 // Cordis rejects ctx.remote.models unless remote.models appears in the
 // plugin's static inject list. Old runtimes lack that namespace, so reading it
 // as a property breaks rc.4 while declaring it unconditionally would leave
 // the pinned runtime pending forever.
 const guardedRemote=new Proxy({session:legacySession},{get(target,key){if(key==='models')throw new Error('cannot get property "remote.models" without inject');return target[key];}});
 assert.deepEqual(await requestPersonalModelCatalog(guardedRemote,name=>{assert.equal(name,'remote.models');return models;}),{ok:true,value:{default:{provider:'owner-provider',model:'owner-model'}}});
 assert.equal(calls.length,1);assert.equal(calls[0][0],'models.catalog');assert.equal(calls[0][1],models);
 const legacyRemote={session:legacySession};
 assert.deepEqual(await requestPersonalModelCatalog(legacyRemote,name=>{assert.equal(name,'remote.models');return undefined;}),{ok:true,value:{legacy:true}});
 assert.equal(calls.at(-1)[0],'session.modelCatalog');assert.equal(calls.at(-1)[1],legacySession);
});

test('production client wires employee models through the version-compatible transport',async()=>{
 const source=await readFile(new URL('../src/client.tsx',import.meta.url),'utf8');
 assert.match(source,/catalog:\(\)=>requestPersonalModelCatalog\(ctx\.remote,name=>ctx\.get\(name\)\)/);
 assert.doesNotMatch(source,/ctx\.remote\.session\.modelCatalog\(\)/);
});

test('rc.4 model operations are forwarded only as exact owner no-argument calls',()=>{
 for(const owner of [{administration:true},{administration:false},undefined]){
  for(const endpoint of ['models/catalog','models/initializeDefaultModel'])assert.equal(permitNativeRpc(endpoint,{args:{}},owner),true,endpoint);
 }
 for(const endpoint of ['models/catalog','models/initializeDefaultModel']){
  for(const malformed of [{args:{provider:'other'}},{args:[]},{args:null},{},null,{args:{},extra:true}])assert.equal(permitNativeRpc(endpoint,malformed,{}),false,`${endpoint} ${JSON.stringify(malformed)}`);
  for(const forbidden of ['models/set','models/delete','models/configure','models/discover','models/initializeDefaultModelNow'])assert.equal(permitNativeRpc(forbidden,{args:{}},{administration:true}),false,forbidden);
 }
 // Existing runtimes retain their original two owner operations.
 for(const legacy of ['session/modelCatalog','session/initializeDefaultModel'])assert.equal(permitNativeRpc(legacy,{args:{}},{}),true,legacy);
});

async function nativeFixture(t){
 const website=await mkdtemp(join(tmpdir(),'personal-rc4-models-'));await writeFile(join(website,'index.html'),'<h1>Public</h1>');
 const hits=[];
 const native=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;hits.push({url:req.url,method:req.method,raw});res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
 const nativeWss=new WebSocketServer({server:native});
 await new Promise(r=>native.listen(0,'127.0.0.1',r));
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const verify=async cookie=>{if(cookie!=='metaontoos_session=a')throw Object.assign(new Error('denied'),{status:401});return {user:{id:'a',principalId:'a',email:'a@example.test',label:'a'},capabilities:{dshAdmin:false},expiresAt:new Date(Date.now()+60000).toISOString()};};
 const config={origin:'http://127.0.0.1:9',token:'private-transport',authMode:'account'};
 const broker=createRuntimeBroker({config,origin,workspaceId:'workspace',verify});
 const runtime={id:'a',origin:'http://127.0.0.1:'+native.address().port,authority:'127.0.0.1:'+native.address().port,cookie:'dsh-auth-private=a'};
 const pool={ensure:async()=>runtime,stop:async()=>{},invalidate:()=>{},close:async()=>{}};
 const gateway=await createPersonalGateway({config,origin,workspaceId:'workspace',websiteRoot:website,pool,broker,recheckMs:0,inferenceToken:'private-inference-service'});
 server.on('request',gateway.handler);server.on('upgrade',gateway.upgrade);
 t.after(async()=>{
  await gateway.close();await broker.close();
  for(const ws of nativeWss.clients)ws.terminate();await new Promise(r=>nativeWss.close(r));
  for(const item of [server,native]){item.closeAllConnections();await new Promise(r=>item.close(r));}
  await rm(website,{recursive:true,force:true});
 });
 return {origin,hits};
}

test('rc.4 catalog and default-model RPCs reach the native runtime while unknown model mutations stay forbidden',async t=>{
 const {origin,hits}=await nativeFixture(t);
 const call=(endpoint,payload={args:{}})=>fetch(origin+'/api/'+endpoint,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:origin,'X-MetaOntoOS-Account-Match':'a','Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:'rc4-model-'+endpoint,method:endpoint,payload})});
 for(const endpoint of ['models/catalog','models/initializeDefaultModel']){
  const before=hits.length;
  const response=await call(endpoint);
  assert.equal(response.status,200,endpoint);
  assert.equal(hits.length,before+1,endpoint);
  assert.equal(hits.at(-1).url,'/api/'+endpoint);
  assert.deepEqual(JSON.parse(hits.at(-1).raw),{type:'client-request',rpcId:'rc4-model-'+endpoint,method:endpoint,payload:{args:{}}});
 }
 const legacyBefore=hits.length;
 assert.equal((await call('session/modelCatalog')).status,200,'pinned runtime keeps its original catalog RPC');
 assert.equal(hits.length,legacyBefore+1);
 for(const [endpoint,payload] of [['models/set',{args:{provider:'x'}}],['models/delete',{args:{}}],['models/catalog',{args:{provider:'forged'}}]]){
  const before=hits.length;
  const response=await call(endpoint,payload);
  assert.equal(response.status,403,endpoint);
  assert.equal((await response.json()).code,'NATIVE_METHOD_FORBIDDEN',endpoint);
  assert.equal(hits.length,before,endpoint+' must not reach native');
 }
});
