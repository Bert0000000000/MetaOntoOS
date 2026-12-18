import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {readFile,writeFile,mkdir,unlink} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {assertAiAcceptanceScope,assertAiDatabaseTarget} from './ai-acceptance-scope.mjs';
import {verifyActiveSnapshot} from '../integrations/dsh-workbench/src/snapshot.mjs';
import {dshRuntimePatch} from '../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';
import {startModelProviderFixture} from './ai-model-provider-fixture.mjs';
import {startIdentityProviderFixture} from './ai-identity-fixture.mjs';
import {explicitCiOntologyKernel} from '../integrations/dsh-workbench/verification/personal-runtime/ci-runtime-config.mjs';
import {seedEmployeeCatalogOntology} from '../integrations/dsh-workbench/verification/ai-service/employees/catalog-fixture.mjs';

const mode=process.argv[2];
if(process.argv.length!==3||!['--browser','--employees','--models','--model-execution','--floating','--interactive'].includes(mode))throw Error('Choose --browser, --employees, --models, --model-execution, --floating or --interactive explicitly.');
const modelExecution=mode==='--model-execution';
const root=fileURLToPath(new URL('../',import.meta.url)),integration=resolve(root,'integrations/dsh-workbench');
const workspaceId='test-ai-ui-'+randomUUID(),apiPort=3144,origin='http://127.0.0.1:3143';
const scope={optIn:process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true',workspaceId,apiPort,origin};
assertAiAcceptanceScope(scope);
const platformDir='.local/ai-acceptance';
const home=resolve(integration,platformDir,workspaceId),configFile=resolve(home,'api.json'),runtimeFile=resolve(integration,platformDir,'runtime.json');
const out=process.env.METAONTOOS_AI_OUTPUT||resolve(integration,'verification/ai-service',mode==='--employees'?'employees':mode==='--model-execution'?'model-execution':mode==='--models'?'model-registry':'method');
const source=JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG||resolve(root,'backend/.local/runtime-config.json'),'utf8'));
const adminConfig=JSON.parse(await readFile(resolve(root,'backend/.local/migration-admin.json'),'utf8'));
assertAiDatabaseTarget({applicationUrl:source.databaseUrl,adminUrl:adminConfig.databaseUrl});
const ontologyKernel=mode==='--employees'?explicitCiOntologyKernel({origin:process.env.METAONTOOS_CI_NEO4J_ORIGIN,password:process.env.METAONTOOS_CI_NEO4J_PASSWORD}):undefined;
const config={databaseUrl:source.databaseUrl,apiToken:randomBytes(32).toString('hex'),vaultKey:randomBytes(32).toString('base64url'),workspaceId,operatorId:'ai-acceptance-operator',port:apiPort,webOrigin:origin,...(ontologyKernel?{ontologyKernel}:{})};
const sql=createRequire(resolve(root,'backend/package.json'))('postgres')(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
const children=[],abort=new AbortController(),report={at:new Date().toISOString(),origin,workspaceId,checks:[],mode};
let privateLogs='',inventoryBefore,api,providerFixture,identityFixture;const fixtureToken=randomBytes(32).toString('hex');
const ownerEmail='employee-acceptance@example.test',ownerPassword='Employee-Acceptance-Password-729!',bootstrapToken=randomBytes(32).toString('base64url');
const interrupted=()=>abort.abort();
process.on('SIGINT',interrupted);process.on('SIGTERM',interrupted);
const redact=value=>String(value).split(config.apiToken).join('[REDACTED]').split(fixtureToken).join('[fixture control]').split(bootstrapToken).join('[bootstrap redacted]').split(ownerPassword).join('[password redacted]').replace(/([?&](?:token|secret|key|password|auth)[^=\s]*=)[^&\s"'<>]+/gi,'$1[REDACTED]');

async function free(port){await new Promise((ok,no)=>{const listener=createServer();listener.once('error',()=>no(Error('Acceptance port occupied; existing process preserved.')));listener.listen(port,'127.0.0.1',()=>listener.close(ok));});}
function launch(args,cwd,env,ipc=false){
  abort.signal.throwIfAborted();
  const child=spawn(process.execPath,args,{cwd,env,windowsHide:true,detached:process.platform!=='win32',stdio:ipc?['ignore','pipe','pipe','ipc']:['ignore','pipe','pipe']});
  child.on('error',error=>{child.startError=error;});
  child.stdout?.on('data',part=>{privateLogs+=redact(part);});child.stderr?.on('data',part=>{privateLogs+=redact(part);});
  children.push(child);return child;
}
async function stop(child){
  if(child)child.expectedStop=true;
  if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
  if(process.platform==='win32')execFileSync('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});
  else try{process.kill(-child.pid,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
  for(let i=0;i<100&&child.exitCode===null&&child.signalCode===null;i++)await delay(50);
  if(child.exitCode===null&&child.signalCode===null)throw Error('Owned acceptance process failed to stop.');
}
async function ready(check){
  for(let i=0;i<180;i++){
    abort.signal.throwIfAborted();
    if(children.some(child=>!child.expectedStop&&(child.startError||child.exitCode!==null||child.signalCode!==null)))throw Error('Owned acceptance service exited; inspect private services.log.');
    try{if(await check())return;}catch{/* Only retry readiness for the processes just launched. */}
    await delay(250,undefined,{signal:abort.signal});
  }
  throw Error('Owned acceptance service readiness timed out.');
}
async function scopedTables(){
  const rows=await sql`select c.table_schema,c.table_name,c.column_name from information_schema.columns c join pg_tables t on t.schemaname=c.table_schema and t.tablename=c.table_name where (c.table_schema ~ '^metaontoos_' or c.table_schema in ('auth','storage')) order by c.table_schema,c.table_name,c.column_name`;
  const tables=new Map();
  for(const row of rows){
    if(!/^[a-z_][a-z0-9_]*$/.test(row.table_schema)||!/^[a-z_][a-z0-9_]*$/.test(row.table_name))throw Error('Unexpected inventory identifier.');
    const key=row.table_schema+'.'+row.table_name;
    const table=tables.get(key)||{name:key,columns:[]};table.columns.push(row.column_name);tables.set(key,table);
  }
  return [...tables.values()];
}
async function inventory(){
  const result=[];
  for(const table of await scopedTables()){
    const scoped=table.columns.includes('workspace_id')?'workspace_id':table.name.startsWith('metaontoos_')&&table.name.endsWith('.workspaces')?'id':null;
    const where=scoped?` where ${scoped} <> $1`:'';
    const [row]=await sql.unsafe(`select count(*)::int as count,md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by md5(to_jsonb(t)::text)),'')) as hash from ${table.name} t${where}`,scoped?[workspaceId]:[]);
    result.push({table:table.name,...row});
  }
  return result;
}
async function cleanup(){
  assertAiAcceptanceScope(scope);assertAiDatabaseTarget({applicationUrl:source.databaseUrl,adminUrl:adminConfig.databaseUrl});
  const tables=(await scopedTables()).filter(table=>table.name.startsWith('metaontoos_'));
  const edges=await sql`select conrelid::regclass::text as child,confrelid::regclass::text as parent from pg_constraint where contype='f'`;
  const remaining=new Map(tables.map(table=>[table.name,table]));
  const order=[];
  while(remaining.size){
    const available=[...remaining.values()].filter(table=>!edges.some(edge=>edge.parent===table.name&&edge.child!==table.name&&remaining.has(edge.child)));
    if(!available.length)throw Error('Cleanup dependency cycle; preserve test rows for inspection.');
    for(const table of available){order.push(table);remaining.delete(table.name);}
  }
  await sql.begin(async tx=>{
    for(const table of order){
      const column=table.columns.includes('workspace_id')?'workspace_id':table.name.endsWith('.workspaces')?'id':null;
      if(column)await tx.unsafe(`delete from ${table.name} where ${column}=$1`,[workspaceId]);
    }
  });
  report.workspaceCleaned=true;
}

try{
  await free(3143);await free(apiPort);
  const [schema]=await sql`select to_regclass('metaontoos_ai.resources') is not null as present`;
  if(!schema.present)throw Error('Apply the verified AI migration explicitly before acceptance.');
  inventoryBefore=await inventory();
  report.inventoryCoverage={schemas:[...new Set(inventoryBefore.map(row=>row.table.split('.')[0]))],tables:inventoryBefore.map(row=>row.table),tableCount:inventoryBefore.length};
  if(modelExecution){providerFixture=await startModelProviderFixture(fixtureToken);config.modelNetwork={allowedOrigins:[{origin:providerFixture.origin,addresses:['127.0.0.1']}]};config.acceptanceFixture={origin:providerFixture.origin,token:fixtureToken};report.providerFixture={kind:'owned loopback HTTP protocol fixture',origin:providerFixture.origin,actualExternalProviderCalls:0};}
  if(mode==='--employees'){identityFixture=await startIdentityProviderFixture();config.auth={url:identityFixture.url,anonKey:'fixture-anon-key-employee-acceptance',serviceRoleKey:'fixture-service-role-key-employee-acceptance',bootstrapEmail:ownerEmail,bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')};report.identityFixture={kind:'owned loopback Supabase-compatible fixture',actualExternalIdentityCalls:0};}
  await mkdir(home,{recursive:true});await mkdir(out,{recursive:true});
  await writeFile(configFile,JSON.stringify(config),{mode:0o600});
  const snapshot=await verifyActiveSnapshot({localRoot:resolve(integration,'.local')});
  const runtimeRequire=createRequire(resolve(integration,'.local/package.json'));
  const {initProfile}=await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-app-boot')).href);
  initProfile(resolve(home,'profiles/web'),['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']);
  const env={...process.env,METAONTOOS_API_CONFIG:configFile,METAONTOOS_ONTOLOGY_CONFIG:configFile,METAONTOOS_RUNTIME_FILE:runtimeFile,METAONTOOS_PLATFORM_DIR:platformDir,METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PROTOTYPE_DIGEST:snapshot.digest,METAONTOOS_WEBSITE_ORIGIN:origin,METAONTOOS_ALLOW_PREVIEW:'true',DSH_HOME:home,TSX_TSCONFIG_PATH:resolve(root,'backend/tsconfig.json'),METAONTOOS_AI_OUTPUT:out};
  for(const key of ['METAONTOOS_SUPABASE_URL','METAONTOOS_SUPABASE_PUBLISHABLE_KEY','METAONTOOS_RECOGNITION_ORIGIN','METAONTOOS_RECOGNITION_TOKEN'])delete env[key];
  const apiArgs=['--require',resolve(root,'backend/node_modules/tsx/dist/preflight.cjs'),'--import',pathToFileURL(resolve(root,'backend/node_modules/tsx/dist/loader.mjs')).href,resolve(root,'backend/src/main.ts')];
  api=launch(apiArgs,resolve(root,'backend'),env);
  await ready(async()=>{const response=await fetch(`http://127.0.0.1:${apiPort}/health`,{signal:AbortSignal.timeout(1000)});return response.ok&&(await response.json()).ready===true;});
  if(mode==='--employees'){
    const initialized=await fetch(`http://127.0.0.1:${apiPort}/api/auth/initialize`,{method:'POST',headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:ownerEmail,password:ownerPassword,bootstrapToken}),signal:AbortSignal.timeout(10000)});
    if(!initialized.ok)throw Error('Owned employee identity initialization failed with HTTP '+initialized.status);
    const account=(await initialized.json()).user,adminCookie=initialized.headers.get('set-cookie')?.split(';')[0];
    if(!account?.id||!account?.principalId||!adminCookie)throw Error('Owned employee identity initialization returned no verified account');
    report.employeeIdentity={mode:'account',email:ownerEmail,principalId:account.principalId,matchingOperator:account.principalId===config.operatorId};
    const kernel=async(path,payload)=>{
      const response=await fetch(`http://127.0.0.1:${apiPort}${path}`,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,Cookie:adminCookie,...payload===undefined?{}:{'Content-Type':'application/json'}},...payload===undefined?{}:{body:JSON.stringify(payload)},signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('Owned employee ontology fixture '+path+' failed with HTTP '+response.status);
      return response.json();
    };
    const ontology=await seedEmployeeCatalogOntology({
      listModels:()=>kernel('/api/ontology/kernel/models?page=1&pageSize=50'),
      command:(kind,payload,expectedRevision)=>kernel('/api/ontology/kernel/commands',{operationId:'employee-catalog-seed-'+randomUUID(),kind,payload,expectedRevision}),
    });
    report.employeeOntologyBinding=ontology;
    env.METAONTOOS_EMPLOYEE_ONTOLOGY=JSON.stringify(ontology);
    env.METAONTOOS_EMPLOYEE_ACCOUNT=JSON.stringify({email:ownerEmail,password:ownerPassword,accountId:account.id});
  }
  const patch=resolve(home,'workbench.patch.yml');
  await writeFile(patch,`${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(integration,'.local/platform/plugin/host.mjs')).href)}\n`);
  const dsh=launch([resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port','3143','--no-open'],root,env);
  await ready(async()=>{const receipt=JSON.parse(await readFile(runtimeFile,'utf8'));return receipt.pid===dsh.pid&&(await fetch(origin+'/website/',{signal:AbortSignal.timeout(1000)})).ok;});
  report.checks.push({name:'isolated real API and official dsh ready',passed:true});
  console.log('AI acceptance services ready at '+origin+'; private admission is in the ignored runtime receipt.');
  if(mode==='--interactive')await new Promise(ok=>{if(abort.signal.aborted)ok();else abort.signal.addEventListener('abort',ok,{once:true});});
  else{
    const browserScript=mode==='--floating'?'test-floating-input-browser.mjs':mode==='--employees'?'test-ai-employee-browser.mjs':modelExecution?'test-ai-model-execution-browser.mjs':mode==='--models'?'test-ai-model-browser.mjs':'test-ai-service-browser.mjs';
    const browserEnv=mode==='--floating'?{...env,METAONTOOS_PLATFORM_DIR:'.local/platform',METAONTOOS_BROWSER_OUTPUT:out}:env;
    const browser=launch([resolve(integration,'scripts',browserScript)],root,browserEnv,true);
    browser.on('message',async message=>{
      if(message?.type!=='restart-api')return;
      try{const previous=api.pid;await stop(api);api=launch(apiArgs,resolve(root,'backend'),env);await ready(async()=>(await fetch(`http://127.0.0.1:${apiPort}/health`,{signal:AbortSignal.timeout(1000)})).ok);if(browser.connected)browser.send({type:'api-restarted',beforePid:previous,afterPid:api.pid});}
      catch(error){if(browser.connected)browser.send({type:'restart-failed',message:redact(error.message)});}
    });
    const code=await new Promise((ok,no)=>{const timeout=setTimeout(()=>{abort.abort();no(Error('AI browser acceptance timed out.'));},240000);browser.once('error',error=>{clearTimeout(timeout);no(error);});browser.once('close',value=>{clearTimeout(timeout);ok(value);});abort.signal.addEventListener('abort',()=>{clearTimeout(timeout);no(Error('AI acceptance interrupted.'));},{once:true});});
    assert.equal(code,0,'AI browser acceptance failed.');report.checks.push({name:'browser acceptance',passed:true});
  }
}catch(error){process.exitCode=1;report.error=redact(error.message);console.error(report.error);}
finally{
  const failures=[];
  for(const child of [...children].reverse())try{await stop(child);}catch(error){failures.push(redact(error.message));}
  if(providerFixture)try{await providerFixture.close();}catch(error){failures.push(redact(error.message));}
  if(identityFixture)try{await identityFixture.close();}catch(error){failures.push(redact(error.message));}
  if(api&&children.every(child=>!child.pid||child.exitCode!==null||child.signalCode!==null))try{await cleanup();}catch(error){failures.push(redact(error.message));}
  else if(api)failures.push('Owned service is still alive; cleanup was withheld.');
  if(inventoryBefore)try{const after=await inventory();const differences=after.flatMap(row=>{const previous=inventoryBefore.find(item=>item.table===row.table);return !previous||previous.count!==row.count||previous.hash!==row.hash?[{table:row.table,before:previous??null,after:row}]:[];});for(const row of inventoryBefore)if(!after.some(item=>item.table===row.table))differences.push({table:row.table,before:row,after:null});if(differences.length)report.inventoryDifferences=differences;assert.deepEqual(after,inventoryBefore,'Existing database rows changed during acceptance.');report.existingDataPreserved=true;}catch(error){failures.push(redact(error.message));}
  for(const file of [configFile,resolve(home,'.credentials.yaml')])try{await unlink(file);}catch(error){if(error.code!=='ENOENT')failures.push('Private acceptance file cleanup failed.');}
  if(failures.length){process.exitCode=1;report.cleanupErrors=failures;}
  report.finishedAt=new Date().toISOString();await mkdir(out,{recursive:true});await writeFile(resolve(out,'launcher.json'),JSON.stringify(report,null,2)+'\n');
  await mkdir(home,{recursive:true});await writeFile(resolve(home,'services.log'),privateLogs,{mode:0o600});
  await sql.end();process.off('SIGINT',interrupted);process.off('SIGTERM',interrupted);
}
