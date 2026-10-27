/** Transactional, checksum-tracked cloud migrations; no fixture/reset path. */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
export const files=['0001_ontology.sql','0002_shared.sql','0003_identity.sql','0004_recognition.sql','0005_personal_ai.sql','0005_ai.sql','0006_ai_versions.sql','0007_native_credentials.sql','0007_ai_models.sql','0008_ai_model_calls.sql','0009_ai_employees.sql','0010_recognition_data.sql','0011_ai_runs.sql','0012_recognition_upload_requests.sql','0013_recognition_instance_indexes.sql','0014_data_assets.sql','0015_data_integration.sql','0015_object_state.sql','0016_application.sql','0017_data_mapping.sql'];
export async function applyMigrations(tx,app){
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
   const source=await readFile(new URL('../../backend/migrations/'+name,import.meta.url),'utf8');
   const digest=createHash('sha256').update(source.replace(/\r\n/g,'\n')).digest('hex');
   const row=existing.find(row=>row.name===name);
   if(row){if(row.sha256!==digest)throw Error('Applied migration checksum changed: '+name);continue;}
   await tx.unsafe(source);
   await tx`insert into metaontoos_deployment.migrations(name,sha256) values(${name},${digest})`;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const require=createRequire(new URL('../../backend/package.json',import.meta.url)),postgres=require('postgres');
 const shared=process.env.METAONTOOS_SHARED_ROOT||'/srv/metaontoos/shared';
 const app=JSON.parse(await readFile(shared+'/backend-config.json','utf8'));
 const config=JSON.parse(await readFile(shared+'/database-admin.json','utf8'));
 const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
 try{
  await sql.begin(tx=>applyMigrations(tx,app));
  console.log('Cloud migrations verified; restricted application role preserved.');
 }finally{await sql.end();}
}
