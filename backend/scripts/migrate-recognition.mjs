import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {captureStatus} from './local-target.mjs';
let admin;
try {
  const current=captureStatus(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  if(saved.databaseUrl!==current.DB_URL)throw Error('TARGET_DRIFT');
  admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
  await admin.begin(async tx=>{await tx`select pg_advisory_xact_lock(672493013)`;for(const name of ['0004_recognition.sql','0010_recognition_data.sql','0012_recognition_upload_requests.sql','0013_recognition_instance_indexes.sql'])await tx.unsafe(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));});
  console.log('Verified existing Supabase target; private recognition tables migrated without changing existing records.');
}catch{console.error('Recognition migration failed; inspect private target configuration. No credentials emitted.');process.exitCode=1;}
finally{await admin?.end();}
