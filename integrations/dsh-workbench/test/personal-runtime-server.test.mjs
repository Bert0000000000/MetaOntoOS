import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
const mod=await import('../src/personal-runtime-server.mjs').catch(()=>({}));
test('an occupied public port is preserved before allocating a broker or runtime pool',async t=>{
 const existing=createServer((req,res)=>res.end('existing'));await new Promise(r=>existing.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>existing.close(r)));let allocated=false;
 assert.equal(typeof mod.startPersonalRuntime,'function');
 await assert.rejects(()=>mod.startPersonalRuntime({port:existing.address().port,config:{},workspaceId:'test',runtimeRoot:'unused',image:'test',websiteRoot:'unused',poolFactory:()=>{allocated=true;return {};}}));
 assert.equal(allocated,false);assert.equal(await (await fetch('http://127.0.0.1:'+existing.address().port)).text(),'existing');
});
