import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {ObjectStore} from '../src/storage/object-store.ts';

/**
 * Backfills `metaontoos_storage.objects` from attachments externalised before the registry was
 * wired. Idempotent: an existing (workspace, sha256) row is left untouched.
 *
 * Uses the local admin connection because a global scan crosses every workspace policy; the
 * object store supplies the size, which attachments never stored.
 */
const config=await readConfig();
if(!config.objectStorage){console.error('objectStorage is not configured; nothing to backfill.');process.exit(1);}
const admin=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const store=new ObjectStore(config.objectStorage),sql=postgres(admin.databaseUrl,{max:1,onnotice:()=>{}});
const rows=await sql`select workspace_id,sha256,storage_key from metaontoos_ontology.recognition_attachments where storage_key is not null and sha256 is not null` as unknown as {workspace_id:string;sha256:string;storage_key:string}[];
let inserted=0,existing=0,missing=0;const seen=new Set<string>();
for(const row of rows){
 const key=row.workspace_id+'\u0000'+row.sha256;
 if(seen.has(key)){existing++;continue;}
 seen.add(key);
 let bytes;
 try{bytes=await store.get(row.workspace_id,row.sha256);}
 catch(error){try{bytes=await store.get(row.workspace_id,row.sha256);}catch{console.error('object fetch failed',row.workspace_id,row.sha256,(error as Error).message);missing++;continue;}}
 if(!bytes){console.error('object missing from storage',row.workspace_id,row.sha256);missing++;continue;}
 const written=await sql`insert into metaontoos_storage.objects(workspace_id,sha256,size,content_type,storage_key) values(${row.workspace_id},${row.sha256},${bytes.length},'application/octet-stream',${row.storage_key}) on conflict (workspace_id,sha256) do nothing returning sha256` as unknown as unknown[];
 if(written.length)inserted++;else existing++;
}
console.log(JSON.stringify({attachments:rows.length,distinct:seen.size,inserted,existing,missing}));
await sql.end();
