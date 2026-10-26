import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const runtime = await import('../ontology-storage.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});

function inspectAcl(path) {
  const script="$ErrorActionPreference='Stop'; $a=Get-Acl -LiteralPath $env:TEST_STORAGE_ACL_PATH; [pscustomobject]@{sddl=$a.Sddl;protected=$a.AreAccessRulesProtected;current=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;principals=@($a.Access | ForEach-Object {$_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value})}|ConvertTo-Json -Compress";
  return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,PSModulePath:join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/Modules'),TEST_STORAGE_ACL_PATH:path}}));
}

async function fixture(t,options={}) {
  const directory=await mkdtemp(join(tmpdir(),'ontology-storage-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const runtimeRoot=join(directory,'runtime');await mkdir(runtimeRoot);
  const configuration={databaseUrl:'postgres://metaontoos_ontology_app:test@127.0.0.1:56422/postgres',untouched:{nested:[1,2]},apiToken:'secret-test-only'};
  await writeFile(join(runtimeRoot,'backend-config.json'),JSON.stringify(configuration,null,2)+'\n',{mode:0o600});
  const acl=[];
  const io=runtime.createStorageRuntime({checkout:directory,topology:{runtimeRoot},protectDirectory:async path=>acl.push(['directory',path]),copyAcl:async (source,destination)=>acl.push(['copy',source,destination]),...options});
  return {directory,runtimeRoot,configuration,io,acl};
}

test('exclusive lock refuses concurrency, retains a preexisting lock and releases after failure',async t=>{
  assert.equal(typeof runtime.createStorageRuntime,'function','runtime adapter is implemented');
  const {io,runtimeRoot}=await fixture(t);let release;
  const entered=new Promise(resolve=>{release=resolve;});
  const running=io.lock(async()=>{await entered;throw new Error('fixture failure');});
  // The signal is the actual lock file, rather than a timer assumption.
  const lock=join(runtimeRoot,'ontology-storage','command.lock');
  while(!await stat(lock).then(()=>true,()=>false))await new Promise(resolve=>setImmediate(resolve));
  await assert.rejects(io.lock(async()=>{}),/COMMAND_LOCKED/);release();await assert.rejects(running,/fixture failure/);
  await io.lock(async()=>{});
  await writeFile(lock,'stale-or-live-lock');await assert.rejects(io.lock(async()=>{}),/COMMAND_LOCKED/);
  assert.equal(await readFile(lock,'utf8'),'stale-or-live-lock');
});

test('private receipt uses exclusive creation and compare-before-update without credential overwrite',async t=>{
  const {io,runtimeRoot,acl}=await fixture(t);
  await io.lock(async()=>{
    const first={password:'test-private-password',ownerId:'test-owner'};
    await io.writeReceipt(first,null);
    await assert.rejects(io.writeReceipt({password:'replacement'},null),/RECEIPT_WRITE_CONFLICT/);
    await io.writeReceipt({...first,containerId:'owned-id'},first);
    await assert.rejects(io.writeReceipt({...first,password:'replacement',containerId:'owned-id'},{...first,containerId:'owned-id'}),/RECEIPT_WRITE_CONFLICT/);
    await assert.rejects(io.writeReceipt({...first,containerId:'other'},first),/RECEIPT_WRITE_CONFLICT/);
    assert.deepEqual(await io.readReceipt(),{...first,containerId:'owned-id'});
  });
  assert.ok(acl.some(([kind])=>kind==='directory'));
  assert.ok((await readFile(join(runtimeRoot,'ontology-storage','receipt.json'),'utf8')).includes('test-private-password'));
});

test('status reads do not create a private directory or a receipt',async t=>{
  const {io,runtimeRoot}=await fixture(t);
  assert.equal(await io.readReceipt(),null);
  assert.deepEqual(await stat(join(runtimeRoot,'ontology-storage')).then(()=>true,error=>error.code), 'ENOENT');
});

test('config patch backs up original bytes, copies its ACL and preserves unrelated settings',async t=>{
  const {io,runtimeRoot,configuration,acl}=await fixture(t),file=join(runtimeRoot,'backend-config.json'),original=await readFile(file,'utf8');
  const kernel={provider:'neo4j',origin:'http://127.0.0.1:56643',username:'neo4j',password:'test-only',namespace:'metaontoos_local'};
  await io.lock(()=>io.addKernel(configuration,kernel));
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),{...configuration,ontologyKernel:kernel});
  assert.equal(await readFile(join(runtimeRoot,'ontology-storage','backend-config.before-ontology.json'),'utf8'),original);
  assert.ok(acl.some(([kind,source])=>kind==='copy'&&source===file));
  await assert.rejects(io.lock(()=>io.addKernel(configuration,kernel)),/CONFIG_WRITE_CONFLICT/);
});

test('changed config is never overwritten and backup is never replaced on retry',async t=>{
  const {io,runtimeRoot,configuration}=await fixture(t),file=join(runtimeRoot,'backend-config.json');
  const changed={...configuration,concurrent:'preserved'};await writeFile(file,JSON.stringify(changed));
  await assert.rejects(io.lock(()=>io.addKernel(configuration,{})),/CONFIG_WRITE_CONFLICT/);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),changed);
});

test('Docker creation carries auth only through child environment and exposes only the owned HTTP port',async t=>{
  const calls=[];
  const {io}=await fixture(t,{run:async(file,args,options)=>{calls.push({file,args,options});return '';}});
  await io.createContainer({ownerId:'owner',password:'test-only-credential'});
  const call=calls[0];assert.equal(call.file,'docker');
  assert.equal(call.args.includes('127.0.0.1:56643:7474'),true);
  assert.equal(call.args.includes('type=volume,src=metaontoos-local-neo4j-data,dst=/data'),true);
  assert.equal(call.args.at(-1),'neo4j:2026.10.0');
  assert.equal(call.args[call.args.indexOf('--cpus')+1],'1.5');
  assert.equal(call.args[call.args.indexOf('--memory')+1],'1536m');
  assert.equal(call.args[call.args.indexOf('--network')+1],'bridge');
  for(const setting of ['NEO4J_server_memory_heap_initial__size=256m','NEO4J_server_memory_heap_max__size=384m','NEO4J_server_memory_pagecache_size=128m'])assert.ok(call.args.includes(setting));
  assert.equal(call.args.some(value=>value.includes('test-only-credential')),false);
  assert.equal(call.options.env.NEO4J_AUTH,'neo4j/test-only-credential');
});

test('read-only graph probe accepts actual query success and rejects redirect/error/incorrect data',async t=>{
  const seen=[];
  const {io}=await fixture(t,{fetcher:async(url,options)=>{seen.push({url,options});return {ok:true,json:async()=>({data:{fields:['ok'],values:[[1]]}})};} });
  await io.waitGraph({username:'neo4j',password:'test-only-credential'});
  assert.equal(seen[0].url,'http://127.0.0.1:56643/db/neo4j/query/v2');
  assert.equal(seen[0].options.redirect,'error');
  assert.deepEqual(JSON.parse(seen[0].options.body),{statement:'RETURN 1 AS ok'});
  for(const response of [{ok:false,json:async()=>({})},{ok:true,json:async()=>({errors:[{message:'secret'}]})},{ok:true,json:async()=>({data:{fields:['ok'],values:[[0]]}})}]) {
    const {io:bad}=await fixture(t,{fetcher:async()=>response,graphTimeoutMs:0});
    await assert.rejects(bad.waitGraph({username:'neo4j',password:'test-only-credential'}),error=>error.message==='GRAPH_UNAVAILABLE');
  }
});

test('Windows private directory and receipt allow only current user and SYSTEM while config ACL survives replacement',{skip:process.platform!=='win32'},async t=>{
  const {io,runtimeRoot,configuration}=await fixture(t,{protectDirectory:undefined,copyAcl:undefined});
  const configFile=join(runtimeRoot,'backend-config.json'),before=inspectAcl(configFile);
  await io.lock(async()=>{await io.writeReceipt({password:'test-only'},null);await io.addKernel(configuration,{test:true});});
  assert.equal(inspectAcl(configFile).sddl,before.sddl);
  const directoryAcl=inspectAcl(join(runtimeRoot,'ontology-storage')),receiptAcl=inspectAcl(join(runtimeRoot,'ontology-storage','receipt.json'));
  assert.equal(directoryAcl.protected,true);
  for(const acl of [directoryAcl,receiptAcl])assert.deepEqual([...new Set(acl.principals)].sort(),['S-1-5-18',acl.current].sort());
});

test('Windows repeat lock preserves a nonempty protected private directory and original credentials',{skip:process.platform!=='win32'},async t=>{
  const {io,runtimeRoot}=await fixture(t,{protectDirectory:undefined,copyAcl:undefined});
  const receipt={password:'retained-test-password',ownerId:'retained-test-owner'};
  await io.lock(()=>io.writeReceipt(receipt,null));
  const directory=join(runtimeRoot,'ontology-storage'),before=inspectAcl(directory);
  await io.lock(async()=>{assert.deepEqual(await io.readReceipt(),receipt);});
  await assert.rejects(io.lock(async()=>{throw new Error('test-operation-failed');}),/test-operation-failed/);
  await io.lock(async()=>{assert.deepEqual(await io.readReceipt(),receipt);});
  assert.equal(inspectAcl(directory).sddl,before.sddl);
  assert.deepEqual([...new Set(inspectAcl(join(directory,'receipt.json')).principals)].sort(),['S-1-5-18',before.current].sort());
});

test('Supabase administrator target and restricted application role are verified before migration',async t=>{
  let role={role:'metaontoos_ontology_app',database:'postgres',rolsuper:false,rolcreatedb:false,rolcreaterole:false,rolinherit:false,rolreplication:false,rolbypassrls:false,membership:false},queries=0,ended=0;
  const {io,directory,configuration}=await fixture(t,{captureStatus:async()=>({DB_URL:'postgres://postgres:admin-test@127.0.0.1:56422/postgres'}),postgresFactory:()=>({unsafe:async()=>{queries++;return [role];},end:async()=>{ended++;}})});
  await mkdir(join(directory,'backend/.local'),{recursive:true});
  const admin=join(directory,'backend/.local/migration-admin.json');
  await writeFile(admin,JSON.stringify({databaseUrl:'postgres://postgres:admin-test@127.0.0.1:56422/postgres'}));
  await io.verifySupabase(configuration);assert.equal(ended,1);
  role={...role,rolsuper:true};await assert.rejects(io.verifySupabase(configuration),/SUPABASE_REJECTED/);assert.equal(ended,2);
  await writeFile(admin,JSON.stringify({databaseUrl:'postgres://other-target'}));const before=queries;
  await assert.rejects(io.verifySupabase(configuration),/SUPABASE_REJECTED/);assert.equal(queries,before);
});

test('mapping readiness requires table, forced workspace RLS, policy and application privileges',async t=>{
  let name=null,checks={rls:true,forced:true,can_select:true,can_insert:true,can_update:true,policy:true};
  const {io,configuration}=await fixture(t,{postgresFactory:()=>({unsafe:async query=>query.includes('to_regclass')?[{name}]:[checks],end:async()=>{}})});
  assert.equal(await io.mappingStatus(configuration),'missing');name='metaontoos_data.mapping_runs';
  assert.equal(await io.mappingStatus(configuration),'ready');
  for(const key of Object.keys(checks)){checks[key]=false;assert.equal(await io.mappingStatus(configuration),'error');checks[key]=true;}
});

test('migration delegates the existing command in the canonical source with private config',async t=>{
  const calls=[],{io,directory,runtimeRoot}=await fixture(t,{run:async(file,args,options)=>{calls.push({file,args,options});return '';}});
  await io.migrate();const call=calls[0];assert.equal(call.file,process.execPath);
  assert.deepEqual(call.args.slice(1),['run','migrate:data','--prefix','backend']);
  assert.equal(call.options.cwd,directory);assert.equal(call.options.env.METAONTOOS_API_CONFIG,join(runtimeRoot,'backend-config.json'));
});
