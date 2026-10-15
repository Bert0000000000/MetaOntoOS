import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
const methodInput={key:'compare-method',kind:'method',name:'资料核对方法',config:{description:'核对来源资料',goal:'形成带出处的结论',situations:['资料差异核对'],assumptions:['资料来源可访问']}};
test('AI API authenticates, validates, persists drafts and denies revoked permission including encoded routes',async()=>{
 const config={...await readConfig(),workspaceId:'test-ai-api-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config),server=app.getHttpAdapter().getInstance();
 const api=(method:'GET'|'POST'|'PUT',url:string,payload?:Record<string,unknown>,auth=true)=>server.inject({method,url,payload,headers:auth?{authorization:`Bearer ${config.apiToken}`}:{}});
 try{
  assert.equal((await api('GET','/api/ai/resources',undefined,false)).statusCode,401);
  await shared.prepare();
  assert.equal((await api('GET','/api/ai/resources')).json().resources.length,0);
  for(const input of [{...methodInput,actor:'spoof'},{...methodInput,config:{...methodInput.config,assumptions:[]}},{...methodInput,config:{...methodInput.config,situations:['']}}])assert.equal((await api('POST','/api/ai/resources',input)).statusCode,422);
  const created=await api('POST','/api/ai/resources',methodInput);assert.equal(created.statusCode,200);const record=created.json();assert.equal(record.revision,0);assert.equal(record.publishedVersion,null);
  assert.equal((await api('POST','/api/ai/resources',methodInput)).statusCode,409);
  const updated=await api('PUT','/api/ai/resources/'+record.id,{revision:0,name:'已更新方法',config:record.draft});assert.equal(updated.statusCode,200);assert.equal(updated.json().revision,1);
  assert.equal((await api('PUT','/api/ai/resources/'+record.id,{revision:0,name:'旧',config:record.draft})).statusCode,409);
  assert.equal((await api('GET','/api/ai/resources/'+record.id)).json().name,'已更新方法');
  const state=(await shared.load()).state;await shared.command({revision:state.revision,action:'role-save',payload:{id:'deny-ai',name:'禁止AI',grants:[{resourceId:'ai',actions:['read','write'],effect:'deny',recordScope:'all',hiddenFields:[]}]}});
  let next=(await shared.load()).state;await shared.command({revision:next.revision,action:'role-publish',payload:{id:'deny-ai'}});next=(await shared.load()).state;await shared.command({revision:next.revision,action:'member-save',payload:{id:config.operatorId,name:'操作员',kind:'human',email:'',roleIds:['administrator','deny-ai']}});
  for(const path of ['/api/ai/resources','/api/ai/%72esources','/api/ai/resources/'+record.id])assert.equal((await api('GET',path)).statusCode,403);
 }finally{await app.close();await shared.close();try{await admin.begin(async tx=>{if((await tx`select 1 from pg_namespace where nspname='metaontoos_ai'`).length){await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;}await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});

test('AI steps round-trip, invalid drafts leave revisions/history unchanged, and legacy saves preserve newer populated fields',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true','UUID-scope DB mutations require explicit opt-in');
 const config={...await readConfig(),workspaceId:'test-ai-steps-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config),server=app.getHttpAdapter().getInstance();
 const api=(method:'GET'|'POST'|'PUT',url:string,payload?:Record<string,unknown>)=>server.inject({method,url,payload,headers:{authorization:`Bearer ${config.apiToken}`}});
 try{
  await shared.prepare();
  const created=await api('POST','/api/ai/resources',methodInput);assert.equal(created.statusCode,200);const id=created.json().id;
  // Emulate a Task 1 stored row and its immutable history using only this generated scope.
  await admin`update metaontoos_ai.resources set draft=${admin.json(methodInput.config)} where workspace_id=${config.workspaceId} and id=${id}`;
  await admin`update metaontoos_ai.changes set snapshot=jsonb_set(snapshot,'{draft}',${admin.json(methodInput.config)}::jsonb) where workspace_id=${config.workspaceId} and resource_id=${id} and revision=0`;
  const before=(await admin`select snapshot from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id} and revision=0`)[0]!.snapshot;
  const old=await api('GET','/api/ai/resources/'+id);assert.deepEqual(old.json().draft,{...methodInput.config,steps:[],input:'',output:'',criteria:[],cases:[],restrictions:[]});
  assert.deepEqual((await api('GET','/api/ai/resources')).json().resources[0].draft.steps,[]);
  assert.deepEqual((await admin`select draft from metaontoos_ai.resources where workspace_id=${config.workspaceId} and id=${id}`)[0]!.draft,methodInput.config);
  const complete={...methodInput.config,steps:[{id:'collect',title:'收集资料',instructions:'收集并记录出处'},{id:'compare',title:'对比资料',instructions:'按出处逐条核对'}],input:'待核对的资料',output:'差异清单及出处',criteria:['每条结论有依据'],cases:[],restrictions:[]};
  const completeCreated=await api('POST','/api/ai/resources',{...methodInput,key:'complete-method',config:complete});assert.equal(completeCreated.statusCode,200);assert.deepEqual(completeCreated.json().draft,complete);
  assert.deepEqual((await api('GET','/api/ai/resources/'+completeCreated.json().id)).json().draft,complete);
  const saved=await api('PUT','/api/ai/resources/'+id,{revision:0,name:'完整方法',config:complete});assert.equal(saved.statusCode,200);assert.equal(saved.json().revision,1);
  const readback=(await api('GET','/api/ai/resources/'+id)).json();assert.deepEqual(readback.draft.steps.map((s:{id:string})=>s.id),['collect','compare']);assert.equal(readback.draft.output,'差异清单及出处');assert.equal(readback.draft.criteria[0],'每条结论有依据');
  for(const bad of [{...complete,steps:[complete.steps[0],complete.steps[0]]},{...complete,steps:Array(101).fill(complete.steps[0])},{...complete,steps:[{...complete.steps[0],instructions:42}]},{...complete,output:42},{...methodInput.config,steps:[]}])assert.equal((await api('PUT','/api/ai/resources/'+id,{revision:1,name:'无效方法',config:bad})).statusCode,422);
  assert.equal((await api('GET','/api/ai/resources/'+id)).json().revision,1);
  assert.equal((await admin`select revision from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id}`).length,2);
  const legacySaved=await api('PUT','/api/ai/resources/'+id,{revision:1,name:'旧客户端改目标',config:{...methodInput.config,goal:'旧客户端的新目标'}});assert.equal(legacySaved.statusCode,200);
  assert.deepEqual(legacySaved.json().draft,{...complete,goal:'旧客户端的新目标'});
  const fresh=await createApp(config);try{const response=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/resources/'+id,headers:{authorization:`Bearer ${config.apiToken}`}});assert.deepEqual(response.json().draft,{...complete,goal:'旧客户端的新目标'});}finally{await fresh.close();}
  assert.deepEqual((await admin`select snapshot from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id} and revision=0`)[0]!.snapshot,before);
  assert.deepEqual((await admin`select snapshot from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id} and revision=1`)[0]!.snapshot.draft,complete);
  const cleared=await api('PUT','/api/ai/resources/'+id,{revision:2,name:'显式清空新字段',config:{...methodInput.config,steps:[],input:'',output:'',criteria:[],cases:[],restrictions:[]}});assert.equal(cleared.statusCode,200);assert.deepEqual(cleared.json().draft,{...methodInput.config,steps:[],input:'',output:'',criteria:[],cases:[],restrictions:[]});
 }finally{await app.close();await shared.close();try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
