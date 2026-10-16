import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {compileFunction} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createEmployeeRuntimeDirectory} from '../src/employee-runtime-directory.ts';

const require=createRequire(import.meta.url),runtimeRequire=createRequire(new URL('../.local/package.json',import.meta.url)),frontendRequire=createRequire(new URL('../../../frontend/package.json',import.meta.url));
const {Context,Service}=await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/cordis')).href);
// Read the actual production entry's exported dependency graph, not a test-maintained copy.
const rawSource={name:'raw-source',setup(build){build.onResolve({filter:/\?source$/},args=>({path:resolve(args.resolveDir,args.path.slice(0,-7)),namespace:'raw-source'}));build.onLoad({filter:/.*/,namespace:'raw-source'},async args=>({contents:'export default '+JSON.stringify(await readFile(args.path,'utf8'))+';',loader:'js'}));}};
const bundle=await require('esbuild').build({stdin:{contents:`export {inject} from './src/client.tsx';`,resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react','@deepseek-ai/dsh-client-ui-primitives'],loader:{'.css':'empty'},plugins:[rawSource],define:{__METAONTOOS_PROTOTYPE_FILES__:'[]'}});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='@deepseek-ai/dsh-client-ui-primitives'?{}:name==='react'?frontendRequire(name):runtimeRequire(name),compiled,compiled.exports);
const {inject}=compiled.exports;
// Public Cordis Service tracing is real. This is the same namespace indirection
// used by the official Gateway; only the owner-bound RPC transport is a fixture.
class Remote extends Service{constructor(ctx){super(ctx,'remote');}get session(){return this.ctx['remote.session'];}}
async function context(t){const root=new Context();t.after(()=>root.fiber.dispose());await root.plugin({apply(producer){for(const name of inject)if(name!=='remote'&&name!=='remote.session')producer.provide(name,{});new Remote(producer);}});return root;}

test('actual client Cordis scope can call its current native session catalog through the declared Remote namespace',async t=>{
 const root=await context(t),calls=[];await root.plugin({apply(producer){producer.provide('remote.session',{async modelCatalog(){calls.push('account-a');return {ok:true,value:{default:{provider:'employee-primary',model:'employee-a-primary'},groups:[{id:'employee-primary',name:'Own provider',models:[{id:'employee-a-primary',name:'Own model'}]}],failures:[]}};}});}});
 let scope;await root.plugin({inject,apply(ctx){scope=ctx;}});
 assert.ok(scope.get('remote'));assert.ok(scope.get('remote.session'));
 assert.doesNotThrow(()=>scope.remote.session,'Present native producers must be accessible through the actual client dependency declaration');
 const directory=createEmployeeRuntimeDirectory({catalog:()=>scope.remote.session.modelCatalog(),current:()=>true,openWorkbench(){}});
 assert.deepEqual(await directory.models(),{default:{providerId:'employee-primary',modelId:'employee-a-primary'},groups:[{id:'employee-primary',name:'Own provider',models:[{id:'employee-a-primary',name:'Own model'}]}],unavailableProviders:[]});assert.deepEqual(calls,['account-a']);
});
test('actual client activation waits for native Remote session readiness instead of capturing an unavailable namespace',async t=>{
 const root=await context(t);let activations=0;const fiber=root.plugin({inject,apply(){activations++;}});await new Promise(resolve=>setImmediate(resolve));assert.equal(activations,0,'Client must wait for the native session namespace');
 await root.plugin({apply(producer){producer.provide('remote.session',{modelCatalog:async()=>({ok:true,value:{default:null,groups:[],failures:[]}})});}});await fiber;assert.equal(activations,1);
});
