import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPersonalRuntimePool} from '../src/personal-runtime-pool.mjs';
const owner={workspaceId:'workspace',accountId:'a',capability:'capability-a'};
async function fixture(t,{fail=false}={}) {
  const runtimeRoot=await mkdtemp(join(tmpdir(),'personal-pool-'));t.after(()=>rm(runtimeRoot,{recursive:true,force:true}));
  const calls=[],objects=new Map();
  const run=async(args)=>{
    calls.push(args);
    if(args[0]==='inspect') {
      const value=objects.get(args.at(-1));if(!value)throw new Error('absent');return JSON.stringify([value]);
    }
    if(args[1]==='inspect') {
      const value=objects.get(args.at(-1));if(!value)throw new Error('absent');return JSON.stringify([value]);
    }
    if((args[0]==='volume'||args[0]==='network')&&args[1]==='create') {
      const labels={};for(let i=0;i<args.length;i++)if(args[i]==='--label'){const [k,v]=args[i+1].split('=');labels[k]=v;}
      objects.set(args.at(-1),{Labels:labels});return args.at(-1);
    }
    if(args[0]==='run') {
      if(fail)throw new Error('credential-secret-host-details');
      const name=args[args.indexOf('--name')+1],labels={};for(let i=0;i<args.length;i++)if(args[i]==='--label'){const [k,v]=args[i+1].split('=');labels[k]=v;}
      objects.set(name,{Config:{Labels:labels},State:{Running:true},NetworkSettings:{Ports:{'3080/tcp':[{HostIp:'127.0.0.1',HostPort:'42001'}]}}});return 'container-id';
    }
    if(args[0]==='exec')return JSON.stringify({entryUrl:'http://172.20.0.2:3080/?token=private-token'});
    if(args[0]==='rm')objects.delete(args.at(-1));
    return '';
  };
  const fetch=async(url,init)=>{assert.match(url,/^http:\/\/127\.0\.0\.1:42001\/\?token=private-token$/);assert.equal(init.headers.Host,'127.0.0.1:3103');return new Response(null,{status:303,headers:{'set-cookie':'dsh-auth-fixture=private-cookie; HttpOnly; Path=/'}});};
  const pool=createPersonalRuntimePool({runtimeRoot,image:'fixture:locked',brokerOrigin:'http://host.docker.internal:42000/private',publicOrigin:'http://127.0.0.1:3103',prefix:'test-personal',run,fetch,readinessTimeoutMs:100});
  t.after(()=>pool.close());return {pool,calls,runtimeRoot,run,fetch};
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
 const {pool,calls}=await fixture(t);const runtime=await pool.ensure(owner);await pool.stop(owner);
 const stop=calls.findIndex(args=>args[0]==='stop'&&args.at(-1)===runtime.id),remove=calls.findIndex(args=>args[0]==='rm'&&args.at(-1)===runtime.id);
 assert.ok(stop>=0&&remove>stop,'stop must finish before rm');
});
