import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createSemanticApiHandler} from '../src/semantic-api-host.mjs';
const prefix='/metaontoos-platform/ontology-kernel-api';
async function fixture(t){
 const seen=[];let origin,hook,admitted=true;
 const listen=async handler=>{const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});return `http://127.0.0.1:${server.address().port}`;};
 const upstream=await listen(async(req,res)=>{let body='';for await(const part of req)body+=part;seen.push({url:req.url,headers:req.headers,body});if(hook)return hook(req,res);res.writeHead(200,{'Content-Type':'application/json'});res.end('{"valid":true}');});
 origin=await listen(createSemanticApiHandler({config:{authMode:'account',origin:upstream,token:'fixture-host'},authorize:()=>admitted?undefined:401,origin:()=>origin,timeoutMs:100}));
 return {seen,upstream:fn=>{hook=fn;},revoke:()=>{admitted=false;},send:(path,options={})=>fetch(origin+prefix+path,{...options,headers:{Cookie:'dsh=private; metaontoos_session=current',Origin:origin,...options.headers}}),check:(value={expectedRevision:1},options={})=>fetch(origin+prefix+'/models/'+encodeURIComponent('产品')+'/versions/1/check',{method:'POST',...options,headers:{Cookie:'metaontoos_session=current',Origin:origin,'Content-Type':'application/json',...options.headers},body:JSON.stringify(value)})};
}

test('model host proxies directory and exact revision-only checks with account cookie and host token',async t=>{
 const f=await fixture(t);for(const path of ['/models','/models?page=1&pageSize=50&dataRevision=3'])assert.equal((await f.send(path)).status,200);
 assert.equal((await f.check()).status,200);assert.deepEqual(f.seen.map(r=>r.url),['/api/ontology/kernel/models','/api/ontology/kernel/models?page=1&pageSize=50&dataRevision=3','/api/ontology/kernel/models/%E4%BA%A7%E5%93%81/versions/1/check']);assert.deepEqual(JSON.parse(f.seen[2].body),{expectedRevision:1});
 for(const request of f.seen){assert.equal(request.headers.authorization,'Bearer fixture-host');assert.equal(request.headers.cookie,'metaontoos_session=current');assert.equal(request.headers['x-workspace-id'],undefined);}
});

test('model host rejects forged identity, wrong methods, queries, fields and malformed paths before dispatch',async t=>{
 const f=await fixture(t);for(const path of ['/models?','/models?page=0','/models?page=1000001','/models?pageSize=51','/models?dataRevision=01','/models?page=1&page=2','/models?%70age=1','/models?modelId=..','/models?workspaceId=w','/models/a/versions/1/check?revision=1','/models/%61/versions/1/check'])assert.equal((await f.send(path,{method:path.includes('/check')?'POST':'GET'})).status,400,path);
 assert.equal((await f.send('/models',{method:'POST'})).status,405);assert.equal((await f.send('/models/a/versions/1/check')).status,405);
 for(const body of [{},{expectedRevision:-1},{expectedRevision:1.5},{expectedRevision:'1'},{expectedRevision:1,operationId:'forged'},{expectedRevision:1,workspaceId:'other'}])assert.equal((await f.check(body)).status,400);
 for(const headers of [{'X-Workspace-Id':'other'},{'X-Metaontoos-Principal':'other'},{'X-Forwarded-Host':'other'}])assert.equal((await f.check({expectedRevision:1},{headers})).status,400);
 assert.equal((await f.check({expectedRevision:1},{headers:{Origin:'https://foreign.test'}})).status,403);assert.equal((await f.check({expectedRevision:1},{headers:{'Content-Type':'text/plain'}})).status,415);assert.equal((await f.check({expectedRevision:1,padding:'x'.repeat(256*1024)})).status,413);assert.equal(f.seen.length,0);
});

test('read-only checks never synthesize unknown on transport failure and recheck host authorization',async t=>{
 const f=await fixture(t);f.upstream((_req,res)=>res.destroy());const disconnected=await f.check();assert.equal(disconnected.status,503);assert.equal(Object.hasOwn(await disconnected.json(),'state'),false);
 f.upstream((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('invalid-json');});assert.equal((await f.check()).status,502);
 f.upstream((_req,res)=>{f.revoke();res.writeHead(200,{'Content-Type':'application/json'});res.end('{"valid":true}');});assert.equal((await f.check()).status,401);assert.equal(f.seen.length,3);
});
