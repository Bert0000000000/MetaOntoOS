import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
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
 rejection=403;assert.equal((await call()).payload.code,'BINDING_FORBIDDEN');
 rejection=401;assert.equal((await call()).payload.code,'BINDING_UNAUTHORIZED');
});
test('actual personal-runtime adapter preserves broker auth denial for binding and tool rechecks',async t=>{
 let status=200,verify;
 const backend=await listen(t,(_req,res)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({user:{id:'alice',principalId:'alice',email:'alice@example.test',label:'Alice'},expiresAt:new Date(Date.now()+60000).toISOString()}));});
 const require=createRequire(import.meta.url),source=await readFile(new URL('../personal-runtime/host.mjs',import.meta.url),'utf8');
 const {code}=require('esbuild').transformSync(source,{format:'cjs',define:{'import.meta.url':JSON.stringify(new URL('../personal-runtime/host.mjs',import.meta.url).href)}});
 const module={exports:{}};
 new Function('require','module','exports',code)(name=>{
  if(name.startsWith('node:'))return require(name);
  if(name.endsWith('recognition-host.mjs'))return {registerRecognitionHost:async(_ctx,options)=>{verify=options.verifyBinding;return {bindings:{}};}};
  if(name.endsWith('account-auth-host.mjs'))return require('../src/account-auth-host.mjs');
  if(name.endsWith('recognition-inference.mjs'))return require('../src/recognition-inference.mjs');
  return new Proxy({},{get:()=>()=>{}});
 },module,module.exports);
 await module.exports.registerPersonalFeatures({on(){}},{packageRoot:'fixture',brokerOrigin:backend,capability:'fixture-owner-capability'});
 assert.equal((await verify('metaontoos_session=fixture')).user.id,'alice');
 for(const [value,expected,code]of [[401,401,'BINDING_UNAUTHORIZED'],[403,403,'BINDING_FORBIDDEN'],[503,503,'BINDING_UNAVAILABLE']]){status=value;await assert.rejects(verify('metaontoos_session=fixture'),error=>error.status===expected&&error.code===code);}
});
