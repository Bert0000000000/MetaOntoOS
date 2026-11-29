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
