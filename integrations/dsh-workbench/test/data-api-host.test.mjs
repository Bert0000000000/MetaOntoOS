import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

const prefix='/metaontoos-platform/data-api';
const dataset='a'.repeat(64),table=dataset+'.t.TVJQ',document=dataset+'.d';
const update={revision:0,name:'MRP 计划',description:'来自已保存数据',status:'active'};
const source='11111111-1111-4111-8111-111111111111',run='22222222-2222-4222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
const sourceInput={requestId,name:'HTTP 来源',description:'',status:'active',config:{url:'https://erp.example.test/records',method:'POST',query:{tenantId:'source-filter'},body:{workspaceId:'source-filter'},auth:{kind:'none'},recordsPath:'/items',keyPath:'/id',pagination:{kind:'none'}}};
const datasetInput={requestId,name:'接口记录',description:'',sourceId:source,sourceRevision:1,mode:'copy',fields:[{name:'编号',path:'/id'}],status:'active'};
const registration={requestId:'registration-1',taskId:'task-1',taskRevision:0,modelRevision:0,files:[{fileId:'file-1',sheets:['CSV'],includeDocument:false}]};

test('registration POST forwards only task selections with the same session and bounded authority',async t=>{
 const f=await fixture(t),post=(value,extra={},path='/registrations')=>fetch(f.origin+prefix+path,{method:'POST',headers:{Origin:f.origin,'Content-Type':'application/json',Cookie:'metaontoos_session=current',...extra},body:JSON.stringify(value)});
 assert.equal((await post(registration)).status,200);
 assert.equal(f.seen[0].url,'/api/data/registrations');assert.equal(f.seen[0].method,'POST');assert.equal(f.seen[0].cookie,'metaontoos_session=current');assert.deepEqual(JSON.parse(f.seen[0].body),registration);
 const typed={...registration,typeId:'ot-mfg-0001'};
 assert.equal((await post(typed)).status,200,'ADR 0024 type identity reaches the registration executor');
 assert.deepEqual(JSON.parse(f.seen[1].body),typed);
 for(const bad of [{...registration,workspaceId:'other'},{...registration,dataSetId:dataset},{...registration,taskRevision:-1},{...registration,files:[{...registration.files[0],assetRef:{}}]},{...registration,files:[]},{...registration,typeId:'bad id'},{...registration,typeId:'..'}])assert.equal((await post(bad)).status,400);
 assert.equal((await post(registration,{Origin:'https://attacker.test'})).status,403);
 assert.equal((await post(registration,{'X-Workspace-Id':'other'})).status,400);
 assert.equal((await post(registration,{},'/registrations?modelRevision=0')).status,400);
 assert.equal((await f.get('/registrations')).status,405);assert.equal(f.seen.length,2,'only the two valid registrations reached the backend');
});

test('registration forwards optional kernel head revision and digest but rejects malformed values',async t=>{
 const f=await fixture(t),post=value=>fetch(f.origin+prefix+'/registrations',{method:'POST',headers:{Origin:f.origin,'Content-Type':'application/json',Cookie:'metaontoos_session=current'},body:JSON.stringify(value)}),digest='b'.repeat(64);
 const kernelFirst={...registration,modelRevision:12,modelDigest:digest,workspaceRevision:3};
 assert.equal((await post(kernelFirst)).status,200);
 assert.deepEqual(JSON.parse(f.seen[0].body),kernelFirst,'the additive SDK fields pass through unchanged');
 for(const bad of [
  {...kernelFirst,modelDigest:'xyz'},
  {...kernelFirst,modelDigest:'B'.repeat(64)},
  {...kernelFirst,workspaceRevision:-1},
  {...kernelFirst,workspaceRevision:1.5},
  {...kernelFirst,modelDigest:digest,workspaceRevision:3,unknown:true},
 ])assert.equal((await post(bad)).status,400);
});

async function listen(t,handler){
 const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();});
 return {server,url:`http://127.0.0.1:${server.address().port}`};
}
async function fixture(t,options={}){
 const {createDataApiHandler}=await import('../src/data-api-host.mjs');
 const seen=[];let admitted=true,upstreamStatus=200,payload='{}',contentType='application/json',origin,upstreamHook;
 const upstream=await listen(t,async(req,res)=>{
  let body='';for await(const part of req)body+=part;
  seen.push({url:req.url,method:req.method,authorization:req.headers.authorization,cookie:req.headers.cookie,origin:req.headers.origin,operator:req.headers['x-operator-id'],body});
  if(upstreamHook)return upstreamHook(req,res);
  res.writeHead(upstreamStatus,{'Content-Type':contentType,'X-Private-Token':'hidden',Authorization:'must-stay-private','Set-Cookie':'native=hidden'});res.end(payload);
 });
 const host=await listen(t,createDataApiHandler({config:{origin:upstream.url,token:'synthetic-data-transport',authMode:'account'},authorize:()=>admitted?undefined:401,origin:()=>origin,...options}));origin=host.url;
 const get=(path,headers={})=>fetch(origin+prefix+path,{headers:{Cookie:'dsh=private; metaontoos_session=current; other=private',...headers}});
 const put=(path,value=update,headers={})=>fetch(origin+prefix+path,{method:'PUT',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'metaontoos_session=current',...headers},body:typeof value==='string'?value:JSON.stringify(value)});
 const send=(path,method,value,headers={})=>{const body=value===undefined?undefined:typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value);return fetch(origin+prefix+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:'dsh=private; metaontoos_session=current; other=private',Authorization:'Bearer caller',...headers},...(body===undefined?{}:{body})}).catch(error=>{throw new Error(method+' '+path+' ('+(body===undefined?0:Buffer.byteLength(body))+' body bytes)',{cause:error});});};
 return {origin,seen,get,put,send,admit:value=>{admitted=value;},onUpstream:hook=>{upstreamHook=hook;},respond:(status,value,type='application/json')=>{upstreamStatus=status;payload=value;contentType=type;}};
}

test('data proxy maps catalog, detail, rows and CAS update to the backend using only the platform session',async t=>{
 const f=await fixture(t);
 for(const path of ['/assets?page=2&pageSize=50&search=MRP&kind=table&status=active','/assets/'+table,'/assets/'+table+'/rows?page=100&pageSize=100','/assets/'+document+'/rows'])assert.equal((await f.get(path)).status,200,path);
 assert.equal((await f.put('/assets/'+table,update,{Authorization:'Bearer caller'})).status,200);
 assert.deepEqual(f.seen.map(item=>item.url),['/api/data/assets?page=2&pageSize=50&search=MRP&kind=table&status=active','/api/data/assets/'+table,'/api/data/assets/'+table+'/rows?page=100&pageSize=100','/api/data/assets/'+document+'/rows','/api/data/assets/'+table]);
 assert.ok(f.seen.every(item=>item.authorization==='Bearer synthetic-data-transport'&&item.cookie==='metaontoos_session=current'&&item.operator===undefined));
 assert.equal(f.seen.at(-1).origin,f.origin);assert.deepEqual(JSON.parse(f.seen.at(-1).body),update);
 const response=await f.get('/assets');assert.equal(response.headers.get('authorization'),null);assert.equal(response.headers.get('x-private-token'),null);assert.equal(response.headers.get('set-cookie'),null);assert.equal(response.headers.get('cache-control'),'no-store');
 f.respond(403,'{"code":"FORBIDDEN"}');const denied=await f.get('/assets');assert.equal(denied.status,403);assert.deepEqual(await denied.json(),{code:'FORBIDDEN'});
});

test('data proxy enforces host admission and same origin before consuming or dispatching mutations',async t=>{
 const f=await fixture(t);f.admit(false);assert.equal((await f.get('/assets')).status,401);f.admit(true);
 for(const origin of ['https://attacker.test',''])assert.equal((await f.put('/assets/'+table,update,{Origin:origin})).status,403);
 assert.equal((await f.get('/assets',{Origin:'https://attacker.test'})).status,403);
 assert.equal((await f.get('/assets',{'Sec-Fetch-Site':'cross-site'})).status,403);
 for(const header of ['X-User-Id','X-Workspace-Id','X-Operator-Id','X-Principal-Id','X-Tenant-Id','X-Role','X-Forwarded-Host','Forwarded'])assert.equal((await f.get('/assets',{[header]:'spoof'})).status,400,header);
 assert.equal((await f.put('/assets/'+table,update,{'Content-Type':'application/json-evil'})).status,415);
 assert.equal(f.seen.length,0);
});

test('data proxy accepts only canonical asset identities and the four permitted route methods',async t=>{
 const f=await fixture(t);
 const unicode=dataset+'.t.6K6-5aSH';
 assert.equal((await f.get('/assets/'+unicode)).status,200);
 for(const path of ['/assets/'+dataset.toUpperCase()+'.d','/assets/'+dataset+'.t.','/assets/'+dataset+'.t.TQ=','/assets/'+dataset+'.t.TR','/assets/'+dataset+'.t._w','/assets/'+dataset+'.t.AA','/assets/'+dataset+'.t.'+Buffer.from('中'.repeat(201)).toString('base64url'),'/assets/'+dataset+'.anything','/%61ssets','/assets/'+table+'/extra','/assets/'+table+'/rows/'])assert.ok([400,404].includes((await f.get(path)).status),path);
 for(const [path,method]of [['/assets','POST'],['/assets/'+table,'DELETE'],['/assets/'+table+'/rows','PUT']])assert.equal((await fetch(f.origin+prefix+path,{method,headers:{Origin:f.origin,'Content-Type':'application/json'},body:'{}'})).status,405);
 assert.equal(f.seen.length,1);
});

test('data proxy rejects unknown, duplicate, malformed and out of range query parameters',async t=>{
 const f=await fixture(t);
 const catalog=['?workspaceId=other','?operatorId=spoof','?page=1&page=2','?page=1&%70age=2','?page=0','?page=-1','?page=01','?page=1.5','?page=1e2','?page=1%0A','?page=1%0D','?page=1%0D%0A','?pageSize=1%0A','?page=1000001','?pageSize=51','?pageSize=0','?kind=anything','?status=pending','?search='+encodeURIComponent('中'.repeat(201)),'?search=%FF','?search=%','?search=%C0%AF'];
 for(const query of catalog)assert.equal((await f.get('/assets'+query)).status,400,query);
 for(const path of ['/assets/'+table+'?page=1','/assets/'+table+'/rows?search=MRP','/assets/'+table+'/rows?pageSize=101','/assets/'+table+'/rows?page=1&page=1'])assert.equal((await f.get(path)).status,400,path);
 assert.equal((await f.put('/assets/'+table+'?revision=0')).status,400);
 assert.equal(f.seen.length,0);
 assert.equal((await f.get('/assets?page=1000000&pageSize=1&search='+encodeURIComponent('中'.repeat(200))+'&kind=document&status=disabled')).status,200);
 assert.equal((await f.get('/assets/'+table+'/rows?pageSize=100')).status,200);
});

test('data proxy permits only bounded configuration fields and rejects invalid JSON or oversized bodies',async t=>{
 const f=await fixture(t);
 const invalid=['{','null','[]','{}',{...update,workspaceId:'other'},{...update,operatorId:'other'},{...update,revision:-1},{...update,revision:0.5},{...update,revision:Number.MAX_SAFE_INTEGER+1},{...update,name:''},{...update,name:' '},{...update,name:'中'.repeat(121)},{...update,description:'中'.repeat(2001)},{...update,status:'pending'}];
 for(const value of invalid)assert.equal((await f.put('/assets/'+table,value)).status,400,JSON.stringify(value).slice(0,100));
 assert.equal((await f.put('/assets/'+table,' '.repeat(16*1024+1))).status,413);
 assert.equal(f.seen.length,0);
 assert.equal((await f.put('/assets/'+table,{revision:1,name:'中'.repeat(120),description:'中'.repeat(2000),status:'disabled'})).status,200);
});

test('data proxy bounds complete JSON responses to two MiB and refuses invalid upstream representations',async t=>{
 const f=await fixture(t);f.respond(200,'{"value":"'+'x'.repeat(2*1024*1024-12)+'"}');
 assert.equal((await f.get('/assets')).status,200);
 f.respond(200,'{"value":"'+'x'.repeat(2*1024*1024)+'"}');
 const oversized=await f.get('/assets');assert.equal(oversized.status,502);assert.match((await oversized.json()).message,/缩小/);
 f.respond(200,'not JSON');assert.equal((await f.get('/assets')).status,502);
 f.respond(200,'{}','text/html');assert.equal((await f.get('/assets')).status,502);
});

test('legacy data host registration keeps the connection guard and registers the business prefix',async t=>{
 const {registerDataApiHost}=await import('../src/data-api-host.mjs');let route;
 const host=await listen(t,(req,res)=>route.handler(req,res));
 const configured=await registerDataApiHost({connection:{requestRejection:()=>401},webServer:{port:host.server.address().port,register:value=>{route=value;return()=>{};}},effect:effect=>effect()},{packageRoot:'unused',config:{origin:'http://127.0.0.1:1',token:'private'}});
 assert.equal(configured,true);assert.equal(route.kind,'prefix');assert.equal(route.path,prefix);
 assert.equal((await fetch(host.url+prefix+'/assets')).status,401);
});

test('data proxy refuses encoded traversal and absolute request targets without reaching the backend',async t=>{
 const f=await fixture(t);
 for(const path of [prefix+'/assets/%2e%2e',prefix+'/assets/../assets',prefix+'/assets?search=%ED%A0%80',f.origin+prefix+'/assets',prefix+'/assets#hidden']){
  const status=await new Promise((resolve,reject)=>{const req=request(f.origin,{path},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();});
  assert.equal(status,400,path);
 }
 assert.equal(f.seen.length,0);
});

test('integration routes forward exact business requests with only the host token and platform cookie',async t=>{
 const f=await fixture(t);
 const routes=[
  ['/integration/sources','GET'],['/integration/sources','POST',sourceInput],
  ['/integration/sources/'+source,'PUT',{...sourceInput,revision:1}],['/integration/sources/'+source+'/inspect','POST',{revision:1}],
  ['/integration/datasets','GET'],['/integration/datasets','POST',datasetInput],
  ['/integration/datasets/'+dataset,'GET'],['/integration/datasets/'+dataset,'PUT',{...datasetInput,revision:1}],
  ['/integration/datasets/'+dataset+'/runs','POST',{requestId,revision:1,kind:'sync'}],
  ['/integration/datasets/'+dataset+'/rows?runId='+run+'&page=2&pageSize=100','GET'],
  ['/integration/datasets/'+dataset+'/quality-checks','GET'],
  ['/integration/datasets/'+dataset+'/quality-checks','POST',{revision:1}],
  ['/integration/datasets/'+dataset+'/slo-evaluations','GET'],
  ['/integration/datasets/'+dataset+'/slo-evaluations','POST',{revision:1}],
  ['/integration/runs?page=1&pageSize=20&datasetId='+dataset+'&status=succeeded','GET'],
  ['/integration/runs/'+run,'GET'],['/integration/runs/'+run+'/evidence','GET'],
  ['/integration/backfills?page=1&pageSize=20','GET'],
  ['/integration/runs/'+run+'/cancel','POST',{revision:1}],['/integration/runs/'+run+'/resume','POST',{revision:1}],
  ['/integration/imports','POST',{requestId,files:[{name:'orders.csv',base64:Buffer.from('id\nA1').toString('base64')}]}],
 ];
 for(const [path,method,value]of routes){
  const response=await f.send(path,method,value);assert.equal(response.status,200,method+' '+path);await response.text();
 }
 assert.deepEqual(f.seen.map(item=>[item.url,item.method]),routes.map(([path,method])=>['/api/data'+path,method]));
 for(const [index,item]of f.seen.entries()){
  assert.equal(item.authorization,'Bearer synthetic-data-transport');assert.equal(item.cookie,'metaontoos_session=current');assert.equal(item.operator,undefined);
  if(routes[index][2]!==undefined){assert.equal(item.origin,f.origin);assert.deepEqual(JSON.parse(item.body),routes[index][2]);}
 }
 f.respond(409,'{"code":"REVISION_CONFLICT","message":"请读回后重新提交。"}');
 const conflict=await f.send('/integration/sources/'+source,'PUT',{...sourceInput,revision:1});assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,'REVISION_CONFLICT');
 for(const status of [401,403,422,429,503]){f.respond(status,JSON.stringify({code:'DATA_REJECTED'}));const response=await f.get('/integration/datasets');assert.equal(response.status,status);assert.deepEqual(await response.json(),{code:'DATA_REJECTED'});}
});

test('data proxy preserves a bounded upstream Retry-After on rate-limited responses',async t=>{
 const f=await fixture(t);
 f.onUpstream((_req,res)=>{res.writeHead(429,{'Content-Type':'application/json','Retry-After':'3600'});res.end('{"code":"QUOTA_EXCEEDED"}');});
 const limited=await f.get('/integration/datasets');
 assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'3600');
 assert.deepEqual(await limited.json(),{code:'QUOTA_EXCEEDED'});
 f.onUpstream((_req,res)=>{res.writeHead(429,{'Content-Type':'application/json','Retry-After':'soon'});res.end('{"code":"RATE_LIMITED"}');});
 const invalid=await f.get('/integration/datasets');assert.equal(invalid.status,429);assert.equal(invalid.headers.get('retry-after'),null);
});

test('source operation routes forward only fixed operation paths and bounded receipt reads',async t=>{
 const f=await fixture(t),op='op_query',base='/integration/sources/'+source+'/operations/'+op,invoke={revision:1,requestId,input:{sku:'A1'}};
 const routes=[
  [base+'/invoke','POST',invoke],
  [base+'/receipts','GET'],
  [base+'/receipts?page=2&pageSize=20','GET'],
  [base+'/receipts/'+requestId,'GET'],
  [base+'/reconcile','POST',{requestId}],
 ];
 for(const [path,method,value]of routes){const response=await f.send(path,method,value);assert.equal(response.status,200,method+' '+path);await response.text();}
 assert.deepEqual(f.seen.map(item=>[item.url,item.method]),routes.map(([path,method])=>['/api/data'+path,method]));
 assert.ok(f.seen.every(item=>item.authorization==='Bearer synthetic-data-transport'&&item.cookie==='metaontoos_session=current'&&item.operator===undefined));
 assert.deepEqual(JSON.parse(f.seen[0].body),invoke);assert.deepEqual(JSON.parse(f.seen[4].body),{requestId});
 for(const [path,method]of [[base+'/invoke','GET'],[base+'/receipts','POST'],[base+'/receipts/'+requestId,'PUT'],[base+'/reconcile','GET']])assert.equal((await f.send(path,method,method==='GET'?undefined:{})).status,405,method+' '+path);
 for(const path of [
  '/integration/sources/'+source+'/operations/op_bad/invoke',
  '/integration/sources/'+source+'/operations/OP_QUERY/invoke',
  base+'/receipts/not-a-uuid',
  base+'/invoke/extra',
  base+'/receipts/'+requestId+'/extra',
  '/integration/sources/'+source+'/operations/'+op+'/unknown',
 ])assert.equal((await f.get(path)).status,404,path);
 for(const query of ['?page=0','?page=01','?pageSize=21','?pageSize=0','?workspaceId=other','?page=1&page=2','?page=1&extra=1'])assert.equal((await f.get(base+'/receipts'+query)).status,400,query);
 assert.equal((await f.send(base+'/invoke?requestId='+requestId,'POST',invoke)).status,400);
 assert.equal((await f.send(base+'/receipts/'+requestId+'?page=1','GET')).status,400);
 const large=JSON.stringify({revision:1,requestId,input:{value:'x'.repeat(40*1024)}});assert.ok(Buffer.byteLength(large)<64*1024);
 assert.equal((await f.send(base+'/invoke','POST',large)).status,200);
 assert.equal((await f.send(base+'/invoke','POST',JSON.stringify({revision:1,requestId,input:{value:'x'.repeat(70*1024)}}))).status,413);
 for(const identity of ['workspaceId','operatorId','accountId'])assert.equal((await f.send(base+'/invoke','POST',{...invoke,[identity]:'spoof'})).status,400,identity);
 for(const header of ['X-Workspace-Id','X-Operator-Id','X-User-Id'])assert.equal((await f.send(base+'/invoke','POST',invoke,{[header]:'spoof'})).status,400,header);
 assert.equal(f.seen.length,routes.length+1);
});

test('postgres connector routes forward only bounded spec, source, check and discover requests',async t=>{
 const f=await fixture(t),pgSource='44444444-4444-4444-8444-444444444444',pgInput={name:'PG 来源',description:'',status:'active',connector:{type:'postgresql',version:1},config:{host:'127.0.0.1',port:56422,database:'postgres',schema:'public',user:'reader',auth:{kind:'password',credentialRef:'pg-key'},tls:{mode:'disable'}}};
 const routes=[
  ['/integration/connectors','GET'],
  ['/integration/connectors/postgresql/spec','POST',{config:pgInput.config}],
  ['/integration/connectors/postgresql/sources','GET'],
  ['/integration/connectors/postgresql/sources','POST',{...pgInput,requestId}],
  ['/integration/connectors/postgresql/sources/'+pgSource,'PUT',{...pgInput,revision:1}],
  ['/integration/connectors/postgresql/sources/'+pgSource+'/check','POST',{revision:1}],
  ['/integration/connectors/postgresql/sources/'+pgSource+'/discover','POST',{revision:1}],
 ];
 for(const [path,method,value]of routes){const response=await f.send(path,method,value);assert.equal(response.status,200,method+' '+path);await response.text();}
 assert.deepEqual(f.seen.map(item=>[item.url,item.method]),routes.map(([path,method])=>['/api/data'+path,method]));
 assert.ok(f.seen.every(item=>item.authorization==='Bearer synthetic-data-transport'&&item.cookie==='metaontoos_session=current'&&item.operator===undefined));
 assert.deepEqual(JSON.parse(f.seen[3].body),{...pgInput,requestId});assert.deepEqual(JSON.parse(f.seen[6].body),{revision:1});
 for(const [path,method]of [['/integration/connectors','POST'],['/integration/connectors/postgresql/sources/'+pgSource+'/check','GET'],['/integration/connectors/postgresql/sources/'+pgSource,'GET']])assert.equal((await f.send(path,method,method==='GET'?undefined:{})).status,405,method+' '+path);
 for(const path of ['/integration/connectors/postgresql','/integration/connectors/postgresql/sources/not-a-uuid','/integration/connectors/postgresql/sources/'+pgSource+'/rows','/integration/connectors/postgresql/sources/'+pgSource+'/unknown'])assert.equal((await f.get(path)).status,404,path);
 for(const query of ['?revision=1','?workspaceId=other'])assert.equal((await f.get('/integration/connectors'+query)).status,400,query);
 assert.equal((await f.send('/integration/connectors/postgresql/spec','POST',{config:pgInput.config}, {'X-Workspace-Id':'other'})).status,400);
 for(const identity of ['workspaceId','operatorId','accountId','principalId','tenantId'])assert.equal((await f.send('/integration/connectors/postgresql/sources','POST',{...pgInput,requestId,[identity]:'spoof'})).status,400,identity);
 assert.equal(f.seen.length,routes.length);
});

test('notification inbox routes expose only a bounded list and fixed acknowledgement actions',async t=>{
 const f=await fixture(t),id='44444444-4444-4444-8444-444444444444';
 for(const path of ['/notifications','/notifications?limit=20&status=unread&kind=run-failed&cursor=abc_DEF'])assert.equal((await f.get(path)).status,200,path);
 for(const query of ['?limit=101','?limit=0','?limit=1&limit=2','?status=new','?kind=other','?operatorId=x','?cursor=bad%20cursor'])assert.equal((await f.get('/notifications'+query)).status,400,query);
 assert.equal((await f.send('/notifications/read-all','POST',{})).status,200);
 assert.equal((await f.send('/notifications/'+id+'/read','POST',{})).status,200);
 assert.equal((await f.send('/notifications/'+id+'/dismiss','POST',{})).status,200);
 assert.equal((await f.send('/notifications/read-all','POST',{workspaceId:'other'})).status,400);
 assert.equal((await f.send('/notifications/'+id+'/read','GET')).status,405);
 for(const path of ['/notifications/'+'not-a-uuid'+'/read','/notifications/'+id+'/unknown','/notifications/read','/notifications/'+id+'/read/extra'])assert.ok([400,404,405].includes((await f.get(path)).status),path);
 const seen=f.seen.map(item=>item.url);
 for(const path of ['/api/data/notifications','/api/data/notifications/read-all','/api/data/notifications/'+id+'/read','/api/data/notifications/'+id+'/dismiss'])assert.ok(seen.includes(path),path);
 assert.ok(f.seen.every(item=>item.authorization==='Bearer synthetic-data-transport'&&item.operator===undefined));
});

test('integration run list accepts only bounded dataset and status scope',async t=>{
 const f=await fixture(t);f.respond(200,JSON.stringify({items:[],page:1,pageSize:20,total:0}));
 assert.equal((await f.get('/integration/runs?page=1&pageSize=20&datasetId='+dataset+'&status=succeeded')).status,200);
 for(const query of ['?page=0','?pageSize=51','?datasetId=bad','?status=bogus','?workspaceId=x','?page=1&page=2','?datasetId='+dataset+'&pageSize=0'])assert.equal((await f.get('/integration/runs'+query)).status,400,query);
 assert.equal((await f.get('/integration/backfills?page=1&pageSize=50')).status,200);
 for(const query of ['?page=0','?pageSize=51','?datasetId='+dataset,'?workspaceId=x'])assert.equal((await f.get('/integration/backfills'+query)).status,400,query);
 assert.equal((await f.get('/integration/runs/'+run+'/evidence?limit=1')).status,400);
 assert.equal(f.seen.length,2,'only the run list and cross-dataset backfill list reach the upstream');
});
test('integration rejects unsupported methods, identities and paths before any upstream request',async t=>{
 const f=await fixture(t);
 for(const [path,method]of [['/integration/sources','DELETE'],['/integration/sources/'+source,'GET'],['/integration/sources/'+source+'/inspect','GET'],['/integration/datasets/'+dataset+'/runs','GET'],['/integration/datasets/'+dataset+'/rows','POST'],['/integration/datasets/'+dataset+'/quality-checks','PUT'],['/integration/datasets/'+dataset+'/slo-evaluations','PUT'],['/integration/runs/'+run,'PUT'],['/integration/runs/'+run+'/resume','GET'],['/integration/imports','GET']])assert.equal((await f.send(path,method,method==='GET'?undefined:{})).status,405,method+' '+path);
 for(const path of ['/integration','/integration/','/integration/sources/not-a-uuid','/integration/sources/'+source+'/rows','/integration/datasets/'+dataset.toUpperCase(),'/integration/datasets/'+table,'/integration/datasets/'+dataset+'/quality-checks/extra','/integration/datasets/'+dataset+'/slo-evaluations/extra','/integration/runs/'+dataset,'/integration/imports/','/integration/proxy?url=https://attacker.test'])assert.equal((await f.get(path)).status,404,path);
 for(const path of ['/%69ntegration/sources','/integration/sources/%31'+source.slice(1),'/integration/datasets/'+dataset+'%2fruns'])assert.equal((await f.get(path)).status,400,path);
 for(const header of ['X-Account-Id','X-User-Id','X-Workspace-Id','X-Operator-Id','X-Principal-Id','X-Tenant-Id','X-Role','X-Forwarded-Host','Forwarded'])assert.equal((await f.get('/integration/sources',{[header]:'spoof'})).status,400,header);
 for(const identity of ['workspaceId','workspace_id','accountId','userId','operatorId','principalId','tenantId','role','roles','identity','capabilities'])assert.equal((await f.send('/integration/sources','POST',{...sourceInput,[identity]:'spoof'})).status,400,identity);
 f.admit(false);assert.equal((await f.get('/integration/sources')).status,401);f.admit(true);
 assert.equal((await f.send('/integration/sources','POST',sourceInput,{Origin:'https://attacker.test'})).status,403);
 assert.equal((await f.send('/integration/sources','POST',sourceInput,{Origin:''})).status,403);
 assert.equal((await f.get('/integration/sources',{'Sec-Fetch-Site':'cross-site'})).status,403);
 assert.equal(f.seen.length,0);
});

test('integration permits only unique row runId and positive bounded page queries',async t=>{
 const f=await fixture(t),rows='/integration/datasets/'+dataset+'/rows';
 const queries=['?workspaceId=other','?operatorId=spoof','?runId=not-uuid','?runId='+run+'&runId='+run,'?runId='+run+'&%72unId='+run,'?page=0','?page=-1','?page=01','?page=1.5','?page=1e2','?page=9007199254740992','?pageSize=101','?pageSize=0','?pageSize=01','?page=1&page=2','?search=orders','?page=1%0A','?runId=%FF','?page=%'];
 for(const query of queries)assert.equal((await f.get(rows+query)).status,400,query);
 for(const path of ['/integration/sources?','/integration/sources?page=1','/integration/datasets?runId='+run,'/integration/datasets/'+dataset+'?page=1','/integration/datasets/'+dataset+'/quality-checks?revision=1','/integration/datasets/'+dataset+'/slo-evaluations?revision=1','/integration/runs/'+run+'?page=1'])assert.equal((await f.get(path)).status,400,path);
 assert.equal((await f.send('/integration/sources?requestId='+requestId,'POST',sourceInput)).status,400);
 assert.equal((await f.send('/integration/datasets/'+dataset+'/quality-checks?revision=1','POST',{revision:1})).status,400);
 assert.equal((await f.send('/integration/datasets/'+dataset+'/slo-evaluations?revision=1','POST',{revision:1})).status,400);
 assert.equal(f.seen.length,0);
 for(const query of ['','?runId='+run,'?page=1000001&pageSize=100','?page=9007199254740991&pageSize=1'])assert.equal((await f.get(rows+query)).status,200,query);
});

test('integration bounds JSON envelopes and configuration bytes while delegating business validation',async t=>{
 const f=await fixture(t),path='/integration/sources';
 const invalid=['{','null','[]','"text"','1','true','{"value":1e400}','{"value":-1e400}',JSON.stringify({nested:JSON.parse('['.repeat(33)+'0'+']'.repeat(33))}),Buffer.from([0xff])];
 for(const value of invalid)assert.equal((await f.send(path,'POST',value)).status,400,String(value).slice(0,60));
 assert.equal((await f.send(path,'POST',sourceInput,{'Content-Type':'application/json-evil'})).status,415);
 assert.equal((await f.send(path,'POST',' '.repeat(16*1024+1))).status,413);
 assert.equal(f.seen.length,0);
 const bounded=JSON.stringify({content:'x'.repeat(16*1024-14)});assert.equal(Buffer.byteLength(bounded),16*1024);
 assert.equal((await f.send(path,'POST',bounded)).status,200);
 assert.equal((await f.send(path,'POST',sourceInput)).status,200,'source payload identity names are external business data, not host identity');
 assert.equal((await f.send(path,'POST',{unknownBusinessField:1})).status,200,'backend owns business schema validation');
});

test('integration allows a bounded independent import body and applies its larger budget only to imports',async t=>{
 const f=await fixture(t),path='/integration/imports',input={requestId,files:[{name:'orders.csv',base64:'A'.repeat(32*1024)}]};
 assert.equal((await f.send(path,'POST',input)).status,200);
 assert.deepEqual(JSON.parse(f.seen[0].body),input);
 assert.equal((await f.send('/integration/sources','POST',input)).status,413);
 const boundary=JSON.stringify({content:'x'.repeat(24*1024*1024-14)});assert.equal(Buffer.byteLength(boundary),24*1024*1024);
 assert.equal((await f.send(path,'POST',boundary)).status,200);
 const previous=f.seen.length;
 assert.equal((await f.send(path,'POST',boundary+' ')).status,413);
 const chunkedStatus=await new Promise((resolve,reject)=>{const req=request(f.origin,{path:prefix+path,method:'POST',headers:{Origin:f.origin,Cookie:'metaontoos_session=current','Content-Type':'application/json'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.write(boundary);req.end(' ');});
 assert.equal(chunkedStatus,413);assert.equal(f.seen.length,previous);
});

test('integration response parsing rejects nonfinite JSON and all upstream body failures stay bounded',async t=>{
 const f=await fixture(t),path='/integration/sources';
 for(const payload of ['not JSON','{"value":1e400}',Buffer.from([0xff])]){f.respond(200,payload);assert.equal((await f.get(path)).status,502);}
 f.respond(200,'{}','text/html');assert.equal((await f.get(path)).status,502);
 f.respond(200,'{"value":"'+'x'.repeat(2*1024*1024-12)+'"}');assert.equal((await f.get(path)).status,200);
 f.respond(200,'{"value":"'+'x'.repeat(2*1024*1024)+'"}');assert.equal((await f.get(path)).status,502);
 f.onUpstream((_req,res)=>{res.writeHead(302,{Location:'https://attacker.test/private','Content-Type':'application/json'});res.end('{}');});
 assert.equal((await f.get(path)).status,503);
});

test('a source with a valid nested POST body can be created and then read through the source list envelope',async t=>{
 const {build}=await import('esbuild');
 const bundle=await build({entryPoints:[fileURLToPath(new URL('../../../backend/src/data/http-domain.ts',import.meta.url))],bundle:true,platform:'node',format:'esm',write:false});
 const {validateSourceInput}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 const f=await fixture(t),body=JSON.parse('['.repeat(30)+'0'+']'.repeat(30));let saved;
 f.onUpstream((req,res)=>{
  if(req.method==='POST')saved={...validateSourceInput(JSON.parse(f.seen.at(-1).body)),id:source,revision:0,createdAt:'2026-10-20T00:00:00.000Z',updatedAt:'2026-10-20T00:00:00.000Z',check:null};
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify(req.method==='POST'?saved:{items:[saved],canManage:true,credentials:[],allowedOrigins:[]}));
 });
 const created=await f.send('/integration/sources','POST',{...sourceInput,config:{...sourceInput.config,body}});
 assert.equal(created.status,200);assert.deepEqual((await created.json()).config.body,body);
 const listed=await f.get('/integration/sources');assert.equal(listed.status,200);
 const result=await listed.json();assert.equal(result.items.length,1);assert.equal(result.items[0].id,source);assert.deepEqual(result.items[0].config.body,body);
 assert.deepEqual(f.seen.map(item=>[item.method,item.url]),[['POST','/api/data/integration/sources'],['GET','/api/data/integration/sources']]);
});

test('response envelope depth allowance keeps request nesting bounded and rejects abnormal response nesting',async t=>{
 const f=await fixture(t),body=JSON.parse('['.repeat(31)+'0'+']'.repeat(31));
 assert.equal((await f.send('/integration/sources','POST',{...sourceInput,config:{...sourceInput.config,body}})).status,400);
 assert.equal(f.seen.length,0,'request nesting must retain its original limit');
 f.respond(200,'{"value":'+'['.repeat(64)+'0'+']'.repeat(64)+'}');
 const invalid=await f.get('/integration/sources');assert.equal(invalid.status,502);
 assert.match((await invalid.json()).message,/响应无效/);
});

test('integration host deadlines cover an incomplete upload and an upstream that never returns',async t=>{
 const f=await fixture(t,{timeoutMs:100}),path='/integration/sources';
 const upload=await new Promise((resolve,reject)=>{const req=request(f.origin,{path:prefix+path,method:'POST',headers:{Origin:f.origin,'Content-Type':'application/json','Content-Length':'2'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.write('{');});
 assert.equal(upload,503);assert.equal(f.seen.length,0);
 f.onUpstream(()=>{});assert.equal((await f.get(path)).status,503);assert.equal(f.seen.length,1);
});

test('favorites, version chains and previous-version registrations stay on exact routes',async t=>{
 const f=await fixture(t),asset='a'.repeat(64)+'.t.'+Buffer.from('sheet','utf8').toString('base64url');
 f.respond(200,JSON.stringify({favorite:true}));
 assert.equal((await f.send('/assets/'+asset+'/favorite','POST',{favorite:true})).status,200);
 for(const body of [{favorite:true,extra:1},{favorite:'yes'},{}])assert.equal((await f.send('/assets/'+asset+'/favorite','POST',body)).status,400);
 f.respond(200,JSON.stringify({items:[]}));
 assert.equal((await f.get('/assets/'+asset+'/versions')).status,200);
 assert.equal((await f.get('/assets?favorite=true&category='+encodeURIComponent('设备'))).status,200);
 assert.equal((await f.get('/assets?history=all')).status,200);
 for(const query of ['?favorite=maybe','?category='+encodeURIComponent('分'.repeat(61)),'?history=maybe','?versions=1'])assert.equal((await f.get('/assets'+query)).status,400,query);
 const post=value=>fetch(f.origin+prefix+'/registrations',{method:'POST',headers:{Origin:f.origin,'Content-Type':'application/json',Cookie:'metaontoos_session=current'},body:JSON.stringify(value)});
 assert.equal((await post({...registration,previousAssetId:asset})).status,200);
 assert.equal((await post({...registration,previousAssetId:42})).status,400);
});

test('platform record routes forward only fixed type and object identities',async t=>{
 const f=await fixture(t),write={objectId:'device-1',values:{name:'设备一',amount:2,enabled:true},expectedRevision:0,operationId:'op_create'};
 const routes=[['/records/device','POST',write],['/records/device/device-1','GET'],['/records/device/device-1/history','GET'],['/records/device/device-1','DELETE']];
 for(const [path,method,value]of routes){const response=await f.send(path,method,value);assert.equal(response.status,200,method+' '+path);await response.text();}
 assert.deepEqual(f.seen.map(item=>[item.url,item.method]),routes.map(([path,method])=>['/api/data'+path,method]));
 assert.ok(f.seen.every(item=>item.authorization==='Bearer synthetic-data-transport'&&item.cookie==='metaontoos_session=current'&&item.operator===undefined));
 assert.deepEqual(JSON.parse(f.seen[0].body),write);
 f.respond(409,'{"code":"REVISION_CONFLICT","message":"请读回后重新提交。"}');
 const conflict=await f.send('/records/device','POST',{...write,expectedRevision:1});assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,'REVISION_CONFLICT');
 f.respond(501,'{"code":"PLATFORM_RECORD_DELETE_UNSUPPORTED","message":"内核尚无删除命令。"}');
 const unsupported=await f.send('/records/device/device-1','DELETE');assert.equal(unsupported.status,501);assert.equal((await unsupported.json()).code,'PLATFORM_RECORD_DELETE_UNSUPPORTED');
 for(const [path,method]of [['/records/device','GET'],['/records/device','PUT'],['/records/device/device-1','POST'],['/records/device/device-1/history','POST']])assert.equal((await f.send(path,method,method==='GET'?undefined:{})).status,405,method+' '+path);
 for(const path of ['/records','/records/','/records/device/','/records/device/device-1/extra','/records/device/device-1/history/extra','/records/device/object/extra','/records/../device','/records/device/%2e%2e'])assert.ok([400,404].includes((await f.get(path)).status),path);
 for(const query of ['?limit=5','?page=1','?workspaceId=other'])assert.equal((await f.get('/records/device/device-1'+query)).status,400,query);
 assert.equal((await f.get('/records/device/device-1/history?limit=5')).status,400);
 assert.equal((await f.send('/records/device?requestId=op_create','POST',write)).status,400);
 assert.equal((await f.send('/records/device','POST',{...write,workspaceId:'other'})).status,400);
 assert.equal((await f.send('/records/device','POST',{...write,operatorId:'other'})).status,400);
 assert.equal((await f.send('/records/device','POST',write,{'X-Workspace-Id':'other'})).status,400);
 f.respond(200,'{}');
 const forwarded=await f.send('/records/device','POST',{...write,unknownBusinessField:1});assert.equal(forwarded.status,200);assert.equal(JSON.parse(f.seen.at(-1).body).unknownBusinessField,1,'business shape remains the backend contract');
 const oversized=JSON.stringify({...write,values:{name:'x'.repeat(64*1024)}});assert.equal((await f.send('/records/device','POST',oversized)).status,413);
});
test('impact analysis forwards an asset identity or dataset id and optional model filters',async t=>{
 const f=await fixture(t);f.respond(200,'{}');
 assert.equal((await f.get('/assets/'+table+'/impact')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/assets/'+table+'/impact');assert.equal(f.seen.at(-1).method,'GET');
 assert.equal((await f.get('/assets/'+dataset+'/impact')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/assets/'+dataset+'/impact');assert.equal(f.seen.at(-1).method,'GET');
 assert.equal((await f.get('/assets/'+table+'/impact?modelId=m-device&version=1.0.0')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/assets/'+table+'/impact?modelId=m-device&version=1.0.0');
 for(const query of ['?version=1.0.0','?modelId=','?modelId=..','?modelId=a%5Cb','?modelId=a&modelId=b','?modelId=a&unknown=1','?modelId=a%20','?modelId=a&version=1&version=2'])assert.equal((await f.get('/assets/'+table+'/impact'+query)).status,400,query);
 assert.equal((await f.send('/assets/'+table+'/impact','POST',{})).status,405);
 assert.equal(f.seen.length,3);
});
test('model-level impact is a bounded POST route with no query and host-only authority',async t=>{
 const f=await fixture(t);f.respond(200,'{}');
 const definition={modelId:'m-device',version:'2.0.0',objectTypes:[],relationTypes:[]};
 const body={modelId:'m-device',version:'2.0.0',candidateDefinition:definition};
 const forwarded=await f.send('/impact/model','POST',body);assert.equal(forwarded.status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/impact/model');assert.equal(f.seen.at(-1).method,'POST');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),body,'the candidate definition reaches the backend verbatim');
 for(const query of ['?modelId=m-device','?version=2.0.0','?modelId=m-device&version=2.0.0','?modelId=m-device&unknown=1'])assert.equal((await f.send('/impact/model'+query,'POST',body)).status,400,query);
 assert.equal((await f.get('/impact/model')).status,405);
 assert.equal((await f.send('/impact/model','POST',{...body,workspaceId:'other'})).status,400);
 assert.equal((await f.send('/impact/model','POST',{...body,principalId:'other'})).status,400);
 const oversized={...body,candidateDefinition:{...definition,objectTypes:[{id:'device',properties:Array.from({length:6000},(_item,index)=>({id:'p'+index,kind:'string',required:false,description:'x'.repeat(64)}))}]}};
 assert.equal((await f.send('/impact/model','POST',oversized)).status,413);
 assert.equal(f.seen.length,1);
});

test('operations view forwards only a bounded limit and never accepts a body',async t=>{
 const f=await fixture(t);f.respond(200,JSON.stringify({items:[],limit:20}));
 assert.equal((await f.get('/operations')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/operations');
 assert.equal((await f.get('/operations?limit=50')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/operations?limit=50');
 for(const path of ['/operations?limit=0','/operations?limit=51','/operations?limit=abc','/operations?page=1','/operations?limit=20&limit=20','/operations?%6cimit=20'])assert.equal((await f.get(path)).status,400,path);
 assert.equal((await f.send('/operations','POST',{limit:20})).status,405);
 assert.equal(f.seen.length,2);
});

test('governance view forwards only a bounded stale threshold',async t=>{
 const f=await fixture(t);
 f.respond(200,JSON.stringify({generatedAt:'2026-11-02T00:00:00.000Z',modelSource:'pg-snapshot',modelRevision:0,coverage:{items:[],summary:{objects:0,externalProperties:0,covered:0,uncovered:0}},coverageReason:null,freshness:{items:[],stale:0,staleAfterHours:24}}));
 assert.equal((await f.get('/governance')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/governance');
 assert.equal((await f.get('/governance?staleAfterHours=720')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/governance?staleAfterHours=720');
 for(const path of ['/governance?staleAfterHours=0','/governance?staleAfterHours=721','/governance?staleAfterHours=x','/governance?limit=20','/governance?staleAfterHours=24&staleAfterHours=24','/governance?%73taleAfterHours=24'])assert.equal((await f.get(path)).status,400,path);
 assert.equal((await f.send('/governance','POST',{staleAfterHours:24})).status,405);
 assert.equal(f.seen.length,2);
});

test('service-call evidence forwards only a bounded limit',async t=>{
 const f=await fixture(t);
 f.respond(200,JSON.stringify({items:[],limit:50}));
 assert.equal((await f.get('/service-calls')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/service-calls');
 assert.equal((await f.get('/service-calls?limit=100')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/service-calls?limit=100');
 for(const path of ['/service-calls?limit=0','/service-calls?limit=101','/service-calls?limit=x','/service-calls?page=1','/service-calls?limit=50&limit=50'])assert.equal((await f.get(path)).status,400,path);
 assert.equal((await f.send('/service-calls','POST',{limit:50})).status,405);
 assert.equal(f.seen.length,2);
});

test('integration schedules are a fixed GET route without query parameters',async t=>{
 const f=await fixture(t);f.respond(200,JSON.stringify({now:'2026-11-02T00:00:00.000Z',items:[]}));
 assert.equal((await f.get('/integration/schedules')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/schedules');
 assert.equal((await f.send('/integration/schedules','POST',{})).status,405);
 assert.equal((await f.get('/integration/schedules?x=1')).status,400);
 assert.equal(f.seen.length,1);
});

test('a due schedule slot is a POST that forwards only the dataset and expected instant',async t=>{
 const f=await fixture(t);f.respond(200,JSON.stringify({id:run,datasetId:dataset,requestId,revision:0,kind:'sync',status:'pending',attempt:1,sourceRevision:1,datasetRevision:0,credentialVersion:null,startedAt:'2026-11-02T00:00:00.000Z',finishedAt:null,pageCount:0,rowCount:0,complete:false,error:null,canResume:false}));
 const body={datasetId:dataset,expectedDueAt:'2026-11-02T00:00:00.000Z'};
 assert.equal((await f.send('/integration/schedules/run','POST',body)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/schedules/run');assert.equal(f.seen.at(-1).method,'POST');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),body);
 assert.equal((await f.get('/integration/schedules/run')).status,405);
 assert.equal((await f.send('/integration/schedules/run','POST',{...body,workspaceId:'other'})).status,400);
 assert.equal((await f.send('/integration/schedules/run','POST',{datasetId:dataset},{Origin:'https://attacker.test'})).status,403);
 assert.equal((await f.send('/integration/schedules/run','POST','not-json')).status,400);
 assert.equal(f.seen.length,1);
});

test('scheduler dispatch evidence uses bounded filters and explicit cancel/retry routes',async t=>{
 const f=await fixture(t),slot='2026-11-05T00:00:00.000Z',datasetId=dataset;
 f.respond(200,JSON.stringify({items:[],page:1,pageSize:20,total:0,worker:{enabled:false,intervalMs:15000,concurrency:2,maxAttempts:3}}));
 assert.equal((await f.get('/integration/schedules/dispatches')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/schedules/dispatches');
 assert.equal((await f.get('/integration/schedules/dispatches?page=1&pageSize=20&datasetId='+dataset+'&state=failed')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/schedules/dispatches?page=1&pageSize=20&datasetId='+dataset+'&state=failed');
 for(const query of ['?pageSize=51','?page=0','?state=runningx','?datasetId='+dataset.toUpperCase(),'?unknown=1','?page=1&page=1'])assert.equal((await f.get('/integration/schedules/dispatches'+query)).status,400,query);
 assert.equal((await f.send('/integration/schedules/dispatches','POST',{})).status,405);
 const dispatch={datasetId,datasetName:'定时副本',slot,requestId,state:'pending',attempt:0,maxAttempts:3,runId:null,errorCode:null,nextAttemptAt:slot,createdAt:slot,updatedAt:slot};
 f.respond(200,JSON.stringify(dispatch));
 const retry={datasetId,slot};
 assert.equal((await f.send('/integration/schedules/dispatches/retry','POST',retry)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/schedules/dispatches/retry');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),retry);
 assert.equal((await f.send('/integration/schedules/dispatches/retry','POST',{...retry,workspaceId:'other'})).status,400);
 assert.equal((await f.send('/integration/schedules/dispatches/retry','POST',{datasetId,slot:'not-a-date'})).status,200,'the host forwards bounded fields; the data service owns slot validation');
 assert.equal((await f.send('/integration/schedules/dispatches/retry','POST',retry,{Origin:'https://attacker.test'})).status,403);
 assert.equal((await f.get('/integration/schedules/dispatches/retry')).status,405);
 f.respond(200,JSON.stringify({cancelled:0,skipped:0,items:[]}));
 assert.equal((await f.send('/integration/schedules/'+dataset+'/cancel','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/schedules/'+dataset+'/cancel');
 assert.equal((await f.send('/integration/schedules/'+dataset+'/cancel','POST',{slot,requestId})).status,200);
 assert.equal((await f.send('/integration/schedules/'+dataset+'/cancel','POST',{workspaceId:'other'})).status,400);
 assert.equal((await f.send('/integration/schedules/not-a-dataset/cancel','POST',{})).status,404);
 assert.equal((await f.get('/integration/schedules/'+dataset+'/cancel')).status,405);
});

test('partition reads and bounded backfills use fixed routes and bounded queries',async t=>{
 const f=await fixture(t),datasetId=dataset,backfill='77777777-7777-4777-8777-777777777777';
 f.respond(200,'{}');
 assert.equal((await f.get('/integration/datasets/'+datasetId+'/partitions')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/datasets/'+datasetId+'/partitions');
 assert.equal((await f.get('/integration/datasets/'+datasetId+'/partitions?page=1&pageSize=100')).status,200);
 for(const query of ['?pageSize=101','?page=0','?unknown=1','?page=1&page=1'])assert.equal((await f.get('/integration/datasets/'+datasetId+'/partitions'+query)).status,400,query);
 assert.equal((await f.send('/integration/datasets/'+datasetId+'/partitions','POST',{})).status,405);
 assert.equal((await f.get('/integration/datasets/'+datasetId+'/backfills')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/datasets/'+datasetId+'/backfills');
 assert.equal((await f.get('/integration/datasets/'+datasetId+'/backfills?page=1&pageSize=50')).status,200);
 for(const query of ['?pageSize=51','?page=0','?unknown=1'])assert.equal((await f.get('/integration/datasets/'+datasetId+'/backfills'+query)).status,400,query);
 const create={requestId,revision:0,startDate:'2026-11-04',endDate:'2026-11-06'};
 assert.equal((await f.send('/integration/datasets/'+datasetId+'/backfills','POST',create)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/datasets/'+datasetId+'/backfills');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),create);
 assert.equal((await f.send('/integration/datasets/'+datasetId+'/backfills','POST',{...create,workspaceId:'other'})).status,400);
 assert.equal((await f.get('/integration/backfills/'+backfill)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/backfills/'+backfill);
 assert.equal((await f.get('/integration/backfills/not-a-uuid')).status,404);
 assert.equal((await f.send('/integration/backfills/'+backfill+'/retry','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/backfills/'+backfill+'/retry');
 assert.equal((await f.send('/integration/backfills/'+backfill+'/cancel','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/backfills/'+backfill+'/cancel');
 assert.equal((await f.send('/integration/backfills/'+backfill+'/cancel','POST',{workspaceId:'other'})).status,400);
 assert.equal((await f.get('/integration/backfills/'+backfill+'/retry')).status,405);
 assert.equal((await f.get('/integration/datasets/'+datasetId+'/rows?partition=2026-11-04&page=1&pageSize=20')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/datasets/'+datasetId+'/rows?partition=2026-11-04&page=1&pageSize=20');
 for(const query of ['?partition=11%2F04%2F2026','?partition=2026-02-30x'])assert.equal((await f.get('/integration/datasets/'+datasetId+'/rows'+query)).status,400,query);
});

test('OpenLineage outbox routes are fixed and bounded, and replay only accepts a JSON body',async t=>{
 const f=await fixture(t),eventId='88888888-8888-4888-8888-888888888888';
 f.respond(200,'{}');
 assert.equal((await f.get('/integration/events')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/events');
 assert.equal((await f.get('/integration/events?limit=100&type=COMPLETE&aggregateKind=run&status=delivered&cursor=abc_-1')).status,200);
 for(const query of ['?limit=101','?limit=0','?type=UNKNOWN','?aggregateKind=other','?status=pendingx','?cursor='+'a'.repeat(201),'?unknown=1','?limit=1&limit=1'])assert.equal((await f.get('/integration/events'+query)).status,400,query);
 assert.equal((await f.send('/integration/events','POST',{})).status,405);
 assert.equal((await f.get('/integration/events/export?limit=500')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/events/export?limit=500');
 for(const query of ['?limit=501','?limit=0','?unknown=1'])assert.equal((await f.get('/integration/events/export'+query)).status,400,query);
 assert.equal((await f.get('/integration/events/export')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/events/export');
 assert.equal((await f.get('/integration/events/'+eventId)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/events/'+eventId);
 assert.equal((await f.get('/integration/events/'+eventId+'?x=1')).status,400);
 assert.equal((await f.get('/integration/events/not-a-uuid')).status,404);
 assert.equal((await f.send('/integration/events/'+eventId+'/replay','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/integration/events/'+eventId+'/replay');
 assert.equal((await f.send('/integration/events/'+eventId+'/replay','POST',{workspaceId:'other'})).status,400);
 assert.equal((await f.send('/integration/events/'+eventId+'/replay','POST',{}, {Origin:'https://attacker.test'})).status,403);
 assert.equal((await f.send('/integration/events/'+eventId+'/replay','POST','not-json')).status,400);
 assert.equal((await f.get('/integration/events/'+eventId+'/replay')).status,405);
});

test('compute definition CRUD, execution and run evidence use fixed routes',async t=>{
 const f=await fixture(t);
 const definition='44444444-4444-4444-8444-444444444444',computeRun='55555555-5555-4555-8555-555555555555';
 const create={name:'订单查询',definition:{kind:'query',sources:[{kind:'asset',id:table}],fields:['column-1'],filters:[],sort:[],limit:100}};
 assert.equal((await f.get('/compute/definitions')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/compute/definitions');
 assert.equal((await f.send('/compute/definitions','POST',create)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/compute/definitions');assert.equal(f.seen.at(-1).method,'POST');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),create);
 assert.equal((await f.get('/compute/definitions/'+definition)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/compute/definitions/'+definition);
 assert.equal((await f.put('/compute/definitions/'+definition,{revision:1,name:'订单查询 v2'})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/compute/definitions/'+definition);assert.equal(f.seen.at(-1).method,'PUT');
 assert.equal((await f.send('/compute/definitions/'+definition,'DELETE',undefined)).status,200);
 assert.equal(f.seen.at(-1).method,'DELETE');
 assert.equal((await f.send('/compute/definitions/'+definition+'/runs','POST',{requestId:'run-1'})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/compute/definitions/'+definition+'/runs');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),{requestId:'run-1'});
 assert.equal((await f.get('/compute/runs')).status,200);
 assert.equal((await f.get('/compute/runs?definitionId='+definition+'&limit=20')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/compute/runs?definitionId='+definition+'&limit=20');
 assert.equal((await f.get('/compute/runs/'+computeRun)).status,200);
 assert.equal((await f.get('/compute/runs?limit=51')).status,400);
 assert.equal((await f.get('/compute/runs?definitionId=not-a-uuid')).status,400);
 assert.equal((await f.get('/compute/runs?x=1')).status,400);
 assert.equal((await f.get('/compute/definitions?x=1')).status,400);
 assert.equal((await f.send('/compute/definitions/'+definition+'/runs','POST',{requestId:'run-1',workspaceId:'other'})).status,400);
 assert.equal((await f.get('/compute/definitions/'+definition+'/runs')).status,405);
 assert.equal((await f.send('/compute/runs/'+computeRun,'POST',{})).status,405);
 assert.equal((await f.get('/compute/definitions/not-a-uuid')).status,404);
 assert.equal((await f.get('/compute/definitions/'+definition+'/extra')).status,404);
});

test('metric definitions, queries, version diffs and consistency use fixed routes',async t=>{
 const f=await fixture(t);
 const metric='66666666-6666-4666-8666-666666666666';
 const create={name:'订单指标',definition:{source:{kind:'asset',id:table},measures:[{id:'m1',name:'金额',type:'sum',columnId:'column-2'}],dimensions:[{id:'d1',name:'编号',columnId:'column-1'}],filters:[]}};
 assert.equal((await f.get('/metrics')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics');
 assert.equal((await f.send('/metrics','POST',create)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics');assert.equal(f.seen.at(-1).method,'POST');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),create);
 assert.equal((await f.get('/metrics/'+metric)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric);
 assert.equal((await f.put('/metrics/'+metric,{revision:1,status:'disabled'})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric);assert.equal(f.seen.at(-1).method,'PUT');
 assert.equal((await f.get('/metrics/'+metric+'/versions')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric+'/versions');
 assert.equal((await f.get('/metrics/'+metric+'/versions/1')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric+'/versions/1');
 assert.equal((await f.get('/metrics/'+metric+'/versions/1/diff/2')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric+'/versions/1/diff/2');
 assert.equal((await f.send('/metrics/'+metric+'/query','POST',{groupBy:['d1'],limit:100})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric+'/query');assert.deepEqual(JSON.parse(f.seen.at(-1).body),{groupBy:['d1'],limit:100});
 assert.equal((await f.send('/metrics/'+metric+'/consistency','POST',{a:1,b:2,filters:[{columnId:'column-1',op:'eq',value:'A'}]})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metrics/'+metric+'/consistency');
 for(const path of ['/metrics/'+metric+'/versions/0','/metrics/'+metric+'/versions/abc','/metrics/'+metric+'/versions/1/diff/0','/metrics/'+metric+'/versions/1/diff/x'])assert.equal((await f.get(path)).status,404,path);
 assert.equal((await f.get('/metrics?x=1')).status,400);
 assert.equal((await f.get('/metrics/'+metric+'/versions?x=1')).status,400);
 assert.equal((await f.get('/metrics/'+metric+'/versions/1/diff/2?x=1')).status,400);
 assert.equal((await f.get('/metrics/'+metric+'/query')).status,405);
 assert.equal((await f.send('/metrics/'+metric+'/query','POST',{workspaceId:'other'})).status,400);
 assert.equal((await f.send('/metrics/'+metric,'DELETE',undefined)).status,405);
 assert.equal((await f.get('/metrics/not-a-uuid')).status,404);
 assert.equal((await f.get('/metrics/'+metric+'/extra')).status,404);
});

test('data service contracts, consumers, invocation and records use fixed routes',async t=>{
 const f=await fixture(t);
 const service='77777777-7777-4777-8777-777777777777';
 const create={name:'订单服务',definition:{source:{kind:'asset',id:table},columns:['column-1'],filters:[],maxRows:100}};
 assert.equal((await f.get('/services')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services');
 assert.equal((await f.send('/services','POST',create)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services');assert.equal(f.seen.at(-1).method,'POST');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),create);
 assert.equal((await f.get('/services/'+service)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service);
 assert.equal((await f.put('/services/'+service,{revision:1,name:'订单服务 v2'})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service);assert.equal(f.seen.at(-1).method,'PUT');
 assert.equal((await f.send('/services/'+service+'/publish','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/publish');
 assert.equal((await f.send('/services/'+service+'/retire','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/retire');
 assert.equal((await f.get('/services/'+service+'/consumers')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/consumers');
 assert.equal((await f.send('/services/'+service+'/consumers','POST',{consumerId:'analyst',quotaPerHour:10})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/consumers');
 assert.equal((await f.send('/services/'+service+'/consumers/analyst/approve','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/consumers/analyst/approve');
 assert.equal((await f.send('/services/'+service+'/consumers/analyst/revoke','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/consumers/analyst/revoke');
 assert.equal((await f.send('/services/'+service+'/invoke','POST',{requestId:'req-1',consumerId:'analyst',limit:10})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/invoke');
 assert.equal((await f.get('/services/'+service+'/invocations')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/invocations');
 const rangeQuery='?page=2&pageSize=50&from='+encodeURIComponent('2026-11-01T00:00:00.000Z')+'&to='+encodeURIComponent('2026-11-06T00:00:00.000Z')+'&consumerId=analyst&status=succeeded';
 assert.equal((await f.get('/services/'+service+'/invocations'+rangeQuery)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/services/'+service+'/invocations'+rangeQuery);
 for(const query of ['?pageSize=101','?page=0','?status=pending','?consumerId=../x','?from=nope','?from=2026-11-06T00:00:00.000Z&to=2026-11-01T00:00:00.000Z','?x=1'])assert.equal((await f.get('/services/'+service+'/invocations'+query)).status,400,query);
 assert.equal((await f.get('/services?x=1')).status,400);
 assert.equal((await f.get('/services/'+service+'/consumers?x=1')).status,400);
 assert.equal((await f.send('/services/'+service+'/invoke','POST',{requestId:'req-2',workspaceId:'other'})).status,400);
 assert.equal((await f.get('/services/'+service+'/invoke')).status,405);
 assert.equal((await f.send('/services/'+service+'/consumers/analyst/approve','POST',{workspaceId:'other'})).status,400);
 assert.equal((await f.get('/services/'+service+'/consumers/analyst/approve')).status,405);
 assert.equal((await f.get('/services/not-a-uuid')).status,404);
 assert.equal((await f.get('/services/'+service+'/extra')).status,404);
 assert.equal((await f.send('/services','DELETE',undefined)).status,405);
});

test('columnar export, listing, creation, verification, deletion and query use fixed routes',async t=>{
 const f=await fixture(t);
 const id='44444444-4444-4444-8444-444444444444';
 f.respond(200,JSON.stringify({id,sourceKind:'asset',sourceId:table,sourceName:'订单',sha256:'a'.repeat(64),storageKey:'ws/'+'a'.repeat(64),rowCount:2,columns:[{id:'column-1',name:'编号',type:'string'}],createdAt:'2026-11-02T00:00:00.000Z',verifiedAt:null,verifiedSha256:null}));
 assert.equal((await f.send('/assets/'+table+'/columnar','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/assets/'+table+'/columnar');
 assert.equal(f.seen.at(-1).method,'POST');
 assert.equal((await f.send('/columnar','POST',{sourceKind:'dataset',datasetId:dataset})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar');
 assert.deepEqual(JSON.parse(f.seen.at(-1).body),{sourceKind:'dataset',datasetId:dataset});
 f.respond(200,JSON.stringify({items:[]}));
 assert.equal((await f.get('/columnar')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar');
 assert.equal((await f.get('/columnar?sourceKind=dataset')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar?sourceKind=dataset');
 assert.equal((await f.get('/columnar?sourceKind=compute-result')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar?sourceKind=compute-result');
 assert.equal((await f.get('/columnar?sourceKind=other')).status,400);
 assert.equal((await f.get('/columnar?x=1')).status,400);
 f.respond(200,JSON.stringify({match:true,storedSha:'a'.repeat(64),recomputedSha:'a'.repeat(64),rowCount:2,checkedAt:'2026-11-02T00:00:00.000Z'}));
 assert.equal((await f.send('/columnar/'+id+'/verify','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar/'+id+'/verify');
 assert.equal(f.seen.at(-1).method,'POST');
 f.respond(200,JSON.stringify({id,deleted:true,objectRetained:true}));
 assert.equal((await f.send('/columnar/'+id,'DELETE',undefined)).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar/'+id);
 assert.equal(f.seen.at(-1).method,'DELETE');
 assert.equal(f.seen.at(-1).origin,f.origin);
 const noOrigin=await fetch(f.origin+prefix+'/columnar/'+id,{method:'DELETE',headers:{Cookie:'metaontoos_session=current'}});
 assert.equal(noOrigin.status,200);
 assert.equal(f.seen.at(-1).origin,f.origin);
 f.respond(200,JSON.stringify({snapshotId:id,columns:[{id:'column-1',name:'编号',type:'string'}],rows:[],pagination:{page:1,pageSize:20,total:0,totalPages:1},aggregate:null,complete:true}));
 assert.equal((await f.send('/columnar/'+id+'/query','POST',{page:1,pageSize:20})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/columnar/'+id+'/query');
 assert.equal((await f.get('/assets/'+table+'/columnar')).status,405);
 assert.equal((await f.get('/columnar/'+id)).status,405);
 assert.equal((await f.get('/columnar/not-a-uuid/query')).status,404);
 assert.equal((await f.get('/columnar/not-a-uuid/verify')).status,404);
 assert.equal((await f.get('/columnar/'+id+'/verify')).status,405);
 assert.equal((await f.send('/columnar/'+id,'POST',{})).status,405);
 assert.equal(f.seen.length,9);
});

test('metadata change routes are allowlisted with bounded queries and no caller identity',async t=>{
 const f=await fixture(t),proposal='44444444-4444-4444-8444-444444444444',log='55555555-5555-4555-8555-555555555555';
 const base={targetKind:'dataset',targetId:dataset,baseRevision:1,status:'submitted'};
 assert.equal((await f.send('/metadata-changes/proposals','POST',{...base,change:{name:'新名称'}})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metadata-changes/proposals');assert.equal(f.seen.at(-1).method,'POST');
 assert.equal((await f.get('/metadata-changes/proposals?targetKind=dataset&targetId='+dataset+'&status=approved&limit=50')).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metadata-changes/proposals?targetKind=dataset&targetId='+dataset+'&status=approved&limit=50');
 assert.equal((await f.get('/metadata-changes/proposals/'+proposal)).status,200);
 assert.equal((await f.send('/metadata-changes/proposals/'+proposal+'/approve','POST',{})).status,200);
 assert.equal((await f.send('/metadata-changes/proposals/'+proposal+'/reject','POST',{reason:'不符合规范'})).status,200);
 assert.equal((await f.send('/metadata-changes/proposals/'+proposal+'/apply','POST',{})).status,200);
 assert.equal((await f.get('/metadata-changes/log?targetKind=dataset&targetId='+dataset+'&limit=100')).status,200);
 assert.equal((await f.send('/metadata-changes/log/'+log+'/replay','POST',{})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metadata-changes/log/'+log+'/replay');
 assert.equal((await f.get('/metadata-changes/projects?targetKind=dataset&targetId='+dataset)).status,200);
 assert.equal((await f.send('/metadata-changes/rebuild','POST',{dryRun:true})).status,200);
 assert.equal(f.seen.at(-1).url,'/api/data/metadata-changes/rebuild');
 // Closed query keys, page bounds, target pairing and status vocabulary are enforced by the host.
 for(const query of ['?limit=101','?status=unknown','?targetKind=dataset','?targetId='+dataset,'?page=1','?targetKind=other&targetId='+dataset,'?targetKind=dataset&targetId='+dataset+'&cursor=bad%20cursor'])assert.equal((await f.get('/metadata-changes/proposals'+query)).status,400,query);
 assert.equal((await f.get('/metadata-changes/projects?limit=1001')).status,400);
 assert.equal((await f.get('/metadata-changes/projects?limit=1000')).status,200);
 assert.equal((await f.get('/metadata-changes/log?status=approved')).status,400);
 // Caller identity and oversized bodies are rejected before any upstream dispatch.
 assert.equal((await f.send('/metadata-changes/proposals','POST',{...base,change:{name:'x'},workspaceId:'other'})).status,400);
 assert.equal((await f.send('/metadata-changes/proposals','POST',{...base,change:{description:'x'.repeat(25_000)}})).status,413);
 assert.equal((await f.send('/metadata-changes/proposals','POST',{...base,change:{name:'x'}},{'X-Workspace-Id':'other'})).status,400);
 assert.equal((await f.get('/metadata-changes/proposals/'+proposal+'/approve')).status,405);
 assert.equal((await f.send('/metadata-changes/proposals/'+proposal,'POST',{})).status,405);
 assert.equal((await f.get('/metadata-changes/log/'+log+'/replay')).status,405);
 assert.equal((await f.get('/metadata-changes/unknown')).status,404);
 // The last accepted request reaches the backend; the rejected ones never did.
 assert.equal(f.seen.at(-1).url,'/api/data/metadata-changes/projects?limit=1000');
 assert.equal(f.seen.at(-1).authorization,'Bearer synthetic-data-transport');
});
