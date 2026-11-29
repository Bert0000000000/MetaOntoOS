import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import {IdentityService,type IdentityConfig,type VerifiedIdentity} from '../src/identity/service.ts';
import {providerFixture} from './identity-provider-fixture.ts';

const password='Fixture-Strong-Password-718!';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const cookieHeader=(value:{cookie:string})=>value.cookie.split(';',1)[0]!;
const status=(expected:number)=>(error:unknown)=>!!error&&typeof error==='object'&&(error as {status?:number}).status===expected;

test('account identities use provider verification and durable scoped sessions',async t=>{
  const config=await readConfig(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:2,onnotice:()=>{}}),provider=await providerFixture();
  const workspaceId='test-identity-'+randomUUID(),bootstrapToken=randomBytes(32).toString('base64url');
  const auth:IdentityConfig={url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@MetaOntoOS.com',bootstrapTokenHash:hash(bootstrapToken)};
  const scoped={...config,workspaceId,vaultKey:randomBytes(32).toString('base64url'),auth},shared=new SharedRepository(scoped),identity=new IdentityService(scoped);
  // Counts are scoped to this test's workspace: the local development instance serves real traffic on
  // the same database, and global row counts change while these tests run for unrelated reasons.
  const counts=async()=>(await admin`select (select count(*) from metaontoos_shared.workspaces where id=${workspaceId}) as workspaces,(select count(*) from metaontoos_shared.history where workspace_id=${workspaceId}) as history,(select count(*) from metaontoos_shared.secrets where workspace_id=${workspaceId}) as secrets,(select count(*) from metaontoos_identity.accounts where workspace_id=${workspaceId}) as accounts,(select count(*) from metaontoos_identity.sessions where workspace_id=${workspaceId}) as sessions`)[0];
  const before=await counts();let adminCookie='',administrator:VerifiedIdentity;
  const command=async(action:string,payload:Record<string,unknown>={})=>{const {state}=await shared.load();return shared.command({revision:state.revision,action,payload});};
  const changeState=async(change:(state:SharedState)=>void)=>{const [row]=await admin<{state:SharedState}[]>`select state from metaontoos_shared.workspaces where id=${workspaceId}`;const state=structuredClone(row!.state);change(state);await admin`update metaontoos_shared.workspaces set state=${admin.json(state as never)} where id=${workspaceId}`;};
  try {
    await shared.load();
    await t.test('no cookie and forged cookies fail closed before initialization',async()=>{
      assert.deepEqual(await identity.publicConfig(),{mode:'account',bootstrapRequired:true,bootstrapEmail:'admin@metaontoos.com'});
      await assert.rejects(identity.resolve(),status(401));
      await assert.rejects(identity.resolve('metaontoos_session=forged'),status(401));
      await assert.rejects(identity.initialize({email:'admin@metaontoos.com',password,bootstrapToken:'incorrect'}),status(403));
      await assert.rejects(identity.initialize({email:'other@example.test',password,bootstrapToken}),status(403));
      await assert.rejects(identity.initialize({email:'admin@metaontoos.com',password:'weak',bootstrapToken}),status(422));
      assert.equal(provider.users.size,0);
    });
    await t.test('concurrent approved initialization creates exactly one existing-human binding',async()=>{
      const results=await Promise.allSettled([identity.initialize({email:' ADMIN@MetaOntoOS.com ',password,bootstrapToken}),identity.initialize({email:'admin@metaontoos.com',password,bootstrapToken})]);
      const winners=results.filter((result):result is PromiseFulfilledResult<Awaited<ReturnType<IdentityService['initialize']>>>=>result.status==='fulfilled');
      assert.equal(winners.length,1);assert.equal((results.find(result=>result.status==='rejected') as PromiseRejectedResult).reason.status,409);
      const result=winners[0]!.value;assert.equal(result.user.principalId,config.operatorId);assert.equal(result.user.email,'admin@metaontoos.com');
      assert.match(result.cookie,/^metaontoos_session=[A-Za-z0-9_-]{43};/);assert.match(result.cookie,/HttpOnly/);assert.match(result.cookie,/SameSite=Strict/);assert.match(result.cookie,/Path=\//);
      adminCookie=cookieHeader(result);administrator=await identity.resolve(adminCookie);
      assert.equal(administrator.id,result.user.id);assert.equal(administrator.label,'工作台操作员');assert.ok(administrator.sessionAgeMinutes>=0);
      assert.equal(Object.keys(result).includes('cookie'),false);assert.equal(JSON.stringify(result).includes('metaontoos_session'),false);
      assert.equal((await identity.publicConfig()).bootstrapRequired,false);
      const rows=await admin`select * from metaontoos_identity.sessions where workspace_id=${workspaceId}`;
      const serialized=JSON.stringify(rows);assert.equal(rows.length,1);
      for(const secret of [adminCookie.split('=')[1]!,password,...provider.access.keys(),...provider.refresh.keys()])assert.equal(serialized.includes(secret),false);
      const restarted=new IdentityService(scoped);try{assert.equal((await restarted.resolve(adminCookie)).principalId,config.operatorId);}finally{await restarted.close();}
    });
    await t.test('bad passwords and valid but unbound provider users cannot obtain application sessions',async()=>{
      await assert.rejects(identity.login({email:'admin@metaontoos.com',password:'incorrect'}),status(401));
      provider.users.set('unbound@example.test',{id:randomUUID(),email:'unbound@example.test',password});
      await assert.rejects(identity.login({email:'unbound@example.test',password}),status(401));
      assert.equal((await admin`select id from metaontoos_identity.sessions where workspace_id=${workspaceId}`).length,1);
      await assert.rejects(identity.resolve(`${adminCookie}; ${adminCookie}`),status(401));
    });
    await t.test('verified administrator capability stays internal until explicitly projected',async()=>{
      const verified=await identity.resolve(adminCookie);
      assert.equal(verified.dshAdmin,true);
      assert.equal(Object.getOwnPropertyDescriptor(verified,'dshAdmin')?.enumerable,false);
      assert.equal(JSON.stringify(verified).includes('dshAdmin'),false);
    });
    await t.test('dsh administration follows live role revocation and requires full shared manage authority',async()=>{
      const {state}=await shared.load(),original=structuredClone(state.roles[0]!);
      try {
        for(const [name,change] of [
          ['disabled role',(role:typeof original)=>{role.status='disabled';}],
          ['no manage grant',(role:typeof original)=>{role.effective!.grants[0]!.actions=['read'];}],
          ['own scope',(role:typeof original)=>{role.effective!.grants[0]!.recordScope='own';}],
          ['hidden fields',(role:typeof original)=>{role.effective!.grants[0]!.hiddenFields=['secret'];}],
          ['explicit denial',(role:typeof original)=>{role.effective!.grants[0]!.effect='deny';}],
          ['unpublished grant',(role:typeof original)=>{role.effective=null;}]
        ] as const){
          await changeState(next=>{next.roles[0]=structuredClone(original);change(next.roles[0]!);});
          assert.equal((await identity.resolve(adminCookie)).dshAdmin,false,name);
        }
      } finally {await changeState(next=>{next.roles[0]=original;});}
      assert.equal((await identity.resolve(adminCookie)).dshAdmin,true,'restoring the live grant restores administration on the same session');
    });
    await t.test('HTTPS workbench cookies are Secure and local HTTP workbench cookies remain usable',async()=>{
      for(const [webOrigin,secure] of [['https://workbench.example.test',true],['http://127.0.0.1:3103',false]] as const){
        const service=new IdentityService({...scoped,webOrigin});
        try{const result=await service.login({email:'admin@metaontoos.com',password});assert.equal(result.cookie.split(';').some(part=>part.trim()==='Secure'),secure);}
        finally{await service.close();}
      }
    });
    await t.test('administrators create explicit active human bindings and readers cannot manage accounts',async()=>{
      await command('member-save',{id:'colleague',name:'同事',kind:'human',email:'colleague@example.test',roleIds:[]});
      const account=await identity.createAccount(administrator,{principalId:'colleague',email:'Colleague@Example.test',password});
      assert.equal(account.principalId,'colleague');assert.equal(account.email,'colleague@example.test');
      assert.equal(JSON.stringify(account).includes(password),false);
      const login=await identity.login({email:'colleague@example.test',password}),colleague=await identity.resolve(cookieHeader(login));
      assert.equal(colleague.dshAdmin,false,'a verified ordinary member is not a dsh administrator');
      await assert.rejects(identity.listAccounts(colleague),status(403));
      await assert.rejects(identity.createAccount(colleague,{principalId:'colleague',email:'attempt@example.test',password}),status(403));
      const readonly=new IdentityService({...scoped,sharedReadOnly:true});try{await assert.rejects(readonly.createAccount(administrator,{principalId:'colleague',email:'attempt@example.test',password}),status(403));}finally{await readonly.close();}
      const {accounts}=await identity.listAccounts(administrator);assert.deepEqual(accounts.map(row=>row.email).sort(),['admin@metaontoos.com','colleague@example.test']);
      await assert.rejects(identity.createAccount(administrator,{principalId:'colleague',email:'duplicate@example.test',password}),status(409));
      await command('member-save',{id:'agent',name:'代理',kind:'agent',email:'agent@example.test',roleIds:[],delegateId:config.operatorId});
      await assert.rejects(identity.createAccount(administrator,{principalId:'agent',email:'agent@example.test',password}),status(422));
      await command('member-save',{id:'disabled',name:'停用人员',kind:'human',email:'disabled@example.test',roleIds:[]});await command('member-status',{id:'disabled',status:'disabled'});
      await assert.rejects(identity.createAccount(administrator,{principalId:'disabled',email:'disabled@example.test',password}),status(403));
      await command('member-status',{id:'colleague',status:'disabled'});await assert.rejects(identity.resolve(cookieHeader(login)),status(403));
    });
    await t.test('provider user revalidation and identity binding mismatches fail closed',async()=>{
      provider.flags({rejectUser:true});await assert.rejects(identity.resolve(adminCookie),status(401));provider.flags({rejectUser:false});
      const user=provider.users.get('admin@metaontoos.com')!,old=user.id;user.id=randomUUID();
      try{await assert.rejects(identity.resolve(adminCookie),status(401));}finally{user.id=old;}
    });
    await t.test('concurrent resolutions do not serialize on the workspace lock',async()=>{
      const cookies:string[]=[];
      for(let index=0;index<16;index++)cookies.push(cookieHeader(await identity.login({email:'admin@metaontoos.com',password})));
      assert.equal(new Set(cookies).size,cookies.length,'each sign-in must own a distinct session');
      const baseline=provider.userRequests;provider.flags({holdUser:true});
      const pending=cookies.map(cookie=>identity.resolve(cookie));
      let reached=0;const deadline=Date.now()+3000;
      try{
        while(Date.now()<deadline){reached=provider.userRequests-baseline;if(reached>=cookies.length)break;await new Promise(resolve=>setTimeout(resolve,10));}
      }finally{provider.flags({holdUser:false});}
      const resolved=await Promise.all(pending);
      // The previous implementation held `metaontoos_shared.workspaces FOR UPDATE` across the provider
      // call, so later requests only reached the provider after earlier ones released the row. With no
      // workspace lock on the resolution path all 16 verifications must be in flight at the same time.
      assert.equal(reached,cookies.length,'every authenticated request must reach provider verification concurrently');
      for(const verified of resolved)assert.equal(verified.principalId,config.operatorId);
    });
    await t.test('concurrent provider token rotation spends one refresh token per session',async()=>{
      const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh);
      await admin`update metaontoos_identity.sessions set provider_expires_at=now()-interval '1 second' where workspace_id=${workspaceId} and cookie_digest=${hash(cookie.split('=')[1]!)}`;
      const issued=provider.access.size,resolved=await Promise.all(Array.from({length:8},()=>identity.resolve(cookie)));
      for(const verified of resolved)assert.equal(verified.principalId,config.operatorId);
      assert.equal(provider.access.size,issued+1,'one rotation must be shared by concurrent resolutions');
    });
    await t.test('provider refresh rotates encrypted credentials and survives a new service instance',async()=>{
      await admin`update metaontoos_identity.sessions set provider_expires_at=now()-interval '1 second' where workspace_id=${workspaceId} and cookie_digest=${hash(adminCookie.split('=')[1]!)}`;
      const [before]=await admin`select envelope from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${hash(adminCookie.split('=')[1]!)}`;
      await identity.resolve(adminCookie);
      const [after]=await admin`select envelope,provider_expires_at from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${hash(adminCookie.split('=')[1]!)}`;
      assert.notEqual(after!.envelope,before!.envelope);assert.ok(new Date(after!.provider_expires_at).getTime()>Date.now());
      const restarted=new IdentityService(scoped);try{assert.equal((await restarted.resolve(adminCookie)).id,administrator.id);}finally{await restarted.close();}
    });
    for(const scenario of [
      {name:'provider rotation followed by rejected user verification revokes the application session',flags:{rejectUser:true},response:401},
      {name:'provider rotation followed by unavailable user verification revokes the application session',flags:{userUnavailable:true},response:503},
      {name:'an unavailable refresh provider revokes the application session before returning 503',flags:{refreshUnavailable:true},response:503},
      {name:'a lost refresh response after provider rotation revokes the application session',flags:{uncertainRefresh:true},response:503}
    ])await t.test(scenario.name,async()=>{
      const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh),cookieDigest=hash(cookie.split('=')[1]!);
      await admin`update metaontoos_identity.sessions set provider_expires_at=now()-interval '1 second' where workspace_id=${workspaceId} and cookie_digest=${cookieDigest}`;
      provider.flags(scenario.flags);
      try{await assert.rejects(identity.resolve(cookie),status(scenario.response));}
      finally{provider.flags({rejectUser:false,userUnavailable:false,refreshUnavailable:false,uncertainRefresh:false});}
      const [row]=await admin`select revoked_at from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${cookieDigest}`;
      assert.ok(row!.revoked_at,'refresh failures must commit revocation before surfacing the provider error');
      await assert.rejects(identity.resolve(cookie),status(401));
    });
    await t.test('a temporary user lookup failure without refresh preserves the session for retry',async()=>{
      const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh),cookieDigest=hash(cookie.split('=')[1]!);
      provider.flags({userUnavailable:true});
      try{await assert.rejects(identity.resolve(cookie),status(503));}finally{provider.flags({userUnavailable:false});}
      const [row]=await admin`select revoked_at from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${cookieDigest}`;
      assert.equal(row!.revoked_at,null);assert.equal((await identity.resolve(cookie)).principalId,config.operatorId);
    });
    await t.test('published shorter sessions and revoked privileges apply to existing identities',async()=>{
      const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh);
      await admin`update metaontoos_identity.sessions set created_at=now()-interval '6 minutes' where workspace_id=${workspaceId} and cookie_digest=${hash(cookie.split('=')[1]!)}`;
      await command('identity-save',{sessionMinutes:5});await command('identity-publish');await assert.rejects(identity.resolve(cookie),status(401));
      await command('identity-save',{sessionMinutes:120});await command('identity-publish');
      await changeState(state=>{state.roles[0]!.status='disabled';});
      try{await assert.rejects(identity.listAccounts(administrator),status(403));await assert.rejects(identity.createAccount(administrator,{principalId:'disabled',email:'attempt@example.test',password}),status(403));}
      finally{await changeState(state=>{state.roles[0]!.status='active';});}
    });
    await t.test('failed refresh and provider logout failure never restore application access',async()=>{
      const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh);
      await admin`update metaontoos_identity.sessions set provider_expires_at=now()-interval '1 second' where workspace_id=${workspaceId} and cookie_digest=${hash(cookie.split('=')[1]!)}`;
      provider.flags({rejectRefresh:true});await assert.rejects(identity.resolve(cookie),status(401));provider.flags({rejectRefresh:false});
      await assert.rejects(identity.resolve(cookie),status(401));
      const other=await identity.login({email:'admin@metaontoos.com',password}),otherCookie=cookieHeader(other);
      provider.flags({rejectLogout:true});await identity.logout(otherCookie);await identity.logout(otherCookie);await identity.logout();provider.flags({rejectLogout:false});
      await assert.rejects(identity.resolve(otherCookie),status(401));
      const [row]=await admin`select revoked_at from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${hash(otherCookie.split('=')[1]!)}`;assert.ok(row!.revoked_at);
    });
    await t.test('absolute expiry and unreadable encrypted credentials cannot restore a session',async()=>{
      const expired=await identity.login({email:'admin@metaontoos.com',password}),expiredCookie=cookieHeader(expired);
      await admin`update metaontoos_identity.sessions set created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' where workspace_id=${workspaceId} and cookie_digest=${hash(expiredCookie.split('=')[1]!)}`;
      await assert.rejects(identity.resolve(expiredCookie),status(401));
      const [row]=await admin`select revoked_at from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${hash(expiredCookie.split('=')[1]!)}`;assert.ok(row!.revoked_at);
      const corrupted=await identity.login({email:'admin@metaontoos.com',password}),corruptCookie=cookieHeader(corrupted);
      await admin`update metaontoos_identity.sessions set envelope='invalid-envelope' where workspace_id=${workspaceId} and cookie_digest=${hash(corruptCookie.split('=')[1]!)}`;
      await assert.rejects(identity.resolve(corruptCookie),status(503));
      await identity.logout(corruptCookie);await assert.rejects(identity.resolve(corruptCookie),status(401));
    });
    await t.test('revocation or expiry committed while verification is in flight still denies admission',async()=>{
      const inFlight=async(commit:(cookie:string,cookieDigest:string)=>Promise<unknown>)=>{
        const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh),cookieDigest=hash(cookie.split('=')[1]!);
        const baseline=provider.userRequests;provider.flags({holdUser:true});
        const pending=identity.resolve(cookie).then(value=>({value}),error=>({error}));
        try{
          const deadline=Date.now()+2000;
          while(Date.now()<deadline&&provider.userRequests===baseline)await new Promise(resolve=>setTimeout(resolve,10));
          assert.ok(provider.userRequests>baseline,'provider verification must be in flight before the commit');
          await commit(cookie,cookieDigest);
        }finally{provider.flags({holdUser:false});}
        const outcome=await pending;
        assert.ok('error' in outcome&&status(401)(outcome.error),'a committed revocation or expiry must deny an in-flight resolution');
        const [row]=await admin`select revoked_at from metaontoos_identity.sessions where workspace_id=${workspaceId} and cookie_digest=${cookieDigest}`;
        assert.ok(row!.revoked_at,'the denied request must leave the session revoked');
      };
      await inFlight(async cookie=>{await identity.logout(cookie);});
      await inFlight(async(cookie,cookieDigest)=>{await admin`update metaontoos_identity.sessions set created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' where workspace_id=${workspaceId} and cookie_digest=${cookieDigest}`;});
    });
    await t.test('authority committed while verification is in flight decides that request',async()=>{
      const fresh=await identity.login({email:'admin@metaontoos.com',password}),cookie=cookieHeader(fresh);
      const baseline=provider.userRequests;provider.flags({holdUser:true});
      const pending=identity.resolve(cookie).then(value=>({value}),error=>({error}));
      try{
        const deadline=Date.now()+2000;
        while(Date.now()<deadline&&provider.userRequests===baseline)await new Promise(resolve=>setTimeout(resolve,10));
        assert.ok(provider.userRequests>baseline,'provider verification must be in flight before the authority change');
        await changeState(state=>{state.roles[0]!.status='disabled';});
      }finally{provider.flags({holdUser:false});}
      try{
        const outcome=await pending;
        assert.ok('value' in outcome);
        assert.equal(outcome.value.dshAdmin,false,'the committed role change must decide the in-flight admission');
      }finally{await changeState(state=>{state.roles[0]!.status='active';});}
    });
    await t.test('forged account bindings and invalid expiry values cannot authorize account management',async()=>{
      await assert.rejects(identity.listAccounts({...administrator,principalId:'colleague'}),status(403));
      await assert.rejects(identity.listAccounts({...administrator,id:randomUUID()}),status(403));
      await assert.rejects(identity.listAccounts({...administrator,expiresAt:'invalid'}),status(401));
    });
    await t.test('account creation waits for an in-flight privilege revocation before checking current authority',async()=>{
      await command('member-save',{id:'revocation-race',name:'并发撤权检查',kind:'human',email:'race@example.test',roleIds:[]});
      let attempt:Promise<{value?:unknown;error?:unknown}>|undefined;
      try {
        await admin.begin(async tx=>{
          const [row]=await tx<{state:SharedState;pid:number}[]>`select state,pg_backend_pid() as pid from metaontoos_shared.workspaces where id=${workspaceId} for update`;
          const next=structuredClone(row!.state);next.roles[0]!.status='disabled';
          await tx`update metaontoos_shared.workspaces set state=${tx.json(next as never)} where id=${workspaceId}`;
          attempt=identity.createAccount(administrator,{principalId:'revocation-race',email:'race@example.test',password}).then(value=>({value}),error=>({error}));
          let blocked=false;const deadline=Date.now()+2000;
          while(Date.now()<deadline){
            const rows=await admin`select 1 from pg_stat_activity where ${row!.pid}=any(pg_blocking_pids(pid)) limit 1`;
            if(rows.length){blocked=true;break;}
            await new Promise(resolve=>setTimeout(resolve,5));
          }
          assert.equal(blocked,true,'account creation must wait for the shared authorization transaction');
        });
        const result=await attempt!;assert.ok(status(403)(result.error));assert.equal(result.value,undefined);
        assert.equal(provider.users.has('race@example.test'),false);
        assert.equal((await admin`select id from metaontoos_identity.accounts where workspace_id=${workspaceId} and principal_id='revocation-race'`).length,0);
      } finally {await changeState(state=>{state.roles[0]!.status='active';});}
    });
    await t.test('initialization never adopts a provider user that already has the approved email',async()=>{
      const otherScope=workspaceId+'-conflict',otherConfig={...scoped,workspaceId:otherScope},otherShared=new SharedRepository(otherConfig),otherIdentity=new IdentityService(otherConfig);
      try {
        await otherShared.load();
        await assert.rejects(otherIdentity.initialize({email:'admin@metaontoos.com',password,bootstrapToken}),status(409));
        assert.equal((await otherIdentity.publicConfig()).bootstrapRequired,true);
        assert.equal((await admin`select id from metaontoos_identity.accounts where workspace_id=${otherScope}`).length,0);
        assert.equal(provider.users.get('admin@metaontoos.com')!.password,password);
      } finally {
        await Promise.all([otherShared.close(),otherIdentity.close()]);
        await admin.begin(async tx=>{await tx`delete from metaontoos_identity.sessions where workspace_id=${otherScope}`;await tx`delete from metaontoos_identity.accounts where workspace_id=${otherScope}`;await tx`delete from metaontoos_shared.history where workspace_id=${otherScope}`;await tx`delete from metaontoos_shared.workspaces where id=${otherScope}`;});
      }
    });
    await t.test('a read-only service cannot initialize even an empty approved workspace',async()=>{
      const otherScope=workspaceId+'-readonly',otherConfig={...scoped,workspaceId:otherScope,sharedReadOnly:true,auth:{...auth,bootstrapEmail:'readonly-admin@example.test'}},otherShared=new SharedRepository(otherConfig),otherIdentity=new IdentityService(otherConfig);
      try {
        await otherShared.load();assert.equal((await otherIdentity.publicConfig()).bootstrapRequired,true);
        await assert.rejects(otherIdentity.initialize({email:'readonly-admin@example.test',password,bootstrapToken}),status(403));
        assert.equal(provider.users.has('readonly-admin@example.test'),false);
        assert.equal((await admin`select id from metaontoos_identity.accounts where workspace_id=${otherScope}`).length,0);
      } finally {
        await Promise.all([otherShared.close(),otherIdentity.close()]);
        await admin.begin(async tx=>{await tx`delete from metaontoos_identity.sessions where workspace_id=${otherScope}`;await tx`delete from metaontoos_identity.accounts where workspace_id=${otherScope}`;await tx`delete from metaontoos_shared.history where workspace_id=${otherScope}`;await tx`delete from metaontoos_shared.workspaces where id=${otherScope}`;});
      }
    });
    await t.test('provider creation ambiguity never claims, resets, or deletes an existing email',async()=>{
      await command('member-save',{id:'uncertain',name:'结果不确定',kind:'human',email:'uncertain@example.test',roleIds:[]});provider.flags({uncertainCreate:true});
      await assert.rejects(identity.createAccount(administrator,{principalId:'uncertain',email:'uncertain@example.test',password}),status(503));
      assert.ok(provider.users.has('uncertain@example.test'));assert.equal((await admin`select id from metaontoos_identity.accounts where workspace_id=${workspaceId} and principal_id='uncertain'`).length,0);
      await assert.rejects(identity.createAccount(administrator,{principalId:'uncertain',email:'uncertain@example.test',password}),status(409));
      assert.equal(provider.users.get('uncertain@example.test')!.password,password);
    });
    await t.test('app-role RLS rejects another owner and workspace and cannot change bindings',async()=>{
      const app=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
      try {
        for(const owner of [config.operatorId,'other-owner'])await app.begin(async tx=>{
          await tx`select set_config('metaontoos.workspace_id',${owner===config.operatorId?'other-workspace':workspaceId},true),set_config('metaontoos.operator_id',${owner},true)`;
          assert.equal((await tx`select * from metaontoos_identity.accounts where workspace_id=${workspaceId}`).length,0);assert.equal((await tx`select * from metaontoos_identity.sessions where workspace_id=${workspaceId}`).length,0);
        });
        await assert.rejects(app`update metaontoos_identity.accounts set principal_id='forged' where workspace_id=${workspaceId}`);
        await assert.rejects(app`delete from metaontoos_identity.sessions where workspace_id=${workspaceId}`);
      }finally{await app.end();}
    });
  } finally {
    await Promise.all([identity.close(),shared.close(),provider.close()]);
    try {
      assert.match(workspaceId,/^test-identity-/);
      await admin.begin(async tx=>{await tx`delete from metaontoos_identity.sessions where workspace_id=${workspaceId}`;await tx`delete from metaontoos_identity.accounts where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;});
      assert.deepEqual(await counts(),before);
    } finally {await admin.end();}
  }
});
