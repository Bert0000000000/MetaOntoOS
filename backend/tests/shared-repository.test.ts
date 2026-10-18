import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
test('shared database persists encrypted credentials, CAS, immutable history, RLS and atomic failures',async t=>{
  const config=await readConfig(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),scope='test-shared-'+randomUUID();
  const scoped={...config,workspaceId:scope,vaultKey:randomBytes(32).toString('base64url')},repo=new SharedRepository(scoped);
  const count=async()=>(await admin`select (select count(*) from metaontoos_shared.workspaces) as workspaces,(select count(*) from metaontoos_shared.history) as history,(select count(*) from metaontoos_shared.secrets) as secrets`)[0];
  const before=await count();let revision=0;
  const command=async(action:string,payload:Record<string,unknown>={})=>{const result=await repo.command({action,payload,revision});revision=result.state.revision;return result;};
  try {
    await t.test('empty bootstrap and restart readback',async()=>{
      assert.equal((await repo.load()).state.members.length,1);
      await command('member-save',{id:'colleague',name:'同事',email:'colleague@example.test',kind:'human',roleIds:[]});
      const fresh=new SharedRepository(scoped);try{assert.equal((await fresh.load()).state.members.find(x=>x.id==='colleague')?.name,'同事');}finally{await fresh.close();}
    });
    await t.test('official plugin sync publishes the same capability flag',async()=>{
      await command('dsh-save',{id:'sessionLog',enabled:true});
      const published=await repo.publishDshFlag('agentTeams',true);
      assert.equal(published.flags.agentTeams,true);assert.equal(published.flags.subagents,false);
      assert.equal(published.flags.sessionLog,false,'unrelated draft must not be published');
      const current=(await repo.load()).state;
      assert.equal(current.dsh.draft.agentTeams,true);assert.equal(current.dsh.effective?.agentTeams,true);
      assert.equal(current.dsh.draft.subagents,false);assert.equal(current.dsh.effective?.subagents,false);
      assert.equal(current.dsh.draft.sessionLog,true);assert.equal(current.dsh.effective?.sessionLog,false);
      assert.ok((await repo.history()).some(item=>item.action==='dsh-native-sync'&&item.targetId==='agentTeams'));
      revision=current.revision;
    });
    await t.test('version metadata survives restart without changing the config revision',async()=>{
      const record={current:'0.2.1-alpha.2',status:'update-available' as const,checkedAt:'2026-10-17T00:00:00.000Z',official:[{tag:'latest',version:'0.2.0-rc.2'},{tag:'next',version:'0.2.1-rc.2'},{tag:'alpha',version:'0.2.1-alpha.5'}],recommended:{tag:'alpha',version:'0.2.1-alpha.5'},updateAvailable:true,message:'官方 alpha 通道有更新版本 0.2.1-alpha.5。',error:null,autoCheck:{enabled:true,intervalMinutes:360,nextCheckAt:'2026-10-17T06:00:00.000Z'},updatedAt:'2026-10-17T00:00:00.000Z'};
      const before=revision,counts=await count();
      assert.deepEqual(await repo.persistDshVersion(record),record);
      assert.deepEqual(await count(),counts,'version metadata must not add a configuration history row');
      const fresh=new SharedRepository(scoped);
      try{assert.deepEqual(await fresh.readDshVersion(),record);}finally{await fresh.close();}
      const current=await repo.load();assert.equal(current.state.revision,before);revision=current.state.revision;
      const readonly=new SharedRepository({...scoped,sharedReadOnly:true});
      try{await assert.rejects(async()=>readonly.persistDshVersion(record),/只读/);}finally{await readonly.close();}
      await assert.rejects(async()=>repo.persistDshVersion({...record,current:''}),/运行版本/);
    });
    await t.test('concurrent CAS has one winner and no history gaps',async()=>{
      const results=await Promise.allSettled(['甲','乙'].map(name=>repo.command({action:'member-save',payload:{id:'colleague',name,kind:'human',email:'colleague@example.test',roleIds:[]},revision})));
      assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal((results.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.status,409);revision++;
    });
    await t.test('secret encrypted at rest, never serialized, rotated and revoked',async()=>{
      const secret='test-only-'+randomBytes(24).toString('hex');
      const saved=await command('credential-save',{id:'token',name:'服务凭据',subjectIds:[config.operatorId],resourceIds:['ontology'],secret});
      assert.equal(JSON.stringify(saved).includes(secret),false);assert.equal(await repo.readCredential('token','ontology'),secret);
      const raw=await admin`select envelope from metaontoos_shared.secrets where workspace_id=${scope}`;assert.equal(JSON.stringify(raw).includes(secret),false);
      const next='rotated-'+randomBytes(24).toString('hex');await command('credential-rotate',{id:'token',secret:next});assert.equal(await repo.readCredential('token','ontology'),next);
      await command('credential-revoke',{id:'token'});await assert.rejects(repo.readCredential('token','ontology'),/失效/);
      assert.equal(JSON.stringify(await repo.history()).includes(next),false);
    });
    await t.test('late history failure rolls back the state and vault together',async()=>{
      const old=await repo.load();await admin`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot) values(${scope},${revision+1},'test','test','test','test','{}')`;
      try{await assert.rejects(command('credential-save',{id:'rollback',name:'回滚凭据',subjectIds:[config.operatorId],resourceIds:['ontology'],secret:'test-only-rollback'}));}
      finally{await admin`delete from metaontoos_shared.history where workspace_id=${scope} and revision=${revision+1}`;}
      assert.deepEqual(await repo.load(),old);assert.equal((await admin`select id from metaontoos_shared.secrets where workspace_id=${scope} and id='rollback'`).length,0);
    });
    await t.test('app role cannot mutate histories or read another workspace',async()=>{
      const app=postgres(config.databaseUrl,{max:1});
      try{await app.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id','other-shared-workspace',true),set_config('metaontoos.operator_id',${config.operatorId},true)`;assert.equal((await tx`select * from metaontoos_shared.workspaces where id=${scope}`).length,0);assert.equal((await tx`select * from metaontoos_shared.secrets where workspace_id=${scope}`).length,0);});
        await assert.rejects(app`update metaontoos_shared.history set action='spoofed' where workspace_id=${scope}`);
        await assert.rejects(app`delete from metaontoos_shared.secrets where workspace_id=${scope}`);
      }finally{await app.end();}
    });
  }finally{
    await repo.close();try{await admin.begin(async tx=>{await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});assert.deepEqual(await count(),before);}finally{await admin.end();}
  }
});
