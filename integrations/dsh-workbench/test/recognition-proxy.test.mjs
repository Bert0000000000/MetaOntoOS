import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createOntologyApiHandler} from '../src/ontology-api-host.mjs';
test('recognition has exact routes and isolated upload and response budgets',async t=>{
  const upstream=createServer(async(req,res)=>{for await(const _ of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({body:'界'.repeat(800000)}));});upstream.listen(0,'127.0.0.1');await once(upstream,'listening');t.after(()=>upstream.close());
  let origin;const server=createServer(createOntologyApiHandler({config:{origin:`http://127.0.0.1:${upstream.address().port}`,token:'private'},authorize:()=>undefined,origin:()=>origin}));server.listen(0,'127.0.0.1');await once(server,'listening');origin=`http://127.0.0.1:${server.address().port}`;t.after(()=>server.close());
  const post=path=>fetch(origin+'/metaontoos-platform/ontology-api'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({data:'a'.repeat(1100000)})});
  assert.equal((await post('/recognition/tasks')).status,200);
  assert.equal((await post('/recognition/tasks/task-123/prepare')).status,413);
  assert.equal((await post('/recognition/tasks/test-task/prepare')).status,413);
  assert.equal((await fetch(origin+'/metaontoos-platform/ontology-api/recognition/tasks/task-123')).status,200);
  assert.equal((await post('/recognition/tasks/task-123/publish')).status,404);
});
