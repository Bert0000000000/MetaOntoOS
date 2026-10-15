import { readFile } from 'node:fs/promises';
export interface RuntimeConfig { databaseUrl:string; apiToken:string; port:number; workspaceId:string; operatorId:string }
export async function readConfig():Promise<RuntimeConfig> {
  const config=JSON.parse(await readFile(new URL('../.local/runtime-config.json',import.meta.url),'utf8')) as RuntimeConfig;
  const db=new URL(config.databaseUrl);
  if(!['postgres:','postgresql:'].includes(db.protocol)||!['127.0.0.1','localhost'].includes(db.hostname)||db.port!=='56422'||db.pathname!=='/postgres'||db.username!=='metaontoos_ontology_app'||typeof config.apiToken!=='string'||config.apiToken.length<32||config.port!==3104||config.workspaceId!=='local-ontology'||config.operatorId!=='local-operator') throw new Error('Private runtime configuration invalid.');
  return config;
}
