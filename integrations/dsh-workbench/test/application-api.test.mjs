import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {createApplicationApiHandler} from '../src/application-api-host.mjs';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
const listen=async handler=>{const server=createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));return {server,url:`http://127.0.0.1:${server.address().port}`,close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));}};};
const input=()=>({objectId:'orders',version:'1.0',actionId:'review',flowId:'flow',filters:[],parameters:{},idempotencyKey:randomUUID()});
test('application host bounds exact browser routes, overwrites authority and rechecks admission',async()=>{
 let rejected,seen=[],responseBytes=0,afterResponse=()=>{};
 const upstream=await listen(async(req,res)=>{let body='';for await(const p of req)body+=p;seen.push({path:req.url,headers:req.headers,body});afterResponse();res.setHeader('content-type','application/json');res.end(JSON.stringify({ok:true,padding:'x'.repeat(responseBytes)}));});
 const origin='http://127.0.0.1:3103';
 const host=await listen(createApplicationApiHandler({config:{origin:upstream.url,token:'host-private-token'},origin,authorize:()=>rejected}));
 const call=(path,body=input(),headers={})=>fetch(host.url+'/metaontoos-platform/application-api'+path,{method:body===undefined?'GET':'POST',headers:{origin,'content-type':'application/json',cookie:'metaontoos_session='+'x'.repeat(43),...headers},body:body===undefined?undefined:JSON.stringify(body)});
 try{
  assert.equal((await call('/proposals')).status,200);assert.equal(seen[0].headers['x-metaontoos-application-ingress'],'human');assert.equal(seen[0].headers.authorization,'Bearer host-private-token');assert.match(seen[0].headers.cookie,/metaontoos_session=/);
  for(const [path,status] of [['/proposals?x=1',400],['/proposals/%61',400],['/other',404],['/proposals/'+randomUUID(),405]])assert.equal((await call(path)).status,status);
  // A-F-11: a rejected path or method must name that defect; the shared catch-all wording used to
  // claim the proposal or authorization was at fault for every failure, including a stray query string.
  for(const [path,fragment] of [['/proposals?x=1',/路径无效/],['/other',/应用接口不存在/],['/proposals/'+randomUUID(),/不支持此请求方法/]]){
   const response=await call(path);const body=await response.json();
   assert.match(body.message,fragment,path);assert.doesNotMatch(body.message,/提案与授权/,path);
  }
  const plain=await fetch(host.url+'/metaontoos-platform/application-api/proposals',{method:'POST',headers:{origin,cookie:'metaontoos_session='+'x'.repeat(43)},body:'{}'});
  assert.equal(plain.status,415);assert.match((await plain.json()).message,/JSON/);
  for(const headers of [{'x-metaontoos-application-ingress':'agent'},{'x-role':'admin'},{'x-channel':'human'}])assert.equal((await call('/proposals',input(),headers)).status,422);
  assert.equal((await call('/proposals',{...input(),targets:[]})).status,422);
  assert.equal((await call('/proposals',input(),{origin:'https://hostile.invalid'})).status,403);
  assert.equal((await call('/proposals',{...input(),parameters:{text:'x'.repeat(17000)}})).status,413);
  responseBytes=2097152;assert.equal((await call('/proposals')).status,502);responseBytes=0;
  afterResponse=()=>{rejected=401;};assert.equal((await call('/proposals')).status,401);
 }finally{await host.close();await upstream.close();}
});
test('application host whitelists authoring and compensation routes with exact request validation',async()=>{
 let seen=[];
 const upstream=await listen(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({path:req.url,method:req.method,body});res.setHeader('content-type','application/json');res.end('{}');});
 const origin='http://127.0.0.1:3103';
 const host=await listen(createApplicationApiHandler({config:{origin:upstream.url,token:'host-private-token'},origin,authorize:()=>{}}));
 const call=(path,body)=>fetch(host.url+'/metaontoos-platform/application-api'+path,{method:body===undefined?'GET':'POST',headers:{origin,'content-type':'application/json',cookie:'metaontoos_session='+'z'.repeat(43)},body:body===undefined?undefined:JSON.stringify(body)});
 const draft={name:'订单复核应用',description:'',modelId:'orders-model',modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',forms:[{id:'form-1',name:'复核表单',fields:[{propertyId:'review',label:'复核',required:true}]}],tasks:[{id:'task-1',name:'复核任务',formId:'form-1'}]};
 const id=randomUUID();
 try{
  assert.equal((await call('/apps/save',{app:draft})).status,200);assert.equal(seen.at(-1).path,'/api/application/apps/save');
  assert.equal((await call('/apps/list',{limit:20})).status,200);assert.equal(seen.at(-1).path,'/api/application/apps/list');
  assert.equal((await call('/apps/'+id,undefined)).status,200);assert.equal(seen.at(-1).method,'GET');assert.equal(seen.at(-1).path,'/api/application/apps/'+id);
  assert.equal((await call('/apps/'+id+'/publish',{revision:0})).status,200);assert.equal(seen.at(-1).path,'/api/application/apps/'+id+'/publish');
  assert.equal((await call('/apps/'+id+'/retire',{revision:1})).status,200);assert.equal(seen.at(-1).path,'/api/application/apps/'+id+'/retire');
  assert.equal((await call('/proposals/'+id+'/compensate',{digest:'a'.repeat(64),revision:2,idempotencyKey:'compensate'})).status,200);assert.equal(seen.at(-1).path,'/api/application/proposals/'+id+'/compensate');
  assert.equal((await call('/apps/save',{app:{...draft,forms:[]}})).status,422);
  assert.equal((await call('/apps/list',{limit:51})).status,422);
  assert.equal((await call('/apps/'+id+'/publish',{revision:-1})).status,422);
  assert.equal((await call('/proposals/'+id+'/compensate',{digest:'a'.repeat(63),revision:2,idempotencyKey:'x'})).status,422);
  assert.equal((await call('/apps/'+id+'/publish',undefined)).status,405);
  assert.equal((await call('/apps/'+id+'/retire',undefined)).status,405);
 }finally{await host.close();await upstream.close();}
});
test('private broker exposes only proposal create/read and bounded capability with fixed agent ingress',async()=>{
 let calls=0,bodyCallback=()=>{};const seen=[];
 const upstream=await listen(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;calls++;seen.push({path:req.url,headers:req.headers,body});bodyCallback();res.setHeader('content-type','application/json');res.end('{}');});
 const cookie='metaontoos_session='+'y'.repeat(43),origin='http://127.0.0.1:3103';
 const broker=createRuntimeBroker({config:{origin:upstream.url,token:'host-private-token'},origin,workspaceId:'fixture',verify:async()=>({user:{id:'account'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 const owner=(await broker.resolve(cookie)).owner,server=await listen(broker.handler);
 const call=(path,body=input(),headers={})=>fetch(server.url+path,{method:body===null?'GET':'POST',headers:{authorization:'Bearer '+owner.capability,'content-type':'application/json',...headers},body:body===null?undefined:JSON.stringify(body)});
 try{
  assert.equal((await call('/api/application/proposals')).status,200);assert.equal(seen[0].headers['x-metaontoos-application-ingress'],'agent');assert.equal(seen[0].headers.cookie,cookie);
  const id=randomUUID();assert.equal((await call('/api/application/proposals/'+id,null)).status,200);
  const selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};assert.equal((await call('/api/application/capability',selection)).status,200);
  for(const suffix of ['/confirm','/execute','/result','/audit'])assert.equal((await call('/api/application/proposals/'+id+suffix)).status,404);
  assert.equal((await call('/api/application/proposals?actor=admin')).status,400);
  assert.equal((await call('/api/application/proposals/'+id)).status,405);
  const before=calls;for(const headers of [{'x-metaontoos-application-ingress':'human'},{'x-principal-id':'admin'},{'x-channel':'human'}])assert.equal((await call('/api/application/proposals',input(),headers)).status,403);assert.equal(calls,before);
  assert.equal((await call('/api/application/proposals',{...input(),actorId:'admin'})).status,422);
  bodyCallback=()=>{void broker.suspend(cookie);};assert.equal((await call('/api/application/proposals')).status,403);
 }finally{await broker.close();await server.close();await upstream.close();}
});
test('application host whitelists run session routes with exact paths, methods and response passthrough',async()=>{
 let seen=[],reply={status:200,body:{}};
 const upstream=await listen(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({path:req.url,method:req.method,headers:req.headers,body});res.writeHead(reply.status,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(reply.body));});
 const origin='http://127.0.0.1:3103';
 const host=await listen(createApplicationApiHandler({config:{origin:upstream.url,token:'host-private-token'},origin,authorize:()=>{}}));
 const cookie='metaontoos_session='+'r'.repeat(43);
 const call=(path,{method,body,headers={}}={})=>fetch(host.url+'/metaontoos-platform/application-api'+path,{method:method??(body===undefined?'GET':'POST'),headers:{origin,cookie,...(body===undefined||method==='GET'?{}:{'content-type':'application/json'}),...headers},body:typeof body==='string'?body:body===undefined?undefined:JSON.stringify(body)});
 const appId=randomUUID(),proposalId=randomUUID(),runId=randomUUID(),after=randomUUID();
 const expectForward=async(path,options,expectedPath,expectedMethod,expectedBody)=>{
  const before=seen.length,response=await call(path,options);
  assert.equal(response.status,200,path+' status');
  assert.deepEqual(await response.json(),reply.body,path+' body');
  assert.equal(response.headers.get('content-type'),'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(seen.length,before+1,path+' forwarded once');
  const hit=seen.at(-1);
  assert.equal(hit.path,expectedPath,path+' upstream path');
  assert.equal(hit.method,expectedMethod,path+' upstream method');
  assert.equal(hit.headers.authorization,'Bearer host-private-token');
  assert.equal(hit.headers['x-metaontoos-application-ingress'],'human');
  assert.equal(hit.headers.cookie,cookie);
  assert.equal(hit.headers.origin,origin);
  if(expectedBody===undefined){assert.equal(hit.body,'',path+' upstream body');}
  else {
   assert.match(hit.headers['content-type'],/^application\/json/,path+' upstream content type');
   assert.deepEqual(JSON.parse(hit.body),expectedBody,path+' upstream body');
  }
 };
 try{
  reply={status:200,body:{run:{id:runId,appId,status:'active'}}};
  await expectForward('/runs/start',{body:{appId}},'/api/application/runs/start','POST',{appId});
  reply={status:200,body:{runs:[{id:runId}],next:after}};
  await expectForward('/runs/list',{body:{limit:50,after,appId}},'/api/application/runs/list','POST',{limit:50,after,appId});
  await expectForward('/runs/list',{body:{limit:1}},'/api/application/runs/list','POST',{limit:1});
  await expectForward('/runs/list',{body:{limit:2},headers:{'content-type':'application/json; charset=utf-8'}},'/api/application/runs/list','POST',{limit:2});
  reply={status:200,body:{run:{id:runId,appId,status:'active'}}};
  await expectForward('/runs/'+runId,{},'/api/application/runs/'+runId,'GET',undefined);
  const eventBody={trigger:'record-selected'};
  await expectForward('/runs/'+runId+'/events',{body:eventBody},'/api/application/runs/'+runId+'/events','POST',eventBody);
  const proposalEvent={trigger:'proposal-confirmed',proposalId};
  await expectForward('/runs/'+runId+'/events',{body:proposalEvent},'/api/application/runs/'+runId+'/events','POST',proposalEvent);
  await expectForward('/runs/'+runId+'/close',{body:{}},'/api/application/runs/'+runId+'/close','POST',{});
  reply={status:409,body:{code:'APPLICATION_RUN_CLOSED',message:'本次运行已结束，请重新进入应用。'}};
  const conflict=await call('/runs/'+runId+'/close',{body:{}});
  assert.equal(conflict.status,409);
  assert.deepEqual(await conflict.json(),reply.body);
  const before=seen.length;
  for(const [path,method] of [
   ['/runs/start','GET'],['/runs/start','PUT'],['/runs/list','GET'],['/runs/list','DELETE'],
   ['/runs/'+runId,'POST'],['/runs/'+runId,'PUT'],
   ['/runs/'+runId+'/events','GET'],['/runs/'+runId+'/events','PUT'],
   ['/runs/'+runId+'/close','GET'],['/runs/'+runId+'/close','DELETE'],
  ]){
   const response=await call(path,{method,body:method==='GET'||method==='DELETE'?undefined:{appId}});
   assert.equal(response.status,405,method+' '+path);
   assert.equal((await response.json()).code,'METHOD_NOT_ALLOWED',method+' '+path);
  }
  for(const [path,method,body,status] of [
   ['/runs','GET',undefined,404],
   ['/runs/','GET',undefined,404],
   ['/runs/start/','POST',{appId},404],
   ['/runs/start/extra','POST',{appId},404],
   ['/runs/list/extra','POST',{limit:20},404],
   ['/runs/not-a-uuid','GET',undefined,404],
   ['/runs/'+runId.replaceAll('-',''),'GET',undefined,404],
   ['/runs/'+runId.slice(0,-1),'GET',undefined,404],
   ['/runs/'+runId+'0','GET',undefined,404],
   ['/runs/A'+runId.slice(1),'GET',undefined,404],
   ['/runs/'+runId.slice(0,-1)+'g','GET',undefined,404],
   ['/runs/not-a-uuid/events','POST',{trigger:'record-selected'},404],
   ['/runs/'+runId.slice(0,-1)+'/events','POST',{trigger:'record-selected'},404],
   ['/runs/'+runId+'/event','POST',{trigger:'record-selected'},404],
   ['/runs/'+runId+'/events/extra','POST',{trigger:'record-selected'},404],
   ['/runs/not-a-uuid/close','POST',{},404],
   ['/runs/'+runId+'/close/extra','POST',{},404],
   ['/runs/'+runId+'/other','POST',{},404],
   ['/runs/'+runId+'?x=1','GET',undefined,400],
   ['/runs/start?x=1','POST',{appId},400],
   ['/runs/list?x=1','POST',{limit:20},400],
   ['/runs/'+runId+'/events?x=1','POST',{trigger:'record-selected'},400],
   ['/runs/'+runId+'/close?x=1','POST',{},400],
   ['/runs/%61','GET',undefined,400],
   ['/runs/..%2Fstart','GET',undefined,400],
  ])assert.equal((await call(path,{method,body})).status,status,method+' '+path);
  assert.equal(seen.length,before,'rejected methods and paths never reach upstream');
 }finally{await host.close();await upstream.close();}
});
test('application host validates run contracts and enforces the 16 KiB run body limit before forwarding',async()=>{
 let seen=[];
 const upstream=await listen(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({path:req.url,method:req.method,body});res.setHeader('content-type','application/json');res.end('{}');});
 const origin='http://127.0.0.1:3103';
 const host=await listen(createApplicationApiHandler({config:{origin:upstream.url,token:'host-private-token'},origin,authorize:()=>{}}));
 const cookie='metaontoos_session='+'s'.repeat(43);
 const call=(path,{raw,body,headers={},method='POST'}={})=>fetch(host.url+'/metaontoos-platform/application-api'+path,{method,headers:{origin,cookie,'content-type':'application/json',...headers},body:raw??(body===undefined?undefined:JSON.stringify(body))});
 const post=(path,body,headers)=>call(path,{body,headers});
 const appId=randomUUID(),proposalId=randomUUID(),runId=randomUUID();
 try{
  const before=seen.length;
  for(const [path,body] of [
   ['/runs/start',{appId:'not-a-uuid'}],
   ['/runs/start',{}],
   ['/runs/start',{appId,extra:true}],
   ['/runs/start',{appId:appId.toUpperCase()}],
   ['/runs/start',null],
   ['/runs/list',{}],
   ['/runs/list',{limit:0}],
   ['/runs/list',{limit:51}],
   ['/runs/list',{limit:20.5}],
   ['/runs/list',{limit:'20'}],
   ['/runs/list',{limit:20,after:'not-a-uuid'}],
   ['/runs/list',{limit:20,appId:'not-a-uuid'}],
   ['/runs/list',{limit:20,after:null}],
   ['/runs/list',{limit:20,extra:1}],
   ['/runs/'+runId+'/events',{}],
   ['/runs/'+runId+'/events',{trigger:'unknown'}],
   ['/runs/'+runId+'/events',{trigger:42}],
   ['/runs/'+runId+'/events',{trigger:'proposal-confirmed'}],
   ['/runs/'+runId+'/events',{trigger:'proposal-confirmed',proposalId:'not-a-uuid'}],
   ['/runs/'+runId+'/events',{trigger:'proposal-confirmed',proposalId:proposalId.toUpperCase()}],
   ['/runs/'+runId+'/events',{trigger:'proposal-confirmed',proposalId,extra:1}],
   ['/runs/'+runId+'/events',{trigger:'record-selected',proposalId}],
   ['/runs/'+runId+'/events',{trigger:'app-open',proposalId}],
   ['/runs/'+runId+'/events',{trigger:'request-failed',proposalId}],
   ['/runs/'+runId+'/events',[]],
   ['/runs/'+runId+'/close',{revision:0}],
   ['/runs/'+runId+'/close',{extra:1}],
   ['/runs/'+runId+'/close',[]],
   ['/runs/'+runId+'/close',null],
  ]){
   const response=await post(path,body);
   assert.equal(response.status,422,path+' '+JSON.stringify(body));
   assert.equal((await response.json()).code,'INVALID_APPLICATION_REQUEST',path+' '+JSON.stringify(body));
  }
  for(const raw of ['{','','null','[]','"text"']){
   const response=await call('/runs/start',{raw});
   assert.equal(response.status,422,'raw '+JSON.stringify(raw));
   assert.equal((await response.json()).code,'INVALID_APPLICATION_REQUEST','raw '+JSON.stringify(raw));
  }
  const validByRoute=[
   ['/runs/start',{appId}],
   ['/runs/list',{limit:20}],
   ['/runs/'+runId+'/events',{trigger:'record-selected'}],
   ['/runs/'+runId+'/close',{}],
  ];
  for(const [path,body] of validByRoute)for(const contentType of ['text/plain','application/json-patch+json','application/x-www-form-urlencoded']){
   const response=await post(path,body,{'content-type':contentType});
   assert.equal(response.status,415,path+' '+contentType);
   assert.equal((await response.json()).code,'JSON_REQUIRED',path+' '+contentType);
  }
  for(const [path,body,headers] of [
   ['/runs/start',{appId},{'x-metaontoos-application-ingress':'agent'}],
   ['/runs/'+runId+'/events',{trigger:'record-selected'},{'x-account-id':'other'}],
   ['/runs/'+runId+'/close',{}, {'x-role':'admin'}],
   ['/runs/list',{limit:20},{'x-channel':'human'}],
  ]){
   const response=await post(path,body,headers);
   assert.equal(response.status,422,path+' '+Object.keys(headers)[0]);
   assert.equal((await response.json()).code,'CALLER_IDENTITY_FORBIDDEN');
  }
  const foreignOrigin=await post('/runs/'+runId+'/close',{}, {'origin':'https://foreign.test'});
  assert.equal(foreignOrigin.status,403);
  assert.equal((await foreignOrigin.json()).code,'UNTRUSTED_ORIGIN');
  assert.equal(seen.length,before,'invalid or spoofed run requests never reach upstream');
  const serialized=JSON.stringify({appId});
  const atLimit=serialized+' '.repeat(16384-Buffer.byteLength(serialized));
  assert.equal(Buffer.byteLength(atLimit),16384);
  assert.equal((await call('/runs/start',{raw:atLimit})).status,200);
  assert.equal(seen.length,before+1);
  assert.equal(seen.at(-1).path,'/api/application/runs/start');
  assert.equal(Buffer.byteLength(seen.at(-1).body),16384);
  assert.deepEqual(JSON.parse(seen.at(-1).body),{appId});
  const forwarded=seen.length;
  for(const [path,body] of validByRoute){
   const compact=JSON.stringify(body);
   const overLimit=compact+' '.repeat(16385-Buffer.byteLength(compact));
   assert.equal(Buffer.byteLength(overLimit),16385);
   assert.equal((await call(path,{raw:overLimit})).status,413,path+' 16385 bytes');
  }
  assert.equal((await call('/runs/start',{raw:JSON.stringify({appId,padding:'x'.repeat(16384)})})).status,413);
  assert.equal(seen.length,forwarded,'oversized run requests never reach upstream');
 }finally{await host.close();await upstream.close();}
});
test('application host whitelists version history reads with exact paths, methods and identity checks',async()=>{
 let seen=[];
 const upstream=await listen(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({path:req.url,method:req.method,headers:req.headers,body});res.setHeader('content-type','application/json');res.end(JSON.stringify({ok:true}));});
 const origin='http://127.0.0.1:3103';
 const host=await listen(createApplicationApiHandler({config:{origin:upstream.url,token:'host-private-token'},origin,authorize:()=>{}}));
 const cookie='metaontoos_session='+'v'.repeat(43);
 const call=(path,{method='GET',headers={},body}={})=>fetch(host.url+'/metaontoos-platform/application-api'+path,{method,headers:{origin,cookie,...headers},body});
 const appId=randomUUID();
 try{
  for(const path of ['/apps/'+appId+'/versions','/apps/'+appId+'/versions/1','/apps/'+appId+'/versions/2147483647']){
   const response=await call(path);
   assert.equal(response.status,200,path);
   assert.deepEqual(await response.json(),{ok:true});
   assert.equal(seen.at(-1).path,'/api/application'+path);
   assert.equal(seen.at(-1).method,'GET');
   assert.equal(seen.at(-1).body,'');
   assert.equal(seen.at(-1).headers.authorization,'Bearer host-private-token');
   assert.equal(seen.at(-1).headers['x-metaontoos-application-ingress'],'human');
   assert.equal(seen.at(-1).headers.cookie,cookie);
  }
  const before=seen.length;
  // Version history is read-only: mutations never forward.
  for(const method of ['POST','PUT','DELETE'])for(const path of ['/apps/'+appId+'/versions','/apps/'+appId+'/versions/1']){
   const response=await call(path,{method,body:method==='DELETE'?undefined:'{}'});
   assert.equal(response.status,405,method+' '+path);
   assert.equal((await response.json()).code,'METHOD_NOT_ALLOWED',method+' '+path);
  }
  for(const [path,status] of [
   ['/apps/'+appId+'/versions/',404],
   ['/apps/'+appId+'/versions/0',404],
   ['/apps/'+appId+'/versions/-1',404],
   ['/apps/'+appId+'/versions/01',404],
   ['/apps/'+appId+'/versions/1.5',404],
   ['/apps/'+appId+'/versions/abc',404],
   ['/apps/'+appId+'/versions/2147483648',404],
   ['/apps/'+appId+'/versions/99999999999999999999',404],
   ['/apps/'+appId+'/versions/1/extra',404],
   ['/apps/'+appId+'/versions//1',404],
   ['/apps/not-a-uuid/versions',404],
   ['/apps/'+appId.toUpperCase()+'/versions',404],
   ['/apps/'+appId.replaceAll('-','')+'/versions',404],
   ['/apps/'+appId.slice(0,-1)+'g/versions',404],
   ['/apps/'+appId+'/versions/1?actor=other',400],
   ['/apps/'+appId+'/versions?actor=other',400],
   ['/apps/'+appId+'/versions/%31',400],
  ])assert.equal((await call(path)).status,status,path);
  for(const headers of [{'x-account-id':'other'},{'x-role':'admin'},{'x-metaontoos-application-ingress':'agent'}]){
   const response=await call('/apps/'+appId+'/versions',{headers});
   assert.equal(response.status,422,Object.keys(headers)[0]);
   assert.equal((await response.json()).code,'CALLER_IDENTITY_FORBIDDEN');
  }
  assert.equal((await call('/apps/'+appId+'/versions/1',{headers:{origin:'https://foreign.test'}})).status,403);
  assert.equal(seen.length,before,'rejected version requests never reach upstream');
 }finally{await host.close();await upstream.close();}
});
