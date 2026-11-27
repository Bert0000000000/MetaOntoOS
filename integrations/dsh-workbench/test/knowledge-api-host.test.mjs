import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
async function instance(handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`};}
test('knowledge proxy admits only documented knowledge routes and forwards Data Center source references untouched',async t=>{
 const {createKnowledgeApiHandler}=await import('../src/knowledge-api-host.mjs');let seen,allowed=false,origin;
 const upstream=await instance((req,res)=>{seen={url:req.url,method:req.method,token:req.headers.authorization,cookie:req.headers.cookie,origin:req.headers.origin};res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');});t.after(()=>upstream.server.close());
 const host=await instance(createKnowledgeApiHandler({config:{origin:upstream.url,token:'private',authMode:'account'},authorize:()=>allowed?undefined:401,origin:()=>origin}));origin=host.url;t.after(()=>host.server.close());const base=origin+'/metaontoos-platform/knowledge-api';
 assert.equal((await fetch(base+'/documents')).status,401);allowed=true;
 assert.equal((await fetch(base+'/documents',{method:'POST',headers:{Origin:'https://other.test','Content-Type':'application/json'},body:'{}'})).status,403);
 assert.equal((await fetch(base+'/documents',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:'{}'})).status,415);
 assert.equal((await fetch(base+'/documents',{method:'DELETE',headers:{Origin:origin}})).status,405);
 assert.equal((await fetch(base+'/datasets')).status,404,'the knowledge proxy must not expose Data Center write surfaces');
 assert.equal((await fetch(base+'/documents?page=1&pageSize=20&workspace=other')).status,400);
 assert.equal((await fetch(base+'/documents?page=1&pageSize=20')).status,200);
 assert.deepEqual(seen,{url:'/api/knowledge/documents?page=1&pageSize=20',method:'GET',token:'Bearer private',cookie:undefined,origin:undefined});
 const source={kind:'dataset',id:'b'.repeat(64)},body=JSON.stringify({title:'采购制度',content:'采购审批流程。',source});
 assert.equal((await fetch(base+'/documents',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer caller',Cookie:'metaontoos_session=business'},body})).status,200);
 assert.equal(seen.url,'/api/knowledge/documents');assert.equal(seen.method,'POST');assert.equal(seen.token,'Bearer private');assert.equal(seen.cookie,'metaontoos_session=business');
 for(const path of ['/search','/similar','/combined'])assert.equal((await fetch(base+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{"query":"采购"}'})).status,200);
 assert.equal((await fetch(base+'/similar')).status,405);
 assert.equal((await fetch(base+'/%64ocuments')).status,400);
 const tooLarge=JSON.stringify({title:'x',content:'x'.repeat(2*1024*1024+1),source});
 assert.equal((await fetch(base+'/documents',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:tooLarge})).status,413);
});
