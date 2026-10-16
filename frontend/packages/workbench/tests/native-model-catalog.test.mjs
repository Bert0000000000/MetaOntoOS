import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../src/contracts/native-model-catalog.ts';
import * as implementation from '../src/services/native-model-catalog-service.ts';
const catalog=()=>({groups:[{id:'native',name:'个人 Provider',models:[{id:'text-v1',name:'文本模型',description:'private details',reasoning:{secret:'key'},endpoint:'https://private',apiKey:'secret'}],secret:'key'},{id:'unroutable',name:'不可路由',models:[{id:'hidden',name:'隐藏'}]}],routableProviders:['native'],default:{provider:'native',model:'text-v1',reasoningEffort:'private'},failures:[{id:'failed',name:'失败 Provider',message:'secret upstream endpoint'}],credentials:{key:'secret'}});
const success=(rpcId,value=catalog())=>({type:'server-response',rpcId,result:{ok:true,value}});
test('native catalog projects only routable model names and stable references, with a matching default',()=>{
 assert.equal(typeof contract.projectNativeModelCatalog,'function');
 const source=catalog(),projection=contract.projectNativeModelCatalog(source);
 assert.deepEqual(projection,{groups:[{id:'native',name:'个人 Provider',models:[{id:'text-v1',name:'文本模型'}]}],default:{provider:'native',model:'text-v1'}});
 assert.deepEqual(contract.nativeModelOptions(projection),[{provider:'native',model:'text-v1',providerName:'个人 Provider',modelName:'文本模型'}]);
 source.groups[0].models[0].name='changed';assert.equal(projection.groups[0].models[0].name,'文本模型');
 assert.equal(contract.projectNativeModelCatalog({...catalog(),default:{provider:'unroutable',model:'hidden'}}).default,null);
 assert.deepEqual(contract.projectNativeModelCatalog({...catalog(),routableProviders:[]}),{groups:[],default:null});
});
test('malformed catalogs and ambiguous model references are rejected',()=>{
 assert.equal(typeof contract.projectNativeModelCatalog,'function');
 for(const value of [null,{}, {...catalog(),groups:{}},{...catalog(),routableProviders:[4]},{...catalog(),default:{}},{...catalog(),failures:null},{...catalog(),groups:[{id:'native',name:'个人',models:[{id:'x',name:'A'},{id:'x',name:'B'}]}]}])assert.throws(()=>contract.projectNativeModelCatalog(value),/目录响应无效/);
});
test('native service emits the official empty-args RPC and re-reads without registration calls or cache',async()=>{
 assert.equal(typeof implementation.createNativeModelCatalogService,'function');
 const calls=[],service=implementation.createNativeModelCatalogService({isCurrent:()=>true,fetch:async(url,options)=>{calls.push({url,options});return Response.json(success(JSON.parse(options.body).rpcId));}}),abort=new AbortController();
 assert.equal((await service.load(abort.signal)).default.model,'text-v1');await service.load();
 assert.equal(calls.length,2);assert.notEqual(JSON.parse(calls[0].options.body).rpcId,JSON.parse(calls[1].options.body).rpcId);
 for(const {url,options} of calls){const request=JSON.parse(options.body);assert.equal(url,'/api/session/modelCatalog');assert.equal(options.method,'POST');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');assert.match(request.rpcId,/^[\da-f-]{36}$/);assert.deepEqual({...request,rpcId:'request'},{type:'client-request',rpcId:'request',method:'session/modelCatalog',payload:{args:{}}});}
 assert.equal(calls[0].options.signal,abort.signal);
});
test('native service rejects mismatched/malformed RPC and redacts upstream failures',async()=>{
 assert.equal(typeof implementation.createNativeModelCatalogService,'function');
 for(const mutate of [id=>success('other'),id=>({...success(id),type:'client-request'}),id=>({...success(id),result:{ok:'true',value:catalog()}}),id=>({...success(id),result:{ok:false,error:{message:'secret upstream failure'}}}),id=>success(id,{})]){
  const service=implementation.createNativeModelCatalogService({isCurrent:()=>true,fetch:async(_url,options)=>Response.json(mutate(JSON.parse(options.body).rpcId))});
  await assert.rejects(service.load(),error=>/目录/.test(error.message)&&!error.message.includes('secret'));
 }
 for(const transport of [async()=>{throw Error('secret transport');},async()=>new Response('secret body',{status:403}),async()=>new Response('not json')])await assert.rejects(implementation.createNativeModelCatalogService({isCurrent:()=>true,fetch:transport}).load(),error=>!error.message.includes('secret'));
});
test('ended generations cannot request or deliver a catalog even when body parsing finishes after a later login',async()=>{
 assert.equal(typeof implementation.createNativeModelCatalogService,'function');
 let generation=1,calls=0,release,parsing;const bodyStarted=new Promise(resolve=>parsing=resolve),bodyGate=new Promise(resolve=>release=resolve);
 const service=implementation.createNativeModelCatalogService({isCurrent:()=>generation===1,fetch:async(_url,options)=>{calls++;const id=JSON.parse(options.body).rpcId;return {ok:true,json:async()=>{parsing();await bodyGate;return success(id);}};}});
 const pending=service.load();await bodyStarted;generation=2;release();await assert.rejects(pending,error=>error.name==='AbortError');
 await assert.rejects(service.load(),error=>error.name==='AbortError');assert.equal(calls,1);
 const next=implementation.createNativeModelCatalogService({isCurrent:()=>generation===2,fetch:async(_url,options)=>Response.json(success(JSON.parse(options.body).rpcId,{...catalog(),groups:[],routableProviders:[]}))});assert.deepEqual(await next.load(),{groups:[],default:null});
});
