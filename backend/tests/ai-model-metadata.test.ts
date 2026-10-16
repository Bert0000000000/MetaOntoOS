import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import {invokeModel,ProviderFailure} from '../src/ai/model-transport.ts';

test('actual protocol responses retain only complete valid usage and safe success/failure request IDs',async()=>{
 const key='fixture-'+randomUUID();let usage:unknown,requestId='fixture-safe-id',mode='success';
 const server=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;const input=JSON.parse(raw);assert.equal(input.model,'metadata-fixture');assert.equal(req.headers.authorization,'Bearer '+key);
  await new Promise(r=>setTimeout(r,45));res.setHeader('x-request-id',requestId);res.setHeader('content-type','application/json');
  if(mode==='http'){res.statusCode=503;return res.end(key);}
  const response=req.url?.endsWith('/responses')?{status:mode==='incomplete'?'incomplete':'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'fixture output'}]}]}:{choices:[{finish_reason:mode==='incomplete'?'length':'stop',message:{role:'assistant',content:'fixture output'}}]};
  res.end(JSON.stringify({...response,usage}));
 });await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={description:'fixture',mode:'internal',protocol:'openai-completions',modelId:'metadata-fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:2000,retries:0,allowBackup:false,backup:null} as const;
 const context={system:'fixture',messages:[{role:'user',content:'hello'}],tools:[]},policy={allowedOrigins:[{origin,addresses:['127.0.0.1']}]};
 try{for(const protocol of ['openai-completions','openai-responses'] as const){
  const call=()=>invokeModel({...config,protocol} as never,context as never,key,policy,new AbortController().signal);
  usage=protocol==='openai-completions'?{prompt_tokens:17,completion_tokens:5}:{input_tokens:17,output_tokens:5};
  const at=Date.now(),result=await call();assert.ok(Date.now()-at>=35);assert.deepEqual(result.usage,{inputTokens:17,outputTokens:5});assert.equal(result.requestId,'fixture-safe-id');
  mode='incomplete';await assert.rejects(call(),(e:unknown)=>{assert.ok(e instanceof ProviderFailure);assert.equal(e.code,'INCOMPLETE_PROVIDER_OUTPUT');assert.equal(e.requestId,'fixture-safe-id');assert.deepEqual(e.usage,{inputTokens:17,outputTokens:5});return true;});mode='success';
  for(const missing of [undefined,{},protocol==='openai-completions'?{prompt_tokens:17}:{input_tokens:17},protocol==='openai-completions'?{prompt_tokens:-1,completion_tokens:5}:{input_tokens:17,output_tokens:1.5}]){usage=missing;assert.equal((await call()).usage,null);}
  usage=protocol==='openai-completions'?{prompt_tokens:0,completion_tokens:0}:{input_tokens:0,output_tokens:0};assert.deepEqual((await call()).usage,{inputTokens:0,outputTokens:0},'explicit provider zero counters remain actual reported usage');
  requestId=key;assert.equal((await call()).requestId,null);requestId='x'.repeat(201);assert.equal((await call()).requestId,null);requestId='fixture-safe-id';
  mode='http';await assert.rejects(call(),(e:unknown)=>{assert.ok(e instanceof ProviderFailure);assert.equal(e.requestId,'fixture-safe-id');assert.equal(e.usage,null);assert.equal(JSON.stringify(e).includes(key),false);return true;});requestId=key;await assert.rejects(call(),(e:unknown)=>e instanceof ProviderFailure&&e.requestId===null&&!JSON.stringify(e).includes(key));requestId='fixture-safe-id';mode='success';
 }}finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});

test('abort drains observed header persistence before worker acknowledgement even while the actual HTTP body is held',async()=>{
 let observed!:()=>void,release!:()=>void;const seen=new Promise<void>(r=>{observed=r;}),gate=new Promise<void>(r=>{release=r;});
 const server=createServer(async(req,res)=>{for await(const _ of req){}res.writeHead(200,{'content-type':'application/json','x-request-id':'fixture-drain-safe'});res.flushHeaders();});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={description:'fixture',mode:'internal',protocol:'openai-completions',modelId:'drain-fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:2000,retries:0,allowBackup:false,backup:null} as const,abort=new AbortController();let persisted=false;
 try{
  const operation=invokeModel(config as never,{system:'',messages:[{role:'user',content:'fixture'}],tools:[]},'fixture-'+randomUUID(),{allowedOrigins:[{origin,addresses:['127.0.0.1']}]},abort.signal,undefined,Date.now()+2000,async metadata=>{assert.equal(metadata.requestId,'fixture-drain-safe');assert.equal(metadata.usage,null);observed();await gate;persisted=true;});
  await seen;abort.abort();const settled=operation.then(()=>true,()=>true);assert.equal(await Promise.race([settled,new Promise<boolean>(r=>setTimeout(()=>r(false),30))]),false,'owner cannot acknowledge cancellation before observed metadata is durably drained');release();
  await assert.rejects(operation,(e:unknown)=>e instanceof ProviderFailure&&e.requestId==='fixture-drain-safe'&&e.usage===null);assert.equal(persisted,true);
 }finally{release();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
