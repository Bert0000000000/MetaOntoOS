import {createHash,randomUUID} from 'node:crypto';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile,lstat,rm,chmod} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {userInfo} from 'node:os';
import {request} from 'node:http';
import {request as requestHttps} from 'node:https';
const execute=promisify(execFile);
const hash=value=>createHash('sha256').update(value).digest('hex');
const LABEL='io.metaontoos.personal-runtime';
// Nested runners whose parent cgroup was not delegated cannot apply these
// flags to a child container. Keep the strict flags as the default; only an
// explicit opt-in (used by an outer container with aggregate limits) omits them.
const RESOURCE_LIMITS=Object.freeze({
  'per-runtime':Object.freeze(['--cpus=1','--memory=1g','--memory-swap=1g','--pids-limit=128']),
  'parent-aggregate':Object.freeze([]),
});
function launchDiagnostic(error,secret) {
  let text=[error?.message,error?.stderr].filter(value=>typeof value==='string').join(' | ');
  if(typeof secret==='string'&&secret)text=text.split(secret).join('[redacted]');
  return text.replace(/[\r\n\t]+/g,' ').slice(0,2000);
}
// Shared by every pool in this process: a lease being created is already
// protected from a second pool before its Docker create response returns.
const activeLeases=new Set();
export async function dockerRun(args) {const {stdout}=await execute('docker',args,{windowsHide:true,maxBuffer:4*1024*1024,timeout:120000});return stdout;}
// Windows answers EPERM for a process that already exited but whose handles are
// not reaped yet, and for a live process owned by another account. A manager PID
// that cannot be signalled is therefore not proof of life; consult the process
// table, and keep the conservative answer when the table itself is unreadable.
function windowsProcessListed(pid){
  try{const rows=execFileSync('tasklist',['/FI',`PID eq ${pid}`,'/NH','/FO','CSV'],{windowsHide:true,encoding:'utf8',timeout:10000});return new RegExp(`,"${pid}",`).test(rows);}
  catch{return true;}
}
/** Trusted host only: whether a recorded manager PID still belongs to a live process. */
export function managerAlive(pid,{signal=(target,code)=>process.kill(target,code),listed=process.platform==='win32'?windowsProcessListed:null}={}) {
  if(pid===process.pid)return true;
  try{signal(pid,0);return true;}
  catch(error){
    if(error?.code==='ESRCH')return false;
    if(error?.code==='EPERM'&&listed)return listed(pid);
    return true;
  }
}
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
export function createPersonalRuntimePool({runtimeRoot,image,brokerOrigin,publicOrigin,prefix='metaontoos-personal',run=dockerRun,fetch=bootstrapFetch,readinessTimeoutMs=90000,healthyForMs=5000,processProbe=managerAlive,resourceLimits='per-runtime'}) {
  if(!runtimeRoot||!/^[-a-zA-Z0-9][a-zA-Z0-9._/:@-]*$/.test(image??'')||image.startsWith('-')||!brokerOrigin||!publicOrigin||!/^[-a-z0-9]{1,40}$/.test(prefix))throw new Error('Invalid personal runtime configuration.');
  if(!Number.isFinite(healthyForMs)||healthyForMs<0||healthyForMs>60000)throw new Error('Invalid personal runtime health window.');
  if(!Object.hasOwn(RESOURCE_LIMITS,resourceLimits))throw new Error('Invalid personal runtime resource limits policy.');
  const resourceLimitArgs=RESOURCE_LIMITS[resourceLimits];
  let imageId=image;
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
  function exited(pid){return !processProbe(pid);}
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
  async function removeStaleNative(id,directory,key,currentNonce,{keepCurrent=true}={}){
    const native=await inspect('container',id);if(!native)return;
    const labels=native.Config?.Labels??{},nonce=labels[`${LABEL}.manager-nonce`],pid=Number(labels[`${LABEL}.manager-pid`]);
    if(!owned(native,key)||labels[`${LABEL}.kind`]!=='native'||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(nonce)||!Number.isInteger(pid)||pid<1||pid>2147483647)throw new Error('unreadable native activation');
    if(nonce===currentNonce&&keepCurrent)return;
    if(pid!==process.pid&&!exited(pid))throw new Error('another live manager owns the native activation');
    await removeOwned('container',native,key,nonce,'native');
    const network=await inspect('network',`${id}-net-${nonce.slice(0,12)}`);
    if(network)await removeOwned('network',network,key,nonce,'network');
    await removeFiles(directory,nonce);
  }
  async function recover(id,directory,key,stale,{allowCurrent=false}={}){
    const current=record(await inspect('container',stale.id),key);if(!current)return;
    if(current.nonce!==stale.nonce||current.pid!==stale.pid||(!allowCurrent&&!exited(stale.pid)))throw new Error('lease is not stale');
    await removeStaleNative(id,directory,key,stale.nonce,{keepCurrent:false});
    const network=await inspect('network',`${id}-net-${stale.nonce.slice(0,12)}`);
    if(network)await removeOwned('network',network,key,stale.nonce,'network');
    await removeFiles(directory,stale.nonce);
    // Keep the immutable lease until every protected resource has been cleaned up.
    await removeOwned('container',{Id:stale.id},key,stale.nonce,'lease');
    activeLeases.delete(`${id}-lease:${stale.nonce}`);
  }
  async function acquire(id,directory,key){
    // Legacy directory locks do not carry atomic holder publication. An incomplete one is never proof of abandonment.
    try{await lstat(join(directory,'lock'));throw new Error('legacy lock needs explicit recovery');}catch(error){if(error.code!=='ENOENT')throw error;}
    const nonce=randomUUID(),name=`${id}-lease`,marker=`${name}:${nonce}`;
    for(let attempt=0;attempt<3;attempt++){
      activeLeases.add(marker);let keep=false;
      try{
        // The daemon publishes this unique name and complete PID/nonce labels together. This lease container is never started.
        try{await run(['create','--name',name,...labelArgs(key,nonce,'lease'),'--network','none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--entrypoint','/bin/true',imageId]);}catch{/* Read back uncertain create outcomes or inspect the atomic winner. */}
        const holder=record(await inspect('container',name),key);
        if(!holder)throw new Error('incomplete or unreadable lease');
        if(holder.nonce===nonce&&holder.pid===process.pid){keep=true;return holder;}
        if(holder.pid===process.pid){
          if(activeLeases.has(`${name}:${holder.nonce}`))throw new Error('another live manager owns the runtime');
          await recover(id,directory,key,holder,{allowCurrent:true});
          continue;
        }
        if(!exited(holder.pid))throw new Error('another live or uninspectable manager owns the runtime');
        await recover(id,directory,key,holder);
      }finally{if(!keep)activeLeases.delete(marker);}
    }
    throw new Error('lease contention');
  }
  async function held(state,key){const current=record(await inspect('container',state.lease.id),key);return current?.id===state.lease.id&&current.nonce===state.lease.nonce&&current.pid===process.pid;}
  async function release(state,key){
    if(!state)return;if(!await held(state,key))throw new Error('manager no longer holds activation lease');
    const native=await inspect('container',state.containerId??state.id);
    if(native){
      const labels=native.Config?.Labels??{},nonce=labels[`${LABEL}.manager-nonce`],pid=Number(labels[`${LABEL}.manager-pid`]);
      if(nonce!==state.lease.nonce){
        if(!owned(native,key)||labels[`${LABEL}.kind`]!=='native'||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(nonce)||!Number.isInteger(pid)||(pid!==process.pid&&!exited(pid)))throw new Error('activation ownership conflict');
        await removeOwned('container',native,key,nonce,'native');
        const oldNetwork=await inspect('network',`${state.id}-net-${nonce.slice(0,12)}`);
        if(oldNetwork)await removeOwned('network',oldNetwork,key,nonce,'network');
        await removeFiles(state.directory,nonce);
      }else await removeOwned('container',native,key,state.lease.nonce,'native');
    }
    const network=await inspect('network',state.networkId??state.network);if(network)await removeOwned('network',network,key,state.lease.nonce,'network');
    await removeFiles(state.directory,state.lease.nonce);
    await removeOwned('container',{Id:state.lease.id},key,state.lease.nonce,'lease');
    activeLeases.delete(`${state.id}-lease:${state.lease.nonce}`);
    if(states.get(key)===state)states.delete(key);
  }
  async function launch(owner,key) {
    const directory=join(base,key),id=`${prefix}-${namespace}-${key.slice(0,20)}`,home=`${id}-home`,work=`${id}-work`;
    await privateDirectory(directory);
    const lease=await acquire(id,directory,key),network=`${id}-net-${lease.nonce.slice(0,12)}`;
    const state={id,directory,network,lease,capability:owner.capability,administration:owner.administration===true};states.set(key,state);
    try {
      await removeStaleNative(id,directory,key,lease.nonce);
      if(await inspect('container',id))throw new Error('unexpected native activation');
      await prepare('volume',home,key);await prepare('volume',work,key);state.networkId=(await prepare('network',network,key,lease.nonce)).Id;
      const envPath=privateFiles(directory,lease.nonce).env;
      await writeFile(envPath,`METAONTOOS_BROKER_ORIGIN=${brokerOrigin}\nMETAONTOOS_BROKER_CAPABILITY=${owner.capability}\nMETAONTOOS_PUBLIC_ORIGIN=${new URL(publicOrigin).origin}\nMETAONTOOS_DSH_ADMINISTRATION=${owner.administration===true?'1':'0'}\nMETAONTOOS_ACCOUNT_ID=${owner.accountId}\nMETAONTOOS_WORKSPACE_ID=${owner.workspaceId}\nMETAONTOOS_OWNER_KEY=${key}\n`,{mode:0o600,flag:'wx'});
      try{await run(['run','--detach','--name',id,...labelArgs(key,lease.nonce,'native'),'--network',network,...(process.platform==='win32'?[]:['--add-host','host.docker.internal:host-gateway']),'--read-only','--init','--cap-drop=ALL','--security-opt=no-new-privileges',...resourceLimitArgs,'--tmpfs','/tmp:rw,exec,nosuid,nodev,size=128m,mode=1777','--tmpfs','/run/dsh:rw,nosuid,nodev,noexec,size=16m,uid=1000,gid=1000,mode=0700','--log-driver=json-file','--log-opt=max-size=5m','--log-opt=max-file=2','--publish','127.0.0.1::3080','--mount',`type=volume,source=${home},target=/home/dsh`,'--mount',`type=volume,source=${work},target=/workspace`,'--env-file',envPath,imageId]);}catch(error){console.error('metaontoos-personal-runtime-launch-create',launchDiagnostic(error,owner.capability));/* Read back an uncertain native create before deciding whether cleanup is ours. */}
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
      state.verifiedAt=Date.now();
      await writeFile(privateFiles(directory,lease.nonce).receipt,JSON.stringify({id,origin,authority,startedAt:new Date().toISOString()}),{mode:0o600,flag:'wx'});
      await rm(envPath,{force:true});return state.result;
    }catch(error){
      console.error('metaontoos-personal-runtime-launch',error instanceof Error?launchDiagnostic(error,owner.capability):'unknown');
      await release(state,key).catch(releaseError=>console.error('metaontoos-personal-runtime-release',releaseError instanceof Error?releaseError.message:'unknown'));
      throw new Error('Personal runtime unavailable.');
    }
  }
  function serialize(key,task){const result=(queues.get(key)??Promise.resolve()).then(task);const settled=result.then(()=>undefined,()=>undefined);queues.set(key,settled);void settled.then(()=>{if(queues.get(key)===settled)queues.delete(key);});return result;}
  async function ensureState(owner,key){
    if(closed)throw Object.assign(new Error('Personal runtime unavailable.'),{code:'PERSONAL_RUNTIME_POOL_CLOSED'});
    try {
      const current=states.get(key);
      if(current&&current.capability===owner.capability&&current.administration===(owner.administration===true)){
        // One session switch fans out into many RPCs. Re-inspecting the same
        // healthy activation for every one of them queues Docker CLI calls and
        // can make the native stream miss its readiness window.
        if(current.verifiedAt&&Date.now()-current.verifiedAt<healthyForMs)return current.result;
        const info=await inspect('container',current.containerId);
        if(await held(current,key)&&owned(info,key,current.lease.nonce,'native')&&info.State?.Running){current.verifiedAt=Date.now();return current.result;}
      }
      if(current)await release(current,key);
      return await launch(owner,key);
    }catch(error){
      console.error('metaontoos-personal-runtime-ensure',error instanceof Error?error.message:'unknown');
      throw new Error('Personal runtime unavailable.');
    }
  }
  return {
    async ensure(owner){const key=ownerKey(owner);return serialize(key,()=>ensureState(owner,key));},
    invalidate(owner){const key=ownerKey(owner),current=states.get(key);if(current&&current.capability===owner.capability&&current.administration===(owner.administration===true))current.verifiedAt=0;},
    async stop(owner){const key=ownerKey(owner);try{return await serialize(key,()=>{const state=states.get(key);if(state&&state.capability===owner.capability&&state.administration===(owner.administration===true))return release(state,key);});}catch{throw new Error('Personal runtime unavailable.');}},
    imageId:()=>imageId,
    async recreate(owner,nextImageId){
      if(!/^sha256:[a-f0-9]{64}$/.test(nextImageId??''))throw Object.assign(new Error('Invalid runtime image.'),{code:'INVALID_RUNTIME_IMAGE'});
      const key=ownerKey(owner),previous=imageId;
      return serialize(key,async()=>{
        if(closed)throw Object.assign(new Error('Personal runtime unavailable.'),{code:'PERSONAL_RUNTIME_POOL_CLOSED'});
        imageId=nextImageId;
        try{const current=states.get(key);if(current)await release(current,key);return await ensureState(owner,key);}
        catch(error){
          imageId=previous;
          try{const current=states.get(key);if(current)await release(current,key);await ensureState(owner,key);}catch{}
          throw error;
        }
      });
    },
    async close(){closed=true;await Promise.all([...queues.values()]);try{await Promise.all([...states].map(([key,state])=>serialize(key,()=>release(state,key))));}catch{throw new Error('Personal runtime unavailable.');}}
  };
}
