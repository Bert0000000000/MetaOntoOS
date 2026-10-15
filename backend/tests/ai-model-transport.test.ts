import {DomainError} from '../src/ontology/domain.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
const input={system:'Fixture only',messages:[{role:'user',content:'hello'}],tools:[]};
test('owned HTTP fixture receives exact protocol body and credential; invalid responses, redirect and timeout fail safely',async()=>{
 const {invokeModel}=await import('../src/ai/model-transport.ts');
 const seen:{path:string;auth:string|undefined;body:any}[]=[],key='fixture-'+randomUUID();let mode='ok';
 const server=createServer(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({path:req.url!,auth:req.headers.authorization,body:JSON.parse(body)});
  if(mode==='timeout')return;
  if(mode==='redirect'){res.writeHead(307,{location:origin+'/stolen'});return res.end();}
  if(mode==='retry'){res.writeHead(503);return res.end(key);}
  if(mode==='html'){res.writeHead(200,{'content-type':'text/html'});return res.end('<p>'+key+'</p>');}
  res.setHeader('content-type','application/json');
  if(mode==='short-secret')return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'x'.repeat(7000)}}]}));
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
  for(const [fault,code] of [['redirect','PROVIDER_REDIRECT'],['html','INVALID_PROVIDER_RESPONSE'],['bad','INVALID_PROVIDER_RESPONSE'],['empty','INVALID_PROVIDER_RESPONSE'],['retry','PROVIDER_UNAVAILABLE'],['timeout','PROVIDER_TIMEOUT']]){mode=fault!;await assert.rejects(invokeModel(config as never,input as never,key,policy,new AbortController().signal),(e:any)=>e.code===code&&!JSON.stringify(e).includes(key));}
  assert.equal(seen.length,8,'redirect does not make a second request');
  for(const fault of ['wrong-chat-role','chat-length','chat-no-finish','response-user','response-incomplete','response-no-status','response-running']){mode=fault;await assert.rejects(invokeModel({...config,protocol:fault.startsWith('response-')?'openai-responses':'openai-completions'} as never,input as never,key,policy,new AbortController().signal),(e:unknown)=>e instanceof Error&&'code' in e&&['INVALID_PROVIDER_RESPONSE','INCOMPLETE_PROVIDER_OUTPUT'].includes(String(e.code)),fault);}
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
