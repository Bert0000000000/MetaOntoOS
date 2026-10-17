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
const [raw,config]=await Promise.all([readFile(privatePath,'utf8').then(JSON.parse),readOntologyApiConfig(root)]);
if(config?.authMode!=='account'||raw.apiToken!==config.token||config.origin!==`http://127.0.0.1:${raw.port}`)throw new Error('A consistent configured platform account service is required.');
console.log(`Personal runtime config: ${config.origin} workspace=${raw.workspaceId} file=${privatePath}`);
const port=Number(process.env.METAONTOOS_DSH_PORT||'3103'),image=process.env.METAONTOOS_PERSONAL_RUNTIME_IMAGE||'metaontoos-personal-dsh:0.2.1-alpha.2';
const {stdout:imageId}=await run('docker',['image','inspect','--format','{{.Id}}',image],{windowsHide:true});
if(!/^sha256:[a-f0-9]{64}$/.test(imageId.trim()))throw new Error('Personal runtime image identity unavailable.');
const runtimeRoot=process.env.METAONTOOS_PERSONAL_RUNTIME_ROOT||resolve(root,'.local/personal-users');
const inferenceToken=process.env.METAONTOOS_RECOGNITION_TOKEN||createHash('sha256').update('metaontoos-recognition-service:v1\0'+config.token).digest('hex');
const instance=await startPersonalRuntime({config,workspaceId:raw.workspaceId,port,runtimeRoot,image:imageId.trim(),websiteRoot:process.env.METAONTOOS_WEBSITE_ROOT||resolve(root,'../../frontend/apps/website/dist'),inferenceToken});
const receiptRoot=resolve(root,process.env.METAONTOOS_PLATFORM_DIR||'.local/platform');await mkdir(receiptRoot,{recursive:true});
await writeFile(resolve(receiptRoot,'runtime.json'),JSON.stringify({origin:instance.origin,entryUrl:instance.origin+'/',pid:process.pid,version:'0.2.1-alpha.2',mode:'personal-runtime',imageId:imageId.trim(),startedAt:new Date().toISOString()},null,2));
console.log(`Personal dsh gateway ready: ${instance.origin}/`);
let ending=false;async function stop(){if(ending)return;ending=true;await instance.close();process.exit(0);}
process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
