import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createInferenceHandler} from '../src/recognition-inference.mjs';
import {createOntologyApiHandler} from '../src/ontology-api-host.mjs';

async function serve(t,handler){
 const state={settled:false};
 const server=createServer(async(req,res)=>{state.req=req;await handler(req,res);state.settled=true;});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();});
 return {...state,get settled(){return state.settled;},get req(){return state.req;},origin:`http://127.0.0.1:${server.address().port}`};
}
async function incomplete(t,url,headers){
 let resolve;const outcome=new Promise(accept=>{resolve=accept;});
 const client=request(url,{method:'POST',headers:Object.fromEntries(Object.entries({'Content-Length':'100',...headers}).filter(([,value])=>value!==undefined))},res=>{res.resume();res.once('end',()=>resolve({status:res.statusCode}));});
 client.on('error',error=>resolve({error:error.code}));t.after(()=>client.destroy());
 client.write('{');
 return {client,outcome};
}
const within=async promise=>{let timer;try{return await Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve({timedOut:true}),300);})]);}finally{clearTimeout(timer);}};

test('inference deadline interrupts a partial HTTP body without invoking the model',async t=>{
 let calls=0;
 const host=await serve(t,createInferenceHandler({token:'s'.repeat(40),timeoutMs:25,infer:async()=>{calls++;return {};}}));
 const {outcome}=await incomplete(t,host.origin+'/metaontoos-platform/recognition-inference',{'Content-Type':'application/json',Authorization:'Bearer '+'s'.repeat(40)});
 const result=await within(outcome);
 assert.equal(result.timedOut,undefined,'deadline must wake a blocked inbound read');
 assert.equal(result.status,503);assert.equal(host.settled,true);assert.equal(calls,0);
 assert.equal(host.req.listenerCount('data'),0);
});

test('ontology proxy deadline interrupts a partial upload before any upstream request',async t=>{
 let calls=0;
 const upstream=await serve(t,(_req,res)=>{calls++;res.end('{}');});
 let origin;
 const proxy=await serve(t,createOntologyApiHandler({config:{origin:upstream.origin,token:'private'},authorize:()=>undefined,origin:()=>origin,timeoutMs:25,uploadTimeoutMs:25}));origin=proxy.origin;
 const {outcome}=await incomplete(t,origin+'/metaontoos-platform/ontology-api/recognition/tasks',{'Content-Type':'application/json',Origin:origin});
 const result=await within(outcome);
 assert.equal(result.timedOut,undefined,'proxy deadline must wake a blocked inbound read');
 assert.equal(result.status,503);assert.equal(proxy.settled,true);assert.equal(calls,0);
 assert.equal(proxy.req.listenerCount('data'),0);
});

test('early media-type and declared-size refusal closes an unfinished upload and releases listeners',async t=>{
 for(const kind of ['inference','proxy']){
 for(const refusal of ['media','size']){
  let origin;
  const handler=kind==='inference'?createInferenceHandler({token:'s'.repeat(40),timeoutMs:25,infer:async()=>{throw Error('must not infer');}}):createOntologyApiHandler({config:{origin:'http://127.0.0.1:1',token:'private'},authorize:()=>undefined,origin:()=>origin,maxBytes:32,timeoutMs:25,uploadTimeoutMs:25});
  const host=await serve(t,handler);origin=host.origin;
  const path=kind==='inference'?'/metaontoos-platform/recognition-inference':'/metaontoos-platform/ontology-api/recognition/tasks/task-123/prepare';
  const {client,outcome}=await incomplete(t,origin+path,{'Content-Length':refusal==='size'?'5000000':'100','Content-Type':refusal==='media'?'text/plain':'application/json',Origin:kind==='proxy'?origin:undefined,Authorization:kind==='inference'?'Bearer '+'s'.repeat(40):undefined});
  const result=await within(outcome);assert.equal(result.status,refusal==='media'?415:413);
  if(!client.closed)assert.equal((await within(once(client,'close'))).timedOut,undefined);
  if(!host.req.destroyed)assert.equal((await within(once(host.req,'close'))).timedOut,undefined);
  assert.equal(host.req.destroyed,true);assert.equal(host.req.listenerCount('data'),0);assert.equal(host.req.listenerCount('aborted'),0);
 }
 }
});

test('stream overflow and peer disconnect release paused request reads without dispatch',async t=>{
 let calls=0,origin;
 const proxy=await serve(t,createOntologyApiHandler({config:{origin:'http://127.0.0.1:1',token:'private'},authorize:()=>undefined,origin:()=>origin,maxBytes:32,timeoutMs:1000,uploadTimeoutMs:1000}));origin=proxy.origin;
 const upload=await incomplete(t,origin+'/metaontoos-platform/ontology-api/recognition/tasks/task-123/prepare',{'Content-Length':undefined,'Transfer-Encoding':'chunked','Content-Type':'application/json',Origin:origin});
 upload.client.write('x'.repeat(64));assert.equal((await within(upload.outcome)).status,413);assert.equal(proxy.settled,true);assert.equal(proxy.req.listenerCount('data'),0);
 const inference=await serve(t,createInferenceHandler({token:'s'.repeat(40),timeoutMs:1000,infer:async()=>{calls++;return {};}}));
 const peer=await incomplete(t,inference.origin+'/metaontoos-platform/recognition-inference',{'Content-Type':'application/json',Authorization:'Bearer '+'s'.repeat(40)});
 await new Promise(resolve=>setTimeout(resolve,15));peer.client.destroy();await peer.outcome;
 await new Promise(resolve=>setTimeout(resolve,15));assert.equal(inference.settled,true);assert.equal(calls,0);assert.equal(inference.req.listenerCount('data'),0);assert.equal(inference.req.listenerCount('aborted'),0);
});
