import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialSharedState} from '../src/shared/domain.ts';
import {platformAuthorizer} from '../src/ontology-kernel/platform-authority.ts';
const service=await import('../src/ontology-kernel/platform-service.ts').catch(()=>({} as any));
const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};
const model={definition:{modelId:'m',version:'1',objectTypes:[{id:'thing',properties:[{id:'name',kind:'string',required:false},{id:'secret',kind:'string',required:false}]}],relationTypes:[]},digest:'a'.repeat(64),revision:2,status:'published'};
function fixture(){let revision='1',initializes=0;const state=initialSharedState('alice');state.roles[0]!.effective!.grants[0]!.hiddenFields=['secret'];
 const lease={workspaceId:'w',principalId:'alice',authorizationRevision:'0',assertUnexpired:()=>{},authorizer:platformAuthorizer(state,'w',identity,()=>{})};
 const tx={getDataRevision:async()=>revision,listPublishedModels:async()=>[model],getActiveModel:async()=>({modelId:'m',version:'1',digest:model.digest}),getModel:async()=>model,listEntityIds:async()=>({ids:['o'],total:1}),listRelations:async()=>[],getObject:async()=>({objectId:'o',model:{modelId:'m',version:'1',digest:model.digest},revision:1,typeId:'thing',values:{name:'visible',secret:'hidden'}})};
 const store={initialize:async()=>{initializes++;},transaction:async(_w:any,_write:any,run:any)=>run(tx)};
 const authority={withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}};
 return {store,authority,state,tx,lease,setRevision:(r:string)=>{revision=r;},initializes:()=>initializes};
}
test('platform pages use kernel field projection and reject stale or changing graph revisions',async()=>{
 assert.equal(typeof service.PlatformKernelService,'function');const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const query={modelId:'m',version:'1'};const page=await api.page(identity,'objects',query);assert.deepEqual(page.items[0].values,{name:'visible'});assert.equal(page.dataRevision,'1');assert.equal(page.pagination.total,1);
 await assert.rejects(api.page(identity,'objects',{...query,dataRevision:'0'}),{code:'SEMANTIC_REVISION_CHANGED'});
 const original=f.tx.getObject;f.tx.getObject=async()=>{f.setRevision('2');return original();};await assert.rejects(api.page(identity,'objects',query),{code:'SEMANTIC_REVISION_CHANGED'});
});
test('semantic object reads overlay platform state without re-adding hidden fields',async()=>{
 const f=fixture();
 const stateReader={read:async()=>new Map([['o',{name:'25',secret:'leak'}]]),close:async()=>{}};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store,undefined,undefined,stateReader);
 const page=await api.page(identity,'objects',{modelId:'m',version:'1'});
 assert.deepEqual(page.items[0].values,{name:'25'});
 const object=await api.object(identity,'o');
 assert.deepEqual(object.values,{name:'25'});
});
test('initialization is coalesced, retries failure, status sanitizes configuration',async()=>{
 assert.equal(typeof service.PlatformKernelService,'function');const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j',password:'never-output'}},f.authority,()=>f.store);
 assert.deepEqual(await Promise.all([api.status(identity),api.status(identity)]),[{engine:'neo4j',state:'ready'},{engine:'neo4j',state:'ready'}]);assert.equal(f.initializes(),1);
 const disabled=new service.PlatformKernelService({},f.authority,()=>{throw Error('must not initialize');});assert.deepEqual(await disabled.status(identity),{engine:'neo4j',state:'unconfigured'});
 let calls=0;const retry=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>({...f.store,initialize:async()=>{if(++calls===1)throw Error('private address');}}));
 assert.deepEqual(await retry.status(identity),{engine:'neo4j',state:'unavailable'});assert.deepEqual(await retry.status(identity),{engine:'neo4j',state:'ready'});
});
test('permission failure and lease failure cannot initialize Graph',async()=>{
 const f=fixture();f.state.roles[0]!.effective!.grants=[];const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 await assert.rejects(api.page(identity,'objects',{modelId:'m',version:'1'}),{code:'FORBIDDEN'});assert.equal(f.initializes(),0);
 const blocked=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},{withLease:async()=>{throw new Error('session invalid');},close:async()=>{}},()=>f.store);
 await assert.rejects(blocked.catalog(identity),/session invalid/);assert.equal(f.initializes(),0);
});
test('empty catalog pages have one page and out-of-range pages reject explicitly',async()=>{
 const f=fixture();f.tx.listEntityIds=async()=>({ids:[],total:0});const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const empty=await api.page(identity,'objects',{modelId:'m',version:'1'});assert.equal(empty.pagination.totalPages,1);assert.deepEqual(empty.items,[]);
 await assert.rejects(api.page(identity,'objects',{modelId:'m',version:'1',page:2}),{code:'SEMANTIC_PAGE_OUT_OF_RANGE'});
});
test('catalog exposes model types and projected property counts; response budget rejects rather than truncates',async()=>{
 const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const catalog=await api.catalog(identity);assert.deepEqual(catalog.models[0].objectTypes,[{id:'thing',propertyCount:1}]);assert.equal(catalog.models[0].active,true);assert.equal(catalog.dataRevision,'1');assert.equal(catalog.authorizationRevision,'0');
 assert.throws(()=>service.boundedSemanticResult({data:'a'.repeat(2*1024*1024)}),{status:413,code:'SEMANTIC_RESPONSE_TOO_LARGE'});
 const list=f.tx.listPublishedModels;f.tx.listPublishedModels=async()=>{f.setRevision('2');return list();};await assert.rejects(api.catalog(identity),{code:'SEMANTIC_REVISION_CHANGED'});
});
test('semantic catalog separates per-model active pointers from the bound workspace model',async()=>{
 const f=fixture();
 const other={definition:{modelId:'other',version:'1',objectTypes:[],relationTypes:[]},digest:'b'.repeat(64),revision:1,status:'published'};
 const workspace={definition:{modelId:'w',version:'9',objectTypes:[],relationTypes:[]},digest:'c'.repeat(64),revision:2,status:'published'};
 f.tx.listPublishedModels=async()=>[other,workspace];
 (f.tx as any).getActiveModel=async(id:string)=>id==='other'?{modelId:'other',version:'1',digest:other.digest}:{modelId:'w',version:'9',digest:workspace.digest};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'},workspaceId:'w'},f.authority,()=>f.store);
 const catalog=await api.catalog(identity);
 assert.deepEqual(catalog.models.map((m:any)=>({id:m.model.modelId,active:m.active,activeInModel:m.activeInModel,workspaceActive:m.workspaceActive})),[
  {id:'other',active:true,activeInModel:true,workspaceActive:false},
  {id:'w',active:true,activeInModel:true,workspaceActive:true},
 ]);
 // `active` keeps its per-modelId pointer meaning: two model ids can both be active here.
 assert.equal(catalog.models.filter((m:any)=>m.active).length,2);
 assert.equal(catalog.models.filter((m:any)=>m.workspaceActive).length,1,'only one entry is the platform current model');
 // The workspace model is listed last, so list order cannot be used to find it.
 assert.equal(catalog.models.at(-1).model.modelId,'w');
 const unbound=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'},workspaceId:'elsewhere'},f.authority,()=>f.store);
 const withoutCurrent=await unbound.catalog(identity);
 assert.ok(withoutCurrent.models.every((m:any)=>m.active&&m.activeInModel&&!m.workspaceActive),'no bound model means no workspace marker, not another active model');
});
test('object-scoped grants authorize one object through the platform service and deny the next',async()=>{
 const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 f.state.roles[0]!.effective!.grants=[{resourceId:'object:o',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}];
 const value=await api.object(identity,'o');
 assert.deepEqual(value.values,{name:'visible',secret:'hidden'});
 await assert.rejects(api.object(identity,'missing'),{code:'FORBIDDEN'});
 await assert.rejects(api.page(identity,'objects',{modelId:'m',version:'1'}),{code:'FORBIDDEN'},'a lone object grant cannot page the centre');
});
test('an object-scoped grant can start a path query from its object but not from another one',async()=>{
 const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 f.state.roles[0]!.effective!.grants=[{resourceId:'object:o',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}];
 const found=await api.paths(identity,{modelId:'m',version:'1',from:'o',to:'other',maxDepth:2});
 assert.deepEqual(found.paths,[]);
 await assert.rejects(api.paths(identity,{modelId:'m',version:'1',from:'other',to:'o',maxDepth:2}),{code:'FORBIDDEN'});
});
test('the derived projection is reachable through the service and rebuilding requires model write',async()=>{
 const f=fixture();f.state.roles[0]!.effective!.grants[0]!.hiddenFields=[];let counted=0,rebuilt=0;
 const projection={count:async()=>{counted++;return 4;},rebuild:async()=>{rebuilt++;return {facts:4};}};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store,()=>projection);
 assert.deepEqual(await api.projectionStatus(identity),{facts:4});assert.equal(counted,1);
 assert.deepEqual(await api.rebuildProjection(identity),{facts:4});assert.equal(rebuilt,1);
 f.state.roles[0]!.effective!.grants=[{resourceId:'*',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}];
 await assert.rejects(api.rebuildProjection(identity),{code:'FORBIDDEN'});
});
test('semantic data service tables use published model projections and drop hidden property columns',async()=>{
 const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const table=await api.semanticTable(identity,{modelId:'m',version:'1',typeId:'thing',limit:1000});
 assert.deepEqual(table.model,{modelId:'m',version:'1',digest:'a'.repeat(64)});
 assert.deepEqual(table.columns.map((column:any)=>column.id),['objectId','revision','name']);
 assert.deepEqual(table.rows,[{row:1,values:['o','1','visible']}]);assert.equal(table.total,1);assert.equal(table.dataRevision,'1');
 await assert.rejects(api.semanticTable(identity,{modelId:'m',version:'1',typeId:'missing',limit:10}),{status:404,code:'OBJECT_TYPE_NOT_FOUND'});
 await assert.rejects(api.semanticTable(identity,{modelId:'m',version:'1',typeId:'thing',limit:0}),{status:422,code:'INVALID_REQUEST'});
});

test('semantic data service tables overlay platform state for the pinned object version',async()=>{
 const f=fixture();
 const stateReader={read:async()=>new Map([['o',{name:'25'}]]),close:async()=>{}};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store,undefined,undefined,stateReader);
 const table=await api.semanticTable(identity,{modelId:'m',version:'1',typeId:'thing',limit:1000});
 assert.deepEqual(table.rows,[{row:1,values:['o','1','25']}]);
});
test('an explicit publish flips a draft kernel version, is idempotent and needs publish permission',async()=>{
 const f=fixture();f.state.roles[0]!.effective!.grants[0]!.hiddenFields=[];
 const tx:any=f.tx;let stored:any={...model,status:'draft',revision:2},active:any=null;const operations=new Map<string,any>();
 tx.getModel=async()=>stored;tx.getOperation=async(id:string)=>operations.get(id)??null;
 tx.saveModel=async(record:any)=>{stored=record;};tx.setActiveModel=async(ref:any)=>{active=ref;};tx.saveOperation=async(record:any)=>{operations.set(record.operationId,record);};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const first=await api.publishModelVersion(identity,'m','1');
 assert.equal(first.already,false);assert.equal(stored.status,'published');assert.deepEqual(active,{modelId:'m',version:'1',digest:model.digest});
 const second=await api.publishModelVersion(identity,'m','1');
 assert.equal(second.already,true);
 f.state.roles[0]!.effective!.grants=[{resourceId:'*',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}];
 await assert.rejects(api.publishModelVersion(identity,'m','1'),{code:'FORBIDDEN'});
});
