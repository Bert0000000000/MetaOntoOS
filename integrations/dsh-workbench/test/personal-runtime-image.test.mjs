import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ensureWorkspaceMarker,personalEnvironment,personalPatch,selectBindAddress} from '../personal-runtime/entrypoint.mjs';
import {approvedPrototypePath,curatePersonalRuntime} from '../scripts/build-personal-runtime.mjs';

let official;
test('personal runtime keeps complete official account management and rejects malformed private environment',()=>{
 const ownership={METAONTOOS_ACCOUNT_ID:'account-a',METAONTOOS_WORKSPACE_ID:'workspace-a',METAONTOOS_OWNER_KEY:'owner-key-a'};
 const env={...ownership,METAONTOOS_BROKER_ORIGIN:'http://broker/private',METAONTOOS_BROKER_CAPABILITY:'own',METAONTOOS_PUBLIC_ORIGIN:'http://localhost:3103',METAONTOOS_DSH_ADMINISTRATION:'1'};
 assert.equal(personalEnvironment(env).METAONTOOS_DSH_ADMINISTRATION,'1');
 for(const key of Object.keys(ownership))assert.throws(()=>personalEnvironment({...env,[key]:undefined}),/ownership/i);
 for(const value of ['true','false','2','',1,null])assert.throws(()=>personalEnvironment({...env,METAONTOOS_DSH_ADMINISTRATION:value}));
 const patch=personalPatch(env.METAONTOOS_PUBLIC_ORIGIN);
 for(const id of ['plugin-manager','tool-plugin-manager','ui-plugin-manager','ui-settings-plugin-inventory','ui-settings-plugins','plugin-inventory','cordis-host-runner','cordis-client-runner','ui-cordis','cordis-inspect-providers','preset-cordis','ui-agent-preset'])assert.doesNotMatch(patch,new RegExp(`id: ${id}\\n  disabled: true`),id);
 for(const id of ['credentials','open-in-app','ui-open-in-app','account-controller','ui-settings-account','ui-account-notifications','experimental-inspector'])assert.match(patch,new RegExp(`id: ${id}\\n  disabled: true`),id);
 assert.match(patch,/id: tool-agent-team\n  name: "@deepseek-ai\/dsh-tool-agent-team"\n  disabled: true/);
 assert.doesNotMatch(personalPatch(env.METAONTOOS_PUBLIC_ORIGIN),/selectedDefault: standard/);
 assert.doesNotMatch(patch,/preset-my-agent/);
});
try{
 const require=createRequire(new URL('../.local/package.json',import.meta.url)),boot=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot')).href),bundles=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-official-bundles')).href);
 official={...boot,PROFILE_TEMPLATES:bundles.PROFILE_TEMPLATES,yaml:require('js-yaml'),require,installAnchor:require.resolve('@deepseek-ai/dsh/package.json')};
}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}
test('native child receives only own HOME/cwd and narrowly allowlisted environment',()=>{
 const env=personalEnvironment({METAONTOOS_ACCOUNT_ID:'account-a',METAONTOOS_WORKSPACE_ID:'workspace-a',METAONTOOS_OWNER_KEY:'owner-key-a',METAONTOOS_BROKER_ORIGIN:'http://broker:3210/private',METAONTOOS_BROKER_CAPABILITY:'own',METAONTOOS_PUBLIC_ORIGIN:'http://127.0.0.1:3103',OPENAI_API_KEY:'host',HOME:'/admin',NODE_OPTIONS:'--inspect',HTTPS_PROXY:'http://secret'});
 assert.equal(env.HOME,'/home/dsh');assert.equal(env.DSH_HOME,'/home/dsh/.dsh');assert.equal(env.OPENAI_API_KEY,undefined);assert.equal(env.NODE_OPTIONS,undefined);assert.equal(env.HTTPS_PROXY,undefined);
 assert.equal(selectBindAddress({lo:[{family:'IPv4',internal:true,address:'127.0.0.1'}],eth0:[{family:'IPv4',internal:false,address:'172.20.0.2'}]}),'172.20.0.2');
 assert.throws(()=>selectBindAddress({lo:[{family:'IPv4',internal:true,address:'127.0.0.1'}]}),/bridge/);
});
test('workspace owner marker is created once and rejects a different account or owner',async t=>{
 const root=await mkdtemp(join(tmpdir(),'personal-owner-marker-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const env={METAONTOOS_ACCOUNT_ID:'account-a',METAONTOOS_WORKSPACE_ID:'workspace-a',METAONTOOS_OWNER_KEY:'owner-key-a'};
 await ensureWorkspaceMarker(env,{root});
 const marker=JSON.parse(await readFile(join(root,'.metaontoos','owner.json'),'utf8'));
 assert.equal(marker.accountId,'account-a');assert.equal(marker.personalWorkspacePath,'/workspace/deepseek-harness/default-workspace');
 await assert.rejects(ensureWorkspaceMarker({...env,METAONTOOS_ACCOUNT_ID:'account-b'},{root}),/ownership mismatch/i);
 assert.equal(JSON.parse(await readFile(join(root,'.metaontoos','owner.json'),'utf8')).accountId,'account-a');
});
test('composition keeps exact official Models loaders and replaces credentials without enabling unsafe tools',()=>{
 const patch=personalPatch('http://127.0.0.1:3103');
 for(const id of ['credentials','llm-deepseek-account','deepseek-account'])assert.match(patch,new RegExp(`id: ${id}\\n  disabled: true`));
 assert.match(patch,/personal-credentials/);assert.match(patch,/credentialOnboarding: false/);assert.doesNotMatch(patch,/id: llm-pi-ai-/);assert.doesNotMatch(patch,/danger-full-access/);
});

test('personal launch overlay permits official default model saves and preserves them across cold profile loads',{skip:!official},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-native-default-')),home=join(directory,'home'),profile=join(home,'profiles','web'),bundle=join(profile,'node_modules','fixture-personal-base');let root;
 t.after(async()=>{await root?.fiber.dispose();assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});});
 await mkdir(bundle,{recursive:true});
 await writeFile(join(profile,'package.json'),JSON.stringify({name:'personal-default-acceptance',private:true,dsh:{profile:{bundles:['fixture-personal-base']}}}));
 await writeFile(join(bundle,'package.json'),JSON.stringify({name:'fixture-personal-base',version:'1.0.0',dsh:{bundle:{patch:'./base.yml'}}}));
 await writeFile(join(bundle,'base.yml'),JSON.stringify([{insert:[{id:'config-editor',name:pathToFileURL(official.require.resolve('@deepseek-ai/dsh-config-editor')).href},{id:'agent-default-model',name:pathToFileURL(official.require.resolve('@deepseek-ai/dsh-agent-default-model')).href,config:{provider:'deepseek-official',model:'shipped-default'}}]}]));
 const patchPath=join(profile,'cordis.patch.yml'),configPath=join(profile,'cordis.yml');await writeFile(patchPath,'[]\n');await writeFile(configPath,'[]\n');
 // These are the launcher's real CLI overlays; unrelated inserted container-only plugins are outside this focused runtime.
 // 0.2.3 readProfilePatches takes overlayPaths (files parsed with !!js support), not pre-parsed overlay rows.
 const overlayPath=join(directory,'personal.overlay.yml');
 await writeFile(overlayPath,official.yaml.dump(official.yaml.load(personalPatch('http://127.0.0.1:3103')).filter(row=>!row.insert))+'\n');
 const context=()=>({name:'web',dir:profile,patchPath,home,installAnchor:official.installAnchor,overlayPaths:[overlayPath]});
 const boot=async()=>{const profileContext=context();return official.boot('personal-default-test',configPath,official.readProfilePatches('dsh',profileContext),ctx=>ctx.provide('profileContext',profileContext));};
 root=await boot();
 for(const selected of [{provider:'recognition-primary',model:'controlled-a-primary'},{provider:'recognition-secondary',model:'controlled-a-secondary'}]){
  await assert.doesNotReject(root.agentDefaultModel.saveSelection(selected),'The personal launcher must allow the official ConfigEditor to persist the user selection');
  assert.deepEqual(root.agentDefaultModel.currentSelection(),selected,'The active native default must follow the official save');
  await root.fiber.dispose();root=await boot();
  assert.deepEqual(root.agentDefaultModel.currentSelection(),selected,'A fresh personal launch must retain the persisted owner default');
 }
});

test('personal launch composition preserves all original presets and official management for an ordinary account',{skip:!official},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-preset-catalog-'));
 t.after(async()=>{assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});});
 await writeFile(join(directory,'package.json'),JSON.stringify({name:'personal-preset-acceptance',private:true,dsh:{profile:{bundles:official.PROFILE_TEMPLATES.web.bundles}}}));
 const profile=official.loadProfileDirectory('personal-preset-test',directory,official.installAnchor);assert.deepEqual(profile.skippedBundles,[]);
 const flatten=rows=>rows.flatMap(row=>[row,...row.group&&Array.isArray(row.config)?flatten(row.config):[]]),rows=flatten(official.composeEntries([...profile.layers.map(layer=>layer.patches),profile.patches,official.yaml.load(personalPatch('http://127.0.0.1:3103'))]));
 const presets=rows.filter(row=>row.name==='@deepseek-ai/dsh-agent-preset'),active=presets.filter(row=>row.disabled!==true).map(row=>row.config.id);
 assert.equal(active.includes('cordis'),true,'The original Creator preset remains available to its owning account');
 for(const id of ['standard','ptc','minimal'])assert.ok(active.includes(id),'Ordinary official '+id+' preset must remain available');
 assert.notEqual(rows.find(row=>row.id==='plugin-manager')?.disabled,true,'Official personal plugin manager remains available with profile context');
 assert.equal(rows.find(row=>row.id==='tool-plugin-manager')?.disabled,true,'The original root plane tool stays disabled; Creator owns its preset tool');
 const registry=rows.find(row=>row.id==='agent-preset-registry');assert.ok(registry.config.default,'Preserve the official default configuration');
});
test('cold ordinary-account registry retains its own Creator and custom defaults across profile loads',{skip:!official},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-demoted-default-')),profile=join(directory,'profiles','web'),bundle=join(profile,'node_modules','fixture-presets');let root;
 t.after(async()=>{await root?.fiber.dispose();await rm(directory,{recursive:true,force:true});});await mkdir(bundle,{recursive:true});
 await writeFile(join(profile,'package.json'),JSON.stringify({name:'preset-demotion-test',private:true,dsh:{profile:{bundles:['fixture-presets']}}}));
 await writeFile(join(bundle,'package.json'),JSON.stringify({name:'fixture-presets',version:'1.0.0',dsh:{bundle:{patch:'./base.yml'}}}));
 const module=name=>pathToFileURL(official.require.resolve('@deepseek-ai/'+name)).href;
 // 0.2.3 agent-preset-registry injects 'agents'; 0.3.0-rc.4 adds a sessionData
 // dependency to the official projection/registry chain. Keep this focused
 // fixture bootable on both runtimes without changing the behavior under test.
 const agentsModule=join(bundle,'agents-fixture.mjs');
 await writeFile(agentsModule,"export function apply(ctx){ctx.provide('agents',{})}\n");
 let sessionData;
 try{sessionData={id:'session-data-persisted',name:module('dsh-session-data-persisted')};}catch{}
 await writeFile(join(bundle,'base.yml'),JSON.stringify([{insert:[{id:'agents-fixture',name:pathToFileURL(agentsModule).href},...(sessionData?[sessionData]:[]),{id:'config-editor',name:module('dsh-config-editor')},{id:'settings',name:module('dsh-settings')},{id:'session-projections',name:module('dsh-session-projection')},{id:'agent-preset-registry',name:module('dsh-agent-preset-registry'),config:{default:'standard'}},...['standard','cordis','custom'].map(id=>({id:'preset-'+id,name:module('dsh-agent-preset'),config:{id,plugins:[]}}))]}]));
 const patchPath=join(profile,'cordis.patch.yml'),configPath=join(profile,'cordis.yml');await writeFile(configPath,'[]\n');await writeFile(patchPath,'[]\n');
 const overlayPath=join(directory,'personal.overlay.yml');
 await writeFile(overlayPath,official.yaml.dump(official.yaml.load(personalPatch('http://127.0.0.1:3103')).filter(row=>!row.insert))+'\n');
 const boot=async()=>{const profileContext={name:'web',dir:profile,patchPath,home:directory,installAnchor:official.installAnchor,overlayPaths:[overlayPath]};return official.boot('personal-preset-test',configPath,official.readProfilePatches('personal-preset-test',profileContext),ctx=>ctx.provide('profileContext',profileContext));};
 for(const selectedDefault of ['cordis','custom']){
  root=await boot();await root.settings.update('agent-preset-registry',{selectedDefault});assert.equal((await root.agentPresets.resolve()).id,selectedDefault);await root.fiber.dispose();root=undefined;
  const saved=await readFile(patchPath,'utf8');root=await boot();assert.equal((await root.agentPresets.resolve()).id,selectedDefault);
  for(const id of ['cordis','custom'])assert.equal((await root.agentPresets.resolve(id)).id,id);
  assert.equal(await readFile(patchPath,'utf8'),saved);await root.fiber.dispose();root=undefined;
  root=await boot();assert.equal((await root.agentPresets.resolve()).id,selectedDefault);await root.fiber.dispose();root=undefined;
 }
});
test('curated image selects browser artifacts only and never copies private or verification files',async()=>{
 for(const path of ['assets/.env','assets/secret.pem','tests/browser.js','orbit/verification/report.json','package.json','README.md','../index.html','assets/../index.html'])assert.equal(approvedPrototypePath(path),false,path);
 for(const path of ['index.html','ai-center.html','assets/ai-center.js','assets/prototype.css','orbit/index.html'])assert.equal(approvedPrototypePath(path),true,path);
 const dockerfile=await readFile(new URL('../personal-runtime/Dockerfile',import.meta.url),'utf8');assert.match(dockerfile,/USER 1000:1000/);assert.doesNotMatch(dockerfile,/COPY \. /);
 assert.match(dockerfile,/^HEALTHCHECK .*connect\(3080,/m,'Personal runtime must expose a container health check');
 assert.match(dockerfile,/npm install --global pnpm@10\.17\.1/,'Creator needs a pinned package manager installed in the image');
});
test('staged client override cannot select backend files or arbitrary host paths',async()=>{
 await assert.rejects(curatePersonalRuntime({clientFile:'../../backend/private-config.json'}),/Client artifact must be an integration-local staged plugin\/client.js/);
});

test('curated runtime code stays readable by the non-root image user under a private release umask',{skip:process.platform==='win32'},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-image-modes-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 // A child owns its umask so concurrent tests and the host's private configuration remain untouched.
 const script=`process.umask(0o077);const {curatePersonalRuntime}=await import(${JSON.stringify(new URL('../scripts/build-personal-runtime.mjs',import.meta.url).href)});const result=await curatePersonalRuntime({contextRoot:process.argv[1]});console.log(JSON.stringify({context:result.context,files:result.files}));`;
 const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',script,join(directory,'contexts')],{windowsHide:true,maxBuffer:4*1024*1024});
 const result=JSON.parse(stdout);
 for(const entry of result.files){
  const path=join(result.context,entry.path),mode=(await stat(path)).mode&0o777;
  assert.equal(mode,0o644,entry.path+' must be readable, not executable or writable, by the non-root image user');
  for(let parent=dirname(path);parent!==result.context;parent=dirname(parent))assert.equal((await stat(parent)).mode&0o777,0o755,'Image directories must remain traversable: '+parent);
 }
 assert.equal((await stat(result.context)).mode&0o077,0,'The host build context itself must stay private');
});
