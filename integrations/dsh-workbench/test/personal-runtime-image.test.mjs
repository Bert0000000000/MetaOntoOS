import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {personalEnvironment,personalPatch,selectBindAddress} from '../personal-runtime/entrypoint.mjs';
import {approvedPrototypePath,curatePersonalRuntime} from '../scripts/build-personal-runtime.mjs';

let official;
test('trusted runtime mode restores complete official administration and rejects malformed environment',()=>{
 const env={METAONTOOS_BROKER_ORIGIN:'http://broker/private',METAONTOOS_BROKER_CAPABILITY:'own',METAONTOOS_PUBLIC_ORIGIN:'http://localhost:3103',METAONTOOS_DSH_ADMINISTRATION:'1'};
 assert.equal(personalEnvironment(env).METAONTOOS_DSH_ADMINISTRATION,'1');
 for(const value of ['true','false','2','',1,null])assert.throws(()=>personalEnvironment({...env,METAONTOOS_DSH_ADMINISTRATION:value}));
 const patch=personalPatch(env.METAONTOOS_PUBLIC_ORIGIN,{administration:true});
 for(const id of ['plugin-manager','tool-plugin-manager','ui-plugin-manager','ui-settings-plugin-inventory','ui-settings-plugins','plugin-inventory','cordis-host-runner','cordis-client-runner','ui-cordis','cordis-inspect-providers','preset-cordis','ui-agent-preset'])assert.doesNotMatch(patch,new RegExp(`id: ${id}\\n  disabled: true`),id);
 for(const id of ['credentials','open-in-app','ui-open-in-app','account-controller'])assert.match(patch,new RegExp(`id: ${id}\\n  disabled: true`),id);
 assert.match(personalPatch(env.METAONTOOS_PUBLIC_ORIGIN),/selectedDefault: standard/);
 assert.match(personalPatch(env.METAONTOOS_PUBLIC_ORIGIN,{presetEntries:[{id:'preset-my-agent',name:'@deepseek-ai/dsh-agent-preset',config:{id:'my-agent',plugins:[]}}]}),/id: "preset-my-agent"\n  disabled: true/);
});
try{
 const require=createRequire(new URL('../.local/package.json',import.meta.url)),boot=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot')).href);
 official={...boot,yaml:require('js-yaml'),require,installAnchor:require.resolve('@deepseek-ai/dsh/package.json')};
}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}
test('native child receives only own HOME/cwd and narrowly allowlisted environment',()=>{
 const env=personalEnvironment({METAONTOOS_BROKER_ORIGIN:'http://broker:3210/private',METAONTOOS_BROKER_CAPABILITY:'own',METAONTOOS_PUBLIC_ORIGIN:'http://127.0.0.1:3103',OPENAI_API_KEY:'host',HOME:'/admin',NODE_OPTIONS:'--inspect',HTTPS_PROXY:'http://secret'});
 assert.equal(env.HOME,'/home/dsh');assert.equal(env.DSH_HOME,'/home/dsh/.dsh');assert.equal(env.OPENAI_API_KEY,undefined);assert.equal(env.NODE_OPTIONS,undefined);assert.equal(env.HTTPS_PROXY,undefined);
 assert.equal(selectBindAddress({lo:[{family:'IPv4',internal:true,address:'127.0.0.1'}],eth0:[{family:'IPv4',internal:false,address:'172.20.0.2'}]}),'172.20.0.2');
 assert.throws(()=>selectBindAddress({lo:[{family:'IPv4',internal:true,address:'127.0.0.1'}]}),/bridge/);
});
test('composition keeps exact official Models loaders and replaces credentials without enabling unsafe tools',()=>{
 const patch=personalPatch('http://127.0.0.1:3103');
 for(const id of ['credentials','llm-deepseek-account','deepseek-account','plugin-manager','tool-plugin-manager','ui-plugin-manager','ui-settings-plugin-inventory','cordis-client-runner','ui-agent-preset'])assert.match(patch,new RegExp(`id: ${id}\\n  disabled: true`));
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
 const context=()=>({name:'web',dir:profile,patchPath,home,installAnchor:official.installAnchor,overlays:official.yaml.load(personalPatch('http://127.0.0.1:3103')).filter(row=>!row.insert)});
 const boot=async()=>{const profileContext=context();return official.boot('personal-default-test',configPath,official.readProfilePatches('dsh',profileContext),ctx=>ctx.provide('profileContext',profileContext));};
 root=await boot();
 for(const selected of [{provider:'recognition-primary',model:'controlled-a-primary'},{provider:'recognition-secondary',model:'controlled-a-secondary'}]){
  await assert.doesNotReject(root.agentDefaultModel.saveSelection(selected),'The personal launcher must allow the official ConfigEditor to persist the user selection');
  assert.deepEqual(root.agentDefaultModel.currentSelection(),selected,'The active native default must follow the official save');
  await root.fiber.dispose();root=await boot();
  assert.deepEqual(root.agentDefaultModel.currentSelection(),selected,'A fresh personal launch must retain the persisted owner default');
 }
});

test('personal launch composition keeps the management preset inactive while ordinary official presets remain available',{skip:!official},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-preset-catalog-'));
 t.after(async()=>{assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});});
 await writeFile(join(directory,'package.json'),JSON.stringify({name:'personal-preset-acceptance',private:true,dsh:{profile:{bundles:official.PROFILE_TEMPLATES.web.bundles}}}));
 const profile=official.loadProfileDirectory('personal-preset-test',directory,official.installAnchor);assert.deepEqual(profile.skippedBundles,[]);
 const flatten=rows=>rows.flatMap(row=>[row,...row.group&&Array.isArray(row.config)?flatten(row.config):[]]),rows=flatten(official.composeEntries([...profile.layers.map(layer=>layer.patches),profile.patches,official.yaml.load(personalPatch('http://127.0.0.1:3103'))]));
 const presets=rows.filter(row=>row.name==='@deepseek-ai/dsh-agent-preset'),active=presets.filter(row=>row.disabled!==true).map(row=>row.config.id);
 assert.equal(active.includes('cordis'),false,'A preset requiring disabled management services must not be offered to personal sessions');
 for(const id of ['standard','ptc','minimal'])assert.ok(active.includes(id),'Ordinary official '+id+' preset must remain available');
 for(const id of ['plugin-manager','tool-plugin-manager'])assert.equal(rows.find(row=>row.id===id)?.disabled,true,'Management services must remain disabled');
 const registry=rows.find(row=>row.id==='agent-preset-registry');assert.equal(registry.config.default,'standard','Overlay config replaces the complete official schema and must retain its required default');
});
test('cold member registry ignores saved Creator default while retaining administrator data',{skip:!official},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-demoted-default-')),profile=join(directory,'profiles','web'),bundle=join(profile,'node_modules','fixture-presets');let root;
 t.after(async()=>{await root?.fiber.dispose();await rm(directory,{recursive:true,force:true});});await mkdir(bundle,{recursive:true});
 await writeFile(join(profile,'package.json'),JSON.stringify({name:'preset-demotion-test',private:true,dsh:{profile:{bundles:['fixture-presets']}}}));
 await writeFile(join(bundle,'package.json'),JSON.stringify({name:'fixture-presets',version:'1.0.0',dsh:{bundle:{patch:'./base.yml'}}}));
 const module=name=>pathToFileURL(official.require.resolve('@deepseek-ai/'+name)).href;
 await writeFile(join(bundle,'base.yml'),JSON.stringify([{insert:[{id:'config-editor',name:module('dsh-config-editor')},{id:'settings',name:module('dsh-settings')},{id:'session-projections',name:module('dsh-session-projection')},{id:'agent-preset-registry',name:module('dsh-agent-preset-registry'),config:{default:'standard'}},...['standard','cordis','custom'].map(id=>({id:'preset-'+id,name:module('dsh-agent-preset'),config:{id,plugins:[]}}))]}]));
 const patchPath=join(profile,'cordis.patch.yml'),configPath=join(profile,'cordis.yml');await writeFile(configPath,'[]\n');await writeFile(patchPath,'[]\n');
 const boot=async administration=>{const profileContext={name:'web',dir:profile,patchPath,home:directory,installAnchor:official.installAnchor,overlays:[]};const presetEntries=official.composeEntries([official.readProfilePatches('preset-demotion-test',profileContext)]);profileContext.overlays=official.yaml.load(personalPatch('http://127.0.0.1:3103',{administration,presetEntries})).filter(row=>!row.insert);return official.boot('preset-demotion-test',configPath,official.readProfilePatches('preset-demotion-test',profileContext),ctx=>ctx.provide('profileContext',profileContext));};
 for(const selectedDefault of ['cordis','custom']){
  root=await boot(true);await root.settings.update('agent-preset-registry',{selectedDefault});assert.equal((await root.agentPresets.resolve()).id,selectedDefault);await root.fiber.dispose();root=undefined;
  const saved=await readFile(patchPath,'utf8');root=await boot(false);assert.equal((await root.agentPresets.resolve()).id,'standard');
  for(const id of ['cordis','custom']){await assert.rejects(root.agentPresets.resolve(id),/Unknown agent preset/);await assert.rejects(root.agentPresets.acquireScope(id),/Unknown agent preset/);}
  assert.equal(await readFile(patchPath,'utf8'),saved);await root.fiber.dispose();root=undefined;
  root=await boot(true);assert.equal((await root.agentPresets.resolve()).id,selectedDefault);await root.fiber.dispose();root=undefined;
 }
});
test('curated image selects browser artifacts only and never copies private or verification files',async()=>{
 for(const path of ['assets/.env','assets/secret.pem','tests/browser.js','orbit/verification/report.json','package.json','README.md','../index.html','assets/../index.html'])assert.equal(approvedPrototypePath(path),false,path);
 for(const path of ['index.html','ai-center.html','assets/ai-center.js','assets/prototype.css','orbit/index.html'])assert.equal(approvedPrototypePath(path),true,path);
 const dockerfile=await readFile(new URL('../personal-runtime/Dockerfile',import.meta.url),'utf8');assert.match(dockerfile,/USER 1000:1000/);assert.doesNotMatch(dockerfile,/COPY \. /);
 assert.match(dockerfile,/npm install --global pnpm@10\.17\.1/,'Creator needs a pinned package manager installed in the image');
});
test('staged client override cannot select backend files or arbitrary host paths',async()=>{
 await assert.rejects(curatePersonalRuntime({clientFile:'../../backend/private-config.json'}),/Client artifact must be an integration-local staged plugin\/client.js/);
});
