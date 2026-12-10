import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {KernelError,type ModelRecord} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

/**
 * ADR 0024: every model is an object type with its own active pointer (its latest published
 * version). There is no workspace-wide current model and no `workspaceActive` marker on either read
 * surface. These contract tests run the production service over an in-memory kernel fixture; they do
 * not open PostgreSQL or Neo4j and write nothing.
 */

const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};

function definition(modelId:string,version:string){
  return {modelId,version,objectTypes:[],relationTypes:[]};
}

function record(modelId:string,version:string,status:'draft'|'published',revision:number):ModelRecord{
  const def=definition(modelId,version);
  return {definition:def,revision,status,digest:canonicalDigest(def)};
}

function fixture(records:ModelRecord[],active:Record<string,string>,workspaceId='workspace'){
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

const ref=(item:{modelId:string;version:string;digest:string})=>({modelId:item.modelId,version:item.version,digest:item.digest});

function assertDirectoryInvariants(items:any[],active:Record<string,string>){
  for(const item of items){
    assert.equal(item.active,item.activeInModel,`active and activeInModel must agree for ${item.modelId}/${item.version}`);
    assert.equal(item.workspaceActive,undefined,'ADR 0024 retired the workspace marker');
    const pointer=active[item.modelId];
    const isPointer=pointer!==undefined&&pointer===item.version&&item.status==='published';
    assert.equal(item.active,isPointer,`active must be exactly the per-model pointer for ${item.modelId}/${item.version}`);
  }
}

function assertCatalogInvariants(models:any[],active:Record<string,string>){
  for(const item of models){
    assert.equal(item.active,item.activeInModel,`active and activeInModel must agree for ${item.model.modelId}/${item.model.version}`);
    assert.equal(item.workspaceActive,undefined,'ADR 0024 retired the workspace marker');
    const pointer=active[item.model.modelId];
    assert.equal(item.active,pointer===item.model.version,`active must be exactly the per-model pointer for ${item.model.modelId}/${item.model.version}`);
  }
}

test('directory and catalog expose truthful per-model active pointers and no workspace marker',async()=>{
  const records=[
    record('other','9','published',3),
    record('workspace','auto-1','draft',1),
    record('workspace','22','published',22),
    record('workspace-other','auto-2','draft',2),
    record('third','5','published',4),
  ];
  const active={other:'9',workspace:'22',third:'5'};
  const f=fixture(records,active);
  const directory=await f.api.models(identity,{});
  const catalog=await f.api.catalog(identity);

  assertDirectoryInvariants(directory.items,active);
  assertCatalogInvariants(catalog.models,active);

  assert.equal(directory.items.filter(item=>item.active).length,3,'each published pointer stays visible');
  assert.equal(catalog.models.filter(item=>item.active).length,3);
  const draft=directory.items.find(item=>item.version==='auto-1');
  assert.deepEqual({active:draft!.active,activeInModel:draft!.activeInModel},{active:false,activeInModel:false},'a draft is never active');

  const catalogWorkspace=catalog.models.find(item=>item.model.modelId==='workspace')!;
  assert.deepEqual(catalogWorkspace.model,{modelId:'workspace',version:'22',digest:canonicalDigest(definition('workspace','22'))});
  const directoryWorkspace=directory.items.find(item=>item.modelId==='workspace'&&item.version==='22')!;
  assert.deepEqual(ref(directoryWorkspace),catalogWorkspace.model,'both read surfaces name the same revision');
});

test('active pointers stay per-model across bounded directory pages',async()=>{
  const records=Array.from({length:60},(_,index)=>record('m'+index,'1','published',1));
  const active=Object.fromEntries(records.map(item=>[item.definition.modelId,item.definition.version]));
  const f=fixture(records,active);
  const firstPage=await f.api.models(identity,{page:1,pageSize:50});
  const secondPage=await f.api.models(identity,{page:2,pageSize:50});
  assertDirectoryInvariants(firstPage.items,active);
  assertDirectoryInvariants(secondPage.items,active);
  assert.equal(firstPage.items.length,50);
  assert.equal(secondPage.items.length,10);
  assert.equal([...firstPage.items,...secondPage.items].filter(item=>item.active).length,60);

  const catalog=await f.api.catalog(identity);
  assertCatalogInvariants(catalog.models,active);
  assert.equal(catalog.models.filter(item=>item.active).length,60);
});

test('published versions stay explicitly readable after the active pointer moves',async()=>{
  const records=[record('workspace','22','published',22),record('workspace','23','published',23)];
  const f=fixture(records,{workspace:'22'});
  const catalog=await f.api.catalog(identity);
  assert.deepEqual(catalog.models.find(item=>item.active)!.model,{modelId:'workspace',version:'22',digest:canonicalDigest(definition('workspace','22'))});
  assert.equal(catalog.models.find(item=>item.model.version==='23')!.active,false);
  const historical=await f.api.page(identity,'objects',{modelId:'workspace',version:'23'});
  assert.deepEqual(historical.model,{modelId:'workspace',version:'23',digest:canonicalDigest(definition('workspace','23'))});
  assert.equal(historical.pagination.total,0);
  assert.equal(historical.authorizationRevision,'7');
});

test('a stale or changing graph revision still fails both read surfaces instead of returning a mixed pointer',async()=>{
  const records=[record('workspace','22','published',22)];
  const f=fixture(records,{workspace:'22'});
  await assert.rejects(f.api.models(identity,{dataRevision:'2'}),{code:'SEMANTIC_REVISION_CHANGED'});
  let reads=0;f.tx.getDataRevision=async()=>String(3+(++reads>1?1:0));
  await assert.rejects(f.api.models(identity,{}),{code:'SEMANTIC_REVISION_CHANGED'});
});
