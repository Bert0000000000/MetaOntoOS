import test from 'node:test';
import assert from 'node:assert/strict';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {formalObjectReleases,objectDraftSnapshot,objectPublicationState} from '../src/services/object-publication.ts';
import {workbenchModelFromDefinition} from '../src/services/ontology-workbench-projection.ts';

const definition={
  modelId:'供应模型',version:'2',
  objectTypes:[{id:'产品',name:'产品',properties:[]}],relationTypes:[],
  sections:{source:{schemaVersion:2,working:{objects:[{id:'产品',key:'product',name:'产品',properties:[]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]}},
};
const record=async(revision,status,def)=>({definition:structuredClone(def),revision,status,digest:await canonicalModelDigest(def)});
const directory={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}};

test('object release command binds the active snapshot revision and a single-object envelope',async()=>{
  const draft=await record(2,'draft',definition),active=await record(3,'published',{...definition,version:'3'});
  let captured;
  const service={
    models:async()=>directory,
    model:async()=>draft,
    activeModel:async()=>active,
    checkModel:async()=>({model:{modelId:'供应模型',version:'2',digest:draft.digest},revision:2,status:'draft',valid:true,issues:[]}),
    command:async command=>{captured=command;return{state:'rejected',operationId:command.operationId,code:'OBJECT_SCOPE_VIOLATION'};},
    operation:async()=>null,
  };
  const session=new ModelWorkspaceSession(service);
  await session.open({modelId:'供应模型',version:'2'});
  const ok=await session.publishObjectRelease('产品','1.3','新增规格');
  assert.equal(ok,false);
  assert.equal(captured.kind,'publishObjectRelease');
  assert.equal(captured.expectedRevision,3);
  assert.deepEqual(captured.payload.source,{modelId:'供应模型',version:'2',revision:2});
  assert.equal(captured.payload.release.objectId,'产品');
  assert.equal(captured.payload.release.version,'1.3');
  assert.equal(captured.payload.release.publication,'formal');
  assert.equal(captured.payload.release.note,'新增规格');
  assert.equal(captured.payload.release.snapshot.objects[0].id,'产品');
  assert.equal(session.snapshot.pending,undefined);
  assert.match(session.snapshot.error,/OBJECT_SCOPE_VIOLATION|一次只能发布一个对象/);
});

test('a formal object release reads back as published rather than a draft',()=>{
  const model={
    modelId:'供应模型',version:'3',releases:[],
    working:{objects:[{id:'产品',key:'product',name:'产品',properties:[{id:'规格',kind:'string'}]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},
    semantics:{items:[]},sources:[],
  };
  const snapshot=objectDraftSnapshot(model,'产品');
  assert.ok(snapshot);
  model.releases=[{objectId:'产品',objectName:'产品',version:'1.3',publication:'formal',simulated:false,publishedAt:'2026-11-16T00:00:00.000Z',publishedBy:'alice',snapshot}];
  assert.equal(formalObjectReleases(model,'产品').length,1);
  const state=objectPublicationState(model,'产品');
  assert.equal(state.status,'published');
  assert.equal(state.version,'1.3');
  assert.equal(state.hasUnpublishedChanges,false);
  const projected=workbenchModelFromDefinition({modelId:'供应模型',version:'3',objectTypes:[],relationTypes:[],sections:{source:model}});
  assert.equal(projected.releases.length,1);
  assert.equal(objectPublicationState(projected,'产品').status,'published');
});

test('projection tolerates a model without a release log',()=>{
  const source=structuredClone(definition.sections.source);
  delete source.releases;
  const projected=workbenchModelFromDefinition({modelId:'供应模型',version:'2',objectTypes:[],relationTypes:[],sections:{source}});
  assert.deepEqual(projected.releases,[]);
  assert.equal(objectPublicationState(projected,'产品').status,'draft');
});

test('object release rejects a malformed object version before dispatch',async()=>{
  const draft=await record(2,'draft',definition),active=await record(3,'published',{...definition,version:'3'});
  let writes=0;
  const service={
    models:async()=>directory,
    model:async()=>draft,
    activeModel:async()=>active,
    command:async command=>{writes++;return{state:'rejected',operationId:command.operationId,code:'INVALID_COMMAND'};},
  };
  const session=new ModelWorkspaceSession(service);
  await session.open({modelId:'供应模型',version:'2'});
  assert.equal(await session.publishObjectRelease('产品','v1.3'),false);
  assert.equal(writes,0);
  assert.match(session.snapshot.error,/对象版本/);
});
