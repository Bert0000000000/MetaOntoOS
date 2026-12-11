import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createOntologyApiHandler, readOntologyApiConfig } from '../src/ontology-api-host.mjs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
async function instance(handler) { const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`}; }
const prefix='/metaontoos-platform/ontology-api';

// Phase 4: the legacy preview/lineage routes have no product consumer and are removed from both the
// backend and this host allowlist; the proxy must answer 404 without contacting the backend.
test('removed legacy preview and lineage routes are not proxied',async t=>{
  let upstreamHits=0;const upstream=await instance((_req,res)=>{upstreamHits++;res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  for(const path of ['/modeling/preview','/lineage']){
    const response=await fetch(origin+prefix+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{"request":{"objectId":"object"}}'});
    assert.equal(response.status,404,path);
  }
  assert.equal(upstreamHits,0,'removed routes must never reach the backend');
});
test('removed mirror and local-sources read routes are not proxied',async t=>{
  let hits=0;const upstream=await instance((_req,res)=>{hits++;res.writeHead(200,{'Content-Type':'application/json'});res.end('{"objects":[]}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  for(const path of ['/mirror','/modeling/local-sources','/modeling/local-sources/object-one']){
    assert.equal((await fetch(origin+prefix+path)).status,404,path);
    assert.equal((await fetch(origin+prefix+path+'?objectId=one')).status,400,path+' must not accept query parameters');
  }
  assert.equal((await fetch(origin+prefix+'/modeling/local-sources',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,404);
  assert.equal(hits,0,'removed routes must never reach the backend');
});
test('registration context reads cross the authorized host with only the controlled account identity',async t=>{
  const seen=[];const upstream=await instance((req,res)=>{seen.push({path:req.url,method:req.method,cookie:req.headers.cookie,auth:req.headers.authorization,workspace:req.headers['x-workspace-id']});res.writeHead(200,{'Content-Type':'application/json'});res.end('{"model":{"modelId":"supply","version":"1"}}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token',authMode:'account'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  const response=await fetch(origin+prefix+'/modeling/registration-context',{headers:{Cookie:'dsh_fixture=official; metaontoos_session=fixture-session',Authorization:'Bearer caller','X-Workspace-Id':'spoof'}});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{model:{modelId:'supply',version:'1'}});
  const typed=await fetch(origin+prefix+'/modeling/registration-context?typeId=ot-mfg-0001',{headers:{Cookie:'metaontoos_session=fixture-session'}});
  assert.equal(typed.status,200,'ADR 0024 type identity is forwarded to the registration head');
  assert.deepEqual(seen.map(request=>request.path),['/api/ontology/modeling/registration-context','/api/ontology/modeling/registration-context?typeId=ot-mfg-0001']);
  assert.ok(seen.every(request=>request.method==='GET'&&request.cookie==='metaontoos_session=fixture-session'&&request.auth==='Bearer private-server-token'&&request.workspace===undefined));
  assert.equal((await fetch(origin+prefix+'/modeling/registration-context',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,405);
  assert.equal(seen.length,2);
});

test('the documented draft status filter is forwarded while unknown read filters stay rejected',async t=>{
  const seen=[];const upstream=await instance((req,res)=>{seen.push({path:req.url,method:req.method});res.writeHead(200,{'Content-Type':'application/json'});res.end('[]');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  // A-F-03: the backend documents and answers GET /api/ontology/drafts?status=draft; the host refused
  // every query string with 400, so the same read succeeded straight but failed through the host.
  const filtered=await fetch(origin+prefix+'/drafts?status=draft');
  assert.equal(filtered.status,200);
  assert.deepEqual(seen,[{path:'/api/ontology/drafts?status=draft',method:'GET'}]);
  for(const path of ['/drafts?workspace=another','/drafts?status=','/drafts?status=draft&status=archived','/modeling/registration-context?modelId=other']){
    assert.equal((await fetch(origin+prefix+path)).status,400,path);
  }
  assert.equal(seen.length,1,'a rejected filter must never reach the backend');
});
test('the retired ordinary model read, publish and mirror routes are 404; only the explicit archive read is proxied',async t=>{
 const seen=[];const upstream=await instance(async(req,res)=>{let body='';for await(const part of req)body+=part;seen.push({path:req.url,method:req.method,body});res.writeHead(200,{'Content-Type':'application/json'});res.end('{"schemaVersion":1,"revision":4,"updatedAt":"2026-11-10T00:00:00Z","source":"database","model":{}}');});t.after(()=>upstream.server.close());
 let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
 for(const [method,path,body] of [['GET','/mirror'],['POST','/model/publish','{"revision":3}'],['PUT','/model','{"revision":3}'],['POST','/import','{"revision":0}']]){
  const options=method==='GET'?{}:{method,headers:{Origin:origin,'Content-Type':'application/json'},body};
  assert.equal((await fetch(origin+prefix+path,options)).status,404,`${method} ${path} must not be proxied`);
 }
 // A-F-03: the retired ordinary model read is not merely absent; the host must answer with the same
 // 410 LEGACY_MODEL_READ_RETIRED contract the backend publishes instead of a misleading 404.
 const retired=await fetch(origin+prefix+'/model',{headers:{Origin:origin}});
 assert.equal(retired.status,410);
 const retiredBody=await retired.json();
 assert.equal(retiredBody.code,'LEGACY_MODEL_READ_RETIRED');
 assert.match(retiredBody.message,/已退役/);
 assert.equal(seen.length,0,'retired routes must never reach the backend');
 assert.equal((await fetch(origin+prefix+'/archive/model')).status,200);
 assert.deepEqual(seen,[{path:'/api/ontology/archive/model',method:'GET',body:''}]);
});
test('authorized asynchronous recognition start is forwarded without exposing the private service identity',async t=>{
 let seen;const upstream=await instance(async(req,res)=>{for await(const _ of req){}seen={path:req.url,token:req.headers.authorization};res.writeHead(200,{'Content-Type':'application/json'});res.end('{"id":"task-one","status":"running"}');});t.after(()=>upstream.server.close());
 let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
 const response=await fetch(origin+prefix+'/recognition/tasks/task-one/start',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{"revision":0}'});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:'task-one',status:'running'});assert.equal(seen.path,'/api/ontology/recognition/tasks/task-one/start');assert.equal(seen.token,'Bearer private-server-token');
});
test('unauthenticated and hostile-origin mutations never reach the backend',async t=>{
  let requests=0; const upstream=await instance((_req,res)=>{requests++;res.end('{}');});t.after(()=>upstream.server.close());
  let authenticated=false,origin;
  const handler=createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>authenticated?undefined:401,origin:()=>origin});
  const proxy=await instance(handler);origin=proxy.url;t.after(()=>proxy.server.close());
  assert.equal((await fetch(proxy.url+prefix+'/model')).status,401);
  authenticated=true;
  assert.equal((await fetch(proxy.url+prefix+'/drafts',{method:'POST',headers:{Origin:'https://hostile.example','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal(requests,0);
});
test('same-origin authorized proxy adds only private service credential and returns JSON',async t=>{
  let seen;
  const upstream=await instance(async(req,res)=>{let body='';for await(const part of req)body+=part;seen={url:req.url,auth:req.headers.authorization,scope:req.headers['x-workspace-id'],body};res.writeHead(200,{'Content-Type':'application/json','X-Private-Token':'must-not-forward'});res.end('{"schemaVersion":1,"revision":2}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  const response=await fetch(proxy.url+prefix+'/archive/model',{headers:{Authorization:'Bearer untrusted-client','X-Workspace-Id':'another'}});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{schemaVersion:1,revision:2});assert.equal(response.headers.get('X-Private-Token'),null);
  assert.equal(seen.url,'/api/ontology/archive/model');assert.equal(seen.auth,'Bearer private-server-token');assert.equal(seen.scope,undefined);assert.equal(seen.body,'');
});
test('unknown paths, method mismatch, excessive payload and no configuration fail closed',async t=>{
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:'http://127.0.0.1:1',token:'private-server-token'},authorize:()=>undefined,origin:()=>origin,maxBytes:64}));origin=proxy.url;t.after(()=>proxy.server.close());
  assert.equal((await fetch(origin+prefix+'/drafts?workspace=other')).status,400);
  assert.equal((await fetch(origin+prefix+'/model',{method:'DELETE',headers:{Origin:origin}})).status,404,'the retired model read is not proxied at all');
  assert.equal((await fetch(origin+prefix+'/archive/model',{method:'DELETE',headers:{Origin:origin}})).status,405,'the archive read is strictly GET');
  assert.equal((await fetch(origin+prefix+'/recognition/tasks/task-one/draft',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'x'.repeat(65)})).status,413);
  const noConfig=await instance(createOntologyApiHandler({config:null,authorize:()=>undefined,origin:()=>origin}));t.after(()=>noConfig.server.close());
  assert.equal((await fetch(noConfig.url+prefix+'/model')).status,503);
});
test('only the read-only registration context modeling route is forwarded, preserving private identity binding',async t=>{
  const seen=[];const upstream=await instance(async(req,res)=>{let body='';for await(const part of req)body+=part;seen.push({url:req.url,body:body?JSON.parse(body):null,authorization:req.headers.authorization});res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  // Phase 5 Slice 4: the legacy modeling write routes (command/check/import/publish) are retired
  // from the product host; the read-only registration head remains.
  for(const path of ['command','check','preview']) assert.equal((await fetch(origin+prefix+'/modeling/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,404,path);
  assert.equal((await fetch(origin+prefix+'/modeling/registration-context')).status,200);
  assert.equal(seen.at(-1).url,'/api/ontology/modeling/registration-context');
  assert.equal(seen.at(-1).authorization,'Bearer private-server-token');
  assert.equal((await fetch(origin+prefix+'/modeling/registration-context?modelId=other')).status,400);
  assert.equal((await fetch(origin+prefix+'/modeling/registration-context',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,405);
  assert.equal(seen.length,1);
  assert.equal((await fetch(origin+prefix+'/modeling/arbitrary',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,404);
  assert.equal((await fetch(origin+prefix+'/modeling/command?workspace=other',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,400,'query parameters are rejected before route matching');
});

test('private account settings select server mode without returning provider credentials', async t => {
  const root = await mkdtemp(join(tmpdir(), 'metaontoos-host-config-'));
  const previous = process.env.METAONTOOS_ONTOLOGY_CONFIG;
  const file = join(root, 'fixture.json');
  process.env.METAONTOOS_ONTOLOGY_CONFIG = file;
  t.after(async () => { if (previous === undefined) delete process.env.METAONTOOS_ONTOLOGY_CONFIG; else process.env.METAONTOOS_ONTOLOGY_CONFIG = previous; await rm(root, { recursive: true, force: true }); });
  const privateConfig = { port: 3104, apiToken: 'fixture-server-credential-that-is-long-enough', workspaceId: 'workspace', operatorId: 'operator', auth: { url: 'https://provider.example', anonKey: 'fixture-anon-key', serviceRoleKey: 'fixture-service-key', bootstrapEmail: 'admin@example.com', bootstrapTokenHash: 'fixture-hash' } };
  await writeFile(file, JSON.stringify(privateConfig));
  assert.deepEqual(await readOntologyApiConfig(root), { origin: 'http://127.0.0.1:3104', token: 'fixture-server-credential-that-is-long-enough', workspaceId: 'workspace', authMode: 'account' });
  await writeFile(file, JSON.stringify({ ...privateConfig, auth: null }));
  await assert.rejects(readOntologyApiConfig(root), /configuration/i);
  delete privateConfig.auth;
  await writeFile(file, JSON.stringify(privateConfig));
  assert.deepEqual(await readOntologyApiConfig(root), { origin: 'http://127.0.0.1:3104', token: 'fixture-server-credential-that-is-long-enough', workspaceId: 'workspace' });
});

test('account ontology proxy forwards only the controlled business cookie and preserves backend denial', async t => {
  let seen;
  const upstream = await instance((req, res) => { seen = { auth: req.headers.authorization, cookie: req.headers.cookie, user: req.headers['x-user-id'] }; res.writeHead(req.headers.cookie ? 200 : 401, { 'Content-Type': 'application/json', Authorization: 'fixture-provider-token' }); res.end(req.headers.cookie ? '{"objects":[]}' : '{"message":"session required"}'); });
  t.after(() => upstream.server.close());
  const host = await instance(createOntologyApiHandler({ config: { origin: upstream.url, token: 'fixture-transport', authMode: 'account' }, authorize: () => undefined, origin: 'unused' }));
  t.after(() => host.server.close());
  const response = await fetch(host.url + prefix + '/archive/model', { headers: { Cookie: 'dsh_fixture=official; metaontoos_session=fixture-session; other=discard', Authorization: 'Bearer caller', 'X-User-Id': 'spoof' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('authorization'), null);
  assert.deepEqual(seen, { auth: 'Bearer fixture-transport', cookie: 'metaontoos_session=fixture-session', user: undefined });
  assert.equal((await fetch(host.url + prefix + '/archive/model', { headers: { Cookie: 'dsh_fixture=official' } })).status, 401);
  assert.equal((await fetch(host.url + prefix + '/archive/model', { headers: { Cookie: 'metaontoos_session=one; metaontoos_session=two' } })).status, 401);
});

test('account business mutations forward only their validated same origin to the strict API guard', async t => {
  let origin;
  const upstream = await instance((req, res) => { res.writeHead(req.headers.origin === origin ? 200 : 403, { 'Content-Type': 'application/json' }); res.end('{}'); });
  t.after(() => upstream.server.close());
  const host = await instance(createOntologyApiHandler({ config: { origin: upstream.url, token: 'fixture-transport', authMode: 'account' }, authorize: () => undefined, origin: () => origin })); origin = host.url;
  t.after(() => host.server.close());
  assert.equal((await fetch(origin + prefix + '/recognition/tasks', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: 'metaontoos_session=fixture-session' }, body: '{}' })).status, 200);
});

test('recognition upload and prepare use an extended upstream timeout', async t => {
  const upstream = await instance(async (req, res) => {
    for await (const _ of req) {}
    await new Promise(resolve => setTimeout(resolve, 300));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"status":"parsed"}');
  });
  t.after(() => upstream.server.close());
  let origin;
  const host = await instance(createOntologyApiHandler({
    config: { origin: upstream.url, token: 'fixture-transport' },
    authorize: () => undefined,
    origin: () => origin,
    timeoutMs: 40,
    uploadTimeoutMs: 1500,
  }));
  origin = host.url;
  t.after(() => host.server.close());
  for (const path of ['/recognition/tasks', '/recognition/tasks/t1/prepare']) {
    const response = await fetch(origin + prefix + path, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{"files":[{"name":"a.csv","base64":"YQ=="}]}',
    });
    assert.equal(response.status, 200, path + ' ' + await response.text());
  }
});
