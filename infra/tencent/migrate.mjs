/** Transactional, checksum-tracked cloud migrations; no fixture/reset path. */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {files,requiresOriginalBackfill} from '../../backend/scripts/migration-manifest.mjs';
/** The ordered list is the manifest's, not this file's: one list for every entry point. */
export {files};
export async function applyMigrations(tx,app,{stopBefore}={}){
  await tx`select pg_advisory_xact_lock(763521491)`;
  await tx`create schema if not exists metaontoos_deployment`;
  await tx`create table if not exists metaontoos_deployment.migrations(name text primary key,sha256 text not null,applied_at timestamptz not null default now())`;
  const roles=await tx`select * from pg_roles where rolname='metaontoos_ontology_app'`;
  if(!roles.length){
   const password=decodeURIComponent(new URL(app.databaseUrl).password);
   if(!/^[a-f0-9]{64}$/.test(password))throw Error('Invalid restricted role configuration');
   await tx.unsafe(`create role metaontoos_ontology_app login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls password '${password}'`);
  }else if(['rolsuper','rolcreatedb','rolcreaterole','rolinherit','rolreplication','rolbypassrls'].some(flag=>roles[0][flag]))throw Error('Restricted role privileges changed');
  const existing=await tx`select name,sha256 from metaontoos_deployment.migrations`;
  if(existing.some(row=>!files.includes(row.name)))throw Error('Database migrations newer than this release; downgrade requires review');
  for(const name of files){
   if(stopBefore&&name===stopBefore)return {stopped:true};
   const source=await readFile(new URL('../../backend/migrations/'+name,import.meta.url),'utf8');
   const digest=createHash('sha256').update(source.replace(/\r\n/g,'\n')).digest('hex');
   const row=existing.find(row=>row.name===name);
   if(row){if(row.sha256!==digest)throw Error('Applied migration checksum changed: '+name);continue;}
   await tx.unsafe(source);
   await tx`insert into metaontoos_deployment.migrations(name,sha256) values(${name},${digest})`;
  }
  return {stopped:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const require=createRequire(new URL('../../backend/package.json',import.meta.url)),postgres=require('postgres');
 const shared=process.env.METAONTOOS_SHARED_ROOT||'/srv/metaontoos/shared';
 const app=JSON.parse(await readFile(shared+'/backend-config.json','utf8'));
 const config=JSON.parse(await readFile(shared+'/database-admin.json','utf8'));
 const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
 try{
  // `0030` drops the in-database copy of originals and refuses while any row lacks a storage key.
  // Stop before it, move every remaining byte into object storage with a separate connection, then
  // finish. Both batches share the checksum ledger, so a retry resumes without re-applying.
  const boundary=requiresOriginalBackfill[0];
  const first=boundary?await sql.begin(tx=>applyMigrations(tx,app,{stopBefore:boundary})):{stopped:false};
  if(first.stopped){
    const {backfillOriginals}=await import('./originals_backfill.mjs');
    console.log('Originals backfill: '+JSON.stringify(await backfillOriginals({app,admin:config})));
  }
  await sql.begin(tx=>applyMigrations(tx,app));
  console.log('Cloud migrations verified; restricted application role preserved.');
 }finally{await sql.end();}
}
