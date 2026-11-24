import { readFile } from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import type {IdentityConfig} from './identity/service.ts';
import {validateRecognitionBridge,type RecognitionBridgeConfig} from './recognition/transport-config.ts';
import {validateModelNetworkPolicy,type ModelNetworkPolicy} from './ai/model-network-config.ts';
import {validateDataNetworkPolicy,type DataNetworkPolicy} from './data/http-network-config.ts';
import {validateObjectStorage,type ObjectStorageConfig} from './storage/object-storage-config.ts';
export interface EmbeddingConfig {provider?:'openai'|'dashscope';origin:string;path?:string;apiKey:string;model:string;dimension:number;metric:'cosine'|'l2'|'inner_product'}
/** Built-in scheduler worker. Disabled unless the runtime explicitly opts in. */
export interface SchedulerConfig {enabled:boolean;intervalMs:number;concurrency:number;maxAttempts:number;leaseMs:number;backoffMs:number}
export const schedulerDefaults:SchedulerConfig={enabled:false,intervalMs:15000,concurrency:2,maxAttempts:3,leaseMs:60000,backoffMs:30000};
const schedulerKeys=['enabled','intervalMs','concurrency','maxAttempts','leaseMs','backoffMs'] as const;
const schedulerBounds:Record<Exclude<keyof SchedulerConfig,'enabled'>,[number,number]>={intervalMs:[1000,86_400_000],concurrency:[1,8],maxAttempts:[1,10],leaseMs:[5000,600_000],backoffMs:[1000,86_400_000]};
/** Merge configured values over the safe defaults; every present value is bounded. */
export function resolveSchedulerConfig(value?:Partial<SchedulerConfig>):SchedulerConfig {
  if(value===undefined)return {...schedulerDefaults};
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!schedulerKeys.includes(key as never)))throw new Error('Private scheduler configuration invalid.');
  if(value.enabled!==undefined&&typeof value.enabled!=='boolean')throw new Error('Private scheduler configuration invalid.');
  const resolved={...schedulerDefaults,...value};
  for(const key of Object.keys(schedulerBounds) as (keyof typeof schedulerBounds)[]){
    const [minimum,maximum]=schedulerBounds[key],selected=resolved[key];
    if(!Number.isSafeInteger(selected)||selected<minimum||selected>maximum)throw new Error('Private scheduler configuration invalid.');
  }
  return resolved;
}
/** OpenLineage outbox relay. Disabled unless the runtime explicitly opts in. */
export interface EventRelayConfig {enabled:boolean;intervalMs:number;concurrency:number;maxAttempts:number;backoffMs:number;sinkUrl?:string}
export const eventRelayDefaults:EventRelayConfig={enabled:false,intervalMs:15000,concurrency:2,maxAttempts:5,backoffMs:30000};
const eventRelayKeys=['enabled','intervalMs','concurrency','maxAttempts','backoffMs','sinkUrl'] as const;
const eventRelayBounds:Record<Exclude<keyof EventRelayConfig,'enabled'|'sinkUrl'>,[number,number]>={intervalMs:[1000,86_400_000],concurrency:[1,8],maxAttempts:[1,10],backoffMs:[1000,86_400_000]};
/** Merge configured values over the safe defaults; every present value is bounded. */
export function resolveEventRelayConfig(value?:Partial<EventRelayConfig>):EventRelayConfig {
  if(value===undefined)return {...eventRelayDefaults};
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!eventRelayKeys.includes(key as never)))throw new Error('Private event relay configuration invalid.');
  if(value.enabled!==undefined&&typeof value.enabled!=='boolean')throw new Error('Private event relay configuration invalid.');
  if(value.sinkUrl!==undefined){
    try{
      const url=new URL(value.sinkUrl);
      // The sink is a controlled HTTP endpoint. Plain HTTP is accepted only on loopback for local
      // verification; a production sink must be HTTPS (or pinned through dataNetwork addresses).
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||(url.protocol==='http:'&&!['127.0.0.1','localhost','::1'].includes(url.hostname)))throw Error();
    }catch{throw new Error('Private event relay configuration invalid.');}
  }
  const resolved={...eventRelayDefaults,...value};
  for(const key of Object.keys(eventRelayBounds) as (keyof typeof eventRelayBounds)[]){
    const [minimum,maximum]=eventRelayBounds[key],selected=resolved[key];
    if(!Number.isSafeInteger(selected)||selected<minimum||selected>maximum)throw new Error('Private event relay configuration invalid.');
  }
  return resolved;
}
/** Retirement level of the legacy modeling UI and its user write APIs (plan §2.5). */
export type LegacyModelingMode='writable'|'readonly'|'retired';
/** Shared 410 message for every legacy user write route; the internal change channel is unaffected. */
export const LEGACY_MODELING_RETIRED_MESSAGE='旧建模已冻结为只读归档，用户写入通道已关闭。';
/** Phase 5 Slice 4: the ordinary legacy model read is retired; only the explicit archive read remains. */
export const LEGACY_MODEL_READ_RETIRED_MESSAGE='旧模型读路径已退役，请使用本体内核当前模型或只读归档。';
export const LEGACY_MODEL_READ_RETIRED_CODE='LEGACY_MODEL_READ_RETIRED';
/** Stale-dataset notification scan. Disabled unless the runtime explicitly opts in. */
export interface StaleCheckConfig {enabled:boolean;intervalMs:number;batchSize:number}
export const staleCheckDefaults:StaleCheckConfig={enabled:false,intervalMs:3_600_000,batchSize:200};
const staleCheckKeys=['enabled','intervalMs','batchSize'] as const;
const staleCheckBounds:Record<Exclude<keyof StaleCheckConfig,'enabled'>,[number,number]>={intervalMs:[60_000,86_400_000],batchSize:[1,200]};
/** Merge configured values over the safe defaults; every present value is bounded. */
export function resolveStaleCheckConfig(value?:Partial<StaleCheckConfig>):StaleCheckConfig {
  if(value===undefined)return {...staleCheckDefaults};
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!staleCheckKeys.includes(key as never)))throw new Error('Private notification configuration invalid.');
  if(value.enabled!==undefined&&typeof value.enabled!=='boolean')throw new Error('Private notification configuration invalid.');
  const resolved={...staleCheckDefaults,...value};
  for(const key of Object.keys(staleCheckBounds) as (keyof typeof staleCheckBounds)[]){
    const [minimum,maximum]=staleCheckBounds[key],selected=resolved[key];
    if(!Number.isSafeInteger(selected)||selected<minimum||selected>maximum)throw new Error('Private notification configuration invalid.');
  }
  return resolved;
}
export interface RuntimeConfig { databaseUrl:string; apiToken:string; port:number; workspaceId:string; operatorId:string; vaultKey?:string; sharedReadOnly?:boolean;auth?:IdentityConfig;webOrigin?:string;principalId?:string;sessionCreatedAt?:string;sessionAgeMinutes?:number;recognitionBridge?:RecognitionBridgeConfig;modelNetwork?:ModelNetworkPolicy;dataNetwork?:DataNetworkPolicy;scheduler?:Partial<SchedulerConfig>;events?:{relay?:Partial<EventRelayConfig>};notifications?:{staleCheck?:Partial<StaleCheckConfig>};ontologyKernel?:{provider:'neo4j';origin:string;username:string;password:string;namespace:string};objectStorage?:ObjectStorageConfig;embedding?:EmbeddingConfig;legacyModeling?:{mode:LegacyModelingMode} }
/** Phase 4: absent configuration retires legacy modeling; explicit `writable` stays available for rollback drills. */
export function legacyModelingMode(config:Pick<RuntimeConfig,'legacyModeling'>):LegacyModelingMode{return config.legacyModeling?.mode??'retired';}
export async function readConfig(file:string|URL=process.env.METAONTOOS_API_CONFIG||new URL('../.local/runtime-config.json',import.meta.url)):Promise<RuntimeConfig> {
  const config=JSON.parse(await readFile(file,'utf8')) as RuntimeConfig;
  if(config.scheduler!==undefined)resolveSchedulerConfig(config.scheduler);
  if(config.events!==undefined){
    if(!config.events||typeof config.events!=='object'||Array.isArray(config.events)||Object.keys(config.events).some(key=>key!=='relay'))throw new Error('Private event relay configuration invalid.');
    const relay=resolveEventRelayConfig(config.events.relay);
    // A configured sink must already be approved by the controlled data network policy.
    if(relay.sinkUrl&&config.dataNetwork&&!config.dataNetwork.allowedOrigins.some(entry=>entry.origin===new URL(relay.sinkUrl!).origin))throw new Error('Private event relay configuration invalid.');
  }
  if(config.notifications!==undefined){
    if(!config.notifications||typeof config.notifications!=='object'||Array.isArray(config.notifications)||Object.keys(config.notifications).some(key=>key!=='staleCheck'))throw new Error('Private notification configuration invalid.');
    resolveStaleCheckConfig(config.notifications.staleCheck);
  }
  if(config.ontologyKernel!==undefined){
    try{const k=config.ontologyKernel,url=new URL(k.origin);
      if(!k||typeof k!=='object'||Object.keys(k).length!==5||Object.keys(k).some(key=>!['provider','origin','username','password','namespace'].includes(key))||k.provider!=='neo4j'||url.origin!==k.origin||!['http:','https:'].includes(url.protocol)||url.username||url.password||typeof k.username!=='string'||!k.username||k.username.length>128||typeof k.password!=='string'||!k.password||k.password.length>4096||typeof k.namespace!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(k.namespace))throw new Error();
    }catch{throw new Error('Private ontology kernel configuration invalid.');}
  }
  if(config.objectStorage!==undefined)validateObjectStorage(config.objectStorage);
  if(config.legacyModeling!==undefined){
    try{const legacy=config.legacyModeling;
      if(!legacy||typeof legacy!=='object'||Array.isArray(legacy)||Object.keys(legacy).length!==1||!Object.hasOwn(legacy,'mode')||!['writable','readonly','retired'].includes(legacy.mode))throw new Error();
    }catch{throw new Error('Private legacy modeling configuration invalid.');}
  }
  if(config.modelNetwork)validateModelNetworkPolicy(config.modelNetwork);
  if(config.dataNetwork)validateDataNetworkPolicy(config.dataNetwork);
  if(config.embedding!==undefined){
    try{const e=config.embedding,url=new URL(e.origin),keys=Object.keys(e);
      if(!e||typeof e!=='object'||keys.some(key=>!['provider','origin','path','apiKey','model','dimension','metric'].includes(key))||!['origin','apiKey','model','dimension','metric'].every(key=>Object.hasOwn(e,key))||url.origin!==e.origin||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||e.path!==undefined&&(typeof e.path!=='string'||!e.path.startsWith('/')||e.path.length>200||e.path.includes('..'))||typeof e.apiKey!=='string'||!e.apiKey||e.apiKey.length>4096||typeof e.model!=='string'||!e.model||e.model.length>200||/[\u0000-\u001f\u007f]/.test(e.model)||!Number.isSafeInteger(e.dimension)||e.dimension<1||e.dimension>8192||!['cosine','l2','inner_product'].includes(e.metric)||e.provider!==undefined&&!['openai','dashscope'].includes(e.provider))throw new Error();
    }catch{throw new Error('Private embedding configuration invalid.');}
  }
  if(process.env.METAONTOOS_RECOGNITION_ORIGIN||process.env.METAONTOOS_RECOGNITION_TOKEN){config.recognitionBridge={origin:process.env.METAONTOOS_RECOGNITION_ORIGIN!,token:process.env.METAONTOOS_RECOGNITION_TOKEN!};}
  if(config.recognitionBridge)validateRecognitionBridge(config.recognitionBridge);
  const db=new URL(config.databaseUrl);
  const testDatabase=process.env.NODE_ENV==='test'&&/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(process.env.METAONTOOS_TEST_DATABASE_NAME??'')&&db.pathname==='/'+process.env.METAONTOOS_TEST_DATABASE_NAME;
  if(config.sharedReadOnly!==undefined&&typeof config.sharedReadOnly!=='boolean')throw new Error('Private read-only configuration invalid.');
  if(config.webOrigin!==undefined){const origin=new URL(config.webOrigin);if(origin.origin!==config.webOrigin||!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.protocol==='http:'&&!['127.0.0.1','localhost'].includes(origin.hostname))throw new Error('Private web origin invalid.');}
  if(config.auth){
    const auth=config.auth,url=new URL(auth.url);
    if((url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))||url.username||url.password||url.search||url.hash||url.pathname!=='/'||typeof auth.anonKey!=='string'||auth.anonKey.length<20||typeof auth.serviceRoleKey!=='string'||auth.serviceRoleKey.length<20||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(auth.bootstrapEmail)||!/^[a-f0-9]{64}$/.test(auth.bootstrapTokenHash)||auth.caFile!==undefined&&(typeof auth.caFile!=='string'||!isAbsolute(auth.caFile))||!config.vaultKey)throw new Error('Private identity configuration invalid.');
    const dev=auth.devLogin as {email?:unknown;password?:unknown}|null|undefined;
    if(dev!==undefined&&(dev===null||typeof dev.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dev.email)||typeof dev.password!=='string'||dev.password.length<12||dev.password.length>128))throw new Error('Private identity configuration invalid.');
  }
  if(!['postgres:','postgresql:'].includes(db.protocol)||!['127.0.0.1','localhost'].includes(db.hostname)||db.port!=='56422'||db.pathname!=='/postgres'&&!testDatabase||db.username!=='metaontoos_ontology_app'||typeof config.apiToken!=='string'||config.apiToken.length<32||!Number.isInteger(config.port)||config.port<1024||config.port>65535||!/^[A-Za-z0-9_-]{1,100}$/.test(config.workspaceId)||!/^[A-Za-z0-9_-]{1,100}$/.test(config.operatorId)||config.vaultKey!==undefined&&!/^[A-Za-z0-9_-]{43}$/.test(config.vaultKey)) throw new Error('Private runtime configuration invalid.');
  return config;
}
