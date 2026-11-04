import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile,copyFile,cp,unlink} from 'node:fs/promises';
import {createServer} from 'node:net';
import {createServer as createHttpServer} from 'node:http';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {assertRecognitionAcceptanceScope,assertRecognitionDatabaseTarget} from './recognition-acceptance-scope.mjs';
import {verifyActiveSnapshot} from '../integrations/dsh-workbench/src/snapshot.mjs';
import {dshRuntimePatch} from '../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),integration=resolve(root,'integrations/dsh-workbench');
const mode=process.argv[2];
if(!['--fixture','--live'].includes(mode)||process.argv.length!==3)throw Error('Use --fixture or --live explicitly.');
if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Set METAONTOOS_ACCEPTANCE_MUTATIONS=true for the isolated acceptance workspace.');
const live=mode==='--live',workspaceId='test-recognition-ui-'+randomUUID(),apiPort=3134,origin='http://127.0.0.1:3133';
assertRecognitionAcceptanceScope({optIn:true,workspaceId,apiPort,origin});
const platformDir='.local/recognition-acceptance',directory=resolve(integration,platformDir),home=resolve(directory,workspaceId);
const out=resolve(integration,'verification/ontology-recognition',live?'live':'fixture');
const configFile=resolve(home,'api.json'),runtimeFile=resolve(directory,'runtime.json'),credentials=resolve(home,'.credentials.yaml');
const sourceConfig=JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG||resolve(root,'backend/.local/runtime-config.json'),'utf8'));
// Originals live in object storage since 0030; the fixture owns a loopback S3-compatible
// endpoint so recognition can write and read back real bytes without external credentials.
const storagePort=3135,storageObjects=new Map();
const storageServer=createHttpServer((req,res)=>{
  req.on('error',()=>{});res.on('error',()=>{});
  const chunks=[];req.on('data',chunk=>chunks.push(chunk));
  req.on('end',()=>{
    const key=decodeURIComponent((req.url||'').split('?')[0]||'');
    if(req.method==='PUT'){const value=Buffer.concat(chunks);storageObjects.set(key,value);log+=`storage PUT ${key} ${value.length}\n`;res.writeHead(200,{'etag':'"'+randomUUID()+'"'});res.end();return;}
    if(req.method==='GET'||req.method==='HEAD'){
      const value=storageObjects.get(key);log+=`storage ${req.method} ${key} ${value?value.length:404}\n`;
      if(!value){res.writeHead(404,{'content-type':'application/xml'});res.end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>');return;}
      res.writeHead(200,{'content-type':'application/octet-stream','content-length':String(value.length)});res.end(req.method==='HEAD'?undefined:value);return;
    }
    res.writeHead(405);res.end();
  });
});
storageServer.on('clientError',(_error,socket)=>{socket?.destroy();});
storageServer.on('connection',socket=>socket.on('error',()=>{}));
const config={databaseUrl:sourceConfig.databaseUrl,apiToken:randomBytes(32).toString('hex'),vaultKey:randomBytes(32).toString('base64url'),workspaceId,operatorId:'recognition-ui-operator',port:apiPort,webOrigin:origin,
  objectStorage:{provider:'s3',endpoint:`http://127.0.0.1:${storagePort}`,region:'us-east-1',bucket:'originals',accessKeyId:'acceptance',secretAccessKey:'acceptance'}};
const children=[],report={at:new Date().toISOString(),mode:live?'actual configured model':'isolated inference fixture',origin,workspaceId,checks:[]};
let log='',api,verifiedAdminConfig;
const shutdown=new AbortController();
const interrupt=signal=>{report.interrupted=signal;shutdown.abort(new Error('Recognition acceptance interrupted: '+signal));};
const onInterrupt=()=>interrupt('SIGINT'),onTerminate=()=>interrupt('SIGTERM');
process.on('SIGINT',onInterrupt);process.on('SIGTERM',onTerminate);
const redact=value=>String(value).replace(/([?&](?:token|secret|key|password|auth)[^=\s]*=)[^&\s"'<>]+/gi,'$1[REDACTED]');
async function free(port){await new Promise((ok,no)=>{const server=createServer();server.once('error',()=>no(Error(`Owned acceptance port ${port} is occupied; existing service preserved.`)));server.listen(port,'127.0.0.1',()=>server.close(ok));});}
function launch(args,cwd,env,stdio=['ignore','pipe','pipe']){shutdown.signal.throwIfAborted();const child=spawn(process.execPath,args,{cwd,env,detached:process.platform!=='win32',windowsHide:true,stdio});child.on('error',error=>{child.startError=error;});child.stdout?.on('data',part=>{log+=redact(part)});child.stderr?.on('data',part=>{log+=redact(part)});children.push(child);return child;}
async function stop(child){
  if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
  if(process.platform==='win32')execFileSync('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});
  else try{process.kill(-child.pid,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
  for(let attempt=0;attempt<100&&child.exitCode===null&&child.signalCode===null;attempt++)await delay(50);
  if(child.exitCode===null&&child.signalCode===null)throw Error('Owned acceptance process did not stop.');
}
async function ready(check,label){for(let attempt=0;attempt<180;attempt++){shutdown.signal.throwIfAborted();if(children.some(child=>child.startError||child.exitCode!==null||child.signalCode!==null))throw Error('Owned acceptance process exited; inspect private services.log.');try{if(await check())return;}catch{/* Retry only for our own live children. */}await delay(250,undefined,{signal:shutdown.signal});}throw Error(label+' readiness timeout.');}
async function runBrowser(env){
  const args=[resolve(integration,'scripts/test-ontology-recognition-browser.mjs'),...(live?['--live']:[])];
  const browser=launch(args,root,env,'inherit');let timeout,aborted;
  const interrupted=new Promise((_ok,no)=>{aborted=()=>no(shutdown.signal.reason);shutdown.signal.addEventListener('abort',aborted,{once:true});if(shutdown.signal.aborted)aborted();});
  const deadline=new Promise((_ok,no)=>{timeout=setTimeout(()=>{stop(browser).then(()=>no(Error('Recognition browser acceptance timed out.')),no);},live?300000:180000);});
  try{const code=await Promise.race([new Promise((ok,no)=>{browser.once('error',no);browser.once('close',ok);}),deadline,interrupted]);if(code!==0)throw Error('Recognition browser acceptance failed.');}finally{clearTimeout(timeout);shutdown.signal.removeEventListener('abort',aborted);}
}
async function verifyDatabase(){
  verifiedAdminConfig=JSON.parse(await readFile(resolve(root,'backend/.local/migration-admin.json'),'utf8'));
  assertRecognitionDatabaseTarget({applicationUrl:config.databaseUrl,adminUrl:verifiedAdminConfig.databaseUrl});
  const postgres=createRequire(resolve(root,'backend/package.json'))('postgres'),sql=postgres(verifiedAdminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  try{const [row]=await sql`select to_regclass('metaontoos_ontology.recognition_tasks') is not null as migrated`;if(!row?.migrated)throw Error('Recognition migration must be applied explicitly to the verified test database target.');}finally{await sql.end();}
}
async function cleanupWorkspace(){
  assertRecognitionAcceptanceScope({optIn:true,workspaceId,apiPort,origin});
  assertRecognitionDatabaseTarget({applicationUrl:config.databaseUrl,adminUrl:verifiedAdminConfig.databaseUrl});
  const postgres=createRequire(resolve(root,'backend/package.json'))('postgres'),sql=postgres(verifiedAdminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  try{await sql.begin(async tx=>{
    for(const table of ['recognition_instance_links','recognition_object_instances','recognition_index_builds','recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[workspaceId]);
    await tx`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;
    for(const table of ['sessions','accounts'])await tx.unsafe(`delete from metaontoos_identity.${table} where workspace_id=$1`,[workspaceId]);
    for(const table of ['secrets','history'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[workspaceId]);
    await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;
  });report.workspaceCleaned=true;}finally{await sql.end();}
}
try{
  await free(3133);await free(apiPort);await free(storagePort);
  await new Promise((ok,no)=>{storageServer.once('error',no);storageServer.listen(storagePort,'127.0.0.1',ok);});
  await verifyDatabase();shutdown.signal.throwIfAborted();
  await mkdir(resolve(home,'documents'),{recursive:true});await mkdir(out,{recursive:true});
  await writeFile(configFile,JSON.stringify(config),{mode:0o600});
  const snapshot=await verifyActiveSnapshot({localRoot:resolve(integration,'.local')});
  await cp(resolve(integration,'.local/platform/plugin'),resolve(directory,'plugin'),{recursive:true});
  const runtimeRequire=createRequire(resolve(integration,'.local/package.json'));
  const {initProfile}=await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-app-boot')).href);
  initProfile(resolve(home,'profiles/web'),['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-experimental-agent-team-profile']);
  if(live)await copyFile(process.env.METAONTOOS_RECOGNITION_CREDENTIALS_FILE||'D:/Hermes/Runtime/MetaOntoOS/development/dsh-home/.credentials.yaml',credentials);
  const env={...process.env,METAONTOOS_API_CONFIG:configFile,METAONTOOS_ONTOLOGY_CONFIG:configFile,METAONTOOS_ACCEPTANCE_MUTATIONS:'true',METAONTOOS_RECOGNITION_ACCEPTANCE_MODE:live?'live':'fixture',METAONTOOS_RUNTIME_FILE:runtimeFile,METAONTOOS_RECOGNITION_OUTPUT:out,METAONTOOS_PLATFORM_DIR:platformDir,METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PROTOTYPE_DIGEST:snapshot.digest,METAONTOOS_WEBSITE_ORIGIN:origin,DSH_HOME:home,METAONTOOS_ALLOW_PREVIEW:'true',TSX_TSCONFIG_PATH:resolve(root,'backend/tsconfig.json')};
  for(const key of ['METAONTOOS_SUPABASE_URL','METAONTOOS_SUPABASE_PUBLISHABLE_KEY','METAONTOOS_RECOGNITION_ORIGIN','METAONTOOS_RECOGNITION_TOKEN'])delete env[key];
  if(live){env.METAONTOOS_RECOGNITION_ORIGIN=origin;env.METAONTOOS_RECOGNITION_TOKEN=randomBytes(32).toString('hex');}
  const apiArgs=['--require',resolve(root,'backend/node_modules/tsx/dist/preflight.cjs'),'--import',pathToFileURL(resolve(root,'backend/node_modules/tsx/dist/loader.mjs')).href,resolve(root,live?'backend/src/main.ts':'backend/scripts/recognition-acceptance-api.ts')];
  api=launch(apiArgs,resolve(root,'backend'),env);
  await ready(async()=>{const result=await fetch('http://127.0.0.1:'+apiPort+'/health',{signal:AbortSignal.timeout(1000)});return result.ok&&(await result.json()).ready===true;},'API');
  const patch=resolve(home,'workbench.patch.yml');
  const auditPatch=live?`    - id: recognition-acceptance-audit\n      name: ${JSON.stringify(pathToFileURL(resolve(root,'backend/scripts/fixtures/recognition-audit.mjs')).href)}\n`:'';
  await writeFile(patch,`${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(resolve(home,'documents'))}\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(directory,'plugin/host.mjs')).href)}\n${auditPatch}`);
  const dsh=launch([resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port','3133','--no-open'],root,env);
  await ready(async()=>{const receipt=JSON.parse(await readFile(runtimeFile,'utf8'));return receipt.pid===dsh.pid&&(await fetch(origin+'/website/',{signal:AbortSignal.timeout(1000)})).ok;},'dsh');
  console.log('Owned recognition '+(live?'live':'fixture')+' services ready; ordinary services preserved.');
  await runBrowser(env);report.checks.push({name:'browser',passed:true});
}catch(error){process.exitCode=1;report.error=redact(error.message);console.error(report.error);}
finally{
  const failures=[];for(const child of [...children].reverse())try{await stop(child);}catch(error){failures.push(error.message);}
  try{await new Promise(ok=>{if(!storageServer.listening)return ok();storageServer.close(()=>ok());});}catch(error){failures.push('Object storage fixture close failed: '+error.message);}
  // dsh may create an empty/default credentials file even without a copied live credential.
  try{await unlink(credentials);}catch(error){if(error.code!=='ENOENT')failures.push(error.message);}
  try{await unlink(configFile);}catch(error){if(error.code!=='ENOENT')failures.push(error.message);}
  const stopped=children.every(child=>!child.pid||child.exitCode!==null||child.signalCode!==null);
  if(api&&stopped)try{await cleanupWorkspace();}catch(error){failures.push('UUID workspace cleanup failed: '+error.message);}
  else if(api){failures.push('Skip SQL cleanup while an owned process is still alive.');}
  if(failures.length){process.exitCode=1;report.cleanupErrors=failures.map(redact);}
  report.finishedAt=new Date().toISOString();await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'launcher.json'),JSON.stringify(report,null,2)+'\n');
  await writeFile(resolve(out,'services.log'),log,{mode:0o600});
  process.off('SIGINT',onInterrupt);process.off('SIGTERM',onTerminate);
}
