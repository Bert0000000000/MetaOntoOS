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
