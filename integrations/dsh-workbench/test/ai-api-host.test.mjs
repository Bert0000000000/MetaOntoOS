import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
async function instance(handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`};}
test('AI proxy enforces route methods, admission, origin and JSON; strips client authority and forwards only business account',async t=>{
 const {createAiApiHandler}=await import('../src/ai-api-host.mjs');let seen,allowed=false,origin;
 const upstream=await instance((req,res)=>{seen={url:req.url,token:req.headers.authorization,actor:req.headers['x-operator-id'],cookie:req.headers.cookie,origin:req.headers.origin};res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});t.after(()=>upstream.server.close());
 const host=await instance(createAiApiHandler({config:{origin:upstream.url,token:'private',authMode:'account'},authorize:()=>allowed?undefined:401,origin:()=>origin}));origin=host.url;t.after(()=>host.server.close());const base=origin+'/metaontoos-platform/ai-api';
 assert.equal((await fetch(base+'/resources')).status,401);allowed=true;
 assert.equal((await fetch(base+'/resources',{method:'POST',headers:{Origin:'https://other.test','Content-Type':'application/json'},body:'{}'})).status,403);
 assert.equal((await fetch(base+'/resources',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json-evil'},body:'{}'})).status,415);
 assert.equal((await fetch(base+'/resources?workspace=other')).status,400);assert.equal((await fetch(base+'/%72esources')).status,400);assert.equal((await fetch(base+'/resources',{method:'DELETE',headers:{Origin:origin}})).status,405);assert.equal(seen,undefined);
 const id='78c6791a-8436-45ca-8043-3f177a34af20';assert.equal((await fetch(base+'/resources/'+id,{method:'PUT',headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer caller','X-Operator-Id':'spoof',Cookie:'dsh=secret; metaontoos_session=business'},body:'{}'})).status,200);
 assert.deepEqual(seen,{url:'/api/ai/resources/'+id,token:'Bearer private',actor:undefined,cookie:'metaontoos_session=business',origin});
 for(const route of ['publish','status']){assert.equal((await fetch(base+'/resources/'+id+'/'+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'metaontoos_session=business'},body:'{"revision":0}'})).status,200);assert.equal(seen.url,'/api/ai/resources/'+id+'/'+route);assert.equal((await fetch(base+'/resources/'+id+'/'+route)).status,405);}
 for(const route of ['/resources/'+id+'/check','/resources/'+id+'/calls','/model-calls/'+id+'/cancel']){assert.equal((await fetch(base+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'metaontoos_session=business'},body:'{}'})).status,200);assert.equal(seen.url,'/api/ai'+route);}
 for(const route of ['/resources/'+id+'/calls?cursor=test','/model-calls/'+id])assert.equal((await fetch(base+route)).status,200);
 assert.equal((await fetch(base+'/model-calls/'+id+'?workspace=other')).status,400);
 assert.equal((await fetch(base+'/resources/'+id+'/versions')).status,200);assert.equal(seen.url,'/api/ai/resources/'+id+'/versions');assert.equal((await fetch(base+'/resources/'+id+'/versions',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,405);
 assert.equal((await fetch(base+'/resources/'+id.replaceAll('-','a')+'/versions')).status,404);
 assert.equal((await fetch(base+'/resources?search=allowed')).status,200);assert.equal(seen.url,'/api/ai/resources?search=allowed');
 for(const query of ['?search=a&search=b','?cursor=a&cursor=b','?unknown=x'])assert.equal((await fetch(base+'/resources'+query)).status,400);
 assert.equal((await fetch(base+'/resources?search=x',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,400);
 assert.equal((await fetch(base+'/teams')).status,404);
 assert.equal((await fetch(base+'/resources?kind=model&search=provider')).status,200);assert.equal(seen.url,'/api/ai/resources?kind=model&search=provider');
 for(const query of ['?kind=model&kind=method','?kind=unknown'])assert.equal((await fetch(base+'/resources'+query)).status,400);
 const runId='5b7d1c6a-3f2e-4b8a-9c1d-2e3f4a5b6c7d';
 assert.equal((await fetch(base+'/runs')).status,200);assert.equal(seen.url,'/api/ai/runs');
 assert.equal((await fetch(base+'/runs?limit=30')).status,200);assert.equal(seen.url,'/api/ai/runs?limit=30');
 for(const query of ['?limit=0','?limit=abc','?limit=10&limit=20','?unknown=1'])assert.equal((await fetch(base+'/runs'+query)).status,400);
 assert.equal((await fetch(base+'/runs/'+runId)).status,200);assert.equal(seen.url,'/api/ai/runs/'+runId);
 assert.equal((await fetch(base+'/runs/not-a-uuid')).status,404);
 assert.equal((await fetch(base+'/model-credentials')).status,200);assert.equal(seen.url,'/api/ai/model-credentials');
 assert.equal((await fetch(base+'/employees')).status,200);assert.equal(seen.url,'/api/ai/employees');
 assert.equal((await fetch(base+'/employees/'+runId+'/versions/1')).status,200);assert.equal(seen.url,'/api/ai/employees/'+runId+'/versions/1');
 assert.equal((await fetch(base+'/employees/'+runId+'/versions/0')).status,404);
 assert.equal((await fetch(base+'/employees?kind=employee')).status,400);
 assert.equal((await fetch(base+'/employees',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,405);
 assert.equal((await fetch(base+'/model-credentials?subjectId=spoof')).status,400);
 assert.equal((await fetch(base+'/model-credentials',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,405);
});
