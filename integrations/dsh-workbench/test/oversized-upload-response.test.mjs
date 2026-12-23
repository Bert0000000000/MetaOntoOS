import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {finishOversizedRequest,closeIncompleteRequest} from '../src/recognition-body.mjs';

async function serve(t){
 const state={};
 const server=createServer((req,res)=>{
  state.req=req;
  finishOversizedRequest(req,()=>{
   state.complete=req.complete;
   closeIncompleteRequest(req,res);
   res.writeHead(413,{'Content-Type':'application/json; charset=utf-8'});
   res.end(JSON.stringify({message:'请求超过限制。'}));
  });
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();});
 return Object.assign(state,{origin:`http://127.0.0.1:${server.address().port}`});
}

test('a declared oversized fetch upload receives a readable 413 after the body drains',async t=>{
 const host=await serve(t);
 const payload='x'.repeat(4*1024*1024);
 const response=await fetch(host.origin,{method:'POST',headers:{'Content-Type':'application/json'},body:payload});
 assert.equal(response.status,413);
 assert.deepEqual(await response.json(),{message:'请求超过限制。'});
 assert.equal(host.complete,true);
 assert.equal(host.req.listenerCount('data'),0);
});

test('a stalled declared oversized upload is still refused promptly and releases its listeners',async t=>{
 const host=await serve(t);
 const client=request(host.origin,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':'5000000'}});
 client.on('error',()=>{});
 const outcome=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('stalled oversized upload was not refused within 300 ms')),300);
  client.once('response',response=>{clearTimeout(timer);response.resume();response.once('end',()=>resolve(response.statusCode));});
 });
 client.write('{');
 assert.equal(await outcome,413);
 if(!host.req.destroyed){
  const closed=await Promise.race([once(host.req,'close').then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),300))]);
  assert.equal(closed,true,'an unfinished upload must close after the refusal');
 }
 client.destroy();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(host.req.listenerCount('data'),0);
});
