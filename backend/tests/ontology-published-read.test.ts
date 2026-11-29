import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import type {ModelRecord} from '../src/ontology-kernel/contracts.ts';

/**
 * #94 regression: a published read must resolve the active published model, while the draft head
 * keeps resolving the internal `auto-*` draft. These cases run against a fake kernel directory so
 * they prove the selection order without a database or a graph.
 */
const now='2026-11-30T00:00:00.000Z';
const config=(workspaceId:string)=>Object.freeze({
  databaseUrl:'postgresql://u:p@127.0.0.1:1/none',port:1,apiToken:'token',workspaceId,operatorId:'operator',
  ontologyKernel:{provider:'neo4j' as const,origin:'http://127.0.0.1:1',username:'u',password:'p',namespace:'ns-'+workspaceId},
});
const modelWith=(objectId:string):OntologyModel=>{
  const model=emptyModel();
  (model.working.objects as unknown[]).push({id:objectId,name:objectId,key:objectId,parentId:'',description:'',identifier:objectId,lifecycle:[],semanticRefs:[],properties:[]});
  return model;
};
const recordFor=(workspace:string,version:string,model:OntologyModel,revision:number,status:'draft'|'published'):ModelRecord=>{
  const definition=projectOntologyModel(model,{modelId:workspace,version},{revision,updatedAt:now});
  return {definition,revision,status,digest:canonicalDigest(definition)};
};
const snapshotFor=(revision:number,model:OntologyModel)=>({schemaVersion:1 as const,revision,source:'database' as const,updatedAt:now,model});
const fakeStore=(tx:unknown)=>({transaction:async(_workspace:string,_write:boolean,run:(transaction:unknown)=>Promise<unknown>)=>run(tx)}) as never;
const repository=(workspace:string,tx:unknown)=>{
  const repo=new OntologyRepository(config(workspace) as never);
  (repo as unknown as {kernelStore:unknown}).kernelStore=fakeStore(tx);
  return repo;
};
const objectIds=(model:OntologyModel)=>model.working.objects.map(object=>(object as {id:string}).id);

test('kernelModel published reads the active published model while the head reads the internal draft',async()=>{
  const workspace='ws-published-selection',draft=recordFor(workspace,'auto-3',modelWith('from-draft'),3,'draft'),active=recordFor(workspace,'7',modelWith('from-active'),7,'published');
  const tx={
    getModel:async({version}:{version:string})=>version===draft.definition.version?draft:version===active.definition.version?active:null,
    listModels:async()=>({items:[draft],total:1}),
    getActiveModel:async()=>({modelId:workspace,version:active.definition.version,digest:active.digest}),
    hasModelRevision:async()=>true,
  };
  const repo=repository(workspace,tx);
  try{
    const published=await (repo as unknown as {kernelModel:(revision:number,snapshot:unknown,source?:string)=>Promise<OntologyModel>}).kernelModel(3,snapshotFor(3,emptyModel()),'published');
    assert.deepEqual(objectIds(published),['from-active']);
    const head=await (repo as unknown as {kernelModel:(revision:number,snapshot:unknown,source?:string)=>Promise<OntologyModel>}).kernelModel(3,snapshotFor(3,emptyModel()));
    assert.deepEqual(objectIds(head),['from-draft']);
  }finally{await repo.close();}
});

test('kernelModel published never falls back to the draft head when no active model exists',async()=>{
  const workspace='ws-published-missing',draft=recordFor(workspace,'auto-3',modelWith('from-draft'),3,'draft');
  const tx={
    getModel:async({version}:{version:string})=>version===draft.definition.version?draft:null,
    listModels:async()=>({items:[draft],total:1}),
    getActiveModel:async()=>null,
    hasModelRevision:async()=>true,
  };
  const repo=repository(workspace,tx);
  try{
    await assert.rejects(
      (repo as unknown as {kernelModel:(revision:number,snapshot:unknown,source?:string)=>Promise<OntologyModel>}).kernelModel(4,snapshotFor(3,emptyModel()),'published'),
      (error:unknown)=>(error as {status:number;code:string}).status===404&&(error as {code:string}).code==='MODEL_NOT_ACTIVE');
  }finally{await repo.close();}
});

test('kernelModel published bootstraps only from the snapshot that still is that revision',async()=>{
  const workspace='ws-published-bootstrap',model=modelWith('bootstrap-object');
  const repo=repository(workspace,{
    getModel:async()=>null,
    listModels:async()=>({items:[],total:0}),
    getActiveModel:async()=>null,
    hasModelRevision:async()=>true,
  });
  try{
    const published=await (repo as unknown as {kernelModel:(revision:number,snapshot:unknown,source?:string)=>Promise<OntologyModel>}).kernelModel(2,snapshotFor(2,model),'published');
    assert.deepEqual(objectIds(published),['bootstrap-object']);
  }finally{await repo.close();}
});

test('kernelModel published rejects an active pointer without a record',async()=>{
  const workspace='ws-published-dangling';
  const repo=repository(workspace,{
    getModel:async()=>null,
    listModels:async()=>({items:[],total:0}),
    getActiveModel:async()=>({modelId:workspace,version:'9',digest:'d'.repeat(64)}),
    hasModelRevision:async()=>true,
  });
  try{
    await assert.rejects(
      (repo as unknown as {kernelModel:(revision:number,snapshot:unknown,source?:string)=>Promise<OntologyModel>}).kernelModel(2,snapshotFor(2,emptyModel()),'published'),
      (error:unknown)=>(error as {status:number;code:string}).status===404&&(error as {code:string}).code==='MODEL_NOT_FOUND');
  }finally{await repo.close();}
});

test('kernelModel published rejects an active pointer that is not a published record',async()=>{
  const workspace='ws-published-draft-pointer',draft=recordFor(workspace,'auto-9',modelWith('draft-only'),9,'draft');
  const repo=repository(workspace,{
    getModel:async()=>draft,
    listModels:async()=>({items:[draft],total:1}),
    getActiveModel:async()=>({modelId:workspace,version:draft.definition.version,digest:draft.digest}),
    hasModelRevision:async()=>true,
  });
  try{
    await assert.rejects(
      (repo as unknown as {kernelModel:(revision:number,snapshot:unknown,source?:string)=>Promise<OntologyModel>}).kernelModel(2,snapshotFor(2,emptyModel()),'published'),
      (error:unknown)=>(error as {status:number;code:string}).status===409&&(error as {code:string}).code==='MODEL_NOT_PUBLISHED');
  }finally{await repo.close();}
});
