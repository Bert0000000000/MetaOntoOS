import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedApiHandler} from '../src/shared-api-host.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';
async function instance(handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`};}
test('shared proxy rejects anonymous, hostile origin, path abuse and never forwards caller identity',async t=>{
  let seen;const upstream=await instance(async(req,res)=>{seen={url:req.url,auth:req.headers.authorization,operator:req.headers['x-operator-id']};res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});t.after(()=>upstream.server.close());
  let origin,allowed=false;const host=await instance(createSharedApiHandler({config:{origin:upstream.url,token:'private-bound-operator'},authorize:()=>allowed?undefined:401,origin:()=>origin}));origin=host.url;t.after(()=>host.server.close());
  const prefix=origin+'/metaontoos-platform/shared-api';assert.equal((await fetch(prefix+'/state')).status,401);allowed=true;
  assert.equal((await fetch(prefix+'/commands',{method:'POST',headers:{Origin:'https://external.example','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal(seen,undefined);assert.equal((await fetch(prefix+'/state?workspace=other')).status,400);
  assert.equal((await fetch(prefix+'/secrets')).status,404);
  assert.equal((await fetch(prefix+'/state',{headers:{Authorization:'Bearer spoof','X-Operator-Id':'spoof'}})).status,200);
  assert.deepEqual(seen,{url:'/api/shared/state',auth:'Bearer private-bound-operator',operator:undefined});
});
