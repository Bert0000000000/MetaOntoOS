import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {captureStatus} from './local-target.mjs';
let admin;
try{
 const current=captureStatus(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')),config=JSON.parse(await readFile(new URL('../.local/runtime-config.json',import.meta.url),'utf8'));
 if(saved.databaseUrl!==current.DB_URL)throw Error('TARGET_DRIFT');
 admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
 await admin.begin(async tx=>{
  await tx`select pg_advisory_xact_lock(672493014)`;
  await tx.unsafe(await readFile(new URL('../migrations/0005_ai.sql',import.meta.url),'utf8'));
  const [row]=await tx`select state,revision from metaontoos_shared.workspaces where id=${config.workspaceId} and operator_id=${config.operatorId} for update`;
  if(row){const registered=row.state.resources.find(x=>x.id==='ai');if(registered&&(registered.centre!=='AI'||registered.kind!=='configuration'))throw Error('AI_RESOURCE_CONFLICT');
   if(!registered){const state=structuredClone(row.state);state.resources.push({id:'ai',name:'AI资源',centre:'AI',kind:'configuration'});state.revision=Number(row.revision)+1;state.updatedAt=new Date().toISOString();
    await tx`update metaontoos_shared.workspaces set state=${tx.json(state)},revision=${state.revision} where id=${config.workspaceId}`;
    await tx`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot) values(${config.workspaceId},${state.revision},${state.updatedAt},${config.operatorId},'migration-ai-register','ai',${tx.json(state)})`;
   }
  }
 });console.log('Verified existing Supabase target; AI schema and current workspace registration migrated additively.');
}catch{console.error('AI migration failed; private target details withheld.');process.exitCode=1;}finally{await admin?.end();}
