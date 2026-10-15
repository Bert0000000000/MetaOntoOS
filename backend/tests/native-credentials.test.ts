import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {IdentityService} from '../src/identity/service.ts';
import {providerFixture} from './identity-provider-fixture.ts';

const endpoint='/api/internal/personal-runtime/credentials';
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
