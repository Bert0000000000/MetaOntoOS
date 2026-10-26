import test from 'node:test';
import assert from 'node:assert/strict';

const storage = await import('../ontology-storage-core.mjs').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
const topology = {schemaVersion:1,sourceRoot:'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology',runtimeRoot:'D:/Hermes/Runtime/MetaOntoOS/development',host:'127.0.0.1',platformPort:3103,apiPort:3104,platformDirectory:'.local/development',workspaceId:'local-ontology',operatorId:'local-operator'};
const config = {databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'a'.repeat(32),vaultKey:'v'.repeat(43),port:3104,workspaceId:'local-ontology',operatorId:'local-operator',auth:{untouched:true}};
const target = (patch={}) => ({topology,checkout:topology.sourceRoot,branch:'main',config,...patch});

test('refuses noncanonical source, branch, runtime and database before provisioning', () => {
  assert.equal(typeof storage.validateStorageTarget, 'function', 'canonical storage target guard is implemented');
  assert.doesNotThrow(() => storage.validateStorageTarget(target()));
  for (const patch of [
    {checkout:'C:/another-worktree'}, {branch:'codex/preview'},
    {topology:{...topology,runtimeRoot:'D:/another-runtime'}},
    {topology:{...topology,platformPort:3106}},
    {config:{...config,databaseUrl:'postgres://postgres:fixture@127.0.0.1:56422/postgres'}},
    {config:{...config,databaseUrl:'postgres://metaontoos_ontology_app:fixture@remote:56422/postgres'}},
    {config:{...config,databaseUrl:'postgres://metaontoos_ontology_app:fixture@localhost:56423/postgres'}},
    {config:{...config,databaseUrl:config.databaseUrl+'?options=-csearch_path%3Dpublic'}},
  ]) assert.throws(() => storage.validateStorageTarget(target(patch)), /TARGET_REJECTED/);
});

const receiptFixture = () => ({schemaVersion:1,...storage.STORAGE,imageId:'sha256:c1bd56daac0390992e7c16ac2b722ea37107420ef21420fc442130835a666451',ownerId:'e27230cc-73ce-41a7-8b8e-88b821a91e4a',password:'p'.repeat(43)});
const imageFixture = () => ({Id:'sha256:c1bd56daac0390992e7c16ac2b722ea37107420ef21420fc442130835a666451',Config:{Env:['NEO4J_HOME=/var/lib/neo4j'],Volumes:{'/data':{},'/logs':{}}}});
function resources(r=receiptFixture()) {
  const labels={'io.metaontoos.storage':'canonical-local','io.metaontoos.storage.owner':r.ownerId};
  return {
    volume:{Name:'metaontoos-local-neo4j-data',Driver:'local',Scope:'local',Options:null,Labels:labels,CreatedAt:'2026-10-26T08:00:00Z'},
    container:{Id:'c'.repeat(64),Name:'/metaontoos-local-neo4j',Image:r.imageId,Config:{Image:'neo4j:2026.10.0',Labels:labels,Env:['NEO4J_HOME=/var/lib/neo4j','NEO4J_AUTH=neo4j/'+r.password,'NEO4J_server_memory_heap_initial__size=256m','NEO4J_server_memory_heap_max__size=384m','NEO4J_server_memory_pagecache_size=128m']},HostConfig:{Privileged:false,NetworkMode:'bridge',CapAdd:null,NanoCpus:1500000000,Memory:1610612736,PortBindings:{'7474/tcp':[{HostIp:'127.0.0.1',HostPort:'56643'}]},Binds:null,RestartPolicy:{Name:'unless-stopped',MaximumRetryCount:0}},NetworkSettings:{Ports:{'7474/tcp':[{HostIp:'127.0.0.1',HostPort:'56643'}],'7473/tcp':null,'7687/tcp':null}},Mounts:[{Type:'volume',Name:'metaontoos-local-neo4j-data',Destination:'/data',RW:true},{Type:'volume',Name:'a'.repeat(64),Destination:'/logs',RW:true}],State:{Running:true}},
  };
}

test('rejects foreign ownership and changed resource identities before reusing data', () => {
  assert.equal(typeof storage.validateStorageResources,'function');
  const r=receiptFixture(), valid=resources(r);
  assert.doesNotThrow(() => storage.validateStorageResources(r,imageFixture(),valid));
  const cases=[
    x=>{x.volume.Labels={};}, x=>{x.volume.Driver='nfs';}, x=>{x.volume.Options={device:'/foreign'};},
    x=>{x.container.Config.Labels={};}, x=>{x.container.Image='sha256:'+'2'.repeat(64);},
    x=>{x.container.Config.Image='neo4j:latest';}, x=>{x.container.Config.Env[1]='NEO4J_AUTH=none';},
    x=>{x.container.HostConfig.PortBindings['7474/tcp'][0].HostIp='0.0.0.0';},
    x=>{x.container.HostConfig.PortBindings['7687/tcp']=[{HostIp:'127.0.0.1',HostPort:'7687'}];},
    x=>{x.container.Mounts[0].Name='foreign-data';}, x=>{x.container.Mounts.push({Type:'bind',Source:'D:/',Destination:'/host'});},
    x=>{x.container.Config.Env.push('NEO4J_server_directories_data=/other');},
    x=>{x.container.HostConfig.Privileged=true;},
    x=>{x.container.NetworkSettings.Ports['7474/tcp'][0].HostIp='0.0.0.0';},
    x=>{x.container.NetworkSettings.Ports['7687/tcp']=[{HostIp:'127.0.0.1',HostPort:'56644'}];},
    x=>{x.container.HostConfig.RestartPolicy.Name='always';},
    x=>{x.container.HostConfig.NanoCpus=0;}, x=>{x.container.HostConfig.Memory=0;},
    x=>{x.container.Config.Env=x.container.Config.Env.filter(entry=>!entry.startsWith('NEO4J_server_memory_heap_max__size='));},
    x=>{x.container.Config.Env=x.container.Config.Env.map(entry=>entry==='NEO4J_server_memory_pagecache_size=128m'?'NEO4J_server_memory_pagecache_size=8g':entry);},
  ];
  for (const change of cases) {const candidate=structuredClone(valid);change(candidate);assert.throws(()=>storage.validateStorageResources(r,imageFixture(),candidate),/RESOURCE_REJECTED/);}
  assert.throws(()=>storage.validateStorageResources({...r,containerId:'d'.repeat(64)},imageFixture(),valid),/RESOURCE_REJECTED/);
  assert.throws(()=>storage.validateStorageResources({...r,volumeCreatedAt:'yesterday'},imageFixture(),valid),/RESOURCE_REJECTED/);
  assert.throws(()=>storage.validateStorageResources({...r,containerId:valid.container.Id},imageFixture(),{...valid,container:null}),/RESOURCE_REJECTED/);
});

test('rejects a receipt or existing kernel configuration that would rotate credentials or target', () => {
  assert.equal(typeof storage.validateStorageReceipt,'function');
  const r=receiptFixture();
  assert.doesNotThrow(()=>storage.validateStorageReceipt(r,config));
  for(const changed of [{...r,password:''},{...r,origin:'http://127.0.0.1:56642'},{...r,image:'neo4j:latest'},{...r,namespace:'foreign'}]) assert.throws(()=>storage.validateStorageReceipt(changed,config),/RECEIPT_REJECTED/);
  const kernel={provider:'neo4j',origin:'http://127.0.0.1:56643',username:'neo4j',password:r.password,namespace:'metaontoos_local'};
  assert.doesNotThrow(()=>storage.validateStorageReceipt(r,{...config,ontologyKernel:kernel}));
  for(const changed of [{...kernel,password:'another'},{...kernel,origin:'http://127.0.0.1:56642'},{...kernel,extra:true}]) assert.throws(()=>storage.validateStorageReceipt(r,{...config,ontologyKernel:changed}),/KERNEL_CONFIG_REJECTED/);
});

function memoryRuntime() {
  const state={config:structuredClone(config),receipt:null,container:null,volume:null,events:[],locked:false,mapping:'missing'};
  const io={
    lock:async fn=>{if(state.locked)throw new Error('COMMAND_LOCKED');state.locked=true;try{return await fn();}finally{state.locked=false;}},
    readConfig:async()=>structuredClone(state.config),
    verifySupabase:async()=>{state.events.push('supabase');},
    inspectImage:async()=>imageFixture(),
    readReceipt:async()=>structuredClone(state.receipt),
    inspectResources:async()=>structuredClone({container:state.container,volume:state.volume}),
    writeReceipt:async r=>{if(state.receipt)assert.equal(r.password,state.receipt.password);state.receipt=structuredClone(r);state.events.push('receipt');},
    newIdentity:()=>({ownerId:'e27230cc-73ce-41a7-8b8e-88b821a91e4a',password:'p'.repeat(43)}),
    createVolume:async r=>{state.volume=resources(r).volume;state.events.push('volume');},
    createContainer:async r=>{state.container=resources(r).container;state.container.State.Running=false;state.events.push('container');},
    startContainer:async()=>{state.container.State.Running=true;state.events.push('start');},
    waitGraph:async()=>{state.events.push('graph');},
    addKernel:async (previous,kernel)=>{assert.deepEqual(state.config,previous);state.config={...state.config,ontologyKernel:kernel};state.events.push('config');},
    migrate:async()=>{state.mapping='ready';state.events.push('migration');},
    mappingStatus:async()=>state.mapping,
  };
  return {state,io};
}

test('setup provisions once, adds only kernel settings, and reuses exact identity and credentials',async()=>{
  assert.equal(typeof storage.setupOntologyStorage,'function');
  const {state,io}=memoryRuntime();
  assert.equal((await storage.setupOntologyStorage(target(),io)).ready,true);
  assert.deepEqual(state.config,{...config,ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:56643',username:'neo4j',password:'p'.repeat(43),namespace:'metaontoos_local'}});
  const identity=structuredClone(state.receipt),firstEvents=state.events.slice();state.events=[];
  assert.equal((await storage.setupOntologyStorage(target(),io)).ready,true);
  assert.deepEqual(state.receipt,identity);
  assert.deepEqual(state.events,['supabase','graph','migration']);
  assert.ok(firstEvents.indexOf('graph')<firstEvents.indexOf('config'));
  assert.ok(firstEvents.indexOf('config')<firstEvents.indexOf('migration'));
});

test('foreign existing resources or configuration never acquire credentials or trigger writes',async()=>{
  for(const existing of ['container','volume','kernel']) {
    const {state,io}=memoryRuntime();
    if(existing==='kernel')state.config.ontologyKernel={provider:'neo4j'};
    else state[existing]=resources()[existing];
    await assert.rejects(storage.setupOntologyStorage(target(),io),/UNOWNED_STORAGE/);
    assert.deepEqual(state.events,['supabase']);assert.equal(state.receipt,null);
  }
});

test('unavailable graph preserves config and private credentials for a later retry',async()=>{
  const {state,io}=memoryRuntime(),available=io.waitGraph;
  io.waitGraph=async()=>{throw new Error('credentials-must-not-leak');};
  await assert.rejects(storage.setupOntologyStorage(target(),io),error=>error.message==='GRAPH_UNAVAILABLE');
  assert.deepEqual(state.config,config);assert.equal(state.events.includes('migration'),false);
  const saved=structuredClone(state.receipt);io.waitGraph=available;
  await storage.setupOntologyStorage(target(),io);
  assert.deepEqual(state.receipt,saved);
});

test('ambiguous Docker creation resumes from owned resources without recreating credentials',async()=>{
  for(const operation of ['createVolume','createContainer']) {
    const {state,io}=memoryRuntime(),create=io[operation];
    io[operation]=async r=>{await create(r);throw new Error('private external failure');};
    await assert.rejects(storage.setupOntologyStorage(target(),io),/PROVISION_FAILED/);
    const password=state.receipt.password,owner=state.receipt.ownerId;io[operation]=create;
    await storage.setupOntologyStorage(target(),io);
    assert.equal(state.receipt.password,password);assert.equal(state.receipt.ownerId,owner);
    assert.equal(state.events.filter(x=>x===({createVolume:'volume',createContainer:'container'})[operation]).length,1);
  }
});

test('Supabase rejection, concurrent setup, or mismatched image prevents provisioning',async()=>{
  for(const mode of ['supabase','lock','image']) {
    const {state,io}=memoryRuntime();
    if(mode==='supabase')io.verifySupabase=async()=>{throw new Error('private error');};
    if(mode==='lock')state.locked=true;
    if(mode==='image')io.inspectImage=async()=>null;
    await assert.rejects(storage.setupOntologyStorage(target(),io),/SUPABASE_REJECTED|COMMAND_LOCKED|IMAGE_REJECTED/);
    assert.equal(state.receipt,null);assert.equal(state.config.ontologyKernel,undefined);
    assert.equal(state.events.includes('volume'),false);
  }
});

test('migration failure retains ready graph and config for retry and releases the command lock',async()=>{
  const {state,io}=memoryRuntime(),migrate=io.migrate;
  io.migrate=async()=>{throw new Error('secret migration detail');};
  await assert.rejects(storage.setupOntologyStorage(target(),io),error=>error.message==='MIGRATION_FAILED');
  assert.equal(state.locked,false);const saved=structuredClone(state.config);
  io.migrate=migrate;await storage.setupOntologyStorage(target(),io);assert.deepEqual(state.config,saved);
});

test('startup must be re-inspected before graph/config admission',async()=>{
  const {state,io}=memoryRuntime();
  io.startContainer=async()=>{state.container.State.Running=true;state.container.NetworkSettings.Ports['7474/tcp'][0].HostIp='0.0.0.0';};
  await assert.rejects(storage.setupOntologyStorage(target(),io),/RESOURCE_REJECTED/);
  assert.deepEqual(state.config,config);assert.equal(state.events.includes('graph'),false);
});

test('status distinguishes missing graph/config/schema and query errors without mutating anything',async()=>{
  assert.equal(typeof storage.readOntologyStorageStatus,'function');
  const {state,io}=memoryRuntime();
  let status=await storage.readOntologyStorageStatus(target(),io);
  assert.equal(status.ready,false);assert.equal(status.graph,'missing');assert.equal(status.mapping,'missing');assert.equal(state.receipt,null);
  await storage.setupOntologyStorage(target(),io);state.events=[];
  status=await storage.readOntologyStorageStatus(target(),io);assert.equal(status.ready,true);
  assert.deepEqual(state.events,['supabase','graph']);
  io.mappingStatus=async()=>{throw new Error('private SQL detail');};
  status=await storage.readOntologyStorageStatus(target(),io);assert.equal(status.mapping,'error');assert.equal(status.ready,false);assert.equal(JSON.stringify(status).includes('private'),false);
});
