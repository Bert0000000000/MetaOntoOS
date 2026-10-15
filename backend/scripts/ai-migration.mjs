import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';

/** Caller verifies its deployment target (the CLI uses captureStatus); no discovery or bootstrap here. */
export async function migrateAi({verifiedDatabaseUrl,adminConfigFile=new URL('../.local/migration-admin.json',import.meta.url),fallbackConfigFile=new URL('../.local/runtime-config.json',import.meta.url)}){
 const config=await readConfig(process.env.METAONTOOS_API_CONFIG||fallbackConfigFile);
 const saved=JSON.parse(await readFile(adminConfigFile,'utf8'));
 if(saved.databaseUrl!==verifiedDatabaseUrl)throw Error('TARGET_DRIFT');
 const target=new URL(verifiedDatabaseUrl),application=new URL(config.databaseUrl);
 if(!['postgres:','postgresql:'].includes(target.protocol)||!['127.0.0.1','localhost'].includes(target.hostname)||target.port!=='56422'||target.pathname!=='/postgres'||target.username!=='postgres'||target.search||target.hash||application.search||application.hash||application.port!==target.port||application.pathname!==target.pathname)throw Error('DB_TARGET_REJECTED');
 const migrations=await Promise.all(['0005_ai.sql','0006_ai_versions.sql','0007_ai_models.sql','0008_ai_model_calls.sql'].map(name=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8')));
 const admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
 try{await admin.begin(async tx=>{
  const [targetIdentity]=await tx`select current_database() as database,current_user as role`;
  if(targetIdentity.database!=='postgres'||targetIdentity.role!=='postgres')throw Error('DB_TARGET_REJECTED');
  await tx`select pg_advisory_xact_lock(672493014)`;
  const [row]=await tx`select state,revision,operator_id from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;
  if(!row)throw Error('AI_WORKSPACE_MISSING');
  if(row.operator_id!==config.operatorId)throw Error('AI_WORKSPACE_MISMATCH');
  if(!Array.isArray(row.state?.resources)||row.state.resources.some(x=>!x||typeof x.id!=='string')||!Number.isSafeInteger(Number(row.revision))||row.state.revision!==Number(row.revision))throw Error('AI_WORKSPACE_INVALID');
  const registered=row.state.resources.filter(x=>x.id==='ai');
  if(registered.length>1||registered.some(x=>x.centre!=='AI'||x.kind!=='configuration'))throw Error('AI_RESOURCE_CONFLICT');
  if(!registered.length&&!Number.isSafeInteger(Number(row.revision)+1))throw Error('AI_WORKSPACE_INVALID');
  // Validate the current workspace before any DDL or data writes. DDL, registration and history commit together.
  for(const migration of migrations)await tx.unsafe(migration);
  if(!registered.length){const state=structuredClone(row.state);state.resources.push({id:'ai',name:'AI资源',centre:'AI',kind:'configuration'});state.revision=Number(row.revision)+1;state.updatedAt=new Date().toISOString();
   await tx`update metaontoos_shared.workspaces set state=${tx.json(state)},revision=${state.revision} where id=${config.workspaceId}`;
   await tx`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot) values(${config.workspaceId},${state.revision},${state.updatedAt},${config.operatorId},'migration-ai-register','ai',${tx.json(state)})`;
  }
 });}finally{await admin.end();}
}
