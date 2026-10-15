import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createOntologyApiHandler } from '../src/ontology-api-host.mjs';
async function instance(handler) { const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`}; }
const prefix='/metaontoos-platform/ontology-api';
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
  const upstream=await instance(async(req,res)=>{let body='';for await(const part of req)body+=part;seen={url:req.url,auth:req.headers.authorization,scope:req.headers['x-workspace-id'],body};res.writeHead(200,{'Content-Type':'application/json','X-Private-Token':'must-not-forward'});res.end('{"status":"draft"}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  const response=await fetch(proxy.url+prefix+'/drafts',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer untrusted-client','X-Workspace-Id':'another'},body:'{}'});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:'draft'});assert.equal(response.headers.get('X-Private-Token'),null);
  assert.equal(seen.url,'/api/ontology/drafts');assert.equal(seen.auth,'Bearer private-server-token');assert.equal(seen.scope,undefined);
});
test('unknown paths, method mismatch, excessive payload and no configuration fail closed',async t=>{
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:'http://127.0.0.1:1',token:'private-server-token'},authorize:()=>undefined,origin:()=>origin,maxBytes:64}));origin=proxy.url;t.after(()=>proxy.server.close());
  assert.equal((await fetch(origin+prefix+'/drafts?workspace=other')).status,400);
  assert.equal((await fetch(origin+prefix+'/model',{method:'DELETE',headers:{Origin:origin}})).status,405);
  assert.equal((await fetch(origin+prefix+'/drafts',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'x'.repeat(65)})).status,413);
  const noConfig=await instance(createOntologyApiHandler({config:null,authorize:()=>undefined,origin:()=>origin}));t.after(()=>noConfig.server.close());
  assert.equal((await fetch(noConfig.url+prefix+'/model')).status,503);
});
test('only the three modeling endpoints are forwarded, preserving private identity binding',async t=>{
  const seen=[];const upstream=await instance(async(req,res)=>{let body='';for await(const part of req)body+=part;seen.push({url:req.url,body:JSON.parse(body),authorization:req.headers.authorization});res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});t.after(()=>upstream.server.close());
  let origin;const proxy=await instance(createOntologyApiHandler({config:{origin:upstream.url,token:'private-server-token'},authorize:()=>undefined,origin:()=>origin}));origin=proxy.url;t.after(()=>proxy.server.close());
  for(const path of ['command','check','preview']) assert.equal((await fetch(origin+prefix+'/modeling/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,200);
  assert.equal(seen.length,3);assert.equal(seen[0].url,'/api/ontology/modeling/command');assert.equal(seen[0].authorization,'Bearer private-server-token');
  assert.equal((await fetch(origin+prefix+'/modeling/arbitrary',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,404);
  assert.equal((await fetch(origin+prefix+'/modeling/check')).status,405);
  assert.equal((await fetch(origin+prefix+'/modeling/command?workspace=other',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,400);
});
