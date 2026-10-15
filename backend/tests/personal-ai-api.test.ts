import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {IdentityService} from '../src/identity/service.ts';
import {providerFixture} from './identity-provider-fixture.ts';

test('personal HTTP settings require verified identity even without configured account service',async()=>{
 const config={...await readConfig(),workspaceId:'test-personal-preview-'+randomUUID(),auth:undefined};const app=await createApp(config);
 try{const r=await app.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/personal-ai/config',headers:{authorization:'Bearer '+config.apiToken}});assert.equal(r.statusCode,503);assert.equal(r.json().code,'IDENTITY_UNAVAILABLE');}finally{await app.close();}
});
test('personal AI account ownership, CAS, vault versions, session revocation and RLS hold in real PostgreSQL',async()=>{
 const provider=await providerFixture(),bootstrapToken=randomUUID(),password='Personal-Fixture-Password-729!';
 const config={...await readConfig(),workspaceId:'test-personal-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 const app=await createApp(config),server=app.getHttpAdapter().getInstance();
 const matchedAccounts=new Map<string,string>();
 const callAs=(cookie:string|undefined,method:'GET'|'POST',url:string,payload?:Record<string,unknown>,origin=config.webOrigin)=>server.inject({method,url,payload,headers:{authorization:'Bearer '+config.apiToken,origin,...(cookie?{cookie}:{}),...(url.startsWith('/api/personal-ai/')&&cookie&&matchedAccounts.has(cookie)?{'x-metaontoos-account-match':matchedAccounts.get(cookie)}:{})}});
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 let repo:any,identities:IdentityService|undefined;
 try{
  assert.equal((await callAs(undefined,'GET','/api/personal-ai/config')).statusCode,401);
  const init=await callAs(undefined,'POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});assert.equal(init.statusCode,200);const owner=String(init.headers['set-cookie']).split(';')[0];
  let shared=(await callAs(owner,'GET','/api/shared/state')).json().state;
  for(const id of ['alice','bob']){
   const r=await callAs(owner,'POST','/api/shared/commands',{revision:shared.revision,action:'member-save',payload:{id,name:id,kind:'human',email:id+'@example.test',roleIds:[],delegateId:''}});assert.equal(r.statusCode,200);shared=r.json().state;
   assert.equal((await callAs(owner,'POST','/api/auth/accounts',{principalId:id,email:id+'@example.test',password})).statusCode,200);
  }
  const login=async(id:string)=>{const r=await callAs(undefined,'POST','/api/auth/login',{email:id+'@example.test',password});assert.equal(r.statusCode,200);const cookie=String(r.headers['set-cookie']).split(';')[0];matchedAccounts.set(cookie,r.json().user.id);return cookie;};
  const alice=await login('alice'),bob=await login('bob'),aliceKey='private-alice-'+randomUUID(),bobKey='private-bob-'+randomUUID();
  const aliceIdentity=(await callAs(alice,'GET','/api/auth/session')).json().user.id;
  const bobIdentity=(await callAs(bob,'GET','/api/auth/session')).json().user.id;
  for(const method of ['GET','POST'] as const){
   const url=method==='GET'?'/api/personal-ai/config':'/api/personal-ai/commands';
   const payload=method==='POST'?{revision:0,action:'provider-save',payload:{id:'cross-account',name:'A draft',kind:'deepseek',baseUrl:'https://api.deepseek.com',models:['deepseek-chat'],apiKey:aliceKey}}:undefined;
   const direct=(match?:string)=>server.inject({method,url,payload,headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,cookie:bob,...(match===undefined?{}:{'x-metaontoos-account-match':match})}});
   assert.equal((await direct()).statusCode,422,'Missing match assertion must fail before personal access');
   assert.equal((await direct(aliceIdentity)).statusCode,403,'A assertion with B cookie must never select A or write B');
   assert.equal((await direct('bad,duplicate')).statusCode,422);
  }
  assert.equal((await admin`select 1 from metaontoos_personal_ai.configs where workspace_id=${config.workspaceId} and account_id=${bobIdentity}`).length,0);
  assert.equal((await admin`select 1 from metaontoos_personal_ai.secrets where workspace_id=${config.workspaceId} and account_id=${bobIdentity}`).length,0);
  const save=(revision:number,apiKey?:string,extra={})=>({revision,action:'provider-save',payload:{id:'own-provider',name:'My provider',kind:'deepseek',baseUrl:'https://api.deepseek.com',models:['deepseek-chat'],...(apiKey===undefined?{}:{apiKey}),...extra}});
  let r=await callAs(alice,'POST','/api/personal-ai/commands',save(0,aliceKey));assert.equal(r.statusCode,200);assert.equal(r.body.includes(aliceKey),false);assert.deepEqual(r.json().runtime,{status:'not-connected',appliedRevision:null});
  assert.deepEqual((await callAs(bob,'GET','/api/personal-ai/config')).json().state.providers,[]);
  assert.equal((await callAs(bob,'POST','/api/personal-ai/commands',save(0,bobKey))).statusCode,200);
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',save(1,undefined,{accountId:'bob'}))).statusCode,422);
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',{...save(1),ownerId:'bob'})).statusCode,422);
  assert.equal((await callAs(alice,'GET','/api/personal-ai/config?account=bob')).statusCode,422);
  assert.equal((await callAs(alice,'GET','/api/personal-ai/%63onfig')).statusCode,422);
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',save(1), 'https://hostile.invalid')).statusCode,403);
  assert.equal((await callAs(alice+'; '+alice,'GET','/api/personal-ai/config')).statusCode,401);
  const concurrent=await Promise.all([callAs(alice,'POST','/api/personal-ai/commands',save(1)),callAs(alice,'POST','/api/personal-ai/commands',save(1))]);assert.deepEqual(concurrent.map(x=>x.statusCode).sort(),[200,409]);
  const modulePath='../src/personal-ai/repository.ts';const {PersonalAiRepository}=await import(modulePath);repo=new PersonalAiRepository(config);identities=new IdentityService(config);const actor=await identities.resolve(alice),bobActor=await identities.resolve(bob);
  assert.equal(await repo.readCredential(actor,'own-provider'),aliceKey);assert.equal(await repo.readCredential(bobActor,'own-provider'),bobKey);
  const rows=await admin`select envelope from metaontoos_personal_ai.secrets where workspace_id=${config.workspaceId}`;assert.equal(rows.length,2);assert.equal(JSON.stringify(rows).includes(aliceKey),false);assert.equal(JSON.stringify(rows).includes(bobKey),false);
  const restricted=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
  try{for(const workspace of [config.workspaceId,'other-workspace'])await restricted.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${workspace},true),set_config('metaontoos.operator_id',${config.operatorId},true),set_config('metaontoos.account_id',${bobActor.id},true)`;assert.equal((await tx`select * from metaontoos_personal_ai.configs where account_id=${actor.id}`).length,0);assert.equal((await tx`select * from metaontoos_personal_ai.secrets where account_id=${actor.id}`).length,0);assert.equal((await tx`update metaontoos_personal_ai.configs set revision=revision where account_id=${actor.id} returning account_id`).length,0);});
   await assert.rejects(restricted.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true),set_config('metaontoos.account_id',${bobActor.id},true)`;await tx`insert into metaontoos_personal_ai.secrets(workspace_id,account_id,provider_id,version,envelope) values(${config.workspaceId},${actor.id},'spoof',1,'not-secret')`;}),(error:any)=>error.code==='42501');
  }finally{await restricted.end();}
  r=await callAs(alice,'POST','/api/personal-ai/commands',save(2,'rotated-fixture'));assert.equal(r.statusCode,200);assert.equal(r.json().state.providers[0].credentialVersion,2);assert.equal(await repo.readCredential(actor,'own-provider'),'rotated-fixture');
  const restarted=await createApp(config);try{const result=await restarted.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/personal-ai/config',headers:{authorization:'Bearer '+config.apiToken,cookie:alice,'x-metaontoos-account-match':aliceIdentity}});assert.equal(result.statusCode,200);assert.equal(result.json().state.revision,3);assert.equal(result.body.includes('rotated-fixture'),false);}finally{await restarted.close();}
  await admin`update metaontoos_personal_ai.secrets set envelope='v1.tampered.invalid.invalid' where workspace_id=${config.workspaceId} and account_id=${actor.id} and version=2`;
  await assert.rejects(()=>repo.readCredential(actor,'own-provider'),(e:any)=>e.code==='VAULT_UNAVAILABLE');
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',save(3,undefined,{removeApiKey:true}))).statusCode,200);await assert.rejects(()=>repo.readCredential(actor,'own-provider'));
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',save(4,'new-after-remove'))).json().state.providers[0].credentialVersion,4);
  const beforeDelete=await admin`select envelope from metaontoos_personal_ai.secrets where workspace_id=${config.workspaceId} and account_id=${actor.id} and version=4`;
  await admin`update metaontoos_personal_ai.secrets set envelope=${beforeDelete[0]!.envelope} where workspace_id=${config.workspaceId} and account_id=${bobActor.id} and version=1`;
  await assert.rejects(()=>repo.readCredential(bobActor,'own-provider'),(e:any)=>e.code==='VAULT_UNAVAILABLE');
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',{revision:5,action:'default-set',payload:{providerId:'own-provider',model:'deepseek-chat'}})).statusCode,200);
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',{revision:6,action:'provider-delete',payload:{id:'own-provider'}})).json().state.defaultProviderId,null);
  // Recreating a deleted provider must not reuse any historical encrypted envelope's version/AAD.
  assert.equal((await callAs(alice,'POST','/api/personal-ai/commands',save(7,'recreated-fixture'))).json().state.providers[0].credentialVersion,5);
  await admin`update metaontoos_shared.workspaces set state=jsonb_set(state,'{identity,effective,sessionMinutes}','0') where id=${config.workspaceId}`;
  await assert.rejects(()=>repo.load(bobActor),(e:any)=>e.code==='SESSION_EXPIRED');
  await admin`update metaontoos_shared.workspaces set state=${admin.json(shared)} where id=${config.workspaceId}`;
  // A stale verified object must fail inside the repository after logout, not just in the HTTP guard.
  assert.equal((await callAs(alice,'POST','/api/auth/logout',{})).statusCode,200);await assert.rejects(()=>repo.load(actor));assert.equal((await callAs(alice,'GET','/api/personal-ai/config')).statusCode,401);
  const disabled=await callAs(owner,'POST','/api/shared/commands',{revision:shared.revision,action:'member-status',payload:{id:'bob',status:'disabled'}});assert.equal(disabled.statusCode,200);
  assert.equal((await callAs(bob,'GET','/api/personal-ai/config')).statusCode,403);await assert.rejects(()=>repo.load(bobActor));
  await admin`update metaontoos_identity.sessions set expires_at=created_at+interval '1 millisecond' where workspace_id=${config.workspaceId} and account_id=${bobActor.id}`;
  await assert.rejects(()=>repo.load(bobActor),(e:any)=>e.code==='UNAUTHORIZED');
 }finally{await repo?.close();await identities?.close();await app.close();await provider.close();await admin.end();}
});
