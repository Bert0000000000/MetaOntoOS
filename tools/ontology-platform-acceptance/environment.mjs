import {execFileSync} from 'node:child_process';
import {readFile,mkdir,writeFile,access} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {inspectRuntime,validateTarget} from '../ontology-g0/runtime.mjs';
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
export const privateRoot=resolve(root,'.local/ontology-platform-acceptance');
const mainRoot='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology';
const containerName='supabase_db_metaontoos';
const fail=()=>{throw new Error('ACCEPTANCE_TARGET_REJECTED');};
export function guardAuthOrigin(value){const u=new URL(value);if(u.protocol!=='https:'||!['127.0.0.1','localhost'].includes(u.hostname)||u.port!=='56421'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)fail();return u.origin;}
export function guardSchema(value){if(typeof value!=='string'||!/^CREATE SCHEMA metaontoos_/m.test(value)||/^[ \t]*(?:\\(?:connect|c)\b|(?:CREATE|ALTER|DROP)\s+(?:ROLE|USER|DATABASE|TABLESPACE)\b|ALTER\s+SYSTEM\b|COPY\s+.*FROM\s+stdin\b)/im.test(value))throw new Error('SCHEMA_DUMP_REJECTED');return value;}
export function guardEnvironment(value){
 if(value.optIn!=='1'||!/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(value.databaseName)||JSON.stringify(value.ports)!=='[56653,56654]'||!Array.isArray(value.existingDatabases)||value.existingDatabases.includes(value.databaseName)||value.existingNamespaceCount!==0)fail();
 for(const [key,role] of [['applicationUrl','metaontoos_ontology_app'],['adminUrl','postgres']]){
  const u=new URL(value[key]);if(!['postgres:','postgresql:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.port!=='56422'||u.pathname!=='/'+value.databaseName||u.username!==role||!u.password||u.search||u.hash)fail();
 }
 if(new URL(value.applicationUrl).hostname!==new URL(value.adminUrl).hostname)fail();
 return value;
}
export function verifyPostgresContainer(c){
 const labels=c.Config?.Labels,ports=c.NetworkSettings?.Ports?.['5432/tcp'];
 if(c.Name!=='/'+containerName||!c.State?.Running||labels?.['com.supabase.cli.project']!=='metaontoos'||labels?.['com.docker.compose.project']!=='metaontoos'||labels?.['com.supabase.cli.workdir']!=='D:\\Hermes\\Runtime\\MetaOntoOS\\desktop'||ports?.length!==1||ports[0].HostIp!=='127.0.0.1'||ports[0].HostPort!=='56422')fail();
 return {id:c.Id,name:containerName,imageId:c.Image};
}
export function targetPsqlArgs(plan){guardEnvironment(plan);return ['exec','-i',containerName,'psql','-X','-U','postgres','-d',plan.databaseName,'-v','ON_ERROR_STOP=1'];}
const docker=(args,input)=>execFileSync('docker',args,{encoding:'utf8',input,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']});
async function absent(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return;throw e;}throw new Error('PRIVATE_FILE_ALREADY_EXISTS');}
export async function freePort(port){if(![56653,56654].includes(port))fail();await new Promise((ok,no)=>{const server=createServer();server.once('error',()=>no(new Error('ACCEPTANCE_PORT_OCCUPIED')));server.listen(port,'127.0.0.1',()=>server.close(ok));});}
const changeDatabase=(url,name)=>{const u=new URL(url);u.pathname='/'+name;return u.href;};
async function json(path){return JSON.parse(await readFile(path,'utf8'));}
export async function namespaceCount(neo4j,namespace){
 validateTarget('neo4j',neo4j.metadata.origin,namespace);
 const response=await fetch(neo4j.metadata.origin+'/db/neo4j/query/v2',{method:'POST',headers:{authorization:'Basic '+Buffer.from(neo4j.credentials.username+':'+neo4j.credentials.password).toString('base64'),'content-type':'application/json'},body:JSON.stringify({statement:'MATCH (n {namespace:$namespace}) RETURN count(n) AS count',parameters:{namespace}})});
 const result=await response.json();if(!response.ok||result.errors?.length)throw new Error('NEO4J_NAMESPACE_CHECK_FAILED');return Number(result.data?.values?.[0]?.[0]);
}
export function canonicalSnapshot(){
 verifyPostgresContainer(JSON.parse(docker(['inspect',containerName]))[0]);
 const statements=docker(['exec',containerName,'psql','-X','-U','postgres','-d','postgres','-At','-c',"SELECT format('SELECT %L AS table_name, count(*) AS rows, md5(coalesce(string_agg(row_hash, %L ORDER BY row_hash),%L)) AS digest FROM (SELECT md5(to_jsonb(t)::text) AS row_hash FROM %I.%I t) s;',schemaname||'.'||tablename,'','',schemaname,tablename) FROM pg_tables WHERE schemaname LIKE 'metaontoos\\_%' ESCAPE '\\' ORDER BY schemaname,tablename"]);
 const rows=docker(['exec','-i',containerName,'psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1'],statements).trim().split(/\r?\n/).filter(Boolean);
 return {capturedAt:new Date().toISOString(),tables:rows.map(line=>{const [table,count,digest]=line.split('|');return {table,count:Number(count),digest};})};
}
export async function prepare(){
 if(process.env.METAONTOOS_PLATFORM_ACCEPTANCE!=='1')fail();
 if(resolve(root)===resolve(mainRoot))fail();
 await Promise.all([freePort(56653),freePort(56654)]);
 for(const path of ['backend/.local/runtime-config.json','backend/.local/migration-admin.json','.local/ontology-platform-acceptance/plan.private.json'])await absent(resolve(root,path));
 // Resolve the canonical main configuration, never the stale checkout defaults.
 const development=await json(resolve(mainRoot,'development.json'));
 if(typeof development.runtimeRoot!=='string')throw new Error('CANONICAL_RUNTIME_ROOT_MISSING');
 const base=await json(resolve(development.runtimeRoot,'backend-config.json'));
 const [pg]=JSON.parse(docker(['inspect',containerName]));const postgres=verifyPostgresContainer(pg);
 let sourceAdmin;
 try{sourceAdmin=(await json(resolve(mainRoot,'backend/.local/migration-admin.json'))).databaseUrl;}catch(e){if(e.code!=='ENOENT')throw e;const password=pg.Config.Env.find(v=>v.startsWith('POSTGRES_PASSWORD='))?.slice(18);if(!password)throw new Error('VERIFIED_ADMIN_CREDENTIAL_MISSING');const u=new URL(base.databaseUrl);u.username='postgres';u.password=password;sourceAdmin=u.href;}
 for(const [url,role] of [[base.databaseUrl,'metaontoos_ontology_app'],[sourceAdmin,'postgres']]){const u=new URL(url);if(u.pathname!=='/postgres'||u.username!==role||!['127.0.0.1','localhost'].includes(u.hostname)||u.port!=='56422'||u.search||u.hash)fail();}
 if(new URL(base.databaseUrl).hostname!==new URL(sourceAdmin).hostname)fail();
 const neo4j=inspectRuntime('neo4j'),suffix=randomBytes(5).toString('hex'),databaseName='metaontoos_personal_ai_'+suffix,namespace='g2_'+suffix;
 const existingNamespaceCount=await namespaceCount(neo4j,namespace);
 const existingDatabases=docker(['exec',containerName,'psql','-X','-U','postgres','-d','postgres','-At','-c','SELECT datname FROM pg_database']).trim().split(/\r?\n/);
 const plan=guardEnvironment({optIn:'1',databaseName,applicationUrl:changeDatabase(base.databaseUrl,databaseName),adminUrl:changeDatabase(sourceAdmin,databaseName),ports:[56653,56654],existingDatabases,existingNamespaceCount});
 if(!base.auth)throw new Error('ACTUAL_GOTRUE_CONFIG_REQUIRED');
 guardAuthOrigin(base.auth.url);
 const bootstrapToken=randomBytes(32).toString('base64url'),password='G2!'+randomBytes(24).toString('base64url')+'a1';
 const common={databaseUrl:plan.applicationUrl,apiToken:randomBytes(32).toString('base64url'),vaultKey:randomBytes(32).toString('base64url'),workspaceId:'g2_test_'+suffix,operatorId:'g2_admin',port:56654,webOrigin:'http://127.0.0.1:56653'};
 const ui={...common,workspaceId:'g2_ui_'+suffix,auth:{...base.auth,bootstrapEmail:`g2-admin-${suffix}@example.com`,bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')},ontologyKernel:{provider:'neo4j',origin:neo4j.metadata.origin,...neo4j.credentials,namespace}};
 await mkdir(privateRoot,{recursive:true});
 const privatePlan={plan,baseline:common,ui,credentials:{adminEmail:ui.auth.bootstrapEmail,readerEmail:`g2-reader-${suffix}@example.com`,deniedEmail:`g2-denied-${suffix}@example.com`,password,bootstrapToken},runtime:{postgres,neo4j:neo4j.metadata}};
 await writeFile(resolve(privateRoot,'plan.private.json'),JSON.stringify(privatePlan,null,2),{flag:'wx'});
 const metadata={databaseName,namespace,ports:plan.ports,runtime:privatePlan.runtime,status:'prepared-no-database-created'};
 await writeFile(resolve(privateRoot,'prepare.json'),JSON.stringify(metadata,null,2),{flag:'wx'});return metadata;
}
export async function provision(){
 if(process.env.METAONTOOS_PLATFORM_ACCEPTANCE!=='1'||process.env.METAONTOOS_PLATFORM_PROVISION_REVIEWED!=='1')fail();
 const saved=await json(resolve(privateRoot,'plan.private.json')),plan=saved.plan;
 guardAuthOrigin(saved.ui.auth.url);if(saved.ui.workspaceId===saved.baseline.workspaceId)fail();
 const pg=verifyPostgresContainer(JSON.parse(docker(['inspect',containerName]))[0]),neo4j=inspectRuntime('neo4j');
 if(pg.id!==saved.runtime.postgres.id||neo4j.metadata.id!==saved.runtime.neo4j.id)fail();
 plan.existingNamespaceCount=await namespaceCount(neo4j,saved.ui.ontologyKernel.namespace);
 plan.existingDatabases=docker(['exec',containerName,'psql','-X','-U','postgres','-d','postgres','-At','-c','SELECT datname FROM pg_database']).trim().split(/\r?\n/);guardEnvironment(plan);
 for(const path of ['backend/.local/runtime-config.json','backend/.local/migration-admin.json'])await absent(resolve(root,path));
 await Promise.all([freePort(56653),freePort(56654)]);
 const schema=guardSchema(docker(['exec',containerName,'pg_dump','-U','postgres','-d','postgres','--schema-only','--no-owner','--schema=metaontoos_*']));
 await writeFile(resolve(privateRoot,'schema.private.sql'),schema,{flag:'wx'});
 // This is the sole cluster-level write. All schema writes below explicitly select the new database.
 docker(['exec',containerName,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',`CREATE DATABASE "${plan.databaseName}"`]);
 docker(targetPsqlArgs(plan),schema);
 const countsSql=docker([...targetPsqlArgs(plan),'-At','-c',"SELECT format('SELECT %L, count(*) FROM %I.%I;',schemaname||'.'||tablename,schemaname,tablename) FROM pg_tables WHERE schemaname LIKE 'metaontoos\\_%' ESCAPE '\\' ORDER BY schemaname,tablename"]);
 const counts=docker([...targetPsqlArgs(plan),'-At'],countsSql).trim().split(/\r?\n/).filter(Boolean).map(line=>{const [table,count]=line.split('|');return {table,count:Number(count)};});
 if(!counts.length||counts.some(row=>row.count!==0))throw new Error('FRESH_DATABASE_NOT_EMPTY');
 const role=docker([...targetPsqlArgs(plan),'-At','-c',"SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='metaontoos_ontology_app'"]).trim();if(role!=='f|f')throw new Error('APPLICATION_ROLE_UNSAFE');
 await mkdir(resolve(root,'backend/.local'),{recursive:true});
 for(const [path,value] of [['backend/.local/runtime-config.json',saved.baseline],['backend/.local/migration-admin.json',{databaseUrl:plan.adminUrl}],['.local/ontology-platform-acceptance/ui-config.private.json',saved.ui],['.local/ontology-platform-acceptance/accounts.private.json',saved.credentials]])await writeFile(resolve(root,path),JSON.stringify(value,null,2),{flag:'wx'});
 const result={databaseName:plan.databaseName,status:'schema-only-provisioned',schemaSha256:createHash('sha256').update(schema).digest('hex'),schemaBytes:Buffer.byteLength(schema),tables:counts,applicationRole:{superuser:false,bypassRls:false}};await writeFile(resolve(privateRoot,'provision.json'),JSON.stringify(result,null,2),{flag:'wx'});return result;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const command=process.argv[2];if(command==='prepare')console.log(JSON.stringify(await prepare()));else if(command==='provision')console.log(JSON.stringify(await provision()));else throw new Error('Use prepare or provision');}
 catch(error){console.error(error instanceof Error&&/^[A-Z_]+$/.test(error.message)?error.message:'ACCEPTANCE_ENVIRONMENT_FAILED (private details withheld)');process.exitCode=1;}
}
