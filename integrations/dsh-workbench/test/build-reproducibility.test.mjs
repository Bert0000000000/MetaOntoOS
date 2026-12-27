import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {capturePrototypeSnapshot,verifyActiveSnapshot} from '../src/snapshot.mjs';

const integration=fileURLToPath(new URL('../',import.meta.url));
const run=promisify(execFile);
// Explicit approved first-party runtime inputs; prototype bytes have a separate contract.
const runtimeInputs=['package.json','package-lock.json','personal-runtime/Dockerfile','personal-runtime/package.json','personal-runtime/entrypoint.mjs','personal-runtime/host.mjs','personal-runtime/credentials.mjs','personal-runtime/profile-migration.mjs','src/static.mjs',...['recognition-host.mjs','recognition-native.mjs','recognition-inference.mjs','recognition-sources.mjs','recognition-revocation.mjs','recognition-body.mjs','ontology-api-host.mjs','account-auth-host.mjs','bootstrap-grant.mjs','dsh-runtime-host.mjs','dsh-runtime-config.mjs','dsh-runtime-patch.mjs','account-webserver-patch.mjs','personal-runtime-key-policy.mjs','metaontoos-agent-preset.mjs','metaontoos-chart-host.mjs','brand-host.mjs'].map(file=>'src/'+file),...['recognition-policy.json','metaontoos-agent.json','agent-chart.mjs','agent-path.mjs'].map(file=>'../../frontend/packages/workbench/src/contracts/'+file),'host/tool-inventory.mjs','host/employee-team/adapter.mjs','host/employee-team/config-client.mjs','host/feature-policy/index.mjs','host/feature-policy/package.json','skills/ontology-recognition/SKILL.md'];
runtimeInputs.push('src/recognition-binding-state.mjs');
runtimeInputs.push('src/context-root.mjs');
runtimeInputs.push('src/connection-compat.mjs');
runtimeInputs.push(...['metaontoos-object-query-host.mjs','metaontoos-application-host.mjs','application-navigation.mjs','workbench-deep-link.mjs'].map(file=>'src/'+file),...['object-query.mjs','application.mjs','application-response.mjs','application-link.mjs'].map(file=>'../../frontend/packages/workbench/src/contracts/'+file));
async function fixture(base,name,newline){
 const repo=resolve(base,name),root=resolve(repo,'integrations/dsh-workbench');
 const put=async(path,contents)=>{const target=resolve(root,path);await mkdir(dirname(target),{recursive:true});await writeFile(target,contents);};
 for(const path of ['scripts/build.mjs','scripts/build-personal-runtime.mjs','src/snapshot.mjs',...runtimeInputs]){
  const contents=await readFile(resolve(integration,path),'utf8');
  await put(path,contents.replace(/\r?\n/g,newline));
 }
 // Use the real installed esbuild, without copying or mutating its dependency tree.
 await put('.local/node_modules/esbuild/package.json','{"type":"module"}');
 await put('.local/node_modules/esbuild/lib/main.js',`export {build} from ${JSON.stringify(pathToFileURL(resolve(integration,'.local/node_modules/esbuild/lib/main.js')).href)};`);
 await put('src/navigation.mjs','export const centers=[]; export const prototypeUrl=()=>"";');
 await put('src/client.tsx',"import html from '../../../docs/prototypes/orbit/index.html?source';\nimport script from '../../../docs/prototypes/orbit/orbit.js?source';\nimport css from './style.css';\nexport default {html,script,css};\n".replace(/\n/g,newline));
 await put('src/style.css','body {\n  color: red;\n}\n'.replace(/\n/g,newline));
 await put('../../docs/prototypes/orbit/index.html','<main>\n  fixture\n</main>\n'.replace(/\n/g,newline));
 await put('../../docs/prototypes/orbit/orbit.js','window.fixture = true;\n'.replace(/\n/g,newline));
 // Deliberately CRLF: curation must retain exact approved snapshot bytes even in the LF checkout.
 await put('../../snapshot-input/index.html','<main>\r\nexact snapshot bytes\r\n</main>\r\n');
 await put('../../snapshot-input/assets/module-catalog.js','window.ModuleCatalog = [];\r\n');
 const snapshot=await capturePrototypeSnapshot({sourceRoot:resolve(repo,'snapshot-input'),localRoot:resolve(root,'.local')});
 return {repo,root,snapshot,put};
}
async function built(f,cwd){
 await run(process.execPath,[resolve(f.root,'scripts/build.mjs'),'--platform','--client-only'],{cwd,windowsHide:true});
 return readFile(resolve(f.root,'.local/platform/plugin/client.js'));
}
test('real client build is byte-identical from repository and integration working directories',async t=>{
 const base=await mkdtemp(resolve(tmpdir(),'dsh-build-cwd-'));t.after(()=>rm(base,{recursive:true,force:true}));
 const f=await fixture(base,'checkout','\n');
 assert.deepEqual(await built(f,f.repo),await built(f,f.root));
});
test('real embedded text build is portable across checkout roots and LF/CRLF with unchanged values',async t=>{
 const base=await mkdtemp(resolve(tmpdir(),'dsh-build-eol-'));t.after(()=>rm(base,{recursive:true,force:true}));
 const lf=await fixture(base,'lf-checkout','\n'),crlf=await fixture(base,'crlf-checkout','\r\n');
 const a=await built(lf,lf.root),b=await built(crlf,crlf.root);
 assert.deepEqual(a,b);
 assert.doesNotMatch(a.toString(),/metaontoos-source:[A-Za-z]:/);
 let result;runInNewContext(a.toString(),{window:{__ModuleLoader__:{load:({factory})=>{result=factory(()=>{}).default;}}}});
 assert.equal(result.html,'<main>\n  fixture\n</main>\n');assert.equal(result.script,'window.fixture = true;\n');assert.equal(result.css,'body {\n  color: red;\n}\n');
});
test('runtime assembly is EOL-equivalent for approved source inputs and preserves exact prototype bytes',async t=>{
 const base=await mkdtemp(resolve(tmpdir(),'dsh-curation-eol-'));t.after(()=>rm(base,{recursive:true,force:true}));
 const lf=await fixture(base,'lf','\n'),crlf=await fixture(base,'crlf','\r\n');
 const results=[];
 for(const f of [lf,crlf]){
  await f.put('.local/platform/plugin/client.js','window.fixture = true;\n');
  const {curatePersonalRuntime}=await import(pathToFileURL(resolve(f.root,'scripts/build-personal-runtime.mjs')));
  const curated=await curatePersonalRuntime({contextRoot:resolve(base,'contexts'),clientFile:'.local/platform/plugin/client.js'});results.push(curated);
   assert.ok(curated.files.some(file=>file.path==='runtime/integrations/dsh-workbench/src/context-root.mjs'),'the runtime must package the Cordis root context resolver used by the host plugin');
   assert.ok(curated.files.some(file=>file.path==='runtime/integrations/dsh-workbench/host/tool-inventory.mjs'),'the runtime must package the tool inventory used by the rc4 host integration');
   assert.ok(curated.files.some(file=>file.path==='runtime/host/tool-inventory.mjs'),'the runtime must package the tool inventory for the bundled host');
  assert.ok(curated.files.some(file=>file.path==='runtime/integrations/dsh-workbench/src/connection-compat.mjs'),'the runtime must package the dsh 0.2.3 connection admission shim used by the host plugin');
  assert.ok(curated.files.some(file=>file.path==='runtime/integrations/dsh-workbench/src/workbench-deep-link.mjs'),'the runtime must package the canonical deep-link helper used by account return cookies');
  assert.ok(curated.files.some(file=>file.path==='runtime/frontend/packages/workbench/src/contracts/application-link.mjs'),'the runtime must package the application-link contract imported by the deep-link helper');
  assert.ok(curated.files.some(file=>file.path==='runtime/profile-migration.mjs'),'the runtime must package the saved-profile compatibility migration');
  assert.ok(curated.files.some(file=>file.path==='runtime/integrations/dsh-workbench/src/recognition-binding-state.mjs'),'the runtime must package the binding host diagnostic dependency');
  assert.equal((await readFile(resolve(curated.context,'runtime/prototype/index.html'),'utf8')),'<main>\r\nexact snapshot bytes\r\n</main>\r\n');
  const verified=await verifyActiveSnapshot({localRoot:resolve(f.root,'.local'),expectedDigest:f.snapshot.digest});
  assert.deepEqual(verified.manifest.files,f.snapshot.manifest.files);
  assert.deepEqual(JSON.parse(await readFile(resolve(curated.context,'runtime/prototype-manifest.json'),'utf8')).files,f.snapshot.manifest.files);
  assert.match(await readFile(resolve(curated.context,'package.json'),'utf8'),/\r\n/);
 }
 assert.equal(results[0].digest,results[1].digest);assert.deepEqual(results[0].files,results[1].files);
});
