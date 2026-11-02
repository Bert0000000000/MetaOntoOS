import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findObjectPaths,PATH_LIMITS} from '../src/ontology-kernel/path-query.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import type {RelationRecord} from '../src/ontology-kernel/contracts.ts';

const ref=()=>({modelId:'m',version:'1',digest:'a'.repeat(64)});
const R=(relationId:string,typeId:string,...objectIds:string[]):RelationRecord=>({relationId,typeId,model:ref(),revision:1,authority:{kind:'platform'},participants:objectIds.map((objectId,index)=>({roleId:'r'+index,objectId,objectRevision:1}))});
const ids=(path:{objects:string[]})=>path.objects.join('>');

test('paths follow relations in both directions and never repeat an object',()=>{
  const relations=[R('ab','link','a','b'),R('bc','link','b','c')];
  assert.deepEqual(findObjectPaths(relations,{from:'a',to:'c',maxDepth:2,limit:5}).paths.map(ids),['a>b>c']);
  assert.deepEqual(findObjectPaths(relations,{from:'c',to:'a',maxDepth:2,limit:5}).paths.map(ids),['c>b>a']);
  assert.deepEqual(findObjectPaths(relations,{from:'a',to:'c',maxDepth:1,limit:5}).paths,[]);
  assert.deepEqual(findObjectPaths(relations,{from:'a',to:'c',maxDepth:3,limit:5}).paths.map(ids),['a>b>c'],'a longer depth must not duplicate the only simple path');
});

test('a cycle is not a path to itself and unseen branches are never entered',()=>{
  const cycle=[R('ab','link','a','b'),R('ba','link','b','a')];
  assert.deepEqual(findObjectPaths(cycle,{from:'a',to:'a',maxDepth:4,limit:5}).paths,[]);
  assert.deepEqual(findObjectPaths(cycle,{from:'a',to:'z',maxDepth:4,limit:5}).paths,[]);
});

test('ternary relations are edges between every pair and stay traversable from any end',()=>{
  const [path]=findObjectPaths([R('abc','supply','a','b','c')],{from:'c',to:'a',maxDepth:1,limit:5}).paths;
  assert.deepEqual(path.objects,['c','a']);
  assert.deepEqual(path.relations.map(relation=>relation.relationId),['abc']);
});

test('parallel relations are distinct paths and a relation already used is never reused',()=>{
  // Two parallel relations between the same pair: each is a distinct simple path.
  const parallel=[R('ab1','link','a','b'),R('ab2','link','a','b')];
  assert.deepEqual(findObjectPaths(parallel,{from:'a',to:'b',maxDepth:1,limit:5}).paths.map(path=>path.relations[0].relationId).sort(),['ab1','ab2']);
  // A relation already on the path cannot be used twice to bounce back.
  assert.deepEqual(findObjectPaths([R('ab','link','a','b')],{from:'a',to:'b',maxDepth:3,limit:5}).paths.map(ids),['a>b']);
});

test('the path budget is honoured and reported as truncated instead of silently dropped',()=>{
  const relations=[R('ab','link','a','b'),R('ac','link','a','c'),R('ad','link','a','d')];
  const limited=findObjectPaths(relations,{from:'a',to:'b',maxDepth:1,limit:1});
  assert.equal(limited.paths.length,1);
  const all=findObjectPaths(relations,{from:'a',to:'b',maxDepth:1,limit:5});
  assert.equal(all.paths.length,1);
  assert.equal(all.truncated,false);
  assert.equal(limited.truncated,true,'stopping at the limit must be visible to the caller');
  assert.equal(PATH_LIMITS.maxPaths,20);
});

const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};
const digest='a'.repeat(64);
const model={definition:{modelId:'m',version:'1',objectTypes:[{id:'thing',properties:[{id:'name',kind:'string',required:false},{id:'secret',kind:'string',required:false}]}],relationTypes:[{id:'link',roles:[{id:'from',objectTypeIds:['thing'],min:1,max:Number.MAX_SAFE_INTEGER},{id:'to',objectTypeIds:['thing'],min:1,max:Number.MAX_SAFE_INTEGER}]}]},digest,revision:2,status:'published' as const};
const objects:Record<string,any>={a:{objectId:'a',typeId:'thing',model:{modelId:'m',version:'1',digest},revision:1,values:{name:'A',secret:'s-a'}},b:{objectId:'b',typeId:'thing',model:{modelId:'m',version:'1',digest},revision:1,values:{name:'B',secret:'s-b'}},c:{objectId:'c',typeId:'thing',model:{modelId:'m',version:'1',digest},revision:1,values:{name:'C',secret:'s-c'}}};
const relations=[R('ab','link','a','b'),R('bc','link','b','c')];

function fixture(){
  let revision='1',hiddenObjects=new Set<string>(),storeReads=0,status:'published'|'draft'='published';
  const lease={workspaceId:'w',principalId:'alice',authorizationRevision:'0',assertUnexpired:()=>{},authorizer:async(request:any)=>{
    if(request.action==='object:read'&&request.resourceId&&hiddenObjects.has(request.resourceId))throw new KernelError('FORBIDDEN','denied');
    if(request.field==='secret')throw new KernelError('FORBIDDEN','denied');
    return {revision:'0'};
  }};
  const tx={getDataRevision:async()=>revision,getModel:async()=>({...model,status}),listRelations:async()=>relations,
    getObject:async(id:string)=>{storeReads++;return objects[id]??null;},getRelation:async(id:string)=>{storeReads++;return relations.find(relation=>relation.relationId===id)??null;}};
  const store={initialize:async()=>{},transaction:async(_w:string,_write:boolean,run:any)=>run(tx)};
  const authority={withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}};
  return {store,authority,setRevision:(value:string)=>{revision=value;},setStatus:(value:'published'|'draft')=>{status=value;},hide:(id:string)=>hiddenObjects.add(id),reads:()=>storeReads};
}

test('a path is returned only when every intermediate object and relation is readable',async()=>{
  const f=fixture();const api=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as any,f.authority,()=>f.store as any);
  const result=await api.paths(identity,{modelId:'m',version:'1',from:'a',to:'c'});
  assert.equal(result.paths.length,1);
  assert.deepEqual(result.paths[0].objects.map(object=>object.objectId),['a','b','c']);
  assert.deepEqual(result.paths[0].relations.map(relation=>relation.relationId),['ab','bc']);
  assert.deepEqual(result.limits,{maxDepth:3,limit:10});
  assert.equal(result.truncated,false);
  // Hidden fields are masked on every node of the path, not only on the endpoints.
  assert.deepEqual(result.paths[0].objects.map(object=>object.values),[{name:'A'},{name:'B'},{name:'C'}]);
});

test('an unreadable intermediate node removes the whole path rather than exposing its position',async()=>{
  const f=fixture();f.hide('b');const api=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as any,f.authority,()=>f.store as any);
  assert.deepEqual((await api.paths(identity,{modelId:'m',version:'1',from:'a',to:'c'})).paths,[]);
  assert.equal((await api.paths(identity,{modelId:'m',version:'1',from:'a',to:'b'})).paths.length,0,'the endpoint itself is hidden too');
});

test('path queries are bounded, must name different endpoints and reject unpublished models',async()=>{
  const f=fixture();const api=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as any,f.authority,()=>f.store as any);
  for(const query of [{modelId:'m',version:'1',from:'a',to:'a'},{modelId:'m',version:'1',from:'a',to:'c',maxDepth:5},{modelId:'m',version:'1',from:'a',to:'c',limit:21},{modelId:'m',version:'1',from:'a',to:'c',maxDepth:0}]){
    await assert.rejects(api.paths(identity,query as any),{code:'INVALID_PATH_QUERY'});
  }
  const unpublished=fixture();unpublished.setStatus('draft');const draft=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as any,unpublished.authority,()=>unpublished.store as any);
  await assert.rejects(draft.paths(identity,{modelId:'m',version:'1',from:'a',to:'c'}),{code:'MODEL_NOT_FOUND'});
});

test('a graph that changes while paths are read is reported rather than mixed across revisions',async()=>{
  const f=fixture();const api=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as any,f.authority,()=>f.store as any);
  await assert.rejects(api.paths(identity,{modelId:'m',version:'1',from:'a',to:'c',dataRevision:'0'}),{code:'SEMANTIC_REVISION_CHANGED'});
  const tx=f.store.transaction;
  f.store.transaction=async(w:string,write:boolean,run:any)=>{const result=await tx(w,write,run);f.setRevision('2');return result;};
  await assert.rejects(api.paths(identity,{modelId:'m',version:'1',from:'a',to:'c'}),{code:'SEMANTIC_REVISION_CHANGED'});
});
