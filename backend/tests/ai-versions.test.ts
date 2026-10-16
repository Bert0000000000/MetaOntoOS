import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {AiRepository} from '../src/ai/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {createApp} from '../src/app.ts';
const configDraft={description:'核对',goal:'有出处的结论',situations:['核对'],assumptions:['来源可用'],steps:[{id:'compare',title:'核对',instructions:'核对资料'}],input:'来源',output:'结论',criteria:['有出处'],cases:[{id:'example',title:'',input:'来源不同',expected:'列出差异'}],restrictions:['不得推测来源']};
test('versions validate case structure and preserve both older complete shapes',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 assert.deepEqual(validateCreate({key:'test',kind:'method',name:'核对',config:configDraft}).config,configDraft);
 const {cases:_,restrictions:__,...task2}=configDraft;
 assert.deepEqual(validateSave({revision:0,name:'核对',config:task2},configDraft).config,configDraft);
 const {steps:___,input:____,output:_____,criteria:______,...task1}=task2;
 assert.deepEqual(validateSave({revision:0,name:'核对',config:task1},configDraft).config,configDraft);
 for(const bad of [{...configDraft,cases:[configDraft.cases[0],configDraft.cases[0]]},{...configDraft,cases:[{...configDraft.cases[0],input:''}]},{...configDraft,cases:[{...configDraft.cases[0],description:'wrong'}]},{...configDraft,cases:Array(51).fill(configDraft.cases[0])},{...configDraft,restrictions:['']},{...task2,cases:[]}])assert.throws(()=>validateCreate({key:'test',kind:'method',name:'核对',config:bad}));
});
test('published versions are immutable, CAS ordered, authorized, atomic and active-only for resolution',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-version-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:2,onnotice:()=>{}}),app=postgres(config.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),repo=new AiRepository(config);let id='';
 try{await shared.prepare();id=(await repo.create({key:'compare',kind:'method',name:'原名',config:configDraft})).id;
  await t.test('concurrent publish creates one immutable version; old client saves preserve new fields',async()=>{
   const results=await Promise.allSettled([repo.publish(id,{revision:0}),repo.publish(id,{revision:0})]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal((results.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.status,409);
   const versions=(await repo.versions(id)).versions;assert.equal(versions.length,1);assert.equal(versions[0]!.name,'原名');assert.equal(versions[0]!.version,1);assert.equal(versions[0]!.actorId,config.operatorId);assert.deepEqual(versions[0]!.config,configDraft);
   const {cases:_,restrictions:__,...older}=configDraft;const saved=await repo.save(id,{revision:1,name:'新草稿',config:{...older,goal:'新的草稿目标'}});assert.equal(saved.publishedVersion,1);assert.equal(saved.kind,'method');if(saved.kind==='method')assert.deepEqual(saved.draft.cases,configDraft.cases);assert.deepEqual((await repo.versions(id)).versions,versions);assert.equal((await repo.resolvePublishedVersion(id,1)).name,'原名');
   await assert.rejects(repo.resolvePublishedVersion(id,2),(e:any)=>e.status===404);
  });
  await t.test('actual HTTP routes expose versions, reject client snapshots and use strict CAS',async()=>{
   const apiApp=await createApp(config);try{const server=apiApp.getHttpAdapter().getInstance(),api=(method:'GET'|'POST',path:string,payload?:object)=>server.inject({method,url:'/api/ai/resources/'+id+path,payload,headers:{authorization:`Bearer ${config.apiToken}`}});
    assert.equal((await api('GET','/versions')).json().versions[0].name,'原名');assert.equal((await api('POST','/publish',{revision:2,snapshot:configDraft})).statusCode,422);assert.equal((await api('POST','/status',{revision:2,status:'unknown'})).statusCode,422);assert.equal((await api('POST','/publish',{revision:1})).statusCode,409);
    const separate=await repo.create({key:'http-command',kind:'method',name:'HTTP方法',config:configDraft}),command=(path:string,payload:object)=>server.inject({method:'POST',url:'/api/ai/resources/'+separate.id+path,payload,headers:{authorization:`Bearer ${config.apiToken}`}});
    const published=await command('/publish',{revision:0});assert.equal(published.statusCode,200);assert.equal(published.json().publishedVersion,1);const disabled=await command('/status',{revision:1,status:'disabled'});assert.equal(disabled.statusCode,200);assert.equal(disabled.json().status,'disabled');assert.equal((await repo.get(separate.id)).revision,2);const version=(await repo.versions(separate.id)).versions[0]!;assert.notEqual(version.kind,'model');if(version.kind===undefined||version.kind==='method')assert.equal(version.config.cases[0]!.expected,'列出差异');
   }finally{await apiApp.close();}
  });
  await t.test('incomplete publish and stale commands leave resource/history unchanged',async()=>{
   await assert.rejects(repo.publish(id,{revision:1}),(e:any)=>e.status===409);await assert.rejects(repo.setStatus(id,{revision:1,status:'disabled'}),(e:any)=>e.status===409);
   const incomplete=await repo.create({key:'incomplete',kind:'method',name:'未完成',config:{...configDraft,steps:[],input:'',output:'',criteria:[]}});await assert.rejects(repo.publish(incomplete.id,{revision:0}),(e:any)=>e.status===422);assert.equal((await repo.get(incomplete.id)).revision,0);
  });
  await t.test('history/version insert failures roll back all publication changes',async()=>{
   const before=await repo.get(id);await admin`insert into metaontoos_ai.changes(workspace_id,resource_id,revision,at,actor_id,action,snapshot) values(${config.workspaceId},${id},3,'test','test','test','{}')`;
   try{await assert.rejects(repo.publish(id,{revision:2}));assert.deepEqual(await repo.get(id),before);assert.equal(((await repo.versions(id)).versions).length,1);}finally{await admin`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id} and revision=3`;}
   await admin`insert into metaontoos_ai.changes(workspace_id,resource_id,revision,at,actor_id,action,snapshot) values(${config.workspaceId},${id},3,'test','test','test','{}')`;
   try{await assert.rejects(repo.setStatus(id,{revision:2,status:'disabled'}));assert.deepEqual(await repo.get(id),before);}finally{await admin`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id} and revision=3`;}
   await admin`insert into metaontoos_ai.versions(workspace_id,resource_id,version,name,config,at,actor_id) values(${config.workspaceId},${id},2,'collision','{}','test','test')`;
   try{await assert.rejects(repo.publish(id,{revision:2}));assert.deepEqual(await repo.get(id),before);}finally{await admin`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId} and resource_id=${id} and version=2`;}
  });
  await t.test('disabled blocks save/publish/resolve but versions readable; explicit reenable uses CAS',async()=>{
   const disabled=await repo.setStatus(id,{revision:2,status:'disabled'});assert.equal(disabled.revision,3);assert.equal(disabled.status,'disabled');
   await assert.rejects(repo.publish(id,{revision:3}),(e:any)=>e.code==='RESOURCE_DISABLED');await assert.rejects(repo.resolvePublishedVersion(id,1),(e:any)=>e.code==='RESOURCE_DISABLED');await assert.rejects(repo.save(id,{revision:3,name:'blocked',config:configDraft}),(e:any)=>e.code==='RESOURCE_DISABLED');assert.equal(((await repo.versions(id)).versions).length,1);
   await repo.setStatus(id,{revision:3,status:'active'});assert.equal((await repo.resolvePublishedVersion(id,1)).version,1);
  });
  await t.test('app role versions are append-only with workspace/operator RLS',async()=>{
   for(const scope of [{workspace:'other-'+randomUUID(),operator:config.operatorId},{workspace:config.workspaceId,operator:'other'}])await app.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${scope.workspace},true),set_config('metaontoos.operator_id',${scope.operator},true)`;assert.equal((await tx`select * from metaontoos_ai.versions where workspace_id=${config.workspaceId}`).length,0);});
   await assert.rejects(app`update metaontoos_ai.versions set name='spoof'`);await assert.rejects(app`delete from metaontoos_ai.versions`);
  });
  await t.test('mixed same-revision save, publish and disable have one atomic winner',async()=>{
   const before=await repo.create({key:'mixed-race',kind:'method',name:'并发前名称',config:configDraft}),changedDraft={...configDraft,goal:'仅保存获胜时的新目标'};
   const historyBefore=await admin`select revision,action,snapshot from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${before.id} order by revision`,versionsBefore=(await repo.versions(before.id)).versions;
   const actions=['save','publish','status'] as const,results=await Promise.allSettled([
    repo.save(before.id,{revision:before.revision,name:'保存获胜名称',config:changedDraft}),
    repo.publish(before.id,{revision:before.revision}),
    repo.setStatus(before.id,{revision:before.revision,status:'disabled'})
   ]);
   assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
   const failures=results.filter((result):result is PromiseRejectedResult=>result.status==='rejected');assert.equal(failures.length,2);for(const result of failures){assert.equal(result.reason.status,409);assert.equal(result.reason.code,'REVISION_CONFLICT');}
   const winnerIndex=results.findIndex(result=>result.status==='fulfilled'),winner=actions[winnerIndex],after=await repo.get(before.id),receipt=(results[winnerIndex] as PromiseFulfilledResult<typeof after>).value;
   assert.equal(after.revision,before.revision+1);assert.deepEqual(receipt,after);assert.equal(after.name,winner==='save'?'保存获胜名称':before.name);assert.deepEqual(after.draft,winner==='save'?changedDraft:before.draft);assert.equal(after.status,winner==='status'?'disabled':'active');assert.equal(after.publishedVersion,winner==='publish'?1:before.publishedVersion);
   const historyAfter=await admin`select revision,action,snapshot from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${before.id} order by revision`;
   assert.equal(historyAfter.length,historyBefore.length+1);assert.deepEqual(historyAfter.slice(0,-1),Array.from(historyBefore));assert.equal(historyAfter.at(-1)!.revision,String(after.revision));assert.equal(historyAfter.at(-1)!.action,winner);assert.deepEqual(historyAfter.at(-1)!.snapshot,after);
   const versionsAfter=(await repo.versions(before.id)).versions;assert.equal(versionsAfter.length,versionsBefore.length+(winner==='publish'?1:0));assert.deepEqual(versionsAfter.slice(0,versionsBefore.length),versionsBefore);
   if(winner==='publish'){assert.equal(versionsAfter[0]!.version,1);assert.equal(versionsAfter[0]!.name,before.name);assert.deepEqual(versionsAfter[0]!.config,before.draft);assert.equal(versionsAfter[0]!.actorId,config.operatorId);assert.equal(versionsAfter[0]!.at,after.updatedAt);}
  });
  await t.test('write alone does not grant publish/manage; pending revocation checked in transaction',async()=>{
   let state=(await shared.load()).state;for(const command of [{action:'role-save',payload:{id:'writer',name:'writer',grants:[{resourceId:'ai',actions:['read','write'],effect:'allow',recordScope:'all',hiddenFields:[]}]}},{action:'role-publish',payload:{id:'writer'}},{action:'member-save',payload:{id:'writer',name:'writer',kind:'human',email:'',roleIds:['writer']}}])state=(await shared.command({...command,revision:state.revision})).state;
   const writer=repo.forActor({principalId:'writer',createdAt:new Date().toISOString()});assert.equal((await writer.list()).canManage,false);await assert.rejects(writer.publish(id,{revision:4}),(e:any)=>e.status===403);await assert.rejects(writer.setStatus(id,{revision:4,status:'disabled'}),(e:any)=>e.status===403);
   let release!:()=>void,locked!:()=>void;const gate=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>locked=r);const revoke=admin.begin(async tx=>{const [row]=await tx`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;row!.state.members.find((m:any)=>m.id===config.operatorId).status='disabled';await tx`update metaontoos_shared.workspaces set state=${tx.json(row!.state)} where id=${config.workspaceId}`;locked();await gate;});await ready;
   const pending=Promise.allSettled([repo.publish(id,{revision:4}),repo.setStatus(id,{revision:4,status:'disabled'}),repo.resolvePublishedVersion(id,1)]);release();await revoke;for(const result of await pending){assert.equal(result.status,'rejected');assert.equal((result as PromiseRejectedResult).reason.status,403);}
  });
 }finally{await Promise.all([repo.close(),shared.close(),app.end()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
