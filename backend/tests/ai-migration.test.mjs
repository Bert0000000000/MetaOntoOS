import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {migrateAi} from '../scripts/ai-migration.mjs';
import {assertAiDatabaseTarget} from '../../scripts/ai-acceptance-scope.mjs';

test('AI migration binds the active config, preserves other data, and fails closed atomically',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true','Explicit mutation opt-in required');
 const withDatabasePath=(value,path)=>{const url=new URL(value);url.pathname=path;return url.href;};
 const source=await readConfig(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 assertAiDatabaseTarget({applicationUrl:source.databaseUrl,adminUrl:saved.databaseUrl});
 const ids=Array.from({length:4},()=>`test-ai-migration-${randomUUID()}`),[selected,fallback,conflict,rollback]=ids;
 assert.ok(ids.every(id=>/^test-ai-migration-[0-9a-f-]{36}$/.test(id)));
 const directory=await mkdtemp(join(tmpdir(),'metaontoos-ai-migration-')),activeFile=join(directory,'active.json'),fallbackConfigFile=join(directory,'fallback.json'),adminConfigFile=join(directory,'admin.json');
 const originalEnv=process.env.METAONTOOS_API_CONFIG,sql=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
 const operator='migration-fixture-operator',config={...source,workspaceId:selected,operatorId:operator};
 const run=()=>migrateAi({verifiedDatabaseUrl:saved.databaseUrl,adminConfigFile,fallbackConfigFile});
 const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 const rows=async id=>({workspace:await sql`select * from metaontoos_shared.workspaces where id=${id}`,history:await sql`select * from metaontoos_shared.history where workspace_id=${id} order by revision`});
 async function inventory(){
  const result=[];
  for(const name of ['metaontoos_shared.workspaces','metaontoos_shared.history','metaontoos_shared.secrets','metaontoos_identity.accounts','metaontoos_identity.sessions','metaontoos_ai.resources','metaontoos_ai.changes','metaontoos_ai.versions']){
   const column=name.endsWith('.workspaces')?'id':'workspace_id';
   // A new version discriminator is additive metadata; all existing payload columns remain exact.
   const payload=name==='metaontoos_ai.versions'?sql`to_jsonb(t)-'kind'`:sql`to_jsonb(t)`;
   result.push([name,digest(await sql`select ${payload} as row from ${sql(name)} t where not ${sql(column)}=any(${ids}) order by (${payload})::text`)]);
  }
  result.push(['table-grants',digest(await sql`select * from information_schema.role_table_grants where table_schema in ('metaontoos_shared','metaontoos_identity') order by table_schema,table_name,grantee,privilege_type`)]);
  return result;
 }
 const state={schemaVersion:1,revision:7,updatedAt:'2026-01-01T00:00:00.000Z',resources:[{id:'shared',name:'Shared',centre:'SHARED',kind:'configuration'},{id:'ontology',name:'Ontology',centre:'ONTO',kind:'configuration'}],members:[{id:operator,roleIds:['custom-role']}],roles:[{id:'custom-role',effective:{grants:[{resourceId:'*',actions:['read'],effect:'allow'}]}}],credentials:[{id:'credential-fixture',version:1}],identity:{effective:{sessionMinutes:73}},settings:{preserve:'sentinel'},dsh:{preserve:'sentinel'}};
 let before;
 try{
  const [target]=await sql`select current_database() as database,current_user as role`;
  assert.deepEqual({...target},{database:new URL(saved.databaseUrl).pathname.slice(1),role:'postgres'});
  await writeFile(activeFile,JSON.stringify(config));await writeFile(fallbackConfigFile,JSON.stringify({...config,workspaceId:fallback}));await writeFile(adminConfigFile,JSON.stringify(saved));
  before=await inventory();
  await sql.begin(async tx=>{for(const id of ids){
   const fixture=structuredClone(state);if(id===conflict)fixture.resources.push({id:'ai',name:'Protected',centre:'APP',kind:'business'});
   await tx`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${id},${operator},7,${tx.json(fixture)})`;
   await tx`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot) values(${id},7,${state.updatedAt},${operator},'fixture','fixture',${tx.json(fixture)})`;
   await tx`insert into metaontoos_shared.secrets(workspace_id,id,version,envelope) values(${id},'credential-fixture',1,'opaque-preserved-envelope')`;
   await tx`insert into metaontoos_identity.accounts(workspace_id,id,principal_id,email) values(${id},'account-fixture',${operator},'fixture@example.invalid')`;
  }});
  const preserved=async()=>({secrets:await sql`select * from metaontoos_shared.secrets where workspace_id=any(${ids}) order by workspace_id`,accounts:await sql`select * from metaontoos_identity.accounts where workspace_id=any(${ids}) order by workspace_id`});
  const privateBefore=await preserved(),othersBefore=await Promise.all(ids.slice(1).map(rows));
  const filesBefore=await Promise.all([activeFile,fallbackConfigFile,adminConfigFile].map(file=>readFile(file,'utf8')));
  process.env.METAONTOOS_API_CONFIG=activeFile;
  await t.test('external config wins; only its resource registration and appended history change',async()=>{
   await run();
   const actual=await rows(selected),next=actual.workspace[0];
   assert.equal(next.revision,'8','active workspace must be migrated instead of the fallback');
   assert.deepEqual(next.state,{...state,revision:8,updatedAt:next.state.updatedAt,resources:[...state.resources,{id:'ai',name:'AI资源',centre:'AI',kind:'configuration'}]});
   assert.ok(Number.isFinite(Date.parse(next.state.updatedAt)));
   assert.equal(actual.history.length,2);assert.deepEqual(actual.history[0].snapshot,state);
   assert.deepEqual(actual.history[1],{workspace_id:selected,revision:'8',at:new Date(next.state.updatedAt),actor_id:operator,action:'migration-ai-register',target_id:'ai',snapshot:next.state});
   assert.deepEqual(await Promise.all(ids.slice(1).map(rows)),othersBefore);assert.deepEqual(await preserved(),privateBefore);assert.deepEqual(await inventory(),before);
   assert.deepEqual(await Promise.all([activeFile,fallbackConfigFile,adminConfigFile].map(file=>readFile(file,'utf8'))),filesBefore);
  });
  await t.test('second execution preserves immutable version snapshots and restores only SELECT/INSERT after 0005 revoke',async()=>{
   const id=randomUUID(),draft={description:'',goal:'历史原文',situations:['核对'],assumptions:['来源']};
   await sql`insert into metaontoos_ai.resources(workspace_id,id,key,kind,name,revision,status,published_version,draft,created_at,updated_at,created_by,updated_by) values(${selected},${id},'migration-version','method','历史名称',1,'active',1,${sql.json(draft)},${state.updatedAt},${state.updatedAt},${operator},${operator})`;
   await sql`insert into metaontoos_ai.versions(workspace_id,resource_id,version,name,config,at,actor_id) values(${selected},${id},1,'历史名称',${sql.json(draft)},${state.updatedAt},${operator})`;
   const snapshot=await rows(selected),versions=await sql`select * from metaontoos_ai.versions where workspace_id=${selected}`;await run();await run();assert.deepEqual(await rows(selected),snapshot);assert.deepEqual(await sql`select * from metaontoos_ai.versions where workspace_id=${selected}`,versions);
   const [grants]=await sql`select has_table_privilege('metaontoos_ontology_app','metaontoos_ai.versions','SELECT') as read,has_table_privilege('metaontoos_ontology_app','metaontoos_ai.versions','INSERT') as append,has_table_privilege('metaontoos_ontology_app','metaontoos_ai.versions','UPDATE') as update,has_table_privilege('metaontoos_ontology_app','metaontoos_ai.versions','DELETE') as delete`;
   assert.deepEqual(grants,{read:true,append:true,update:false,delete:false});
  });
  await t.test('wrong operator, missing workspace, invalid config and target drift leave all rows unchanged',async()=>{
   for(const [patch,error] of [[{operatorId:'wrong-operator'},/AI_WORKSPACE_MISMATCH/],[{workspaceId:`test-ai-migration-${randomUUID()}`},/AI_WORKSPACE_MISSING/],[{apiToken:'invalid'},/invalid/],[{databaseUrl:withDatabasePath(source.databaseUrl,'/other')},/invalid/]]){
    const snapshot=await Promise.all(ids.map(rows));await writeFile(activeFile,JSON.stringify({...config,...patch}));await assert.rejects(run(),error);assert.deepEqual(await Promise.all(ids.map(rows)),snapshot);assert.deepEqual(await inventory(),before);
   }
   await writeFile(activeFile,JSON.stringify(config));await writeFile(adminConfigFile,JSON.stringify({databaseUrl:withDatabasePath(saved.databaseUrl,'/other')}));
   const snapshot=await Promise.all(ids.map(rows));await assert.rejects(run(),/TARGET_DRIFT/);assert.deepEqual(await Promise.all(ids.map(rows)),snapshot);await writeFile(adminConfigFile,JSON.stringify(saved));
   await writeFile(activeFile,'{invalid-json');await assert.rejects(run());assert.deepEqual(await Promise.all(ids.map(rows)),snapshot);
   process.env.METAONTOOS_API_CONFIG=join(directory,'missing.json');await assert.rejects(run(),e=>e.code==='ENOENT');assert.deepEqual(await Promise.all(ids.map(rows)),snapshot);process.env.METAONTOOS_API_CONFIG=activeFile;
   await writeFile(activeFile,JSON.stringify(config));await assert.rejects(migrateAi({verifiedDatabaseUrl:withDatabasePath(saved.databaseUrl,'/other'),adminConfigFile,fallbackConfigFile}),/TARGET_DRIFT/);
  });
  await t.test('AI registration conflict is protected',async()=>{
   await writeFile(activeFile,JSON.stringify({...config,workspaceId:conflict}));const snapshot=await rows(conflict);await assert.rejects(run(),/AI_RESOURCE_CONFLICT/);assert.deepEqual(await rows(conflict),snapshot);
  });
  await t.test('inconsistent existing workspace state fails without repairing or registering it',async()=>{
   await writeFile(activeFile,JSON.stringify({...config,workspaceId:rollback}));
   await sql`update metaontoos_shared.workspaces set state=${sql.json({...state,revision:6})} where id=${rollback}`;
   const snapshot=await rows(rollback);await assert.rejects(run(),/AI_WORKSPACE_INVALID/);assert.deepEqual(await rows(rollback),snapshot);
   await sql`update metaontoos_shared.workspaces set state=${sql.json(state)} where id=${rollback}`;
  });
  await t.test('late history conflict rolls back the registration',async()=>{
   await writeFile(activeFile,JSON.stringify({...config,workspaceId:rollback}));
   await sql`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot) values(${rollback},8,${state.updatedAt},${operator},'fixture','fixture','{}')`;
   const snapshot=await rows(rollback);await assert.rejects(run(),e=>e.code==='23505');assert.deepEqual(await rows(rollback),snapshot);
  });
  await t.test('explicit fallback is used only when external config is unset',async()=>{
   delete process.env.METAONTOOS_API_CONFIG;await run();assert.equal((await rows(fallback)).workspace[0].revision,'8');
   assert.deepEqual(await preserved(),privateBefore);assert.deepEqual(await inventory(),before);
  });
 }finally{
  if(originalEnv===undefined)delete process.env.METAONTOOS_API_CONFIG;else process.env.METAONTOOS_API_CONFIG=originalEnv;
  try{await sql.begin(async tx=>{for(const id of ids){await tx`delete from metaontoos_ai.versions where workspace_id=${id}`;await tx`delete from metaontoos_ai.resources where workspace_id=${id}`;await tx`delete from metaontoos_identity.accounts where workspace_id=${id}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${id}`;await tx`delete from metaontoos_shared.history where workspace_id=${id}`;await tx`delete from metaontoos_shared.workspaces where id=${id}`;}});if(before)assert.deepEqual(await inventory(),before);}finally{await sql.end();assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});}
 }
});
