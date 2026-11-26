import {readFile,writeFile,mkdir,open,unlink,cp} from 'node:fs/promises';
import {closeSync,openSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {validateDevelopmentConfig,ownsDevelopmentProcess} from './development-config.mjs';
import {withDevelopmentChildren} from './development-process.mjs';
import {dshRuntimePatch} from '../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';

const checkout=fileURLToPath(new URL('../',import.meta.url));
const config=validateDevelopmentConfig(JSON.parse(await readFile(resolve(checkout,'development.json'),'utf8')),checkout);
const integration=resolve(checkout,'integrations/dsh-workbench');
const privateConfig=resolve(config.runtimeRoot,'backend-config.json');
const receiptPath=resolve(config.runtimeRoot,'instance.json');
const platformReceipt=resolve(integration,config.platformDirectory,'runtime.json');
const command=process.argv[2]||'start';
const readJson=async path=>JSON.parse(await readFile(path,'utf8'));

function processInfo(pid) {
  if(!Number.isInteger(pid)||pid<1) return null;
  const script=`$ProgressPreference='SilentlyContinue'; $p=Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if($p){[pscustomobject]@{pid=[int]$p.ProcessId;createdAt=$p.CreationDate.ToUniversalTime().ToString('o');commandLine=$p.CommandLine}|ConvertTo-Json -Compress}`;
  const output=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true}).trim();
  if(!output)return null;
  const info=JSON.parse(output);info.createdAt=new Date(info.createdAt).toISOString();return info;
}
function git(...args) {return execFileSync('git',args,{cwd:checkout,encoding:'utf8',windowsHide:true}).trim();}
async function available(port) {
  await new Promise((accept,reject)=>{const server=createServer();server.once('error',()=>reject(new Error(`Port ${port} is occupied. Inspect its owner; development commands never stop an unrecorded service.`)));server.listen(port,config.host,()=>server.close(accept));});
}
async function runNode(args,env=process.env,cwd=checkout) {
  await new Promise((accept,reject)=>{const child=spawn(process.execPath,args,{cwd,env,stdio:'inherit',windowsHide:true});child.once('error',reject);child.once('exit',code=>code===0?accept():reject(new Error(`Development build failed (${code}).`)));});
}
async function build(prepared) {
  const npm=process.env.npm_execpath||resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  const staging=`.local/development-build-${Date.now()}`;
  await runNode([npm,'run','typecheck','--prefix','frontend']);
  await runNode([resolve(checkout,'frontend/node_modules/vite/bin/vite.js'),'build','--outDir',resolve(integration,staging,'website')],process.env,resolve(checkout,'frontend/apps/website'));
  await runNode([resolve(integration,'scripts/build.mjs'),'--platform','--client-only'],{...process.env,METAONTOOS_PLATFORM_DIR:staging});
  if(prepared.accountMode)await runNode([resolve(integration,'scripts/build-personal-runtime.mjs')],{...process.env,METAONTOOS_PERSONAL_CLIENT_FILE:`${staging}/plugin/client.js`},integration);
  return resolve(integration,staging);
}
async function waitFor(check,label,timeout=45000) {
  const until=Date.now()+timeout;
  while(Date.now()<until){if(await check())return;await delay(250);}
  throw new Error(`${label} did not become ready. Inspect logs under the fixed runtime directory.`);
}
async function stop(receipt) {
  const processes=[receipt?.platform,receipt?.api].filter(Boolean);
  // Validate the whole receipt before stopping either service.
  const current=processes.map(recorded=>({recorded,current:processInfo(recorded.pid)}));
  if(current.some(item=>item.current&&!ownsDevelopmentProcess(item.recorded,item.current))) throw new Error('Process identity changed; inspect the fixed environment before stopping services.');
  for(const item of current) if(item.current) process.kill(item.recorded.pid);
  await waitFor(async()=>current.every(item=>!processInfo(item.recorded.pid)),'Service shutdown',15000);
  await unlink(receiptPath).catch(error=>{if(error.code!=='ENOENT')throw error;});
}
async function status(receipt) {
  const platform=ownsDevelopmentProcess(receipt?.platform,receipt?.platform?processInfo(receipt.platform.pid):null);
  const api=ownsDevelopmentProcess(receipt?.api,receipt?.api?processInfo(receipt.api.pid):null);
  console.log(JSON.stringify({sourceRoot:config.sourceRoot,currentRevision:git('rev-parse','HEAD'),runningRevision:receipt?.revision??null,website:`http://${config.host}:${config.platformPort}/website/`,workbench:`http://${config.host}:${config.platformPort}/`,api:`http://${config.host}:${config.apiPort}`,platformRunning:platform,apiRunning:api,runtimeRoot:config.runtimeRoot},null,2));
  return platform&&api;
}
async function preflight() {
  if(git('branch','--show-current')!=='main')throw new Error('The fixed development environment must run the canonical main checkout.');
  const secret=await readJson(privateConfig).catch(()=>{throw new Error('The fixed private API configuration is missing. Follow docs/development/local-environment.md.');});
  if(secret.port!==config.apiPort||secret.workspaceId!==config.workspaceId||secret.operatorId!==config.operatorId||!secret.vaultKey) throw new Error('Private configuration does not match the fixed environment.');
  const {readConfig}=await import(pathToFileURL(resolve(checkout,'backend/src/config.ts')));
  const verified=await readConfig(privateConfig);
  if(secret.auth){
    const postgres=createRequire(resolve(checkout,'backend/package.json'))('postgres'),sql=postgres(verified.databaseUrl,{max:1,onnotice:()=>{}});
    try{const [schema]=await sql`select to_regclass('metaontoos_personal_ai.native_credentials')::text as name`;if(!schema.name)throw new Error('Personal credential schema is missing. Run npm run migrate:personal-ai --prefix backend before restarting.');}finally{await sql.end();}
  }
  const runtime=resolve(integration,'.local/node_modules/@deepseek-ai/dsh');
  if((await readJson(resolve(runtime,'package.json'))).version!==(await readJson(resolve(integration,'package.json'))).dependencies['@deepseek-ai/dsh'])throw new Error('Installed dsh differs from the locked runtime.');
  const {verifyActiveSnapshot}=await import('../integrations/dsh-workbench/src/snapshot.mjs');
  const snapshot=await verifyActiveSnapshot({localRoot:resolve(integration,'.local')});
  return {runtime,snapshot,accountMode:Boolean(secret.auth)};
}
async function localCaBundle(runtimeRoot){
  const roots=[runtimeRoot,dirname(runtimeRoot)],candidates=[];
  for(const root of roots)candidates.push(resolve(root,'desktop/tls/ca.crt'),resolve(root,'identity/tls/ca.crt'));
  const certificates=[];
  for(const file of candidates){try{const text=await readFile(file,'utf8');if(text.includes('-----BEGIN CERTIFICATE-----')&&!certificates.includes(text.trim()))certificates.push(text.trim());}catch{}}
  if(!certificates.length)return null;
  const directory=resolve(runtimeRoot,'tls');await mkdir(directory,{recursive:true});
  const bundle=resolve(directory,'ca-bundle.crt');await writeFile(bundle,certificates.join('\n')+'\n');return bundle;
}
async function start(prepared,staging) {
  await available(config.platformPort);await available(config.apiPort);
  await cp(resolve(staging,'website'),resolve(checkout,'frontend/apps/website/dist'),{recursive:true});
  await cp(resolve(staging,'plugin'),resolve(integration,config.platformDirectory,'plugin'),{recursive:true});
  const {runtime,snapshot}=prepared;
  const home=resolve(config.runtimeRoot,'dsh-home'),patch=resolve(config.runtimeRoot,'workbench.patch.yml');
  if(!prepared.accountMode){
    await mkdir(home,{recursive:true});
    await writeFile(patch,`${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(integration,config.platformDirectory,'plugin/host.mjs')).href)}\n`);
  }
  await unlink(platformReceipt).catch(error=>{if(error.code!=='ENOENT')throw error;});
  const receipt={sourceRoot:config.sourceRoot,revision:git('rev-parse','HEAD'),startedAt:new Date().toISOString()};
  const secret=await readJson(privateConfig);
  const recognitionToken=createHash('sha256').update('metaontoos-recognition-service:v1\0'+secret.apiToken).digest('hex');
  const localCa=await localCaBundle(config.runtimeRoot);
  const common={...process.env,METAONTOOS_API_CONFIG:privateConfig,METAONTOOS_ONTOLOGY_CONFIG:privateConfig,METAONTOOS_RECOGNITION_ORIGIN:`http://${config.host}:${config.platformPort}`,METAONTOOS_RECOGNITION_TOKEN:recognitionToken,...(localCa?{NODE_EXTRA_CA_CERTS:localCa}:{})};
  // Trust the local CA instead of inheriting a caller's verification-off workaround.
  delete common.NODE_TLS_REJECT_UNAUTHORIZED;
  await withDevelopmentChildren(async track=>{
  const logPrefix=resolve(checkout,'scripts/log-prefix.cjs');
  async function launch(name,args,cwd,env,marker) {
    const log=openSync(resolve(config.runtimeRoot,`${name}.log`),'a');
    const instrumented=name==='api'||name==='platform'?['--require',logPrefix,...args]:args;
    let child;
    try{child=track(spawn(process.execPath,instrumented,{cwd,env:{...env,METAONTOOS_LOG_PREFIX:'1'},detached:true,windowsHide:true,stdio:['ignore',log,log]}));}finally{closeSync(log);}
    await new Promise((accept,reject)=>{child.once('spawn',accept);child.once('error',reject);});
    const info=processInfo(child.pid);
    if(!info)throw new Error(`${name} exited during startup. Inspect its private log.`);
    return {pid:child.pid,createdAt:info.createdAt,marker};
  }
    const main=resolve(checkout,'backend/src/main.ts');
    receipt.api=await launch('api',['--require',resolve(checkout,'backend/node_modules/tsx/dist/preflight.cjs'),'--import',pathToFileURL(resolve(checkout,'backend/node_modules/tsx/dist/loader.mjs')).href,main],resolve(checkout,'backend'),{...common,TSX_TSCONFIG_PATH:resolve(checkout,'backend/tsconfig.json')},main);
    await waitFor(async()=>{try{const response=await fetch(`http://${config.host}:${config.apiPort}/health`,{signal:AbortSignal.timeout(1500)});return response.ok&&(await response.json()).ready===true;}catch{return false;}},'Persisted API');
    if(!ownsDevelopmentProcess(receipt.api,processInfo(receipt.api.pid)))throw new Error('API process identity changed during startup.');
    const bin=resolve(runtime,'lib/bin.js'),personal=resolve(integration,'scripts/start-personal-runtime.mjs');
    receipt.platform=prepared.accountMode
      ?await launch('platform',[personal],checkout,{...common,METAONTOOS_DSH_PORT:String(config.platformPort),METAONTOOS_PERSONAL_RUNTIME_ROOT:resolve(config.runtimeRoot,'personal-dsh'),METAONTOOS_PLATFORM_DIR:config.platformDirectory},personal)
      :await launch('platform',[bin,'--profile','web','--patch',patch,'--host',config.host,'--port',String(config.platformPort),'--no-open'],checkout,{...common,DSH_HOME:home,METAONTOOS_PLATFORM_DIR:config.platformDirectory,METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PROTOTYPE_DIGEST:snapshot.digest,METAONTOOS_WEBSITE_ORIGIN:`http://${config.host}:${config.platformPort}`},bin);
    await waitFor(async()=>{try{const result=await readJson(platformReceipt);return result.pid===receipt.platform.pid&&(await fetch(`http://${config.host}:${config.platformPort}/website/`,{signal:AbortSignal.timeout(1000)})).ok;}catch{return false;}},'Workbench');
    if(!await status(receipt))throw new Error('Development process identity changed during startup.');
    await writeFile(receiptPath,JSON.stringify(receipt,null,2));
  });
}

try {
  if(process.platform!=='win32')throw new Error('The fixed local environment is managed on Windows. CI uses its isolated launcher.');
  if(!['start','restart','stop','status'].includes(command))throw new Error('Use start, restart, stop or status.');
  await mkdir(config.runtimeRoot,{recursive:true});
  const readReceipt=()=>readJson(receiptPath).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(command==='status'){await status(await readReceipt());}
  else {
    const lockPath=resolve(config.runtimeRoot,'command.lock');
    const lock=await open(lockPath,'wx').catch(()=>{throw new Error('Another development command is running (command.lock).');});
    try {
      const receipt=await readReceipt();
      if(command==='stop'){await stop(receipt);console.log('Fixed development services stopped; runtime data retained.');}
      else if(command==='start'&&receipt){if(!await status(receipt))throw new Error('The recorded environment is incomplete. Run npm run dev:restart.');}
      else {const prepared=await preflight();const staging=await build(prepared);if(command==='restart')await stop(receipt);await start(prepared,staging);}
    }finally{await lock.close();await unlink(lockPath);}
  }
}catch(error){console.error(error.message);process.exitCode=1;}
