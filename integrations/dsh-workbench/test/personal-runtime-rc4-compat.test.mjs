import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
import {permitNativeRpc,permitNativeStream,nativeStreams} from '../src/personal-runtime-policy.mjs';
const {WebSocket,WebSocketServer}=createRequire(new URL('../.local/package.json',import.meta.url))('ws');
const {createPersonalGateway}=await import('../src/personal-runtime-gateway.mjs');

// Regression for the DSH 0.3.0-rc.4 workbench boot. The upgraded official web
// shell opens two credential-free read streams and reads pending pairing codes
// when the remote-connection settings pane mounts. Keep the rest of remote
// login and connector authorization mutations closed.
async function nativeFixture(t){
 const website=await mkdtemp(join(tmpdir(),'personal-rc4-'));await writeFile(join(website,'index.html'),'<h1>Public</h1>');
 const hits=[],streams=[];
 const native=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;hits.push({url:req.url,method:req.method,raw,headers:req.headers});res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
 const nativeWss=new WebSocketServer({server:native});
 await new Promise(r=>native.listen(0,'127.0.0.1',r));
 nativeWss.on('connection',ws=>{ws.on('message',raw=>{const frame=JSON.parse(raw.toString());streams.push(frame);if(frame.type==='open')ws.send(JSON.stringify({type:'item',streamId:frame.streamId,value:{endpoint:frame.endpoint}}));});});
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const verify=async cookie=>{if(cookie!=='metaontoos_session=a')throw Object.assign(new Error('denied'),{status:401});return {user:{id:'a',principalId:'a',email:'a@example.test',label:'a'},capabilities:{dshAdmin:true},expiresAt:new Date(Date.now()+60000).toISOString()};};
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
 return {origin,hits,streams};
}

test('rc.4 remoteAccess/follow and connectorAccounts/watch are forwarded without retiring the shared mux',async t=>{
 const {origin,streams}=await nativeFixture(t);
 const ws=await new Promise((resolve,reject)=>{const socket=new WebSocket(origin.replace('http:','ws:')+'/api/remote.mux?accountMatch=a',{headers:{Cookie:'metaontoos_session=a',Origin:origin}});socket.once('open',()=>resolve(socket));socket.once('error',reject);});
 t.after(()=>ws.terminate());
 const next=()=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('timed out waiting for mux reply')),2000);ws.once('message',data=>{clearTimeout(timer);resolve(JSON.parse(data.toString()));});});
 for(const [streamId,endpoint] of [['rc4-remote-access','remoteAccess/follow'],['rc4-connector-accounts','connectorAccounts/watch']]){
  const reply=next();
  ws.send(JSON.stringify({type:'open',streamId,endpoint,payload:{args:{}}}));
  assert.deepEqual(await reply,{type:'item',streamId,value:{endpoint}});
  assert.equal(ws.readyState,WebSocket.OPEN,endpoint);
  assert.deepEqual(streams.find(frame=>frame.type==='open'&&frame.streamId===streamId),{type:'open',streamId,endpoint,payload:{args:{}}});
 }
 // The same mux must still reject an unapproved stream and remain usable.
 const rejected=next();
 ws.send(JSON.stringify({type:'open',streamId:'rc4-connector-start',endpoint:'connectorAccounts/start',payload:{args:{key:'forged'}}}));
 const failure=await rejected;
 assert.equal(failure.type,'error');assert.equal(failure.error.code,'NATIVE_STREAM_FORBIDDEN');
 assert.equal(ws.readyState,WebSocket.OPEN);
 const stillUsable=next();
 ws.send(JSON.stringify({type:'open',streamId:'rc4-workspace',endpoint:'workspace/follow',payload:{args:{}}}));
 assert.deepEqual(await stillUsable,{type:'item',streamId:'rc4-workspace',value:{endpoint:'workspace/follow'}});
 assert.equal(streams.some(frame=>frame.streamId==='rc4-connector-start'),false);
});

test('rc.4 pairingRequests forwards only the official owner read and keeps remote login and connector writes denied',async t=>{
 const {origin,hits}=await nativeFixture(t);
 const before=hits.length;
 const call=(endpoint,args={})=>fetch(origin+'/api/'+endpoint,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:origin,'X-MetaOntoOS-Account-Match':'a','Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:'rc4-'+endpoint,method:endpoint,payload:{args}})});
 const pairing=await call('remoteConnection/pairingRequests');
 assert.equal(pairing.status,200);
 assert.equal(hits.length,before+1);
 assert.equal(hits.at(-1).url,'/api/remoteConnection/pairingRequests');
 assert.deepEqual(JSON.parse(hits.at(-1).raw),{type:'client-request',rpcId:'rc4-remoteConnection/pairingRequests',method:'remoteConnection/pairingRequests',payload:{args:{}}});
 assert.equal((await call('remoteConnection/pairingRequests',{id:'forged'})).status,403);
 assert.equal((await call('remoteConnection/pairingRequests',{session:'someone-else'})).status,403);
 assert.equal(hits.length,before+1);
 for(const [endpoint,args] of [
  ['remoteConnection/loginUrl',{}],
  ['remoteConnection/create',{}],
  ['remoteConnection/cancel',{id:'any'}],
  ['remoteConnection/decidePairing',{id:'any',decision:'approve'}],
  ['connectorAccounts/start',{key:'any'}],
  ['connectorAccounts/cancel',{key:'any',id:'any'}],
 ]){
  const response=await call(endpoint,args);
  assert.equal(response.status,403,endpoint);
  assert.equal((await response.json()).code,'NATIVE_METHOD_FORBIDDEN',endpoint);
 }
 assert.equal(hits.length,before+1,'sensitive calls never reach the native runtime');
});

test('rc.4 compatibility registry stays narrow for non-administrators and malformed pairing payloads',()=>{
 const owner={administration:true};
 assert.equal(nativeStreams.has('remoteAccess/follow'),true);
 assert.equal(nativeStreams.has('connectorAccounts/watch'),true);
 for(const forbidden of ['remoteConnection/loginUrl','remoteConnection/create','connectorAccounts/start','connectorAccounts/cancel'])assert.equal(nativeStreams.has(forbidden),false,forbidden);
 assert.equal(permitNativeRpc('remoteConnection/pairingRequests',{args:{}},owner),true);
 assert.equal(permitNativeRpc('remoteConnection/pairingRequests',{args:{}},{administration:false}),false);
 assert.equal(permitNativeRpc('remoteConnection/pairingRequests',{args:{}},undefined),false);
 for(const malformed of [{args:{id:'forged'}},{args:[]},{args:null},{},null,{args:{},extra:true}]){
  assert.equal(permitNativeRpc('remoteConnection/pairingRequests',malformed,owner),false,JSON.stringify(malformed));
 }
 for(const [endpoint,args] of [['remoteConnection/loginUrl',{}],['remoteConnection/create',{}],['remoteConnection/cancel',{id:'any'}],['remoteConnection/decidePairing',{id:'any',decision:'approve'}],['connectorAccounts/start',{key:'any'}],['connectorAccounts/cancel',{key:'any',id:'any'}]]){
  assert.equal(permitNativeRpc(endpoint,{args},owner),false,endpoint);
 }
});

test('rc.4 deviceHub/list and self-only reports forward exact owner envelopes while logout and malformed reports stay denied',async t=>{
 const {origin,hits}=await nativeFixture(t);
 const before=hits.length;
 const call=(endpoint,args={})=>fetch(origin+'/api/'+endpoint,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:origin,'X-MetaOntoOS-Account-Match':'a','Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:'rc4-'+endpoint,method:endpoint,payload:{args}})});
 const listed=await call('deviceHub/list');
 assert.equal(listed.status,200);
 assert.equal(hits.length,before+1);
 assert.equal(hits.at(-1).url,'/api/deviceHub/list');
 assert.deepEqual(JSON.parse(hits.at(-1).raw),{type:'client-request',rpcId:'rc4-deviceHub/list',method:'deviceHub/list',payload:{args:{}}});
 for(const args of [{id:'other-device'},{deviceId:'forged'},{refresh:true},[],null]){
  const malformed=await call('deviceHub/list',args);
  assert.equal(malformed.status,403,JSON.stringify(args));
  assert.equal((await malformed.json()).code,'NATIVE_METHOD_FORBIDDEN',JSON.stringify(args));
 }
 const details={platform:'Win32',platformVersion:'10.0.0',model:'x64',browser:{name:'Chrome',version:'143.0.0.0'},desktopModeIPad:false};
 const reported=await call('deviceHub/reportBrowserDetails',{details});
 assert.equal(reported.status,200);
 assert.deepEqual(JSON.parse(hits.at(-1).raw),{type:'client-request',rpcId:'rc4-deviceHub/reportBrowserDetails',method:'deviceHub/reportBrowserDetails',payload:{args:{details}}});
 const evidence='6a0dc0de-3d1f-4d6d-9e4e-4f5b4c3a2b10';
 const recognized=await call('deviceHub/reportRecognition',{source:'browser-profile',evidence});
 assert.equal(recognized.status,200);
 assert.deepEqual(JSON.parse(hits.at(-1).raw),{type:'client-request',rpcId:'rc4-deviceHub/reportRecognition',method:'deviceHub/reportRecognition',payload:{args:{source:'browser-profile',evidence}}});
 for(const [endpoint,args] of [
  ['deviceHub/reportBrowserDetails',{details:{platform:'Win32',cookie:'forged'}}],
  ['deviceHub/reportBrowserDetails',{details:{browser:{name:'Chrome',engine:'forged'}}}],
  ['deviceHub/reportBrowserDetails',{details:{desktopModeIPad:'forged'}}],
  ['deviceHub/reportBrowserDetails',{details:{}}],
  ['deviceHub/reportRecognition',{source:'forged',evidence}],
  ['deviceHub/reportRecognition',{source:'browser-profile',evidence:{key:'forged'}}],
  ['deviceHub/requestLogout',{deviceId:'other-device'}],
 ]){
  const response=await call(endpoint,args);
  assert.equal(response.status,403,endpoint);
  assert.equal((await response.json()).code,'NATIVE_METHOD_FORBIDDEN',endpoint);
 }
 assert.equal(hits.length,before+3,'only the owner read and two exact self-reports reach the native runtime');
});

test('rc.4 deviceHub/presence forwards only the exact owner stream envelope and keeps mutations off the mux',async t=>{
 const {origin,streams}=await nativeFixture(t);
 const ws=await new Promise((resolve,reject)=>{const socket=new WebSocket(origin.replace('http:','ws:')+'/api/remote.mux?accountMatch=a',{headers:{Cookie:'metaontoos_session=a',Origin:origin}});socket.once('open',()=>resolve(socket));socket.once('error',reject);});
 t.after(()=>ws.terminate());
 const next=()=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('timed out waiting for mux reply')),2000);ws.once('message',data=>{clearTimeout(timer);resolve(JSON.parse(data.toString()));});});
 const before=streams.length;
 const forwarded=next();
 ws.send(JSON.stringify({type:'open',streamId:'rc4-device-presence',endpoint:'deviceHub/presence',payload:{args:{}}}));
 assert.deepEqual(await forwarded,{type:'item',streamId:'rc4-device-presence',value:{endpoint:'deviceHub/presence'}});
 assert.equal(ws.readyState,WebSocket.OPEN);
 assert.equal(streams.length,before+1);
 assert.deepEqual(streams.at(-1),{type:'open',streamId:'rc4-device-presence',endpoint:'deviceHub/presence',payload:{args:{}}});
 let serial=0;
 for(const [endpoint,payload] of [
  ['deviceHub/presence',{args:{deviceId:'forged'}}],
  ['deviceHub/presence',{args:[],extra:true}],
  ['deviceHub/presence',{args:[]}],
  ['deviceHub/presence',{}],
  ['deviceHub/requestLogout',{args:{deviceId:'other-device'}}],
  ['deviceHub/reportBrowserDetails',{args:{details:{platform:'forged'}}}],
  ['deviceHub/reportRecognition',{args:{source:'forged',evidence:{}}}],
 ]){
  const streamId='rc4-device-rejected-'+(++serial);
  const rejected=next();
  ws.send(JSON.stringify({type:'open',streamId,endpoint,payload}));
  const failure=await rejected;
  assert.equal(failure.type,'error',endpoint);
  assert.equal(failure.error.code,'NATIVE_STREAM_FORBIDDEN',endpoint);
  assert.equal(ws.readyState,WebSocket.OPEN);
  assert.equal(streams.some(frame=>frame.streamId===streamId),false,endpoint);
 }
 assert.equal(streams.length,before+1,'no malformed or mutating deviceHub stream reached the native runtime');
 const stillUsable=next();
 ws.send(JSON.stringify({type:'open',streamId:'rc4-device-workspace',endpoint:'workspace/follow',payload:{args:{}}}));
 assert.deepEqual(await stillUsable,{type:'item',streamId:'rc4-device-workspace',value:{endpoint:'workspace/follow'}});
 assert.equal(ws.readyState,WebSocket.OPEN);
});

test('rc.4 deviceHub policy exposes owner reads, self-reports and presence while keeping logout and malformed payloads denied',()=>{
 const owner={administration:true};
 assert.deepEqual([...nativeStreams].filter(endpoint=>endpoint.startsWith('deviceHub/')),['deviceHub/presence']);
 for(const context of [owner,{administration:false}]){
  assert.equal(permitNativeRpc('deviceHub/list',{args:{}},context),true);
  assert.equal(permitNativeStream('deviceHub/presence',{args:{}},context),true);
 }
 for(const payload of [{args:{deviceId:'forged'}},{args:[]},{args:null},{},null,{args:{},extra:true}]){
  assert.equal(permitNativeRpc('deviceHub/list',payload,owner),false,JSON.stringify(payload));
  assert.equal(permitNativeStream('deviceHub/presence',payload,owner),false,JSON.stringify(payload));
 }
 for(const context of [owner,{administration:false}]){
  assert.equal(permitNativeRpc('deviceHub/reportBrowserDetails',{args:{details:{platform:'Win32'}}},context),true);
  assert.equal(permitNativeRpc('deviceHub/reportRecognition',{args:{source:'browser-profile',evidence:'key'}},context),true);
 }
 for(const payload of [
  {args:{details:{platform:'Win32',cookie:'forged'}}},
  {args:{details:{platform:{nested:true}}}},
  {args:{details:{browser:{name:'Chrome',engine:'forged'}}}},
  {args:{details:{}}},
  {args:{details:{platform:'Win32'}},extra:true},
 ]){
  assert.equal(permitNativeRpc('deviceHub/reportBrowserDetails',payload,owner),false,JSON.stringify(payload));
 }
 for(const payload of [
  {args:{source:'browser-profile',evidence:'key',extra:true}},
  {args:{source:'forged',evidence:'key'}},
  {args:{source:'browser-profile',evidence:{key:'forged'}}},
  {args:{source:'browser-profile',evidence:''}},
  {args:{source:'browser-profile'},extra:true},
 ]){
  assert.equal(permitNativeRpc('deviceHub/reportRecognition',payload,owner),false,JSON.stringify(payload));
 }
 for(const endpoint of ['deviceHub/reportBrowserDetails','deviceHub/reportRecognition','deviceHub/requestLogout']){
  assert.equal(permitNativeRpc(endpoint,{args:{}},owner),false,endpoint);
  assert.equal(permitNativeStream(endpoint,{args:{}},owner),false,endpoint);
 }
});
