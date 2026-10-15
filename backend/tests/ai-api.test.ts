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
