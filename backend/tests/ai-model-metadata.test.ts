import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import {invokeModel,ProviderFailure} from '../src/ai/model-transport.ts';
import {ModelCallService,ModelCallRuntime} from '../src/ai/model-call-service.ts';
import {ModelCallRepository} from '../src/ai/model-call-repository.ts';
import type {ModelCall} from '../../frontend/packages/workbench/src/contracts/model-calls.ts';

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

for(const terminalWriteFailures of [0,1,Infinity])test('cancel remains unknown when metadata drain rejects'+(terminalWriteFailures===Infinity?' and terminal error writes stay unavailable':terminalWriteFailures?' and the first terminal write throws':' while retaining the observed safe ID'),{timeout:6000},async()=>{
 const key='fixture-'+randomUUID(),runtime=new ModelCallRuntime();let received=0,observed!:()=>void,rejectProgress!:(error:Error)=>void,intent!:()=>void,closed!:()=>void;
 const seen=new Promise<void>(r=>{observed=r;}),progress=new Promise<void>((_r,reject)=>{rejectProgress=reject;}),requested=new Promise<void>(r=>{intent=r;}),socketClosed=new Promise<void>(r=>{closed=r;});
 const server=createServer(async(req,res)=>{for await(const _ of req){}received++;assert.equal(req.headers.authorization,'Bearer '+key);res.on('close',closed);res.writeHead(200,{'content-type':'application/json','x-request-id':'safe-review-id'});res.flushHeaders();});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={description:'fixture',mode:'internal',protocol:'openai-completions',modelId:'failure-fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:2000,retries:0,allowBackup:false,backup:null} as const;
 const resourceId=randomUUID(),snapshot={resourceId,selection:{kind:'draft',revision:0} as const,config:config as never},now=new Date().toISOString();
 let record:ModelCall={id:randomUUID(),actorId:'fixture-actor',resourceId,kind:'check',snapshot,stateVersion:0,status:'queued',createdAt:now,finishedAt:null,leaseUntil:new Date(Date.now()+30000).toISOString(),errorCode:null,output:null,attempts:[]},terminalFailures=terminalWriteFailures;
 // Only the DB boundary is replaced. finish/acknowledge/expire/cancel are the real repository methods.
 const repo:any=Object.create(ModelCallRepository.prototype);Object.assign(repo,{
  config:{operatorId:'fixture-actor'},system:async(run:any)=>run({}),transaction:async(_action:any,run:any)=>run({},{}),lockedCall:async()=>({workerId:runtime.id,record:structuredClone(record)}),recover:async(_tx:any,value:ModelCall)=>value,
  write:async(_tx:any,value:ModelCall)=>{if(value.errorCode==='PERSISTENCE_OR_WORKER_UNKNOWN'&&terminalFailures-->0)throw new Error('fixture store unavailable '+key);value.stateVersion++;record=structuredClone(value);if(record.cancellationRequestedAt)intent();return structuredClone(record);},
  createCall:async()=>({created:true,record:structuredClone(record),operation:{idempotencyKey:'fixture-operation',selection:snapshot.selection,taskType:'conversation',requiredCapabilities:['text'],context:{system:'',messages:[{role:'user',content:'fixture'}],tools:[]}}}),
  target:async()=>snapshot,beginAttempt:async()=>{record.status='running';record.attempts.push({number:1,snapshot,credentialVersion:1,startedAt:new Date().toISOString(),finishedAt:null,state:'running',errorCode:null,requestId:null,usage:null});return {key,number:1};},
  getCall:async()=>structuredClone(record),cancellationState:async()=>({status:record.status,requested:record.cancellationRequestedAt??null,leaseUntil:record.leaseUntil}),
  observeRequestId:async(_id:string,_worker:string,_number:number,id:string)=>{assert.equal(id,'safe-review-id');observed();await progress;}
 });
 const service=new ModelCallService(repo,runtime,{allowedOrigins:[{origin,addresses:['127.0.0.1']}]});
 try{
  await service.start(resourceId,'check',{idempotencyKey:'fixture-operation',selection:snapshot.selection});await seen;
  const cancelling=service.cancel(record.id,{});await requested;await socketClosed;rejectProgress(new Error('fixture metadata store unavailable '+key));
  const result=await cancelling;assert.equal(result.status,'unknown');assert.equal(result.errorCode,terminalWriteFailures===Infinity?'CANCELLATION_ACK_UNKNOWN':'PERSISTENCE_OR_WORKER_UNKNOWN');assert.equal(result.attempts[0]!.state,'unknown');assert.equal(result.attempts[0]!.requestId,terminalWriteFailures===Infinity?null:'safe-review-id');assert.equal(result.attempts[0]!.usage,null);assert.equal(result.output,null);assert.equal(JSON.stringify(result).includes(key),false);assert.equal(received,1);
  await runtime.close();assert.deepEqual(await service.get(record.id),result);await repo.acknowledgeCancellation(record.id,runtime.id);await repo.finish(record.id,runtime.id,'succeeded',null,{text:'late',requestId:'late',usage:{inputTokens:99,outputTokens:99}});assert.deepEqual(await service.get(record.id),result,'cancel response is stable after late ack/completion');
 }finally{rejectProgress(new Error('fixture cleanup'));await runtime.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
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
