import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createPersonalRuntimePool,managerAlive} from '../src/personal-runtime-pool.mjs';
const owner={workspaceId:'workspace',accountId:'a',capability:'capability-a'};
test('queued and late ensures rejected by intentional close have only the stable closed code',async t=>{
 let entered,release;const running=new Promise(resolve=>entered=resolve),held=new Promise(resolve=>release=resolve);
 const f=await fixture(t,{intercept:async args=>{if(args[0]==='run'){entered();await held;}}});
 const first=f.pool.ensure(owner);await running;
 const queued=f.pool.ensure(owner),rejected=assert.rejects(queued,error=>error.message==='Personal runtime unavailable.'&&error.code==='PERSONAL_RUNTIME_POOL_CLOSED');
 const closed=f.pool.close();release();await first;await rejected;await closed;
 await assert.rejects(f.pool.ensure(owner),error=>error.message==='Personal runtime unavailable.'&&error.code==='PERSONAL_RUNTIME_POOL_CLOSED');
 const failed=await fixture(t,{fail:true});await assert.rejects(failed.pool.ensure(owner),error=>error.message==='Personal runtime unavailable.'&&error.code===undefined);
});
test('fresh activation capability recreates the runtime while preserving account volumes and validating private flags',async t=>{
 const {pool,calls}=await fixture(t);await pool.ensure({...owner,administration:true});await pool.ensure({...owner,capability:'fresh-private-activation',administration:true});
 const runs=calls.filter(a=>a[0]==='run');assert.equal(runs.length,2);assert.deepEqual(runs[0].filter(x=>x.startsWith('type=volume')),runs[1].filter(x=>x.startsWith('type=volume')));
 for(const administration of [1,'true','0',{},null])await assert.rejects(pool.ensure({...owner,administration}),/Invalid personal runtime owner/);
});
test('image recreate preserves volumes, updates future ensures and rolls back on launch failure',async t=>{
 const next='sha256:'+'b'.repeat(64),f=await fixture(t);const first=await f.pool.ensure(owner),firstImmutable=f.objectFor(first.id).Id,recreated=await f.pool.recreate(owner,next);
 assert.notEqual(f.objectFor(recreated.id).Id,firstImmutable);assert.equal(f.pool.imageId(),next);
 const runs=f.calls.filter(a=>a[0]==='run');assert.equal(runs.length,2);assert.deepEqual(runs[0].filter(x=>x.startsWith('type=volume')),runs[1].filter(x=>x.startsWith('type=volume')));
 assert.equal((await f.pool.ensure(owner)).id,recreated.id);assert.equal(f.calls.filter(a=>a[0]==='run').length,2);
 let failOnce=false;const failing=await fixture(t,{intercept:async args=>{if(args[0]==='run'&&failOnce){failOnce=false;throw new Error('new image failed');}}});await failing.pool.ensure(owner);failOnce=true;
 await assert.rejects(failing.pool.recreate(owner,next),/Personal runtime unavailable/);assert.equal(failing.pool.imageId(),'fixture:locked');assert.ok((await failing.pool.ensure(owner)).id);
});
async function fixture(t,{fail=false,intercept,afterInspect,afterCreate,healthyForMs,processProbe,resourceLimits}={}) {
  const runtimeRoot=await mkdtemp(join(tmpdir(),'personal-pool-'));t.after(()=>rm(runtimeRoot,{recursive:true,force:true}));
  const calls=[],objects=new Map();let counter=0;
  const objectFor=name=>objects.get(name)??[...objects.values()].find(value=>value.Id===name);
  const labelsFor=args=>{const labels={};for(let i=0;i<args.length;i++)if(args[i]==='--label'){const [k,v]=args[i+1].split('=');labels[k]=v;}return labels;};
  const run=async(args)=>{
    calls.push(args);
    await intercept?.(args,{objects,objectFor});
    if(args[0]==='inspect') {
      const value=objectFor(args.at(-1));if(!value)throw Object.assign(new Error('absent'),{stderr:'Error: No such object'});const snapshot=JSON.stringify([value]);await afterInspect?.(args,value,{objects,objectFor});return snapshot;
    }
    if(args[1]==='inspect') {
      const value=objectFor(args.at(-1));if(!value)throw Object.assign(new Error('absent'),{stderr:'Error: No such object'});return JSON.stringify([value]);
    }
    if((args[0]==='volume'||args[0]==='network')&&args[1]==='create') {
      const labels={};for(let i=0;i<args.length;i++)if(args[i]==='--label'){const [k,v]=args[i+1].split('=');labels[k]=v;}
      objects.set(args.at(-1),{Id:`immutable-resource-${++counter}`,Name:args.at(-1),Labels:labels});return args.at(-1);
    }
    if(args[0]==='run'||args[0]==='create') {
      if(fail&&args[0]==='run')throw new Error('credential-secret-host-details');
      const name=args[args.indexOf('--name')+1];if(objects.has(name))throw new Error('atomic name already claimed');
      const object={Id:`immutable-container-${++counter}`,Name:name,Config:{Labels:labelsFor(args)},State:{Running:args[0]==='run'},NetworkSettings:{Ports:{'3080/tcp':[{HostIp:'127.0.0.1',HostPort:'42001'}]}}};
      objects.set(name,object);await afterCreate?.(args,object,{objects,objectFor});return object.Id;
    }
    if(args[0]==='exec')return JSON.stringify({entryUrl:'http://172.20.0.2:3080/?token=private-token'});
    if(args[0]==='rm'||args[0]==='network'&&args[1]==='rm'){const object=objectFor(args.at(-1));if(object)objects.delete(object.Name);}
    return '';
  };
  const fetch=async(url,init)=>{assert.match(url,/^http:\/\/127\.0\.0\.1:42001\/\?token=private-token$/);assert.equal(init.headers.Host,'127.0.0.1:3103');return new Response(null,{status:303,headers:{'set-cookie':'dsh-auth-fixture=private-cookie; HttpOnly; Path=/'}});};
  const pool=createPersonalRuntimePool({runtimeRoot,image:'fixture:locked',brokerOrigin:'http://host.docker.internal:42000/private',publicOrigin:'http://127.0.0.1:3103',prefix:'test-personal',run,fetch,readinessTimeoutMs:100,...(healthyForMs===undefined?{}:{healthyForMs}),...(processProbe?{processProbe}:{}),...(resourceLimits===undefined?{}:{resourceLimits})});
  t.after(()=>pool.close());
  const secondPool=()=>{const result=createPersonalRuntimePool({runtimeRoot,image:'fixture:locked',brokerOrigin:'http://broker.test/private',publicOrigin:'http://127.0.0.1:3103',prefix:'test-personal',run,fetch,readinessTimeoutMs:100});t.after(()=>result.close());return result;};
  const key=createHash('sha256').update(JSON.stringify([owner.workspaceId,owner.accountId])).digest('hex'),namespace=createHash('sha256').update(process.platform==='win32'?resolve(runtimeRoot).toLowerCase():resolve(runtimeRoot)).digest('hex').slice(0,12);
  const nativeName=`test-personal-${namespace}-${key.slice(0,20)}`,leaseName=`${nativeName}-lease`;
  const ownerLabels={'io.metaontoos.personal-runtime':'true','io.metaontoos.personal-runtime.pool':namespace,'io.metaontoos.personal-runtime.owner':key};
  return {pool,calls,runtimeRoot,run,fetch,objects,objectFor,secondPool,key,nativeName,leaseName,ownerLabels};
}
test('same owner concurrent ensures launch once with fixed safe resources and private admission',async t=>{
 const {pool,calls}=await fixture(t);const results=await Promise.all(Array.from({length:5},()=>pool.ensure(owner)));
 assert.equal(new Set(results.map(r=>r.id)).size,1);const launch=calls.filter(a=>a[0]==='run');assert.equal(launch.length,1);
 const args=launch[0];for(const flag of ['--read-only','--init','--cap-drop=ALL','--security-opt=no-new-privileges','--cpus=1','--memory=1g','--memory-swap=1g','--pids-limit=128'])assert.ok(args.includes(flag),flag);
 assert.ok(args.includes('127.0.0.1::3080'));assert.equal(args.filter(a=>a==='--mount').length,2);
 assert.ok(args.includes('/tmp:rw,exec,nosuid,nodev,size=128m,mode=1777'),'native compressed addons require executable temporary mappings');
 assert.equal(args.includes('host.docker.internal:host-gateway'),process.platform!=='win32');
 assert.ok(!JSON.stringify(args).includes('capability-a'));assert.ok(!args.some(a=>a.includes('type=bind')||a.includes('docker.sock')||a==='--privileged'));
 assert.equal(results[0].cookie,'dsh-auth-fixture=private-cookie');assert.equal(results[0].authority,'127.0.0.1:3103');
});
test('parent-aggregate policy omits only per-container cgroup flags and keeps process isolation',async t=>{
 const {pool,calls}=await fixture(t,{resourceLimits:'parent-aggregate'});await pool.ensure(owner);
 const args=calls.find(a=>a[0]==='run');
 for(const flag of ['--cpus','--memory','--memory-swap','--pids-limit'])assert.ok(!args.some(value=>value===flag||value.startsWith(flag+'=')),flag);
 for(const value of ['--read-only','--init','--cap-drop=ALL','--security-opt=no-new-privileges','--tmpfs','--mount','127.0.0.1::3080'])assert.ok(args.includes(value),value);
 assert.ok(!args.some(value=>value.includes('type=bind')||value.includes('docker.sock')||value==='--privileged'));
 assert.equal(args.filter(value=>value==='--mount').length,2);
});
test('unknown runtime resource limits policy fails closed before any Docker command',async t=>{
 const {runtimeRoot,run,fetch}=await fixture(t);
 assert.throws(()=>createPersonalRuntimePool({runtimeRoot,image:'fixture:locked',brokerOrigin:'http://host.docker.internal:42000/private',publicOrigin:'http://127.0.0.1:3103',run,fetch,resourceLimits:'automatic'}),/Invalid personal runtime resource limits policy/);
});
test('healthy ensures reuse the activation without Docker CLI work until invalidated',async t=>{
 const f=await fixture(t);const first=await f.pool.ensure(owner),before=f.calls.length;
 assert.equal((await f.pool.ensure(owner)).id,first.id);
 assert.equal(f.calls.length,before,'a burst of session requests must not inspect the same healthy runtime');
 f.pool.invalidate(owner);
 assert.equal((await f.pool.ensure(owner)).id,first.id);
 assert.ok(f.calls.length>before,'invalidation must force a fresh inspection');
 assert.equal(f.calls.filter(args=>args[0]==='run').length,1);
});
test('different owners receive separate volumes/networks; capability replacement preserves only own volumes',async t=>{
 const {pool,calls}=await fixture(t);const a=await pool.ensure(owner),b=await pool.ensure({...owner,accountId:'b',capability:'capability-b'});assert.notEqual(a.id,b.id);
 const [first,second]=calls.filter(a=>a[0]==='run');assert.notEqual(first[first.indexOf('--network')+1],second[second.indexOf('--network')+1]);
 assert.notEqual(first[first.indexOf('--mount')+1],second[second.indexOf('--mount')+1]);
 await pool.ensure({...owner,capability:'new-capability'});assert.equal(calls.filter(a=>a[0]==='run').length,3);assert.equal(calls.filter(a=>a[0]==='rm'&&a.at(-1)===b.id).length,0);
});
test('failed startup never routes to another owner and sanitizes CLI failures',async t=>{
 const {pool}=await fixture(t,{fail:true});await assert.rejects(pool.ensure(owner),error=>error.message==='Personal runtime unavailable.'&&!error.message.includes('credential-secret'));
});
test('owner ids and launch capabilities cannot inject paths or environment lines',async t=>{
 const {pool}=await fixture(t);await assert.rejects(pool.ensure({...owner,capability:'bad\nKEY=host'}),/Invalid personal runtime owner/);
 await assert.rejects(pool.ensure({...owner,accountId:''}),/Invalid personal runtime owner/);
});
test('a second live pool cannot steal an owner lock or launch another native process',async t=>{
 const f=await fixture(t);const active=await f.pool.ensure(owner);
 const second=createPersonalRuntimePool({runtimeRoot:f.runtimeRoot,image:'fixture:locked',brokerOrigin:'http://broker.test/private',publicOrigin:'http://127.0.0.1:3103',prefix:'test-personal',run:f.run,fetch:f.fetch});
 t.after(()=>second.close());await assert.rejects(second.ensure(owner),/Personal runtime unavailable/);
 assert.equal(f.calls.filter(a=>a[0]==='run').length,1);assert.equal((await f.pool.ensure(owner)).id,active.id);
});
test('owned native process receives graceful stop before removal so session journals can flush',async t=>{
 const {pool,calls,objectFor}=await fixture(t);const runtime=await pool.ensure(owner),immutable=objectFor(runtime.id).Id;await pool.stop(owner);
 const stop=calls.findIndex(args=>args[0]==='stop'&&args.at(-1)===immutable),remove=calls.findIndex(args=>args[0]==='rm'&&args.at(-1)===immutable);
 assert.ok(stop>=0&&remove>stop,'stop must finish before rm');
});
test('an unpublished legacy lock fails closed instead of being reclaimed during PID publication',async t=>{
 const f=await fixture(t);await mkdir(join(f.runtimeRoot,f.key,'lock'),{recursive:true});
 await assert.rejects(f.pool.ensure(owner),/Personal runtime unavailable/);
 assert.equal(f.calls.filter(args=>args[0]==='run').length,0);
});
test('a live but uninspectable manager is never treated as exited',async t=>{
 const f=await fixture(t,{processProbe:()=>true});
 const labels={...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'lease','io.metaontoos.personal-runtime.manager-pid':'987654321','io.metaontoos.personal-runtime.manager-nonce':'uninspectable-fixture-nonce'};
 f.objects.set(f.leaseName,{Id:'immutable-uninspectable-lease',Name:f.leaseName,Config:{Labels:labels},State:{Running:false}});
 await assert.rejects(f.pool.ensure(owner),/Personal runtime unavailable/);assert.equal(f.calls.filter(args=>args[0]==='run'||args[0]==='rm').length,0);
});
test('simultaneous stale reclaimers cannot remove a successor by a reused Docker name',async t=>{
 let releaseFirst,observedFirst,leaseReads=0;
 const firstObserved=new Promise(r=>observedFirst=r),held=new Promise(r=>releaseFirst=r);
 const f=await fixture(t,{afterInspect:async(args,object)=>{
   if(args.at(-1).endsWith('-lease')&&object.Id==='immutable-dead-lease'){
     leaseReads++;if(leaseReads===1){observedFirst();await held;}
   }
 }});
 const labels={...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'lease','io.metaontoos.personal-runtime.manager-pid':'987654322','io.metaontoos.personal-runtime.manager-nonce':'dead-fixture-nonce'};
 f.objects.set(f.leaseName,{Id:'immutable-dead-lease',Name:f.leaseName,Config:{Labels:labels},State:{Running:false}});
 f.objects.set(f.nativeName,{Id:'immutable-dead-native',Name:f.nativeName,Config:{Labels:{...labels,'io.metaontoos.personal-runtime.kind':'native'}},State:{Running:true}});
 const original=process.kill;t.mock.method(process,'kill',(pid,signal)=>{if(pid===987654322)throw Object.assign(new Error('exited'),{code:'ESRCH'});return original(pid,signal);});
 const second=f.secondPool();
 // Start both contenders in the same tick; the CLI boundary pauses one observed stale lease.
 const one=f.pool.ensure(owner),two=second.ensure(owner);void one.catch(()=>{});void two.catch(()=>{});
 await Promise.race([firstObserved,new Promise(r=>setTimeout(r,100))]);releaseFirst();
 const results=await Promise.allSettled([one,two]);assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
 const active=f.objectFor(f.nativeName);assert.notEqual(active.Id,'immutable-dead-native');
 assert.ok(f.calls.filter(args=>args[0]==='stop'||args[0]==='rm').every(args=>args.at(-1).startsWith('immutable-')),'all removals target captured immutable IDs');
 assert.notEqual(f.objectFor(f.leaseName).Id,'immutable-dead-lease');
});
test('complete Docker lease is visible while its successful create response is still pending',async t=>{
 let published,release;const visible=new Promise(r=>published=r),held=new Promise(r=>release=r);
 const f=await fixture(t,{afterCreate:async(args)=>{if(args[0]==='create'){published();await held;}}});
 const pending=f.pool.ensure(owner);void pending.catch(()=>{});await visible;
 const lease=f.objectFor(f.leaseName);assert.equal(lease.Config.Labels['io.metaontoos.personal-runtime.manager-pid'],String(process.pid));assert.ok(lease.Config.Labels['io.metaontoos.personal-runtime.manager-nonce']);
 await assert.rejects(f.secondPool().ensure(owner),/Personal runtime unavailable/);
 assert.equal(f.calls.filter(args=>args[0]==='rm'||args[0]==='run').length,0);
 release();await pending;assert.equal(f.calls.filter(args=>args[0]==='run').length,1);
});
test('incomplete or unreadable Docker holder metadata cannot authorize stale cleanup',async t=>{
 const f=await fixture(t);f.objects.set(f.leaseName,{Id:'immutable-incomplete-lease',Name:f.leaseName,Config:{Labels:{...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'lease'}},State:{Running:false}});
 await assert.rejects(f.pool.ensure(owner),/Personal runtime unavailable/);
 assert.equal(f.calls.filter(args=>args[0]==='rm'||args[0]==='run').length,0);
});
test('late release checks immutable lease identity and never deletes a replacement owner nonce',async t=>{
 const f=await fixture(t);await f.pool.ensure(owner);const original=f.objectFor(f.leaseName);
 const replacement={...original,Id:'immutable-successor-lease',Config:{Labels:{...original.Config.Labels,'io.metaontoos.personal-runtime.manager-nonce':'successor-fixture-nonce'}}};
 f.objects.set(f.leaseName,replacement);const before=f.calls.length;
 await assert.rejects(f.pool.stop(owner),/Personal runtime unavailable/);
 assert.equal(f.calls.slice(before).filter(args=>args[0]==='rm'||args[0]==='stop'||args[0]==='network'&&args[1]==='rm').length,0);
 assert.equal(f.objectFor(f.leaseName),replacement);f.objects.set(f.leaseName,original);
});
test('a genuinely exited child manager permits cold takeover while preserving owner volumes',async t=>{
 const exitedPid=Number((await promisify(execFile)(process.execPath,['-e','process.stdout.write(String(process.pid))'])).stdout);
 assert.throws(()=>process.kill(exitedPid,0),error=>error.code==='ESRCH');
 const f=await fixture(t),labels={...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'lease','io.metaontoos.personal-runtime.manager-pid':String(exitedPid),'io.metaontoos.personal-runtime.manager-nonce':'exited-child-fixture-nonce'};
 f.objects.set(f.leaseName,{Id:'immutable-exited-child-lease',Name:f.leaseName,Config:{Labels:labels},State:{Running:false}});
 f.objects.set(f.nativeName,{Id:'immutable-exited-child-native',Name:f.nativeName,Config:{Labels:{...labels,'io.metaontoos.personal-runtime.kind':'native'}},State:{Running:true}});
 const volume={Id:'durable-home-volume',Name:`${f.nativeName}-home`,Labels:f.ownerLabels};f.objects.set(volume.Name,volume);
 await f.pool.ensure(owner);assert.equal(f.objectFor(volume.Name),volume);
 assert.ok(f.calls.some(args=>args[0]==='rm'&&args.at(-1)==='immutable-exited-child-native'));
 assert.ok(f.calls.some(args=>args[0]==='rm'&&args.at(-1)==='immutable-exited-child-lease'));
});
test('current manager reclaims an older native activation whose lease nonce differs and keeps its volumes',async t=>{
 const exitedPid=Number((await promisify(execFile)(process.execPath,['-e','process.stdout.write(String(process.pid))'])).stdout);
 const f=await fixture(t),leaseNonce='current-lease-nonce',oldNonce='old-native-nonce';
 f.objects.set(f.leaseName,{Id:'immutable-current-lease',Name:f.leaseName,Config:{Labels:{...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'lease','io.metaontoos.personal-runtime.manager-pid':String(process.pid),'io.metaontoos.personal-runtime.manager-nonce':leaseNonce}},State:{Running:false}});
 const oldNative={Id:'immutable-old-native',Name:f.nativeName,Config:{Labels:{...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'native','io.metaontoos.personal-runtime.manager-pid':String(exitedPid),'io.metaontoos.personal-runtime.manager-nonce':oldNonce}},State:{Running:true}};
 f.objects.set(f.nativeName,oldNative);
 const oldNetworkName=`${f.nativeName}-net-${oldNonce.slice(0,12)}`;
 f.objects.set(oldNetworkName,{Id:'immutable-old-network',Name:oldNetworkName,Labels:{...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'network','io.metaontoos.personal-runtime.manager-pid':String(exitedPid),'io.metaontoos.personal-runtime.manager-nonce':oldNonce}});
 const volume={Id:'durable-home-volume',Name:`${f.nativeName}-home`,Labels:f.ownerLabels};f.objects.set(volume.Name,volume);
 await f.pool.ensure(owner);
 assert.ok(f.calls.some(args=>args[0]==='rm'&&args.at(-1)==='immutable-old-native'));
 assert.ok(f.calls.some(args=>args[0]==='network'&&args[1]==='rm'&&args.at(-1)==='immutable-old-network'));
 assert.equal(f.objectFor(volume.Name),volume);
 assert.ok(f.objectFor(f.nativeName)&&f.objectFor(f.nativeName).Id!=='immutable-old-native');
});
test('recovering a stale lease removes its native before the attached network',async t=>{
 const exitedPid=Number((await promisify(execFile)(process.execPath,['-e','process.stdout.write(String(process.pid))'])).stdout);
 const f=await fixture(t,{intercept:async(args,{objects})=>{
   if(args[0]==='network'&&args[1]==='rm'&&[...objects.values()].some(object=>object.Config?.Labels?.['io.metaontoos.personal-runtime.kind']==='native'&&object.State?.Running))throw new Error('network still has a native endpoint');
 }});
 const nonce='same-nonce-recovery',networkName=`${f.nativeName}-net-${nonce.slice(0,12)}`;
 const labels={...f.ownerLabels,'io.metaontoos.personal-runtime.manager-pid':String(exitedPid),'io.metaontoos.personal-runtime.manager-nonce':nonce};
 f.objects.set(f.leaseName,{Id:'immutable-same-nonce-lease',Name:f.leaseName,Config:{Labels:{...labels,'io.metaontoos.personal-runtime.kind':'lease'}},State:{Running:false}});
 f.objects.set(f.nativeName,{Id:'immutable-same-nonce-native',Name:f.nativeName,Config:{Labels:{...labels,'io.metaontoos.personal-runtime.kind':'native'}},State:{Running:true}});
 f.objects.set(networkName,{Id:'immutable-same-nonce-network',Name:networkName,Labels:{...labels,'io.metaontoos.personal-runtime.kind':'network'}});
 const volume={Id:'durable-home-volume',Name:`${f.nativeName}-home`,Labels:f.ownerLabels};f.objects.set(volume.Name,volume);
 await f.pool.ensure(owner);
 assert.ok(f.calls.some(args=>args[0]==='rm'&&args.at(-1)==='immutable-same-nonce-native'));
 assert.ok(f.calls.some(args=>args[0]==='network'&&args[1]==='rm'&&args.at(-1)==='immutable-same-nonce-network'));
 assert.equal(f.objectFor(volume.Name),volume);
});
test('a dead manager reported through EPERM no longer blocks lease recovery',async t=>{
 const f=await fixture(t,{processProbe:()=>false});
 const stale={Id:'immutable-eprem-lease',Name:f.leaseName,Config:{Labels:{...f.ownerLabels,'io.metaontoos.personal-runtime.kind':'lease','io.metaontoos.personal-runtime.manager-pid':'424242','io.metaontoos.personal-runtime.manager-nonce':'eprem-stale-nonce'}},State:{Running:false}};
 f.objects.set(f.leaseName,stale);
 await f.pool.ensure(owner);
 assert.equal(f.objectFor(stale.Id),undefined);
 assert.ok(f.calls.some(args=>args[0]==='rm'&&args.at(-1)==='immutable-eprem-lease'),'the abandoned lease is removed');
 const lease=f.objectFor(f.leaseName);
 assert.equal(lease.Config.Labels['io.metaontoos.personal-runtime.manager-pid'],String(process.pid));
});
test('manager liveness treats an un-signallable pid absent from the process table as exited',()=>{
 const eperm=Object.assign(new Error('operation not permitted'),{code:'EPERM'});
 const signal=()=>{throw eperm;};
 assert.equal(managerAlive(424242,{signal,listed:()=>false}),false,'EPERM plus an absent Windows pid is a dead manager');
 assert.equal(managerAlive(424242,{signal,listed:()=>true}),true,'a listed process stays protected even when it cannot be signalled');
 assert.equal(managerAlive(424242,{signal,listed:null}),true,'without a platform probe an un-signallable pid keeps the conservative answer');
 assert.equal(managerAlive(424242,{signal:()=>{throw Object.assign(new Error('gone'),{code:'ESRCH'});}}),false);
 assert.equal(managerAlive(process.pid,{signal}),true,'the calling manager is always alive');
});
