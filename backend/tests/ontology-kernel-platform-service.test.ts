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
test('a type-model page reads instances across type versions and reports the requested version',async()=>{
 const f=fixture();
 const typeModel={definition:{modelId:'product',version:'1.1',objectTypes:[{id:'product',properties:[{id:'name',kind:'string',required:false}]}],relationTypes:[]},digest:'d'.repeat(64),revision:2,status:'published'};
 const asked:any[]=[];
 f.tx.getModel=async()=>typeModel;
 (f.tx as any).listEntityIds=async(_kind:string,q:any)=>{asked.push(q);return {ids:['o1','o2'],total:2};};
 (f.tx as any).getObject=async(id:string)=>({objectId:id,model:{modelId:'product',version:id==='o1'?'1.0':'1.1',digest:'e'.repeat(64)},revision:1,typeId:'product',values:{name:id}});
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const page=await api.page(identity,'objects',{modelId:'product',version:'1.1'});
 assert.equal(asked[0].allVersions,true,'a type-model lists every instance of the type');
 assert.deepEqual(page.items.map((item:any)=>item.model),[{modelId:'product',version:'1.1',digest:typeModel.digest},{modelId:'product',version:'1.1',digest:typeModel.digest}]);
 assert.equal(page.pagination.total,2);
});
test('catalog exposes model types and projected property counts; response budget rejects rather than truncates',async()=>{
 const f=fixture();const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const catalog=await api.catalog(identity);assert.deepEqual(catalog.models[0].objectTypes,[{id:'thing',propertyCount:1}]);assert.equal(catalog.models[0].active,true);assert.equal(catalog.dataRevision,'1');assert.equal(catalog.authorizationRevision,'0');
 assert.throws(()=>service.boundedSemanticResult({data:'a'.repeat(2*1024*1024)}),{status:413,code:'SEMANTIC_RESPONSE_TOO_LARGE'});
 const list=f.tx.listPublishedModels;f.tx.listPublishedModels=async()=>{f.setRevision('2');return list();};await assert.rejects(api.catalog(identity),{code:'SEMANTIC_REVISION_CHANGED'});
});
test('semantic catalog exposes each model active pointer and no workspace marker (ADR 0024)',async()=>{
 const f=fixture();
 const other={definition:{modelId:'other',version:'1',objectTypes:[],relationTypes:[]},digest:'b'.repeat(64),revision:1,status:'published'};
 const workspace={definition:{modelId:'w',version:'9',objectTypes:[],relationTypes:[]},digest:'c'.repeat(64),revision:2,status:'published'};
 f.tx.listPublishedModels=async()=>[other,workspace];
 (f.tx as any).getActiveModel=async(id:string)=>id==='other'?{modelId:'other',version:'1',digest:other.digest}:{modelId:'w',version:'9',digest:workspace.digest};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'},workspaceId:'w'},f.authority,()=>f.store);
 const catalog=await api.catalog(identity);
 assert.deepEqual(catalog.models.map((m:any)=>({id:m.model.modelId,active:m.active,activeInModel:m.activeInModel})),[
  {id:'other',active:true,activeInModel:true},
  {id:'w',active:true,activeInModel:true},
 ]);
 // `active` keeps its per-modelId pointer meaning: two model ids can both be active here.
 assert.equal(catalog.models.filter((m:any)=>m.active).length,2);
 assert.ok(catalog.models.every((m:any)=>m.workspaceActive===undefined),'the workspace marker is retired');
});
test('semantic catalog preserves the optional explicit owner of a relation type for scoped detail reads',async()=>{
 const f=fixture();
 const withOwner={...model,definition:{...model.definition,relationTypes:[{id:'located-in',from:'site',roles:[{id:'source',objectTypeIds:['thing'],min:1,max:1}]}]}};
 (f.tx as any).listPublishedModels=async()=>[withOwner];
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const catalog=await api.catalog(identity);
 assert.deepEqual(catalog.models[0].relationTypes,[{id:'located-in',from:'site',roles:[{id:'source',objectTypeIds:['thing'],min:1,max:1}]}]);
});
test('direct type-version publication is blocked when a property with instances would be removed',async()=>{
 const f=fixture();
 const activeRecord={definition:{modelId:'ot-warehouse',version:'1.0',objectTypes:[{id:'ot-warehouse',properties:[{id:'name',kind:'string',required:true},{id:'legacy',kind:'string',required:false}]}],relationTypes:[]},digest:'a'.repeat(64),revision:1,status:'published'};
 const draftRecord={definition:{modelId:'ot-warehouse',version:'1.1',objectTypes:[{id:'ot-warehouse',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[],sections:{publishBase:{version:'1.0',revision:1,digest:activeRecord.digest}}},digest:'b'.repeat(64),revision:1,status:'draft'};
 (f.tx as any).getModel=async(key:any)=>key.version==='1.0'?activeRecord:draftRecord;
 (f.tx as any).getActiveModel=async()=>({modelId:'ot-warehouse',version:'1.0',digest:activeRecord.digest});
 (f.tx as any).listEntityIds=async(kind:string)=>kind==='relations'?{ids:[],total:0}:{ids:['o1'],total:1};
 (f.tx as any).getObject=async()=>({objectId:'o1',model:{modelId:'ot-warehouse',version:'1.0',digest:activeRecord.digest},typeId:'ot-warehouse',revision:1,values:{name:'一号仓',legacy:'old'}});
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 await assert.rejects(api.publishModelVersion(identity,'ot-warehouse','1.1'),{status:409,code:'PUBLISH_PROPERTY_IN_USE'});
});
test('direct type-version publication also enforces the draft publish baseline',async()=>{
 const f=fixture();
 const activeRecord={definition:{modelId:'ot-warehouse',version:'1.0',objectTypes:[{id:'ot-warehouse',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[]},digest:'a'.repeat(64),revision:1,status:'published'};
 const draftRecord=(baseline?:any)=>({definition:{modelId:'ot-warehouse',version:'1.1',objectTypes:[{id:'ot-warehouse',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[],...(baseline?{sections:{publishBase:baseline}}:{})},digest:'b'.repeat(64),revision:1,status:'draft'});
 let draft:any=draftRecord({version:'1.0',revision:9,digest:activeRecord.digest});
 (f.tx as any).getModel=async(key:any)=>key.version==='1.0'?activeRecord:draft;
 (f.tx as any).getActiveModel=async()=>({modelId:'ot-warehouse',version:'1.0',digest:activeRecord.digest});
 (f.tx as any).listEntityIds=async()=>({ids:[],total:0});
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 await assert.rejects(api.publishModelVersion(identity,'ot-warehouse','1.1'),{status:409,code:'PUBLISH_BASE_CONFLICT'});
 draft=draftRecord();
 await assert.rejects(api.publishModelVersion(identity,'ot-warehouse','1.1'),{status:409,code:'PUBLISH_BASE_REQUIRED'});
});
test('the direct publish endpoint cannot promote an internal auto-* working copy',async()=>{
 const f=fixture(),api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 await assert.rejects(api.publishModelVersion(identity,'m','auto-7'),{status:409,code:'RESERVED_INTERNAL_VERSION'});
});
test('active overview returns every active published type at one pinned revision and rejects drift',async()=>{
 const f=fixture();
 const old={...model,definition:{...model.definition,version:'0'},digest:'0'.repeat(64),revision:1};
 const other={definition:{modelId:'other',version:'1',objectTypes:[{id:'other',name:'另一个类型',properties:[]}],relationTypes:[]},digest:'b'.repeat(64),revision:3,status:'published'};
 f.tx.listPublishedModels=async()=>[old,model,other];
 (f.tx as any).getActiveModel=async(id:string)=>id==='other'?{modelId:'other',version:'1',digest:other.digest}:{modelId:'m',version:'1',digest:model.digest};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'},workspaceId:'w'},f.authority,()=>f.store);
 const overview=await api.activeModelOverview(identity);
 assert.deepEqual(overview.models.map((item:any)=>[item.model.modelId,item.model.version]),[['m','1'],['other','1']]);
 assert.equal(overview.dataRevision,'1');assert.equal(overview.authorizationRevision,'0');assert.ok(overview.models.every((item:any)=>item.definition.objectTypes.length>0));
 assert.equal(overview.models.some((item:any)=>item.model.version==='0'),false,'historical published versions stay out of the home overview');
 const list=f.tx.listPublishedModels;f.tx.listPublishedModels=async()=>{f.setRevision('2');return list();};
 await assert.rejects(api.activeModelOverview(identity),{code:'SEMANTIC_REVISION_CHANGED'});
});
test('active overview and catalog consume batched active pointers instead of reading each model separately',async()=>{
 const f=fixture();
 const other={definition:{modelId:'other',version:'1',objectTypes:[{id:'other',properties:[]}],relationTypes:[]},digest:'b'.repeat(64),revision:1,status:'published'};
 f.tx.listPublishedModels=async()=>[model,other];
 let batches=0,singles=0;
 (f.tx as any).listActiveModels=async()=>{batches++;return [{modelId:'m',version:'1',digest:model.digest},{modelId:'other',version:'1',digest:other.digest}];};
 (f.tx as any).getActiveModel=async()=>{singles++;throw new Error('per-model active pointer read is not allowed');};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'},workspaceId:'w'},f.authority,()=>f.store);
 const overview=await api.activeModelOverview(identity);
 assert.deepEqual(overview.models.map((item:any)=>item.model.modelId),['m','other']);
 assert.equal(batches,1);
 const catalog=await api.catalog(identity);
 assert.deepEqual(catalog.models.map((item:any)=>[item.model.modelId,item.active]),[['m',true],['other',true]]);
 assert.equal(batches,2);assert.equal(singles,0);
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
test('semantic tables read a type model across its versions and name the requested type version',async()=>{
 const f=fixture();
 const typeModel={definition:{modelId:'product',version:'1.1',objectTypes:[{id:'product',name:'产品',properties:[{id:'name',kind:'string',required:false}]}],relationTypes:[]},digest:'d'.repeat(64),revision:3,status:'published'};
 const asked:any[]=[];
 (f.tx as any).getModel=async()=>typeModel;
 (f.tx as any).listEntityIds=async(_kind:string,query:any)=>{asked.push(query);return {ids:['o1','o2'],total:2};};
 // Instances were stored against an older type version: a type-model table must still list them.
 (f.tx as any).getObject=async(id:string)=>({objectId:id,model:{modelId:'product',version:id==='o1'?'1.0':'1.1',digest:'e'.repeat(64)},revision:1,typeId:'product',values:{name:id}});
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const table=await api.semanticTable(identity,{modelId:'product',version:'1.1',typeId:'product',limit:2,offset:1});
 assert.deepEqual(asked,[{modelId:'product',version:'1.1',typeId:'product',allVersions:true,offset:1,limit:2}],'a type model lists every instance of the type across versions');
 assert.deepEqual(table.model,{modelId:'product',version:'1.1',digest:'d'.repeat(64)},'the projection names the requested type version');
 assert.deepEqual(table.columns.map((column:any)=>column.id),['objectId','revision','name']);
 assert.deepEqual(table.rows,[{row:1,values:['o1','1','o1']},{row:2,values:['o2','1','o2']}]);
 assert.equal(table.total,2);assert.equal(table.dataRevision,'1');
});
test('a library-model semantic table keeps its version-scoped listing',async()=>{
 const f=fixture();const asked:any[]=[];
 (f.tx as any).listEntityIds=async(_kind:string,query:any)=>{asked.push(query);return {ids:['o'],total:1};};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const table=await api.semanticTable(identity,{modelId:'m',version:'1',typeId:'thing',limit:10});
 assert.deepEqual(asked,[{modelId:'m',version:'1',typeId:'thing',offset:0,limit:10}],'a multi-type library model stays version scoped');
 assert.deepEqual(table.model,{modelId:'m',version:'1',digest:'a'.repeat(64)});
});
test('directory entries project the object type a model declares (ADR 0024)',async()=>{
 const f=fixture();
 const typed={definition:{modelId:'product',version:'2',objectTypes:[{id:'product',name:'产品',properties:[]}],relationTypes:[]},digest:'d'.repeat(64),revision:2,status:'published'};
 const unlabeled={definition:{modelId:'legacy',version:'1',objectTypes:[{id:'legacy',properties:[]}],relationTypes:[]},digest:'e'.repeat(64),revision:1,status:'published'};
 const typeless={definition:{modelId:'empty',version:'1',objectTypes:[],relationTypes:[]},digest:'f'.repeat(64),revision:1,status:'draft'};
 // A definition may legally store any `name`; a label the workbench contract cannot accept is
 // omitted instead of making the whole directory invalid.
 const unusable={definition:{modelId:'odd',version:'1',objectTypes:[{id:'odd',name:'x'.repeat(300),properties:[]}],relationTypes:[]},digest:'9'.repeat(64),revision:1,status:'published'};
 (f.tx as any).listModels=async()=>({items:[typed,unlabeled,typeless,unusable],total:4});
 (f.tx as any).getActiveModel=async()=>null;
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const directory=await api.models(identity);
 assert.deepEqual(directory.items[0],{modelId:'product',version:'2',digest:'d'.repeat(64),revision:2,status:'published',active:false,activeInModel:false,objectTypeId:'product',objectTypeName:'产品'});
 assert.deepEqual(directory.items[1],{modelId:'legacy',version:'1',digest:'e'.repeat(64),revision:1,status:'published',active:false,activeInModel:false,objectTypeId:'legacy'},'a type without a label carries no name field');
 assert.deepEqual(directory.items[2],{modelId:'empty',version:'1',digest:'f'.repeat(64),revision:1,status:'draft',active:false,activeInModel:false},'a definition without object types keeps the legacy entry shape');
 assert.deepEqual(directory.items[3],{modelId:'odd',version:'1',digest:'9'.repeat(64),revision:1,status:'published',active:false,activeInModel:false,objectTypeId:'odd'},'an unusable label is omitted, not projected');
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

test('the directory can be scoped to one modelId for complete type version history',async()=>{
 const f=fixture();
 const asked:any[]=[];
 const mfg={...model,definition:{...model.definition,modelId:'ot-mfg-0001',version:'1.1'},digest:'d'.repeat(64),revision:2};
 f.tx.getActiveModel=async()=>({modelId:'ot-mfg-0001',version:'1.1',digest:mfg.digest});
 (f.tx as any).listModels=async(query:any)=>{asked.push(query);return {items:[mfg],total:1};};
 const api=new service.PlatformKernelService({ontologyKernel:{provider:'neo4j'}},f.authority,()=>f.store);
 const directory=await api.models(identity,{modelId:'ot-mfg-0001',page:1,pageSize:20});
 assert.deepEqual(asked,[{offset:0,limit:20,modelId:'ot-mfg-0001'}],'the store receives the exact type filter, not a first-page slice');
 assert.equal(directory.items.length,1);assert.equal(directory.items[0]!.modelId,'ot-mfg-0001');assert.equal(directory.items[0]!.active,true);
 assert.equal(directory.pagination.total,1);
 for(const query of [{modelId:''},{modelId:'x'.repeat(201)}])await assert.rejects(api.models(identity,query as any),{code:'INVALID_IDENTIFIER'});
 await assert.rejects(api.models(identity,{modelId:'ot-mfg-0001',extra:true} as any),{status:422});
});
