import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {captureStatus} from './local-target.mjs';
let admin;
try{
 const current=captureStatus(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 if(saved.databaseUrl!==current.DB_URL)throw Error('TARGET_DRIFT');
 admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
 await admin.begin(async tx=>{await tx`select pg_advisory_xact_lock(672493014)`;for(const name of ['0005_personal_ai.sql','0007_native_credentials.sql'])await tx.unsafe(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));});
 console.log('Verified existing target; personal AI account schema migrated without resetting data.');
}catch{console.error('Personal AI migration failed; inspect private target configuration. No credentials emitted.');process.exitCode=1;}
finally{await admin?.end();}
