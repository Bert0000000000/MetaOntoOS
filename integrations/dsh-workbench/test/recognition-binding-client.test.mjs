import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import ts from 'typescript';
import React from 'react';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
import {createBindings} from '../src/recognition-native.mjs';
import {createBindingHandler} from '../src/recognition-host.mjs';
import {loadPersonalBindingVerifier} from './helpers/personal-binding-verifier.mjs';
const require=createRequire(import.meta.url);
const clientPath=fileURLToPath(new URL('../src/client.tsx',import.meta.url));
async function until(predicate){for(let i=0;i<100;i++){if(predicate())return;await delay(2);}assert.fail('client did not settle');}
// Execute the actual apply entry, controller, status component and callbacks.
// Only the native shell boundary and unrelated center/service modules are inert.
function activate(t,{denial=403,transport}={}){
 const effects=[],slots=[],cleanups=[],requests=[],sourceListeners=new Set();let id='raw-native',ready=false;
 const old={window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};
 const target=new EventTarget();target.location={origin:'https://fixture.test',hash:''};target.setTimeout=setTimeout;target.clearTimeout=clearTimeout;target.setInterval=setInterval;target.clearInterval=clearInterval;target.requestAnimationFrame=callback=>setTimeout(()=>callback(Date.now()),0);target.cancelAnimationFrame=id=>clearTimeout(id);
 globalThis.window=target;globalThis.document={createElement:()=>({dataset:{},remove(){}}),head:{appendChild(){}}};
 globalThis.fetch=async(url,options)=>{if(transport){if(url==='/metaontoos-platform/recognition-session')requests.push({url,options});return transport(url,options,old.fetch);}requests.push({url,options});return new Response(JSON.stringify(ready?{bound:true}:{code:denial===401?'BINDING_EXPIRED':'BINDING_FORBIDDEN'}),{status:ready?200:denial});};
 const react={...React,useEffect:fn=>effects.push(fn),useSyncExternalStore:(_subscribe,snapshot)=>snapshot(),useRef:()=>({current:null}),useState:initial=>[initial===null?{authMode:'account'}:initial,()=>{}]};
 const noop=()=>{},auth={platformIdentityKey:value=>value?.id??'signed-out',platformBindingIdentityKey:(value,generation)=>value?`${value.id}@${generation}:${value.expiresAt??''}`:undefined,createIdentityFetch:()=>globalThis.fetch};
 const load=path=>{const compiled=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;const module={exports:{}};
  const dependencies=name=>{
   if(name==='react')return react;
   if(name.endsWith('recognition-navigation.mjs'))return require(resolve(dirname(path),name));
   if(name.endsWith('feature-menu.mjs'))return require(resolve(dirname(path),name));
   if(name.endsWith('/FeaturePages'))return {featureIcon:()=>noop,FeatureUnavailablePage:noop,SessionsPage:noop};
   if(name.endsWith('RecognitionBindingStatus'))return load(resolve(dirname(path),name+'.tsx'));
   if(name.endsWith('/auth-client'))return auth;
   if(name.endsWith('agent-chart-navigation.mjs'))return {observeOntologyObjectNavigation:()=>noop};
   if(name.endsWith('application-navigation.mjs'))return {observeProposalNavigation:()=>noop};
   if(name.endsWith('http-application-service'))return {createHttpApplicationService:()=>({dispose:noop})};
   if(name.endsWith('http-ontology-service'))return {createHttpLegacyArchiveServices:()=>({ontology:{load:noop},drafts:{}})};
   if(name.endsWith('http-ontology-kernel-service'))return {createHttpOntologyKernelService:()=>({})};
   // Model authoring is an unrelated center boundary; its account-owned session
   // is constructible and disposable, rather than the generic arrow-function stub.
   if(name.endsWith('/kernel/workspace-state'))return {ModelWorkspaceSession:class {dispose(){}},bindModelWorkspaceReloadProtection:()=>noop};
   if(name.endsWith('.css'))return '';
   return new Proxy({},{get:(_target,key)=>key==='__esModule'?true:noop});
  };
  new Function('require','module','exports',compiled)(dependencies,module,module.exports);return module.exports;
 };
 const ctx={effect:fn=>{const cleanup=fn();if(typeof cleanup==='function')cleanups.push(cleanup);},slots:{inject:(_name,fn)=>fn(),register:(options,component)=>{slots.push({options,component});return noop;}},uiSession:{adapter:{current:{getSnapshot:()=>({key:id}),subscribe:listener=>{sourceListeners.add(listener);return()=>sourceListeners.delete(listener);}}}},layout:{selectPanel:noop}};
 t.after(()=>{for(const cleanup of cleanups.reverse())cleanup();Object.assign(globalThis,old);});
 load(clientPath).apply(ctx);
 const login=slots.find(slot=>slot.options.id==='metaontoos-auth').component();
 const authGate=login.props.children;
 const identityBridge=authGate.props.children({id:'alice',label:'Alice',isPreview:false},async()=>{});
 effects.length=0;identityBridge.type(identityBridge.props);effects[0]();
 const nodes=element=>{if(element==null||typeof element==='boolean')return [];if(Array.isArray(element))return element.flatMap(nodes);if(typeof element!=='object')return [element];if(typeof element.type==='function')return nodes(element.type(element.props));return [element,...nodes(element.props?.children)];};
 return {slots,requests,nodes,ready(){ready=true;},replace(value){id=value;for(const listener of sourceListeners)listener();},signOut(){effects[2]()?.();}};
}
test('actual client exposes categorized binding status and retry binds the same current native session',async t=>{
 const f=activate(t);const slot=f.slots.find(slot=>slot.options.id==='metaontoos-recognition-binding');
 assert.ok(slot,'the workbench must mount a binding status consumer');
 await until(()=>f.requests.length===1);await delay(10);
 let nodes=f.nodes(slot.component());assert.ok(nodes.some(node=>node.props?.role==='status'));
 assert.ok(nodes.includes('BINDING_FORBIDDEN · HTTP 403'));
 const button=nodes.find(node=>node.type==='button'&&node.props.children==='重试绑定');assert.ok(button);assert.equal(button.props.disabled,false);
 f.ready();button.props.onClick();await until(()=>f.requests.length===2);await delay(10);
 assert.deepEqual(f.requests.map(item=>JSON.parse(item.options.body)),[{sessionId:'raw-native'},{sessionId:'raw-native'}]);
 assert.equal(f.nodes(slot.component()).length,0,'successful binding removes the failure banner');
 f.replace('new-raw');await until(()=>f.requests.length===3);assert.equal(JSON.parse(f.requests[2].options.body).sessionId,'new-raw');
});
test('actual binding auth expiry invokes the existing login gate once and logout hides stale status',async t=>{
 const f=activate(t,{denial:401});let expirations=0;window.addEventListener('metaontoos:session-expired',()=>expirations++);
 await until(()=>f.requests.length===1);await delay(20);assert.equal(expirations,1);
 const slot=f.slots.find(slot=>slot.options.id==='metaontoos-recognition-binding');assert.ok(f.nodes(slot.component()).some(node=>node.props?.['data-binding-status']==='login-required'));
 f.signOut();assert.equal(f.nodes(slot.component()).length,0);
});

async function listen(t,handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});return `http://127.0.0.1:${server.address().port}`;}
async function personalChain(t,{stale=false}={}){
 let state='valid',accountChecks=0;
 const account=await listen(t,(req,res)=>{accountChecks++;const id=req.headers.cookie?.endsWith('=other')?'bob':'alice';res.writeHead(state==='revoked'?401:state==='forbidden'?403:200,{'Content-Type':'application/json'});res.end(JSON.stringify(state==='revoked'||state==='forbidden'?{code:'UNAUTHORIZED'}:{user:{id,principalId:id,email:id+'@example.test',label:id},expiresAt:new Date(Date.now()+(state==='expired'?-60000:60000)).toISOString()}));});
 const broker=createRuntimeBroker({config:{origin:account,token:'fixture-service'},origin:'https://fixture.test',workspaceId:'fixture-workspace'});t.after(()=>broker.close());
 const admitted=await broker.resolve('metaontoos_session=fixture'),brokerOrigin=await listen(t,broker.handler);
 const capability=stale==='membership'?(await broker.resolve('metaontoos_session=other')).owner.capability:stale?'x'.repeat(43):admitted.owner.capability;
 const verify=await loadPersonalBindingVerifier(brokerOrigin,capability);
 const agent={id:'raw-native',session:{}},bindings=createBindings({agents:{get:()=>agent},sessions:{get:()=>agent.session}},{authMode:'account'},{verify});
 const binding=await listen(t,createBindingHandler({bindings,authorize:()=>undefined,origin:'https://fixture.test',accountMode:true}));
 const f=activate(t,{transport:(url,options,nativeFetch)=>nativeFetch(url==='/metaontoos-platform/recognition-session'?binding+url:url,url==='/metaontoos-platform/recognition-session'?{...options,headers:{...options.headers,Origin:'https://fixture.test',Cookie:'metaontoos_session=fixture'}}:options)});
 const slot=f.slots.find(slot=>slot.options.id==='metaontoos-recognition-binding'),home=f.slots.find(slot=>slot.options.key==='metaontoos-home');
 let expired=0;window.addEventListener('metaontoos:session-expired',()=>{expired++;f.signOut();});
 return {...f,broker,agent,bindings,slot,home,checks:()=>accountChecks,expirations:()=>expired,account(value){state=value;}};
}
for(const stale of ['unknown','membership'])test(`real broker ${stale} capability rejection leaves valid browser identity and unavailable binding state`,async t=>{
 const f=await personalChain(t,{stale}),checks=f.checks();
 await until(()=>f.nodes(f.slot.component()).some(node=>node.props?.['data-binding-status']==='unavailable'));
 assert.equal(f.expirations(),0);assert.equal(f.home.component().props.identityLabel,'Alice');assert.equal(f.checks(),checks,'capability failure must not be mistaken for an account check');
 await assert.rejects(f.bindings.require(f.agent),{code:'BINDING_REQUIRED'});
});
for(const reason of ['expired','revoked'])test(`real account ${reason} through broker blocks tools and reaches login flow`,async t=>{
 const f=await personalChain(t);
 await until(()=>f.requests.length===1);await until(()=>f.nodes(f.slot.component()).length===0);
 const binding=await f.bindings.require(f.agent);assert.equal(f.bindings.valid(f.agent,binding),true);
 f.account(reason);f.replace(undefined);f.replace('raw-native');await until(()=>f.expirations()===1);
 assert.equal(f.home.component().props['aria-busy'],'true');await assert.rejects(f.bindings.require(f.agent));assert.equal(f.bindings.valid(f.agent,binding),false);
});
test('real account forbidden through broker blocks tools while preserving browser login',async t=>{
 const f=await personalChain(t);await until(()=>f.requests.length===1);await until(()=>f.nodes(f.slot.component()).length===0);
 const binding=await f.bindings.require(f.agent);f.account('forbidden');f.replace(undefined);f.replace('raw-native');
 await until(()=>f.nodes(f.slot.component()).some(node=>node.props?.['data-binding-status']==='forbidden'));
 assert.equal(f.expirations(),0);assert.equal(f.home.component().props.identityLabel,'Alice');await assert.rejects(f.bindings.require(f.agent));assert.equal(f.bindings.valid(f.agent,binding),false);
});
