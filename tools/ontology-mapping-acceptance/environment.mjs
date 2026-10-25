import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {guardPlan,guardEffective,guardMigration,freePort,databaseName,guardCheckout,guardAttestation,atomicMigration} from './safety.mjs';
import {verifyPostgresContainer,namespaceCount,canonicalSnapshot} from '../ontology-platform-acceptance/environment.mjs';
import {inspectRuntime} from '../ontology-g0/runtime.mjs';
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),privateRoot=resolve(root,'.local/ontology-mapping-acceptance'),configPath=resolve(privateRoot,'config.private.json');
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=async path=>JSON.parse(await readFile(path,'utf8'));
export const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
const docker=(args,input)=>execFileSync('docker',args,{encoding:'utf8',input,maxBuffer:32*1024*1024,stdio:['pipe','pipe','pipe']});
function optIn(){assert.equal(process.env.METAONTOOS_MAPPING_ACCEPTANCE,'1','MAPPING_ACCEPTANCE_REJECTED');guardCheckout(root);}
const pgArgs=['exec','-i','supabase_db_metaontoos','psql','-X','-U','postgres','-d',databaseName,'-At','-v','ON_ERROR_STOP=1'];
function liveRuntime(){const postgres=verifyPostgresContainer(JSON.parse(docker(['inspect','supabase_db_metaontoos']))[0]),neo4j=inspectRuntime('neo4j');const role=docker([...pgArgs,'-c',"SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='metaontoos_ontology_app'"]).trim();assert.equal(role,'f|f','MAPPING_ROLE_REJECTED');return {postgres,neo4j:neo4j.metadata,applicationRole:{superuser:false,bypassRls:false}};}
export async function loadEnvironment(permit){optIn();const saved=await json(resolve(privateRoot,'plan.private.json')),bytes=await readFile(configPath);guardEffective(saved.plan,saved.config,JSON.parse(bytes),liveRuntime(),sha(bytes),permit);return saved;}
export async function guardedSql(sql){await loadEnvironment();return docker(pgArgs,sql);}
export async function prepare(){
 optIn();await Promise.all([56656,56657,56658].map(freePort));
 const oldBytes=await readFile(resolve(root,'.local/ontology-platform-acceptance/plan.private.json')),old=JSON.parse(oldBytes),runtime=liveRuntime();assert.equal(old.plan.databaseName,databaseName);assert.equal(runtime.postgres.id,old.runtime.postgres.id);assert.equal(runtime.neo4j.id,old.runtime.neo4j.id);
 const suffix=randomBytes(5).toString('hex'),workspaceId='g3_mapping_'+suffix,namespace=workspaceId,bootstrapToken=randomBytes(32).toString('base64url');
 assert.equal(await namespaceCount(inspectRuntime('neo4j'),namespace),0);
 const count=docker([...pgArgs,'-c',`SELECT count(*) FROM metaontoos_shared.workspaces WHERE id='${workspaceId}'`]).trim();assert.equal(count,'0');
 const credentials={adminEmail:'g3-admin-'+suffix+'@example.com',readerEmail:'g3-reader-'+suffix+'@example.com',deniedEmail:'g3-denied-'+suffix+'@example.com',password:'G3!'+randomBytes(24).toString('base64url')+'a1',bootstrapToken};
 const config={databaseUrl:old.plan.applicationUrl,apiToken:randomBytes(32).toString('base64url'),vaultKey:randomBytes(32).toString('base64url'),workspaceId,operatorId:'g3_admin',port:56657,webOrigin:'http://127.0.0.1:56656',auth:{...old.ui.auth,bootstrapEmail:credentials.adminEmail,bootstrapTokenHash:sha(bootstrapToken)},ontologyKernel:{...old.ui.ontologyKernel,namespace},dataNetwork:{allowedOrigins:[{origin:'http://127.0.0.1:56658',addresses:['127.0.0.1']}]}};
 const bytes=JSON.stringify(config,null,2),plan=guardPlan({databaseName,applicationUrl:old.plan.applicationUrl,adminUrl:old.plan.adminUrl,suffix,workspaceId,namespace,ports:[56656,56657,56658],runtime,configSha256:sha(bytes)});guardEffective(plan,config,config,runtime,sha(bytes));
 await mkdir(privateRoot,{recursive:true});await writeFile(resolve(privateRoot,'plan.private.json'),JSON.stringify({plan,config,credentials,oldPlanSha256:sha(oldBytes)},null,2),{flag:'wx'});await writeFile(configPath,bytes,{flag:'wx'});
 await writeFile(resolve(privateRoot,'canonical-before.json'),JSON.stringify(canonicalSnapshot(),null,2),{flag:'wx'});
 const receipt={databaseName,workspaceId,namespace,runtime,configSha256:sha(bytes),namespaceCount:0,workspaceCount:0,status:'prepared-no-schema-write'};await writeFile(resolve(privateRoot,'prepare.json'),JSON.stringify(receipt,null,2),{flag:'wx'});return receipt;
}
export async function migrate(){
 const saved=await loadEnvironment(),sql=guardMigration('0017_data_mapping.sql',await readFile(resolve(root,'backend/migrations/0017_data_mapping.sql'),'utf8'));
 const review=await json(resolve(privateRoot,'migration-review.json'));guardAttestation(review,{schemaSha256:sha(sql),databaseName,helperSha256:sha(await readFile(fileURLToPath(import.meta.url))),guardSha256:sha(await readFile(new URL('./safety.mjs',import.meta.url)))});
 const before=canonicalSnapshot();await writeFile(resolve(privateRoot,'migration-before-'+stamp()+'.json'),JSON.stringify(before,null,2));
 let result;try{result=await guardedSql(atomicMigration(sql));}catch{await writeFile(resolve(privateRoot,'migration-failed-'+stamp()+'.json'),JSON.stringify({databaseName,schemaSha256:sha(sql),status:'failed-completion-not-confirmed',at:new Date().toISOString()},null,2));throw Error('MAPPING_MIGRATION_FAILED');}const after=canonicalSnapshot();assert.deepEqual(after.tables,before.tables,'FORMAL_DATABASE_CHANGED');
 const report={databaseName,workspaceId:saved.plan.workspaceId,schemaSha256:sha(sql),output:result,formalTablesUnchanged:true,at:new Date().toISOString()};await writeFile(resolve(privateRoot,'migration-'+stamp()+'.json'),JSON.stringify(report,null,2));return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{const c=process.argv[2];if(c==='prepare')console.log(JSON.stringify(await prepare()));else if(c==='migrate')console.log(JSON.stringify(await migrate()));else if(c==='verify')console.log(JSON.stringify({verified:(await loadEnvironment()).plan.workspaceId}));else throw Error('COMMAND_REJECTED');}catch(e){console.error(e.message?.match(/^[A-Z_]+$/)?.[0]??'MAPPING_ENVIRONMENT_FAILED (details withheld)');process.exitCode=1;}}
