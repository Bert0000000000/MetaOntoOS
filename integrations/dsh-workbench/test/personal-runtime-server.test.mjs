import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const mod=await import('../src/personal-runtime-server.mjs').catch(()=>({}));
test('an occupied public port is preserved before allocating a broker or runtime pool',async t=>{
 const existing=createServer((req,res)=>res.end('existing'));await new Promise(r=>existing.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>existing.close(r)));let allocated=false;
 assert.equal(typeof mod.startPersonalRuntime,'function');
 await assert.rejects(()=>mod.startPersonalRuntime({port:existing.address().port,config:{},workspaceId:'test',runtimeRoot:'unused',image:'test',websiteRoot:'unused',poolFactory:()=>{allocated=true;return {};}}));
 assert.equal(allocated,false);assert.equal(await (await fetch('http://127.0.0.1:'+existing.address().port)).text(),'existing');
});
test('an HTTPS deployment keeps the listener on loopback and enforces its configured public authority',async t=>{
 const website=await mkdtemp(join(tmpdir(),'metaontoos-public-origin-'));
 await writeFile(join(website,'index.html'),'<html>MetaOntoOS</html>');
 t.after(()=>rm(website,{recursive:true,force:true}));
 const instance=await mod.startPersonalRuntime({port:0,publicOrigin:'https://platform.example.com',config:{},workspaceId:'test',runtimeRoot:'unused',websiteRoot:website,poolFactory:()=>({close:async()=>{},stop:async()=>{}})});
 t.after(()=>instance.close());
 assert.equal(instance.origin,'https://platform.example.com');
 assert.equal(instance.server.address().address,'127.0.0.1');
 const path=instance.localOrigin+'/metaontoos-platform/config';
 const status=headers=>new Promise((accept,reject)=>{const req=request(path,{headers},res=>{res.resume();res.once('end',()=>accept(res.statusCode));});req.once('error',reject);req.end();});
 assert.equal(await status({Host:'platform.example.com',Origin:instance.origin}),200);
 assert.equal(await status({Host:'attacker.example',Origin:instance.origin}),403);
 assert.equal(await status({Host:'platform.example.com',Origin:'https://attacker.example'}),403);
 assert.equal(await status({Host:'platform.example.com','X-Forwarded-Host':'platform.example.com'}),400);
});
