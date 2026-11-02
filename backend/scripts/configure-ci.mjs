/** Disposable CI fixture only; production/local setup uses verified Supabase configure-local. */
import {mkdir,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {applyFiles,files} from './migration-manifest.mjs';
if(process.env.CI!=='true'||!process.env.METAONTOOS_CI_DATABASE_URL)throw new Error('Explicit disposable CI database configuration is required.');
const adminUrl=new URL(process.env.METAONTOOS_CI_DATABASE_URL);
if(!['127.0.0.1','localhost'].includes(adminUrl.hostname)||adminUrl.port!=='56422'||adminUrl.pathname!=='/postgres'||adminUrl.username!=='postgres')throw new Error('Unexpected CI fixture target.');
const admin=postgres(adminUrl.href,{max:1,onnotice:()=>{}});
try{
  if((await admin`select 1 from pg_namespace where nspname='metaontoos_ontology'`).length)throw new Error('CI fixture must start with no ontology schema.');
  const password=randomBytes(24).toString('hex');
  await admin.unsafe(`CREATE ROLE metaontoos_ontology_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`);
  await applyFiles(admin,files);
  const appUrl=new URL(adminUrl.href);appUrl.username='metaontoos_ontology_app';appUrl.password=password;
  const directory=new URL('../.local/',import.meta.url);await mkdir(directory,{recursive:true});
  await writeFile(new URL('runtime-config.json',directory),JSON.stringify({databaseUrl:appUrl.href,apiToken:randomBytes(32).toString('hex'),vaultKey:randomBytes(32).toString('base64url'),port:3104,workspaceId:'local-ontology',operatorId:'local-operator'}),{mode:0o600});
  await writeFile(new URL('migration-admin.json',directory),JSON.stringify({databaseUrl:adminUrl.href}),{mode:0o600});
  console.log('Disposable CI ontology schema and restricted role configured; private credentials withheld.');
}catch(error){const detail=error instanceof Error?error.message:String(error);console.error('Disposable CI database setup failed: '+detail.slice(0,300));process.exitCode=1;}
finally{await admin.end();}
