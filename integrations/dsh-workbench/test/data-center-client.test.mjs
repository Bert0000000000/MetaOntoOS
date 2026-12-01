import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {context as mappingContext,plan as mappingPlan,mappingId} from '../../../frontend/packages/workbench/tests/mapping-fixture.mjs';

const require=createRequire(import.meta.url),frontendRequire=createRequire(new URL('../../../frontend/package.json',import.meta.url)),React=frontendRequire('react');
const accountConfig={authMode:'account',allowPreview:false,supabaseUrl:null,supabasePublishableKey:null};
const sourceList={items:[],canManage:true,credentials:[],allowedOrigins:[]};
const catalog={items:[],summary:{datasets:0,assets:0,storedRows:0},pagination:{page:1,pageSize:20,total:0,totalPages:1},categories:[]};
const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});

async function clientFixture(t){
 const calls=[],cleanups=[],slots=new Map();let pages,holdSources=false,releaseSources,holdSemantic=false,releaseSemantic;
 const transport=async(url,options)=>{
  calls.push({url,options});
  if(url==='/metaontoos-platform/config')return response(accountConfig);
  if(String(url).startsWith('/metaontoos-platform/semantic-data-api/mapping/')){
   if(holdSemantic)return new Promise(resolve=>{releaseSemantic=()=>resolve(response(mappingContext));});
   return response(mappingContext);
  }
  if(url==='/metaontoos-platform/semantic-data-api/status'){
   if(holdSemantic)return new Promise(resolve=>{releaseSemantic=()=>resolve(response({engine:'neo4j',state:'ready'}));});
   return response({engine:'neo4j',state:'ready'});
  }
  if(String(url).startsWith('/metaontoos-platform/data-api/assets'))return response(catalog);
  if(url==='/metaontoos-platform/data-api/integration/sources'){
   if(holdSources)return new Promise(resolve=>{releaseSources=()=>resolve(response(sourceList));});
   return response(sourceList);
  }
  // Unrelated brand/session effects are outside this transport-wiring test.
  return new Promise(()=>{});
 };
 t.mock.method(globalThis,'fetch',transport);
 const shell={name:'workbench-shell',setup(build){
  build.onResolve({filter:/^\.\/client\.mjs$/},args=>args.importer.endsWith('client.tsx')?{path:'shell',namespace:'workbench-shell'}:undefined);
  build.onLoad({filter:/.*/,namespace:'workbench-shell'},()=>({contents:'export const inject=[];export function apply(ctx,options){captureWorkbench(options.mainPages);}',loader:'js'}));
  build.onResolve({filter:/^\.\/(?:framework\/theme|metaontoos-charts)$/},args=>args.importer.endsWith('client.tsx')?{path:args.path,namespace:'browser-chrome'}:undefined);
  build.onLoad({filter:/.*/,namespace:'browser-chrome'},args=>({contents:args.path.endsWith('/theme')?'export function registerPlatformTheme(){}':'export function registerMetaOntoOSChartViews(){}',loader:'js'}));
 }};
 const rawSource={name:'raw-source',setup(build){
  build.onResolve({filter:/\?source$/},args=>({path:resolve(args.resolveDir,args.path.slice(0,-7)),namespace:'raw-source'}));
  build.onLoad({filter:/.*/,namespace:'raw-source'},async args=>({contents:'export default '+JSON.stringify(await readFile(args.path,'utf8'))+';',loader:'js'}));
 }};
 const bundle=await require('esbuild').build({stdin:{contents:"export {apply} from './src/client.tsx';export {DataPage} from '../../frontend/packages/workbench/src/features/data/DataPage.tsx';",resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react','@deepseek-ai/dsh-client-ui-primitives'],loader:{'.css':'empty'},plugins:[shell,rawSource],define:{__METAONTOOS_PROTOTYPE_FILES__:'[]'}});
 const document={createElement:()=>({dataset:{},remove(){}}),head:{appendChild(){}}};
 const window=Object.assign(new EventTarget(),{location:{hash:'',origin:'http://127.0.0.1:3103'},sessionStorage:{length:0,key(){return null;},removeItem(){}},setTimeout,clearTimeout,setInterval,clearInterval,requestAnimationFrame:callback=>setTimeout(()=>callback(Date.now()),0),cancelAnimationFrame:id=>clearTimeout(id)});
 const hooks={...React,useContext:()=>({Button:'button',Input:'input',Modal:'dialog',Icon:'span'}),useRef:value=>({current:value}),useState:value=>[value===null?accountConfig:typeof value==='function'?value():value,()=>{}],useSyncExternalStore:(_subscribe,snapshot)=>snapshot(),useEffect:effect=>{const cleanup=effect();if(typeof cleanup==='function')cleanups.push(cleanup);}};
 const compiled={exports:{}};
 compileFunction(bundle.outputFiles[0].text,['require','module','exports','document','window','captureWorkbench'])(name=>name==='react'?hooks:name==='@deepseek-ai/dsh-client-ui-primitives'?{Button:'button',Input:'input',Modal:'dialog'}:require(name),compiled,compiled.exports,document,window,value=>{pages=value;});
 const effects=[],source={getSnapshot:()=>({phase:'ready',items:[]}),subscribe:()=>()=>{}};
 compiled.exports.apply({effect:effect=>effects.push(effect),slots:{inject:(_name,run)=>run(),register:(options,component)=>{slots.set(options.id??options.key,component);return()=>{};}},uiSession:{adapter:{current:{...source,getSnapshot:()=>({key:''})}}},workspaces:{list:source},sessions:{list:source}});
 t.after(()=>{for(const cleanup of cleanups.reverse())cleanup();});
 for(const effect of effects){const cleanup=effect();if(typeof cleanup==='function')cleanups.push(cleanup);}
 const login=slots.get('metaontoos-auth');assert.equal(typeof login,'function');
 const loginTree=login(),auth=loginTree.props.children;
 function signIn(id){const bridge=auth.props.children({id,principalId:'principal-'+id,label:id,email:id+'@example.test',expiresAt:'2026-10-20T12:00:00.000Z'},async()=>{});bridge.type(bridge.props);}
 return {calls,DataPage:compiled.exports.DataPage,signIn,page:()=>pages.DATA().props.children,hold:()=>{holdSources=true;},release:()=>{holdSources=false;releaseSources();},holdSemantic:()=>{holdSemantic=true;},releaseSemantic:()=>{holdSemantic=false;releaseSemantic();}};
}

test('the actual DATA entry mounts the integration page and both real services use the host transport',async t=>{
 const f=await clientFixture(t);f.signIn('a');const page=f.page();
 assert.ok(page.props.integration,'the DATA entry must provide the integration service');
 assert.ok(page.props.semantic,'the DATA entry must provide the real semantic data service');
 assert.notEqual(page.type,f.DataPage,'the actual DATA entry must mount the combined data center');
 assert.equal(page.key,'account:a:principal-a');
 const pending=[page.type(page.props)];let assetPage;
 while(pending.length){const node=pending.pop();if(Array.isArray(node))pending.push(...node);else if(node?.props){if(node.type===f.DataPage)assetPage=node;pending.push(node.props.children);}}
 assert.ok(assetPage,'the combined center must retain its file asset entry');
 assert.ok(page.props.recognition,'the actual DATA entry must provide file recognition');
 assert.ok(page.props.registrationContext,'the actual DATA entry must provide the registration context service');
 assert.equal(assetPage.props.recognition,page.props.recognition);
 assert.equal(assetPage.props.registrationContext,page.props.registrationContext);
 assert.equal(assetPage.props.recoveryKey,'account:a:principal-a');
 assert.deepEqual(await page.props.service.list(),catalog);assert.deepEqual(await page.props.integration.sources(),sourceList);
 assert.deepEqual(await page.props.semantic.status(),{engine:'neo4j',state:'ready'});
 for(const {options}of f.calls.filter(call=>String(call.url).startsWith('/metaontoos-platform/data-api'))){assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');}
});

test('the actual DATA entry rotates semantic service on identity generation and rejects late old-account results',async t=>{
 const f=await clientFixture(t);f.signIn('a');const a=f.page();assert.ok(a.props.semantic,'semantic data service must be mounted');
 f.holdSemantic();const pending=a.props.semantic.status();f.signIn('b');const b=f.page();assert.notEqual(a.props.semantic,b.props.semantic);
 f.releaseSemantic();await assert.rejects(pending,e=>e.name==='AbortError');assert.deepEqual(await b.props.semantic.status(),{engine:'neo4j',state:'ready'});
 const request=f.calls.find(c=>c.url==='/metaontoos-platform/semantic-data-api/status');assert.equal(request.options.credentials,'same-origin');assert.equal(new Headers(request.options.headers).has('Authorization'),false);
});

test('actual DATA mapping transport rotates on identity change and rejects late context and preflight responses',async t=>{
 const f=await clientFixture(t);f.signIn('a');const a=f.page();assert.ok(a.props.mapping,'actual entry supplies mapping service');assert.deepEqual(await a.props.mapping.context(),mappingContext);
 f.holdSemantic();const pending=a.props.mapping.context();f.signIn('b');const b=f.page();assert.notEqual(a.props.mapping,b.props.mapping);f.releaseSemantic();await assert.rejects(pending,e=>e.name==='AbortError');
 f.holdSemantic();const check=b.props.mapping.check({requestId:mappingId,plan:mappingPlan});f.signIn('c');f.releaseSemantic();await assert.rejects(check,e=>e.name==='AbortError');
 const c=f.page();f.holdSemantic();const applying=c.props.mapping.apply(mappingId,{revision:0});f.signIn('d');f.releaseSemantic();await assert.rejects(applying,e=>e.name==='AbortError');
 const requests=f.calls.filter(c=>String(c.url).includes('/mapping/'));assert.equal(requests.length,4);assert.ok(requests.every(c=>c.options.credentials==='same-origin'&&!new Headers(c.options.headers).has('Authorization')));
});

test('the actual DATA entry replaces both services on account change and refuses a late old-account result',async t=>{
 const f=await clientFixture(t);f.signIn('a');const a=f.page();
 assert.ok(a.props.integration,'the DATA entry must provide the integration service');
 f.hold();const old=a.props.integration.sources();
 f.signIn('b');const b=f.page();
 assert.equal(b.key,'account:b:principal-b');assert.notEqual(a.props.service,b.props.service);assert.notEqual(a.props.integration,b.props.integration);
 assert.notEqual(a.props.recognition,b.props.recognition);assert.notEqual(a.props.recoveryKey,b.props.recoveryKey);
 f.release();await assert.rejects(old,error=>error.name==='AbortError');
 assert.deepEqual(await b.props.integration.sources(),sourceList);assert.deepEqual(await b.props.service.list(),catalog);
});
