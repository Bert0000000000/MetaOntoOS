import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
const mod=await import('../src/personal-runtime-broker.mjs').catch(()=>({}));

test('bounded object query POST crosses the real broker with its live account, and rejects routes, methods and untrusted arguments',async t=>{
 const seen=[];let valid=true;
 const backend=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;seen.push({path:req.url,method:req.method,body:JSON.parse(raw),cookie:req.headers.cookie,match:req.headers['x-metaontoos-account-match'],authorization:req.headers.authorization});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({objectId:'orders',status:'empty',sources:[]}));});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 const broker=mod.createRuntimeBroker({config:{origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport'},origin:'http://localhost:3103',workspaceId:'workspace',verify:async()=>{if(!valid)throw Object.assign(Error('denied'),{status:401});return {user:{id:'account-a'},expiresAt:new Date(Date.now()+60000).toISOString()};}});
 const grant=await broker.resolve('metaontoos_session=a'),server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await broker.close();for(const value of [server,backend])value.closeAllConnections();await Promise.all([server,backend].map(value=>new Promise(r=>value.close(r))));});
 const base='http://127.0.0.1:'+server.address().port,path='/api/ontology/objects/query';
 const input={request:{objectId:'orders',mode:'draft'}};
 const call=(body=input,{route=path,method='POST',cookie='metaontoos_session=a',token=grant.owner.capability,contentType='application/json',origin='http://localhost:3103'}={})=>fetch(base+route,{method,headers:{Authorization:'Bearer '+token,Cookie:cookie,Origin:origin,'Content-Type':contentType},...(['GET','HEAD'].includes(method)?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
 await t.test('forwards only the exact read with trusted account identity',async()=>{
  const response=await call();assert.equal(response.status,200);assert.equal((await response.json()).status,'empty');assert.deepEqual(seen,[{path,method:'POST',body:input,cookie:'metaontoos_session=a',match:'account-a',authorization:'Bearer private-transport'}]);
 });
 await t.test('admits bounded published and draft read contracts',async()=>{
  for(const body of [{request:{objectId:'orders',mode:'published',version:'1.0',page:1,pageSize:100}},{request:{objectId:'orders',mode:'draft',pageSize:1}},{request:{objectId:'orders',mode:'published',filters:[{propertyId:'amount',op:'gte',value:10}]}}]){assert.equal((await call(body)).status,200);assert.deepEqual(seen.at(-1).body,body);}
 });
 await t.test('rejects a raw traversal alias even if URL normalization would match the query path',async()=>{
  const before=seen.length;
  const result=await new Promise((resolve,reject)=>{const upload=request(base,{path:path+'/extra/../../query',method:'POST',headers:{Authorization:'Bearer '+grant.owner.capability,'Content-Type':'application/json'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});upload.on('error',reject);upload.end(JSON.stringify(input));});
  assert.equal(result,400);assert.equal(seen.length,before);
 });
 const rejected=[
  ['unknown route',input,{route:path+'/extra'},404],['encoded path',input,{route:'/api/ontology/objects/%71uery'},400],['query',input,{route:path+'?accountId=b'},400],
  ['GET',input,{method:'GET'},405],['PUT',input,{method:'PUT'},405],['DELETE',input,{method:'DELETE'},405],
  ['wrong origin',input,{origin:'http://evil.invalid'},403],['other cookie',input,{cookie:'metaontoos_session=b'},403],['no capability',input,{token:'unknown'},401],
  ['wrong content type',input,{contentType:'text/plain'},415],['malformed JSON','{',{},422],['missing request',{}, {},422],['array request',{request:[]},{},422],
  ['outer identity',{...input,accountId:'b'},{},422],['inner identity',{request:{...input.request,workspaceId:'b'}},{},422],['arbitrary URL',{request:{...input.request,url:'http://evil.invalid'}},{},422],
  ['missing object',{request:{mode:'draft'}},{},422],['bad object',{request:{objectId:'bad\u0000',mode:'draft'}},{},422],['bad mode',{request:{objectId:'orders',mode:'local'}},{},422],
  ['null mode',{request:{objectId:'orders',mode:null}},{},422],['draft version',{request:{objectId:'orders',mode:'draft',version:'1.0'}},{},422],['oversized version',{request:{objectId:'orders',mode:'published',version:'1'.repeat(101)}},{},422],
  ['large page size',{request:{objectId:'orders',mode:'draft',pageSize:101}},{},422],['negative page',{request:{objectId:'orders',mode:'draft',page:0}},{},422],
  ['unknown filter op',{request:{objectId:'orders',mode:'draft',filters:[{propertyId:'amount',op:'like',value:'a'}]}},{},422],
  ['oversized request',JSON.stringify({request:{objectId:'x'.repeat(17000),mode:'draft'}}),{},413],
 ];
 for(const [name,body,options,status]of rejected)await t.test(name,async()=>{const before=seen.length;assert.equal((await call(body,options)).status,status);assert.equal(seen.length,before,'rejected input must never reach the backend');});
 await t.test('rechecks the live account before forwarding the query',async()=>{valid=false;const before=seen.length;const response=await call();assert.equal(response.status,401);assert.equal((await response.json()).code,'PERSONAL_ACCOUNT_UNAUTHORIZED');assert.equal(seen.length,before);});
});

for(const path of ['/credentials','/api/ontology/objects/query'])for(const rotation of ['suspend','revoke'])for(const boundary of ['request body','buffered response'])test('private old-bearer '+path+' request is invalid after '+boundary+' rotation found by '+rotation,async t=>{
 let hits=0,bodyReading,respond;const reading=new Promise(r=>bodyReading=r),upstreamWaiting=new Promise(r=>respond=r);let finishResponse;
 const backend=createServer(async(req,res)=>{for await(const part of req){}hits++;res.writeHead(200,{'Content-Type':'application/json'});res.write('"synthetic-');finishResponse=()=>res.end('credential"');respond();if(boundary==='request body')finishResponse();});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 const broker=mod.createRuntimeBroker({config:{origin:'http://127.0.0.1:'+backend.address().port,token:'synthetic'},origin:'http://localhost:3103',workspaceId:'workspace',verify:async()=>({user:{id:'same'},capabilities:{dshAdmin:false},expiresAt:new Date(Date.now()+60000).toISOString()})});
 const initial=await broker.resolve('metaontoos_session=a');
 const server=createServer((req,res)=>{req.on('newListener',event=>{if(event==='readable')queueMicrotask(bodyReading);});return broker.handler(req,res);});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await broker.close();for(const value of [server,backend])value.closeAllConnections();await Promise.all([server,backend].map(value=>new Promise(r=>value.close(r))));});
 const payload=JSON.stringify(path==='/credentials'?{operation:'resolve',key:'SYNTHETIC_KEY'}:{request:{objectId:'orders',mode:'draft'}});let upload;
 const completed=new Promise((resolve,reject)=>{upload=request('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers:{Authorization:'Bearer '+initial.owner.capability,Cookie:'metaontoos_session=a','Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}},res=>{let text='';res.on('data',part=>text+=part);res.on('end',()=>resolve({status:res.statusCode,text}));});upload.on('error',reject);upload.write(payload.slice(0,1));});
 if(boundary==='request body')await reading;else{upload.end(payload.slice(1));await upstreamWaiting;}
 await broker[rotation]('metaontoos_session=a');broker.resume('metaontoos_session=a');const nextCookie=rotation==='revoke'?'metaontoos_session=b':'metaontoos_session=a';const replacement=await broker.resolve(nextCookie);assert.notEqual(replacement.owner.capability,initial.owner.capability);
 if(boundary==='request body')upload.end(payload.slice(1));else finishResponse();
 const result=await completed;assert.equal(result.status,403);assert.equal(result.text.includes('synthetic-credential'),false);assert.equal(hits,boundary==='request body'?0:1);
 const current=await broker.resolve(nextCookie);assert.notEqual(current.owner.capability,initial.owner.capability);if(replacement)assert.equal(current.owner.capability,replacement.owner.capability,'stale failure must not destroy the replacement grant');
 const session=capability=>fetch('http://127.0.0.1:'+server.address().port+'/api/auth/session',{headers:{Authorization:'Bearer '+capability,Cookie:nextCookie}});
 assert.equal((await session(initial.owner.capability)).status,401);assert.equal((await session(current.owner.capability)).status,200);
});

test('private session read cannot reverse a concurrent login activation while live verification awaits',async t=>{
 let hold=false,admitted,release;const waiting=new Promise(r=>admitted=r),held=new Promise(r=>release=r);
 const broker=mod.createRuntimeBroker({config:{},origin:'http://localhost:3103',workspaceId:'workspace',verify:async cookie=>{const identity={user:{id:'same'},capabilities:{dshAdmin:false},expiresAt:new Date(Date.now()+60000).toISOString()};if(hold&&cookie.endsWith('=a')){admitted();await held;}return identity;}});
 const first=await broker.resolve('metaontoos_session=a');const server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await broker.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 hold=true;const response=fetch('http://127.0.0.1:'+server.address().port+'/api/auth/session',{headers:{Authorization:'Bearer '+first.owner.capability,Cookie:'metaontoos_session=a'}});await waiting;
 await broker.suspend('metaontoos_session=a');const replacement=await broker.resolve('metaontoos_session=b');release();const result=await response;assert.equal(result.status,403);
 assert.equal((await broker.resolve('metaontoos_session=b')).owner.capability,replacement.owner.capability,'the stale private check must not rotate a fresh public mode back');
});
test('ordinary account self-management survives platform role changes in the same activation',async()=>{
 let role=false;const stopped=[];
 const broker=mod.createRuntimeBroker({config:{},origin:'http://localhost:3103',workspaceId:'workspace',verify:async()=>({user:{id:'same'},capabilities:{dshAdmin:role},expiresAt:new Date(Date.now()+60000).toISOString()}),onEmpty:owner=>stopped.push(owner)});
 const initial=await broker.resolve('metaontoos_session=a');assert.equal(initial.owner.administration,true);
 for(const value of [true,false,undefined]){role=value;const current=await broker.resolve('metaontoos_session=a');assert.equal(current.owner.administration,true);assert.equal(current.owner.capability,initial.owner.capability);assert.equal(current.owner.accountId,'same');}
 assert.deepEqual(stopped,[]);await broker.close();
});
test('capability broker fixes credential owner, validates live grants and refuses service administration',async t=>{
 const seen=[],valid=new Set(['metaontoos_session=a','metaontoos_session=b']),emptied=[];
 const backend=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;seen.push({url:req.url,cookie:req.headers.cookie,match:req.headers['x-metaontoos-account-match'],auth:req.headers.authorization,origin:req.headers.origin});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(req.url.includes('credentials')?'owner-value':{ready:true}));});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>backend.close(r)));
 const config={origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport',authMode:'account'};
 const verify=async cookie=>{if(!valid.has(cookie))throw Object.assign(new Error('denied'),{status:401});const id=cookie.endsWith('=a')?'account-a':'account-b';return {user:{id,principalId:id,email:id+'@example.test',label:id},expiresAt:new Date(Date.now()+60000).toISOString()};};
 const broker=mod.createRuntimeBroker?.({config,origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify,onEmpty:owner=>emptied.push(owner.accountId)});
 assert.ok(broker,'scoped broker must exist');
 const a=await broker.resolve('metaontoos_session=a'),b=await broker.resolve('metaontoos_session=b');
 assert.notEqual(a.owner.capability,b.owner.capability);assert.equal(a.owner.accountId,'account-a');
 const server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port;
 const post=(path,capability,body,cookie)=>fetch(url+path,{method:'POST',headers:{Authorization:'Bearer '+capability,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
 assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY'})).status,200);
 assert.equal(seen.at(-1).cookie,'metaontoos_session=a');assert.equal(seen.at(-1).match,'account-a');assert.equal(seen.at(-1).auth,'Bearer private-transport');
 const hostConfig=capability=>fetch(url+'/api/internal/dsh/config',{headers:{Authorization:'Bearer '+capability}});
 assert.equal((await hostConfig(a.owner.capability)).status,200);assert.equal(seen.at(-1).cookie,undefined);assert.equal(seen.at(-1).match,undefined);
 assert.equal((await hostConfig('unknown')).status,401);
 const count=seen.length;
 assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY'},'metaontoos_session=b')).status,403);
 assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY',accountId:'account-b'})).status,422);
 assert.equal((await post('/api/auth/accounts',a.owner.capability,{})).status,404);
 assert.equal((await post('/credentials','unknown',{})).status,401);assert.equal(seen.length,count);
 valid.delete('metaontoos_session=a');assert.equal((await post('/credentials',a.owner.capability,{operation:'resolve',key:'OWN_KEY'})).status,403);
 assert.deepEqual(emptied,['account-a']);assert.equal(seen.length,count);
 assert.equal((await post('/credentials',b.owner.capability,{operation:'resolve',key:'OWN_KEY'})).status,200);
 await broker.suspend('metaontoos_session=b');
 await assert.rejects(()=>broker.resolve('metaontoos_session=b'));
 broker.resume('metaontoos_session=b');
 assert.equal((await broker.resolve('metaontoos_session=b')).owner.accountId,'account-b');
 await broker.close();
});

test('runtime employee reads are exact GET-only paths bound to the active account grant',async t=>{
 const seen=[],employeeId='11111111-1111-4111-8111-111111111111';
 const backend=createServer(async(req,res)=>{for await(const part of req){}seen.push({url:req.url,cookie:req.headers.cookie,match:req.headers['x-metaontoos-account-match']});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(req.url==='/api/ai/employees'?{employees:[]}:{employeeId,version:1,name:'资料分析员',config:{},publishedAt:'2026-10-17T00:00:00.000Z'}));});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>backend.close(r)));
 const broker=mod.createRuntimeBroker({config:{origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport'},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async()=>({user:{id:'account-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 const grant=await broker.resolve('metaontoos_session=a');
 const server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await broker.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const base='http://127.0.0.1:'+server.address().port,capability=grant.owner.capability;
 const get=(path,token=capability)=>fetch(base+path,{headers:{Authorization:'Bearer '+token}});
 assert.equal((await get('/api/ai/employees')).status,200);
 assert.equal(seen.at(-1).url,'/api/ai/employees');assert.equal(seen.at(-1).cookie,'metaontoos_session=a');assert.equal(seen.at(-1).match,'account-a');
 assert.equal((await get(`/api/ai/employees/${employeeId}/versions/1`)).status,200);
 assert.equal(seen.at(-1).url,`/api/ai/employees/${employeeId}/versions/1`);
 assert.equal((await get('/api/ai/resources')).status,404);
 assert.equal((await get('/api/ai/employees?kind=employee')).status,400);
 assert.equal((await get('/api/ai/employees/not-a-uuid/versions/1')).status,404);
 assert.equal((await get(`/api/ai/employees/${employeeId}/versions/0`)).status,404);
 const post=await fetch(base+'/api/ai/employees',{method:'POST',headers:{Authorization:'Bearer '+capability,'Content-Type':'application/json'},body:'{}'});
 assert.equal(post.status,405);
 const runEvent=await fetch(base+'/api/ai/runs/events',{method:'POST',headers:{Authorization:'Bearer '+capability,'Content-Type':'application/json'},body:JSON.stringify({events:[]})});
 assert.equal(runEvent.status,200);assert.equal(seen.at(-1).url,'/api/ai/runs/events');assert.equal(seen.at(-1).cookie,'metaontoos_session=a');assert.equal(seen.at(-1).match,'account-a');
 assert.equal((await get('/api/ai/runs/events')).status,405);
 assert.equal((await get('/api/ai/runs')).status,404);
 assert.equal((await get('/api/ai/employees','unknown')).status,401);
});

test('runtime tools can read published kernel and semantic object pages through bounded GET queries',async t=>{
 const seen=[];
 const backend=createServer(async(req,res)=>{for await(const part of req){}seen.push({url:req.url,match:req.headers['x-metaontoos-account-match'],cookie:req.headers.cookie});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({items:[],pagination:{total:0,totalPages:0}}));});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 const broker=mod.createRuntimeBroker({config:{origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport'},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async()=>({user:{id:'account-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 const grant=await broker.resolve('metaontoos_session=a'),server=createServer(broker.handler);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await broker.close();for(const value of [server,backend])value.closeAllConnections();await Promise.all([server,backend].map(value=>new Promise(r=>value.close(r))));});
 const base='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+grant.owner.capability,Cookie:'metaontoos_session=a',Origin:'http://127.0.0.1:3103'};
 const get=path=>fetch(base+path,{headers});
 const modelPath='/api/ontology/kernel/models?page=1&pageSize=50';
 assert.equal((await get(modelPath)).status,200);assert.equal(seen.at(-1).url,modelPath);assert.equal(seen.at(-1).match,undefined);
 const versionPath='/api/ontology/kernel/models/local-ontology/versions/23.1';
 assert.equal((await get(versionPath)).status,200);assert.equal(seen.at(-1).url,versionPath);
 const activePath='/api/ontology/kernel/models/active?typeId=ot-mfg-0001';
 assert.equal((await get(activePath)).status,200);assert.equal(seen.at(-1).url,activePath);
 assert.equal((await get('/api/ontology/kernel/models/active')).status,200,'the legacy workspace pointer read stays available');
 const semanticPath='/api/data/semantic/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=1&pageSize=1';
 assert.equal((await get(semanticPath)).status,200);assert.equal(seen.at(-1).url,semanticPath);assert.equal(seen.at(-1).match,undefined);
 assert.equal((await get(modelPath+'&extra=1')).status,400);
 assert.equal((await get('/api/ontology/kernel/models?pageSize=51')).status,400);
 assert.equal((await get('/api/ontology/kernel/models/active?typeId=bad%20id')).status,400);
 assert.equal((await get(activePath+'&modelId=x')).status,400);
 assert.equal((await get('/api/data/semantic/objects?modelId=local-ontology&version=23.1&page=1&pageSize=1')).status,400);
 assert.equal((await fetch(base+modelPath,{method:'POST',headers})).status,405);
});
test('runtime tools may read a bounded semantic table and nothing wider',async t=>{
 const seen=[];
 const backend=createServer(async(req,res)=>{for await(const part of req){}seen.push({url:req.url,match:req.headers['x-metaontoos-account-match']});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({model:{modelId:'local-ontology',version:'1.1',digest:'a'.repeat(64)},dataRevision:'1',columns:[],rows:[],total:0}));});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 const broker=mod.createRuntimeBroker({config:{origin:'http://127.0.0.1:'+backend.address().port,token:'private-transport'},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async()=>({user:{id:'account-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 const grant=await broker.resolve('metaontoos_session=a'),server=createServer(broker.handler);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await broker.close();for(const value of [server,backend])value.closeAllConnections();await Promise.all([server,backend].map(value=>new Promise(r=>value.close(r))));});
 const base='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+grant.owner.capability,Cookie:'metaontoos_session=a',Origin:'http://127.0.0.1:3103'};
 const get=path=>fetch(base+path,{headers}),table='/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&limit=1000&offset=0';
 assert.equal((await get(table)).status,200);assert.equal(seen.at(-1).url,table);assert.equal(seen.at(-1).match,undefined,'a private tool read never claims an account identity');
 assert.equal((await get('/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material')).status,200,'limit and offset stay optional inside the bounded contract');
 for(const path of [
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&limit=10',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&limit=0',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&limit=1001',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&offset=-1',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&offset=1.5',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&dataRevision=01',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&page=1',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&typeVersion=2',
  '/api/data/semantic/table?modelId=bad%20id&version=1.1&typeId=object-poc-material',
  '/api/data/semantic/table?modelId=local-ontology&version=1.1&typeId=object-poc-material&search=x',
 ])assert.equal((await get(path)).status,400,path);
 assert.equal((await fetch(base+table,{method:'POST',headers})).status,405);
 // The kernel directory keeps its narrow contract: page and pageSize only, never a type filter.
 assert.equal((await get('/api/ontology/kernel/models?page=1&pageSize=50&typeId=x')).status,400);
 assert.equal((await get('/api/ontology/kernel/models?page=1&pageSize=50')).status,200);
});
test('a new grant waits for the previous account instance to finish stopping',async()=>{
 let finishStop,stopping=false;
 const stopped=new Promise(r=>{finishStop=r;});
 const broker=mod.createRuntimeBroker({config:{},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async cookie=>({user:{id:'same-account'},expiresAt:new Date(Date.now()+60000).toISOString()}),onEmpty:async()=>{stopping=true;await stopped;stopping=false;}});
 await broker.resolve('metaontoos_session=old');const revoke=broker.revoke('metaontoos_session=old');
 await new Promise(r=>setImmediate(r));assert.equal(stopping,true);
 let admitted=false;const admission=broker.resolve('metaontoos_session=new').then(value=>{admitted=true;return value;});
 await new Promise(r=>setImmediate(r));assert.equal(admitted,false,'new grant must not race the old container stop');
 finishStop();await revoke;assert.equal((await admission).owner.accountId,'same-account');await broker.close();
});

test('temporary identity failure denies the request without deleting a grant, and concurrent checks share only in-flight verification',async t=>{
 let outage=false,checks=0,finish;const held=new Promise(r=>{finish=r;});let hold=false;const emptied=[];
 const broker=mod.createRuntimeBroker({config:{},origin:'http://127.0.0.1:3103',workspaceId:'workspace',verify:async()=>{checks++;if(hold)await held;if(outage)throw Object.assign(Error('unavailable'),{status:503});return {user:{id:'account-a'},expiresAt:new Date(Date.now()+60000).toISOString()};},onEmpty:owner=>emptied.push(owner.accountId)});
 const first=await broker.resolve('metaontoos_session=a');const server=createServer(broker.handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 outage=true;const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/auth/session',{headers:{Authorization:'Bearer '+first.owner.capability}});assert.equal(response.status,503);assert.deepEqual(emptied,[]);assert.equal(broker.owners().length,1);
 outage=false;assert.equal((await broker.resolve('metaontoos_session=a')).owner.capability,first.owner.capability);
 hold=true;const before=checks;const pending=[broker.resolve('metaontoos_session=a'),broker.resolve('metaontoos_session=a')];await new Promise(r=>setImmediate(r));assert.equal(checks-before,1);finish();await Promise.all(pending);hold=false;
 await broker.resolve('metaontoos_session=a');assert.equal(checks-before,2,'no cached admission after in-flight check completes');await broker.close();
});
