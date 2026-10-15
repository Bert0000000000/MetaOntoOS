// Temporary owned host for real local Supabase acceptance. Never runs the root dev runner.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {dshRuntimePatch} from '../src/dsh-runtime-patch.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url)),integration=resolve(root,'integrations/dsh-workbench');
if(process.env.CI==='true')throw Error('Local runner must not use CI mutation bypass.');
const base=resolve(integration,'.local/modeling-acceptance');await mkdir(base,{recursive:true});
const source=JSON.parse(await readFile(process.env.METAONTOOS_MODELING_BASE_CONFIG||resolve(root,'backend/.local/runtime-config.json'),'utf8'));
const adminConfig=JSON.parse(await readFile(resolve(root,'backend/.local/migration-admin.json'),'utf8'));
const require=createRequire(resolve(root,'backend/package.json')),postgres=require('postgres');
const db=new URL(source.databaseUrl);assert.equal(db.hostname,'127.0.0.1');assert.equal(db.port,'56422');assert.equal(db.username,'metaontoos_ontology_app');
const workspaceId='test-modeling-ui-'+randomUUID(),config={databaseUrl:source.databaseUrl,apiToken:randomBytes(36).toString('base64url'),vaultKey:randomBytes(32).toString('base64url'),operatorId:source.operatorId,workspaceId,port:3114};
const configFile=resolve(base,'api-config.json'),output=resolve(base,'evidence'),receipt=resolve(base,'runtime.json');await mkdir(output,{recursive:true});
const sql=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),children=[];
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const tables=['metaontoos_ontology.workspaces','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_shared.workspaces','metaontoos_shared.history','metaontoos_shared.secrets','auth.users','storage.objects'];
async function inventory(){const out={};for(const table of tables){const rows=await sql.unsafe(`select to_jsonb(t) as row from ${table} t order by to_jsonb(t)::text`);out[table]={count:rows.length,sha256:hash(rows)};}return out;}
const before=await inventory();await writeFile(resolve(output,'preservation-before.json'),JSON.stringify(before,null,2));
const env={...process.env,METAONTOOS_API_CONFIG:configFile,METAONTOOS_ONTOLOGY_CONFIG:configFile,METAONTOOS_RUNTIME_FILE:receipt,METAONTOOS_MODELING_OUTPUT:output,METAONTOOS_PLATFORM_DIR:'.local/modeling-acceptance',METAONTOOS_DSH_PORT:'3113',METAONTOOS_WEBSITE_ORIGIN:'http://127.0.0.1:3113',METAONTOOS_ACCEPTANCE_MUTATIONS:'true',METAONTOOS_MODELING_SOURCE_FILE:resolve(base,'source-catalog.json')};
function start(args,extraEnv={},quiet=true){const child=spawn(process.execPath,args,{cwd:root,env:{...env,...extraEnv},windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(child);let log='';child.stdout.on('data',data=>{log+=data;if(!quiet)process.stdout.write(data);});child.stderr.on('data',data=>{log+=data;if(!quiet)process.stderr.write(data);});child.on('close',()=>{if(quiet)void writeFile(resolve(base,`process-${child.pid}.log`),log);});return child;}
async function run(args,extraEnv={}){const c=start(args,extraEnv,false);const code=await new Promise((done,reject)=>{c.on('error',reject);c.on('close',done);});assert.equal(code,0,'Owned acceptance command failed');}
async function stop(c){if(!c?.pid||c.exitCode!==null||c.signalCode!==null)return;c.kill();for(let i=0;i<100&&c.exitCode===null&&c.signalCode===null;i++)await delay(50);assert.ok(c.exitCode!==null||c.signalCode!==null,'Owned process did not exit');}
async function free(port){await new Promise((done,reject)=>{const probe=createServer();probe.once('error',()=>reject(Error(`Port ${port} is occupied; preserving existing process.`)));probe.listen(port,'127.0.0.1',()=>probe.close(done));});}
async function ready(url,c){for(let i=0;i<150;i++){if(c.exitCode!==null||c.signalCode!==null)throw Error('Owned process exited; inspect private process log.');try{if((await fetch(url,{signal:AbortSignal.timeout(1000)})).ok)return;}catch{}await delay(300);}throw Error('Owned process readiness timeout');}
let api,dsh,proof;
try{
  await free(3113);await free(3114);
  await writeFile(configFile,JSON.stringify(config),{mode:0o600});
  const normal=(await sql`select snapshot from metaontoos_ontology.workspaces where id='local-ontology'`)[0]?.snapshot;
  assert.ok(normal?.model.sources?.length,'Use existing persisted source copies; no browser-generated preview fixture.');
  await writeFile(env.METAONTOOS_MODELING_SOURCE_FILE,JSON.stringify(normal.model.sources),{mode:0o600});
  await run([resolve(integration,'scripts/build.mjs'),'--platform','--client-only']);
  const apiArgs=[resolve(root,'backend/node_modules/tsx/dist/cli.mjs'),'--tsconfig',resolve(root,'backend/tsconfig.json'),resolve(root,'backend/src/main.ts')];
  api=start(apiArgs);await ready('http://127.0.0.1:3114/health',api);
  const home=resolve(base,'home'),documents=resolve(home,'documents');await mkdir(documents,{recursive:true});
  const patch=resolve(base,'acceptance.patch.yml');await writeFile(patch,`${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documents)}\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(base,'plugin/host.mjs')).href)}\n`);
  dsh=start([resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port','3113','--no-open'],{DSH_HOME:home,METAONTOOS_PLATFORM_INSTANCE:'true'});await ready('http://127.0.0.1:3113/website/',dsh);
  // The static website can be ready before the plugin writes its fresh admission receipt.
  let currentReceipt=false;for(let i=0;i<100;i++){try{const r=JSON.parse(await readFile(receipt,'utf8'));if(r.pid===dsh.pid&&r.origin===env.METAONTOOS_WEBSITE_ORIGIN){currentReceipt=true;break;}}catch{}await delay(100);}assert.ok(currentReceipt,'Fresh owned dsh receipt required');
  await run([resolve(integration,'scripts/test-ontology-modeling-browser.mjs')]);
  const beforePid=api.pid;await stop(api);await free(3114);api=start(apiArgs);await ready('http://127.0.0.1:3114/health',api);
  proof={beforePid,afterPid:api.pid,dshPid:dsh.pid,workspaceId,at:new Date().toISOString(),scope:'owned temporary3113/3114 real Supabase'};await writeFile(resolve(output,'restart-proof.json'),JSON.stringify(proof,null,2));
  await run([resolve(integration,'scripts/test-ontology-modeling-browser.mjs'),'--restart-readback']);
  await run([resolve(integration,'scripts/test-ontology-modeling-browser.mjs'),'--read-only'],{METAONTOOS_MODELING_OUTPUT:resolve(output,'readonly')});
}finally{
  for(const child of [...children].reverse())await stop(child);
  assert.match(workspaceId,/^test-modeling-ui-[a-f0-9-]{36}$/);
  await sql.begin(async tx=>{for(const table of tables.slice(0,8).reverse()){const key=table.endsWith('.workspaces')?'id':'workspace_id';await tx.unsafe(`delete from ${table} where ${key}=$1`,[workspaceId]);}});
  try{const after=await inventory();await writeFile(resolve(output,'preservation-after.json'),JSON.stringify(after,null,2));assert.deepEqual(after,before,'Normal/shared/Auth/Storage preservation failed');await free(3113);await free(3114);await writeFile(resolve(output,'cleanup.json'),JSON.stringify({workspaceId,ownedPids:children.map(c=>c.pid),portsFree:[3113,3114],eightTableScopeRemoved:true,allCountsAndHashesPreserved:true,restart:proof},null,2));console.log('Temporary owned processes stopped; exact UUID eight-table scope removed; normal ontology/shared/Auth/Storage counts and hashes preserved.');}finally{await sql.end();}
}
