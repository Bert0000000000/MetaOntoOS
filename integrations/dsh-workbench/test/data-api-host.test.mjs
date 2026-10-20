import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';

const prefix='/metaontoos-platform/data-api';
const dataset='a'.repeat(64),table=dataset+'.t.TVJQ',document=dataset+'.d';
const update={revision:0,name:'MRP 计划',description:'来自已保存数据',status:'active'};
const registration={requestId:'registration-1',taskId:'task-1',taskRevision:0,modelRevision:0,files:[{fileId:'file-1',sheets:['CSV'],includeDocument:false}]};

test('registration POST forwards only task selections with the same session and bounded authority',async t=>{
 const f=await fixture(t),post=(value,extra={},path='/registrations')=>fetch(f.origin+prefix+path,{method:'POST',headers:{Origin:f.origin,'Content-Type':'application/json',Cookie:'metaontoos_session=current',...extra},body:JSON.stringify(value)});
 assert.equal((await post(registration)).status,200);
 assert.equal(f.seen[0].url,'/api/data/registrations');assert.equal(f.seen[0].method,'POST');assert.equal(f.seen[0].cookie,'metaontoos_session=current');assert.deepEqual(JSON.parse(f.seen[0].body),registration);
 for(const bad of [{...registration,workspaceId:'other'},{...registration,dataSetId:dataset},{...registration,taskRevision:-1},{...registration,files:[{...registration.files[0],assetRef:{}}]},{...registration,files:[]}])assert.equal((await post(bad)).status,400);
 assert.equal((await post(registration,{Origin:'https://attacker.test'})).status,403);
 assert.equal((await post(registration,{'X-Workspace-Id':'other'})).status,400);
 assert.equal((await post(registration,{},'/registrations?modelRevision=0')).status,400);
 assert.equal((await f.get('/registrations')).status,405);assert.equal(f.seen.length,1);
});

async function listen(t,handler){
 const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();});
 return {server,url:`http://127.0.0.1:${server.address().port}`};
}
async function fixture(t,options={}){
 const {createDataApiHandler}=await import('../src/data-api-host.mjs');
 const seen=[];let admitted=true,upstreamStatus=200,payload='{}',contentType='application/json',origin;
 const upstream=await listen(t,async(req,res)=>{
  let body='';for await(const part of req)body+=part;
  seen.push({url:req.url,method:req.method,authorization:req.headers.authorization,cookie:req.headers.cookie,origin:req.headers.origin,operator:req.headers['x-operator-id'],body});
  res.writeHead(upstreamStatus,{'Content-Type':contentType,'X-Private-Token':'hidden',Authorization:'must-stay-private','Set-Cookie':'native=hidden'});res.end(payload);
 });
 const host=await listen(t,createDataApiHandler({config:{origin:upstream.url,token:'synthetic-data-transport',authMode:'account'},authorize:()=>admitted?undefined:401,origin:()=>origin,...options}));origin=host.url;
 const get=(path,headers={})=>fetch(origin+prefix+path,{headers:{Cookie:'dsh=private; metaontoos_session=current; other=private',...headers}});
 const put=(path,value=update,headers={})=>fetch(origin+prefix+path,{method:'PUT',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'metaontoos_session=current',...headers},body:typeof value==='string'?value:JSON.stringify(value)});
 return {origin,seen,get,put,admit:value=>{admitted=value;},respond:(status,value,type='application/json')=>{upstreamStatus=status;payload=value;contentType=type;}};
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
