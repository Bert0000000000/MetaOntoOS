import {DomainError} from '../src/ontology/domain.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
const input={system:'Fixture only',messages:[{role:'user',content:'hello'}],tools:[]};
test('completed Chat accepts absent/null/empty no-action fields and rejects malformed or actual actions',async()=>{
 const {invokeModel}=await import('../src/ai/model-transport.ts');let extra:any={};
 const server=createServer((_req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'complete',...extra}}],usage:{prompt_tokens:7,completion_tokens:3}}));});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={description:'',mode:'internal',protocol:'openai-completions',modelId:'fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:1000,retries:0,allowBackup:false,backup:null};
 const invoke=()=>invokeModel(config as never,input as never,'fixture-key',{allowedOrigins:[{origin,addresses:['127.0.0.1']}]},new AbortController().signal);
 try{
  for(extra of [{},{tool_calls:null},{tool_calls:[]},{function_call:null},{tool_calls:[],function_call:null}])assert.equal((await invoke()).text,'complete');
  for(extra of [{tool_calls:{}},{tool_calls:''},{tool_calls:[{}]},{function_call:{}},{function_call:[]}])await assert.rejects(invoke(),(e:any)=>e.code==='INCOMPLETE_PROVIDER_OUTPUT'&&e.usage?.inputTokens===7);
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test('Responses rejects mixed and function-only actionable turns while retaining metadata and accepting reasoning plus text',async()=>{
 const {invokeModel}=await import('../src/ai/model-transport.ts');
 const message={type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'completed answer'}]};
 let output:unknown[]=[];
 const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json','x-request-id':'fixture-tool-turn'});res.end(JSON.stringify({status:'completed',output,usage:{input_tokens:7,output_tokens:3}}));});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={description:'',mode:'internal',protocol:'openai-responses',modelId:'fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:1000,retries:0,allowBackup:false,backup:null};
 const invoke=()=>invokeModel(config as never,input as never,'fixture-key',{allowedOrigins:[{origin,addresses:['127.0.0.1']}]},new AbortController().signal);
 try{
  for(const type of ['function_call','computer_call','web_search_call','file_search_call','code_interpreter_call','custom_tool_call','function_call_output','future_action'])for(const mixed of [true,false]){
   output=[...(mixed?[message]:[]),{type,status:'completed',name:'lookup',arguments:'{}',call_id:'fixture-call'}];
   await assert.rejects(invoke(),(e:any)=>e.code==='INCOMPLETE_PROVIDER_OUTPUT'&&e.retryable===false&&e.requestId==='fixture-tool-turn'&&e.usage?.inputTokens===7&&e.usage?.outputTokens===3,type+' mixed='+mixed);
  }
  output=[{type:'reasoning',summary:[{type:'summary_text',text:'Thought summary'}]},message];assert.equal((await invoke()).text,'completed answer');
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test('owned HTTP fixture receives exact protocol body and credential; invalid responses, redirect, rate limit and timeout fail safely',async()=>{
 const {invokeModel}=await import('../src/ai/model-transport.ts');
 const seen:{path:string;auth:string|undefined;body:any}[]=[],key='fixture-'+randomUUID();let mode='ok';
 const server=createServer(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({path:req.url!,auth:req.headers.authorization,body:JSON.parse(body)});
  if(mode==='timeout')return;
  if(mode==='redirect'){res.writeHead(307,{location:origin+'/stolen'});return res.end();}
  if(mode==='retry'){res.writeHead(503);return res.end(key);}
  if(mode==='rate'){res.writeHead(429);return res.end(key);}
  if(mode==='html'){res.writeHead(200,{'content-type':'text/html'});return res.end('<p>'+key+'</p>');}
  res.setHeader('content-type','application/json');
  if(mode==='short-secret')return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'x'.repeat(7000)}}]}));
  if(mode==='chat-tool'||mode==='chat-function')return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'unfinished turn',...(mode==='chat-tool'?{tool_calls:[{type:'function',function:{name:'lookup',arguments:'{}'}}]}:{function_call:{name:'lookup',arguments:'{}'}})}}]}));
  if(mode==='wrong-chat-role')return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'user',content:'echo'}}]}));
  if(mode==='chat-length')return res.end(JSON.stringify({choices:[{finish_reason:'length',message:{role:'assistant',content:'partial'}}]}));
  if(mode==='chat-no-finish')return res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'partial'}}]}));
  if(mode.startsWith('response-'))return res.end(JSON.stringify({status:mode==='response-running'?'in_progress':'completed',output:[{type:'message',role:mode==='response-user'?'user':'assistant',status:mode==='response-incomplete'?'incomplete':mode==='response-no-status'?undefined:'completed',content:[{type:'output_text',text:'partial'}]}]}));
  if(mode==='empty-text')return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:''}}]}));
  if(mode==='bad')return res.end('{oops');if(mode==='empty')return res.end('{}');
  res.end(JSON.stringify(req.url?.endsWith('responses')?{status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'hello '+key}]}]}:{choices:[{finish_reason:'stop',message:{role:'assistant',content:'hello '+key}}]}));
 });await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={description:'',mode:'internal',protocol:'openai-completions',modelId:'fixture-model',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{temperature:0.4},taskTypes:['conversation'],timeoutMs:100,retries:1,allowBackup:false,backup:null} as const;
 const policy={allowedOrigins:[{origin,addresses:['127.0.0.1']}]};
 try{
  for(const protocol of ['openai-completions','openai-responses'] as const){const result=await invokeModel({...config,protocol} as never,input as never,key,policy,new AbortController().signal);assert.equal(result.text,'hello [REDACTED]');const request=seen.at(-1)!;assert.equal(request.auth,'Bearer '+key);assert.equal(request.body.model,'fixture-model');assert.equal(request.body.temperature,0.4);assert.equal(request.path,'/v1/'+(protocol==='openai-completions'?'chat/completions':'responses'));assert.equal(request.body[protocol==='openai-completions'?'max_tokens':'max_output_tokens'],64);}
  for(const [fault,code] of [['redirect','PROVIDER_REDIRECT'],['html','INVALID_PROVIDER_RESPONSE'],['bad','INVALID_PROVIDER_RESPONSE'],['empty','INVALID_PROVIDER_RESPONSE'],['retry','PROVIDER_UNAVAILABLE'],['rate','PROVIDER_RATE_LIMITED'],['timeout','PROVIDER_TIMEOUT']]){mode=fault!;await assert.rejects(invokeModel(config as never,input as never,key,policy,new AbortController().signal),(e:any)=>e.code===code&&!JSON.stringify(e).includes(key));}
  assert.equal(seen.length,9,'redirect does not make a second request');
  for(const fault of ['chat-tool','chat-function','wrong-chat-role','chat-length','chat-no-finish','response-user','response-incomplete','response-no-status','response-running']){mode=fault;await assert.rejects(invokeModel({...config,protocol:fault.startsWith('response-')?'openai-responses':'openai-completions'} as never,input as never,key,policy,new AbortController().signal),(e:unknown)=>e instanceof Error&&'code' in e&&['INVALID_PROVIDER_RESPONSE','INCOMPLETE_PROVIDER_OUTPUT'].includes(String(e.code)),fault);}
  mode='empty-text';await assert.rejects(invokeModel(config as never,input as never,key,policy,new AbortController().signal),(e:unknown)=>e instanceof Error&&'code' in e&&e.code==='EMPTY_PROVIDER_OUTPUT');
  mode='short-secret';await assert.rejects(invokeModel(config as never,input as never,'x',policy,new AbortController().signal),(e:unknown)=>e instanceof Error&&'code' in e&&e.code==='PROVIDER_OUTPUT_TOO_LARGE');
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test('trusted destination policy rejects unapproved origins before DNS and rejects unsafe resolved IPs',async()=>{
 const {resolveModelDestination,isPublicAddress}=await import('../src/ai/model-network.ts');let lookups=0;const resolver=async()=>{lookups++;return [{address:'127.0.0.1',family:4}];};
 await assert.rejects(resolveModelDestination('https://attacker.example/v1','openai-completions',undefined,resolver), (e:unknown)=>e instanceof DomainError&&e.status===422&&e.code==='MODEL_ORIGIN_NOT_APPROVED');assert.equal(lookups,0);
 await assert.rejects(resolveModelDestination('https://api.deepseek.com','openai-completions',undefined,resolver),(e:unknown)=>e instanceof DomainError&&e.status===422&&e.code==='MODEL_DESTINATION_BLOCKED');
 for(const address of ['127.0.0.1','10.1.1.1','169.254.169.254','100.100.100.200','224.0.0.1','0.0.0.0','192.168.1.1','::1','::ffff:127.0.0.1','fe80::1','fc00::1','ff02::1','2001:db8::1'])assert.equal(isPublicAddress(address),false,address);
 assert.equal(isPublicAddress('8.8.8.8'),true);assert.equal(isPublicAddress('2606:4700:4700::1111'),true);
 assert.equal(isPublicAddress('3fff::1'),false);assert.equal(isPublicAddress('192.88.99.1'),false);
 await assert.rejects(resolveModelDestination('http://169.254.169.254','openai-completions',{allowedOrigins:[{origin:'http://169.254.169.254',addresses:['169.254.169.254']}]}),(e:unknown)=>e instanceof DomainError&&e.status===422&&e.code==='MODEL_DESTINATION_BLOCKED');
});
