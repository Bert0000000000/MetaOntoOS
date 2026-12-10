import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createSemanticApiHandler} from '../../../../integrations/dsh-workbench/src/semantic-api-host.mjs';

/**
 * Phase 5 Slice 5: cross-interface consistency for "the platform current model".
 *
 * Three independent consumers must agree on the same kernel revision:
 * - the ontology workbench first screen (`loadActiveKernelModel`, kernel directory + version read);
 * - the data-center semantic catalog selection (`workspaceActiveModel` / `workspaceActiveIndex`);
 * - the official host `/models/active` adapter (private workspace binding + published record).
 *
 * The explicit `workspaceActive` marker is authoritative. Directory/list order must never decide the
 * current model, and an explicit "no workspace model" must fail closed in all three places rather
 * than fall back to another model id's per-model active pointer. Legacy directories that omit the
 * marker keep the previous fallback.
 */

const require=createRequire(import.meta.url);
const integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {loadActiveKernelModel} from './services/ontology-kernel-active.ts';export {workspaceActiveModel,workspaceActiveIndex,declaresWorkspaceActive} from './services/semantic-model-selection.ts';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false});
const compiled={exports:{}};
compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {loadActiveKernelModel,workspaceActiveModel,workspaceActiveIndex,declaresWorkspaceActive}=compiled.exports;

const workspaceDigest='c'.repeat(64),otherDigest='b'.repeat(64);
const workspaceDefinition={modelId:'workspace',version:'22',objectTypes:[{id:'device',name:'设备',properties:[]}],relationTypes:[]};
const workspaceRecord={definition:workspaceDefinition,revision:23,status:'published',digest:workspaceDigest};
const otherDefinition={modelId:'other',version:'9',objectTypes:[{id:'external',name:'外部',properties:[]}],relationTypes:[]};
const otherRecord={definition:otherDefinition,revision:7,status:'published',digest:otherDigest};
const workspaceEntry={modelId:'workspace',version:'22',digest:workspaceDigest,revision:23,status:'published',active:true,activeInModel:true,workspaceActive:true};
const otherEntry={modelId:'other',version:'9',digest:otherDigest,revision:7,status:'published',active:true,activeInModel:true,workspaceActive:false};
const directory=items=>({engine:'neo4j',dataRevision:'11',authorizationRevision:'3',items,pagination:{page:1,pageSize:50,total:items.length,totalPages:1}});
const catalogModels=items=>items.map(item=>({model:{modelId:item.modelId,version:item.version,digest:item.digest},active:item.active,...(item.activeInModel===undefined?{}:{activeInModel:item.activeInModel}),...(item.workspaceActive===undefined?{}:{workspaceActive:item.workspaceActive}),objectTypes:[],relationTypes:[]}));
const expectedWorkspace={modelId:'workspace',version:'22',revision:23,digest:workspaceDigest};

const kernelFor=items=>({
  models:async()=>directory(items),
  model:async(modelId,version)=>{
    if(modelId==='workspace'&&version==='22')return structuredClone(workspaceRecord);
    if(modelId==='other'&&version==='9')return structuredClone(otherRecord);
    return null;
  },
});

async function listen(t,handler){
  const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return `http://127.0.0.1:${server.address().port}`;
}

async function hostFixture(t,items){
  const seen=[];
  const upstream=await listen(t,(req,res)=>{
    seen.push(req.url);
    // ADR 0024: the host reads the kernel's exact active pointer instead of composing the directory.
    // The fixture keeps the workspace-marker semantics for the three historical directory cases.
    const declared=items.some(item=>typeof item.workspaceActive==='boolean');
    const marked=items.find(item=>item.workspaceActive===true);
    const value=req.url==='/api/ontology/kernel/models/active'
      ?(declared?(marked?workspaceRecord:null):workspaceRecord)
      :null;
    res.writeHead(value===null?404:200,{'Content-Type':'application/json'});
    res.end(value===null?'{"message":"unexpected"}':JSON.stringify(value));
  });
  let origin;
  const host=await listen(t,createSemanticApiHandler({
    config:{origin:upstream,token:'private-host',authMode:'account',workspaceId:'workspace'},
    authorize:()=>undefined,origin:()=>origin,
  }));
  origin=host;
  const read=async()=>{
    const response=await fetch(host+'/metaontoos-platform/ontology-kernel-api/models/active',{headers:{Cookie:'metaontoos_session=current'}});
    return {status:response.status,body:response.status===200?await response.json():null};
  };
  return {read,seen};
}

test('misleading directory order: workbench first screen, catalog selection and host adapter pick the same workspaceActive revision',async t=>{
  // Another model id's active entry is listed first; the bound workspace model is second and marked.
  const items=[otherEntry,workspaceEntry];
  const firstScreen=await loadActiveKernelModel(kernelFor(items));
  assert.deepEqual({modelId:firstScreen.modelId,version:firstScreen.version,revision:firstScreen.revision,digest:firstScreen.digest},expectedWorkspace);
  assert.equal(firstScreen.model.working.objects[0].id,'device','the selected definition is the kernel bound model, not the first active entry');

  const models=catalogModels(items);
  assert.equal(declaresWorkspaceActive(models),true);
  assert.deepEqual(workspaceActiveModel(models).model,{modelId:'workspace',version:'22',digest:workspaceDigest});
  assert.equal(workspaceActiveIndex(models),1,'index selection follows the marker, not list order');

  const host=await hostFixture(t,items);
 const active=await host.read();
 assert.equal(active.status,200);
 assert.deepEqual({modelId:active.body.definition.modelId,version:active.body.definition.version,revision:active.body.revision,digest:active.body.digest},expectedWorkspace);
 assert.deepEqual(host.seen,['/api/ontology/kernel/models/active']);
});

test('a declared but false marker fails closed in all three consumers instead of selecting another active model',async t=>{
  const items=[{...otherEntry,workspaceActive:false},{...workspaceEntry,workspaceActive:false}];
  await assert.rejects(loadActiveKernelModel(kernelFor(items)),/尚无已发布并激活的模型/);

  const models=catalogModels(items);
  assert.equal(declaresWorkspaceActive(models),true);
  assert.equal(workspaceActiveModel(models),undefined);
  assert.equal(workspaceActiveIndex(models),-1);

  const host=await hostFixture(t,items);
 const active=await host.read();
 assert.equal(active.status,404,'the host must not guess a workspace model from the directory');
 assert.deepEqual(host.seen,['/api/ontology/kernel/models/active'],'the exact pointer is refused without a second guess');
});

test('legacy directories without the marker keep the previous fallback in all three consumers',async t=>{
  const legacyWorkspace={modelId:'workspace',version:'22',digest:workspaceDigest,revision:23,status:'published',active:true};
  const legacyOther={modelId:'other',version:'9',digest:otherDigest,revision:7,status:'published',active:true};
  // The workspace model is listed first so the legacy `find(active)` fallback resolves it.
  const items=[legacyWorkspace,legacyOther];
  const firstScreen=await loadActiveKernelModel(kernelFor(items));
  assert.deepEqual({modelId:firstScreen.modelId,version:firstScreen.version,revision:firstScreen.revision,digest:firstScreen.digest},expectedWorkspace);

  const models=catalogModels(items);
  assert.equal(declaresWorkspaceActive(models),false);
  assert.deepEqual(workspaceActiveModel(models).model,{modelId:'workspace',version:'22',digest:workspaceDigest});

  const host=await hostFixture(t,items);
  const active=await host.read();
  assert.equal(active.status,200);
  assert.equal(active.body.definition.modelId,'workspace');
  assert.equal(active.body.revision,23);
});
