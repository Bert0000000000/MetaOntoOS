import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {ModelCallRepository} from '../src/ai/model-call-repository.ts';
import {operationInput} from '../src/ai/model-call-domain.ts';

test('real scoped model calls persist protocol results, idempotency, cancellation, retry revocation and bounded backup',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 let mode='ok',received=0,aborted=false,release:(()=>void)|undefined,beforeReply:(()=>Promise<void>)|undefined,hookError:unknown;let fixtureKey='fixture-'+randomUUID();
 let usage:unknown,requestId:string|undefined,delayMs=0;const requests:{model:string;path:string}[]=[];
 const provider=createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;requests.push({model:JSON.parse(raw).model,path:req.url!});received++;assert.equal(req.headers.authorization,'Bearer '+fixtureKey);
  if(beforeReply){const callback=beforeReply;beforeReply=undefined;try{await callback();}catch(e){hookError=e;}}
  if(mode==='wait'){res.on('close',()=>{if(!res.writableEnded)aborted=true;});release=()=>{if(res.writableEnded||res.destroyed)return;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'late'}}]}));};return;}
  if(mode==='header-wait'){res.on('close',()=>{if(!res.writableEnded)aborted=true;});res.writeHead(200,{'content-type':'application/json','x-request-id':requestId!});res.flushHeaders();release=()=>{if(!res.writableEnded&&!res.destroyed)res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'late output'}}],usage:{prompt_tokens:99,completion_tokens:99}}));};return;}
  if(mode==='retry'||mode==='backup'&&!req.url?.endsWith('/responses')){res.writeHead(503,{'x-request-id':'fixture-rejected'});res.end(fixtureKey);return;}
  if(delayMs)await new Promise(r=>setTimeout(r,delayMs));if(requestId)res.setHeader('x-request-id',requestId);
  res.setHeader('content-type','application/json');const body=req.url?.endsWith('/responses')?{status:mode==='incomplete'?'incomplete':'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'fixture actual output'}]}]}:{choices:[{finish_reason:mode==='incomplete'?'length':'stop',message:{role:'assistant',content:'fixture actual output'}}]};res.end(JSON.stringify({...body,usage}));
 });await new Promise<void>(r=>provider.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(provider.address() as AddressInfo).port;
 const config={...await readConfig(),workspaceId:'test-ai-call-'+randomUUID(),modelNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config),server=app.getHttpAdapter().getInstance();
 const api=(method:'GET'|'POST'|'PUT',url:string,payload?:object)=>server.inject({method,url:'/api/ai'+url,payload,headers:{authorization:'Bearer '+config.apiToken}});
 const draft={description:'fixture only',mode:'internal',protocol:'openai-completions',modelId:'fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:5000,retries:1,allowBackup:false,backup:null};
 const wait=async(id:string)=>{for(let i=0;i<100;i++){const response=await api('GET','/model-calls/'+id);assert.equal(response.statusCode,200,response.body);const value=response.json();if(!['queued','running'].includes(value.status))return value;await new Promise(r=>setTimeout(r,20));}throw Error('call did not settle');};
 try{
  await shared.prepare();let state=(await shared.load()).state;
  state=(await shared.command({revision:state.revision,action:'credential-save',payload:{id:'fixture',name:'临时 fixture',subjectIds:[config.operatorId],resourceIds:['ai'],secret:fixtureKey}})).state;
  const created=await api('POST','/resources',{key:'fixture',kind:'model',name:'Fixture only',config:draft});assert.equal(created.statusCode,200,created.body);const resource=created.json();
  const payload={idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}};
  const started=await api('POST','/resources/'+resource.id+'/check',payload);assert.equal(started.statusCode,200,started.body);
  const call=await wait(started.json().id);assert.equal(call.status,'succeeded');assert.equal(call.output,'fixture actual output');assert.equal(call.attempts.length,1);assert.equal(call.attempts[0].credentialVersion,1);assert.deepEqual(call.snapshot.config,draft);assert.equal(received,1);
  assert.equal((await api('POST','/resources/'+resource.id+'/check',payload)).json().id,call.id);assert.equal(received,1);
  assert.equal((await api('POST','/resources/'+resource.id+'/check',{...payload,selection:{kind:'draft',revision:1}})).statusCode,409);
  mode='wait';const pending=(await api('POST','/resources/'+resource.id+'/check',{...payload,idempotencyKey:randomUUID()})).json();
  while(!release)await new Promise(r=>setTimeout(r,10));
  const cancelled=await api('POST','/model-calls/'+pending.id.toUpperCase()+'/cancel',{});assert.equal(cancelled.statusCode,200);assert.equal(cancelled.json().status,'cancelled');for(let i=0;i<50&&!aborted;i++)await new Promise(r=>setTimeout(r,10));assert.equal(aborted,true,'uppercase UUID cancellation aborts the actual held HTTP socket');release();assert.equal((await wait(pending.id)).status,'cancelled');
  const cancelledAttempt=cancelled.json().attempts[0];assert.equal(cancelledAttempt.state,'cancelled');assert.equal(cancelledAttempt.usage,null);assert.equal(cancelledAttempt.requestId,null);assert.ok(Date.parse(cancelledAttempt.finishedAt)>=Date.parse(cancelledAttempt.startedAt));
  mode='retry';const retry=(await api('POST','/resources/'+resource.id+'/check',{...payload,idempotencyKey:randomUUID()})).json();const failed=await wait(retry.id);assert.equal(failed.status,'failed');assert.equal(failed.attempts.length,2);assert.equal(failed.errorCode,'PROVIDER_UNAVAILABLE');
  assert.equal(JSON.stringify(failed).includes(fixtureKey),false);assert.deepEqual(await wait(pending.id),cancelled.json(),'cancelled record remains byte-for-byte stable after the worker settles');
  await t.test('every rejected attempt retains its safe provider request ID and unknown usage',()=>{
   for(const attempt of failed.attempts){assert.equal(attempt.requestId,'fixture-rejected');assert.equal(attempt.usage,null);assert.ok(Date.parse(attempt.finishedAt)>=Date.parse(attempt.startedAt));assert.deepEqual(attempt.snapshot.selection,{kind:'draft',revision:0});assert.equal(attempt.snapshot.resourceId,resource.id);assert.equal(attempt.snapshot.config.protocol,'openai-completions');}
  });
  const list=await api('GET','/resources/'+resource.id+'/calls');assert.equal(list.statusCode,200);assert.equal(list.json().calls.length,3);
  const fresh=await createApp(config);try{const read=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/model-calls/'+call.id,headers:{authorization:'Bearer '+config.apiToken}});assert.deepEqual(read.json(),call);}finally{await fresh.close();}
  const create=async(patch:Record<string,unknown>={})=>{const result=await api('POST','/resources',{key:'f'+randomUUID().replaceAll('-',''),kind:'model',name:'Fixture only',config:{...draft,...patch}});assert.equal(result.statusCode,200,result.body);return result.json();};
  const start=async(id:string,selection:object={kind:'draft',revision:0})=>{const result=await api('POST','/resources/'+id+'/check',{idempotencyKey:randomUUID(),selection});assert.equal(result.statusCode,200,result.body);return wait(result.json().id);};
  await t.test('flushed safe response header survives cross-instance concurrent uppercase cancellation before any late body',async()=>{
   const remote=await createApp(config),remoteServer=remote.getHttpAdapter().getInstance();
   try{for(const header of ['fixture-held-request',fixtureKey]){
    mode='header-wait';requestId=header;release=undefined as (()=>void)|undefined;aborted=false;const target=await create({retries:0}),input={idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}},count=received;
    const pending=(await api('POST','/resources/'+target.id+'/check',input)).json();
    for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,10));assert.ok(release,'fixture flushed response headers and held its body');await new Promise(r=>setTimeout(r,100));
    assert.equal((await api('POST','/model-calls/'+pending.id+'/cancel',{requestId:'browser-injected'})).statusCode,422,'browser cannot supply trusted response metadata');
    const remoteCancellation=remoteServer.inject({method:'POST',url:'/api/ai/model-calls/'+pending.id.toUpperCase()+'/cancel',payload:{},headers:{authorization:'Bearer '+config.apiToken}}),results=header===fixtureKey?await Promise.all([remoteCancellation,api('POST','/model-calls/'+pending.id+'/cancel',{})]):[await remoteCancellation];
    for(const response of results)assert.equal(response.statusCode,200,response.body);const cancelled=results[0]!.json();if(results[1])assert.deepEqual(results[1].json(),cancelled);assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.attempts[0].requestId,header===fixtureKey?null:'fixture-held-request');assert.equal(cancelled.attempts[0].usage,null);assert.equal(cancelled.output,null);assert.equal(JSON.stringify(cancelled).includes(fixtureKey),false);
    release();for(let i=0;i<50&&!aborted;i++)await new Promise(r=>setTimeout(r,10));assert.equal(aborted,true,'owner stops the actual held network request');
    const read=await remoteServer.inject({method:'GET',url:'/api/ai/model-calls/'+pending.id,headers:{authorization:'Bearer '+config.apiToken}});assert.deepEqual(read.json(),cancelled,'terminal metadata is byte-stable from another API instance after late body');
    assert.deepEqual((await api('POST','/model-calls/'+pending.id+'/cancel',{})).json(),cancelled);
    assert.deepEqual((await api('POST','/resources/'+target.id+'/check',input)).json(),cancelled);assert.equal(received,count+1,'cancellation, readback and replay cannot send again');
   }}finally{release?.();await remote.close();requestId=undefined;mode='retry';}
  });
  await t.test('missing owner cancellation is bounded unknown and stale owner progress cannot mutate the returned terminal record',async()=>{
   const target=await create(),id=randomUUID(),worker=randomUUID(),snapshot={...call.snapshot,resourceId:target.id},record={...call,id,resourceId:target.id,snapshot,status:'running',finishedAt:null,output:null,leaseUntil:new Date(Date.now()+30000).toISOString(),attempts:[{...call.attempts[0],snapshot,state:'running',finishedAt:null,requestId:'fixture-crashed-owner'}]};
   await admin`insert into metaontoos_ai.model_calls(workspace_id,id,resource_id,actor_id,idempotency_key,fingerprint,worker_id,created_at,record) values(${config.workspaceId},${id},${target.id},${config.operatorId},${randomUUID()},'fixture',${worker},${record.createdAt},${admin.json(record)})`;
   const fenced=new ModelCallRepository(config);try{
    const intent=await fenced.cancel(id);assert.equal(intent.status,'running');assert.ok(intent.cancellationRequestedAt);const input=operationInput(snapshot.config,{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}});
    assert.equal(await fenced.target(id,worker,false,input),null,'durable cancellation intent fences subsequent target selection');assert.equal(await fenced.beginAttempt(id,worker,snapshot,input),null,'final send boundary also fences an intent committed after target selection');
   }finally{await fenced.close();}
   const at=Date.now(),count=received,responses=await Promise.all([api('POST','/model-calls/'+id.toUpperCase()+'/cancel',{}),api('POST','/model-calls/'+id+'/cancel',{})]);const response=responses[0]!;for(const item of responses)assert.equal(item.statusCode,200,item.body);const unknown=response.json();assert.deepEqual(responses[1]!.json(),unknown);assert.equal(unknown.status,'unknown');assert.equal(unknown.errorCode,'CANCELLATION_ACK_UNKNOWN');assert.equal(unknown.attempts[0].requestId,'fixture-crashed-owner');assert.equal(unknown.attempts[0].usage,null);assert.ok(Date.now()-at<5000,'missing owner cannot leave the cancellation HTTP request waiting indefinitely');
   const stale=new ModelCallRepository(config);try{await stale.observeRequestId(id,worker,1,'fixture-late-owner');await stale.finish(id,worker,'succeeded',null,{text:'late output',requestId:'fixture-late-owner',usage:{inputTokens:99,outputTokens:99}});}finally{await stale.close();}
   assert.deepEqual(await wait(id),unknown);assert.deepEqual((await api('POST','/model-calls/'+id+'/cancel',{})).json(),unknown);assert.equal(received,count);
  });
  await t.test('actual usage, bounded request ID and delayed protocol latency survive new API instances and repeated authorized reads',async()=>{
   const count=received;mode='ok';delayMs=60;let latest:any;
   try{for(const protocol of ['openai-completions','openai-responses']){
    const target=await create({protocol,modelId:protocol+'-metadata',retries:0});
    const published=await api('POST','/resources/'+target.id+'/publish',{revision:0});assert.equal(published.statusCode,200);
    const saved=await api('PUT','/resources/'+target.id,{revision:1,name:'newer draft',config:{...draft,protocol,modelId:'newer-draft-not-adopted',retries:0}});assert.equal(saved.statusCode,200,saved.body);assert.equal(saved.json().revision,2);
    for(const data of ['complete','partial','invalid','missing','incomplete']){
     usage=data==='complete'||data==='incomplete'?(protocol==='openai-completions'?{prompt_tokens:17,completion_tokens:5}:{input_tokens:17,output_tokens:5}):data==='partial'?(protocol==='openai-completions'?{prompt_tokens:17}:{input_tokens:17}):data==='invalid'?(protocol==='openai-completions'?{prompt_tokens:-1,completion_tokens:5}:{input_tokens:17,output_tokens:0.5}):undefined;
     mode=data==='incomplete'?'incomplete':'ok';requestId=data==='invalid'?fixtureKey:'fixture-actual-request';latest=await start(target.id,{kind:'version',version:1,revision:2});
     assert.equal(latest.status,data==='incomplete'?'failed':'succeeded');assert.equal(latest.attempts.length,1);const attempt=latest.attempts[0];
     assert.deepEqual(attempt.usage,['complete','incomplete'].includes(data)?{inputTokens:17,outputTokens:5}:null);assert.equal(attempt.requestId,data==='invalid'?null:'fixture-actual-request');
     assert.deepEqual(attempt.snapshot.selection,{kind:'version',version:1,revision:2});assert.equal(attempt.snapshot.resourceId,target.id);assert.equal(attempt.snapshot.config.protocol,protocol);assert.equal(attempt.snapshot.config.modelId,protocol+'-metadata');assert.equal(attempt.credentialVersion,1);
     const elapsed=Date.parse(attempt.finishedAt)-Date.parse(attempt.startedAt);assert.ok(elapsed>=50&&elapsed<5000,'observed attempt includes controlled real HTTP response delay');assert.equal(JSON.stringify(latest).includes(fixtureKey),false);
     assert.deepEqual(requests.at(-1),{model:protocol+'-metadata',path:'/v1/'+(protocol==='openai-completions'?'chat/completions':'responses')});
    }
   }
   const fresh=await createApp({...config,sharedReadOnly:true});try{for(let i=0;i<3;i++){const response=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/model-calls/'+latest.id,headers:{authorization:'Bearer '+config.apiToken}});assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json(),latest);}}finally{await fresh.close();}
   assert.equal(received,count+10,'readback never invokes a provider');
   }finally{usage=undefined;requestId=undefined;delayMs=0;mode='retry';}
  });
  await t.test('legacy durable missing metadata stays absent and readable without replay or invented counters',async()=>{
   const target=await create(),id=randomUUID(),snapshot={...call.snapshot,resourceId:target.id},record={...call,id,resourceId:target.id,snapshot,attempts:[{number:1,snapshot,state:'succeeded',errorCode:null}]};
   await admin`insert into metaontoos_ai.model_calls(workspace_id,id,resource_id,actor_id,idempotency_key,fingerprint,worker_id,created_at,record) values(${config.workspaceId},${id},${target.id},${config.operatorId},${randomUUID()},'fixture',${randomUUID()},${record.createdAt},${admin.json(record)})`;
   const count=received,fresh=await createApp({...config,sharedReadOnly:true});try{const response=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/model-calls/'+id,headers:{authorization:'Bearer '+config.apiToken}});assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json(),record);}finally{await fresh.close();}assert.equal(received,count);
  });
  await t.test('current disable during network wait commits and prevents the retry',async()=>{
   mode='retry';const target=await create(),count=received;beforeReply=async()=>{assert.equal((await api('POST','/resources/'+target.id+'/status',{revision:0,status:'disabled'})).statusCode,200);};
   const result=await start(target.id);assert.equal(hookError,undefined);assert.equal(result.errorCode,'RESOURCE_DISABLED');assert.equal(result.attempts.length,1);assert.equal(received,count+1);
  });
  await t.test('credential rotation changes the exact vault version on the next attempt',async()=>{
   mode='retry';const target=await create();beforeReply=async()=>{const next='rotated-fixture-'+randomUUID();state=(await shared.command({revision:state.revision,action:'credential-rotate',payload:{id:'fixture',secret:next}})).state;fixtureKey=next;};
   const result=await start(target.id);assert.equal(hookError,undefined);assert.deepEqual(result.attempts.map((a:{credentialVersion:number})=>a.credentialVersion),[1,2]);
  });
  await t.test('explicit published backup is pinned, re-preflighted and limited to one hop',async()=>{
   mode='backup';usage={input_tokens:9,output_tokens:3};requestId='fixture-backup-result';const backup=await create({retries:0,protocol:'openai-responses',modelId:'backup-model'}),published=await api('POST','/resources/'+backup.id+'/publish',{revision:0});assert.equal(published.statusCode,200);
   const primary=await create({modelId:'primary-model',retries:1,allowBackup:true,backup:{resourceId:backup.id,version:1}}),result=await start(primary.id);
   assert.equal(result.status,'succeeded');assert.equal(result.attempts.length,3);
   assert.deepEqual(result.attempts.map((a:any)=>({id:a.snapshot.resourceId,selection:a.snapshot.selection,model:a.snapshot.config.modelId,protocol:a.snapshot.config.protocol,credentialVersion:a.credentialVersion,requestId:a.requestId,usage:a.usage})),[
    {id:primary.id,selection:{kind:'draft',revision:0},model:'primary-model',protocol:'openai-completions',credentialVersion:2,requestId:'fixture-rejected',usage:null},
    {id:primary.id,selection:{kind:'draft',revision:0},model:'primary-model',protocol:'openai-completions',credentialVersion:2,requestId:'fixture-rejected',usage:null},
    {id:backup.id,selection:{kind:'version',version:1,revision:1},model:'backup-model',protocol:'openai-responses',credentialVersion:2,requestId:'fixture-backup-result',usage:{inputTokens:9,outputTokens:3}}
   ]);
   usage=undefined;requestId=undefined;
   const incompatible=await create({contextLimit:256,maxOutputTokens:250});assert.equal((await api('POST','/resources/'+incompatible.id+'/publish',{revision:0})).statusCode,200);
   const bad=await create({allowBackup:true,backup:{resourceId:incompatible.id,version:1}}),count=received;
   const rejected=await api('POST','/resources/'+bad.id+'/check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}});assert.equal(rejected.statusCode,422);assert.equal(received,count);
   const self=await create();assert.equal((await api('PUT','/resources/'+self.id,{revision:0,name:'self',config:{...draft,allowBackup:true,backup:{resourceId:self.id,version:1}}})).statusCode,200);
   const cycle=await api('POST','/resources/'+self.id+'/check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:1}});assert.equal(cycle.json().code,'MODEL_BACKUP_CYCLE');assert.equal(received,count);
   const alias=await create();assert.equal((await api('POST','/resources/'+alias.id+'/publish',{revision:0})).statusCode,200);assert.equal((await api('PUT','/resources/'+alias.id,{revision:1,name:'self alias',config:{...draft,allowBackup:true,backup:{resourceId:alias.id.toUpperCase(),version:1}}})).statusCode,200);
   const aliasCycle=await api('POST','/resources/'+alias.id+'/check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:2}});assert.equal(aliasCycle.json().code,'MODEL_BACKUP_CYCLE');
  });
  await t.test('unapproved origin and invalid task or caller overrides do not send requests',async()=>{
   const unapproved=await create({mode:'external',endpoint:'https://attacker.example'}),count=received;const blocked=await start(unapproved.id);assert.equal(blocked.errorCode,'MODEL_ORIGIN_NOT_APPROVED');assert.equal(blocked.attempts.length,0);
   const target=await create();const input={idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0},taskType:'analysis',requiredCapabilities:['text'],context:{system:'',messages:[{role:'user',content:'test'}],tools:[]}};
   const rejection=await api('POST','/resources/'+target.id+'/calls',input);assert.equal(rejection.statusCode,422);assert.equal(rejection.json().code,'MODEL_REQUIREMENTS_UNMET');
   assert.equal((await api('POST','/resources/'+target.id+'/check',{...payload,endpoint:origin})).statusCode,422);assert.equal(received,count);
  });
  await t.test('read only and another workspace cannot execute or read another workspace call',async()=>{
   const readonly=await createApp({...config,sharedReadOnly:true}),other=await createApp({...config,workspaceId:'test-ai-call-foreign-'+randomUUID()});
   try{const ro=readonly.getHttpAdapter().getInstance(),foreign=other.getHttpAdapter().getInstance();assert.equal((await ro.inject({method:'POST',url:'/api/ai/resources/'+resource.id+'/check',payload:{...payload,idempotencyKey:randomUUID()},headers:{authorization:'Bearer '+config.apiToken}})).statusCode,403);assert.equal((await ro.inject({method:'GET',url:'/api/ai/model-calls/'+call.id,headers:{authorization:'Bearer '+config.apiToken}})).statusCode,200);assert.equal((await foreign.inject({method:'GET',url:'/api/ai/model-calls/'+call.id,headers:{authorization:'Bearer '+config.apiToken}})).statusCode,403);}finally{await Promise.all([readonly.close(),other.close()]);}
  });
  await t.test('expired durable lease becomes unknown on read and never replays',async()=>{
   const id=randomUUID(),record={...call,id,status:'running',stateVersion:0,finishedAt:null,output:null,leaseUntil:'2000-01-01T00:00:00.000Z',attempts:[{...call.attempts[0],state:'running',finishedAt:null}]};
   await admin`insert into metaontoos_ai.model_calls(workspace_id,id,resource_id,actor_id,idempotency_key,fingerprint,worker_id,created_at,record) values(${config.workspaceId},${id},${resource.id},${config.operatorId},${randomUUID()},'fixture',${randomUUID()},${record.createdAt},${admin.json(record)})`;
   const count=received,unknown=await wait(id);assert.equal(unknown.status,'unknown');assert.equal(unknown.errorCode,'WORKER_INTERRUPTED_UNKNOWN');assert.equal(unknown.attempts[0].state,'unknown');assert.equal(unknown.attempts[0].errorCode,'WORKER_INTERRUPTED_UNKNOWN');assert.equal(unknown.attempts[0].usage,null);assert.equal((await wait(id)).stateVersion,unknown.stateVersion);assert.equal(received,count);
  });
  await t.test('published shared write-authority revocation blocks the following attempt for the actual actor',async()=>{
   const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
   const grants=(actions:string[])=>[{resourceId:'ai',actions,effect:'allow',recordScope:'all',hiddenFields:[]}];
   await command('role-save',{id:'call-writer',name:'Call writer',grants:grants(['read','write'])});await command('role-publish',{id:'call-writer'});await command('member-save',{id:'call-writer',name:'Call writer',kind:'human',email:'',roleIds:['call-writer']});await command('credential-save',{id:'fixture',name:'临时 fixture',subjectIds:[config.operatorId,'call-writer'],resourceIds:['ai']});
   const actorApp=await createApp({...config,principalId:'call-writer',sessionCreatedAt:new Date().toISOString()});
   try{const target=await create(),count=received;mode='retry';beforeReply=async()=>{await command('role-save',{id:'call-writer',name:'Call writer',grants:grants(['read'])});await command('role-publish',{id:'call-writer'});};
    const response=await actorApp.getHttpAdapter().getInstance().inject({method:'POST',url:'/api/ai/resources/'+target.id+'/check',payload:{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}},headers:{authorization:'Bearer '+config.apiToken}});assert.equal(response.statusCode,200,response.body);const result=await wait(response.json().id);assert.equal(hookError,undefined);assert.equal(result.errorCode,'FORBIDDEN');assert.equal(result.actorId,'call-writer');assert.equal(received,count+1);
    const readOnly=await actorApp.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/model-calls/'+result.id,headers:{authorization:'Bearer '+config.apiToken}});assert.equal(readOnly.statusCode,200,readOnly.body);assert.deepEqual(readOnly.json(),result);assert.equal(result.attempts[0].requestId,'fixture-rejected');
   }finally{await actorApp.close();}
  });
  await t.test('durable history pages remain bounded and cursor is bound to resource',async()=>{
   let newestId='';for(let index=0;index<22;index++){const id=randomUUID(),record={...call,id,createdAt:new Date(Date.now()+index*1000).toISOString()};newestId=id;await admin`insert into metaontoos_ai.model_calls(workspace_id,id,resource_id,actor_id,idempotency_key,fingerprint,worker_id,created_at,record) values(${config.workspaceId},${id},${resource.id},${config.operatorId},${randomUUID()},'fixture',${randomUUID()},${record.createdAt},${admin.json(record)})`;}
   const first=(await api('GET','/resources/'+resource.id+'/calls')).json();assert.equal(first.calls.length,20);assert.equal(first.calls[0].id,newestId,'first page starts with newest call, including beyond 20 records');assert.ok(first.nextCursor);const second=(await api('GET','/resources/'+resource.id+'/calls?cursor='+first.nextCursor)).json();assert.equal(second.calls.length,6);assert.equal(second.nextCursor,null);assert.equal(new Set([...first.calls,...second.calls].map((c:{id:string})=>c.id)).size,26);
   const other=await create();assert.equal((await api('GET','/resources/'+other.id+'/calls?cursor='+first.nextCursor)).json().code,'INVALID_CURSOR');
  });
  await t.test('credential revocation while provider waits prevents any following request',async()=>{
   mode='retry';const target=await create(),count=received;beforeReply=async()=>{state=(await shared.command({revision:state.revision,action:'credential-revoke',payload:{id:'fixture'}})).state;};
   const result=await start(target.id);assert.equal(hookError,undefined);assert.equal(result.errorCode,'CREDENTIAL_UNAVAILABLE');assert.equal(result.attempts.length,1);assert.equal(received,count+1);
   assert.equal((await api('POST','/resources/'+target.id+'/check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}})).statusCode,403);assert.equal(received,count+1);
  });
 }finally{
  release?.();provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));await Promise.all([app.close(),shared.close()]);
  try{await admin.begin(async tx=>{
   const exists=await tx`select to_regclass('metaontoos_ai.model_calls') as name`;if(exists[0]?.name)await tx`delete from metaontoos_ai.model_calls where workspace_id=${config.workspaceId}`;
   await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
  });}finally{await admin.end();}
 }
});
