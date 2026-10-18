import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {readOntologyApiConfig} from '../src/ontology-api-host.mjs';
import {startPersonalRuntime} from '../src/personal-runtime-server.mjs';
const run=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url));
const privatePath=process.env.METAONTOOS_ONTOLOGY_CONFIG||process.env.METAONTOOS_API_CONFIG||resolve(root,'../../backend/.local/runtime-config.json');
// Both readers must use the same private file; a stale fallback would bind the
// broker to another workspace's token and turn every host write into a 401.
process.env.METAONTOOS_ONTOLOGY_CONFIG=privatePath;
const [raw,config,manifest]=await Promise.all([readFile(privatePath,'utf8').then(JSON.parse),readOntologyApiConfig(root),readFile(resolve(root,'package.json'),'utf8').then(JSON.parse)]);
if(config?.authMode!=='account'||raw.apiToken!==config.token||config.origin!==`http://127.0.0.1:${raw.port}`)throw new Error('A consistent configured platform account service is required.');
console.log(`Personal runtime config: ${config.origin} workspace=${raw.workspaceId} file=${privatePath}`);
const version=manifest.dependencies?.['@deepseek-ai/dsh'];
if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version??''))throw new Error('Pinned dsh version is invalid.');
const port=Number(process.env.METAONTOOS_DSH_PORT||'3103'),selectionFile=process.env.METAONTOOS_ACTIVE_RUNTIME_FILE||resolve(root,'.local/active-runtime.json');
let selected=null;
try{const value=JSON.parse(await readFile(selectionFile,'utf8'));if(value?.schemaVersion===1&&/^sha256:[a-f0-9]{64}$/.test(value.imageId)&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value.version)&&typeof value.tag==='string')selected=value;}catch{}
const inspectImage=async reference=>{try{const {stdout}=await run('docker',['image','inspect','--format','{{.Id}}',reference],{windowsHide:true});const id=stdout.trim();return /^sha256:[a-f0-9]{64}$/.test(id)?id:null;}catch{return null;}};
let imageId=null,activeVersion=version;
const configuredImage=process.env.METAONTOOS_PERSONAL_RUNTIME_IMAGE;
if(configuredImage){imageId=await inspectImage(configuredImage);if(!imageId)throw new Error('Configured personal runtime image is unavailable.');}
if(!imageId&&selected){imageId=await inspectImage(selected.imageId)||await inspectImage(selected.tag);if(imageId)activeVersion=selected.version;}
if(!imageId)imageId=await inspectImage(`metaontoos-personal-dsh:${version}`);
if(!imageId)throw new Error('Personal runtime image identity unavailable.');
const runtimeRoot=process.env.METAONTOOS_PERSONAL_RUNTIME_ROOT||resolve(root,'.local/personal-users');
const inferenceToken=process.env.METAONTOOS_RECOGNITION_TOKEN||createHash('sha256').update('metaontoos-recognition-service:v1\0'+config.token).digest('hex');
const instance=await startPersonalRuntime({config,workspaceId:raw.workspaceId,port,publicOrigin:raw.webOrigin?.startsWith('https:')?raw.webOrigin:undefined,runtimeRoot,image:imageId,websiteRoot:process.env.METAONTOOS_WEBSITE_ROOT||resolve(root,'../../frontend/apps/website/dist'),inferenceToken,selectionFile});
const receiptRoot=resolve(root,process.env.METAONTOOS_PLATFORM_DIR||'.local/platform');await mkdir(receiptRoot,{recursive:true});
await writeFile(resolve(receiptRoot,'runtime.json'),JSON.stringify({origin:instance.origin,entryUrl:instance.origin+'/workbench',pid:process.pid,version:activeVersion,mode:'personal-runtime',imageId,startedAt:new Date().toISOString()},null,2));
console.log(`Personal dsh gateway ready: ${instance.origin}/`);
let ending=false;async function stop(){if(ending)return;ending=true;await instance.close();process.exit(0);}
process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
