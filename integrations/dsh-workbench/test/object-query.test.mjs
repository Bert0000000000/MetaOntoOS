import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {readFile} from 'node:fs/promises';
import {registerMetaOntoOSCharts} from '../src/metaontoos-chart-host.mjs';
import {createBindings} from '../src/recognition-native.mjs';
import {createOntologyApiHandler} from '../src/ontology-api-host.mjs';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
const query={objectId:'orders',mode:'draft',pageSize:1,filters:[{propertyId:'p_amount',op:'gt',value:'100000'}],aggregates:[{propertyId:'p_amount',op:'sum'}]};
const result={objectId:'orders',mode:'draft',modelVersion:null,revision:3,complete:true,page:1,pageSize:1,totalRows:5,matchingCount:2,sums:{p_amount:'220001'},rows:[{recordId:'001',values:{p_amount:120000},rawValues:{p_amount:'120000'}}],fields:[{id:'p_amount',key:'amount',type:'number'}],evidence:{complete:true,totalRows:5,scannedRows:5},limits:{maxRows:50000}};
async function server(t,handler){const value=createServer(handler);await new Promise(r=>value.listen(0,'127.0.0.1',r));t.after(()=>{value.closeAllConnections();return new Promise(r=>value.close(r));});return {server:value,url:'http://127.0.0.1:'+value.address().port};}
async function native(t,handler){
 const upstream=await server(t,handler),config={origin:upstream.url,token:'transport',authMode:'account'},tools=new Map(),session={},agent={id:'agent',session};
 const ctx={agents:{get:()=>agent},sessions:{get:()=>session},effect:run=>run(),tools:{register:tool=>tools.set(tool.name,tool)}};
 const bindings=createBindings(ctx,config,{verify:async()=>({user:{id:'a',principalId:'a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 registerMetaOntoOSCharts(ctx,{config,origin:'http://localhost:3103',bindings});await bindings.bind(agent.id,'metaontoos_session=a');
 return {bindings,tool:tools.get('metaontoos_object_query'),exec:{agent,signal:new AbortController().signal}};
}
test('actual native query tool forwards IDs and preserves exact server totals/evidence; catalog and package include it',async t=>{
 let seen;
 const f=await native(t,async(req,res)=>{let body='';for await(const part of req)body+=part;seen={path:req.url,cookie:req.headers.cookie,body:JSON.parse(body)};res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));});
 assert.ok(f.tool,'query tool registered');
 assert.deepEqual(await f.tool.execute(query,f.exec),result);assert.deepEqual(seen,{path:'/api/ontology/objects/query',cookie:'metaontoos_session=a',body:{request:query}});
 for(const args of [{...query,principalId:'a'},{...query,pageSize:101},{...query,filters:Array(11).fill(query.filters[0])}])await assert.rejects(f.tool.execute(args,f.exec));
 const catalog=JSON.parse(await readFile(new URL('../../../frontend/packages/workbench/src/contracts/metaontoos-agent.json',import.meta.url),'utf8'));
 assert.ok(catalog.employee.allowedTools.includes('metaontoos_object_query'));assert.match(catalog.employee.instructions,/propertyId/);
 const packaging=await readFile(new URL('../scripts/build-personal-runtime.mjs',import.meta.url),'utf8');
 assert.match(packaging,/'metaontoos-object-query-host.mjs'/);assert.match(packaging,/'object-query.mjs'/);
});
test('native query never returns incomplete or revoked results and keeps authoritative account errors',async t=>{
 for(const variant of ['incomplete','revoked','account','ambiguous','limit','oversized'])await t.test(variant,async t=>{
  let f;
  f=await native(t,async(_req,res)=>{
   if(variant==='revoked')f.bindings.revoke();
   const code=variant==='account'?'PERSONAL_ACCOUNT_UNAUTHORIZED':variant==='limit'?'BOUND_SCAN_LIMIT':'PERSONAL_RUNTIME_UNAVAILABLE';
   res.writeHead(['account','ambiguous','limit'].includes(variant)?403:200,{'Content-Type':'application/json'});
   res.end(JSON.stringify(['account','ambiguous','limit'].includes(variant)?{code,message:'secret debug'}:{...result,complete:variant!=='incomplete',...(variant==='oversized'?{padding:'x'.repeat(2*1024*1024)}:{})}));
  });
  assert.ok(f.tool);
  await assert.rejects(f.tool.execute(query,f.exec),error=>!error.message.includes('secret debug')&&(!['account','ambiguous','limit'].includes(variant)||error.code===(variant==='account'?'PERSONAL_ACCOUNT_UNAUTHORIZED':variant==='limit'?'BOUND_SCAN_LIMIT':'PERSONAL_RUNTIME_UNAVAILABLE')));
 });
 for(const [code,needle] of [['BOUND_FIELD_MISSING','属性'],['BOUND_SOURCE_UNAVAILABLE','来源'],['PERSONAL_ACCOUNT_UNAUTHORIZED','登录']])await t.test('reason-'+code,async t=>{
  const f=await native(t,async(_req,res)=>{res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({code,message:'secret debug'}));});
  await assert.rejects(f.tool.execute(query,f.exec),error=>error.code===code&&error.reason&&error.message.includes(needle)&&!error.message.includes('secret debug'));
 });
});
test('browser host and broker admit only bounded query POST and recheck live grants',async t=>{
 for(const kind of ['host','broker'])await t.test(kind,async t=>{
  let count=0,live=true,revokeResponse=false,largeResponse=false;
  const upstream=await server(t,async(req,res)=>{count++;for await(const _ of req){}if(revokeResponse)live=false;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(largeResponse?{padding:'x'.repeat(2*1024*1024)}:result));});
  const config={origin:upstream.url,token:'transport',authMode:'account'};
  let origin,broker,headers,path;
  if(kind==='broker'){
   broker=createRuntimeBroker({config,origin:'http://localhost:3103',workspaceId:'w',verify:async()=>{if(!live)throw Object.assign(Error('expired'),{status:401});return {user:{id:'a'},expiresAt:new Date(Date.now()+60000).toISOString()};}});
   t.after(()=>broker.close());const grant=await broker.resolve('metaontoos_session=a');
   const endpoint=await server(t,broker.handler);origin=endpoint.url;headers={Authorization:'Bearer '+grant.owner.capability,Origin:'http://localhost:3103',Cookie:'metaontoos_session=a','Content-Type':'application/json'};path='/api/ontology/objects/query';
  }else{
   const endpoint=await server(t,createOntologyApiHandler({config,authorize:()=>live?undefined:401,origin:()=>origin}));origin=endpoint.url;headers={Origin:origin,Cookie:'metaontoos_session=a','Content-Type':'application/json'};path='/metaontoos-platform/ontology-api/objects/query';
  }
  const call=(body={request:query},route=path,method='POST')=>fetch(origin+route,{method,headers,...(method==='GET'?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
  assert.equal((await call()).status,200);assert.equal(count,1);
  for(const [body,route,method] of [[{request:{...query,sql:'select'}},path,'POST'],[{request:query,accountId:'b'},path,'POST'],[{request:{...query,filters:Array(11).fill(query.filters[0])}},path,'POST'],[{request:query},path,'GET'],[{request:query},path+'?workspace=b','POST'],[{request:query},path+'/extra','POST'],['x'.repeat(16385),path,'POST']]){
   assert.ok((await call(body,route,method)).status>=400);assert.equal(count,1);
  }
  const traversal=await new Promise((resolve,reject)=>{const req=request(origin,{path:path+'/extra/../../query',method:'POST',headers},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end(JSON.stringify({request:query}));});
  assert.ok(traversal>=400);assert.equal(count,1);
  largeResponse=true;assert.equal((await call()).status,502);largeResponse=false;
  revokeResponse=true;const revoked=await call();assert.equal(revoked.status,401);
  if(kind==='broker')assert.equal((await revoked.json()).code,'PERSONAL_ACCOUNT_UNAUTHORIZED');
 });
});
