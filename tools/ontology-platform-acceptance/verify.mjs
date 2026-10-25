/** Isolated real-provider acceptance orchestration. Credentials never enter receipts. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {root,privateRoot,guardEnvironment,freePort,canonicalSnapshot,verifyPostgresContainer,namespaceCount} from './environment.mjs';
import {inspectRuntime,sourceManifest} from '../ontology-g0/runtime.mjs';
import {dshRuntimePatch} from '../../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';
import {validateEffectiveUi,finishRegressionReport} from './safety.mjs';
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const integration=resolve(root,'integrations/dsh-workbench');
const configPath=resolve(privateRoot,'ui-config.private.json');
const timestamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
export async function loadEnvironment(permit){
 assert.equal(process.env.METAONTOOS_PLATFORM_ACCEPTANCE,'1','Explicit isolated acceptance opt-in required');
 const saved=await json(resolve(privateRoot,'plan.private.json'));guardEnvironment(saved.plan);
 validateEffectiveUi(saved,await json(configPath),permit);
 verifyPostgresContainer(JSON.parse(execFileSync('docker',['inspect','supabase_db_metaontoos'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}))[0]);inspectRuntime('neo4j');
 if((await json(resolve(root,'backend/.local/runtime-config.json'))).databaseUrl!==saved.plan.applicationUrl||(await json(resolve(root,'backend/.local/migration-admin.json'))).databaseUrl!==saved.plan.adminUrl)throw new Error('DATABASE_CONFIGURATION_REJECTED');
 return saved;
}
export function executionEnv(saved,ui=false){return {...process.env,NODE_ENV:'test',METAONTOOS_TEST_DATABASE_NAME:saved.plan.databaseName,METAONTOOS_ACCEPTANCE_MUTATIONS:'true',METAONTOOS_API_CONFIG:ui?configPath:resolve(root,'backend/.local/runtime-config.json'),METAONTOOS_ONTOLOGY_CONFIG:ui?configPath:resolve(root,'backend/.local/runtime-config.json'),TSX_TSCONFIG_PATH:resolve(root,'backend/tsconfig.json')};}
function run(args,{cwd=root,env,log}){return new Promise((done,reject)=>{const fd=openSync(log,'a');let child;try{child=spawn(process.execPath,args,{cwd,env,windowsHide:true,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}child.once('error',reject);child.once('exit',(code,signal)=>done({code,signal}));});}
export async function source(){const tracked=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','--','backend/src','frontend/packages/workbench/src','integrations/dsh-workbench/src','tools/ontology-platform-acceptance'],{cwd:root,encoding:'utf8'}).trim().split(/\r?\n/);return {head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),manifest:await sourceManifest(root,tracked)};}
export async function regression(){
 const saved=await loadEnvironment(),attempt=timestamp(),directory=resolve(privateRoot,'regression-'+attempt);await mkdir(directory,{recursive:true});
 const packageJson=await json(resolve(root,'backend/package.json')),files=await readdir(resolve(root,'backend/tests')),results=[];
 for(const name of ['test','test:db']){
  const tokens=packageJson.scripts[name].split(' ').slice(1),args=[];
  for(const token of tokens){if(token.includes('*')){const pattern=new RegExp('^'+token.slice(6).replaceAll('.','\\.').replaceAll('*','.*')+'$');args.push(...files.filter(file=>pattern.test(file)).map(file=>'tests/'+file));}else args.push(token);}
  const startedAt=new Date().toISOString(),outcome=await run([resolve(root,'backend/node_modules/tsx/dist/cli.mjs'),...args],{cwd:resolve(root,'backend'),env:executionEnv(saved),log:resolve(directory,name.replace(':','-')+'.log')});
  results.push({name,startedAt,endedAt:new Date().toISOString(),...outcome});console.log(JSON.stringify(results.at(-1)));
 }
 const report={databaseName:saved.plan.databaseName,authMode:'baseline-with-auth-disabled',source:await source(),results};return finishRegressionReport(report,resolve(directory,'receipt.json'));
}
async function waitFor(check,label){for(let n=0;n<160;n++){try{if(await check())return;}catch{}await delay(250);}throw new Error(label+' readiness timeout');}
const apiArgs=()=>['--require',resolve(root,'backend/node_modules/tsx/dist/preflight.cjs'),'--import',pathToFileURL(resolve(root,'backend/node_modules/tsx/dist/loader.mjs')).href,resolve(root,'backend/src/main.ts')];
export async function start(){
 const saved=await loadEnvironment();await Promise.all([freePort(56653),freePort(56654)]);
 const processFile=resolve(privateRoot,'processes.private.json');
 let previous;try{previous=await json(processFile);}catch(error){if(error.code!=='ENOENT')throw error;}
 if(!previous){const count=await namespaceCount(inspectRuntime('neo4j'),saved.ui.ontologyKernel.namespace);assert.equal(count,0,'First start requires still-empty generated namespace');await writeFile(resolve(privateRoot,'first-start-namespace.json'),JSON.stringify({at:new Date().toISOString(),count},null,2),{flag:'wx'});}
 const env={...executionEnv(saved,true),METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PLATFORM_DIR:'.local/ontology-platform-live',METAONTOOS_WEBSITE_ROOT:resolve(root,'frontend/apps/website/dist'),DSH_HOME:resolve(privateRoot,'dsh-home')};
 const patch=resolve(privateRoot,'workbench.patch.yml'),documents=resolve(privateRoot,'documents');await mkdir(documents,{recursive:true});
 await writeFile(patch,`${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documents)}\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(integration,'.local/ontology-platform-live/plugin/host.mjs')).href)}\n`);
 const processes=[],record={startedAt:new Date().toISOString(),processes,previousProcesses:previous?[...(previous.previousProcesses??[]),...previous.processes]:[],source:await source()};
 const launch=async(name,args,cwd)=>{const log=resolve(privateRoot,name+'-'+timestamp()+'.log'),fd=openSync(log,'a');let child;try{child=spawn(process.execPath,args,{cwd,env,windowsHide:true,detached:true,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}child.unref();processes.push({name,pid:child.pid,args,log});await writeFile(processFile,JSON.stringify(record,null,2));return child;};
 await launch('backend',apiArgs(),resolve(root,'backend'));await waitFor(async()=>(await fetch('http://127.0.0.1:56654/health')).ok,'Backend');
 await launch('workbench',[resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port','56653','--no-open'],root);
 await waitFor(async()=>{const response=await fetch('http://127.0.0.1:56653/metaontoos-platform/auth/config');return response.ok&&(await response.json()).mode==='account';},'Workbench');
 return {origin:'http://127.0.0.1:56653',processes:processes.map(({name,pid})=>({name,pid}))};
}
export async function snapshot(){const result=canonicalSnapshot(),path=resolve(privateRoot,'canonical-'+timestamp()+'.json');await writeFile(path,JSON.stringify(result,null,2));return {path,tables:result.tables.length};}
async function restartOwned(name,permit){
 const saved=await loadEnvironment(permit),file=resolve(privateRoot,'processes.private.json'),record=await json(file),owned=record.processes.find(p=>p.name===name);assert.ok(Number.isSafeInteger(owned?.pid));
 const isBackend=name==='backend',port=isBackend?56654:56653,args=isBackend?apiArgs():[resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',resolve(privateRoot,'workbench.patch.yml'),'--host','127.0.0.1','--port','56653','--no-open'];assert.deepEqual(owned.args,args,'Owned process must use exact expected acceptance arguments');
 const inspected=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',`Get-CimInstance Win32_Process -Filter "ProcessId = ${owned.pid}" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress`],{encoding:'utf8'}));
 assert.equal(inspected.ProcessId,owned.pid);for(const arg of args)assert.ok(inspected.CommandLine.includes(arg),'Owned process arguments must match receipt');
 process.kill(owned.pid);await waitFor(async()=>{try{await freePort(port);return true;}catch{return false;}},'Owned process shutdown');
 const env={...executionEnv(saved,true),...isBackend?{}:{METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PLATFORM_DIR:'.local/ontology-platform-live',METAONTOOS_WEBSITE_ROOT:resolve(root,'frontend/apps/website/dist'),DSH_HOME:resolve(privateRoot,'dsh-home')}};
 const log=resolve(privateRoot,name+'-restarted-'+timestamp()+'.log'),fd=openSync(log,'a');let child;try{child=spawn(process.execPath,args,{cwd:isBackend?resolve(root,'backend'):root,env,windowsHide:true,detached:true,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}child.unref();
 const next={name,pid:child.pid,args,log};record.previousProcesses??=[];record.previousProcesses.push(owned);record.processes=record.processes.map(p=>p.name===name?next:p);record.lastRestartAt=new Date().toISOString();record.source=await source();await writeFile(file,JSON.stringify(record,null,2));
 await waitFor(async()=>{const r=await fetch(isBackend?'http://127.0.0.1:56654/health':'http://127.0.0.1:56653/metaontoos-platform/auth/config');return r.ok&&(isBackend||(await r.json()).mode==='account');},'Restarted '+name);return {name,previousPid:owned.pid,pid:child.pid,sourceHead:record.source.head,sourceManifestSha256:record.source.manifest.sha256,...isBackend?{}:{hostSha256:createHash('sha256').update(await readFile(resolve(integration,'src/semantic-api-host.mjs'))).digest('hex')}};
}
export const restartBackend=permit=>restartOwned('backend',permit);
export const restartWorkbench=()=>restartOwned('workbench');
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const command=process.argv[2];if(command==='regression')await regression();else if(command==='start')console.log(JSON.stringify(await start()));else if(command==='restart-backend')console.log(JSON.stringify(await restartBackend()));else if(command==='restart-workbench')console.log(JSON.stringify(await restartWorkbench()));else if(command==='snapshot')console.log(JSON.stringify(await snapshot()));else throw new Error('Use regression, start, restart-backend, restart-workbench or snapshot');}
 catch(error){console.error(String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted database URL]'));process.exitCode=1;}
}
