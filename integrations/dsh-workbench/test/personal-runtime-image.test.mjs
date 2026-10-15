import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {personalEnvironment,personalPatch,selectBindAddress} from '../personal-runtime/entrypoint.mjs';
import {approvedPrototypePath,curatePersonalRuntime} from '../scripts/build-personal-runtime.mjs';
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
test('curated image selects browser artifacts only and never copies private or verification files',async()=>{
 for(const path of ['assets/.env','assets/secret.pem','tests/browser.js','orbit/verification/report.json','package.json','README.md','../index.html','assets/../index.html'])assert.equal(approvedPrototypePath(path),false,path);
 for(const path of ['index.html','ai-center.html','assets/ai-center.js','assets/prototype.css','orbit/index.html'])assert.equal(approvedPrototypePath(path),true,path);
 const dockerfile=await readFile(new URL('../personal-runtime/Dockerfile',import.meta.url),'utf8');assert.match(dockerfile,/USER 1000:1000/);assert.doesNotMatch(dockerfile,/COPY \. /);
});
test('staged client override cannot select backend files or arbitrary host paths',async()=>{
 await assert.rejects(curatePersonalRuntime({clientFile:'../../backend/private-config.json'}),/Client artifact must be an integration-local staged plugin\/client.js/);
});
