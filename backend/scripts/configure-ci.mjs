/** Disposable CI fixture only; production/local setup uses verified Supabase configure-local. */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
if(process.env.CI!=='true'||!process.env.METAONTOOS_CI_DATABASE_URL)throw new Error('Explicit disposable CI database configuration is required.');
const adminUrl=new URL(process.env.METAONTOOS_CI_DATABASE_URL);
if(!['127.0.0.1','localhost'].includes(adminUrl.hostname)||adminUrl.port!=='56422'||adminUrl.pathname!=='/postgres'||adminUrl.username!=='postgres')throw new Error('Unexpected CI fixture target.');
const admin=postgres(adminUrl.href,{max:1,onnotice:()=>{}});
try{
  if((await admin`select 1 from pg_namespace where nspname='metaontoos_ontology'`).length)throw new Error('CI fixture must start with no ontology schema.');
  const password=randomBytes(24).toString('hex');
  await admin.unsafe(`CREATE ROLE metaontoos_ontology_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`);
  await admin.unsafe(await readFile(new URL('../migrations/0001_ontology.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0002_shared.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0003_identity.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0004_recognition.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0010_recognition_data.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0005_personal_ai.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0005_ai.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0006_ai_versions.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0007_native_credentials.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0007_ai_models.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0008_ai_model_calls.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0009_ai_employees.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0011_ai_runs.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0012_recognition_upload_requests.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0013_recognition_instance_indexes.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0014_data_assets.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0015_data_integration.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0015_object_state.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0016_application.sql',import.meta.url),'utf8'));
  await admin.unsafe(await readFile(new URL('../migrations/0017_data_mapping.sql',import.meta.url),'utf8'));
  const appUrl=new URL(adminUrl.href);appUrl.username='metaontoos_ontology_app';appUrl.password=password;
  const directory=new URL('../.local/',import.meta.url);await mkdir(directory,{recursive:true});
  await writeFile(new URL('runtime-config.json',directory),JSON.stringify({databaseUrl:appUrl.href,apiToken:randomBytes(32).toString('hex'),vaultKey:randomBytes(32).toString('base64url'),port:3104,workspaceId:'local-ontology',operatorId:'local-operator'}),{mode:0o600});
  await writeFile(new URL('migration-admin.json',directory),JSON.stringify({databaseUrl:adminUrl.href}),{mode:0o600});
  console.log('Disposable CI ontology schema and restricted role configured; private credentials withheld.');
}catch{console.error('Disposable CI database setup failed; private details withheld.');process.exitCode=1;}
finally{await admin.end();}
