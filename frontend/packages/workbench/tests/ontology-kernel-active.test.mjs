import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';

// Phase 4 Task 28: the data-center/application screens read the kernel active model; the shared
// helper must be explicit about missing kernels/active models and must never fall back to a legacy
// snapshot read (it has no legacy loader at all).
const require = createRequire(import.meta.url);
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const bundle = integrationRequire('esbuild').buildSync({stdin:{contents:"export {loadActiveKernelModel,activeKernelModelMessage} from './services/ontology-kernel-active.ts';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled = {exports:{}};
compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?React:require(name),compiled,compiled.exports);
const {loadActiveKernelModel,activeKernelModelMessage} = compiled.exports;

const definition = {modelId:'supply',version:'1',objectTypes:[{id:'equipment',name:'Equipment',properties:[]}],relationTypes:[]};
const record = {definition,revision:4,status:'published',digest:'a'.repeat(64)};
const directory = {engine:'neo4j',dataRevision:'1',authorizationRevision:'1',items:[{modelId:'supply',version:'1',digest:record.digest,revision:4,status:'published',active:true}],pagination:{page:1,pageSize:20,total:1,totalPages:1}};

test('the active kernel model is restored with its model identity and revision',async()=>{
  const calls=[];const kernel={models:async(query,signal)=>{calls.push(['models',query]);return directory;},model:async(modelId,version,revision,signal)=>{calls.push(['model',modelId,version,revision]);return record;}};
  const active=await loadActiveKernelModel(kernel);
  assert.equal(active.modelId,'supply');assert.equal(active.version,'1');assert.equal(active.revision,4);assert.equal(active.digest,record.digest);
  assert.equal(active.model.working.objects.length,1,'typed core is synthesized into the workbench model');
  assert.equal(active.model.working.objects[0].id,'equipment');
  assert.equal(active.snapshot.revision,4);assert.equal(active.snapshot.model,active.model);
  assert.deepEqual(calls,[['models',{}],['model','supply','1',undefined]]);
});

test('missing active model, unreadable directory and invalid definitions fail with explicit Chinese messages',async()=>{
  const noActive={models:async()=>({...directory,items:[{...directory.items[0],active:false}]}),model:async()=>record};
  await assert.rejects(loadActiveKernelModel(noActive),/尚无已发布并激活的模型/);
  const unreadable={models:async()=>{throw Error('offline');},model:async()=>record};
  await assert.rejects(loadActiveKernelModel(unreadable),/无法读取本体内核模型目录/);
  const missing={models:async()=>directory,model:async()=>null};
  await assert.rejects(loadActiveKernelModel(missing),/当前版本不可用/);
});

test('the explicit workspace marker wins over another per-model active entry',async()=>{
 const other={...directory.items[0],modelId:'other',version:'9',active:true,workspaceActive:false};
 const workspace={...directory.items[0],workspaceActive:true};
 const calls=[];
 const kernel={
  models:async()=>({...directory,items:[other,workspace]}),
  model:async(modelId,version)=>{calls.push([modelId,version]);return {...record,definition:{...definition,modelId,version}};},
 };
 const active=await loadActiveKernelModel(kernel);
 assert.equal(active.modelId,'supply');
 assert.equal(active.version,'1');
 assert.deepEqual(calls,[['supply','1']]);
});
test('a directory that declares the marker but has none active fails instead of picking another model',async()=>{
 const kernel={models:async()=>({...directory,items:[{...directory.items[0],modelId:'other',active:true,workspaceActive:false}]}),model:async()=>record};
 await assert.rejects(loadActiveKernelModel(kernel),/尚无已发布并激活的模型/);
});

test('there is no legacy fallback path in the helper contract',async()=>{
  // The helper only accepts the kernel read surface. A failing kernel must throw, never resolve to a
  // legacy snapshot; the error message helper keeps the explicit Chinese text for the UI.
  const failing={models:async()=>{throw Object.assign(Error('内核不可用'),{code:'KERNEL_MODEL_UNAVAILABLE'});}};
  await assert.rejects(loadActiveKernelModel(failing),error=>{
    assert.equal(activeKernelModelMessage(error),'无法读取本体内核模型目录，请稍后重试。');
    return true;
  });
});
