import {networkInterfaces} from 'node:os';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
export function personalEnvironment(source=process.env){
 const env={PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/home/dsh',DSH_HOME:'/home/dsh/.dsh',DSH_AGENTS_HOME:'/home/dsh/.agents',NODE_ENV:'production',LANG:'C.UTF-8',TERM:'xterm-256color'};
 for(const key of ['METAONTOOS_BROKER_ORIGIN','METAONTOOS_BROKER_CAPABILITY','METAONTOOS_PUBLIC_ORIGIN']){const value=source[key];if(typeof value!=='string'||!value.length||/[\r\n\0]/.test(value))throw new Error('Personal runtime configuration required.');env[key]=value;}
 const administration=source.METAONTOOS_DSH_ADMINISTRATION===undefined?'0':source.METAONTOOS_DSH_ADMINISTRATION;if(!['0','1'].includes(administration))throw new Error('Invalid personal runtime administration.');env.METAONTOOS_DSH_ADMINISTRATION=administration;
 return env;
}
export function selectBindAddress(interfaces=networkInterfaces()){
 const addresses=Object.values(interfaces).flat().filter(item=>item.family==='IPv4'&&!item.internal&&item.address!=='0.0.0.0');
 if(addresses.length!==1)throw new Error('Personal runtime requires one concrete bridge IPv4 address.');return addresses[0].address;
}
export function personalPatch(publicOrigin,{administration=false,presetEntries=[]}={}){
 if(typeof administration!=='boolean')throw new Error('Invalid personal runtime administration.');
 const authority=new URL(publicOrigin).host;
 const disabled=['credentials','llm-deepseek-account','deepseek-account','ui-settings-account','account-controller','plugin-manager','tool-plugin-manager','ui-plugin-manager','ui-settings-plugin-inventory','ui-settings-plugins','plugin-inventory','client-hmr','open-in-app','ui-open-in-app','cordis-host-runner','cordis-client-runner','ui-cordis','cordis-inspect-providers','preset-cordis','ui-agent-preset'];
 const management=new Set(['plugin-manager','tool-plugin-manager','ui-plugin-manager','ui-settings-plugin-inventory','ui-settings-plugins','plugin-inventory','cordis-host-runner','cordis-client-runner','ui-cordis','cordis-inspect-providers','preset-cordis','ui-agent-preset']);
 const flatten=rows=>rows.flatMap(row=>[row,...row.group===true&&Array.isArray(row.config)?flatten(row.config):[]]);
 // Saved custom/Creator sessions must not reactivate management after demotion.
 // Definitions remain on the account volume and become available again in admin mode.
 const restricted=administration?'':flatten(presetEntries).filter(row=>(row.name==='@deepseek-ai/dsh-agent-preset'||typeof row.name==='string'&&row.name.startsWith('file:')&&row.name.endsWith('/dsh-agent-preset/lib/index.js'))&&!['standard','ptc','minimal'].includes(row.config?.id)&&typeof row.id==='string').map(row=>`- id: ${JSON.stringify(row.id)}\n  disabled: true\n`).join('');
 return disabled.filter(id=>!administration||!management.has(id)).map(id=>`- id: ${id}\n  disabled: true\n`).join('')+restricted+(!administration?'\n- id: agent-preset-registry\n  config:\n    default: standard\n    selectedDefault: standard\n':'')+`- id: web-runtime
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
 // Use the unchanged official profile boot entry with a deliberately empty credential environment.
 // The CLI wrapper's automatic .env loading is inappropriate for a vault-backed personal instance.
 const [{runProfile,prepareProfile,INSTALL_ANCHOR},{createLaunchEnvironmentSnapshot},{readProfilePatches,composeEntries}]=await Promise.all([import('/opt/dsh/node_modules/@deepseek-ai/dsh/lib/profile-boot.js'),import('@deepseek-ai/dsh-launch-environment'),import('@deepseek-ai/dsh-app-boot')]);
 const profile=prepareProfile('web'),context={name:'web',dir:profile.dir,patchPath:profile.patchPath,home:env.DSH_HOME,installAnchor:INSTALL_ANCHOR,overlays:[]};
 const presetEntries=composeEntries([readProfilePatches('personal dsh',context,profile)]);
 const patch='/run/dsh/personal.patch.yml';await writeFile(patch,personalPatch(env.METAONTOOS_PUBLIC_ORIGIN,{administration:env.METAONTOOS_DSH_ADMINISTRATION==='1',presetEntries}),{mode:0o600});
 const launchValues=Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('METAONTOOS_')));
 await runProfile({environment:createLaunchEnvironmentSnapshot([{source:'process',values:launchValues}]),profile:'web',resolvedProfile:{profile,installAnchor:INSTALL_ANCHOR},patchFiles:[patch],args:['--host',selectBindAddress(),'--port','3080','--no-open','--public-url',env.METAONTOOS_PUBLIC_ORIGIN]});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(async error=>{await writeFile('/run/dsh/startup-error.log',error.stack??String(error),{mode:0o600}).catch(()=>{});console.error('Personal runtime startup failed.');process.exit(1);});
