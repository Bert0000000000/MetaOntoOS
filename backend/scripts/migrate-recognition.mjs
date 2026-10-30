import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {captureStatus} from './local-target.mjs';
import {applyFiles,filesFor} from './migration-manifest.mjs';
let admin;
try {
  const current=captureStatus(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  if(saved.databaseUrl!==current.DB_URL)throw Error('TARGET_DRIFT');
  admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
  await admin.begin(async tx=>{await tx`select pg_advisory_xact_lock(672493013)`;await applyFiles(tx,filesFor('recognition'));});
  console.log('Verified existing Supabase target; private recognition tables migrated without changing existing records.');
}catch{console.error('Recognition migration failed; inspect private target configuration. No credentials emitted.');process.exitCode=1;}
finally{await admin?.end();}
