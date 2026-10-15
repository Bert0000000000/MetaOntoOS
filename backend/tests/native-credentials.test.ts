import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {createServer,request as httpRequest} from 'node:http';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {isDeepStrictEqual} from 'node:util';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {IdentityService} from '../src/identity/service.ts';
import {providerFixture} from './identity-provider-fixture.ts';

const endpoint='/api/internal/personal-runtime/credentials';
// A real HTTP boundary holds the first provider verification while the remaining
// injected requests enter Nest. It never replaces IdentityService or its SQL.
async function controlledProvider(){
 const provider=await providerFixture();let verifies=0,held:{entered:()=>void;released:Promise<void>}|undefined;
 const proxy=createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/auth/v1/user'){
   verifies++;const gate=held;held=undefined;if(gate){gate.entered();await gate.released;}
  }
  const upstream=httpRequest(new URL(req.url!,provider.url),{method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode!,response.headers);response.pipe(res);});
  upstream.on('error',()=>{res.writeHead(503);res.end();});req.pipe(upstream);
 });
 await new Promise<void>(resolve=>proxy.listen(0,'127.0.0.1',resolve));
 return {url:`http://127.0.0.1:${(proxy.address() as {port:number}).port}`,flags:provider.flags,count:()=>verifies,
  hold:()=>{let entered!:()=>void,release!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;}),released=new Promise<void>(resolve=>{release=resolve;});held={entered,released};return {started,release};},
  close:async()=>{await new Promise<void>((resolve,reject)=>proxy.close(error=>error?reject(error):resolve()));await provider.close();}};
}

test('session and native credential reads share only in-flight cookie verification and recheck live revocation',async()=>{
 const base=await readConfig(),database=new URL(base.databaseUrl).pathname;
 assert.ok(process.env.CI==='true'||process.env.NODE_ENV==='test'&&database==='/'+process.env.METAONTOOS_TEST_DATABASE_NAME&&/^\/metaontoos_personal_ai_[a-f0-9]{10}$/.test(database),'Dedicated acceptance database required');
 const saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));assert.equal(new URL(saved.databaseUrl).pathname,database);
 const admin=postgres(saved.databaseUrl,{max:2,onnotice:()=>{}}),provider=await controlledProvider(),bootstrapToken=randomUUID(),password='Native-Burst-Fixture-729!';
 const config={...base,workspaceId:'native-burst-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 const app=await createApp(config),server=app.getHttpAdapter().getInstance();let held:ReturnType<typeof provider.hold>|undefined;
 const call=(cookie:string|undefined,payload:Record<string,unknown>,match?:string,url=endpoint)=>server.inject({method:'POST',url,payload,headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,...(cookie?{cookie}:{}),...(match?{'x-metaontoos-account-match':match}:{})}});
 const session=(cookie:string|undefined)=>server.inject({method:'GET',url:'/api/auth/session',headers:{authorization:'Bearer '+config.apiToken,...(cookie?{cookie}:{})}});
 try{
  const initial=await call(undefined,{email:config.auth.bootstrapEmail,password,bootstrapToken},undefined,'/api/auth/initialize');assert.equal(initial.statusCode,200);
  const cookie=String(initial.headers['set-cookie']).split(';')[0]!,id=initial.json().user.id as string,input={operation:'describe',key:'BURST_API_KEY'};
  const burst=async(status:number,sessionFirst=false)=>{
   const read=(index:number)=>{const canonical=index%2?cookie:`unrelated=fixture; ${cookie}; another=fixture`;return (index%2===0)===sessionFirst?session(canonical):call(canonical,input,id);};
   const before=provider.count();held=provider.hold();const first=read(0);await held.started;
   const rest=Array.from({length:7},(_,i)=>read(i+1));
   // inject schedules its request dispatch on nextTick; a check-phase barrier
   // lets every sibling enter the guard before releasing the HTTP provider.
   await nextTurn();held.release();held=undefined;const responses=await Promise.all([first,...rest]);
   assert.deepEqual(responses.map(r=>r.statusCode),Array(8).fill(status));
   assert.equal(provider.count()-before,1,'One mixed session/native cookie burst must issue exactly one external verification');
   if(status===200)for(const [index,response] of responses.entries()){if((index%2===0)===sessionFirst)assert.equal(response.json().user.id,id);else assert.deepEqual(response.json(),{configured:false,writable:true});}
  };
  await burst(200);await burst(200,true);
  let before=provider.count();assert.equal((await call(cookie,input,id)).statusCode,200);assert.equal(provider.count()-before,1,'Completed verification must never admit the next request from a cache');
  before=provider.count();assert.equal((await session(cookie)).statusCode,200);assert.equal(provider.count()-before,1,'Completed session read must verify again without cached admission');
  provider.flags({rejectUser:true});await burst(401);provider.flags({rejectUser:false});
  before=provider.count();assert.equal((await call(cookie,input,id)).statusCode,200);assert.equal(provider.count()-before,1,'Rejected in-flight verification must be evicted so a new request can recover');
  provider.flags({userUnavailable:true});await burst(503);provider.flags({userUnavailable:false});
  before=provider.count();assert.equal((await call(cookie,input,id)).statusCode,200);assert.equal(provider.count()-before,1,'Provider outage must not leave a rejected admission cached');
  const secondLogin=await call(undefined,{email:config.auth.bootstrapEmail,password},undefined,'/api/auth/login');assert.equal(secondLogin.statusCode,200);
  const otherCookie=String(secondLogin.headers['set-cookie']).split(';')[0]!;assert.notEqual(otherCookie,cookie);
  before=provider.count();
  held=provider.hold();const pending=call(cookie,input,id);await held.started;
  const independent=session(otherCookie);
  for(const invalid of [undefined,`${cookie}; ${cookie}`,cookie.replace('metaontoos_session=','metaontoos_session=bad')]){
   assert.equal((await call(invalid,input,id)).statusCode,401,'Malformed or missing cookies must not join a valid native verification');
   assert.equal((await session(invalid)).statusCode,401,'Malformed or missing cookies must not join a valid session verification');
  }
  const mismatch=call(cookie,input,randomUUID());await nextTurn();held.release();held=undefined;
  assert.equal((await pending).statusCode,200);assert.equal((await mismatch).statusCode,403);assert.equal((await mismatch).json().code,'ACCOUNT_MISMATCH');
  assert.equal((await independent).statusCode,200);assert.equal(provider.count()-before,2,'Distinct valid session cookies must have independent verification');
  assert.equal((await call(otherCookie,{},undefined,'/api/auth/logout')).statusCode,200);
  assert.equal((await session(otherCookie)).statusCode,401,'A completed session read followed by logout must not admit a later read');
  // Queue a real workspace mutation before releasing the shared guard resolve.
  // Credential transactions then wait behind revocation and must reject the
  // previously verified snapshot rather than using it as current admission.
  held=provider.hold();const revokedFirst=call(cookie,input,id);await held.started;
  const revokedRest=Array.from({length:3},()=>call(cookie,input,id));await nextTurn();
  let mutationPid=0;
  const mutation=admin.begin(async tx=>{mutationPid=(await tx`select pg_backend_pid() as pid`)[0]!.pid;await tx`select id from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;await tx`update metaontoos_identity.sessions set revoked_at=now() where workspace_id=${config.workspaceId} and account_id=${id}`;});
  let queued=false;
  for(let attempt=0;attempt<100;attempt++){if(mutationPid&&(await admin`select 1 from pg_stat_activity where pid=${mutationPid} and cardinality(pg_blocking_pids(pid))>0`).length){queued=true;break;}await new Promise(resolve=>setTimeout(resolve,10));}
  assert.equal(queued,true,'Revocation must already be queued ahead of credential transactions');held.release();held=undefined;await mutation;
  assert.deepEqual((await Promise.all([revokedFirst,...revokedRest])).map(r=>r.statusCode),[401,401,401,401]);
  before=provider.count();assert.equal((await call(cookie,input,id)).statusCode,401);assert.equal(provider.count(),before,'A currently revoked session must fail before external verification');
  assert.equal((await session(cookie)).statusCode,401,'A session read after committed revocation must resolve afresh and reject');
 }finally{
  held?.release();await app.close();await provider.close();
  for(const table of ['metaontoos_personal_ai.native_credentials','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.history','metaontoos_shared.secrets'])await admin`delete from ${admin(table)} where workspace_id=${config.workspaceId}`;
  await admin`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;await admin.end();
 }
});

test('native credential transport requires account service even when private bearer is valid',async()=>{
 const config={...await readConfig(),workspaceId:'native-preview-'+randomUUID(),auth:undefined},app=await createApp(config);
 try{const r=await app.getHttpAdapter().getInstance().inject({method:'POST',url:endpoint,headers:{authorization:'Bearer '+config.apiToken,origin:'http://127.0.0.1:3103'},payload:{operation:'resolve',key:'FIXTURE'}});assert.equal(r.statusCode,503);assert.equal(r.json().code,'IDENTITY_UNAVAILABLE');}finally{await app.close();}
});

test('native credentials isolate owners, enforce live identity and persist encrypted immutable versions in PostgreSQL',async()=>{
 const base=await readConfig(),database=new URL(base.databaseUrl).pathname;
 assert.ok(process.env.CI==='true'||process.env.NODE_ENV==='test'&&database==='/'+process.env.METAONTOOS_TEST_DATABASE_NAME&&/^\/metaontoos_personal_ai_[a-f0-9]{10}$/.test(database),'Dedicated acceptance database required');
 const saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 assert.equal(new URL(saved.databaseUrl).pathname,database);
 const admin=postgres(saved.databaseUrl,{max:2,onnotice:()=>{}}),provider=await providerFixture(),bootstrapToken=randomUUID(),password='Native-Fixture-Password-729!';
 const config={...base,workspaceId:'native-test-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 const app=await createApp(config),server=app.getHttpAdapter().getInstance();let repo:any,identities:IdentityService|undefined;
 const call=(cookie:string|undefined,url:string,payload?:Record<string,unknown>,match?:string,extra:Record<string,string>={})=>server.inject({method:payload===undefined?'GET':'POST',url,payload,headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,...(cookie?{cookie}:{}),...(match?{'x-metaontoos-account-match':match}:{}),...extra}});
 try{
  const initial=await call(undefined,'/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});assert.equal(initial.statusCode,200);const owner=String(initial.headers['set-cookie']).split(';')[0];
  let shared=(await call(owner,'/api/shared/state')).json().state;
  for(const id of ['alice','bob']){const result=await call(owner,'/api/shared/commands',{revision:shared.revision,action:'member-save',payload:{id,name:id,kind:'human',email:id+'@example.test',roleIds:[],delegateId:''}});assert.equal(result.statusCode,200);shared=result.json().state;assert.equal((await call(owner,'/api/auth/accounts',{principalId:id,email:id+'@example.test',password})).statusCode,200);}
  const login=async(id:string)=>{const r=await call(undefined,'/api/auth/login',{email:id+'@example.test',password});assert.equal(r.statusCode,200);return {cookie:String(r.headers['set-cookie']).split(';')[0]!,id:r.json().user.id as string};};
  const a=await login('alice'),b=await login('bob'),input={operation:'resolve',key:'PERSONAL_API_KEY'};
  assert.equal((await call(undefined,endpoint,input,a.id)).statusCode,401);
  assert.equal((await call(a.cookie,endpoint,input,a.id,{authorization:'Bearer wrong'})).statusCode,401);
  assert.equal((await call(a.cookie,endpoint,input)).statusCode,422);
  assert.equal((await call(a.cookie,endpoint,input,'bad,duplicate')).statusCode,422);
  assert.equal((await call(b.cookie,endpoint,input,a.id)).statusCode,403);
  assert.equal((await call(a.cookie,endpoint,input,a.id,{origin:'https://hostile.invalid'})).statusCode,403);
  assert.equal((await call(a.cookie,endpoint+'?account=other',input,a.id)).statusCode,422);
  assert.equal((await call(a.cookie,endpoint,input,a.id,{'x-account-id':b.id})).statusCode,422);
  assert.equal((await call(a.cookie,endpoint,{...input,accountId:b.id},a.id)).statusCode,422);
  assert.equal((await call(a.cookie,endpoint,input,a.id)).json(),null,'Undefined must be explicit JSON null on wire');
  const wire=async(payload:Record<string,unknown>,expected:unknown)=>{
   const response=await call(a.cookie,endpoint,payload,a.id);assert.equal(response.statusCode,200);
   assert.match(String(response.headers['content-type']),/^application\/json(?:;|$)/,'Every native credential result must use JSON transport, including string values');
   let decoded:unknown;try{decoded=response.json();}catch{assert.fail('Native credential response must decode as JSON');}
   assert.ok(isDeepStrictEqual(decoded,expected),'Native credential JSON value must preserve its exact primitive/object/null contract');
  };
  const wireKey='WIRE_API_KEY',wireSecret='private-wire-"\\\n'+randomUUID();
  await wire({operation:'set',key:wireKey,value:wireSecret},null);
  await wire({operation:'resolve',key:wireKey},wireSecret);
  await wire({operation:'describe',key:wireKey},{configured:true,source:'personal-runtime',writable:true});
  await wire({operation:'unset',key:wireKey},null);await wire({operation:'unset',key:wireKey},null);
  await wire({operation:'resolve',key:wireKey},null);await wire({operation:'describe',key:wireKey},{configured:false,writable:true});
  const wireRecordKey='llm-pi-ai/wire-format',wireRecord={kind:'api-key',key:wireSecret};
  await wire({operation:'set-record',key:wireRecordKey,value:wireRecord,expectedVersion:'0'},null);
  await wire({operation:'get-record',key:wireRecordKey},{record:wireRecord,version:'1'});
  await wire({operation:'describe-record',key:wireRecordKey},{configured:true,kind:'api-key',writable:true});
  await wire({operation:'list-records'},[{key:wireRecordKey,kind:'api-key'}]);
  await wire({operation:'delete-record',key:wireRecordKey,expectedVersion:'1'},null);
  await wire({operation:'get-record',key:wireRecordKey},{record:null,version:'2'});await wire({operation:'list-records'},[]);
  const modulePath='../src/personal-ai/native-credentials.ts';const {NativeCredentialRepository}=await import(modulePath);repo=new NativeCredentialRepository(config);identities=new IdentityService(config);
  const actor=await identities.resolve(a.cookie),bob=await identities.resolve(b.cookie),key='PERSONAL_API_KEY';
  const secret='private-native-'+randomUUID();await repo.execute(actor,{operation:'set',key,value:secret});
  assert.equal(await repo.execute(actor,{operation:'resolve',key}),secret);assert.equal(await repo.execute(bob,{operation:'resolve',key}),undefined);
  assert.deepEqual(await repo.execute(actor,{operation:'describe',key}),{configured:true,source:'personal-runtime',writable:true});
  assert.equal((await call(a.cookie,endpoint,{operation:'describe',key},a.id)).body.includes(secret),false);
  await repo.execute(actor,{operation:'set',key,value:'replacement'});assert.equal(await repo.execute(actor,{operation:'resolve',key}),'replacement');
  await repo.execute(actor,{operation:'unset',key});assert.equal(await repo.execute(actor,{operation:'resolve',key}),undefined);
  assert.deepEqual(await repo.execute(actor,{operation:'describe',key}),{configured:false,writable:true});await repo.execute(actor,{operation:'unset',key});
  await repo.execute(actor,{operation:'set',key,value:'recreated'});
  const record={kind:'api-key',key:'record-private',env:{AWS_PROFILE:'fixture'}};await repo.execute(actor,{operation:'set-record',key:'llm-pi-ai/custom',value:record,expectedVersion:'0'});
  assert.deepEqual(await repo.execute(actor,{operation:'get-record',key:'llm-pi-ai/custom'}),{record,version:'1'});assert.deepEqual(await repo.execute(bob,{operation:'get-record',key:'llm-pi-ai/custom'}),{record:null,version:'0'});
  assert.deepEqual(await repo.execute(actor,{operation:'describe-record',key:'llm-pi-ai/custom'}),{configured:true,kind:'api-key',writable:true});assert.deepEqual(await repo.execute(actor,{operation:'list-records'}),[{key:'llm-pi-ai/custom',kind:'api-key'}]);
  const grant={kind:'grant',payload:{token:'grant-private',nested:[null,true,7]}};await repo.execute(actor,{operation:'set-record',key:'llm-pi-ai/grant',value:grant,expectedVersion:'0'});assert.deepEqual(await repo.execute(actor,{operation:'get-record',key:'llm-pi-ai/grant'}),{record:grant,version:'1'});
  await assert.rejects(()=>repo.execute(actor,{operation:'set-record',key:'llm-pi-ai/grant',value:record,expectedVersion:'0'}),(e:any)=>e.code==='CREDENTIAL_CONFLICT');
  const competing=await Promise.allSettled([repo.execute(actor,{operation:'set-record',key:'llm-pi-ai/grant',value:grant,expectedVersion:'1'}),repo.execute(actor,{operation:'set-record',key:'llm-pi-ai/grant',value:grant,expectedVersion:'1'})]);assert.equal(competing.filter(r=>r.status==='fulfilled').length,1);assert.equal(competing.filter(r=>r.status==='rejected'&&r.reason.code==='CREDENTIAL_CONFLICT').length,1);
  await repo.execute(actor,{operation:'delete-record',key:'llm-pi-ai/grant',expectedVersion:'2'});assert.deepEqual(await repo.execute(actor,{operation:'get-record',key:'llm-pi-ai/grant'}),{record:null,version:'3'});
  assert.deepEqual(await repo.execute(actor,{operation:'list-records'}),[{key:'llm-pi-ai/custom',kind:'api-key'}]);
  const restarted=new NativeCredentialRepository(config);try{assert.equal(await restarted.execute(actor,{operation:'resolve',key}),'recreated');assert.deepEqual(await restarted.execute(actor,{operation:'get-record',key:'llm-pi-ai/custom'}),{record,version:'1'});}finally{await restarted.close();}
  const rows=await admin`select * from metaontoos_personal_ai.native_credentials where workspace_id=${config.workspaceId}`;assert.ok(rows.length>=7);for(const value of [secret,'replacement','recreated','record-private','grant-private'])assert.equal(JSON.stringify(rows).includes(value),false);
  const versions=rows.filter(r=>r.reference===key).map(r=>Number(r.version));assert.equal(new Set(versions).size,versions.length);assert.ok(Math.max(...versions)>=4);
  const restricted=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});try{
   for(const workspace of [config.workspaceId,'other-workspace'])await restricted.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${workspace},true),set_config('metaontoos.account_id',${bob.id},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;assert.equal((await tx`select * from metaontoos_personal_ai.native_credentials where account_id=${actor.id}`).length,0);});
   await assert.rejects(restricted.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.account_id',${bob.id},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;await tx`insert into metaontoos_personal_ai.native_credentials(workspace_id,account_id,domain,reference,version,envelope) values(${config.workspaceId},${actor.id},'reference','SPOOF',1,'not-secret')`;}),(e:any)=>e.code==='42501');
   await assert.rejects(restricted`update metaontoos_personal_ai.native_credentials set version=version`,(e:any)=>e.code==='42501');
   await assert.rejects(restricted`delete from metaontoos_personal_ai.native_credentials`,(e:any)=>e.code==='42501');
  }finally{await restricted.end();}
  const firstEnvelope=rows.find(r=>r.reference===key&&Number(r.version)===1)!.envelope;
  await admin`insert into metaontoos_personal_ai.native_credentials(workspace_id,account_id,domain,reference,version,envelope) values(${config.workspaceId},${bob.id},'reference',${key},1,${firstEnvelope})`;
  await assert.rejects(()=>repo.execute(bob,{operation:'resolve',key}),(e:any)=>e.code==='VAULT_UNAVAILABLE','An envelope from another account cannot decrypt');
  await admin`insert into metaontoos_personal_ai.native_credentials(workspace_id,account_id,domain,reference,version,envelope) values(${config.workspaceId},${actor.id},'reference','OTHER_REF',1,${firstEnvelope})`;
  await assert.rejects(()=>repo.execute(actor,{operation:'resolve',key:'OTHER_REF'}),(e:any)=>e.code==='VAULT_UNAVAILABLE','An envelope from another reference cannot decrypt');
  const refRows=rows.filter(r=>r.reference===key).sort((x,y)=>Number(x.version)-Number(y.version));await admin`update metaontoos_personal_ai.native_credentials set envelope=${refRows[0]!.envelope} where workspace_id=${config.workspaceId} and account_id=${actor.id} and reference=${key} and version=${refRows.at(-1)!.version}`;
  await assert.rejects(()=>repo.execute(actor,{operation:'resolve',key}),(e:any)=>e.code==='VAULT_UNAVAILABLE');
  for(const invalid of [{operation:'set',key,value:''},{operation:'set',key:'bad/key',value:'x'},{operation:'set',key:'A'.repeat(257),value:'x'},{operation:'set',key,value:'x'.repeat(16385)},{operation:'set-record',key:'BAD/id',value:record,expectedVersion:'0'},{operation:'set-record',key:'llm-pi-ai/custom',value:{kind:'grant',payload:{missing:undefined}},expectedVersion:'1'},{operation:'set-record',key:'llm-pi-ai/custom',value:record},{operation:'list-records',key:'llm-pi-ai/custom'}])await assert.rejects(()=>repo.execute(actor,invalid),(e:any)=>e.status===422);
  await assert.rejects(()=>repo.execute({...actor,sessionId:undefined},input),(e:any)=>e.code==='UNAUTHORIZED');
  await admin`update metaontoos_shared.workspaces set state=jsonb_set(state,'{identity,effective,sessionMinutes}','0') where id=${config.workspaceId}`;await assert.rejects(()=>repo.execute(actor,input),(e:any)=>e.code==='SESSION_EXPIRED');await admin`update metaontoos_shared.workspaces set state=${admin.json(shared)} where id=${config.workspaceId}`;
  let waitingRead:Promise<unknown>|undefined;
  await admin.begin(async tx=>{
   await tx`select id from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;
   const blocker=(await tx`select pg_backend_pid() as pid`)[0]!.pid;
   waitingRead=repo.execute(actor,input);waitingRead!.catch(()=>{});
   let blocked=false;
   for(let attempt=0;attempt<100;attempt++){if((await tx`select 1 from pg_stat_activity where ${blocker}::int=any(pg_blocking_pids(pid))`).length){blocked=true;break;}await new Promise(r=>setTimeout(r,10));}
   assert.equal(blocked,true,'Credential read must wait for the in-flight identity mutation');
   await tx`update metaontoos_identity.sessions set revoked_at=now() where workspace_id=${config.workspaceId} and id=${actor.sessionId!}`;
  });
  await assert.rejects(waitingRead!,(e:any)=>e.code==='UNAUTHORIZED','The waiting read must revalidate after revocation commits');
  await call(a.cookie,'/api/auth/logout',{});await assert.rejects(()=>repo.execute(actor,input),(e:any)=>e.code==='UNAUTHORIZED');assert.equal((await call(a.cookie,endpoint,input,a.id)).statusCode,401);
  const disabled=await call(owner,'/api/shared/commands',{revision:shared.revision,action:'member-status',payload:{id:'bob',status:'disabled'}});assert.equal(disabled.statusCode,200);await assert.rejects(()=>repo.execute(bob,input),(e:any)=>e.code==='FORBIDDEN');assert.equal((await call(b.cookie,endpoint,input,b.id)).statusCode,403);
  await admin`update metaontoos_identity.sessions set expires_at=created_at+interval '1 millisecond' where workspace_id=${config.workspaceId} and account_id=${bob.id}`;await assert.rejects(()=>repo.execute(bob,input),(e:any)=>e.code==='UNAUTHORIZED');
 }finally{await repo?.close();await identities?.close();await app.close();await provider.close();for(const table of ['metaontoos_personal_ai.native_credentials','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.history','metaontoos_shared.secrets']){if((await admin`select to_regclass(${table}) as name`)[0]?.name)await admin`delete from ${admin(table)} where workspace_id=${config.workspaceId}`;}await admin`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;await admin.end();}
});
