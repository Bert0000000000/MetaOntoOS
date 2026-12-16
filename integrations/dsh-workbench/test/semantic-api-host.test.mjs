import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createSemanticApiHandler,registerSemanticApiHost} from '../src/semantic-api-host.mjs';
const prefix='/metaontoos-platform/semantic-data-api',kernel='/metaontoos-platform/ontology-kernel-api';
async function listen(t,handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});return{server,url:`http://127.0.0.1:${server.address().port}`};}
async function fixture(t,config={authMode:'account'},options={}){
 const seen=[];let origin,status=200,payload='{}',admitted=true,hook;
 const upstream=await listen(t,async(req,res)=>{let body='';for await(const p of req)body+=p;seen.push({url:req.url,headers:req.headers,body});if(hook)return hook(req,res);res.writeHead(status,{'Content-Type':'application/json','Set-Cookie':'private=hidden'});res.end(payload);});
 const host=await listen(t,createSemanticApiHandler({config:{origin:upstream.url,token:'private-host',...config},authorize:()=>admitted?undefined:401,origin:()=>origin,...options}));origin=host.url;
 return{origin,seen,admit:v=>{admitted=v;},upstream:fn=>{hook=fn;},respond:(s,p)=>{status=s;payload=p;},get:(path,headers={})=>fetch(origin+prefix+path,{headers:{Cookie:'dsh=private; metaontoos_session=current; other=private',...headers}}),post:(value,headers={})=>fetch(origin+kernel+'/commands',{method:'POST',headers:{Origin:origin,Cookie:'metaontoos_session=current','Content-Type':'application/json',...headers},body:JSON.stringify(value)})};
}
test('semantic proxy forwards fixed routes with only the server token and unique verified session transport',async t=>{
 const f=await fixture(t);for(const path of ['/status','/catalog','/objects?modelId=supply&version=1&page=1&pageSize=20','/objects?modelId=supply&version=1&search=%E8%AE%BE%E5%A4%87','/relations?modelId=supply&version=1','/objects/%E8%AE%BE%E5%A4%87%20A?revision=2','/paths?modelId=supply&version=1&from=a&to=b','/paths?modelId=supply&version=1&from=a&to=b&maxDepth=4&limit=20&dataRevision=3'])assert.equal((await f.get(path)).status,200,path);
 for(const x of f.seen){assert.equal(x.headers.authorization,'Bearer private-host');assert.equal(x.headers.cookie,'metaontoos_session=current');assert.equal(x.headers['x-workspace-id'],undefined);}
 assert.equal(f.seen[5].url,'/api/data/semantic/objects/%E8%AE%BE%E5%A4%87%20A?revision=2');
 for(const s of [401,403,409,503]){f.respond(s,'{"code":"SEMANTIC_FAILURE"}');assert.equal((await f.get('/status')).status,s);}
});
test('semantic detail forwards the typed instance disambiguator only on its matching endpoint',async t=>{
 // L-01: object ids are unique per type and relation ids per owner type. Once legacy single-key
 // rows are migrated, callers that already know the type can still resolve an ambiguous id without
 // guessing from whichever row happens to be found first. The host must not widen the envelope to
 // arbitrary or cross-endpoint query fields.
 const f=await fixture(t);
 assert.equal((await f.get('/objects/device-1?revision=2&typeId=thing-a')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/objects/device-1?revision=2&typeId=thing-a');
 assert.equal((await f.get('/relations/link-1?revision=1&ownerTypeId=thing-a')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/relations/link-1?revision=1&ownerTypeId=thing-a');
 const before=f.seen.length;
 for(const path of ['/objects/device-1?ownerTypeId=thing-a','/relations/link-1?typeId=thing-a','/relations/link-1?ownerTypeId=..','/objects/device-1?revision=1&typeId=thing-a&typeId=thing-b','/objects/device-1?revision=1&typeId=thing-a&workspaceId=other'])assert.equal((await f.get(path)).status,400,path);
 assert.equal(f.seen.length,before);
});
test('semantic proxy publishes the contract API version on every answer and passes an upstream value through',async t=>{
 const f=await fixture(t);
 // C-39: the contract requires X-MetaOntoOS-Api-Version on every /api/data/semantic and
 // /api/ontology/kernel answer. Direct backend calls carried it, the host stripped it, so the
 // workbench could not pin the version it was reading. Refusals are versioned too.
 assert.equal((await f.get('/status')).headers.get('x-metaontoos-api-version'),'1');
 assert.equal((await f.get('/catalog')).headers.get('x-metaontoos-api-version'),'1');
 assert.equal((await f.get('/objects?modelId=m')).status,400);
 assert.equal((await f.get('/objects?modelId=m')).headers.get('x-metaontoos-api-version'),'1');
 f.admit(false);
 assert.equal((await f.get('/status')).status,401);
 assert.equal((await f.get('/status')).headers.get('x-metaontoos-api-version'),'1');
 f.admit(true);
 f.upstream((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json','X-MetaOntoOS-Api-Version':'7'});res.end('{}');});
 assert.equal((await f.get('/status')).headers.get('x-metaontoos-api-version'),'7');
 f.upstream((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json','X-MetaOntoOS-Api-Version':'7'});res.end('{"state":"committed","operationId":"op","receipt":{"kind":"putObject","entityId":"o","revision":1}}');});
 const posted=await f.post({operationId:'op',expectedRevision:0,kind:'putObject',payload:{objectId:'o',typeId:'thing',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},values:{}}});
 assert.equal(posted.status,200);assert.equal(posted.headers.get('x-metaontoos-api-version'),'7');
});
test('semantic proxy preserves a bounded upstream Retry-After on rate-limited responses',async t=>{
 const f=await fixture(t);
 f.upstream((_req,res)=>{res.writeHead(429,{'Content-Type':'application/json','Retry-After':'60'});res.end('{"code":"RATE_LIMITED"}');});
 const limited=await f.get('/status');assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'60');
 f.upstream((_req,res)=>{res.writeHead(429,{'Content-Type':'application/json','Retry-After':'-1'});res.end('{"code":"RATE_LIMITED"}');});
 const invalid=await f.get('/status');assert.equal(invalid.status,429);assert.equal(invalid.headers.get('retry-after'),null);
});
test('semantic proxy rejects preview, missing or duplicate sessions, spoofed identities and noncanonical routes before dispatch',async t=>{
 const f=await fixture(t);for(const h of [{Cookie:''},{Cookie:'metaontoos_session=a; metaontoos_session=b'},{'X-Workspace-Id':'other'},{'X-Forwarded-Host':'other'},{Origin:'https://foreign.test'},{'Sec-Fetch-Site':'cross-site'}])assert.ok([400,401,403].includes((await f.get('/status',h)).status));
 for(const path of ['/objects','/objects?modelId=a&version=1&page=1&page=2','/objects?modelId=a&version=1&%70age=1','/objects?modelId=a&version=1&pageSize=51','/objects?modelId=a&version=1&principalId=foreign','/objects?modelId=a&version=1&search=','/objects?modelId=a&version=1&search='+encodeURIComponent('搜'.repeat(101)),'/objects?modelId=a&version=1&search=%0A','/status?','/objects/%61','/objects/a%2fb','/objects/a?revision=01','/objects/a?revision=1&revision=2','/paths','/paths?modelId=a&version=1&from=a','/paths?modelId=a&version=1&from=a&to=a','/paths?modelId=a&version=1&from=a&to=b&maxDepth=5','/paths?modelId=a&version=1&from=a&to=b&limit=21','/paths?modelId=a&version=1&from=a&to=b&principalId=foreign','/paths?modelId=a&modelId=b&version=1&from=a&to=b'])assert.ok([400,404].includes((await f.get(path)).status),path);
 const traversal=await new Promise((resolve,reject)=>{const req=request(f.origin,{path:prefix+'/objects/../status',headers:{Cookie:'metaontoos_session=current'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();});assert.equal(traversal,400);assert.equal(f.seen.length,0);
 const preview=await fixture(t,{authMode:undefined});assert.equal((await preview.get('/status')).status,503);assert.equal(preview.seen.length,0);
});
test('kernel commands require same-origin bounded exact envelopes and retain unknown receipts',async t=>{
 const f=await fixture(t),command={operationId:'op',expectedRevision:0,kind:'putObject',payload:{objectId:'o',typeId:'thing',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},values:{name:'one'}}};
 f.respond(200,'{"state":"unknown","operationId":"op","reconciliationRequired":true}');const r=await f.post(command);assert.equal(r.status,200);assert.equal((await r.json()).state,'unknown');
 assert.deepEqual(JSON.parse(f.seen[0].body),command);assert.equal(f.seen[0].headers.origin,f.origin);
 for(const c of [{...command,workspaceId:'foreign'},{...command,payload:{...command.payload,principalId:'foreign'}},{...command,kind:'cypher'},{...command,expectedRevision:-1},{...command,payload:{text:'x'.repeat(256*1024)}}])assert.ok([400,413].includes((await f.post(c)).status));
 assert.equal((await f.post(command,{Origin:''})).status,403);assert.equal(f.seen.length,1);
 f.respond(200,'{"value":"'+'x'.repeat(2*1024*1024)+'"}');assert.equal((await f.get('/status')).status,502);
});
test('object release command is whitelisted and its receipt names the model revision',async t=>{
 const f=await fixture(t);
 const command={operationId:'release-op',expectedRevision:22,kind:'publishObjectRelease',payload:{modelId:'m',objectId:'thing',version:'1.1',source:{modelId:'m',version:'2',revision:23},release:{objectId:'thing',version:'1.1',snapshot:{}}}};
 const receipt={state:'committed',operationId:'release-op',receipt:{kind:'publishObjectRelease',entityId:'m',revision:23}};
 f.respond(200,JSON.stringify(receipt));const ok=await f.post(command);assert.equal(ok.status,200);assert.deepEqual(await ok.json(),receipt);assert.deepEqual(JSON.parse(f.seen.at(-1).body),command);
 for(const bad of [{...receipt,receipt:{...receipt.receipt,entityId:'other'}},{...receipt,receipt:{...receipt.receipt,kind:'publishModel'}},{...receipt,receipt:{...receipt.receipt,revision:22}}]){
  f.respond(200,JSON.stringify(bad));assert.deepEqual(await(await f.post(command)).json(),{state:'unknown',operationId:'release-op',reconciliationRequired:true});
 }
});
test('kernel adoption command is whitelisted and its receipt must name the recognition task',async t=>{
 const f=await fixture(t);
 const command={operationId:'adopt-op',expectedRevision:3,kind:'adoptRecognitionCandidates',payload:{modelId:'m',taskId:'task-1',expectedModelRevision:3,candidates:[{candidateId:'c1',decision:'adopt',mode:'create'},{candidateId:'c2',decision:'skip'}]}};
 const receipt={state:'committed',operationId:'adopt-op',receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:10}};
 f.respond(200,JSON.stringify(receipt));const ok=await f.post(command);assert.equal(ok.status,200);assert.deepEqual(await ok.json(),receipt);assert.deepEqual(JSON.parse(f.seen.at(-1).body),command);
 // A committed adoption receipt reports the recognition task and the internal outbox revision, not
 // the model command's expectedRevision+1; a receipt naming another task is not trusted.
 for(const bad of [{...receipt,receipt:{...receipt.receipt,entityId:'task-2'}},{...receipt,receipt:{...receipt.receipt,kind:'publishModel'}},{...receipt,receipt:{...receipt.receipt,revision:0}}]){
  f.respond(200,JSON.stringify(bad));assert.deepEqual(await(await f.post(command)).json(),{state:'unknown',operationId:'adopt-op',reconciliationRequired:true});
 }
});
const catalogRef={modelId:'supply',version:'1',digest:'a'.repeat(64)};
const catalogModel=(overrides={})=>({model:catalogRef,active:true,objectTypes:[],relationTypes:[],...overrides});
const catalogBody=models=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models});
test('semantic catalog forwards the additive workspace marker and rejects an untruthful marker',async t=>{
 const f=await fixture(t);
 const marked=catalogBody([catalogModel({model:{...catalogRef,modelId:'other'},activeInModel:true,workspaceActive:false}),catalogModel({activeInModel:true,workspaceActive:true})]);
 f.respond(200,JSON.stringify(marked));const response=await f.get('/catalog');assert.equal(response.status,200);assert.deepEqual(await response.json(),marked,'the optional marker fields must reach the workbench unchanged');
 const legacy=catalogBody([catalogModel()]);f.respond(200,JSON.stringify(legacy));const old=await f.get('/catalog');assert.equal(old.status,200);assert.deepEqual(await old.json(),legacy,'older catalogs without marker fields still forward unchanged');
 for(const models of [
  [catalogModel({workspaceActive:'yes'})],
  [catalogModel({workspaceActive:true,active:false})],
  [catalogModel({activeInModel:'yes'})],
  [catalogModel({activeInModel:false,active:true})],
  [catalogModel({activeInModel:true,workspaceActive:true}),catalogModel({model:{...catalogRef,modelId:'other'},activeInModel:true,workspaceActive:true})],
 ]){f.respond(200,JSON.stringify(catalogBody(models)));assert.equal((await f.get('/catalog')).status,502,JSON.stringify(models));}
});
test('semantic registration mounts both prefixes with existing connection guard',async()=>{const routes=[];await registerSemanticApiHost({connection:{requestRejection:()=>401},webServer:{port:56653,register:r=>{routes.push(r);}},effect:f=>f()},{config:null});assert.deepEqual(routes.map(r=>r.path),[prefix,kernel]);});

test('mapping host routes are fixed, revision-only and validate original materialization receipts',async t=>{
 const f=await fixture(t),id='11111111-1111-4111-8111-111111111111',operationId='mapping-'+id;
 const send=(path,value)=>fetch(f.origin+prefix+'/mapping'+path,{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'},body:JSON.stringify(value)});
 assert.equal((await f.get('/mapping/context')).status,200);assert.equal((await f.get('/mapping/runs?page=1&pageSize=20')).status,200);assert.equal((await f.get('/mapping/runs?page=1&pageSize=20&datasetId='+'a'.repeat(64)+'&status=blocked')).status,200);assert.equal((await f.get('/mapping/runs/'+id)).status,200);
 const receipt={state:'committed',operationId,receipt:{kind:'materializeObjects',entityId:id,revision:1}};f.respond(200,JSON.stringify(receipt));assert.deepEqual(await(await send('/runs/'+id+'/apply',{revision:0})).json(),receipt);assert.equal(f.seen.at(-1).url,'/api/data/semantic/mapping/runs/'+id+'/apply');
 const count=f.seen.length;const digestA='a'.repeat(64),digestB='b'.repeat(64);for(const path of ['/runs?page=0','/runs?page=1&page=2','/context?x=1','/runs/not-uuid','/runs/'+id+'/retry','/runs?datasetId=bad','/runs?status=bogus','/runs?datasetId='+digestA+'&datasetId='+digestB])assert.equal((await f.get('/mapping'+path)).status,400,path);
 for(const body of [{revision:0,rows:[]},{revision:0,operationId:'forged'},{revision:-1}])assert.equal((await send('/runs/'+id+'/apply',body)).status,400);assert.equal(f.seen.length,count);
 for(const bad of [{...receipt,operationId:'other'},{...receipt,receipt:{...receipt.receipt,revision:2}},{...receipt,receipt:{...receipt.receipt,kind:'putObject'}}]){f.respond(200,JSON.stringify(bad));assert.deepEqual(await(await send('/runs/'+id+'/reconcile',{revision:0})).json(),{state:'unknown',operationId,reconciliationRequired:true});}
 f.respond(409,JSON.stringify({code:'REVOKED'}));assert.equal((await send('/runs/'+id+'/apply',{revision:0})).status,409);
 f.upstream((_req,res)=>{res.writeHead(403,{'Content-Type':'text/html'});res.end('denied');});assert.equal((await send('/runs/'+id+'/apply',{revision:0})).status,403,'explicit upstream HTTP rejection remains known even if its body is invalid');
 f.upstream((_req,res)=>res.destroy());const before=f.seen.length;assert.deepEqual(await(await send('/runs/'+id+'/apply',{revision:0})).json(),{state:'unknown',operationId,reconciliationRequired:true});assert.equal(f.seen.length,before+1);
});

test('dispatched commands with a lost or malformed upstream receipt stay unknown and are never retried',async t=>{
 const command={operationId:'unknown-operation',expectedRevision:0,kind:'publishModel',payload:{modelId:'m',version:'1'}};
 for(const failure of ['disconnect','timeout','malformed']){
  const f=await fixture(t,{authMode:'account'},{timeoutMs:40});
  if(failure==='disconnect')f.upstream((_req,res)=>res.destroy());else if(failure==='timeout')f.upstream(()=>{});else f.respond(200,'invalid-json');
  const response=await f.post(command);assert.equal(response.status,200,failure);assert.deepEqual(await response.json(),{state:'unknown',operationId:command.operationId,reconciliationRequired:true});assert.equal(f.seen.length,1);
 }
});

test('semantic proxy rejects namespaced identity headers before forwarding any read or write',async t=>{
 const f=await fixture(t);for(const name of ['X-Metaontoos-Principal','X-Metaontoos-Workspace','X-Metaontoos-Role','X-Identity','X-Metaontoos-Identity'])assert.equal((await f.get('/status',{[name]:'foreign'})).status,400,name);assert.equal(f.seen.length,0);
});
test('semantic proxy uses the same Unicode identifier limits as the backend',async t=>{
 const f=await fixture(t);assert.equal((await f.get('/objects/a%C2%85b')).status,400);assert.equal((await f.get('/objects/'+encodeURIComponent('😀'.repeat(65)))).status,400);assert.equal(f.seen.length,0);assert.equal((await f.get('/objects/'+encodeURIComponent('😀'.repeat(64)))) .status,200);
});
test('kernel command envelope keeps 256 KiB for every kind except a whole-model saveModel',async t=>{
 const f=await fixture(t),envelope=(kind,filler)=>({operationId:'big-op',expectedRevision:0,kind,payload:{modelId:'m',version:'1',definition:{filler}}});
 f.respond(200,JSON.stringify({state:'unknown',operationId:'big-op',reconciliationRequired:true}));
 const large=envelope('saveModel','x'.repeat(200*1024));assert.equal((await f.post(large)).status,200);assert.ok(f.seen[0].body.length>65536);assert.equal(f.seen.length,1);
 // Issue #97: this workspace's 41-object model is 294,360 B; the proxy must pass it through.
 const model=envelope('saveModel','x'.repeat(294*1024));assert.equal((await f.post(model)).status,200);assert.ok(f.seen[1].body.length>256*1024,'a real whole-model save reaches the backend');assert.equal(f.seen.length,2);
 const oversized=envelope('saveModel','x'.repeat(4*1024*1024));assert.equal((await f.post(oversized)).status,413);assert.equal(f.seen.length,2,'an oversized envelope never reaches the backend');
 const put={operationId:'put-op',expectedRevision:0,kind:'putObject',payload:{objectId:'o',typeId:'t',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},values:{note:'x'.repeat(300*1024)}}};
 const rejected=await f.post(put);assert.equal(rejected.status,413);assert.equal((await rejected.json()).message,'请求超过 256 KiB。');assert.equal(f.seen.length,2,'a non-saveModel command over 256 KiB never reaches the backend');
});
test('unconfirmable 2xx command receipts reconcile the original operation instead of reporting another commit',async t=>{
 const command={operationId:'requested-op',expectedRevision:3,kind:'putObject',payload:{objectId:'requested-object',typeId:'thing',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},values:{}}};
 const receipt={kind:'putObject',entityId:'requested-object',revision:4},committed={state:'committed',operationId:command.operationId,receipt},unknown={state:'unknown',operationId:command.operationId,reconciliationRequired:true};
 const invalid=[{},null,[],{...committed,operationId:'another-op'},{...committed,receipt:{...receipt,kind:'putRelation'}},{...committed,receipt:{...receipt,entityId:'another-object'}},{...committed,receipt:{...receipt,revision:3}},{...committed,receipt:{...receipt,revision:5}},{...committed,receipt:{...receipt,revision:1.5}},{...committed,receipt:{...receipt,private:'hidden'}},{state:'committed',operationId:command.operationId},{...unknown,reconciliationRequired:false},{...unknown,operationId:'another-op'},{state:'rejected',operationId:command.operationId},{state:'conflict',operationId:command.operationId,code:'REVISION_CONFLICT',actualRevision:-1},{state:'success',operationId:command.operationId},{...committed,private:'hidden'}];
 const f=await fixture(t);for(const [index,value]of invalid.entries()){f.respond(200,JSON.stringify(value));const response=await f.post(command);assert.equal(response.status,200);assert.deepEqual(await response.json(),unknown,JSON.stringify(value));assert.equal(f.seen.length,index+1,'never retry a dispatched command');}
});
test('validated command receipts preserve each command kind, business result and explicit non-success upstream HTTP',async t=>{
 const f=await fixture(t),ref={modelId:'m',version:'1',digest:'a'.repeat(64)};
 for(const [kind,payload,entityId]of [['saveModel',{modelId:'m',version:'1',objectTypes:[],relationTypes:[]},'m'],['publishModel',{modelId:'m',version:'1'},'m'],['putObject',{objectId:'o',typeId:'thing',model:ref,values:{}},'o'],['putRelation',{relationId:'r',typeId:'link',model:ref,authority:{kind:'platform'},participants:[]},'r']]){
  const command={operationId:'op:'+kind,expectedRevision:3,kind,payload},result={state:'committed',operationId:command.operationId,receipt:{kind,entityId,revision:4}};
  f.respond(201,JSON.stringify(result));const response=await f.post(command);assert.equal(response.status,201);assert.deepEqual(await response.json(),result);
 }
 const command={operationId:'business-op',expectedRevision:0,kind:'publishModel',payload:{modelId:'m',version:'1'}};
 for(const result of [{state:'rejected',operationId:command.operationId,code:'INVALID_DEFINITION'},{state:'conflict',operationId:command.operationId,code:'REVISION_CONFLICT'},{state:'conflict',operationId:command.operationId,code:'REVISION_CONFLICT',actualRevision:0},{state:'unknown',operationId:command.operationId,reconciliationRequired:true}]){f.respond(200,JSON.stringify(result));const response=await f.post(command);assert.equal(response.status,200);assert.deepEqual(await response.json(),result);}
 for(const status of [401,403,409,422,503]){const error={code:'EXPLICIT_BACKEND_ERROR',message:'请求未通过后端守卫'};f.respond(status,JSON.stringify(error));const response=await f.post(command);assert.equal(response.status,status);assert.deepEqual(await response.json(),error);}
 assert.equal(f.seen.length,13);
});

test('idempotent publish receipts preserve already only when revision pins the published record',async t=>{
 const f=await fixture(t),command={operationId:'pub-again',expectedRevision:3,kind:'publishModel',payload:{modelId:'m',version:'1'}};
 const result={state:'committed',operationId:'pub-again',receipt:{kind:'publishModel',entityId:'m',revision:3},already:true};
 f.respond(200,JSON.stringify(result));const response=await f.post(command);assert.equal(response.status,200);assert.deepEqual(await response.json(),result);
 for(const bad of [{...result,receipt:{...result.receipt,revision:4}},{...result,already:false},{...result,kind:'saveModel'}]){f.respond(200,JSON.stringify(bad));assert.deepEqual(await(await f.post(command)).json(),{state:'unknown',operationId:'pub-again',reconciliationRequired:true});}
});
test('mapping host accepts asset-bound preflight plans and rejects malformed asset identities',async t=>{
 const f=await fixture(t),id='11111111-1111-4111-8111-111111111111';
 const send=(path,value)=>fetch(f.origin+prefix+'/mapping'+path,{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'},body:JSON.stringify(value)});
 const assetId='a'.repeat(64)+'.t.'+Buffer.from('sheet','utf8').toString('base64url');
 const plan={datasetId:'b'.repeat(64),sourceRunId:id,model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'column-1',fields:[]};
 f.respond(200,JSON.stringify({id}));
 assert.equal((await send('/checks',{requestId:id,plan:{...plan,assetId,assetRevision:2}})).status,200);
 for(const bad of [{...plan,assetId:'bad',assetRevision:2},{...plan,assetId,assetRevision:-1},{...plan,assetId}])assert.equal((await send('/checks',{requestId:id,plan:bad})).status,400);
});

test('mapping host accepts composite identities, rule selections and relation property columns',async t=>{
 const f=await fixture(t),id='11111111-1111-4111-8111-111111111111';
 const send=(path,value)=>fetch(f.origin+prefix+'/mapping'+path,{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'},body:JSON.stringify(value)});
 const relation={relationId:'bom',foreignKeyColumnId:'c3',targetTypeId:'material',targetIdentityColumnId:'c4',values:[{propertyId:'quantity',columnId:'c5',conversion:'number'},{propertyId:'effective',columnId:'c6',conversion:'date'}]};
 const plan={datasetId:'b'.repeat(64),sourceRunId:id,model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnIds:['c1','c2'],fields:[{propertyId:'p',columnId:'c1',conversion:'string'}],ruleIds:['rule-1'],relations:[relation]};
 f.respond(200,JSON.stringify({id}));
 assert.equal((await send('/checks',{requestId:id,plan})).status,200);
 for(const bad of [
  {...plan,identityColumnIds:['c1','c1']},
  {...plan,relations:[{...relation,values:[{propertyId:'quantity',columnId:'c5',conversion:'nope'}]}]},
  {...plan,relations:[{...relation,values:[{propertyId:'quantity',columnId:'c5',conversion:'number'},{propertyId:'quantity',columnId:'c6',conversion:'number'}]}]},
 ])assert.equal((await send('/checks',{requestId:id,plan:bad})).status,400,'malformed relation or identity must be rejected before dispatch');
 assert.equal(f.seen.length,1);
});

test('mapping host scopes runs by a canonical asset identity',async t=>{
 const f=await fixture(t),good='a'.repeat(64)+'.t.'+Buffer.from('sheet','utf8').toString('base64url');
 f.respond(200,JSON.stringify({items:[],page:1,pageSize:20,total:0}));
 assert.equal((await f.get('/mapping/runs?page=1&pageSize=20&assetId='+good)).status,200);
 for(const query of ['?assetId=bad','?assetId='+'a'.repeat(64)+'.d.x','?assetId='+'a'.repeat(64)+'.t.%20'])assert.equal((await f.get('/mapping/runs?page=1&pageSize=20'+query)).status,400,query);
 assert.equal(f.seen.length,1);
});

test('mapping host exposes a bounded asset coverage summary',async t=>{
 const f=await fixture(t),id='a'.repeat(64)+'.t.'+Buffer.from('sheet','utf8').toString('base64url');
 f.respond(200,JSON.stringify({items:[{assetId:id,typeId:'product',status:'committed',issueCount:0,updatedAt:'2026-10-26T03:27:39.000Z'}]}));
 assert.equal((await f.get('/mapping/coverage?assetIds='+encodeURIComponent(id))).status,200);
 for(const query of ['','?assetIds=bad','?assetIds='+encodeURIComponent(id+','+id),'?x=1'])assert.equal((await f.get('/mapping/coverage'+query)).status,400,query);
 assert.equal(f.seen.length,1);
});

test('activateModel host accepts a pointer receipt at the target revision and rejects malformed receipts',async t=>{
 const f=await fixture(t),command={operationId:'activate-1',expectedRevision:3,kind:'activateModel',payload:{modelId:'m',version:'1'}};
 const committed={state:'committed',operationId:command.operationId,receipt:{kind:'activateModel',entityId:'m',revision:9}};
 f.respond(200,JSON.stringify(committed));assert.deepEqual(await(await f.post(command)).json(),committed);
 for(const [operationId,receipt]of [['activate-zero',{...committed.receipt,revision:0}],['activate-other',{...committed.receipt,entityId:'other'}]])f.respond(200,JSON.stringify({...committed,operationId,receipt})),assert.deepEqual(await(await f.post({...command,operationId})).json(),{state:'unknown',operationId,reconciliationRequired:true});
});

const activeWorkspace='workspace',activeDigest='a'.repeat(64);
const activeDefinition={modelId:activeWorkspace,version:'22',objectTypes:[{id:'orders',properties:[]}],relationTypes:[],sections:{source:{schemaVersion:2,working:{objects:[],relations:[]},semantics:{items:[]},releases:[]}}};
const activeRecord={definition:activeDefinition,revision:23,status:'published',digest:activeDigest};
const activeDirectory=(items,totalPages=1)=>({engine:'neo4j',dataRevision:'11',authorizationRevision:'3',items,pagination:{page:1,pageSize:50,total:items.length,totalPages}});
const activeEntry=(overrides={})=>({modelId:activeWorkspace,version:'22',digest:activeDigest,revision:23,status:'published',active:true,...overrides});
async function activeModelFixture(t,{directory=activeDirectory([activeEntry()]),record=activeRecord,status=200}={}){
 const f=await fixture(t,{authMode:'account',workspaceId:activeWorkspace});
 f.upstream((req,res)=>{
  const url=new URL(req.url,'http://host.invalid');
  if(url.pathname!=='/api/ontology/kernel/models/active'){res.writeHead(404,{'Content-Type':'application/json'});res.end('{"message":"unexpected"}');return;}
  const typeId=url.searchParams.get('typeId')??activeWorkspace;
  const entry=directory.items.find(item=>item.modelId===typeId&&item.active===true&&item.status==='published');
  if(!entry&&status===200){res.writeHead(404,{'Content-Type':'application/json'});res.end('{"message":"no active model"}');return;}
  res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(record));
 });
 return f;
}
const activeGet=(f,path='/models/active')=>fetch(f.origin+kernel+path,{headers:{Cookie:'metaontoos_session=current'}});
test('active model adapter reads the exact kernel pointer with the bound workspace identity',async t=>{
 const f=await activeModelFixture(t);
 const response=await activeGet(f);assert.equal(response.status,200);
 const text=await response.text();assert.deepEqual(JSON.parse(text),activeRecord);
 assert.deepEqual(f.seen.map(s=>s.url),['/api/ontology/kernel/models/active']);
 for(const seen of f.seen){assert.equal(seen.headers.authorization,'Bearer private-host');assert.equal(seen.headers.cookie,'metaontoos_session=current');assert.equal(seen.headers['x-workspace-id'],undefined);}
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal(text.includes('private-host'),false);
});
test('an absent active pointer is a 404 without any directory scan',async t=>{
 const f=await activeModelFixture(t,{directory:activeDirectory([])});
 assert.equal((await activeGet(f)).status,404);
 assert.equal(f.seen.length,1);
});
test('active model adapter fails closed without guessing the workspace model',async t=>{
 const absent=await activeModelFixture(t,{directory:activeDirectory([])});assert.equal((await activeGet(absent)).status,404);assert.equal(absent.seen.length,1);
 const unbound=await fixture(t,{authMode:'account'});assert.equal((await activeGet(unbound)).status,503);assert.equal(unbound.seen.length,0);
 const denied=await activeModelFixture(t,{status:403});assert.equal((await activeGet(denied)).status,403);
 const brokenUpstream=await fixture(t,{authMode:'account',workspaceId:activeWorkspace});brokenUpstream.respond(503,'{"code":"SEMANTIC_UNAVAILABLE"}');assert.equal((await activeGet(brokenUpstream)).status,502);
});
test('active model adapter rejects malformed identities, queries, methods and inconsistent records',async t=>{
 const f=await activeModelFixture(t);
 assert.equal((await activeGet(f,'/models/active?modelId=other')).status,400);
 assert.equal((await activeGet(f,'/models/active?workspaceId=other')).status,400);
 assert.equal((await fetch(f.origin+kernel+'/models/active',{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'},body:'{}'})).status,405);
 assert.equal(f.seen.length,0);
 for(const record of [
  {...activeRecord,definition:{...activeDefinition,modelId:'other-model'}},
  {...activeRecord,status:'draft'},
 ]){const invalid=await activeModelFixture(t,{record});assert.equal((await activeGet(invalid)).status,502,JSON.stringify(record));}
 const noSession=await activeModelFixture(t);assert.equal((await fetch(noSession.origin+kernel+'/models/active')).status,401);
});

const supplyDigest='b'.repeat(64);
const supplyDefinition={modelId:'supply',version:'22',objectTypes:[{id:'supply',properties:[]}],relationTypes:[]};
const supplyRecord={definition:supplyDefinition,revision:23,status:'published',digest:supplyDigest};
const supplyEntry=(overrides={})=>({modelId:'supply',version:'22',digest:supplyDigest,revision:23,status:'published',active:true,...overrides});

test('active model adapter accepts an explicit type identity (ADR 0024)',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 f.upstream((req,res)=>{
  const payload=req.url==='/api/ontology/kernel/models/active?typeId=supply'?supplyRecord:null;
  res.writeHead(payload===null?404:200,{'Content-Type':'application/json'});res.end(payload===null?'{}':JSON.stringify(payload));
 });
 const response=await activeGet(f,'/models/active?typeId=supply');
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),supplyRecord);
 assert.deepEqual(f.seen.map(s=>s.url),['/api/ontology/kernel/models/active?typeId=supply']);
 const missing=await activeGet(f,'/models/active?typeId=other');
 assert.equal(missing.status,404);
});

test('a page or path read may name its identity with typeId and resolves or pins the type version',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 const pageBody=JSON.stringify({items:[],model:{modelId:'supply',version:'22',digest:supplyDigest},dataRevision:'1',authorizationRevision:'1',pagination:{page:1,pageSize:20,total:0,totalPages:1}});
 f.upstream((req,res)=>{
  if(req.url==='/api/ontology/kernel/models/active?typeId=supply'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(supplyRecord));return;}
  res.writeHead(200,{'Content-Type':'application/json'});res.end(req.url.startsWith('/api/data/semantic/objects')?pageBody:'{"paths":[],"truncated":false}');
 });
 assert.equal((await f.get('/objects?typeId=supply&page=1&pageSize=20')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/objects?modelId=supply&version=22&page=1&pageSize=20');
 const before=f.seen.length;
 assert.equal((await f.get('/objects?typeId=supply&typeVersion=21&page=1')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/objects?modelId=supply&version=21&page=1');
 assert.equal(f.seen.length,before+1,'an explicit typeVersion skips the directory read');
 assert.equal((await f.get('/paths?typeId=supply&from=a&to=b')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/paths?modelId=supply&version=22&from=a&to=b');
 assert.equal((await f.get('/objects?modelId=legacy&version=3&typeId=thing')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/objects?modelId=legacy&version=3&typeId=thing','the legacy model shape is forwarded unchanged');
});

test('type identity queries reject ambiguous or malformed combinations before dispatch',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 for(const path of [
  '/objects?typeId=supply&version=1',
  '/objects?modelId=m&version=1&typeVersion=2',
  '/objects?typeVersion=1',
  '/objects?typeId=supply&typeId=other&page=1',
  '/objects?modelId=m&version=1&typeVersion=2&typeId=thing',
  '/paths?typeId=supply&from=a&to=b&typeVersion=1&modelId=m',
  '/paths?typeId=supply&from=a',
  '/models/active?typeId=supply&modelId=x',
  '/models/active?typeId=bad%20id',
 ])assert.equal((await f.get(path)).status,400,path);
 assert.equal(f.seen.length,0,'invalid identities never reach the upstream kernel');
});

const tableDigest='c'.repeat(64);
const tableBody=modelId=>JSON.stringify({model:{modelId,version:'22',digest:tableDigest},dataRevision:'1',columns:[{id:'objectId',name:'对象ID',type:'string'}],rows:[{row:1,values:['o-1']}],total:1});
function tableUpstream(record=supplyRecord){
 return(req,res)=>{
  if(req.url.startsWith('/api/ontology/kernel/models/active')){
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(record));return;
  }
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(tableBody(req.url.includes('modelId=ot-ret-0052')?'ot-ret-0052':'supply'));
 };
}
test('a table read may name its type and is rewritten to the backend model contract',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 f.upstream(tableUpstream());
 const read=await f.get('/table?typeId=supply&limit=100&offset=0');
 assert.equal(read.status,200);assert.deepEqual(await read.json(),JSON.parse(tableBody('supply')));
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/table?modelId=supply&version=22&typeId=supply&limit=100&offset=0','a table keeps the type it projects');
 const before=f.seen.length;
 assert.equal((await f.get('/table?typeId=supply&typeVersion=21&limit=10')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/table?modelId=supply&version=21&typeId=supply&limit=10');
 assert.equal(f.seen.length,before+1,'an explicit typeVersion skips the directory read');
 assert.equal((await f.get('/table?modelId=legacy&version=3&typeId=thing&offset=5')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/table?modelId=legacy&version=3&typeId=thing&offset=5','the legacy model shape is forwarded unchanged');
});
test('a type listed past the tenth directory page resolves through the exact active pointer, not a page walk',async t=>{
 // ADR 0024: this workspace lists 612 versions over 13 pages of 50, so the old fixed ten-page
 // window reported real types (ot-ret-0052, ot-tel-0247) as missing. The kernel now exposes the
 // exact per-type pointer, so the identity costs one request instead of a whole-directory walk.
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 const lateRecord={definition:{modelId:'ot-ret-0052',version:'3',objectTypes:[{id:'ot-ret-0052',name:'零售退货单',properties:[]}],relationTypes:[]},revision:4,status:'published',digest:tableDigest};
 f.upstream((req,res)=>{
  const url=new URL(req.url,'http://host.invalid'),json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
  if(url.pathname==='/api/ontology/kernel/models/active'&&url.searchParams.get('typeId')==='ot-ret-0052')return json(200,lateRecord);
  if(url.pathname==='/api/data/semantic/table'){res.writeHead(200,{'Content-Type':'application/json'});res.end(tableBody('ot-ret-0052'));return;}
  json(404,{message:'unexpected'});
 });
 assert.equal((await f.get('/table?typeId=ot-ret-0052&limit=1000')).status,200);
 const directoryReads=f.seen.filter(seen=>seen.url.startsWith('/api/ontology/kernel/models?'));
 assert.equal(directoryReads.length,0,'a type identity never triggers a whole-directory walk');
 assert.equal(f.seen.filter(seen=>seen.url==='/api/ontology/kernel/models/active?typeId=ot-ret-0052').length,1);
 assert.equal(f.seen.at(-1).url,'/api/data/semantic/table?modelId=ot-ret-0052&version=3&typeId=ot-ret-0052&limit=1000');
 const activeStart=f.seen.length;
 const active=await activeGet(f,'/models/active?typeId=ot-ret-0052');
 assert.equal(active.status,200);assert.deepEqual(await active.json(),lateRecord);
 assert.equal(f.seen.slice(activeStart).length,1);
});
test('an unreadable active pointer fails explicitly instead of reporting a missing type',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 f.respond(503,'{"code":"SEMANTIC_UNAVAILABLE"}');
 assert.equal((await f.get('/table?typeId=ot-ret-0052&limit=10')).status,502);
 assert.equal((await activeGet(f,'/models/active?typeId=ot-ret-0052')).status,502);
 assert.equal(f.seen.length,2,'an unreadable pointer is refused, not retried as a missing type');
});
test('table queries reject unbounded windows and ambiguous identities before dispatch',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:'workspace'});
 for(const path of [
  '/table',
  '/table?typeId=supply&limit=0',
  '/table?typeId=supply&limit=1001',
  '/table?typeId=supply&offset=-1',
  '/table?typeId=supply&offset=1.5',
  '/table?typeId=supply&page=1',
  '/table?modelId=m&typeId=t',
  '/table?version=1&typeId=t',
  '/table?modelId=m&version=1&typeVersion=2',
  '/table?typeId=supply&typeId=other',
  '/table?typeId=supply&principalId=foreign',
  '/table?typeId=supply&dataRevision=01',
  '/table?typeId=bad%20id',
 ])assert.equal((await f.get(path)).status,400,path);
 assert.equal(f.seen.length,0,'invalid table queries never reach the upstream kernel');
 const post=await fetch(f.origin+prefix+'/table?typeId=supply&limit=10',{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'},body:'{}'});
 assert.equal(post.status,405);assert.equal(f.seen.length,0);
});
test('additive object type names reach the workbench and are ignored by active-model selection',async t=>{
 const f=await fixture(t,{authMode:'account',workspaceId:activeWorkspace});
 const directory=activeDirectory([activeEntry({objectTypeId:activeWorkspace,objectTypeName:'订单'})]);
 f.upstream((req,res)=>{const payload=req.url.startsWith('/api/ontology/kernel/models?')?directory:req.url==='/api/ontology/kernel/models/active'?activeRecord:null;res.writeHead(payload===null?404:200,{'Content-Type':'application/json'});res.end(payload===null?'{}':JSON.stringify(payload));});
 assert.deepEqual(await(await activeGet(f,'/models?page=1&pageSize=50')).json(),directory,'the directory is forwarded unchanged, including the additive name fields');
 assert.deepEqual(await(await activeGet(f)).json(),activeRecord,'the active-model adapter reads the exact pointer');
});
test('active overview is forwarded read-only as one whole-library payload and rejects queries',async t=>{
 const f=await fixture(t);
 const overview={engine:'neo4j',dataRevision:'17',authorizationRevision:'auth',models:[]};
 f.respond(200,JSON.stringify(overview));
 const response=await fetch(f.origin+kernel+'/models/active-overview',{headers:{Cookie:'metaontoos_session=current'}});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),overview);
 assert.equal(f.seen.length,1);
 assert.equal(f.seen[0].url,'/api/ontology/kernel/models/active-overview');
 assert.equal(f.seen[0].headers.authorization,'Bearer private-host');
 for(const path of ['/models/active-overview?typeId=m','/models/active-overview?page=1','/models/active-overview?']){assert.equal((await fetch(f.origin+kernel+path,{headers:{Cookie:'metaontoos_session=current'}})).status,400,path);}
 assert.equal(f.seen.length,1,'invalid overview queries never reach the upstream kernel');
 const post=await fetch(f.origin+kernel+'/models/active-overview',{method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'},body:'{}'});
 assert.equal(post.status,405);assert.equal(f.seen.length,1);
});
test('model directory forwards one exact modelId filter for per-type version history',async t=>{
 const f=await fixture(t);
 f.respond(200,JSON.stringify({engine:'neo4j',dataRevision:'17',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}}));
 const response=await fetch(f.origin+kernel+'/models?modelId=ot-mfg-0001&page=1&pageSize=20',{headers:{Cookie:'metaontoos_session=current'}});
 assert.equal(response.status,200);
 assert.equal(f.seen.length,1);
 assert.equal(f.seen[0].url,'/api/ontology/kernel/models?modelId=ot-mfg-0001&page=1&pageSize=20');
 for(const path of ['/models?modelId=..','/models?modelId=','/models?modelId=a&modelId=b','/models?modelId=ot-mfg-0001&modelId=ot-agr-0010']){
  assert.equal((await fetch(f.origin+kernel+path,{headers:{Cookie:'metaontoos_session=current'}})).status,400,path);
 }
 assert.equal(f.seen.length,1,'malformed model filters never reach the upstream kernel');
});
