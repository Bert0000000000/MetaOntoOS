import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';

/** Only recognize the published kind constraints. Unknown/partially widened states fail closed. */
export function aiMigrationPlan(constraints){
 const names=['0005_ai.sql','0006_ai_versions.sql','0007_ai_models.sql','0008_ai_model_calls.sql','0009_ai_employees.sql','0011_ai_runs.sql'];
 const kinds=new Map();
 for(const row of constraints){
  if(!['resources','versions'].includes(row.table)||kinds.has(row.table)||!row.validated)throw Error('AI_SCHEMA_INCONSISTENT');
  const normalized=row.definition.replace(/\s|\(|\)|::text/g,'');
  const level=normalized==="CHECKkind='method'"?1:normalized==="CHECKkind=ANYARRAY['method','model']"?2:normalized==="CHECKkind=ANYARRAY['method','model','employee']"?3:0;
  if(!level)throw Error('AI_SCHEMA_INCONSISTENT');kinds.set(row.table,level);
 }
 const resource=kinds.get('resources'),version=kinds.get('versions');
 if(version&&!resource||resource===3&&version!==3||version===3&&resource!==3||resource===1&&version)throw Error('AI_SCHEMA_INCONSISTENT');
 return resource===3?names.filter(name=>name!=='0007_ai_models.sql'):names;
}

/** Caller verifies its deployment target (the CLI uses captureStatus); no discovery or bootstrap here. */
export function aiMigrationTarget(verifiedDatabaseUrl,applicationUrl){
 const target=new URL(verifiedDatabaseUrl),application=new URL(applicationUrl),name=process.env.METAONTOOS_TEST_DATABASE_NAME;
 const expectedName=process.env.NODE_ENV==='test'&&/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(name??'')?name:'postgres';
 if(!['postgres:','postgresql:'].includes(target.protocol)||!['127.0.0.1','localhost'].includes(target.hostname)||target.port!=='56422'||target.pathname!=='/'+expectedName||target.username!=='postgres'||target.search||target.hash||application.search||application.hash||application.port!==target.port||application.pathname!==target.pathname)throw Error('DB_TARGET_REJECTED');
 return expectedName;
}
export async function migrateAi({verifiedDatabaseUrl,adminConfigFile=new URL('../.local/migration-admin.json',import.meta.url),fallbackConfigFile=new URL('../.local/runtime-config.json',import.meta.url)}){
 const config=await readConfig(process.env.METAONTOOS_API_CONFIG||fallbackConfigFile);
 const saved=JSON.parse(await readFile(adminConfigFile,'utf8'));
 if(saved.databaseUrl!==verifiedDatabaseUrl)throw Error('TARGET_DRIFT');
 const expectedName=aiMigrationTarget(verifiedDatabaseUrl,config.databaseUrl);
 const migrations=new Map(await Promise.all(['0005_ai.sql','0006_ai_versions.sql','0007_ai_models.sql','0008_ai_model_calls.sql','0009_ai_employees.sql','0011_ai_runs.sql'].map(async name=>[name,await readFile(new URL('../migrations/'+name,import.meta.url),'utf8')])));
 const admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
 try{await admin.begin(async tx=>{
  const [targetIdentity]=await tx`select current_database() as database,current_user as role`;
  if(targetIdentity.database!==expectedName||targetIdentity.role!=='postgres')throw Error('DB_TARGET_REJECTED');
  await tx`select pg_advisory_xact_lock(672493014)`;
  const [row]=await tx`select state,revision,operator_id from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;
  if(!row)throw Error('AI_WORKSPACE_MISSING');
  if(row.operator_id!==config.operatorId)throw Error('AI_WORKSPACE_MISMATCH');
  if(!Array.isArray(row.state?.resources)||row.state.resources.some(x=>!x||typeof x.id!=='string')||!Number.isSafeInteger(Number(row.revision))||row.state.revision!==Number(row.revision))throw Error('AI_WORKSPACE_INVALID');
  const registered=row.state.resources.filter(x=>x.id==='ai');
  if(registered.length>1||registered.some(x=>x.centre!=='AI'||x.kind!=='configuration'))throw Error('AI_RESOURCE_CONFLICT');
  if(!registered.length&&!Number.isSafeInteger(Number(row.revision)+1))throw Error('AI_WORKSPACE_INVALID');
  // Validate the current workspace before any DDL or data writes. DDL, registration and history commit together.
  const constraints=await tx`select t.relname as table,pg_get_constraintdef(c.oid) as definition,c.convalidated as validated from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace where n.nspname='metaontoos_ai' and (t.relname='resources' and c.conname='resources_kind_check' or t.relname='versions' and c.conname='versions_kind_check')`;
  for(const name of aiMigrationPlan(constraints))await tx.unsafe(migrations.get(name));
  if(!registered.length){const state=structuredClone(row.state);state.resources.push({id:'ai',name:'AI资源',centre:'AI',kind:'configuration'});state.revision=Number(row.revision)+1;state.updatedAt=new Date().toISOString();
   await tx`update metaontoos_shared.workspaces set state=${tx.json(state)},revision=${state.revision} where id=${config.workspaceId}`;
   await tx`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot) values(${config.workspaceId},${state.revision},${state.updatedAt},${config.operatorId},'migration-ai-register','ai',${tx.json(state)})`;
  }
 });}finally{await admin.end();}
}
