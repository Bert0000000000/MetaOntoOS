import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile,lstat,rm,chmod} from 'node:fs/promises';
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
function ownerKey(owner){if(!owner||owner.administration!==undefined&&typeof owner.administration!=='boolean'||![owner.workspaceId,owner.accountId,owner.capability].every(value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!/[\r\n\0]/.test(value)))throw new Error('Invalid personal runtime owner.');return hash(JSON.stringify([owner.workspaceId,owner.accountId]));}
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
  const labels=(key,nonce,kind)=>[`${LABEL}=true`,`${LABEL}.pool=${namespace}`,`${LABEL}.owner=${key}`,...nonce?[`${LABEL}.manager-pid=${process.pid}`,`${LABEL}.manager-nonce=${nonce}`,`${LABEL}.kind=${kind}`]:[]];
  const labelArgs=(key,nonce,kind)=>labels(key,nonce,kind).flatMap(label=>['--label',label]);
  async function inspect(kind,name){
    try{return JSON.parse(await run(kind==='container'?['inspect',name]:[kind,'inspect',name]))[0];}
    catch(error){if(/(?:No such (?:object|container|volume|network)|network [^\r\n]* not found)/i.test(error.stderr??''))return undefined;throw new Error('Docker resource inspection unavailable.');}
  }
  function owned(object,key,nonce,kind){const value=object?.Config?.Labels??object?.Labels;return value?.[LABEL]==='true'&&value?.[`${LABEL}.pool`]===namespace&&value?.[`${LABEL}.owner`]===key&&(!nonce||value?.[`${LABEL}.manager-nonce`]===nonce&&value?.[`${LABEL}.kind`]===kind);}
  function record(object,key){const value=object?.Config?.Labels,pid=Number(value?.[`${LABEL}.manager-pid`]),nonce=value?.[`${LABEL}.manager-nonce`];if(!owned(object,key)||value?.[`${LABEL}.kind`]!=='lease'||!Number.isInteger(pid)||pid<1||pid>2147483647||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(nonce)||!object.Id)return;return {id:object.Id,pid,nonce};}
  function exited(pid){if(pid===process.pid)return false;try{process.kill(pid,0);return false;}catch(error){return error.code==='ESRCH';}}
  const privateFiles=(directory,nonce)=>({env:join(directory,`${nonce}.env`),receipt:join(directory,`${nonce}.readiness.json`)});
  async function removeFiles(directory,nonce){const files=privateFiles(directory,nonce);await rm(files.env,{force:true});await rm(files.receipt,{force:true});}
  // Names can be reused after removal. Never send a destructive command against a mutable Docker name.
  async function removeOwned(kind,object,key,nonce,role){
    if(!object?.Id)throw new Error('immutable identity required');
    const current=await inspect(kind,object.Id);if(!current)return;
    if(current.Id!==object.Id||!owned(current,key,nonce,role))throw new Error('ownership');
    const mutate=async args=>{try{await run(args);}catch(error){if(await inspect(kind,object.Id))throw error;}};
    if(kind==='container'){if(current.State?.Running)await mutate(['stop','--time','10',object.Id]);await mutate(['rm','--force',object.Id]);}
    else await mutate(['network','rm',object.Id]);
  }
  async function prepare(kind,name,key,nonce){let object=await inspect(kind,name);if(!object){await run([kind,'create',...labelArgs(key,nonce,kind),name]);object=await inspect(kind,name);}if(!owned(object,key,nonce,kind))throw new Error('ownership');return object;}
  async function recover(id,directory,key,stale){
    const current=record(await inspect('container',stale.id),key);if(!current)return;
    if(current.nonce!==stale.nonce||current.pid!==stale.pid||!exited(stale.pid))throw new Error('lease is not stale');
    const native=await inspect('container',id);
    if(native){if(!owned(native,key,stale.nonce,'native'))throw new Error('activation no longer belongs to stale lease');await removeOwned('container',native,key,stale.nonce,'native');}
    const network=await inspect('network',`${id}-net-${stale.nonce.slice(0,12)}`);
    if(network)await removeOwned('network',network,key,stale.nonce,'network');
    await removeFiles(directory,stale.nonce);
    // Keep the immutable lease until every protected resource has been cleaned up.
    await removeOwned('container',{Id:stale.id},key,stale.nonce,'lease');
  }
  async function acquire(id,directory,key){
    // Legacy directory locks do not carry atomic holder publication. An incomplete one is never proof of abandonment.
    try{await lstat(join(directory,'lock'));throw new Error('legacy lock needs explicit recovery');}catch(error){if(error.code!=='ENOENT')throw error;}
    const nonce=randomUUID(),name=`${id}-lease`;
    for(let attempt=0;attempt<3;attempt++){
      // The daemon publishes this unique name and complete PID/nonce labels together. This lease container is never started.
      try{await run(['create','--name',name,...labelArgs(key,nonce,'lease'),'--network','none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--entrypoint','/bin/true',image]);}catch{/* Read back uncertain create outcomes or inspect the atomic winner. */}
      const holder=record(await inspect('container',name),key);
      if(!holder)throw new Error('incomplete or unreadable lease');
      if(holder.nonce===nonce&&holder.pid===process.pid)return holder;
      if(!exited(holder.pid))throw new Error('another live or uninspectable manager owns the runtime');
      await recover(id,directory,key,holder);
    }
    throw new Error('lease contention');
  }
  async function held(state,key){const current=record(await inspect('container',state.lease.id),key);return current?.id===state.lease.id&&current.nonce===state.lease.nonce&&current.pid===process.pid;}
  async function release(state,key){
    if(!state)return;if(!await held(state,key))throw new Error('manager no longer holds activation lease');
    const native=await inspect('container',state.containerId??state.id);if(native)await removeOwned('container',native,key,state.lease.nonce,'native');
    const network=await inspect('network',state.networkId??state.network);if(network)await removeOwned('network',network,key,state.lease.nonce,'network');
    await removeFiles(state.directory,state.lease.nonce);
    await removeOwned('container',{Id:state.lease.id},key,state.lease.nonce,'lease');
    if(states.get(key)===state)states.delete(key);
  }
  async function launch(owner,key) {
    const directory=join(base,key),id=`${prefix}-${namespace}-${key.slice(0,20)}`,home=`${id}-home`,work=`${id}-work`;
    await privateDirectory(directory);
    const lease=await acquire(id,directory,key),network=`${id}-net-${lease.nonce.slice(0,12)}`;
    const state={id,directory,network,lease,capability:owner.capability,administration:owner.administration===true};states.set(key,state);
    try {
      if(await inspect('container',id))throw new Error('unexpected native activation');
      await prepare('volume',home,key);await prepare('volume',work,key);state.networkId=(await prepare('network',network,key,lease.nonce)).Id;
      const envPath=privateFiles(directory,lease.nonce).env;
      await writeFile(envPath,`METAONTOOS_BROKER_ORIGIN=${brokerOrigin}\nMETAONTOOS_BROKER_CAPABILITY=${owner.capability}\nMETAONTOOS_PUBLIC_ORIGIN=${new URL(publicOrigin).origin}\nMETAONTOOS_DSH_ADMINISTRATION=${owner.administration===true?'1':'0'}\n`,{mode:0o600,flag:'wx'});
      try{await run(['run','--detach','--name',id,...labelArgs(key,lease.nonce,'native'),'--network',network,...(process.platform==='win32'?[]:['--add-host','host.docker.internal:host-gateway']),'--read-only','--init','--cap-drop=ALL','--security-opt=no-new-privileges','--cpus=1','--memory=1g','--memory-swap=1g','--pids-limit=128','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=128m,mode=1777','--tmpfs','/run/dsh:rw,nosuid,nodev,noexec,size=16m,uid=1000,gid=1000,mode=0700','--log-driver=json-file','--log-opt=max-size=5m','--log-opt=max-file=2','--publish','127.0.0.1::3080','--mount',`type=volume,source=${home},target=/home/dsh`,'--mount',`type=volume,source=${work},target=/workspace`,'--env-file',envPath,image]);}catch{/* Read back an uncertain native create before deciding whether cleanup is ours. */}
      const created=await inspect('container',id);if(!owned(created,key,lease.nonce,'native')||!created.Id)throw new Error('native activation not created');state.containerId=created.Id;
      const deadline=Date.now()+readinessTimeoutMs;let entryUrl,port;
      while(Date.now()<deadline){
        const info=await inspect('container',state.containerId);if(!owned(info,key,lease.nonce,'native')||!info.State?.Running||!await held(state,key))throw new Error('not running under own lease');
        const binding=info.NetworkSettings?.Ports?.['3080/tcp']?.find(item=>item.HostIp==='127.0.0.1');
        port=Number(binding?.HostPort);
        try {const receipt=JSON.parse(await run(['exec',state.containerId,'cat','/run/dsh/runtime.json']));entryUrl=new URL(receipt.entryUrl);if(!entryUrl.searchParams.get('token')||!Number.isInteger(port)||port<1||port>65535)throw new Error();break;}catch{await new Promise(r=>setTimeout(r,200));}
      }
      if(!entryUrl)throw new Error('readiness timeout');
      const origin=`http://127.0.0.1:${port}`;
      const response=await fetch(`${origin}/?token=${encodeURIComponent(entryUrl.searchParams.get('token'))}`,{redirect:'manual',headers:{Host:authority}});
      const cookie=response.headers.get('set-cookie')?.split(';')[0];
      if(response.status!==303||!/^dsh-auth-[^=;\s]+=[^;\r\n]+$/.test(cookie??''))throw new Error('admission failed');
      state.result=Object.freeze({id,origin,authority,cookie});
      await writeFile(privateFiles(directory,lease.nonce).receipt,JSON.stringify({id,origin,authority,startedAt:new Date().toISOString()}),{mode:0o600,flag:'wx'});
      await rm(envPath,{force:true});return state.result;
    }catch{await release(state,key).catch(()=>{});throw new Error('Personal runtime unavailable.');}
  }
  function serialize(key,task){const result=(queues.get(key)??Promise.resolve()).then(task);const settled=result.then(()=>undefined,()=>undefined);queues.set(key,settled);void settled.then(()=>{if(queues.get(key)===settled)queues.delete(key);});return result;}
  return {
    async ensure(owner){const key=ownerKey(owner);return serialize(key,async()=>{
      if(closed)throw Object.assign(new Error('Personal runtime unavailable.'),{code:'PERSONAL_RUNTIME_POOL_CLOSED'});
      try {
        const current=states.get(key);
        if(current&&current.capability===owner.capability&&current.administration===(owner.administration===true)){const info=await inspect('container',current.containerId);if(await held(current,key)&&owned(info,key,current.lease.nonce,'native')&&info.State?.Running)return current.result;}
        if(current)await release(current,key);
        return await launch(owner,key);
      }catch{throw new Error('Personal runtime unavailable.');}
    });},
    async stop(owner){const key=ownerKey(owner);try{return await serialize(key,()=>{const state=states.get(key);if(state&&state.capability===owner.capability&&state.administration===(owner.administration===true))return release(state,key);});}catch{throw new Error('Personal runtime unavailable.');}},
    async close(){closed=true;await Promise.all([...queues.values()]);try{await Promise.all([...states].map(([key,state])=>serialize(key,()=>release(state,key))));}catch{throw new Error('Personal runtime unavailable.');}}
  };
}
