import {resolve} from 'node:path';

export const STORAGE = Object.freeze({
  sourceRoot:'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology',
  runtimeRoot:'D:/Hermes/Runtime/MetaOntoOS/development',
  container:'metaontoos-local-neo4j', volume:'metaontoos-local-neo4j-data',
  image:'neo4j:2026.10.0', imageId:'sha256:c1bd56daac0390992e7c16ac2b722ea37107420ef21420fc442130835a666451', origin:'http://127.0.0.1:56643',
  database:'neo4j', namespace:'metaontoos_local', username:'neo4j',
});
export const STORAGE_ENV = Object.freeze({NEO4J_server_memory_heap_initial__size:'256m',NEO4J_server_memory_heap_max__size:'384m',NEO4J_server_memory_pagecache_size:'128m'});
const samePath = (a,b) => typeof a==='string' && resolve(a).replaceAll('\\','/').toLowerCase()===resolve(b).replaceAll('\\','/').toLowerCase();
export const fail = code => { throw new Error(code); };

export function validateStorageTarget({topology:t,checkout,branch,config:c}) {
  try {
    const db=new URL(c.databaseUrl);
    const topologyValid=t.schemaVersion===1&&samePath(t.sourceRoot,STORAGE.sourceRoot)&&samePath(checkout,STORAGE.sourceRoot)&&branch==='main'&&samePath(t.runtimeRoot,STORAGE.runtimeRoot)&&t.host==='127.0.0.1'&&t.platformPort===3103&&t.apiPort===3104&&t.platformDirectory==='.local/development'&&t.workspaceId==='local-ontology'&&t.operatorId==='local-operator';
    const identityValid=c.port===3104&&c.workspaceId===t.workspaceId&&c.operatorId===t.operatorId&&/^[A-Za-z0-9_-]{43}$/.test(c.vaultKey??'')&&typeof c.apiToken==='string'&&c.apiToken.length>=32;
    const databaseValid=['postgres:','postgresql:'].includes(db.protocol)&&['127.0.0.1','localhost'].includes(db.hostname)&&db.port==='56422'&&db.pathname==='/postgres'&&db.username==='metaontoos_ontology_app'&&db.password&&!db.search&&!db.hash;
    if(!topologyValid||!identityValid||!databaseValid)fail('TARGET_REJECTED');
  } catch { fail('TARGET_REJECTED'); }
}

export const storageLabels = receipt => ({'io.metaontoos.storage':'canonical-local','io.metaontoos.storage.owner':receipt.ownerId});
const kernelConfig = r => ({provider:'neo4j',origin:r.origin,username:r.username,password:r.password,namespace:r.namespace});
const sameObject = (a,b) => a && typeof a==='object' && Object.keys(a).length===Object.keys(b).length && Object.entries(b).every(([key,value])=>a[key]===value);

export function validateStorageReceipt(receipt,config) {
  if(!receipt || receipt.schemaVersion!==1 || Object.entries(STORAGE).some(([key,value])=>receipt[key]!==value) || !/^[a-f0-9-]{36}$/.test(receipt.ownerId??'') || !/^[A-Za-z0-9_-]{43}$/.test(receipt.password??'') || receipt.containerId!==undefined&&!/^[a-f0-9]{64}$/.test(receipt.containerId) || receipt.volumeCreatedAt!==undefined&&typeof receipt.volumeCreatedAt!=='string') fail('RECEIPT_REJECTED');
  if(config.ontologyKernel!==undefined&&!sameObject(config.ontologyKernel,kernelConfig(receipt))) fail('KERNEL_CONFIG_REJECTED');
}

export function validateStorageResources(r,image,{container:c,volume:v}) {
  const labels=storageLabels(r),owned=value=>value&&Object.entries(labels).every(([key,want])=>value[key]===want);
  if(image?.Id!==STORAGE.imageId || r.imageId!==image.Id) fail('RESOURCE_REJECTED');
  if(!v&&r.volumeCreatedAt || !c&&r.containerId) fail('RESOURCE_REJECTED');
  if(v && (v.Name!==r.volume || v.Driver!=='local' || v.Scope!=='local' || !owned(v.Labels) || Object.keys(v.Options??{}).length || typeof v.CreatedAt!=='string' || r.volumeCreatedAt&&r.volumeCreatedAt!==v.CreatedAt)) fail('RESOURCE_REJECTED');
  if(!c)return;
  const h=c.HostConfig,p=h?.PortBindings,ports=p?.['7474/tcp'],mounts=c.Mounts??[];
  const expectedEnv=new Map((image.Config?.Env??[]).map(entry=>[entry.split('=')[0],entry]));expectedEnv.set('NEO4J_AUTH','NEO4J_AUTH=neo4j/'+r.password);
  for(const [key,value] of Object.entries(STORAGE_ENV))expectedEnv.set(key,key+'='+value);
  const env=c.Config?.Env??[],neo4jEnv=env.filter(entry=>entry.startsWith('NEO4J_'));
  const data=mounts.filter(m=>m.Destination==='/data');
  const unsafeMount=mounts.some(m=>m.Type!=='volume'||m.RW!==true||(m.Destination==='/data'?m.Name!==r.volume:!Object.hasOwn(image.Config?.Volumes??{},m.Destination)||m.Destination!=='/logs'||!/^[a-f0-9]{64}$/.test(m.Name??'')));
  const published=Object.entries(c.NetworkSettings?.Ports??{}).filter(([,bindings])=>bindings?.length);
  const actualPort=c.State?.Running&&(published.length!==1||published[0][0]!=='7474/tcp'||published[0][1].length!==1||published[0][1][0].HostIp!=='127.0.0.1'||published[0][1][0].HostPort!=='56643');
  const memoryMissing=Object.keys(STORAGE_ENV).some(key=>!env.includes(expectedEnv.get(key)));
  const identityValid=c.Name==='/'+r.container&&/^[a-f0-9]{64}$/.test(c.Id??'')&&(!r.containerId||c.Id===r.containerId)&&c.Image===r.imageId&&c.Config?.Image===r.image&&owned(c.Config?.Labels);
  const hostValid=h&&h.Privileged===false&&h.NetworkMode==='bridge'&&!h.CapAdd?.length&&!h.Binds?.length&&h.NanoCpus===1500000000&&h.Memory===1610612736&&h.RestartPolicy?.Name==='unless-stopped'&&h.RestartPolicy.MaximumRetryCount===0;
  const portsValid=Object.keys(p??{}).length===1&&ports?.length===1&&ports[0].HostIp==='127.0.0.1'&&ports[0].HostPort==='56643'&&!actualPort;
  const environmentValid=!memoryMissing&&env.includes('NEO4J_AUTH=neo4j/'+r.password)&&new Set(neo4jEnv.map(entry=>entry.split('=')[0])).size===neo4jEnv.length&&neo4jEnv.every(entry=>expectedEnv.get(entry.split('=')[0])===entry);
  if(!identityValid||!hostValid||!portsValid||data.length!==1||unsafeMount||!environmentValid)fail('RESOURCE_REJECTED');
}

async function stage(code,fn) {try{return await fn();}catch{fail(code);}}

/** Dependencies perform the external operations; all admission and ordering lives here. */
export async function setupOntologyStorage(target,io) {
  validateStorageTarget(target);
  return io.lock(async()=>{
    const config=await stage('CONFIG_UNREADABLE',()=>io.readConfig());
    validateStorageTarget({...target,config});
    await stage('SUPABASE_REJECTED',()=>io.verifySupabase(config));
    const image=await stage('IMAGE_REJECTED',()=>io.inspectImage());
    if(image?.Id!==STORAGE.imageId)fail('IMAGE_REJECTED');
    let receipt=await stage('RECEIPT_REJECTED',()=>io.readReceipt());
    let resources=await stage('RESOURCE_INSPECTION_FAILED',()=>io.inspectResources());
    if(!receipt) {
      if(resources.container||resources.volume||config.ontologyKernel!==undefined)fail('UNOWNED_STORAGE');
      receipt={schemaVersion:1,...STORAGE,...io.newIdentity()};
      validateStorageReceipt(receipt,config);
      await stage('RECEIPT_WRITE_FAILED',()=>io.writeReceipt(receipt,null));
    }
    validateStorageReceipt(receipt,config);
    validateStorageResources(receipt,image,resources);
    if(!resources.volume) {
      await stage('PROVISION_FAILED',()=>io.createVolume(receipt));
      resources=await stage('RESOURCE_INSPECTION_FAILED',()=>io.inspectResources());
      if(!resources.volume)fail('PROVISION_FAILED');
      validateStorageResources(receipt,image,resources);
    }
    if(!receipt.volumeCreatedAt) {
      const updated={...receipt,volumeCreatedAt:resources.volume.CreatedAt};
      await stage('RECEIPT_WRITE_FAILED',()=>io.writeReceipt(updated,receipt));receipt=updated;
    }
    if(!resources.container) {
      await stage('PROVISION_FAILED',()=>io.createContainer(receipt));
      resources=await stage('RESOURCE_INSPECTION_FAILED',()=>io.inspectResources());
      if(!resources.container)fail('PROVISION_FAILED');
      validateStorageResources(receipt,image,resources);
    }
    if(!receipt.containerId) {
      const updated={...receipt,containerId:resources.container.Id};
      await stage('RECEIPT_WRITE_FAILED',()=>io.writeReceipt(updated,receipt));receipt=updated;
    }
    if(!resources.container.State?.Running) {
      await stage('PROVISION_FAILED',()=>io.startContainer(receipt.containerId));
      resources=await stage('RESOURCE_INSPECTION_FAILED',()=>io.inspectResources());
      validateStorageResources(receipt,image,resources);
      if(!resources.container?.State?.Running)fail('PROVISION_FAILED');
    }
    await stage('GRAPH_UNAVAILABLE',()=>io.waitGraph(receipt));
    if(config.ontologyKernel===undefined)await stage('CONFIG_WRITE_FAILED',()=>io.addKernel(config,kernelConfig(receipt)));
    await stage('MIGRATION_FAILED',()=>io.migrate());
    if(await stage('MAPPING_CHECK_FAILED',()=>io.mappingStatus(config))!=='ready')fail('MAPPING_NOT_READY');
    return {ready:true,container:STORAGE.container,origin:STORAGE.origin,database:STORAGE.database,namespace:STORAGE.namespace};
  });
}

export async function readOntologyStorageStatus(target,io) {
  const result={ready:false,target:'missing',supabase:'unchecked',resources:'unchecked',configuration:'unchecked',graph:'unchecked',mapping:'unchecked',container:STORAGE.container,origin:STORAGE.origin,database:STORAGE.database,namespace:STORAGE.namespace};
  let config;
  try{config=await io.readConfig();if(!config)return result;validateStorageTarget({...target,config});result.target='ready';}
  catch{result.target='error';return result;}
  try{await io.verifySupabase(config);result.supabase='ready';}catch{result.supabase='error';return result;}
  try{result.mapping=await io.mappingStatus(config);if(!['ready','missing'].includes(result.mapping))result.mapping='error';}catch{result.mapping='error';}
  try {
    const receipt=await io.readReceipt(),resources=await io.inspectResources();
    if(!receipt){result.resources=resources.container||resources.volume?'error':'missing';result.configuration=config.ontologyKernel===undefined?'missing':'error';result.graph='missing';return result;}
    validateStorageReceipt(receipt,config);validateStorageResources(receipt,await io.inspectImage(),resources);
    result.resources=resources.container&&resources.volume?'ready':'missing';result.configuration=config.ontologyKernel===undefined?'missing':'ready';
    if(!resources.container?.State?.Running)result.graph='missing';
    else {try{await io.waitGraph(receipt);result.graph='ready';}catch{result.graph='error';}}
  }catch{result.resources='error';result.configuration='error';result.graph='error';}
  result.ready=['target','supabase','resources','configuration','graph','mapping'].every(key=>result[key]==='ready');
  return result;
}
