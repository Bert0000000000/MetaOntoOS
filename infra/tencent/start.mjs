import {readFile,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants} from 'node:os';
import {posix} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function startApi({release,spawnImpl=spawn,processRef=process}){
 const backend=posix.join(release,'backend');
 const child=spawnImpl('/opt/metaontoos-node/bin/npm',['start'],{cwd:backend,stdio:'inherit',env:{...processRef.env,TSX_TSCONFIG_PATH:posix.join(backend,'tsconfig.json')}});
 const stop=signal=>child.kill(signal);
 const term=()=>stop('SIGTERM'),interrupt=()=>stop('SIGINT');
 processRef.on('SIGTERM',term);processRef.on('SIGINT',interrupt);
 try{return await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve(code??(128+(constants.signals[signal]??1))));});}
 finally{processRef.off('SIGTERM',term);processRef.off('SIGINT',interrupt);}
}

async function main(){
const config='/srv/metaontoos/shared/backend-config.json';
const raw=JSON.parse(await readFile(config,'utf8'));
process.env.METAONTOOS_API_CONFIG=config;
process.env.METAONTOOS_ONTOLOGY_CONFIG=config;
process.env.METAONTOOS_RECOGNITION_ORIGIN='http://127.0.0.1:3105';
process.env.METAONTOOS_RECOGNITION_TOKEN=createHash('sha256').update('metaontoos-recognition-service:v1\0'+raw.apiToken).digest('hex');
process.env.METAONTOOS_PERSONAL_RUNTIME_ROOT='/srv/metaontoos/shared/personal-dsh';
process.env.METAONTOOS_PERSONAL_RUNTIME_IMAGE='metaontoos-personal-dsh:'+process.env.METAONTOOS_REVISION;
if(process.argv[2]==='web')await import('../../integrations/dsh-workbench/scripts/start-personal-runtime.mjs');
else if(process.argv[2]==='api')process.exitCode=await startApi({release:await realpath(new URL('../..',import.meta.url))});
else throw Error('Select api or web');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(await realpath(process.argv[1])).href)await main();
