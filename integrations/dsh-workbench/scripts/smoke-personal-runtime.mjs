import {createServer,request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import {createPersonalRuntimePool,dockerRun} from '../src/personal-runtime-pool.mjs';
import {verifyPersonalClientResources} from './personal-client-proof.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const pinnedDshVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).dependencies['@deepseek-ai/dsh'];
// rc.4 moved the owner's model catalog from session/* to models/*; keep the
// smoke usable with the old pinned runtime image as well.
const modelCatalogRpc=pinnedDshVersion.startsWith('0.3.')?'models/catalog':'session/modelCatalog';
const runId=`smoke-${randomUUID().slice(0,8)}`,runtimeRoot=resolve(root,'.local',runId),owners=['a','b'].map(accountId=>({workspaceId:runId,accountId,capability:randomUUID()}));
const stores=new Map(owners.map(owner=>[owner.capability,{refs:{},records:{},version:0}]));
await mkdir(runtimeRoot,{recursive:true});
const server=createServer(async(req,res)=>{
 const store=stores.get(req.headers.authorization?.replace(/^Bearer /,''));
 if(!store||req.url!=='/private/credentials'){res.writeHead(403);res.end();return;}
 try{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const {operation,key,value,expectedVersion}=JSON.parse(Buffer.concat(chunks));let result=null;
  if(operation==='resolve')result=store.refs[key]??null;
  else if(operation==='describe')result={configured:!!store.refs[key],writable:true};
  else if(operation==='set')store.refs[key]=value;
  else if(operation==='unset')delete store.refs[key];
  else if(operation==='get-record')result={record:store.records[key]??null,version:String(store.version)};
  else if(operation==='describe-record')result={configured:!!store.records[key],writable:true,...store.records[key]?{kind:store.records[key].kind}:{}};
  else if(operation==='list-records')result=Object.entries(store.records).map(([key,value])=>({key,kind:value.kind}));
  else if(operation==='set-record'||operation==='delete-record'){
    if(expectedVersion!==String(store.version)){res.writeHead(409);res.end();return;}
    store.version++;if(operation==='set-record')store.records[key]=value;else delete store.records[key];
  }else{res.writeHead(400);res.end();return;}
  await writeFile(resolve(runtimeRoot,'controlled-broker.json'),JSON.stringify([...stores]),{mode:0o600});
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));
 }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,'0.0.0.0',r));
const ownedIds=new Set();
const smokeRun=async args=>{if(args[0]==='run')ownedIds.add(args[args.indexOf('--name')+1]);if(args[0]==='rm'&&args.at(-1).startsWith(runId)){await promisify(execFile)('docker',['logs',args.at(-1)],{windowsHide:true}).then(log=>writeFile(resolve(runtimeRoot,'native.log'),`${log.stdout}\n${log.stderr}`)).catch(()=>{});await dockerRun(['cp',`${args.at(-1)}:/run/dsh/startup-error.log`,resolve(runtimeRoot,'startup-error.log')]).catch(()=>{});}try{return await dockerRun(args);}catch(error){if(args[0]==='run')await writeFile(resolve(runtimeRoot,'docker-start.log'),`${error.stderr??''}`);throw error;}};
const pool=createPersonalRuntimePool({runtimeRoot,image:process.env.PERSONAL_RUNTIME_IMAGE??`metaontoos-personal-dsh:${pinnedDshVersion}`,brokerOrigin:`http://host.docker.internal:${server.address().port}/private`,publicOrigin:'http://127.0.0.1:3103',prefix:runId,run:smokeRun});
const instances=[];const report={runId,checks:[],nativeClients:[],productionGates:['Hard named-volume disk quotas','Enforced provider egress/host-service deny policy','Task3 gateway revocation and all-channel policy','Task4 browser and real user provider acceptance']};
async function rpc(instance,method,args={}){
 const url=new URL(`${instance.origin}/api/${method}`),body=JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}});
 const response=await new Promise((resolveResponse,reject)=>{const req=request(url,{method:'POST',headers:{Host:instance.authority,Cookie:instance.cookie,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolveResponse({status:res.statusCode,body:Buffer.concat(chunks).toString()}));});req.on('error',reject);req.end(body);});
 assert.equal(response.status,200,`${method} HTTP status`);const envelope=JSON.parse(response.body);assert.equal(envelope.result?.ok,true,`${method}: ${JSON.stringify(envelope.result?.error)}`);return envelope.result.value;
}
try{
 for(const owner of owners)instances.push(await pool.ensure(owner));report.checks.push('two Linux native hosts ready; private cookie exchange for public authority');
 const [a,b]=instances;assert.notEqual(a.id,b.id);
 for(let i=0;i<2;i++){
  const instance=instances[i];const info=JSON.parse(await dockerRun(['inspect',instance.id]))[0];
  report.nativeClients.push(await verifyPersonalClientResources(instance));
  assert.equal(info.HostConfig.ReadonlyRootfs,true);assert.equal(info.HostConfig.Privileged,false);assert.equal(info.Mounts.filter(m=>m.Type==='volume').length,2);assert.equal(info.Mounts.some(m=>m.Type==='bind'),false);
  assert.equal(info.HostConfig.Memory,1024**3);assert.equal(info.HostConfig.MemorySwap,1024**3);assert.equal(info.HostConfig.NanoCpus,1e9);assert.equal(info.HostConfig.PidsLimit,128);assert.deepEqual(info.HostConfig.CapDrop,['ALL']);assert.ok(info.HostConfig.SecurityOpt.includes('no-new-privileges'));
  await dockerRun(['exec',instance.id,'node','-e',`require('fs').writeFileSync('/workspace/owner-${i}','marker-${i}');for(const p of ['/var/run/docker.sock','/host','/mnt/c','/workspace/owner-${1-i}'])if(require('fs').existsSync(p))process.exit(2);`]);
  const description=await rpc(instance,'settings/describe');assert.ok(description.namespaces.some(ns=>ns.ns==='llm-pi-ai'));
  await rpc(instance,'credentials/set',{ref:'PERSONAL_SMOKE_KEY',value:`fixture-${i}`});
  const config=description.namespaces.find(ns=>ns.ns==='llm-pi-ai');
  await rpc(instance,'settings/mutate',{ns:'llm-pi-ai',ops:[{op:'set',path:['providers','smoke-route'],value:{displayName:`Owner ${i}`,apiKeyEnv:'PERSONAL_SMOKE_KEY',api:'openai-completions',baseURL:'https://example.invalid/v1',models:[{id:`smoke-model-${i}`,name:`Smoke ${i}`}]}}],expectedRevision:config.revision});
  const catalog=await rpc(instance,modelCatalogRpc);assert.ok(JSON.stringify(catalog).includes(`smoke-model-${i}`));assert.ok(!JSON.stringify(catalog).includes(`smoke-model-${1-i}`));
 }
 report.checks.push('authenticated native HTML includes the official boot graph and serves every directly enumerated local JavaScript resource','readonly rootfs, bounded resources, unique home/work volumes, absent host/other-owner mounts','native official settings and composer catalogs see separate same-named provider routes','write-only native credential RPC durably reaches only own controlled broker store');
 assert.equal(stores.get(owners[0].capability).refs.PERSONAL_SMOKE_KEY,'fixture-0');assert.equal(stores.get(owners[1].capability).refs.PERSONAL_SMOKE_KEY,'fixture-1');
 const session=await rpc(a,'session/create',{request:{cwd:'/workspace'}});
 assert.ok((await rpc(a,'session/list',{_request:{}})).items.some(item=>item.sessionId===session.sessionId));
 assert.ok(!(await rpc(b,'session/list',{_request:{}})).items.some(item=>item.sessionId===session.sessionId));
 await pool.stop(owners[0]);const restored=await pool.ensure(owners[0]);instances[0]=restored;
 assert.ok(JSON.stringify(await rpc(restored,modelCatalogRpc)).includes('smoke-model-0'));
 assert.ok((await rpc(restored,'session/list',{_request:{}})).items.some(item=>item.sessionId===session.sessionId));
 await dockerRun(['exec',restored.id,'node','-e',"if(require('fs').readFileSync('/workspace/owner-0','utf8')!=='marker-0')process.exit(2)"]);
 report.checks.push('cold restart restores native model configuration, own workspace and own persisted session history');
 const sandboxProgram=`import {Context} from '@deepseek-ai/cordis';import Sandbox from '@deepseek-ai/dsh-sandbox-local';import {spawnSync} from 'node:child_process';import {existsSync} from 'node:fs';const sandbox=new Sandbox(new Context(),{runnerCommand:[],runnerFailureSignatures:[],probeTimeoutMs:5000});try{const confined=await sandbox.confine(['bash','-lc','test ! -e /workspace/owner-1 && test ! -e /host && test ! -e /var/run/docker.sock && echo isolated-shell-ok && touch /home/dsh/forbidden-sandbox-marker'],{mode:'workspace-write',workspaceRoot:'/workspace'});const result=spawnSync(confined.argv[0],confined.argv.slice(1));const stderr=result.stderr?.toString().toLowerCase()??'';if(result.status===0||existsSync('/home/dsh/forbidden-sandbox-marker')||!result.stdout?.toString().includes('isolated-shell-ok')||!confined.denialSignatures.some(signature=>stderr.includes(signature.toLowerCase())))process.exit(2);console.log(JSON.stringify({enforcement:confined.enforcement,denied:true,isolatedShell:true}));}catch(error){if(error.code!=='SANDBOX_UNAVAILABLE')throw error;console.log(JSON.stringify({unavailable:true,failClosed:true}));}`;
 const sandbox=JSON.parse((await dockerRun(['exec','--workdir','/opt/metaontoos',restored.id,'node','--input-type=module','-e',sandboxProgram])).trim());report.sandbox=sandbox;report.checks.push('official native sandbox confines shell or fails closed; no privileged bypass');
 const native=await dockerRun(['exec','--workdir','/opt/metaontoos',restored.id,'node','--input-type=module','-e',"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);const pty=require('node-pty');const p=pty.spawn('bash',['-lc','printf native-pty-ok'],{cwd:'/workspace',env:{PATH:'/usr/bin:/bin'}});let s='';p.onData(d=>s+=d);p.onExit(()=>{if(!s.includes('native-pty-ok'))process.exit(2);console.log('native-pty-ok')});"]);assert.match(native,/native-pty-ok/);report.checks.push('Linux node-pty native addon launches Bash successfully');
 report.passed=true;
}finally{
 await pool.close();
 // Remove only temporary smoke-owned persistent volumes after native processes stop.
 for(const id of ownedIds){for(const suffix of ['home','work']){const name=`${id}-${suffix}`;const info=JSON.parse(await dockerRun(['volume','inspect',name]))[0];assert.equal(info.Labels?.['io.metaontoos.personal-runtime'],'true');assert.ok(name.startsWith(runId+'-'));await dockerRun(['volume','rm',name]);}}
 await new Promise(r=>server.close(r));
 await writeFile(resolve(runtimeRoot,'report.json'),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));
