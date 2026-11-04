import test from 'node:test';
import assert from 'node:assert/strict';
import {createBindings,readAdmittedFiles,reviewLink} from '../src/recognition-native.mjs';
import {readInferenceResult,createInferenceHandler} from '../src/recognition-inference.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createAccountWebServerClass} from '../src/account-webserver.mjs';
test('binding checks exact live Agent, expiry, principal, replacement and revocation races',async()=>{
 const session={},agent={id:'s',session};let live=agent,principal='admin',permitted=true,pending;
 const ctx={agents:{get:()=>live},sessions:{get:()=>live?.session}};
 const bindings=createBindings(ctx,{authMode:'account'},{verify:async()=>{await pending;if(!permitted)throw Error('denied');return {user:{id:principal,principalId:principal},expiresAt:new Date(Date.now()+60000).toISOString()};}});
 await bindings.bind('s','cookie');assert.equal((await bindings.require(agent)).cookie,'cookie');
 // A different account presenting a new cookie keeps the strict conflict boundary; the same
 // account is covered by the dedicated same-account replacement tests.
 principal='other';await assert.rejects(bindings.bind('s','other'),{code:'BINDING_CONFLICT'});
 await assert.rejects(bindings.require(agent));principal='admin';
 await bindings.bind('s','cookie');live={id:'s',session:{}};await assert.rejects(bindings.require(agent));live=agent;
 bindings.revoke();let release;pending=new Promise(r=>release=r);const attempt=bindings.bind('s','cookie');bindings.revoke();release();await assert.rejects(attempt,{code:'BINDING_REVOKED',status:401});
});
test('attachment authorization uses only own canonical admitted user refs and enforces stream bytes',async()=>{
 const ref={attachmentId:'file-a',name:'a.csv',bytes:3};let seen;
 const events=[{seq:0,type:'user/message',data:{content:[{type:'file',attachment:{attachmentId:'parent',name:'p.csv',bytes:1}}]}},{seq:1,type:'user/message',data:{content:[{type:'file',attachment:ref}]}}];
 const ctx={sessionQuery:{observeSession:async()=>({events,inheritedEventCount:1,[Symbol.dispose](){}})},attachments:{async*readFileStream(value){seen=value;yield Buffer.from('a,b');}}};
 const files=await readAdmittedFiles(ctx,{id:'s'},['file-a'],new AbortController().signal);assert.equal(seen,ref);assert.equal(files[0].base64,'YSxi');
 await assert.rejects(readAdmittedFiles(ctx,{id:'s'},['parent']));await assert.rejects(readAdmittedFiles(ctx,{id:'s'},['file-a','file-a']));
 ctx.attachments.readFileStream=async function*(){yield Buffer.from('oversized');};await assert.rejects(readAdmittedFiles(ctx,{id:'s'},['file-a']),/size/i);
 assert.equal(reviewLink('task-123','https://platform.example'),'https://platform.example/workbench#ontology-recognition=task-123');assert.throws(()=>reviewLink('https://evil','https://platform.example'));
 for(const id of ['','../bad','bad%2Fid','a&url=evil','a'.repeat(101)])assert.throws(()=>reviewLink(id,'https://platform.example'));
 for(const origin of ['javascript:alert(1)','https://platform.example/other','https://platform.example/?q=1','https://user:pass@platform.example'])assert.throws(()=>reviewLink('task-123',origin));
});
const logs=(reason='completed')=>[{type:'turn/start',data:{turn:1}},{type:'assistant/message',data:{turn:1,message:{source:{provider:'actual',model:'actual-model'},content:[{type:'text',text:'{"candidates":[],"questions":[]}' }]}}},{type:'turn/end',data:{turn:1,reason:{kind:reason}}}];
test('terminal result needs matching completed turn and actual model identity',()=>{
 assert.equal(readInferenceResult(logs()).execution.provider,'actual');
 for(const reason of ['error','aborted','max-tokens','blocked','interrupted'])assert.throws(()=>readInferenceResult(logs(reason)),new RegExp(reason));
 const partial=logs();partial[1].data.message.content[0].text='```json\n{}\n```';assert.throws(()=>readInferenceResult(partial));
});

test('completed DeepSeek JSON tolerates only the observed close-only protocol suffix',()=>{
 const suffix='\n</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>';
 const framed=logs();framed[1].data.message.content[0].text+=suffix;assert.deepEqual(readInferenceResult(framed).candidates,[]);
 for(const tail of ['\n{}','\nextra prose','\n<｜｜DSML｜｜ invoke name="tool">',suffix+'\nextra']){const invalid=logs();invalid[1].data.message.content[0].text+=tail;assert.throws(()=>readInferenceResult(invalid));}
 const truncated=logs('max-tokens');truncated[1].data.message.content[0].text+=suffix;assert.throws(()=>readInferenceResult(truncated),{code:'INFERENCE_MAX_TOKENS'});
 const oversized=logs();oversized[1].data.message.content[0].text=' '.repeat(500001)+oversized[1].data.message.content[0].text;assert.throws(()=>readInferenceResult(oversized),{code:'RESULT_LIMIT'});
});
test('service inference is exact POST, loopback and domain-separated bearer authenticated',async t=>{
 let calls=0;const handler=createInferenceHandler({token:'x'.repeat(40),infer:async()=>{calls++;return {candidates:[],questions:[],execution:{provider:'p',model:'m',runId:'r'}};}});
 const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());const url=`http://127.0.0.1:${server.address().port}/metaontoos-platform/recognition-inference`;
 assert.equal((await fetch(url,{method:'POST',body:'{}'})).status,401);
 assert.equal((await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+'x'.repeat(40),'Content-Type':'application/json'},body:JSON.stringify({task:{files:[]},snapshot:{revision:1}})})).status,200);assert.equal(calls,1);
 assert.equal((await fetch(url,{headers:{Authorization:'Bearer '+'x'.repeat(40)}})).status,405);
});

test('personal inference requires both scoped bearer and explicit native transport admission',async t=>{
 const token='personal-inference-'.repeat(4);let calls=0;
 const handler=createInferenceHandler({token,authorize:req=>req.headers.cookie==='native=own',infer:async()=>{calls++;return {candidates:[],questions:[],execution:{provider:'own',model:'own',runId:'own'}};}});
 const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());const url=`http://127.0.0.1:${server.address().port}/metaontoos-platform/recognition-inference`;
 const call=(cookie,bearer=token)=>fetch(url,{method:'POST',headers:{Cookie:cookie,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify({task:{files:[]},snapshot:{revision:0}})});
 assert.equal((await call('native=own')).status,200);assert.equal((await call('native=other')).status,403);assert.equal((await call('native=own','wrong')).status,401);assert.equal(calls,1);
});
test('account gate delegates only the exact internal inference route and binding retains account checks',async t=>{
 const disposers=[];const root={get:()=>({requestRejection:()=>401})};const ctx={root,effect:create=>{const dispose=create();disposers.push(dispose);return dispose;}};
 class Base{constructor(){this.routes=[];this.server=createServer((req,res)=>{const route=this.routes.find(r=>r.path===req.url);if(route)void route.handler(req,res);else{res.writeHead(404);res.end();}});}get host(){return '127.0.0.1';}get protocol(){return 'http:';}get port(){return this.server.address().port;}register(route){this.routes.push(route);return ()=>{};}}
 const Host=createAccountWebServerClass(Base,{loadConfig:async()=>({authMode:'account',origin:'http://127.0.0.1:1',token:'unused'}),recheckMs:100000});const host=new Host(ctx,{});host.server.listen(0,'127.0.0.1');await once(host.server,'listening');t.after(async()=>{for(const dispose of disposers)await dispose?.();host.server.close();});
 const token='x'.repeat(40),handler=createInferenceHandler({token,infer:async()=>({candidates:[],questions:[],execution:{provider:'p',model:'m',runId:'r'}})});host.register({kind:'exact',path:'/metaontoos-platform/recognition-inference',handler});host.register({kind:'exact',path:'/metaontoos-platform/recognition-session',handler:(_req,res)=>{res.end('unsafe');}});host.register({kind:'prefix',path:'/metaontoos-platform/recognition-inference-prefix',handler:(_req,res)=>{res.end('unsafe');}});
 const origin=`http://127.0.0.1:${host.port}`;assert.equal((await fetch(origin+'/metaontoos-platform/recognition-inference',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({task:{files:[]},snapshot:{revision:0}})})).status,200);assert.equal((await fetch(origin+'/metaontoos-platform/recognition-session',{method:'POST'})).status,401);assert.equal((await fetch(origin+'/metaontoos-platform/recognition-inference-prefix',{method:'POST'})).status,401);
});
