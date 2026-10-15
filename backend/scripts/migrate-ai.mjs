import {captureStatus} from './local-target.mjs';
import {migrateAi} from './ai-migration.mjs';
try{
 const current=captureStatus();
 await migrateAi({verifiedDatabaseUrl:current.DB_URL});
 console.log('Verified existing Supabase target; AI schema and current workspace registration migrated additively.');
}catch{console.error('AI migration failed; private target details withheld.');process.exitCode=1;}
