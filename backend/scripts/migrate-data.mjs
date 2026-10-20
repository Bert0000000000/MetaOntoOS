import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {captureStatus} from './local-target.mjs';
let admin;
try{
  const current=captureStatus(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  if(saved.databaseUrl!==current.DB_URL)throw new Error('TARGET_DRIFT');
  admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
  await admin.begin(async tx=>{await tx`select pg_advisory_xact_lock(672493014)`;for(const name of ['0014_data_assets.sql','0015_data_integration.sql'])await tx.unsafe(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));});
  console.log('Verified existing Supabase target; data assets and integration schema prepared without copying or rewriting existing file data.');
}catch{console.error('Data migration failed; inspect private target configuration. No credentials emitted.');process.exitCode=1;}
finally{await admin?.end();}
