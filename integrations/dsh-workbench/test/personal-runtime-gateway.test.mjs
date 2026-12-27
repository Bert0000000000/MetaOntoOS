import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request,ClientRequest} from 'node:http';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
const mod=await import('../src/personal-runtime-gateway.mjs').catch(()=>({}));
const {WebSocket,WebSocketServer}=createRequire(new URL('../.local/package.json',import.meta.url))('ws');

async function boundaryFixture(t,options={}){
 const website=await mkdtemp(join(tmpdir(),'personal-boundary-'));await writeFile(join(website,'index.html'),'<h1>Public</h1>');
 const hits={native:[],attacker:[],business:[]},valid=new Set(['a','b']);let reading,businessStatus=200,role=false,poolHook,nativeHook,dshFlags={agentTeams:false,...options.dshFlags};const dshFeatureWrites=[],stops=[];
 const servers=[];
 const listen=async handler=>{const server=createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));servers.push(server);return server;};
 const record=kind=>async(req,res)=>{let raw='';for await(const part of req)raw+=part;hits[kind].push({url:req.url,cookie:req.headers.cookie,raw,...(options.captureHeaders?{headers:req.headers}:{})});if(kind==='native'&&nativeHook)return nativeHook(req,res,raw);res.writeHead(kind==='business'?businessStatus:200,{'Content-Type':'application/json'});res.end('{}');};
 const native=await listen(record('native')),attacker=await listen(record('attacker'));
 const backend=await listen(async(req,res)=>{
  // Mirror the real backend's host-transport gate: runtime capabilities are
  // only valid at the private broker, never as backend API credentials.
  if(req.headers.authorization!=='Bearer synthetic-business-transport'){
   req.resume();res.writeHead(401,{'Content-Type':'application/json'});return res.end('{"code":"UNAUTHORIZED"}');
  }
  if(req.url==='/api/internal/dsh/config'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({version:1,flags:dshFlags}));}
  if(req.url==='/api/internal/dsh/feature'){
   let raw='';for await(const part of req)raw+=part;const value=JSON.parse(raw);dshFlags={...dshFlags,[value.feature]:value.enabled};dshFeatureWrites.push(value);
   res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({version:2,flags:dshFlags}));
  }
  if(req.url==='/api/auth/logout'){valid.delete(req.headers.cookie?.split('=').at(-1));res.writeHead(200,{'Content-Type':'application/json'});return res.end('{"ok":true}');}
  return record('business')(req,res);
 });
 const server=await listen();const origin='http://127.0.0.1:'+server.address().port;
 const config={origin:'http://127.0.0.1:'+backend.address().port,token:'synthetic-business-transport',authMode:'account'};
 const broker=createRuntimeBroker({config,origin,workspaceId:'workspace',verify:async cookie=>{const id=cookie?.split('=').at(-1);if(!valid.has(id))throw Object.assign(new Error('denied'),{status:401});return {user:{id,principalId:id,email:id+'@example.test',label:id},capabilities:{dshAdmin:role},expiresAt:new Date(Date.now()+60000).toISOString()};}});
 const pool={ensure:async owner=>{await poolHook?.(owner);return {origin:'http://127.0.0.1:'+native.address().port,authority:'127.0.0.1:'+native.address().port,cookie:'synthetic_native='+owner.accountId};},stop:async owner=>stops.push(owner),close:async()=>{}};
 const gateway=await mod.createPersonalGateway({config,origin,workspaceId:'workspace',websiteRoot:website,pool,broker,recheckMs:0,inferenceToken:'synthetic-inference-service',update:options.update});server.on('request',(req,res)=>{if(/\/metaontoos-platform\/(ontology|shared|ai|data)-api\//.test(req.url))req.on('newListener',event=>{if(event==='data')queueMicrotask(()=>reading?.());});return gateway.handler(req,res);});server.on('upgrade',gateway.upgrade);
 t.after(async()=>{await gateway.close();await broker.close();for(const server of servers)server.closeAllConnections();await Promise.all(servers.map(server=>new Promise(r=>server.close(r))));await rm(website,{recursive:true,force:true});});
 const raw=(path,{method='GET',match='a',cookie='a',body:payload,...extra}={})=>new Promise((resolve,reject)=>{const req=request(origin,{path,method,headers:{Host:new URL(origin).host,Origin:origin,Cookie:'metaontoos_session='+cookie,...(match?{'X-MetaOntoOS-Account-Match':match}:{}),...extra}},res=>{let body='';res.on('data',part=>body+=part);res.on('end',()=>resolve({status:res.statusCode,body,location:res.headers.location,cookies:res.headers['set-cookie']??[]}));});req.on('error',reject);req.end(payload);});
 return {origin,hits,raw,gateway,broker,valid,stops,dshFeatureWrites,dshFlags:()=>dshFlags,setRole:value=>{role=value;},onPool:fn=>{poolHook=fn;},onNative:fn=>{nativeHook=fn;},attackerOrigin:'http://127.0.0.1:'+attacker.address().port,onReading:fn=>{reading=fn;},businessStatus:status=>{businessStatus=status;}};
}
test('personal gateway applies framing, CSP and HSTS to JSON, redirect and proxied responses',async t=>{
 const f=await boundaryFixture(t);
 const responses=[
  await fetch(f.origin+'/metaontoos-platform/config'),
  await fetch(f.origin+'/metaontoos-platform/semantic-data-api/status',{headers:{Cookie:'metaontoos_session=a','X-MetaOntoOS-Account-Match':'a'}}),
  await fetch(f.origin+'/website/ai-settings',{redirect:'manual'}),
  await fetch(f.origin+'/workbench',{redirect:'manual'}),
 ];
 assert.deepEqual(responses.map(response=>response.status).sort(),[200,200,303,401]);
 for(const response of responses){
  assert.equal(response.headers.get('x-frame-options'),'SAMEORIGIN');
  assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'self'/);
  assert.equal(response.headers.get('strict-transport-security'),'max-age=31536000');
 }
});
test('legacy AI settings link redirects to the workbench without a replacement settings launcher',async t=>{
 const f=await boundaryFixture(t);
 for(const path of ['/website/ai-settings','/website/ai-settings/']){const response=await fetch(f.origin+path,{redirect:'manual'});assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/workbench');}
});

test('personal gateway sends semantic, mapping and kernel routes to the platform without starting a native runtime',async t=>{
 const f=await boundaryFixture(t,{captureHeaders:true});let nativeStarts=0;f.onPool(()=>{nativeStarts++;});
 const reads=[
  ['semantic-data-api/status','/api/data/semantic/status'],
  ['semantic-data-api/catalog','/api/data/semantic/catalog'],
  ['semantic-data-api/mapping/context','/api/data/semantic/mapping/context'],
  ['semantic-data-api/mapping/runs?page=1&pageSize=20','/api/data/semantic/mapping/runs?page=1&pageSize=20'],
  ['ontology-kernel-api/models/supply/versions/1','/api/ontology/kernel/models/supply/versions/1'],
  ['ontology-kernel-api/operations/check','/api/ontology/kernel/operations/check'],
 ];
 for(const [path,target] of reads){const r=await f.raw('/metaontoos-platform/'+path);assert.equal(r.status,200,path);assert.equal(f.hits.business.at(-1)?.url,target,path);}
 assert.equal(nativeStarts,0);assert.equal(f.hits.native.length,0);
  for(const hit of f.hits.business){assert.equal(hit.cookie,'metaontoos_session=a');assert.equal(hit.headers.authorization,'Bearer synthetic-business-transport');assert.equal(hit.headers['x-metaontoos-account-match'],undefined);}
});

test('official image uploads preserve the optional mediaType query while unknown parameters stay refused',async t=>{
 const f=await boundaryFixture(t);
 const upload=await f.raw('/api/session/uploadFileBinary?sessionId=session-a&mediaType=image%2Fpng&name=private-a.png',{method:'POST','Content-Type':'application/octet-stream',body:Buffer.from([137,80,78,71,13,10,26,10])});
 assert.equal(upload.status,200);assert.equal(f.hits.native.length,1);
 assert.equal(f.hits.native[0].url,'/api/session/uploadFileBinary?sessionId=session-a&mediaType=image%2Fpng&name=private-a.png');
 assert.equal(f.hits.native[0].raw.length,8);
 const unknown=await f.raw('/api/session/uploadFileBinary?sessionId=session-a&mediaType=image%2Fpng&name=private-a.png&redirect=https%3A%2F%2Foutside.example',{method:'POST','Content-Type':'application/octet-stream',body:'not-an-image'});
 assert.equal(unknown.status,400);assert.equal(f.hits.native.length,1);
});

test('semantic gateway validates the frozen account before consuming its transport precondition and retains all domain guards',async t=>{
 const f=await boundaryFixture(t),path='/metaontoos-platform/semantic-data-api/mapping/context';
 assert.equal((await f.raw(path,{match:'b'})).status,409);
 assert.equal((await f.raw(path,{match:null})).status,409);
 assert.equal((await f.raw(path,{cookie:'expired'})).status,401);
 assert.equal((await f.raw(path,{'X-MetaOntoOS-Workspace':'another'})).status,400);
 assert.equal((await f.raw(path+'?workspaceId=another')).status,400);
 assert.equal((await f.raw('/metaontoos-platform/ontology-kernel-api/commands')).status,405);
 assert.equal(f.hits.business.length,0);assert.equal(f.hits.native.length,0);
});

test('semantic gateway preserves dispatched command uncertainty and explicit backend errors',async t=>{
 const f=await boundaryFixture(t,{captureHeaders:true}),command={operationId:'publish-once',kind:'publishModel',expectedRevision:1,payload:{modelId:'supply',version:'1'}};
 const call=()=>fetch(f.origin+'/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=a','X-MetaOntoOS-Account-Match':'a','Content-Type':'application/json'},body:JSON.stringify(command)});
 const result=await call();assert.equal(result.status,200);assert.deepEqual(await result.json(),{state:'unknown',operationId:command.operationId,reconciliationRequired:true});
 assert.equal(f.hits.business.length,1);assert.equal(f.hits.business[0].url,'/api/ontology/kernel/commands');assert.deepEqual(JSON.parse(f.hits.business[0].raw),command);
 assert.equal(f.hits.business[0].headers['x-metaontoos-account-match'],undefined);assert.equal(f.hits.native.length,0);
 f.businessStatus(503);const unavailable=await f.raw('/metaontoos-platform/semantic-data-api/mapping/context');assert.equal(unavailable.status,503);assert.equal(f.hits.business.length,2);
});

test('public homepage and login stay public for signed-in accounts while the workbench enforces login',async t=>{
 const f=await boundaryFixture(t);let starts=0;f.onPool(()=>{starts++;});
 for(const cookie of ['', 'metaontoos_session=a','metaontoos_session=expired'])for(const path of ['/','/login','/login/','/website/','/website/login']){
  const response=await fetch(f.origin+path,{headers:{Cookie:cookie},redirect:'manual'});
  assert.equal(response.status,200,path);assert.match(await response.text(),/Public/);assert.equal(response.headers.get('location'),null);
 }
 assert.equal(starts,0);assert.equal(f.hits.business.length,0);assert.equal(f.hits.native.length,0);
 for(const method of ['GET','HEAD'])for(const path of ['/workbench','/workbench/?returnTo=https://outside.example']){
  const response=await fetch(f.origin+path,{method,headers:{Accept:'text/html',Cookie:'metaontoos_session=expired'},redirect:'manual'});
  assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/login?reason=session-expired');
 }
 for(const accept of ['*/*','application/json','text/html;q=0,*/*','text/html-evil'])assert.equal((await fetch(f.origin+'/workbench',{headers:{Accept:accept},redirect:'manual'})).status,401);
 const entered=await fetch(f.origin+'/metaontoos-platform/auth/enter',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/x-www-form-urlencoded'},body:'',redirect:'manual'});
 assert.equal(entered.status,303);assert.equal(entered.headers.get('location'),'/workbench');
 const workbench=await fetch(f.origin+'/workbench',{headers:{Cookie:'metaontoos_session=a'}});assert.equal(workbench.status,200);await workbench.text();assert.equal(f.hits.native.at(-1).url,'/');
 const trailing=await fetch(f.origin+'/workbench/',{headers:{Cookie:'metaontoos_session=a'},redirect:'manual'});assert.equal(trailing.status,303);assert.equal(trailing.headers.get('location'),'/workbench');
 const invalidOrigin=await fetch(f.origin+'/',{headers:{Origin:f.attackerOrigin}});assert.equal(invalidOrigin.status,403);
});

test('personal account entry remembers only a canonical application target and consumes it after login',async t=>{
  const f=await boundaryFixture(t);
  const app='11111111-1111-4111-8111-111111111111';
  const target=`/workbench?panel=metaontoos-center-APP&app=${app}`;
  const cookieName='metaontoos_workbench_return=';
  const readReturn=values=>values.find(value=>value.startsWith(cookieName));
  const enter=(cookie,{session='a'}={})=>fetch(f.origin+'/metaontoos-platform/auth/enter',{
    method:'POST',redirect:'manual',
    headers:{Cookie:`metaontoos_session=${session}; ${cookie}`,Origin:f.origin,'Content-Type':'application/x-www-form-urlencoded'},
    body:'',
  });
  const cases=[
    [`${target}&returnTo=https%3A%2F%2Foutside.example`,target],
    [`${target}&panel=metaontoos-center-DATA`,`/workbench?app=${app}`],
    ['/workbench?panel=metaontoos-center-APP&app=not-a-uuid','/workbench?panel=metaontoos-center-APP'],
    ['/workbench?returnTo=https%3A%2F%2Foutside.example',null],
    [`/workbench/?panel=metaontoos-center-APP&app=${app}`,target],
  ];
  for(const [path,expected] of cases){
    const first=await fetch(f.origin+path,{headers:{Accept:'text/html',Cookie:'metaontoos_session=expired'},redirect:'manual'});
    assert.equal(first.status,303,path);
    assert.equal(first.headers.get('location'),'/login?reason=session-expired',path);
    const remembered=readReturn(first.headers.getSetCookie());
    if(expected===null){assert.equal(remembered,undefined,path);continue;}
    assert.ok(remembered,path);
    assert.match(remembered,/; Path=\/metaontoos-platform\/auth; HttpOnly; SameSite=Lax; Max-Age=600$/,path);
    const pair=remembered.split(';',1)[0];
    assert.equal(decodeURIComponent(pair.slice(cookieName.length)),expected,path);
    const entered=await enter(pair);
    assert.equal(entered.status,303,path);
    assert.equal(entered.headers.get('location'),expected,path);
    assert.match(readReturn(entered.headers.getSetCookie())??'',/Max-Age=0/,path);
  }
  const plain=await enter('');
  assert.equal(plain.status,303);
  assert.equal(plain.headers.get('location'),'/workbench');
  for(const [encoded,expected] of [
    ['%2F%2Foutside.example','/workbench'],
    ['https%3A%2F%2Foutside.example','/workbench'],
    ['%2Fworkbench%3Ftoken%3Dsecret','/workbench'],
    ['%2Fworkbench%3Fapp%3Dnot-a-uuid','/workbench'],
    ['%2Fworkbench%2Fdata','/workbench'],
    ['%2Fworkbench%23fragment','/workbench'],
  ]){
    const rejected=await enter(cookieName+encoded);
    assert.equal(rejected.status,303,encoded);
    assert.equal(rejected.headers.get('location'),expected,encoded);
    assert.match(readReturn(rejected.headers.getSetCookie())??'',/Max-Age=0/,encoded);
  }
});

test('workbench explains a personal runtime startup failure instead of returning raw JSON',async t=>{
 const f=await boundaryFixture(t);
 f.onPool(()=>{throw Object.assign(new Error('runtime down'),{status:503,code:'PERSONAL_RUNTIME_UNAVAILABLE'});});
 const page=await fetch(f.origin+'/workbench',{headers:{Accept:'text/html',Cookie:'metaontoos_session=a'},redirect:'manual'});
 assert.equal(page.status,503);
 assert.match(page.headers.get('content-type')??'',/^text\/html/);
 assert.equal(page.headers.get('retry-after'),'5');
 const body=await page.text();
 assert.match(body,/个人工作台正在恢复/);
 assert.match(body,/http-equiv="refresh"/);
 assert.equal(body.includes('PERSONAL_RUNTIME_UNAVAILABLE'),false);
});

test('runtime update requires dshAdmin, preflights the image and applies only through the update service',async t=>{
 const calls=[],status={currentImage:'sha256:'+'a'.repeat(64),target:{version:'0.2.1-alpha.5',tag:'metaontoos-personal-dsh:0.2.1-alpha.5',imageId:'sha256:'+'b'.repeat(64)},available:true,current:false,message:'找到更新镜像。'},result={status:'updated',...status.target};
 const update={status:async version=>{calls.push(['status',version]);return status;},apply:async(owner,version)=>{calls.push(['apply',owner.accountId,version]);return result;}};
 const f=await boundaryFixture(t,{update}),get=()=>fetch(f.origin+'/metaontoos-platform/dsh-update?version=0.2.1-alpha.5',{headers:{Cookie:'metaontoos_session=a',Origin:f.origin}});
 assert.equal((await get()).status,403);
 f.setRole(true);
 const preview=await get();assert.equal(preview.status,200);assert.deepEqual(await preview.json(),status);
 const applied=await fetch(f.origin+'/metaontoos-platform/dsh-update',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json'},body:JSON.stringify({version:'0.2.1-alpha.5'})});
 assert.equal(applied.status,200);assert.deepEqual(await applied.json(),result);
 assert.deepEqual(calls,[['status','0.2.1-alpha.5'],['apply','a','0.2.1-alpha.5']]);
 assert.equal((await fetch(f.origin+'/metaontoos-platform/dsh-update?version=0.2.1-alpha.5',{headers:{Cookie:'metaontoos_session=a',Origin:f.attackerOrigin}})).status,403);
});

test('ordinary account manages native Agent settings without platform administration and role changes retain activation',async t=>{
 const f=await boundaryFixture(t);
 const call=(extra={})=>fetch(f.origin+'/api/agentPresets/read',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a',...extra},body:JSON.stringify({type:'client-request',rpcId:'r',method:'agentPresets/read',payload:{args:{agentPreset:'standard'},administration:true}})});
 assert.equal((await call()).status,200);const initial=await f.broker.resolve('metaontoos_session=a');
 f.setRole(true);assert.equal((await call()).status,200);
 f.onPool(()=>f.setRole(false));assert.equal((await call()).status,200);assert.equal(f.hits.native.length,3);assert.deepEqual(f.stops,[]);assert.equal((await f.broker.resolve('metaontoos_session=a')).owner.capability,initial.owner.capability);
});
test('published shared state authenticates to the backend without forwarding host credentials to native plugins',async t=>{
 const f=await boundaryFixture(t,{dshFlags:{subagents:false}});let nativeAuthorization;
 f.onNative(async(req,res,raw)=>{
  nativeAuthorization=req.headers.authorization;
  const request=JSON.parse(raw);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({type:'server-response',rpcId:request.rpcId,result:{ok:true,value:[{entryId:'include:subagent',enabled:true}]}}));
 });
 const response=await fetch(f.origin+'/api/pluginManager/listPlugins',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a'},body:JSON.stringify({type:'client-request',rpcId:'published-subagents',method:'pluginManager/listPlugins',payload:{args:{}}})});
 assert.equal(response.status,200);
 const envelope=await response.json();
 assert.equal(envelope.result.value.find(item=>item.entryId==='include:subagent').enabled,false);
 assert.equal(nativeAuthorization,undefined);
 assert.equal(JSON.stringify(envelope).includes('synthetic-business-transport'),false);
});
test('official plugin market switches reach only the owning native runtime',async t=>{
 const f=await boundaryFixture(t);
 const name='@deepseek-ai/dsh-experimental-plugin-market-bundle';
 const call=(args,match='a')=>fetch(f.origin+'/api/pluginManager/setBundleEnabled',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':match},body:JSON.stringify({type:'client-request',rpcId:'market-switch',method:'pluginManager/setBundleEnabled',payload:{args}})});
 for(const enabled of [true,false]){
  assert.equal((await call({name,enabled})).status,200);
  assert.equal(f.hits.native.at(-1).cookie,'synthetic_native=a; metaontoos_session=a');
  assert.deepEqual(JSON.parse(f.hits.native.at(-1).raw).payload.args,{name,enabled});
 }
 const forwarded=f.hits.native.length;
 assert.equal((await call({name,enabled:true},'b')).status,409);
 for(const args of [{name,enabled:'true'},{name,enabled:true,extra:1},{name:'@deepseek-ai/dsh-base',enabled:false}])assert.equal((await call(args)).status,403);
 assert.equal(f.hits.native.length,forwarded);
 assert.deepEqual(f.dshFeatureWrites,[]);
});

test('official plugin market Remote methods cross the account gateway',async t=>{
 const f=await boundaryFixture(t);
 const url='https://market.example/index.json';
 const call=(method,args)=>fetch(f.origin+'/api/'+method,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a'},body:JSON.stringify({type:'client-request',rpcId:'market-method',method,payload:{args}})});
 for(const [method,args]of [['pluginMarket/listIndexes',{}],['pluginMarket/setIndexes',{urls:[url]}],['pluginMarket/search',{url,query:{sort:{kind:'index'},offset:0,limit:24}}]]){
  assert.equal((await call(method,args)).status,200,method);
  assert.equal(f.hits.native.at(-1).url,'/api/'+method);
  assert.equal(f.hits.native.at(-1).cookie,'synthetic_native=a; metaontoos_session=a');
  assert.deepEqual(JSON.parse(f.hits.native.at(-1).raw).payload.args,args);
 }
 const forwarded=f.hits.native.length;
 for(const method of ['pluginMarket/entry','pluginMarket/install','pluginMarket/unknown'])assert.equal((await call(method,{})).status,403,method);
 for(const args of [null,[],JSON.parse('{"__proto__":{}}'),{text:'x'.repeat(256*1024)}])assert.equal((await call('pluginMarket/search',args)).status,403);
  assert.equal(f.hits.native.length,forwarded);
});

test('official session-status reading marks cross the account gateway only with a strict shape',async t=>{
 const f=await boundaryFixture(t);
 const call=(args,match='a')=>fetch(f.origin+'/api/sessionStatus/mark',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':match},body:JSON.stringify({type:'client-request',rpcId:'reading-mark',method:'sessionStatus/mark',payload:{args}})});
 for(const args of [{sessionId:'session-a',action:{type:'unread'}},{sessionId:'session-a',action:{type:'read',throughTurn:2}},{sessionId:'session-a',action:{type:'acknowledge',throughTurn:2}}]){
  assert.equal((await call(args)).status,200);
  assert.equal(f.hits.native.at(-1).url,'/api/sessionStatus/mark');
  assert.equal(f.hits.native.at(-1).cookie,'synthetic_native=a; metaontoos_session=a');
  assert.deepEqual(JSON.parse(f.hits.native.at(-1).raw).payload.args,args);
 }
 const forwarded=f.hits.native.length;
 assert.equal((await call({sessionId:'session-a',action:{type:'unread'}},'b')).status,409);
 for(const args of [null,{}, {sessionId:'session-a'}, {sessionId:'',action:{type:'unread'}}, {sessionId:'session-a',action:{type:'read'}}, {sessionId:'session-a',action:{type:'read',throughTurn:-1}}, {sessionId:'session-a',action:{type:'unread',extra:true}}, {sessionId:'session-a',action:{type:'unread'},extra:true}]){
  assert.equal((await call(args)).status,403,JSON.stringify(args));
 }
 assert.equal(f.hits.native.length,forwarded);
});

test('official subagent switch and shared subagents flag are one published value',async t=>{
 const f=await boundaryFixture(t);f.setRole(true);
 f.onNative(async(req,res,raw)=>{
  if(req.url!=='/api/pluginManager/listPlugins'){res.writeHead(200,{'Content-Type':'application/json'});return res.end('{}');}
  const request=JSON.parse(raw);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({type:'server-response',rpcId:request.rpcId,result:{ok:true,value:[{entryId:'include:subagent',enabled:true},{entryId:'include:agent-loop',enabled:true}]}}));
 });
 const call=(method,args)=>fetch(f.origin+'/api/'+method,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a'},body:JSON.stringify({type:'client-request',rpcId:'r',method,payload:{args}})});
 const changed=await call('pluginManager/setPluginEnabled',{id:'include:subagent',enabled:false});
 assert.equal(changed.status,200);
 assert.deepEqual(f.dshFeatureWrites.at(-1),{principalId:'a',feature:'subagents',enabled:false});
 assert.equal(f.hits.native.some(hit=>hit.url==='/api/pluginManager/setPluginEnabled'),false);
 const listed=await call('pluginManager/listPlugins',{});const envelope=await listed.json();
 assert.equal(envelope.result.value.find(item=>item.entryId==='include:subagent').enabled,false);
 assert.equal(envelope.result.value.find(item=>item.entryId==='include:agent-loop').enabled,true);
});
test('workspace picker starts at /workspace and can create one child directory',async t=>{
 const f=await boundaryFixture(t);let listing,created;
 f.onNative(async(req,res,raw)=>{
  const request=JSON.parse(raw);
  if(req.url==='/api/directoryPicker/list')listing=request.payload.args;
  if(req.url==='/api/directoryPicker/createDirectory')created=request.payload.args;
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({type:'server-response',rpcId:request.rpcId,result:{ok:true,value:req.url.endsWith('/list')?{path:'/workspace',entries:[]}:'/workspace/new-project'}}));
 });
 const call=(method,args)=>fetch(f.origin+'/api/'+method,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a'},body:JSON.stringify({type:'client-request',rpcId:'r',method,payload:{args}})});
 const listed=await call('directoryPicker/list',{});
 assert.equal(listed.status,200);assert.deepEqual(listing,{path:'/workspace'});assert.equal((await listed.json()).result.value.path,'/workspace');
 const made=await call('directoryPicker/createDirectory',{path:'/workspace',name:'new-project'});
 assert.equal(made.status,200);assert.deepEqual(created,{path:'/workspace',name:'new-project'});assert.equal((await made.json()).result.value,'/workspace/new-project');
});
test('buffered official settings response is discarded after login activation changes while reading upstream',async t=>{
 const f=await boundaryFixture(t);f.setRole(true);f.onNative(async(req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.write('{"result":{"ok":true,"value":{"namespaces":[');await f.broker.suspend('metaontoos_session=a');f.broker.resume('metaontoos_session=a');await f.broker.resolve('metaontoos_session=a');res.end('{"ns":"agent-preset-registry"}]}}}');});
 const response=await fetch(f.origin+'/api/settings/describe',{method:'POST',headers:{Cookie:'metaontoos_session=a','Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a'},body:JSON.stringify({type:'client-request',rpcId:'r',method:'settings/describe',payload:{args:{}}})});
 assert.equal(response.status,409);assert.equal((await response.text()).includes('namespaces'),false);
});

test('native HTTP requests use a fresh socket when a new activation reuses the same upstream origin',async t=>{
 const f=await boundaryFixture(t),connections=new Map();let generation=1,staleRequests=0;
 f.onNative((req,res)=>{
  if(!connections.has(req.socket))connections.set(req.socket,generation);
  if(connections.get(req.socket)!==generation){staleRequests++;return req.socket.destroy();}
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({generation}));
 });
 assert.equal((await f.raw('/native-generation')).status,200);await new Promise(setImmediate);generation++;
 const next=await f.raw('/native-generation');assert.equal(next.status,200,'a new runtime at the same origin must not inherit the previous activation socket');
 assert.deepEqual(JSON.parse(next.body),{generation:2});assert.equal(staleRequests,0);assert.equal(connections.size,2);assert.equal(f.hits.native.length,2,'each public request dispatches once without retry');
});

test('raw absolute, authority and decoded separator targets never reach native or attacker origins',async t=>{
 const f=await boundaryFixture(t);
 const targets=[f.attackerOrigin+'/external-target','//'+new URL(f.attackerOrigin).host+'/external-target','/\\'+new URL(f.attackerOrigin).host+'/external-target','/%2f%2f'+new URL(f.attackerOrigin).host+'/external-target','/%5c'+new URL(f.attackerOrigin).host+'/external-target','/safe/%2e%2e/external-target','/safe/../external-target','/api%2fsession/list','/external-target#hidden'];
 for(const target of targets)assert.equal((await f.raw(target)).status,400,'unsafe target must be rejected');
 assert.equal(f.hits.attacker.length,0);assert.equal(f.hits.native.length,0);assert.equal(f.hits.business.length,0);
 assert.equal((await f.raw('/safe/file%20name?value=http%3A%2F%2Fexample.test')).status,200);
 assert.equal(f.hits.native[0].url,'/safe/file%20name?value=http%3A%2F%2Fexample.test');
 assert.equal((await f.raw(f.attackerOrigin+'/website/')).status,400);
 for(const target of [f.attackerOrigin+'/api/remote.mux?accountMatch=a','//'+new URL(f.attackerOrigin).host+'/api/remote.mux?accountMatch=a','/api%2fremote.mux?accountMatch=a'])assert.equal((await f.raw(target,{Connection:'Upgrade',Upgrade:'websocket'})).status,400);
 assert.equal(f.hits.attacker.length,0);assert.equal(f.hits.native.length,1);
});

test('business reads and writes require frozen page account to equal the current verified cookie owner',async t=>{
 const f=await boundaryFixture(t);
 // Slice 4 retired the ordinary model read/write proxy. The archive read and registration context
 // are the surviving ontology business routes, and they still exercise the frozen-account gate.
 for(const [path,method]of [['ontology-api/archive/model','GET'],['ontology-api/modeling/registration-context','GET'],['shared-api/state','GET'],['shared-api/commands','POST'],['ai-api/resources','GET'],['ai-api/resources','POST']]){
  const headers={Cookie:'metaontoos_session=b',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a'};
  const options={method,headers,...(method==='GET'?{}:{body:'{}'})};
  assert.equal((await fetch(f.origin+'/metaontoos-platform/'+path,options)).status,409,path+' stale A page with B cookie');
  delete headers['X-MetaOntoOS-Account-Match'];assert.equal((await fetch(f.origin+'/metaontoos-platform/'+path,options)).status,409,path+' missing frozen account');
  assert.equal(f.hits.business.length,0);
 }
 for(const [path,method]of [['ontology-api/archive/model','GET'],['ontology-api/modeling/registration-context','GET'],['shared-api/state','GET'],['shared-api/commands','POST'],['ai-api/resources','GET'],['ai-api/resources','POST']]){
  const response=await fetch(f.origin+'/metaontoos-platform/'+path,{method,headers:{Cookie:'metaontoos_session=b',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'b'},...(method==='GET'?{}:{body:'{}'})});
  assert.equal(response.status,200);assert.equal(f.hits.business.at(-1).cookie,'metaontoos_session=b');
 }
 assert.equal(f.hits.native.length,0);assert.equal(f.hits.business.length,6);
 assert.equal((await fetch(f.origin+'/website/')).status,200);
 assert.equal((await fetch(f.origin+'/metaontoos-platform/config')).status,200);
 assert.equal((await fetch(f.origin+'/metaontoos-platform/shared-api/state',{headers:{'X-MetaOntoOS-Account-Match':'b'}})).status,401);
 assert.equal(f.hits.business.length,6);
 f.businessStatus(403);
 assert.equal((await fetch(f.origin+'/metaontoos-platform/shared-api/state',{headers:{Cookie:'metaontoos_session=b','X-MetaOntoOS-Account-Match':'b'}})).status,403,'backend authorization remains authoritative');
});

test('data business routes require the frozen page account and never dispatch to a native account runtime',async t=>{
 const f=await boundaryFixture(t),asset='a'.repeat(64)+'.d';
 const call=(path,method='GET',match='a',cookie='a')=>fetch(f.origin+'/metaontoos-platform/data-api'+path,{method,headers:{Cookie:'metaontoos_session='+cookie,Origin:f.origin,'X-MetaOntoOS-Account-Match':match,'Content-Type':'application/json'},...(method==='PUT'?{body:JSON.stringify({revision:0,name:'文件',description:'',status:'active'})}:{})});
 for(const [path,method]of [['/assets','GET'],['/assets/'+asset,'GET'],['/assets/'+asset+'/rows?page=1&pageSize=100','GET'],['/assets/'+asset,'PUT']]){
  assert.equal((await call(path,method,'a','b')).status,409);
  assert.equal((await call(path,method,'','a')).status,409);
  assert.equal((await call(path,method,'a','expired')).status,401);
  assert.equal((await call(path,method)).status,200);
  assert.equal(f.hits.business.at(-1).url,'/api/data'+path);assert.equal(f.hits.business.at(-1).cookie,'metaontoos_session=a');
 }
 assert.equal(f.hits.native.length,0);assert.equal(f.hits.business.length,4);
 f.businessStatus(403);assert.equal((await call('/assets')).status,403);
});

test('data integration requests retain account matching and bypass personal native runtimes',async t=>{
 const f=await boundaryFixture(t),id='a'.repeat(64),source='11111111-1111-4111-8111-111111111111';
 const routes=[['/sources','GET'],['/sources','POST'],['/sources/'+source,'PUT'],['/sources/'+source+'/inspect','POST'],['/datasets','GET'],['/datasets','POST'],['/datasets/'+id,'GET'],['/datasets/'+id,'PUT'],['/datasets/'+id+'/runs','POST'],['/datasets/'+id+'/rows?page=1&pageSize=100','GET'],['/runs/'+source,'GET'],['/runs/'+source+'/cancel','POST'],['/runs/'+source+'/resume','POST'],['/imports','POST']];
 const call=(path,method,match='a',cookie='a')=>fetch(f.origin+'/metaontoos-platform/data-api/integration'+path,{method,headers:{Cookie:'metaontoos_session='+cookie,Origin:f.origin,'X-MetaOntoOS-Account-Match':match,'Content-Type':'application/json'},...(method==='GET'?{}:{body:'{}'})});
 for(const [path,method]of routes){
  assert.equal((await call(path,method,'a','b')).status,409,path);
  assert.equal((await call(path,method,'','a')).status,409,path);
  assert.equal((await call(path,method,'a','expired')).status,401,path);
  assert.equal((await call(path,method)).status,200,path);
  assert.equal(f.hits.business.at(-1).url,'/api/data/integration'+path);assert.equal(f.hits.business.at(-1).cookie,'metaontoos_session=a');
 }
 assert.equal(f.hits.native.length,0);assert.equal(f.hits.business.length,routes.length);
 f.businessStatus(409);assert.equal((await call('/datasets/'+id,'PUT')).status,409);
});

for(const [label,path,method,body]of [
 ['configuration','/assets/'+'a'.repeat(64)+'.d','PUT',{revision:0,name:'文件',description:'',status:'active'}],
 ['integration import','/integration/imports','POST',{requestId:'11111111-1111-4111-8111-111111111111',files:[{name:'orders.csv',base64:'aWQKQTE='}]}],
])test('logout during a partial data '+label+' body prevents backend dispatch',{timeout:2000},async t=>{
 const f=await boundaryFixture(t);let started;
 const reading=new Promise(resolve=>{started=resolve;});f.onReading(()=>started());
 const bytes=JSON.stringify(body);let upload;
 const result=new Promise(resolve=>{
  upload=request(f.origin,{path:'/metaontoos-platform/data-api'+path,method,headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','Content-Length':Buffer.byteLength(bytes),'X-MetaOntoOS-Account-Match':'a'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
  upload.on('error',()=>resolve('closed'));upload.write(bytes.slice(0,-1));
 });
 await reading;
 assert.equal((await fetch(f.origin+'/metaontoos-platform/auth/logout',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json'},body:'{}'})).status,200);
 upload.end(bytes.slice(-1));assert.equal(await result,'closed');assert.equal(f.hits.business.length,0);assert.equal(f.hits.native.length,0);
});

test('only authenticated private recognition inference uses the full analysis deadline',async t=>{
 const f=await boundaryFixture(t),deadlines=[],setTimeout=ClientRequest.prototype.setTimeout;
 t.mock.method(ClientRequest.prototype,'setTimeout',function(ms,...args){deadlines.push(ms);return setTimeout.call(this,ms,...args);});
 assert.equal((await f.raw('/native-resource')).status,200);
 assert.equal((await f.raw('/metaontoos-platform/recognition-inference',{method:'POST'})).status,401);
 assert.equal(f.hits.native.length,1);
 assert.equal((await f.raw('/metaontoos-platform/recognition-inference',{method:'POST',Authorization:'Bearer synthetic-inference-service','Content-Type':'application/json'})).status,200);
 assert.deepEqual(deadlines,[120000,615000]);
});

for(const path of ['ontology-api/recognition/tasks','shared-api/commands','ai-api/resources'])test('logout during a partial '+path+' body prevents backend dispatch',async t=>{
 const f=await boundaryFixture(t);let reading;const started=new Promise(r=>{reading=r;});f.onReading(()=>reading());
 let upload;
 const result=new Promise(resolve=>{
  upload=request(f.origin+'/metaontoos-platform/'+path,{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':'a','Content-Length':4}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
  upload.on('error',()=>resolve('closed'));upload.write('{');
 });
 await started;
 assert.equal((await fetch(f.origin+'/metaontoos-platform/auth/logout',{method:'POST',headers:{Cookie:'metaontoos_session=a',Origin:f.origin,'Content-Type':'application/json'},body:'{}'})).status,200);
 upload.end('  }');
 await result;assert.equal(f.hits.business.length,0);
});

test('all native HTTP traffic uses verified account instance and stale pages cannot write to the replacement account',async t=>{
 const website=await mkdtemp(join(tmpdir(),'personal-gateway-'));await writeFile(join(website,'index.html'),'<h1>Public</h1>');t.after(()=>rm(website,{recursive:true,force:true}));
 const seen=[];const natives=[];
 for(const id of ['a','b']){const server=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;seen.push({id,url:req.url,cookie:req.headers.cookie,auth:req.headers.authorization});res.setHeader('Set-Cookie','dsh-auth-private=must-stay-private');if(new URL(req.url,'http://native').pathname==='/'){res.setHeader('Content-Type','text/html');return res.end('<html><head></head><body>native '+id+'</body></html>');}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({type:'server-response',rpcId:'rpc',result:{ok:true,value:id}}));});await new Promise(r=>server.listen(0,'127.0.0.1',r));natives.push(server);t.after(()=>new Promise(r=>server.close(r)));}
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const origin='http://127.0.0.1:'+server.address().port;
 const verify=async cookie=>{if(!/^metaontoos_session=[ab]$/.test(cookie??''))throw Object.assign(new Error('denied'),{status:401});const id=cookie.endsWith('=a')?'a':'b';return {user:{id,principalId:id,email:id+'@example.test',label:id},expiresAt:new Date(Date.now()+60000).toISOString()};};
 const config={origin:'http://127.0.0.1:9',token:'private',authMode:'account'};const broker=createRuntimeBroker({config,origin,workspaceId:'workspace',verify});
 const pool={ensure:async owner=>({id:owner.accountId,origin:'http://127.0.0.1:'+natives[owner.accountId==='a'?0:1].address().port,authority:new URL(origin).host,cookie:'dsh-auth-private='+owner.accountId}),close:async()=>{},stop:async()=>{}};
 const gateway=await mod.createPersonalGateway?.({config,origin,workspaceId:'workspace',websiteRoot:website,pool,broker,recheckMs:0,inferenceToken:'private-inference-service'});
 assert.ok(gateway,'verified gateway must exist');server.on('request',gateway.handler);server.on('upgrade',gateway.upgrade);
 t.after(async()=>{await gateway.close();await broker.close();});
 const call=(cookie,match,method='session/list',extra={})=>fetch(origin+'/api/'+method,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json',...(match?{'X-MetaOntoOS-Account-Match':match}:{}),...extra},body:JSON.stringify({type:'client-request',rpcId:'rpc',method,payload:{args:{}}})});
 assert.equal((await fetch(origin+'/website/')).status,200);
 const homepage=await fetch(origin+'/',{headers:{Cookie:'metaontoos_session=a'}});assert.equal(homepage.status,200);assert.match(await homepage.text(),/Public/);
 const anonymous=await fetch(origin+'/workbench',{redirect:'manual',headers:{Accept:'text/html'}});assert.equal(anonymous.status,303);assert.equal(anonymous.headers.get('location'),'/login?reason=session-expired');
 const page=await fetch(origin+'/workbench',{headers:{Cookie:'metaontoos_session=a'}});const html=await page.text();assert.match(html,/native a/);assert.match(html,/X-MetaOntoOS-Account-Match/);assert.equal(page.headers.get('set-cookie'),null);assert.equal(html.includes('must-stay-private'),false);
 assert.equal((await (await call('metaontoos_session=a','a')).json()).result.value,'a');
 assert.equal((await (await call('metaontoos_session=b','b')).json()).result.value,'b');
 const scope=await broker.resolve('metaontoos_session=a');
 assert.equal((await fetch(origin+'/metaontoos-platform/recognition-inference',{method:'POST',headers:{Cookie:'metaontoos_session=a',Authorization:'Bearer private-inference-service','X-MetaOntoOS-Account-Match':'a','Content-Type':'application/json'},body:'{}'})).status,200);
 assert.equal(seen.at(-1).auth,'Bearer '+mod.personalInferenceToken(scope.owner.capability));assert.notEqual(seen.at(-1).auth,'Bearer '+scope.owner.capability);
 const count=seen.length;
 assert.equal((await call('metaontoos_session=b','a','credentials/set')).status,409);
 assert.equal((await call('metaontoos_session=a',null)).status,409);
 assert.equal((await call('metaontoos_session=a','a','pluginManager/install')).status,403);
 assert.equal((await call('metaontoos_session=a','a','session/list',{'X-User-Id':'b'})).status,400);
 assert.equal((await fetch(origin+'/?token=old-native-secret',{headers:{Cookie:'metaontoos_session=a'}})).status,400);
 assert.equal((await call('dsh-auth-private=a','a')).status,401);
 assert.equal((await call('metaontoos_session=a','a','session/list',{Origin:'https://hostile.example'})).status,403);
 assert.equal(seen.length,count);
 assert.equal(seen.filter(v=>v.id==='a').every(v=>v.cookie.includes('dsh-auth-private=a')&&!v.cookie.includes('=b')),true);
});

for(const retirement of ['native delivery','periodic recheck'])test('native multiplexed streams stay with their account and preserve replacement channels on '+retirement,async t=>{
 const website=await mkdtemp(join(tmpdir(),'personal-ws-'));await writeFile(join(website,'index.html'),'<h1>Public</h1>');
 const valid=new Set(['metaontoos_session=a','metaontoos_session=b']);let identityOutage=false,administration=true;const stopped=[];
 const backend=createServer((req,res)=>{if(req.url==='/api/auth/logout')valid.delete(req.headers.cookie);res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');});await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 const native=createServer(),nativeWss=new WebSocketServer({server:native});await new Promise(r=>native.listen(0,'127.0.0.1',r));let nativeConnections=0;
 nativeWss.on('connection',(ws,req)=>{nativeConnections++;const owner=req.headers.cookie.includes('dsh-auth-private=a')?'a':'b';ws.on('message',raw=>{const frame=JSON.parse(raw.toString());if(frame.type==='open')ws.send(JSON.stringify({type:'item',streamId:frame.streamId,value:{owner}}));});});
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const verify=async cookie=>{if(identityOutage)throw Object.assign(new Error('unavailable'),{status:503});if(!valid.has(cookie))throw Object.assign(new Error('denied'),{status:401});const id=cookie.at(-1);return {user:{id,principalId:id,email:id+'@example.test',label:id},capabilities:{dshAdmin:administration},expiresAt:new Date(Date.now()+60000).toISOString()};};
 const config={origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport',authMode:'account'},broker=createRuntimeBroker({config,origin,workspaceId:'workspace',verify});
 const pool={ensure:async owner=>({id:owner.accountId,origin:'http://127.0.0.1:'+native.address().port,authority:new URL(origin).host,cookie:'dsh-auth-private='+owner.accountId}),close:async()=>{},stop:async owner=>stopped.push(owner)};
 const gateway=await mod.createPersonalGateway({config,origin,workspaceId:'workspace',websiteRoot:website,pool,broker,recheckMs:0});server.on('request',gateway.handler);server.on('upgrade',gateway.upgrade);
 t.after(async()=>{await gateway.close();await broker.close();for(const ws of nativeWss.clients)ws.terminate();await new Promise(r=>nativeWss.close(r));await Promise.all([native,server,backend].map(s=>new Promise(r=>s.close(r))));await rm(website,{recursive:true,force:true});});
 const connect=(id,match=id)=>new Promise((resolve,reject)=>{const ws=new WebSocket(origin.replace('http:','ws:')+'/api/remote.mux?accountMatch='+match,{headers:{Cookie:'metaontoos_session='+id,Origin:origin}});ws.once('open',()=>resolve(ws));ws.once('error',reject);});
 const next=ws=>new Promise(r=>ws.once('message',data=>r(JSON.parse(data.toString()))));
 const a=await connect('a'),b=await connect('b');
 const resultA=next(a);a.send(JSON.stringify({type:'open',streamId:'same-id',endpoint:'session/follow',payload:{args:{request:{sessionId:'same-session'}}}}));assert.equal((await resultA).value.owner,'a');
 const resultB=next(b);b.send(JSON.stringify({type:'open',streamId:'same-id',endpoint:'session/follow',payload:{args:{request:{sessionId:'same-session'}}}}));assert.equal((await resultB).value.owner,'b');
 const injected=await connect('a');const injectedResult=next(injected);injected.send(JSON.stringify({type:'open',streamId:'output-only',endpoint:'session/control',payload:{args:{sessionId:'own'}}}));await injectedResult;
 const closedInjection=new Promise(r=>injected.once('close',r));injected.send(JSON.stringify({type:'item',streamId:'output-only',value:{type:'dangerous-input'}}));assert.equal(await closedInjection,1008);
 const rejectedA=new Promise(r=>{const listen=data=>{const value=JSON.parse(data.toString());if(value.streamId==='forbidden'){a.off('message',listen);r(value);}};a.on('message',listen);});
 a.send(JSON.stringify({type:'open',streamId:'forbidden',endpoint:'pluginManager/install',payload:{args:{}}}));
 const rejected=await rejectedA;assert.equal(rejected.type,'error');assert.equal(rejected.error.code,'NATIVE_STREAM_FORBIDDEN');assert.equal(a.readyState,WebSocket.OPEN);assert.equal(b.readyState,WebSocket.OPEN);
 a.send(JSON.stringify({type:'cancel',streamId:'forbidden'}));await new Promise(r=>setTimeout(r,50));assert.equal(a.readyState,WebSocket.OPEN,'the client cancel for a rejected logical stream must not close the mux');
 const before=nativeConnections;await assert.rejects(connect('b','a'));assert.equal(nativeConnections,before);
 const closedB=new Promise(r=>b.once('close',r));assert.equal((await fetch(origin+'/metaontoos-platform/auth/logout',{method:'POST',headers:{Cookie:'metaontoos_session=b',Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,200);await closedB;
 assert.equal((await fetch(origin+'/api/session/list',{method:'POST',headers:{Cookie:'metaontoos_session=b',Origin:origin,'X-MetaOntoOS-Account-Match':'b','Content-Type':'application/json'},body:'{}'})).status,401);
 const again=await connect('a');const temporaryClose=new Promise(r=>again.once('close',r));identityOutage=true;await gateway.recheck();await temporaryClose;
 identityOutage=false;const recovered=await connect('a');recovered.close();
 const admin=await connect('a');const outcome=new Promise(resolve=>{admin.once('message',()=>resolve('stale-message'));admin.once('close',()=>resolve('closed'));});
 await broker.suspend('metaontoos_session=a');broker.resume('metaontoos_session=a');await broker.resolve('metaontoos_session=a');const replacement=await connect('a');const replacementResult=new Promise(resolve=>{replacement.on('message',data=>{const value=JSON.parse(data);if(value.streamId==='new-login')resolve(value);});replacement.once('close',()=>resolve({closed:true}));});if(retirement==='periodic recheck')await gateway.recheck();for(const ws of nativeWss.clients)ws.send(JSON.stringify({type:'item',streamId:'admin-event',value:{configuration:'must-not-deliver'}}));
 assert.equal(await outcome,'closed','an old login channel must never deliver another native event');assert.ok(stopped.some(owner=>owner.administration===true));
 replacement.send(JSON.stringify({type:'open',streamId:'new-login',endpoint:'session/follow',payload:{args:{request:{sessionId:'same-session'}}}}));assert.equal((await replacementResult).value?.owner,'a','retiring an old channel must preserve the replacement activation channel');
});

test('stream forwarding reuses the local grant between periodic backend checks',async t=>{
 const website=await mkdtemp(join(tmpdir(),'personal-ws-local-'));await writeFile(join(website,'index.html'),'<h1>Public</h1>');
 const native=createServer(),nativeWss=new WebSocketServer({server:native});await new Promise(r=>native.listen(0,'127.0.0.1',r));
 nativeWss.on('connection',ws=>{ws.on('message',raw=>{const frame=JSON.parse(raw.toString());if(frame.type==='open')ws.send(JSON.stringify({type:'item',streamId:frame.streamId,value:{ok:true}}));});});
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let verifications=0;
 const verify=async cookie=>{verifications++;if(cookie!=='metaontoos_session=a')throw Object.assign(new Error('denied'),{status:401});return {user:{id:'a',principalId:'a',email:'a@example.test',label:'a'},expiresAt:new Date(Date.now()+60000).toISOString()};};
 const config={origin:'http://127.0.0.1:9',token:'private-transport',authMode:'account'},broker=createRuntimeBroker({config,origin,workspaceId:'workspace',verify});
 const runtime={id:'a',origin:'http://127.0.0.1:'+native.address().port,authority:new URL(origin).host,cookie:'dsh-auth-private=a'};
 const pool={ensure:async()=>runtime,stop:async()=>{},invalidate:()=>{},close:async()=>{}};
 const gateway=await mod.createPersonalGateway({config,origin,workspaceId:'workspace',websiteRoot:website,pool,broker,recheckMs:0});
 server.on('request',gateway.handler);server.on('upgrade',gateway.upgrade);
 t.after(async()=>{await gateway.close();await broker.close();for(const ws of nativeWss.clients)ws.terminate();await new Promise(r=>nativeWss.close(r));await Promise.all([native,server].map(s=>new Promise(r=>s.close(r))));await rm(website,{recursive:true,force:true});});
 const ws=await new Promise((resolve,reject)=>{const socket=new WebSocket(origin.replace('http:','ws:')+'/api/remote.mux?accountMatch=a',{headers:{Cookie:'metaontoos_session=a',Origin:origin}});socket.once('open',()=>resolve(socket));socket.once('error',reject);});
 const before=verifications;
 for(let index=0;index<20;index++)ws.send(JSON.stringify({type:'open',streamId:'local-'+index,endpoint:'session/follow',payload:{args:{request:{sessionId:'same-session'}}}}));
 ws.send(JSON.stringify({type:'open',streamId:'speech-local',endpoint:'speech/follow',payload:{args:{}}}));
 ws.send(JSON.stringify({type:'open',streamId:'jobs-local',endpoint:'job/list',payload:{args:{request:{sessionId:'same-session'}}}}));
 await new Promise(r=>setTimeout(r,200));
 assert.equal(verifications,before,'multiplexed frames must not each trigger another identity round trip');
 assert.equal(ws.readyState,WebSocket.OPEN,'the official voice-input stream must not retire the shared connection');
 await broker.suspend('metaontoos_session=a');broker.resume('metaontoos_session=a');await broker.resolve('metaontoos_session=a');
 const closed=new Promise(r=>ws.once('close',r));
 for(const socket of nativeWss.clients)socket.send(JSON.stringify({type:'item',streamId:'local-0',value:{private:'must-not-deliver'}}));
 assert.ok([1006,1008].includes(await closed),'local capability rotation must still retire an old channel immediately');
});

test('a deep workbench link redirects to the workbench entry instead of the chat shell',async t=>{
  const f=await boundaryFixture(t);
  f.onNative((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
  const page=await f.raw('/workbench/data/assets?tab=relations',{Accept:'text/html'});
  assert.equal(page.status,303);
  assert.equal(page.location,'/workbench?panel=metaontoos-center-DATA&tab=relations');
  assert.equal(f.hits.native.length,0);
  const asset=await f.raw('/workbench/assets/index-abc123.js',{Accept:'text/html'});
  assert.equal(asset.status,200);
  assert.equal(f.hits.native.at(-1).url,'/workbench/assets/index-abc123.js');
});

test('each workbench center deep link keeps its target panel and unrelated query',async t=>{
  const f=await boundaryFixture(t);
  for(const [path,panel] of [
    ['/workbench/ontology/model','metaontoos-center-ONTO'],
    ['/workbench/ai/knowledge?scope=all','metaontoos-center-AI'],
    ['/workbench/application/proposals','metaontoos-center-APP'],
    ['/workbench/shared/policies','metaontoos-center-SHARED'],
  ]){
    const page=await f.raw(path,{Accept:'text/html'});
    assert.equal(page.status,303,path);
    const location=new URL(page.location,'http://runtime.local');
    assert.equal(location.pathname,'/workbench',path);
    assert.equal(location.searchParams.get('panel'),panel,path);
    if(path.includes('?scope=all'))assert.equal(location.searchParams.get('scope'),'all',path);
    if(path.startsWith('/workbench/ai/'))assert.equal(location.searchParams.get('area'),'knowledge',path);
  }
  assert.equal(f.hits.native.length,0);
});

test('an expired deep link sends the browser to login with a session-expired reason',async t=>{
  const f=await boundaryFixture(t);
  const page=await f.raw('/workbench/data/assets',{cookie:'expired',Accept:'text/html'});
  assert.equal(page.status,303);
  assert.equal(page.location,'/login?reason=session-expired');
  assert.equal(f.hits.native.length,0);
});

test('the dev inspector probe answers a controlled 404 instead of starting a runtime',async t=>{
  const f=await boundaryFixture(t);
  const probe=await f.raw('/api/experimental-inspector/bootstrap');
  assert.equal(probe.status,404);
  assert.equal(JSON.parse(probe.body).code,'EXPERIMENTAL_ROUTE_UNAVAILABLE');
  assert.equal(f.hits.native.length,0);
});

test('official dsh runtime panel reads with the session cookie and no account-match header',async t=>{
  const f=await boundaryFixture(t);
  for(const endpoint of ['/metaontoos-platform/dsh-runtime','/metaontoos-platform/dsh-version']){
    const response=await f.raw(endpoint,{match:null});
    assert.equal(response.status,200,endpoint);
    assert.equal(f.hits.native.at(-1).url,endpoint);
    assert.match(f.hits.native.at(-1).cookie,/metaontoos_session=a/);
  }
});

test('dsh runtime rejects a forged account-match instead of silently ignoring it',async t=>{
  const f=await boundaryFixture(t);
  for(const endpoint of ['/metaontoos-platform/dsh-runtime','/metaontoos-platform/dsh-version']){
    const response=await f.raw(endpoint,{match:'b'});
    assert.equal(response.status,409,endpoint);
    assert.equal(JSON.parse(response.body).code,'ACCOUNT_CHANGED');
    assert.equal(f.hits.native.length,0);
  }
});

test('official shell boot probes are forwarded to the owning runtime instead of being refused',async t=>{
  const f=await boundaryFixture(t);
  for(const endpoint of ['remoteConnection/status','web/listProviders']){
    const response=await f.raw('/api/'+endpoint,{method:'POST','Content-Type':'application/json',body:JSON.stringify({type:'client-request',rpcId:'boot',method:endpoint,payload:{args:{}}})});
    assert.equal(response.status,200,endpoint);
    assert.equal(f.hits.native.at(-1).url,'/api/'+endpoint);
  }
});

test('a refused method or forbidden method explains the next step instead of asking for a retry',async t=>{
  const f=await boundaryFixture(t);
  const method=await f.raw('/api/llm/listProviders',{method:'PUT'});
  assert.equal(method.status,405);
  const refused=JSON.parse(method.body);
  assert.match(refused.message,/没有在此工作台开放|联系管理员开启对应能力/);
  assert.doesNotMatch(refused.message,/。。|PERSONAL_RUNTIME_UNAVAILABLE/);
  const forbidden=await f.raw('/api/settings/replace',{method:'POST','Content-Type':'application/json',body:JSON.stringify({type:'client-request',rpcId:'r1',method:'settings/replace',payload:{args:{}}})});
  assert.equal(forbidden.status,403);
  const denied=JSON.parse(forbidden.body);
  assert.equal(denied.code,'NATIVE_METHOD_FORBIDDEN');
  assert.match(denied.message,/没有执行此操作的权限|联系管理员调整授权/);
  assert.doesNotMatch(denied.message,/。。|PERSONAL_RUNTIME_UNAVAILABLE/);
});

test('signing out from a plain link clears the session cookie and revokes the backend session',async t=>{
  const f=await boundaryFixture(t);
  f.valid.add('live');
  const out=await f.raw('/metaontoos-platform/auth/logout',{method:'GET',cookie:'live'});
  assert.equal(out.status,303);
  assert.ok(out.location.endsWith('/login?reason=signed-out'));
  assert.ok(out.cookies.some(value=>/^metaontoos_session=;/.test(value)&&/Max-Age=0/.test(value)));
  assert.ok(!f.valid.has('live'));
});
