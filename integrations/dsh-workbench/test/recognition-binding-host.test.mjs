import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {loadPersonalBindingVerifier} from './helpers/personal-binding-verifier.mjs';
import {createBindings} from '../src/recognition-native.mjs';
import {createBindingHandler} from '../src/recognition-host.mjs';

async function listen(t,handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());return `http://127.0.0.1:${server.address().port}`;}
test('real account verification preserves terminal auth status and transient upstream failure',async t=>{
 let sessionStatus=200,accountStatus=200,expired=false;
 const backend=await listen(t,(req,res)=>{const status=req.url==='/api/auth/session'?sessionStatus:accountStatus;res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(req.url==='/api/auth/session'?{user:{id:'alice',principalId:'alice',email:'alice@example.test',label:'Alice'},expiresAt:new Date(Date.now()+(expired?-60000:60000)).toISOString()}:{accounts:[]}));});
 const agent={id:'native-raw',session:{}},bindings=createBindings({agents:{get:()=>agent},sessions:{get:()=>agent.session}},{authMode:'account',origin:backend,token:'fixture-service-token'});
 let origin;const host=await listen(t,(req,res)=>createBindingHandler({bindings,authorize:()=>undefined,origin,accountMode:true})(req,res));origin=host;
 const call=async(cookie=true)=>{const response=await fetch(host+'/metaontoos-platform/recognition-session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:'metaontoos_session=fixture'}:{})},body:JSON.stringify({sessionId:'native-raw'})});return {status:response.status,payload:await response.json()};};
 assert.equal((await call()).status,200);
 accountStatus=403;await assert.rejects(bindings.require(agent),{code:'BINDING_FORBIDDEN',status:403});accountStatus=200;
 await assert.rejects(bindings.require(agent),{code:'BINDING_REQUIRED'});assert.equal((await call()).status,200);
 for(const [upstream,expected,code]of [[401,401,'BINDING_UNAUTHORIZED'],[403,403,'BINDING_FORBIDDEN'],[503,503,'BINDING_UNAVAILABLE']]){sessionStatus=upstream;const result=await call();assert.equal(result.status,expected);assert.equal(result.payload.code,code);}
 sessionStatus=200;accountStatus=403;assert.equal((await call()).status,403);
 accountStatus=503;assert.equal((await call()).status,503);
 accountStatus=200;expired=true;assert.equal((await call()).status,401);
 assert.equal((await call(false)).status,401);
});
test('binding endpoint emits allowlisted diagnostics only and classifies connection denial',async t=>{
 let rejection,error={code:'COOKIE_SECRET',status:503,message:'private cookie/token'};
 let origin;const host=await listen(t,(req,res)=>createBindingHandler({bindings:{bind:async()=>{throw error;}},authorize:()=>rejection,origin,accountMode:false})(req,res));origin=host;
 const call=async()=>{const response=await fetch(host+'/metaontoos-platform/recognition-session',{method:'POST',headers:{Origin:host,'Content-Type':'application/json'},body:JSON.stringify({sessionId:'raw'})});return {status:response.status,payload:await response.json()};};
 assert.deepEqual((await call()).payload.code,'BINDING_UNAVAILABLE');assert.equal(JSON.stringify(await call()).includes('private'),false);
 rejection=403;assert.equal((await call()).payload.code,'BINDING_UNAVAILABLE');
 rejection=401;assert.equal((await call()).payload.code,'BINDING_UNAVAILABLE');
});
function nativeBindingFixture(){
 const agent={id:'native-raw',session:{}},ctx={agents:{get:id=>id===agent.id?agent:undefined},sessions:{get:id=>id===agent.id?agent.session:undefined}};
 const accounts=new Map([['cookie-alice',{id:'alice',principalId:'alice'}],['cookie-alice-new',{id:'alice',principalId:'alice'}],['cookie-bob',{id:'bob',principalId:'bob'}],['cookie-slow',{id:'alice',principalId:'alice'}],['cookie-expired',{id:'alice',principalId:'alice'}]]);
 const verify=async cookie=>{const user=accounts.get(cookie);if(!user)throw Object.assign(new Error('unauthorized'),{code:'BINDING_UNAUTHORIZED',status:401});return{user:{...user},expiresAt:new Date(Date.now()+(cookie==='cookie-expired'?-60000:60000)).toISOString()};};
 return {agent,ctx,verify};
}
test('same-account re-login replaces the live binding; a different account still conflicts',async()=>{
 const {agent,ctx,verify}=nativeBindingFixture(),bindings=createBindings(ctx,{authMode:'account'},{verify});
 await bindings.bind(agent.id,'cookie-alice');
 const first=await bindings.require(agent);assert.equal(first.cookie,'cookie-alice');
 const replaced=await bindings.bind(agent.id,'cookie-alice-new');
 assert.equal(replaced.bound,true);assert.equal(replaced.sessionId,agent.id);
 assert.equal(first.abort.signal.aborted,true,'the old same-account binding must be aborted');
 assert.equal(bindings.valid(agent,first),false,'the old cookie identity is no longer usable');
 assert.equal((await bindings.require(agent)).cookie,'cookie-alice-new');
 await assert.rejects(bindings.bind(agent.id,'cookie-bob'),{code:'BINDING_CONFLICT',status:409});
 assert.equal((await bindings.require(agent)).cookie,'cookie-alice-new','a conflicting account must not replace the live binding');
});
test('rejected or expired replacement cookies never disturb the live binding',async()=>{
 const {agent,ctx,verify}=nativeBindingFixture(),bindings=createBindings(ctx,{authMode:'account'},{verify});
 await bindings.bind(agent.id,'cookie-alice');
 const before=await bindings.require(agent);
 await assert.rejects(bindings.bind(agent.id,'cookie-expired'),{code:'BINDING_EXPIRED',status:401});
 await assert.rejects(bindings.bind(agent.id,'cookie-unknown'),{code:'BINDING_UNAUTHORIZED',status:401});
 assert.equal(before.abort.signal.aborted,false);
 assert.equal((await bindings.require(agent)).cookie,'cookie-alice');
});
test('revocation during replacement validation still wins over same-account replacement',async()=>{
 let bindings;const {agent,ctx}=nativeBindingFixture();
 const verify=async cookie=>{if(cookie==='cookie-slow')bindings.revoke('cookie-alice');return{user:{id:'alice',principalId:'alice'},expiresAt:new Date(Date.now()+60000).toISOString()};};
 bindings=createBindings(ctx,{authMode:'account'},{verify});
 await bindings.bind(agent.id,'cookie-alice');
 await assert.rejects(bindings.bind(agent.id,'cookie-slow'),{code:'BINDING_REVOKED',status:401});
 await assert.rejects(bindings.require(agent),{code:'BINDING_REQUIRED'});
});
test('actual personal-runtime adapter preserves broker auth denial for binding and tool rechecks',async t=>{
 let status=200,diagnostic;
 const backend=await listen(t,(_req,res)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(status===200?{user:{id:'alice',principalId:'alice',email:'alice@example.test',label:'Alice'},expiresAt:new Date(Date.now()+60000).toISOString()}:{code:diagnostic}));});
 const verify=await loadPersonalBindingVerifier(backend,'fixture-owner-capability');
 assert.equal((await verify('metaontoos_session=fixture')).user.id,'alice');
 for(const [value,brokerCode,expected,code]of [[401,undefined,503,'BINDING_UNAVAILABLE'],[403,undefined,503,'BINDING_UNAVAILABLE'],[401,'PERSONAL_ACCOUNT_UNAUTHORIZED',401,'BINDING_UNAUTHORIZED'],[403,'PERSONAL_ACCOUNT_FORBIDDEN',403,'BINDING_FORBIDDEN'],[503,undefined,503,'BINDING_UNAVAILABLE']]){status=value;diagnostic=brokerCode;await assert.rejects(verify('metaontoos_session=fixture'),error=>error.status===expected&&error.code===code);}
});
