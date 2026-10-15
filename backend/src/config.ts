import { readFile } from 'node:fs/promises';
export interface RuntimeConfig { databaseUrl:string; apiToken:string; port:number; workspaceId:string; operatorId:string; vaultKey?:string; sharedReadOnly?:boolean }
export async function readConfig(file:string|URL=process.env.METAONTOOS_API_CONFIG||new URL('../.local/runtime-config.json',import.meta.url)):Promise<RuntimeConfig> {
  const config=JSON.parse(await readFile(file,'utf8')) as RuntimeConfig;
  const db=new URL(config.databaseUrl);
  if(config.sharedReadOnly!==undefined&&typeof config.sharedReadOnly!=='boolean')throw new Error('Private read-only configuration invalid.');
  if(!['postgres:','postgresql:'].includes(db.protocol)||!['127.0.0.1','localhost'].includes(db.hostname)||db.port!=='56422'||db.pathname!=='/postgres'||db.username!=='metaontoos_ontology_app'||typeof config.apiToken!=='string'||config.apiToken.length<32||!Number.isInteger(config.port)||config.port<1024||config.port>65535||!/^[A-Za-z0-9_-]{1,100}$/.test(config.workspaceId)||!/^[A-Za-z0-9_-]{1,100}$/.test(config.operatorId)||config.vaultKey!==undefined&&!/^[A-Za-z0-9_-]{43}$/.test(config.vaultKey)) throw new Error('Private runtime configuration invalid.');
  return config;
}
