import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,symlink,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {curatePersonalRuntime} from '../scripts/build-personal-runtime.mjs';

let official;
try{
 const require=createRequire(new URL('../.local/package.json',import.meta.url));
 const [{Context},persistence,{Loader}]=await Promise.all(['@deepseek-ai/cordis','@deepseek-ai/dsh-session-persistence-jsonl','@deepseek-ai/cordis-plugin-loader'].map(name=>import(pathToFileURL(require.resolve(name)).href)));
 official={Context,JsonlSessionPersistence:persistence.default??persistence,Loader};
}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}

async function personalHost(t){
 const directory=await mkdtemp(join(tmpdir(),'personal-host-persistence-')),ctx=new official.Context();let link;
 t.after(async()=>{await ctx.fiber.dispose();if(link)await unlink(link);assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});});
 const staged=await curatePersonalRuntime({contextRoot:join(directory,'image-inputs'),clientFile:process.env.METAONTOOS_PERSONAL_CLIENT_FILE??'.local/platform/plugin/client.js'});
 link=join(staged.context,'runtime','node_modules');await symlink(fileURLToPath(new URL('../.local/node_modules',import.meta.url)),link,'junction');
 const {inject}=await import(pathToFileURL(join(staged.context,'runtime','host.mjs')).href);
 await ctx.plugin(official.Loader);
 await ctx.plugin(official.JsonlSessionPersistence,{root:join(directory,'sessions')});
 // Only unrelated host dependencies are placeholders; producer storage, host declaration and consumer scope are real.
 await ctx.plugin({apply(scope){for(const name of inject)if(!['sessionPersistence','loader'].includes(name))scope.provide(name,{});}});
 let consumer;const fiber=await ctx.plugin({inject,apply(scope){consumer=scope;}});assert.equal(fiber.state,2);
 return {ctx,consumer};
}

test('curated personal host can consume the real durable recognition session service through its declared Cordis scope',{skip:!official},async t=>{
 const {ctx,consumer}=await personalHost(t);
 const writer=await ctx.sessionPersistence.create({version:4,id:'ontology-recognition-personal-host',createdAt:0,isSeeded:false});await writer.flush();await writer.close();
 assert.ok(consumer.get('sessionPersistence'),'The real producer is present in the root');
 assert.ok(consumer.sessionPersistence,'The personal host must declare the service it reads during recognition receipt verification');
 const reader=await consumer.sessionPersistence.open('ontology-recognition-personal-host','read');
 try{assert.deepEqual((await reader.read(0,1000)).events,[]);}finally{await reader.close();}
});

test('curated personal policy adapter can enumerate the official configuration loader through its declared scope',{skip:!official},async t=>{
 const {consumer}=await personalHost(t);
 assert.ok(consumer.get('loader'),'The official loader producer is present');
 assert.doesNotThrow(()=>[...consumer.loader.entries()],'The personal runtime policy adapter must declare the loader it enumerates');
});
