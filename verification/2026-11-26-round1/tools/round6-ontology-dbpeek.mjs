// Read-only PostgreSQL peek for round-6 ontology acceptance (workspace revision + sync intents).
// Does not write. Used to pin the `revision` that POST /api/ontology/model/publish requires.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire('D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/backend/package.json');
const postgres=require('postgres');
const here=dirname(fileURLToPath(import.meta.url));
const out=resolve(here,'..','acceptance','round6-probes','ontology');
await mkdir(out,{recursive:true});
const config=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const sql=postgres(config.databaseUrl,{max:2,onnotice:()=>{}});
const result={probedAt:new Date().toISOString(),workspaces:null,intents:null,draftsTable:null};
try{
 result.columns=await sql`select column_name from information_schema.columns where table_schema='metaontoos_ontology' and table_name='workspaces' order by ordinal_position`;
 await sql`select set_config('metaontoos.workspace_id','local-ontology',false),set_config('metaontoos.operator_id','local-operator',false)`;
 result.workspaces=await sql`select id,revision from metaontoos_ontology.workspaces`;
 result.history=await sql`select revision,snapshot->>'updatedAt' as updated_at from metaontoos_ontology.model_history order by revision desc limit 5`;
 result.intents=await sql`select workspace_id,revision,status,left(digest,16) as digest16 from metaontoos_ontology.model_sync_intents order by revision desc limit 8`;
 result.draftsTable=await sql`select count(*)::int as n from metaontoos_ontology.drafts`;
}catch(e){result.error=String(e?.message??e);}
await writeFile(resolve(out,'_pgpeek.json'),JSON.stringify(result,null,2)+'\n','utf8');
console.log(JSON.stringify(result,null,2));
await sql.end();
