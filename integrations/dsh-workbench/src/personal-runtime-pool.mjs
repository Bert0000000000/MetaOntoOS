import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile,readFile,rm,chmod} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {userInfo} from 'node:os';
import {request} from 'node:http';
import {request as requestHttps} from 'node:https';
const execute=promisify(execFile);
const hash=value=>createHash('sha256').update(value).digest('hex');
const LABEL='io.metaontoos.personal-runtime';
export async function dockerRun(args) {const {stdout}=await execute('docker',args,{windowsHide:true,maxBuffer:4*1024*1024,timeout:120000});return stdout;}
// Node fetch forbids changing Host in some versions; the signed native cookie must use the public authority.
async function bootstrapFetch(url,{headers}) {
  return new Promise((resolve,reject)=>{const req=(url.startsWith('https:')?requestHttps:request)(url,{headers,timeout:10000},res=>{res.resume();resolve({status:res.statusCode,headers:new Headers({'set-cookie':res.headers['set-cookie']?.[0]??''})});});req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',reject);req.end();});
}
function ownerKey(owner){if(!owner||![owner.workspaceId,owner.accountId,owner.capability].every(value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!/[\r\n\0]/.test(value)))throw new Error('Invalid personal runtime owner.');return hash(JSON.stringify([owner.workspaceId,owner.accountId]));}
async function privateDirectory(path) {
  await mkdir(path,{recursive:true,mode:0o700});
  if(process.platform==='win32') {
    const principal=`${process.env.USERDOMAIN?process.env.USERDOMAIN+'\\':''}${userInfo().username}`;
    await execute('icacls',[path,'/inheritance:r','/grant:r',`${principal}:(OI)(CI)F`],{windowsHide:true});
  } else await chmod(path,0o700);
}
/** Trusted host only. Never return this object's native cookie/origin through browser APIs. */
export function createPersonalRuntimePool({runtimeRoot,image,brokerOrigin,publicOrigin,prefix='metaontoos-personal',run=dockerRun,fetch=bootstrapFetch,readinessTimeoutMs=90000}) {
  if(!runtimeRoot||!/^[-a-zA-Z0-9][a-zA-Z0-9._/:@-]*$/.test(image??'')||image.startsWith('-')||!brokerOrigin||!publicOrigin||!/^[-a-z0-9]{1,40}$/.test(prefix))throw new Error('Invalid personal runtime configuration.');
  const base=resolve(runtimeRoot),namespace=hash(process.platform==='win32'?base.toLowerCase():base).slice(0,12),authority=new URL(publicOrigin).host;
  for(const origin of [brokerOrigin,publicOrigin]){const url=new URL(origin);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||/[\r\n\0]/.test(origin))throw new Error('Invalid personal runtime configuration.');}
  const states=new Map(),queues=new Map();let closed=false;
  const labels=key=>[`${LABEL}=true`,`${LABEL}.pool=${namespace}`,`${LABEL}.owner=${key}`];
  const labelArgs=key=>labels(key).flatMap(label=>['--label',label]);
  async function inspect(kind,name){try{return JSON.parse(await run(kind==='container'?['inspect',name]:[kind,'inspect',name]))[0];}catch{return undefined;}}
  function owned(object,key){const value=object?.Config?.Labels??object?.Labels;return value?.[LABEL]==='true'&&value?.[`${LABEL}.pool`]===namespace&&value?.[`${LABEL}.owner`]===key;}
  async function removeContainer(id,key){const object=await inspect('container',id);if(!object)return;if(!owned(object,key))throw new Error('ownership');if(object.State?.Running)await run(['stop','--time','10',id]);await run(['rm','--force',id]);}
  async function prepare(kind,name,key){let object=await inspect(kind,name);if(!object){await run([kind,'create',...labelArgs(key),name]);object=await inspect(kind,name);}if(!owned(object,key))throw new Error('ownership');}
  async function release(state,key){if(!state)return;await removeContainer(state.id,key);const network=await inspect('network',state.network);if(network){if(!owned(network,key))throw new Error('ownership');await run(['network','rm',state.network]);}await rm(join(state.directory,'launch.env'),{force:true});await rm(join(state.directory,'readiness.json'),{force:true});await rm(join(state.directory,'lock'),{recursive:true,force:true});states.delete(key);}
  async function launch(owner,key) {
    const directory=join(base,key),id=`${prefix}-${namespace}-${key.slice(0,20)}`,home=`${id}-home`,work=`${id}-work`,network=`${id}-net`;
    await privateDirectory(directory);
    const lock=join(directory,'lock');
    try {await mkdir(lock);await writeFile(join(lock,'pid'),String(process.pid),{mode:0o600});}
    catch(error){
      if(error.code!=='EEXIST')throw error;
      const pid=Number(await readFile(join(lock,'pid'),'utf8').catch(()=>'0'));let alive=true;try{if(!pid)throw new Error();process.kill(pid,0);}catch{alive=false;}
      if(alive)throw new Error('owned by another live manager');
      await rm(lock,{recursive:true,force:true});await mkdir(lock);await writeFile(join(lock,'pid'),String(process.pid),{mode:0o600});
    }
    const state={id,directory,network,capability:owner.capability};states.set(key,state);
    try {
      await removeContainer(id,key);
      await prepare('volume',home,key);await prepare('volume',work,key);await prepare('network',network,key);
      const envPath=join(directory,'launch.env');
      await writeFile(envPath,`METAONTOOS_BROKER_ORIGIN=${brokerOrigin}\nMETAONTOOS_BROKER_CAPABILITY=${owner.capability}\nMETAONTOOS_PUBLIC_ORIGIN=${new URL(publicOrigin).origin}\n`,{mode:0o600});
      await run(['run','--detach','--name',id,...labelArgs(key),'--network',network,...(process.platform==='win32'?[]:['--add-host','host.docker.internal:host-gateway']),'--read-only','--init','--cap-drop=ALL','--security-opt=no-new-privileges','--cpus=1','--memory=1g','--memory-swap=1g','--pids-limit=128','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=128m,mode=1777','--tmpfs','/run/dsh:rw,nosuid,nodev,noexec,size=16m,uid=1000,gid=1000,mode=0700','--log-driver=json-file','--log-opt=max-size=5m','--log-opt=max-file=2','--publish','127.0.0.1::3080','--mount',`type=volume,source=${home},target=/home/dsh`,'--mount',`type=volume,source=${work},target=/workspace`,'--env-file',envPath,image]);
      const deadline=Date.now()+readinessTimeoutMs;let entryUrl,port;
      while(Date.now()<deadline){
        const info=await inspect('container',id);if(!owned(info,key)||!info.State?.Running)throw new Error('not running');
        const binding=info.NetworkSettings?.Ports?.['3080/tcp']?.find(item=>item.HostIp==='127.0.0.1');
        port=Number(binding?.HostPort);
        try {const receipt=JSON.parse(await run(['exec',id,'cat','/run/dsh/runtime.json']));entryUrl=new URL(receipt.entryUrl);if(!entryUrl.searchParams.get('token')||!Number.isInteger(port)||port<1||port>65535)throw new Error();break;}catch{await new Promise(r=>setTimeout(r,200));}
      }
      if(!entryUrl)throw new Error('readiness timeout');
      const origin=`http://127.0.0.1:${port}`;
      const response=await fetch(`${origin}/?token=${encodeURIComponent(entryUrl.searchParams.get('token'))}`,{redirect:'manual',headers:{Host:authority}});
      const cookie=response.headers.get('set-cookie')?.split(';')[0];
      if(response.status!==303||!/^dsh-auth-[^=;\s]+=[^;\r\n]+$/.test(cookie??''))throw new Error('admission failed');
      state.result=Object.freeze({id,origin,authority,cookie});
      await writeFile(join(directory,'readiness.json'),JSON.stringify({id,origin,authority,startedAt:new Date().toISOString()}),{mode:0o600});
      await rm(envPath,{force:true});return state.result;
    }catch{await release(state,key).catch(()=>{});throw new Error('Personal runtime unavailable.');}
  }
  function serialize(key,task){const result=(queues.get(key)??Promise.resolve()).then(task);const settled=result.then(()=>undefined,()=>undefined);queues.set(key,settled);void settled.then(()=>{if(queues.get(key)===settled)queues.delete(key);});return result;}
  return {
    async ensure(owner){const key=ownerKey(owner);return serialize(key,async()=>{
      if(closed)throw new Error('Personal runtime unavailable.');
      try {
        const current=states.get(key);
        if(current&&current.capability===owner.capability){const info=await inspect('container',current.id);if(owned(info,key)&&info.State?.Running)return current.result;}
        if(current)await release(current,key);
        return await launch(owner,key);
      }catch{throw new Error('Personal runtime unavailable.');}
    });},
    async stop(owner){const key=ownerKey(owner);try{return await serialize(key,()=>release(states.get(key),key));}catch{throw new Error('Personal runtime unavailable.');}},
    async close(){closed=true;await Promise.all([...queues.values()]);try{await Promise.all([...states].map(([key,state])=>serialize(key,()=>release(state,key))));}catch{throw new Error('Personal runtime unavailable.');}}
  };
}
