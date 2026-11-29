import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {KernelError,type ModelRecord} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

/**
 * Phase 5 Slice 5: authority-matrix invariants for the two read surfaces that expose the platform's
 * current model.
 *
 * The kernel keeps one active pointer per `modelId`, so a workspace may legitimately expose several
 * `active: true` directory entries. Only the entry bound to the private `workspaceId` is the platform
 * current model, and the explicit `workspaceActive` marker must be the only thing consumers select
 * on. These are contract tests over the production service with an in-memory kernel fixture; they do
 * not open PostgreSQL or Neo4j and do not write anything.
 *
 * The matrix itself lives in `docs/architecture/2026-11-10-ontology-authority-matrix.md`.
 */

const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};

function definition(modelId:string,version:string){
  return {modelId,version,objectTypes:[],relationTypes:[]};
}

function record(modelId:string,version:string,status:'draft'|'published',revision:number):ModelRecord{
  const def=definition(modelId,version);
  return {definition:def,revision,status,digest:canonicalDigest(def)};
}

/**
 * In-memory kernel fixture. `active` maps a model id to the published version its per-model pointer
 * names; unrelated model ids deliberately point at different versions.
 */
function fixture(records:ModelRecord[],workspaceId:string,active:Record<string,string>){
  const graphRevision='3';
  const activeRef=(modelId:string)=>{
    const version=active[modelId];
    if(version===undefined)return null;
    const match=records.find(item=>item.definition.modelId===modelId&&item.definition.version===version&&item.status==='published');
    return match?{modelId,version,digest:match.digest}:null;
  };
  const lease={workspaceId,principalId:'alice',authorizationRevision:'7',assertUnexpired:()=>{},authorizer:async()=>({revision:'7'})};
  const tx:any={
    getDataRevision:async()=>graphRevision,
    listModels:async({offset,limit}:{offset:number;limit:number})=>({items:records.slice(offset,offset+limit),total:records.length}),
    listPublishedModels:async()=>records.filter(item=>item.status==='published'),
    listEntityIds:async()=>({ids:[],total:0}),
    getActiveModel:async(modelId:string)=>activeRef(modelId),
    getModel:async(key:{modelId:string;version:string})=>records.find(item=>item.definition.modelId===key.modelId&&item.definition.version===key.version)??null,
  };
  const store={initialize:async()=>{},transaction:async(_workspace:string,_write:boolean,run:any)=>run(tx)};
  const authority={withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}};
  const api=new PlatformKernelService({workspaceId,ontologyKernel:{provider:'neo4j'}} as any,authority as any,()=>store as any);
  return {api,tx};
}

function assertDirectoryInvariants(items:any[],workspaceId:string){
  for(const item of items){
    assert.equal(item.active,item.activeInModel,`active and activeInModel must agree for ${item.modelId}/${item.version}`);
    if(item.workspaceActive){
      assert.equal(item.activeInModel,true,'workspaceActive implies activeInModel');
      assert.equal(item.active,true,'workspaceActive implies active');
      assert.equal(item.status,'published','only a published revision can be the platform current model');
      assert.equal(item.modelId,workspaceId,'workspaceActive only names the bound workspace model id');
    }
  }
  assert.ok(items.filter(item=>item.workspaceActive).length<=1,'a directory page exposes at most one workspaceActive entry');
}

function assertCatalogInvariants(models:any[],workspaceId:string){
  for(const item of models){
    assert.equal(item.active,item.activeInModel,`active and activeInModel must agree for ${item.model.modelId}/${item.model.version}`);
    if(item.workspaceActive){
      assert.equal(item.activeInModel,true,'workspaceActive implies activeInModel');
      assert.equal(item.active,true,'workspaceActive implies active');
      assert.equal(item.model.modelId,workspaceId,'workspaceActive only names the bound workspace model id');
    }
  }
  assert.ok(models.filter(item=>item.workspaceActive).length<=1,'a catalog exposes at most one workspaceActive entry');
}

const ref=(item:{modelId:string;version:string;digest:string})=>({modelId:item.modelId,version:item.version,digest:item.digest});

test('kernel directory and semantic catalog expose one truthful workspaceActive entry',async()=>{
  const records=[
    record('other','9','published',3),
    record('workspace','auto-1','draft',1),
    record('workspace','22','published',22),
    record('workspace-other','auto-2','draft',2),
    record('third','5','published',4),
  ];
  const workspaceId='workspace';
  const f=fixture(records,workspaceId,{other:'9',workspace:'22',third:'5'});
  const directory=await f.api.models(identity,{});
  const catalog=await f.api.catalog(identity);

  assertDirectoryInvariants(directory.items,workspaceId);
  assertCatalogInvariants(catalog.models,workspaceId);

  const workspaceItem=directory.items.find(item=>item.workspaceActive);
  assert.ok(workspaceItem,'the bound published model is the workspace model');
  assert.deepEqual(ref(workspaceItem!),{modelId:'workspace',version:'22',digest:canonicalDigest(definition('workspace','22'))});

  const catalogItem=catalog.models.find(item=>item.workspaceActive);
  assert.ok(catalogItem,'the catalog exposes the same marker');
  assert.deepEqual(catalogItem!.model,ref(workspaceItem!),'both read surfaces name the same kernel revision');
  assert.equal(catalog.models.filter(item=>item.active).length,3,'other model ids may have their own active pointers');
  assert.equal(directory.items.filter(item=>item.active).length,3);
  assert.equal(directory.items.filter(item=>item.workspaceActive).length,1);
  assert.equal(catalog.models.filter(item=>item.workspaceActive).length,1);

  // Selecting the first `active` entry is wrong in general: list order must never decide the
  // platform current model. This is exactly why the marker is part of the contract.
  assert.deepEqual(ref(directory.items.find(item=>item.active)!),{modelId:'other',version:'9',digest:canonicalDigest(definition('other','9'))});
  assert.notDeepEqual(ref(directory.items.find(item=>item.active)!),ref(workspaceItem!));
  const draft=directory.items.find(item=>item.version==='auto-1');
  assert.deepEqual({active:draft!.active,activeInModel:draft!.activeInModel,workspaceActive:draft!.workspaceActive},{active:false,activeInModel:false,workspaceActive:false},'a draft is never the workspace model');
});

test('an unbound workspace id yields no workspaceActive marker and no fallback to another active model',async()=>{
  const records=[record('other','9','published',3),record('third','5','published',4)];
  const workspaceId='no-such-model';
  const f=fixture(records,workspaceId,{other:'9',third:'5'});
  const directory=await f.api.models(identity,{});
  const catalog=await f.api.catalog(identity);

  assertDirectoryInvariants(directory.items,workspaceId);
  assertCatalogInvariants(catalog.models,workspaceId);
  assert.ok(directory.items.every(item=>item.active&&item.activeInModel&&!item.workspaceActive),'per-model active pointers remain visible');
  assert.ok(catalog.models.every(item=>item.active&&item.activeInModel&&!item.workspaceActive));
  assert.equal(directory.items.filter(item=>item.workspaceActive).length,0);
  assert.equal(catalog.models.filter(item=>item.workspaceActive).length,0);
});

test('the workspace marker is unique across bounded directory pages, not only within one page',async()=>{
  const records=Array.from({length:60},(_,index)=>record('m'+index,'1','published',1));
  const workspaceId='m59';
  const active=Object.fromEntries(records.map(item=>[item.definition.modelId,item.definition.version]));
  const f=fixture(records,workspaceId,active);
  const firstPage=await f.api.models(identity,{page:1,pageSize:50});
  const secondPage=await f.api.models(identity,{page:2,pageSize:50});
  assertDirectoryInvariants(firstPage.items,workspaceId);
  assertDirectoryInvariants(secondPage.items,workspaceId);
  assert.equal(firstPage.items.length,50);
  assert.equal(secondPage.items.length,10);
  assert.equal(firstPage.items.filter(item=>item.workspaceActive).length,0,'the marker may be on a later page');
  assert.equal(secondPage.items.filter(item=>item.workspaceActive).length,1);
  assert.equal([...firstPage.items,...secondPage.items].filter(item=>item.workspaceActive).length,1);

  const catalog=await f.api.catalog(identity);
  assertCatalogInvariants(catalog.models,workspaceId);
  assert.equal(catalog.models.filter(item=>item.workspaceActive).length,1);
  assert.deepEqual(catalog.models.find(item=>item.workspaceActive)!.model,ref(secondPage.items.find(item=>item.workspaceActive)!));
});

test('published versions stay explicitly readable after the active pointer moves',async()=>{
  // #102: the default surface follows workspaceActive, but an older published version is still a
  // valid explicit read target. A zero-row page means "this kernel version has no instances", not
  // "the object release has no rows"; the two version axes are documented separately.
  const records=[record('workspace','22','published',22),record('workspace','23','published',23)];
  const f=fixture(records,'workspace',{workspace:'22'});
  const catalog=await f.api.catalog(identity);
  assert.deepEqual(catalog.models.find(item=>item.workspaceActive)!.model,{modelId:'workspace',version:'22',digest:canonicalDigest(definition('workspace','22'))});
  assert.equal(catalog.models.find(item=>item.model.version==='23')!.workspaceActive,false);
  const historical=await f.api.page(identity,'objects',{modelId:'workspace',version:'23'});
  assert.deepEqual(historical.model,{modelId:'workspace',version:'23',digest:canonicalDigest(definition('workspace','23'))});
  assert.equal(historical.pagination.total,0);
  assert.equal(historical.authorizationRevision,'7');
});

test('a stale or changing graph revision still fails both read surfaces instead of returning a mixed marker',async()=>{
  const records=[record('workspace','22','published',22)];
  const f=fixture(records,'workspace',{workspace:'22'});
  await assert.rejects(f.api.models(identity,{dataRevision:'2'}),{code:'SEMANTIC_REVISION_CHANGED'});
  const list=f.tx.listPublishedModels;
  f.tx.listPublishedModels=async()=>{throw new KernelError('STORE_QUERY_FAILED','unavailable');};
  await assert.rejects(f.api.catalog(identity),{code:'STORE_QUERY_FAILED'});
  f.tx.listPublishedModels=list;
});
