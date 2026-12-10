import {readFile,writeFile,mkdir,open,unlink,stat} from 'node:fs/promises';
import {closeSync,openSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {userInfo} from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {setTimeout as delay} from 'node:timers/promises';
import {
  validateDemoConfig,
  deriveDemoPrivateConfig,
  assertDemoPrivateConfig,
  demoPublicOrigin,
  DEMO_WORKSPACE_ID,
  DEMO_PLATFORM_PORT,
  DEMO_API_PORT,
  DEMO_BOOTSTRAP_EMAIL,
} from './demo-config.mjs';
import {ownsDevelopmentProcess} from './development-config.mjs';
import {withDevelopmentChildren} from './development-process.mjs';

/**
 * Independent local demo stack (design: docs/discussions/2026-12-02-demo-stack-architecture.md §2).
 *
 *   npm run demo:start     build (or reuse) → API 3108 → gateway 3107 → instance.json
 *   npm run demo:status     report the recorded processes and URLs
 *   npm run demo:stop      stop only the recorded demo processes, keep data
 *   npm run demo:restart   stop + start
 *   npm run demo:bootstrap one-time demo administrator bootstrap (no business data)
 *
 * This launcher never reads or writes `development.json`, never touches the 3103/3104 processes
 * and never stops a process it cannot prove it owns (pid + creation time + command marker).
 */

const checkout=fileURLToPath(new URL('../',import.meta.url));
const demoConfig=validateDemoConfig(JSON.parse(await readFile(resolve(checkout,'demo/demo.json'),'utf8')),checkout);
const integration=resolve(checkout,'integrations/dsh-workbench');
const runtimeRoot=demoConfig.runtimeRoot;
const privateConfig=process.env.METAONTOOS_DEMO_CONFIG?resolve(process.env.METAONTOOS_DEMO_CONFIG):resolve(runtimeRoot,'backend-config.json');
const credentialsPath=resolve(runtimeRoot,'credentials.json');
const receiptPath=resolve(runtimeRoot,'instance.json');
const websiteRoot=resolve(runtimeRoot,'build/website');
const buildManifest=resolve(runtimeRoot,'build/manifest.json');
const platformReceipt=resolve(integration,demoConfig.platformDirectory,'runtime.json');
const command=process.argv[2]||'start';
const flags=new Set(process.argv.slice(3));

const readJson=async path=>JSON.parse(await readFile(path,'utf8'));
const readJsonOptional=path=>readJson(path).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
const exists=path=>stat(path).then(()=>true,()=>false);
const baseOrigin=`http://${demoConfig.host}:${demoConfig.platformPort}`;

function processInfo(pid) {
  if(!Number.isInteger(pid)||pid<1) return null;
  const script=`$ProgressPreference='SilentlyContinue'; $p=Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if($p){[pscustomobject]@{pid=[int]$p.ProcessId;createdAt=$p.CreationDate.ToUniversalTime().ToString('o');commandLine=$p.CommandLine}|ConvertTo-Json -Compress}`;
  const output=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true}).trim();
  if(!output)return null;
  const info=JSON.parse(output);info.createdAt=new Date(info.createdAt).toISOString();return info;
}
function git(...args){return execFileSync('git',args,{cwd:checkout,encoding:'utf8',windowsHide:true}).trim();}
async function available(port) {
  await new Promise((accept,reject)=>{const server=createServer();server.once('error',()=>reject(new Error(`Port ${port} is occupied. Inspect its owner; demo commands never stop an unrecorded service.`)));server.listen(port,demoConfig.host,()=>server.close(accept));});
}
async function runNode(args,env=process.env,cwd=checkout) {
  await new Promise((accept,reject)=>{const child=spawn(process.execPath,args,{cwd,env,stdio:'inherit',windowsHide:true});child.once('error',reject);child.once('exit',code=>code===0?accept():reject(new Error(`Demo build failed (${code}).`)));});
}
async function writePrivate(path,value) {
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  await writeFile(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});
  secureFile(path);
}
/** Windows ignores POSIX modes; drop inherited ACEs so only the current user can read the file. */
function secureFile(path) {
  if(process.platform!=='win32')return;
  try{execFileSync('icacls',[path,'/inheritance:r','/grant:r',`${userInfo().username}:F`],{stdio:'ignore',windowsHide:true});}
  catch{console.warn(`Warning: could not tighten the ACL of ${path}.`);}
}
async function waitFor(check,label,timeout=90000) {
  const until=Date.now()+timeout;
  while(Date.now()<until){if(await check())return;await delay(250);}
  throw new Error(`${label} did not become ready. Inspect logs under ${runtimeRoot}.`);
}

/** Create the private demo configuration once, derived from the fixed environment's private file. */
async function ensurePrivateConfig() {
  const existing=await readJsonOptional(privateConfig);
  if(existing){secureFile(privateConfig);if(await exists(credentialsPath))secureFile(credentialsPath);return existing;}
  const developmentConfig=await readJsonOptional(resolve(checkout,'development.json'));
  if(!developmentConfig?.runtimeRoot)throw new Error('development.json is missing; the demo configuration cannot be derived.');
  const developmentPrivate=await readJsonOptional(resolve(developmentConfig.runtimeRoot,'backend-config.json'));
  if(!developmentPrivate)throw new Error(`The fixed private configuration is missing (${developmentConfig.runtimeRoot}/backend-config.json). Follow docs/development/local-environment.md first.`);
  const derived=deriveDemoPrivateConfig(developmentPrivate,{publicOrigin:demoPublicOrigin()});
  await writePrivate(privateConfig,derived.config);
  await writePrivate(credentialsPath,derived.credentials);
  console.log(`Demo private configuration created: ${privateConfig}`);
  console.log(`Demo administrator credentials written (0600): ${credentialsPath}`);
  return derived.config;
}

/** Full strict validation: `readConfig` from the backend plus the demo-only guards. */
async function validatePrivateConfig() {
  await ensurePrivateConfig();
  const raw=await readJson(privateConfig);
  assertDemoPrivateConfig(raw);
  const {readConfig}=await import(pathToFileURL(resolve(checkout,'backend/src/config.ts')));
  await readConfig(privateConfig);
  return raw;
}

function storageRequest(config,method,path,body) {
  const origin=new URL(config.objectStorage.origin);
  const client=origin.protocol==='https:'?httpsRequest:httpRequest;
  const headers={authorization:`Bearer ${config.objectStorage.serviceKey}`,apikey:config.objectStorage.serviceKey,'content-type':'application/json'};
  return (async()=>{
    const ca=config.auth?.caFile?await readFile(config.auth.caFile).catch(()=>undefined):undefined;
    return await new Promise((accept,reject)=>{
      const request=client(origin.origin+path,{method,headers,...(ca?{ca}:{})},response=>{
        const parts=[];response.on('data',part=>parts.push(part));
        response.on('end',()=>accept({status:response.statusCode??0,text:Buffer.concat(parts).toString('utf8')}));
      });
      request.on('error',reject);
      request.setTimeout(15000,()=>request.destroy(new Error('Object storage request timed out.')));
      if(body!==undefined)request.write(JSON.stringify(body));
      request.end();
    });
  })();
}

/** S0 guard: the demo bucket exists, or is created once. Never deletes a bucket or an object. */
async function ensureBucket(config) {
  const bucket=config.objectStorage.bucket;
  const listed=await storageRequest(config,'GET','/storage/v1/bucket');
  if(listed.status!==200)throw new Error(`Object storage is unreachable (HTTP ${listed.status}). Start the local Supabase stack first.`);
  let items=[];
  try{items=JSON.parse(listed.text||'[]')}catch{throw new Error('Object storage returned an unreadable bucket list.');}
  if(Array.isArray(items)&&items.some(item=>item?.id===bucket||item?.name===bucket))return {bucket,created:false};
  const created=await storageRequest(config,'POST','/storage/v1/bucket',{id:bucket,name:bucket,public:false});
  if(created.status===200||created.status===201)return {bucket,created:true};
  if(created.status===400&&/already exists/i.test(created.text))return {bucket,created:false};
  throw new Error(`Unable to create the storage bucket ${bucket} (HTTP ${created.status}): ${created.text.slice(0,200)}`);
}

/** The gateway runs the pinned personal-runtime image; it is shared with the fixed instance. */
async function ensureRuntimeImage() {
  const manifest=await readJson(resolve(integration,'package.json'));
  const version=manifest.dependencies?.['@deepseek-ai/dsh'];
  if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version??''))throw new Error('The pinned dsh version is invalid.');
  const tag=`metaontoos-personal-dsh:${version}`;
  try{
    const id=execFileSync('docker',['image','inspect','--format','{{.Id}}',tag],{encoding:'utf8',windowsHide:true}).trim();
    if(!/^sha256:[a-f0-9]{64}$/.test(id))throw new Error('invalid image id');
    return {tag,id};
  }catch{
    throw new Error(`The personal runtime image ${tag} is unavailable. Build it from the same pin (build-personal-runtime.mjs) before starting the demo stack.`);
  }
}

async function preflight() {
  if(process.platform!=='win32')throw new Error('The local demo stack is managed on Windows.');
  const revision=git('rev-parse','HEAD');
  if(demoConfig.pinSha&&demoConfig.pinSha!==revision){
    if(!flags.has('--repin'))throw new Error(`The demo pin ${demoConfig.pinSha} does not match HEAD ${revision}. Re-run with --repin to move the pin explicitly.`);
    demoConfig.pinSha=revision;
    await writeFile(resolve(checkout,'demo/demo.json'),JSON.stringify(demoConfig,null,2)+'\n');
    console.log(`Demo pin moved to ${revision}.`);
  }
  const dirty=git('status','--porcelain').length>0;
  if(dirty)console.log('Warning: the worktree has uncommitted changes; the demo pin only covers HEAD.');
  const config=await validatePrivateConfig();
  const bucket=await ensureBucket(config);
  console.log(`Demo bucket ${bucket.bucket}: ${bucket.created?'created':'already present'}.`);
  const image=await ensureRuntimeImage();
  return {revision,dirty,config,image};
}

async function build(prepared) {
  await mkdir(websiteRoot,{recursive:true});
  if(flags.has('--skip-build')){
    if(!await exists(resolve(websiteRoot,'index.html')))throw new Error('--skip-build requires an existing demo website build.');
    console.log('Reusing the existing demo website build (--skip-build).');
    return;
  }
  const manifest=await readJsonOptional(buildManifest);
  const reusable=manifest?.revision===prepared.revision&&manifest.dirty===prepared.dirty&&await exists(resolve(websiteRoot,'index.html'));
  if(reusable&&!flags.has('--build')){
    console.log(`Reusing the demo website build from ${manifest.builtAt}.`);
    return;
  }
  console.log('Building the demo website (frontend typecheck + vite)...');
  const npm=process.env.npm_execpath||resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  await runNode([npm,'run','typecheck','--prefix','frontend']);
  await runNode([resolve(checkout,'frontend/node_modules/vite/bin/vite.js'),'build','--outDir',websiteRoot,'--emptyOutDir'],process.env,resolve(checkout,'frontend/apps/website'));
  await writeFile(buildManifest,JSON.stringify({revision:prepared.revision,dirty:prepared.dirty,builtAt:new Date().toISOString()},null,2)+'\n');
  console.log(`Demo website built at ${websiteRoot}.`);
}

async function localCaBundle(config) {
  const candidates=[config.auth?.caFile,resolve(runtimeRoot,'desktop/tls/ca.crt'),resolve(dirname(runtimeRoot),'desktop/tls/ca.crt')].filter(Boolean);
  for(const file of candidates){
    try{const text=await readFile(file,'utf8');if(text.includes('-----BEGIN CERTIFICATE-----'))return file;}catch{}
  }
  return null;
}

async function start(prepared) {
  await available(DEMO_PLATFORM_PORT);await available(DEMO_API_PORT);
  await unlink(platformReceipt).catch(error=>{if(error.code!=='ENOENT')throw error;});
  const receipt={sourceRoot:demoConfig.sourceRoot,revision:prepared.revision,dirty:prepared.dirty,workspaceId:DEMO_WORKSPACE_ID,host:demoConfig.host,platformPort:DEMO_PLATFORM_PORT,apiPort:DEMO_API_PORT,websiteRoot,runtimeImage:prepared.image,startedAt:new Date().toISOString()};
  const secret=prepared.config;
  const recognitionToken=createHash('sha256').update('metaontoos-recognition-service:v1\0'+secret.apiToken).digest('hex');
  const localCa=await localCaBundle(secret);
  const common={...process.env,METAONTOOS_API_CONFIG:privateConfig,METAONTOOS_ONTOLOGY_CONFIG:privateConfig,METAONTOOS_RECOGNITION_ORIGIN:baseOrigin,METAONTOOS_RECOGNITION_TOKEN:recognitionToken,...(localCa?{NODE_EXTRA_CA_CERTS:localCa}:{})};
  // Trust the local CA instead of inheriting a caller's verification-off workaround.
  delete common.NODE_TLS_REJECT_UNAUTHORIZED;
  await withDevelopmentChildren(async track=>{
    const logPrefix=resolve(checkout,'scripts/log-prefix.cjs');
    async function launch(name,args,cwd,env,marker) {
      const log=openSync(resolve(runtimeRoot,`${name}.log`),'a');
      const instrumented=['api','platform'].includes(name)?['--require',logPrefix,...args]:args;
      let child;
      try{child=track(spawn(process.execPath,instrumented,{cwd,env:{...env,METAONTOOS_LOG_PREFIX:'1'},detached:true,windowsHide:true,stdio:['ignore',log,log]}));}finally{closeSync(log);}
      await new Promise((accept,reject)=>{child.once('spawn',accept);child.once('error',reject);});
      const info=processInfo(child.pid);
      if(!info)throw new Error(`${name} exited during startup. Inspect ${resolve(runtimeRoot,`${name}.log`)}.`);
      return {pid:child.pid,createdAt:info.createdAt,marker};
    }
    const main=resolve(checkout,'backend/src/main.ts');
    receipt.api=await launch('api',['--require',resolve(checkout,'backend/node_modules/tsx/dist/preflight.cjs'),'--import',pathToFileURL(resolve(checkout,'backend/node_modules/tsx/dist/loader.mjs')).href,main],resolve(checkout,'backend'),{...common,TSX_TSCONFIG_PATH:resolve(checkout,'backend/tsconfig.json')},main);
    await waitFor(async()=>{try{const response=await fetch(`http://${demoConfig.host}:${DEMO_API_PORT}/health`,{signal:AbortSignal.timeout(1500)});return response.ok&&(await response.json()).ready===true;}catch{return false;}},'Demo API');
    if(!ownsDevelopmentProcess(receipt.api,processInfo(receipt.api.pid)))throw new Error('Demo API process identity changed during startup.');
    const personal=resolve(integration,'scripts/start-personal-runtime.mjs');
    receipt.platform=await launch('platform',[personal],checkout,{...common,METAONTOOS_DSH_PORT:String(DEMO_PLATFORM_PORT),METAONTOOS_PERSONAL_RUNTIME_ROOT:resolve(runtimeRoot,'personal-dsh'),METAONTOOS_PLATFORM_DIR:demoConfig.platformDirectory,METAONTOOS_ACTIVE_RUNTIME_FILE:resolve(runtimeRoot,'active-runtime.json'),METAONTOOS_WEBSITE_ROOT:websiteRoot},personal);
    await waitFor(async()=>{try{const result=await readJson(platformReceipt);return result.pid===receipt.platform.pid&&(await fetch(`${baseOrigin}/login`,{signal:AbortSignal.timeout(1000)})).ok;}catch{return false;}},'Demo gateway');
    if(!Object.values(running(receipt)).every(Boolean))throw new Error('Demo process identity changed during startup.');
    await writeFile(receiptPath,JSON.stringify(receipt,null,2)+'\n');
  });
  console.log(`Demo stack ready: ${baseOrigin}/login (API http://${demoConfig.host}:${DEMO_API_PORT})`);
  console.log('Next: npm run demo:bootstrap, then node scripts/demo-gate.mjs --base '+baseOrigin);
}

async function stop(receipt) {
  const processes=[receipt?.platform,receipt?.api].filter(Boolean);
  // Validate the whole receipt before stopping either service.
  const current=processes.map(recorded=>({recorded,current:processInfo(recorded.pid)}));
  if(current.some(item=>item.current&&!ownsDevelopmentProcess(item.recorded,item.current)))throw new Error('Demo process identity changed; inspect the recorded processes before stopping them.');
  for(const item of current)if(item.current)process.kill(item.recorded.pid);
  await waitFor(async()=>current.every(item=>!processInfo(item.recorded.pid)),'Demo service shutdown',15000);
  await unlink(receiptPath).catch(error=>{if(error.code!=='ENOENT')throw error;});
}

function running(receipt) {
  const platform=ownsDevelopmentProcess(receipt?.platform,receipt?.platform?processInfo(receipt.platform.pid):null);
  const api=ownsDevelopmentProcess(receipt?.api,receipt?.api?processInfo(receipt.api.pid):null);
  return {platform,api};
}

async function status(receipt) {
  const {platform,api}=running(receipt);
  const websiteBuilt=await exists(resolve(websiteRoot,'index.html'));
  console.log(JSON.stringify({sourceRoot:demoConfig.sourceRoot,currentRevision:git('rev-parse','HEAD'),pinSha:demoConfig.pinSha??null,runningRevision:receipt?.revision??null,worktreeDirty:receipt?.dirty??null,workspaceId:DEMO_WORKSPACE_ID,login:`${baseOrigin}/login`,workbench:`${baseOrigin}/workbench`,api:`http://${demoConfig.host}:${DEMO_API_PORT}`,gatewayRunning:platform,apiRunning:api,websiteBuilt,runtimeRoot,privateConfig,isolatedFrom:'3103/3104 (fixed instance, workspace local-ontology)'},null,2));
  return platform&&api;
}

async function fetchJson(url,init={}) {
  try{
    const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(15000),...init});
    const text=await response.text();
    let body=null;try{body=text?JSON.parse(text):null;}catch{body=text.slice(0,400);}
    return {status:response.status,body,headers:response.headers};
  }catch(error){return {status:0,body:null,error:error.message};}
}

/** One-time administrator bootstrap for the empty demo workspace. Creates identity, no business data. */
async function bootstrap() {
  const receipt=await readJsonOptional(receiptPath);
  if(!Object.values(running(receipt)).every(Boolean))throw new Error('The demo stack is not running. Run npm run demo:start first.');
  const credentials=await readJsonOptional(credentialsPath);
  if(!credentials)throw new Error(`Demo credentials are missing (${credentialsPath}); delete the demo private configuration and recreate the empty workspace before bootstrapping.`);
  const config=await fetchJson(`${baseOrigin}/metaontoos-platform/auth/config`);
  if(config.status!==200||config.body?.mode!=='account')throw new Error(`The demo account service is not ready (HTTP ${config.status}). Inspect ${resolve(runtimeRoot,'platform.log')}.`);
  let created=false;
  if(config.body.bootstrapRequired){
    if(config.body.bootstrapEmail!==DEMO_BOOTSTRAP_EMAIL)throw new Error('The running stack does not expect the demo bootstrap administrator.');
    const result=await fetchJson(`${baseOrigin}/metaontoos-platform/auth/initialize`,{method:'POST',headers:{'content-type':'application/json',origin:baseOrigin},body:JSON.stringify({email:credentials.email,password:credentials.password,bootstrapToken:credentials.bootstrapToken})});
    if(result.status!==200)throw new Error(`Demo administrator bootstrap failed (HTTP ${result.status}): ${JSON.stringify(result.body).slice(0,300)}`);
    created=true;
  }
  const session=await fetchJson(`${baseOrigin}/metaontoos-platform/auth/dev-login`);
  // A personal runtime answers dev-login with 303 to its progress page and the session cookie;
  // the fixed-instance gateway answers 200. Both prove the demo account is usable.
  const cookies=session.headers?.getSetCookie?.()??[];
  const cookie=cookies.find(item=>item.startsWith('metaontoos_session='));
  if((session.status!==200&&session.status!==303)||!cookie)throw new Error(`Demo dev-login failed (HTTP ${session.status}). The demo workspace identity may not match ${credentialsPath}.`);
  const verified=await fetchJson(`${baseOrigin}/metaontoos-platform/auth/session`,{headers:{cookie}});
  if(verified.status!==200)throw new Error(`The demo session is not readable (HTTP ${verified.status}).`);
  console.log(JSON.stringify({workspaceId:DEMO_WORKSPACE_ID,email:session.body?.user?.email??verified.body?.user?.email??credentials.email,principalId:verified.body?.user?.principalId??null,label:verified.body?.user?.label??null,initialized:created,note:created?'Administrator bound and demo workspace created.':'Workspace already initialized; verified dev-login.'},null,2));
}

try {
  if(!['start','restart','stop','status','bootstrap'].includes(command))throw new Error('Use demo:start, demo:status, demo:stop, demo:restart or demo:bootstrap.');
  await mkdir(runtimeRoot,{recursive:true,mode:0o700});
  if(command==='status'){await status(await readJsonOptional(receiptPath));}
  else if(command==='bootstrap'){await bootstrap();}
  else {
    const lockPath=resolve(runtimeRoot,'command.lock');
    const lock=await open(lockPath,'wx').catch(()=>{throw new Error('Another demo command is running (command.lock).');});
    try {
      const receipt=await readJsonOptional(receiptPath);
      if(command==='stop'){await stop(receipt);console.log('Demo services stopped; runtime data retained.');}
      else if(command==='start'&&receipt){if(!Object.values(running(receipt)).every(Boolean))throw new Error('The recorded demo environment is incomplete. Run npm run demo:restart.');await status(receipt);}
      else {const prepared=await preflight();await build(prepared);if(command==='restart')await stop(receipt);await start(prepared);}
    }finally{await lock.close();await unlink(lockPath);}
  }
}catch(error){console.error(error.message);process.exitCode=1;}
