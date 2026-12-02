import {isAbsolute,relative,resolve} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';

/**
 * Demo stack (local A1) configuration contract.
 *
 * The demo stack is a separate process pair (gateway 3107 / API 3108) bound to
 * `workspaceId=demo-ontology`. It shares the local PG cluster, Neo4j instance, GoTrue and
 * Supabase Storage with the fixed environment; isolation is logical (workspace + namespace +
 * bucket) and this module refuses any configuration that could drift onto 3103/3104 or the
 * `local-ontology` workspace.
 *
 * Public (committed) values live in `demo/demo.json`; secrets live only in the runtime root and
 * are derived from the fixed environment's private configuration by `deriveDemoPrivateConfig`.
 */

export const DEMO_WORKSPACE_ID='demo-ontology';
export const DEMO_OPERATOR_ID='demo-operator';
export const DEMO_PLATFORM_PORT=3107;
export const DEMO_API_PORT=3108;
export const DEMO_NAMESPACE='metaontoos_demo';
export const DEMO_BUCKET='metaontoos-demo';
export const DEMO_BOOTSTRAP_EMAIL='demo.admin@metaontoos.demo';
export const DEMO_PLATFORM_DIRECTORY='.local/demo';

const normalized=value=>resolve(value).replaceAll('\\','/').replace(/\/$/,'').toLowerCase();
const contains=(parent,child)=>{const path=relative(parent,child);return !path||(!path.startsWith('..')&&!isAbsolute(path));};
const nonEmpty=value=>typeof value==='string'&&value.length>0;

/** Public browser origin for the demo stack. Local default is loopback; cloud must be explicit HTTPS. */
export function demoPublicOrigin(env=process.env){
  const raw=typeof env?.METAONTOOS_DEMO_PUBLIC_ORIGIN==='string'?env.METAONTOOS_DEMO_PUBLIC_ORIGIN.trim():'';
  if(!raw)return `http://127.0.0.1:${DEMO_PLATFORM_PORT}`;
  let url;
  try{url=new URL(raw);}catch{throw new Error('METAONTOOS_DEMO_PUBLIC_ORIGIN must be an absolute origin.');}
  if(url.origin!==raw||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('METAONTOOS_DEMO_PUBLIC_ORIGIN must be an origin without path, query or credentials.');
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))throw new Error('A public demo origin must use HTTPS (plain HTTP is loopback-only).');
  return url.origin;
}

/** Validate `demo/demo.json` before it is allowed to start anything. */
export function validateDemoConfig(config,checkout){
  if(!config||config.schemaVersion!==1||!isAbsolute(config.sourceRoot)||normalized(config.sourceRoot)!==normalized(checkout))throw new Error('Run demo commands from the canonical checkout recorded in demo/demo.json.');
  if(!isAbsolute(config.runtimeRoot)||contains(config.sourceRoot,config.runtimeRoot)||contains(config.runtimeRoot,config.sourceRoot))throw new Error('Demo runtime data must stay outside the source checkout.');
  if(config.host!=='127.0.0.1')throw new Error('Demo services must use loopback.');
  if(config.platformPort!==DEMO_PLATFORM_PORT||config.apiPort!==DEMO_API_PORT)throw new Error(`The demo stack owns port ${DEMO_PLATFORM_PORT} (gateway) and ${DEMO_API_PORT} (API).`);
  if(config.platformDirectory!==DEMO_PLATFORM_DIRECTORY)throw new Error(`The demo platform directory must be ${DEMO_PLATFORM_DIRECTORY}.`);
  if(config.workspaceId!==DEMO_WORKSPACE_ID||config.operatorId!==DEMO_OPERATOR_ID)throw new Error(`The demo stack must run workspace ${DEMO_WORKSPACE_ID} as ${DEMO_OPERATOR_ID}.`);
  if(config.pinSha!==undefined&&!/^[a-f0-9]{40}$/.test(config.pinSha))throw new Error('Demo pinSha must be a full commit SHA.');
  return config;
}

/** Every private demo setting that must match the design, checked before `readConfig` runs. */
export function assertDemoPrivateConfig(config){
  if(!config||config.demo!==true)throw new Error('The demo private configuration must carry demo=true.');
  if(config.port!==DEMO_API_PORT)throw new Error(`The demo API port must be ${DEMO_API_PORT}.`);
  if(config.workspaceId!==DEMO_WORKSPACE_ID||config.operatorId!==DEMO_OPERATOR_ID)throw new Error(`The demo private configuration must bind workspace ${DEMO_WORKSPACE_ID} as ${DEMO_OPERATOR_ID}.`);
  if(config.webOrigin!==demoPublicOrigin())throw new Error(`The demo web origin must be ${demoPublicOrigin()} (set METAONTOOS_DEMO_PUBLIC_ORIGIN for a public deployment).`);
  if(config.ontologyKernel?.namespace!==DEMO_NAMESPACE)throw new Error(`The demo ontology kernel must use namespace ${DEMO_NAMESPACE}.`);
  if(config.objectStorage?.bucket!==DEMO_BUCKET)throw new Error(`The demo object storage must use bucket ${DEMO_BUCKET}.`);
  if(config.auth?.bootstrapEmail!==DEMO_BOOTSTRAP_EMAIL)throw new Error(`The demo bootstrap administrator must be ${DEMO_BOOTSTRAP_EMAIL}.`);
  return config;
}

export function sha256(value){return createHash('sha256').update(value).digest('hex');}

/**
 * Derive the private demo configuration from the fixed environment's private file.
 *
 * Shared services keep their credentials (same PG cluster, Neo4j instance, GoTrue, Storage
 * gateway). Only the isolation-critical values are replaced: identity, API token, vault key,
 * namespace, bucket, ports and the bootstrap administrator. Nothing is written here.
 */
export function deriveDemoPrivateConfig(development,{random=randomBytes,publicOrigin=demoPublicOrigin()}={}){
  if(!development||!nonEmpty(development.databaseUrl)||!development.auth||!development.ontologyKernel||!development.objectStorage)throw new Error('The fixed development private configuration is incomplete; cannot derive the demo configuration.');
  const apiToken=random(32).toString('hex');
  const vaultKey=random(32).toString('base64url');
  const bootstrapToken=random(32).toString('base64url');
  const password=`Demo-${random(12).toString('base64url')}-2026!`;
  const auth={...development.auth,bootstrapEmail:DEMO_BOOTSTRAP_EMAIL,bootstrapTokenHash:sha256(bootstrapToken),devLogin:{email:DEMO_BOOTSTRAP_EMAIL,password}};
  const config={
    demo:true,
    databaseUrl:development.databaseUrl,
    apiToken,
    port:DEMO_API_PORT,
    workspaceId:DEMO_WORKSPACE_ID,
    operatorId:DEMO_OPERATOR_ID,
    vaultKey,
    webOrigin:publicOrigin,
    auth,
    ontologyKernel:{...development.ontologyKernel,namespace:DEMO_NAMESPACE},
    objectStorage:{...development.objectStorage,bucket:DEMO_BUCKET},
    ...(development.embedding?{embedding:development.embedding}:{}),
    legacyModeling:{mode:'retired'},
  };
  return {config,credentials:{email:DEMO_BOOTSTRAP_EMAIL,password,bootstrapToken}};
}
