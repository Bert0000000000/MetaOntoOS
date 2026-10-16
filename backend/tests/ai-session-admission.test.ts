import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {IdentityService} from '../src/identity/service.ts';
import {providerFixture} from './identity-provider-fixture.ts';

test('model admission checks the bound current platform session without provider network or a retained shared lock',{timeout:10000},async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const provider=await providerFixture(),base=await readConfig(),workspaceId='test-ai-session-'+randomUUID(),token=randomBytes(32).toString('base64url');
 const config={...base,workspaceId,vaultKey:randomBytes(32).toString('base64url'),auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'fixture@example.test',bootstrapTokenHash:createHash('sha256').update(token).digest('hex')}};
 const shared=new SharedRepository(config),identity=new IdentityService(config),admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const denied=(e:unknown)=>!!e&&typeof e==='object'&&'code' in e&&e.code==='UNAUTHORIZED';
 try{
  await shared.prepare();const initial=await identity.initialize({email:'fixture@example.test',password:'Fixture-Password-392!',bootstrapToken:token}),administrator=await identity.resolve(initial.cookie.split(';')[0]!);
  let {state}=await shared.load();state=(await shared.command({revision:state.revision,action:'member-save',payload:{id:'caller',name:'Fixture caller',kind:'human',email:'caller@example.test',roleIds:[]}})).state;
  await identity.createAccount(administrator,{principalId:'caller',email:'caller@example.test',password:'Fixture-Password-392!'});
  const login=await identity.login({email:'caller@example.test',password:'Fixture-Password-392!'}),cookie=login.cookie.split(';')[0]!,actor=await identity.resolve(cookie);
  const requests=provider.userRequests;provider.flags({holdUser:true});
  await identity.assertCurrentSession(cookie,actor);
  assert.equal(provider.userRequests,requests,'admission cannot verify or refresh over the network');
  await assert.rejects(identity.assertCurrentSession(undefined,actor),denied);
  await assert.rejects(identity.assertCurrentSession(cookie,{...actor,id:randomUUID()}),denied);
  await assert.rejects(identity.assertCurrentSession(cookie,{...actor,principalId:'someone-else'}),denied);
  await assert.rejects(identity.assertCurrentSession(cookie,{...actor,email:'someone@example.test'}),denied);
  await assert.rejects(identity.assertCurrentSession(cookie,{...actor,expiresAt:new Date(0).toISOString()}),denied);
  await assert.rejects(identity.assertCurrentSession(cookie,{...actor,createdAt:new Date(0).toISOString()}),denied);
  await admin`update metaontoos_identity.sessions set provider_expires_at=now()-interval '1 second' where workspace_id=${workspaceId}`;
  await assert.rejects(identity.assertCurrentSession(cookie,actor),denied);
  await admin`update metaontoos_identity.sessions set provider_expires_at=now()+interval '1 hour' where workspace_id=${workspaceId}`;
  const aged=new Date(Date.now()-7200000).toISOString();await admin`update metaontoos_identity.sessions set created_at=${aged},expires_at=now()-interval '1 second' where workspace_id=${workspaceId} and account_id=${actor.id}`;
  await assert.rejects(identity.assertCurrentSession(cookie,{...actor,createdAt:aged}),denied);
  await admin`update metaontoos_identity.sessions set created_at=${actor.createdAt},expires_at=${actor.expiresAt} where workspace_id=${workspaceId} and account_id=${actor.id}`;
  await shared.command({revision:state.revision,action:'member-status',payload:{id:'caller',status:'disabled'}});
  await assert.rejects(identity.assertCurrentSession(cookie,actor),(e:unknown)=>!!e&&typeof e==='object'&&'status' in e&&e.status===403);
  await identity.logout(cookie); // Local revocation commits even while the user-lookup endpoint is held.
  await assert.rejects(identity.assertCurrentSession(cookie,actor),denied);
  assert.equal(provider.userRequests,requests);
 }finally{
  provider.flags({holdUser:false});await Promise.all([identity.close(),shared.close(),provider.close()]);
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_identity.sessions where workspace_id=${workspaceId}`;await tx`delete from metaontoos_identity.accounts where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;});}finally{await admin.end();}
 }
});

test('logout between outer model admission and the final transaction prevents new calls and attempts, but admitted in-flight work can finish',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const {createServer}=await import('node:http');const {AiRepository}=await import('../src/ai/repository.ts');const {ModelCallRepository}=await import('../src/ai/model-call-repository.ts');const {ModelCallRuntime,ModelCallService}=await import('../src/ai/model-call-service.ts');
 let sends=0,releaseProvider=()=>{};const outbound=createServer(async(req,res)=>{for await(const _ of req){}sends++;await new Promise<void>(r=>{releaseProvider=r;});res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'admitted result'}}]}));});
 await new Promise<void>(r=>outbound.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(outbound.address() as {port:number}).port;
 const provider=await providerFixture(),base=await readConfig(),workspaceId='test-ai-atomic-session-'+randomUUID(),token=randomBytes(32).toString('base64url');
 const config={...base,workspaceId,vaultKey:randomBytes(32).toString('base64url'),modelNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]},auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'fixture@example.test',bootstrapTokenHash:createHash('sha256').update(token).digest('hex')}};
 const shared=new SharedRepository(config),identity=new IdentityService(config),models=new AiRepository(config),calls=new ModelCallRepository(config),admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const password='Fixture-Password-392!',denied=(e:any)=>e.code==='UNAUTHORIZED';
 try{
  await shared.prepare();const bootstrap=await identity.initialize({email:config.auth.bootstrapEmail,password,bootstrapToken:token}),bootstrapActor=await identity.resolve(bootstrap.cookie.split(';')[0]!);let state=(await shared.load()).state;
  await shared.command({revision:state.revision,action:'credential-save',payload:{id:'fixture',name:'Fixture',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-fixture-key'}});
  const model=await models.forActor(bootstrapActor).create({key:'atomic',name:'Atomic',kind:'model',config:{description:'',mode:'internal',protocol:'openai-completions',modelId:'fixture',endpoint:origin+'/v1',credentialRef:'fixture',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{},taskTypes:['conversation'],timeoutMs:5000,retries:0,allowBackup:false,backup:null}});
  for(const barrierAt of [1,3])await t.test('logout commits after outer admission '+barrierAt+' before durable boundary',async()=>{
   const cookie=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0]!,actor=await identity.resolve(cookie),runtime=new ModelCallRuntime();let admissions=0,release=()=>{},entered=()=>{};
   const barrier=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{entered=r;});
   const service=new ModelCallService(calls.forActor(actor),runtime,config.modelNetwork,async()=>{await identity.assertCurrentSession(cookie,actor);if(++admissions===barrierAt){entered();await barrier;}});
   const before=(await admin`select id from metaontoos_ai.model_calls where workspace_id=${workspaceId}`).length,count=sends;
   const pending=service.start(model.id,'check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}});const settled=pending.then(value=>({value}),error=>({error}));
   try{await Promise.race([ready,settled.then(result=>{if('error' in result)throw result.error;})]);await identity.logout(cookie);release();const result=await settled;
    if(barrierAt===1){assert.ok('error' in result);if('error' in result)assert.ok(denied(result.error));assert.equal((await admin`select id from metaontoos_ai.model_calls where workspace_id=${workspaceId}`).length,before);}
    else{assert.ok('value' in result);await Promise.all([...runtime.runs.values()].map(r=>r.promise));const [row]=await admin`select record from metaontoos_ai.model_calls where workspace_id=${workspaceId} and id=${(result as any).value.id}`;assert.equal(row!.record.attempts.length,0);assert.equal(row!.record.errorCode,'UNAUTHORIZED');}
    assert.equal(sends,count,'no provider send after committed logout at the pre-transaction barrier');
   }finally{release();releaseProvider();await runtime.close();}
  });
  await t.test('provider expiry while a final transaction waits rolls back its attempted admission',async()=>{
   const cookie=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0]!,actor=await identity.resolve(cookie),bound=calls.forActor(actor),worker=randomUUID();
   const created=await bound.createCall(model.id,'check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}},worker),expiry=Date.now()+500;
   await admin`update metaontoos_identity.sessions set provider_expires_at=${new Date(expiry).toISOString()} where workspace_id=${workspaceId} and id=${actor.sessionId!}`;
   const original=(bound as any).model;let waited=false;
   t.mock.method(bound as any,'model',async function(this:any,...args:any[]){if(!waited){waited=true;await new Promise(r=>setTimeout(r,Math.max(0,expiry-Date.now()+30)));}return original.apply(this,args);});
   await assert.rejects(bound.beginAttempt(created.record.id,worker,created.record.snapshot,created.operation!),denied);
   const [row]=await admin`select record from metaontoos_ai.model_calls where workspace_id=${workspaceId} and id=${created.record.id}`;assert.equal(row!.record.attempts.length,0);assert.equal(row!.record.status,'queued');
  });
  await t.test('logout after committed attempt preserves the admitted in-flight completion',async()=>{
   const cookie=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0]!,actor=await identity.resolve(cookie),runtime=new ModelCallRuntime(),service=new ModelCallService(calls.forActor(actor),runtime,config.modelNetwork,()=>identity.assertCurrentSession(cookie,actor));const count=sends;
   try{const call=await service.start(model.id,'check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}});for(let i=0;i<200&&sends===count;i++)await new Promise(r=>setTimeout(r,10));assert.equal(sends,count+1);await identity.logout(cookie);releaseProvider();await Promise.all([...runtime.runs.values()].map(r=>r.promise));const [row]=await admin`select record from metaontoos_ai.model_calls where workspace_id=${workspaceId} and id=${call.id}`;assert.equal(row!.record.status,'succeeded');assert.equal(row!.record.attempts.length,1);assert.equal(sends,count+1);await assert.rejects(service.start(model.id,'check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0}}),denied);
   }finally{releaseProvider();await runtime.close();}
  });
 }finally{releaseProvider();outbound.closeAllConnections();await new Promise<void>(r=>outbound.close(()=>r()));await Promise.all([identity.close(),models.close(),calls.close(),shared.close(),provider.close()]);try{await admin.begin(async tx=>{for(const table of ['metaontoos_ai.model_calls','metaontoos_ai.versions','metaontoos_ai.changes','metaontoos_ai.resources','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;});}finally{await admin.end();}}
});
