import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {guardPlan,guardEffective,freePort,databaseName,guardCheckout} from './safety.mjs';
import {verifyPostgresContainer,namespaceCount,canonicalSnapshot} from '../ontology-platform-acceptance/environment.mjs';
import {inspectRuntime} from '../ontology-g0/runtime.mjs';
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),privateRoot=resolve(root,'.local/ontology-model-acceptance'),configPath=resolve(privateRoot,'config.private.json');
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=async path=>JSON.parse(await readFile(path,'utf8'));
export const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
const docker=(args,input)=>execFileSync('docker',args,{encoding:'utf8',input,maxBuffer:32*1024*1024,stdio:['pipe','pipe','pipe']});
function optIn(){assert.equal(process.env.METAONTOOS_MODEL_ACCEPTANCE,'1','MODEL_ACCEPTANCE_REJECTED');guardCheckout(root);}
const pgArgs=['exec','-i','supabase_db_metaontoos','psql','-X','-U','postgres','-d',databaseName,'-At','-v','ON_ERROR_STOP=1'];
function liveRuntime(){
 const c=JSON.parse(docker(['inspect','supabase_db_metaontoos']))[0],postgres={...verifyPostgresContainer(c),mounts:c.Mounts.map(m=>({type:m.Type,name:m.Name,source:m.Source,destination:m.Destination})).sort((a,b)=>a.destination.localeCompare(b.destination))};
 assert.ok(postgres.mounts.some(m=>m.type==='volume'&&m.destination==='/var/lib/postgresql/data'),'POSTGRES_VOLUME_REJECTED');
 const neo4j=inspectRuntime('neo4j');assert.equal(docker([...pgArgs,'-c',"SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='metaontoos_ontology_app'"]).trim(),'f|f','MODEL_ROLE_REJECTED');
 return {postgres,neo4j:neo4j.metadata,applicationRole:{superuser:false,bypassRls:false}};
}
export async function loadEnvironment(){optIn();const saved=await json(resolve(privateRoot,'plan.private.json')),bytes=await readFile(configPath);guardEffective(saved.plan,saved.config,JSON.parse(bytes),liveRuntime(),sha(bytes));return saved;}
export async function prepare(){
 optIn();await Promise.all([56660,56661,56662].map(freePort));
 const oldBytes=await readFile(resolve(root,'.local/ontology-platform-acceptance/plan.private.json')),old=JSON.parse(oldBytes),mappingBytes=await readFile(resolve(root,'.local/ontology-mapping-acceptance/plan.private.json')),runtime=liveRuntime();
 assert.equal(old.plan.databaseName,databaseName);assert.equal(runtime.postgres.id,old.runtime.postgres.id);assert.equal(runtime.neo4j.id,old.runtime.neo4j.id);
 const suffix=randomBytes(5).toString('hex'),workspaceId='g4_model_'+suffix,namespace=workspaceId,bootstrapToken=randomBytes(32).toString('base64url');
 assert.equal(await namespaceCount(inspectRuntime('neo4j'),namespace),0);
 assert.equal(docker([...pgArgs,'-c',`SELECT count(*) FROM metaontoos_shared.workspaces WHERE id='${workspaceId}'`]).trim(),'0');
 const credentials={adminEmail:'g4-admin-'+suffix+'@example.com',readerEmail:'g4-reader-'+suffix+'@example.com',password:'G4!'+randomBytes(24).toString('base64url')+'a1',bootstrapToken};
 const config={databaseUrl:old.plan.applicationUrl,apiToken:randomBytes(32).toString('base64url'),vaultKey:randomBytes(32).toString('base64url'),workspaceId,operatorId:'g4_admin',port:56661,webOrigin:'http://127.0.0.1:56660',auth:{...old.ui.auth,bootstrapEmail:credentials.adminEmail,bootstrapTokenHash:sha(bootstrapToken)},ontologyKernel:{...old.ui.ontologyKernel,namespace},dataNetwork:{allowedOrigins:[{origin:'http://127.0.0.1:56662',addresses:['127.0.0.1']}]}};
 const bytes=JSON.stringify(config,null,2),plan=guardPlan({databaseName,applicationUrl:old.plan.applicationUrl,adminUrl:old.plan.adminUrl,suffix,workspaceId,namespace,ports:[56660,56661,56662],runtime,configSha256:sha(bytes)});guardEffective(plan,config,config,runtime,sha(bytes));
 await mkdir(privateRoot,{recursive:true});
 const canonical=canonicalSnapshot();assert.equal(canonical.tables.length,41);
 const preservedPaths=['.local/ontology-platform-acceptance/plan.private.json','.local/ontology-platform-acceptance/ui-config.private.json','.local/ontology-platform-acceptance/processes.private.json','.local/ontology-mapping-acceptance/plan.private.json','.local/ontology-mapping-acceptance/config.private.json','.local/ontology-mapping-acceptance/processes.private.json','.local/ontology-model-acceptance/controller-prereq.json'];
 const preserved=[];for(const path of preservedPaths)preserved.push({path,sha256:sha(await readFile(resolve(root,path)))});
 await writeFile(resolve(privateRoot,'plan.private.json'),JSON.stringify({plan,config,credentials,oldPlanSha256:sha(oldBytes),oldMappingPlanSha256:sha(mappingBytes)},null,2),{flag:'wx'});
 await writeFile(configPath,bytes,{flag:'wx'});await writeFile(resolve(privateRoot,'canonical-before.json'),JSON.stringify(canonical,null,2),{flag:'wx'});await writeFile(resolve(privateRoot,'preserved-before.json'),JSON.stringify(preserved,null,2),{flag:'wx'});
 const receipt={databaseName,workspaceId,namespace,runtime,configSha256:sha(bytes),namespaceCount:0,workspaceCount:0,status:'prepared-no-schema-write'};await writeFile(resolve(privateRoot,'prepare.json'),JSON.stringify(receipt,null,2),{flag:'wx'});return {status:receipt.status,workspaceId};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{if(process.argv[2]==='prepare')console.log(JSON.stringify(await prepare()));else if(process.argv[2]==='verify')console.log(JSON.stringify({verified:(await loadEnvironment()).plan.workspaceId}));else throw Error('COMMAND_REJECTED');}catch(e){console.error(/^[A-Z_]+$/.test(e.message)?e.message:'MODEL_ENVIRONMENT_FAILED (details withheld)');process.exitCode=1;}}
