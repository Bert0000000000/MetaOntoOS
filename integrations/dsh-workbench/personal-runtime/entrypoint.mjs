import {networkInterfaces} from 'node:os';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {migratePersonalProfile} from './profile-migration.mjs';
export function personalEnvironment(source=process.env){
 const env={PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/home/dsh',DSH_HOME:'/home/dsh/.dsh',DSH_AGENTS_HOME:'/home/dsh/.agents',NODE_ENV:'production',LANG:'C.UTF-8',TERM:'xterm-256color'};
 for(const key of ['METAONTOOS_BROKER_ORIGIN','METAONTOOS_BROKER_CAPABILITY','METAONTOOS_PUBLIC_ORIGIN']){const value=source[key];if(typeof value!=='string'||!value.length||/[\r\n\0]/.test(value))throw new Error('Personal runtime configuration required.');env[key]=value;}
 for(const key of ['METAONTOOS_ACCOUNT_ID','METAONTOOS_WORKSPACE_ID','METAONTOOS_OWNER_KEY']){const value=source[key];if(typeof value!=='string'||!value.length||value.length>1024||/[\r\n\0]/.test(value))throw new Error('Personal workspace ownership required.');env[key]=value;}
 const administration=source.METAONTOOS_DSH_ADMINISTRATION===undefined?'0':source.METAONTOOS_DSH_ADMINISTRATION;if(!['0','1'].includes(administration))throw new Error('Invalid personal runtime administration.');env.METAONTOOS_DSH_ADMINISTRATION=administration;
 return env;
}
export const PERSONAL_WORKSPACE_PATH='/workspace/deepseek-harness/default-workspace';
/** Persist the account-bound workspace owner in the work volume. */
export async function ensureWorkspaceMarker(env,{root='/workspace',workspacePath=PERSONAL_WORKSPACE_PATH}={}){
 const directory=`${root}/.metaontoos`,file=`${directory}/owner.json`;
 const expected={schemaVersion:1,workspaceId:env.METAONTOOS_WORKSPACE_ID,accountId:env.METAONTOOS_ACCOUNT_ID,ownerKey:env.METAONTOOS_OWNER_KEY,personalWorkspacePath:workspacePath};
 await mkdir(directory,{recursive:true,mode:0o700});
 let existing;
 try{existing=JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code!=='ENOENT')throw new Error('Personal workspace marker unavailable.');}
 if(existing!==undefined&&Object.entries(expected).some(([key,value])=>existing?.[key]!==value))throw new Error('Personal workspace ownership mismatch.');
 if(existing===undefined)await writeFile(file,JSON.stringify({...expected,createdAt:new Date().toISOString()}),{mode:0o600,flag:'wx'});
}
export function selectBindAddress(interfaces=networkInterfaces()){
 const addresses=Object.values(interfaces).flat().filter(item=>item.family==='IPv4'&&!item.internal&&item.address!=='0.0.0.0');
 if(addresses.length!==1)throw new Error('Personal runtime requires one concrete bridge IPv4 address.');return addresses[0].address;
}
export function personalPatch(publicOrigin){
 const authority=new URL(publicOrigin).host;
 // Each container is a verified account's private configuration environment.
 // Official Agent, plugin and Creator services keep their original behavior.
 // ui-settings-account owns the only native account stream (service `accountUi`),
 // because this product binds accounts through the MetaOntoOS backend instead of
 // the official DeepSeek account. Every official consumer of that service must be
 // disabled as well, otherwise Cordis keeps the entry pending forever and the web
 // shell reports "waiting for service: accountUi".
 // experimental-inspector is a development overlay: its client half calls
 // GET /api/experimental-inspector/bootstrap on every page load, which the
 // account gateway has no route for, so each load produced a spurious 4xx.
 const disabled=['credentials','llm-deepseek-account','deepseek-account','ui-settings-account','account-controller','ui-account-notifications','experimental-inspector','client-hmr','open-in-app','ui-open-in-app'];
 // A selected native Team profile keeps its manager and panel, while the
 // platform feature policy owns Team tools per Agent. Disable only the bundle's
 // global tool row to avoid duplicate team:policy registration.
 const teamToolGuard=`- id: tool-agent-team
  name: "@deepseek-ai/dsh-tool-agent-team"
  disabled: true
`;
 return teamToolGuard+disabled.map(id=>`- id: ${id}\n  disabled: true\n`).join('')+`- id: web-runtime
  config:
    openBrowser: false
    printUrl: false
    surfaceContext: false
    publicUrl: ${JSON.stringify(publicOrigin)}
- id: connection
  config:
    trustedHosts: [${JSON.stringify(authority)}]
- id: ui-settings-models
  config:
    credentialOnboarding: false
- id: sandbox-policy
  config:
    mode: workspace-write
    workspaceRoot: /workspace
- id: workspace-controller
  config:
    documentsDirectory: /workspace
- id: approval
  config:
    policy: never
- id: permission
  config:
    presets:
      read-only:
        sandbox: read-only
        approval: never
      workspace-write:
        sandbox: workspace-write
        approval: never
- insert:
    - id: personal-credentials
      name: file:///opt/metaontoos/credentials.mjs
    - id: metaontoos-personal-platform
      name: file:///opt/metaontoos/host.mjs
`;
}
export async function main(){
 const env=personalEnvironment();for(const key of Object.keys(process.env))delete process.env[key];Object.assign(process.env,env);
 process.chdir('/workspace');
 await mkdir(env.DSH_HOME,{recursive:true,mode:0o700});await mkdir(env.DSH_AGENTS_HOME,{recursive:true,mode:0o700});
 await ensureWorkspaceMarker(env);
 // rc.4 renamed two built-in plugin packages; rewrite only saved canonical
 // legacy rows before the official loader reads the profile snapshot.
 await migratePersonalProfile(env);
 // Use the unchanged official profile boot entry with a deliberately empty credential environment.
 // The CLI wrapper's automatic .env loading is inappropriate for a vault-backed personal instance.
 const [{runProfile,prepareProfile,INSTALL_ANCHOR},{createLaunchEnvironmentSnapshot}]=await Promise.all([import('/opt/dsh/node_modules/@deepseek-ai/dsh/lib/profile-boot.js'),import('@deepseek-ai/dsh-launch-environment')]);
 const profile=prepareProfile('web');
 const patch='/run/dsh/personal.patch.yml';await writeFile(patch,personalPatch(env.METAONTOOS_PUBLIC_ORIGIN),{mode:0o600});
 const launchValues=Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('METAONTOOS_')));
 await runProfile({environment:createLaunchEnvironmentSnapshot([{source:'process',values:launchValues}]),profile:'web',resolvedProfile:{profile,installAnchor:INSTALL_ANCHOR},patchFiles:[patch],args:['--host',selectBindAddress(),'--port','3080','--no-open','--public-url',env.METAONTOOS_PUBLIC_ORIGIN]});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(async error=>{await writeFile('/run/dsh/startup-error.log',error.stack??String(error),{mode:0o600}).catch(()=>{});console.error('Personal runtime startup failed.');process.exit(1);});
