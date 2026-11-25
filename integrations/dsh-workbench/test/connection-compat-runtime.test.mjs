import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {installConnectionCompatibility} from '../src/connection-compat.mjs';

/**
 * Route-level regression for the dsh 0.2.3 compatibility layer on the real
 * runtime: a live WebServer, the official Connection carrier with its
 * `webserver/authorize` admission, and a registered route whose handler calls
 * `connection.requestRejection`.
 *
 * It must never use a fixed local instance or a fixed port, and it must not
 * mock the webserver: a handler that throws is turned into an empty 400 by
 * `dispatch().catch`, so only a real listener proves the admitted path returns
 * 200 JSON.
 */

/** Session cookie the fixture authenticator accepts; the official token plugin is not composed. */
const SESSION_COOKIE='dsh-compat-session=admitted';
const UNAVAILABLE='Requires the installed official dsh 0.2.3 runtime under integrations/dsh-workbench/.local';

let runtime;
try{
  const resolver=createRequire(new URL('../.local/package.json',import.meta.url));
  const load=name=>import(pathToFileURL(resolver.resolve(`@deepseek-ai/${name}`)).href);
  const version=JSON.parse(readFileSync(resolver.resolve('@deepseek-ai/dsh/package.json'),'utf8')).version;
  const [cordis,webServer,connection]=await Promise.all(['cordis','dsh-host-webserver','dsh-client-connection'].map(load));
  runtime={version,Context:cordis.Context,WebServer:webServer.WebServer??webServer.default,connection};
}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}

const skip=runtime===undefined?UNAVAILABLE:runtime.version.startsWith('0.2.3')?false:`Locks the 0.2.3 compatibility layer; installed dsh is ${runtime.version}`;

let fixture;
before(async()=>{
  if(skip)return;
  const ctx=new runtime.Context();
  // Publish the context first so a failed startup still disposes its listener.
  fixture={ctx};
  await ctx.plugin(runtime.WebServer,{host:'127.0.0.1',port:0,compression:'none'});
  await ctx.plugin({name:runtime.connection.name,apply:runtime.connection.apply,Config:runtime.connection.Config});
  const observed={};
  await ctx.plugin({
    name:'connection-compat-runtime-fixture',inject:['webServer','connection','connection.authentication'],
    apply(fixtureCtx){
      const connection=fixtureCtx.get('connection'),webServer=fixtureCtx.get('webServer');
      // Record the official surface before the shim writes to it.
      observed.officialRequestRejection=Object.hasOwn(connection,'requestRejection');
      installConnectionCompatibility(fixtureCtx);
      observed.hasRequestRejection=typeof connection.requestRejection==='function';
      const peer=connection.createPeer({principal:{kind:'owner'}});
      connection.authentication.register({authenticate(request){
        const cookie=request.headers?.cookie;
        return typeof cookie==='string'&&cookie.split(';').some(pair=>pair.trim()===SESSION_COOKIE)?peer:void 0;
      }});
      /** What a host plugin does inside its handler: ask the connection, report the handler peer. */
      const admission=(request,handlerPeer)=>{
        const rejection=connection.requestRejection(request);
        return {rejection:rejection===void 0?null:rejection,peer:handlerPeer!==void 0,peerMatches:handlerPeer===peer};
      };
      fixtureCtx.effect(()=>webServer.register({kind:'exact',path:'/compat/echo',handler(request,response,handlerPeer){
        const result=admission(request,handlerPeer);
        response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
        response.end(JSON.stringify(result));
      }}));
      fixtureCtx.effect(()=>webServer.register({kind:'exact',path:'/compat/write',handler:async(request,response,handlerPeer)=>{
        const result=admission(request,handlerPeer);
        const chunks=[];
        for await(const chunk of request)chunks.push(chunk);
        const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
        response.end(JSON.stringify({...result,payload}));
      }}));
    }
  });
  fixture={ctx,webServer:ctx.get('webServer'),observed,origin:ctx.get('webServer').getOrigin()};
});

after(async()=>{
  if(fixture)await fixture.ctx.fiber.dispose();
});

test('the official 0.2.3 connection has no requestRejection; the compat layer adds it',{skip},()=>{
  assert.equal(fixture.observed.officialRequestRejection,false,'0.2.3 must not ship the 0.2.1 helper');
  assert.equal(fixture.observed.hasRequestRejection,true);
});

test('an unauthenticated GET is refused by the web server with its own plain 401',{skip},async()=>{
  const response=await fetch(`${fixture.origin}/compat/echo`);
  assert.equal(response.status,401);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.ok(!/json/i.test(response.headers.get('content-type')??''),'a refusal is not a JSON body');
  assert.equal(await response.text(),'unauthorized');
});

test('an unauthenticated POST is refused before the handler runs, never as an empty 400',{skip},async()=>{
  const response=await fetch(`${fixture.origin}/compat/write`,{method:'POST',headers:{'content-type':'application/json'},body:'{"message":"refused"}'});
  assert.equal(response.status,401);
  assert.equal(await response.text(),'unauthorized');
});

test('an admitted GET reaches the handler with its peer and the compat admission',{skip},async()=>{
  const response=await fetch(`${fixture.origin}/compat/echo`,{headers:{cookie:SESSION_COOKIE}});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type')??'',/^application\/json/);
  assert.deepEqual(await response.json(),{rejection:null,peer:true,peerMatches:true});
});

test('an admitted POST answers 200 JSON instead of the empty 400 a thrown admission produces',{skip},async()=>{
  const response=await fetch(`${fixture.origin}/compat/write`,{method:'POST',headers:{cookie:SESSION_COOKIE,'content-type':'application/json'},body:JSON.stringify({message:'compat-probe'})});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type')??'',/^application\/json/);
  const body=await response.text();
  assert.notEqual(body,'');
  assert.deepEqual(JSON.parse(body),{rejection:null,peer:true,peerMatches:true,payload:{message:'compat-probe'}});
});

test('the fixture listens on an OS-assigned loopback port, not a shared instance',{skip},()=>{
  const url=new URL(fixture.origin);
  assert.equal(url.hostname,'127.0.0.1');
  assert.notEqual(url.port,'3103');
  assert.notEqual(url.port,'3104');
  assert.ok(Number(url.port)>0);
});
