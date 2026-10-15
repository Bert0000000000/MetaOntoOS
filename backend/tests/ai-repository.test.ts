import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {AiRepository} from '../src/ai/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
test('AI DB restart readback, concurrent CAS, atomic history, revocation serialization and workspace/operator RLS',async t=>{
 const config={...await readConfig(),workspaceId:'test-ai-db-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:2,onnotice:()=>{}}),app=postgres(config.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),repo=new AiRepository(config);
 const input={key:'compare-method',kind:'method',name:'资料核对',config:{description:'核对资料',goal:'形成带出处的结论',situations:['资料差异核对'],assumptions:['来源可访问']}};let id='',revision=0;
 try{await shared.prepare();
  await t.test('server UUID, persistence after service restart and CAS one winner',async()=>{
   const created=await repo.create(input);id=created.id;assert.match(id,/^[0-9a-f-]{36}$/);assert.equal(created.createdBy,config.operatorId);assert.equal(created.revision,0);
   const fresh=new AiRepository(config);try{assert.deepEqual(await fresh.get(id),created);}finally{await fresh.close();}
   await assert.rejects(repo.create(input),(e:{status:number;code:string})=>e.status===409&&e.code==='DUPLICATE_KEY');
   const results=await Promise.allSettled(['甲','乙'].map(name=>repo.save(id,{revision:0,name,config:input.config})));assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal((results.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.status,409);revision=1;
   assert.equal((await admin`select revision from metaontoos_ai.changes where workspace_id=${config.workspaceId}`).length,2);
  });
  await t.test('late history failure rolls back AI state',async()=>{
   const before=await repo.get(id);await admin`insert into metaontoos_ai.changes(workspace_id,resource_id,revision,at,actor_id,action,snapshot) values(${config.workspaceId},${id},2,'test','test','test','{}')`;
   try{await assert.rejects(repo.save(id,{revision:1,name:'必须回滚',config:input.config}));assert.deepEqual(await repo.get(id),before);}finally{await admin`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId} and revision=2`;}
  });
  await t.test('app role history is append-only and cross workspace/operator cannot read resources or snapshots',async()=>{
   for(const scope of [{workspace:'test-ai-other-'+randomUUID(),operator:config.operatorId},{workspace:config.workspaceId,operator:'test-other-operator'}])await app.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${scope.workspace},true),set_config('metaontoos.operator_id',${scope.operator},true)`;assert.equal((await tx`select * from metaontoos_ai.resources where workspace_id=${config.workspaceId}`).length,0);assert.equal((await tx`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId}`).length,0);});
   await assert.rejects(app`update metaontoos_ai.changes set action='spoof' where workspace_id=${config.workspaceId}`);await assert.rejects(app`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`);
   const wrong=new AiRepository({...config,operatorId:'test-other-operator'});try{await assert.rejects(wrong.get(id),(e:{status:number})=>e.status===403);}finally{await wrong.close();}
  });
  await t.test('actual principal has independent grants and unsupported own/hidden field scopes are denied',async()=>{
   let state=(await shared.load()).state;
   for(const command of [{action:'role-save',payload:{id:'limited',name:'受限角色',grants:[{resourceId:'ai',actions:['read','write'],effect:'allow',recordScope:'own',hiddenFields:[]}]}},{action:'role-publish',payload:{id:'limited'}},{action:'member-save',payload:{id:'test-principal',name:'测试人员',kind:'human',roleIds:['limited'],email:''}}]){state=(await shared.command({...command,revision:state.revision})).state;}
   const actor=repo.forActor({principalId:'test-principal',createdAt:new Date().toISOString()});await assert.rejects(actor.get(id),(e:{status:number})=>e.status===403);
   state=(await shared.command({revision:state.revision,action:'role-save',payload:{id:'limited',name:'受限角色',grants:[{resourceId:'ai',actions:['read','write'],effect:'allow',recordScope:'all',hiddenFields:['goal']}]}})).state;state=(await shared.command({revision:state.revision,action:'role-publish',payload:{id:'limited'}})).state;await assert.rejects(actor.get(id),(e:{status:number})=>e.status===403);
   state=(await shared.command({revision:state.revision,action:'role-save',payload:{id:'limited',name:'可读',grants:[{resourceId:'ai',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}]}})).state;await shared.command({revision:state.revision,action:'role-publish',payload:{id:'limited'}});assert.equal((await actor.list()).canWrite,false);assert.equal((await actor.get(id)).id,id);await assert.rejects(actor.save(id,{revision,name:'不可写',config:input.config}),(e:{status:number})=>e.status===403);
   const expired=repo.forActor({principalId:'test-principal',createdAt:new Date(Date.now()-121*60000).toISOString()});await assert.rejects(expired.get(id),(e:{status:number})=>e.status===401);
  });
  await t.test('authorization is rechecked inside transaction after pending revocation commits',async()=>{
   let markLocked!:()=>void,release!:()=>void;const locked=new Promise<void>(r=>{markLocked=r;}),gate=new Promise<void>(r=>{release=r;});
   const revoke=admin.begin(async tx=>{const [row]=await tx`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;const state=row!.state;state.members.find((x:{id:string})=>x.id===config.operatorId).status='disabled';await tx`update metaontoos_shared.workspaces set state=${tx.json(state)} where id=${config.workspaceId}`;markLocked();await gate;});await locked;
   const pending=repo.save(id,{revision,name:'撤权后不得写入',config:input.config});release();await revoke;await assert.rejects(pending,(e:{status:number})=>e.status===403);assert.equal((await admin`select revision from metaontoos_ai.resources where workspace_id=${config.workspaceId}`)[0]!.revision,String(revision));
  });
 }finally{await Promise.all([repo.close(),shared.close(),app.end()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
