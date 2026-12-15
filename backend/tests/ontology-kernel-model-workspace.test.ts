import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {semanticControllers,semanticRequest} from '../src/ontology-kernel/controller.ts';
import {KernelError,type ModelRecord} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {initialSharedState} from '../src/shared/domain.ts';
import {platformAuthorizer} from '../src/ontology-kernel/platform-authority.ts';
import {INTERNAL_DRAFT_PREFIX,internalDraftVersionName,retargetInternalDefinition,selectInternalDraft} from '../src/ontology/write-model-channel.ts';

const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};
function record(modelId:string,version:string,status:'draft'|'published'='draft'):ModelRecord {
 const definition={modelId,version,objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
 return {definition,revision:status==='draft'?1:2,status,digest:canonicalDigest(definition)};
}
function fixture(records=[record('a','1'),record('a','2','published'),record('b','1')],workspaceId='w'){
 let graphRevision='3',initializes=0,transactions=0,writes=0,expired=false;const requests:any[]=[];
 const lease={workspaceId:'w',principalId:'alice',authorizationRevision:'7',assertUnexpired:()=>{if(expired)throw new KernelError('FORBIDDEN','expired');},authorizer:async(request:any)=>{requests.push(request);return {revision:'7'};}};
 const tx:any={getDataRevision:async()=>graphRevision,listModels:async({offset,limit}:any)=>({items:records.slice(offset,offset+limit),total:records.length}),getModel:async(key:any)=>records.find(r=>r.definition.modelId===key.modelId&&r.definition.version===key.version)??null,getActiveModel:async(modelId:string)=>{const r=records.find(r=>r.definition.modelId===modelId&&r.status==='published');return r?{modelId,version:r.definition.version,digest:r.digest}:null;}};
 const store:any={initialize:async()=>{initializes++;},transaction:async(workspaceId:string,write:boolean,run:any)=>{assert.equal(workspaceId,'w');transactions++;if(write)writes++;return run(tx);}};
 const authority:any={withLease:async(evidence:any,run:any)=>{assert.equal(evidence,identity);return run(lease);},close:async()=>{}};
 const api:any=new PlatformKernelService({workspaceId,ontologyKernel:{provider:'neo4j'}} as any,authority,()=>store);
 return {api,lease,tx,records,requests,initializes:()=>initializes,transactions:()=>transactions,writes:()=>writes,setRevision:(v:string)=>{graphRevision=v;},expire:()=>{expired=true;}};
}

test('model directory includes drafts and published current versions with stable bounded pages and active markers',async()=>{
 const f=fixture(),first=await f.api.models(identity,{page:1,pageSize:2});
 assert.equal(first.items[0].status,'draft');
 // ADR 0024: the directory also names the object type each definition declares. It is additive,
 // so every legacy field keeps its exact place and meaning.
 assert.deepEqual(first,{engine:'neo4j',dataRevision:'3',authorizationRevision:'7',items:[{modelId:'a',version:'1',digest:f.records[0].digest,revision:1,status:'draft',active:false,activeInModel:false,objectTypeId:'产品'},{modelId:'a',version:'2',digest:f.records[1].digest,revision:2,status:'published',active:true,activeInModel:true,objectTypeId:'产品'}],pagination:{page:1,pageSize:2,total:3,totalPages:2}});
 const second=await f.api.models(identity,{page:2,pageSize:2,dataRevision:'3'});assert.equal(second.items[0].modelId,'b');assert.equal(second.items.length,1);
 const empty=fixture([]);assert.deepEqual((await empty.api.models(identity,{})).pagination,{page:1,pageSize:20,total:0,totalPages:1});
 await assert.rejects(empty.api.models(identity,{page:2}),{code:'SEMANTIC_PAGE_OUT_OF_RANGE'});assert.equal(f.writes(),0);
});

test('active model read follows the workspace active pointer and returns null when unpublished',async()=>{
 const f=fixture([record('a','1'),record('a','2','published')],'a'),active=await f.api.activeModel(identity);
 assert.equal(active.definition.version,'2');assert.ok(f.requests.every(request=>request.action==='model:read'));
 const empty=fixture([record('a','1')],'a');assert.equal(await empty.api.activeModel(identity),null);
});
test('active model controller reads only the workspace bound model',async()=>{
 const f=fixture([record('a','1'),record('a','2','published')],'a');
 const {OntologyKernelController}=semanticControllers(f.api),controller:any=new OntologyKernelController();
 const active=await controller.activeModel({url:'/api/ontology/kernel/models/active',headers:{},identity});
 assert.equal(active.definition.version,'2');
});

test('every model exposes only its own active pointer (ADR 0024)',async()=>{
 // Each model id keeps its own active pointer. There is no workspace-wide current model and no
 // marker that would let a consumer infer one from directory ordering.
 const f=fixture([record('w','1'),record('w','2','published'),record('other','1','published')],'w');
 const page=await f.api.models(identity,{});
 const item=(modelId:string,version:string)=>page.items.find((entry:any)=>entry.modelId===modelId&&entry.version===version)!;
 const draft=item('w','1'),current=item('w','2'),other=item('other','1');
 assert.deepEqual({active:draft.active,activeInModel:draft.activeInModel},{active:false,activeInModel:false});
 assert.deepEqual({active:current.active,activeInModel:current.activeInModel},{active:true,activeInModel:true});
 assert.deepEqual({active:other.active,activeInModel:other.activeInModel},{active:true,activeInModel:true});
 assert.ok(page.items.every((entry:any)=>entry.workspaceActive===undefined),'the workspace marker is retired');
});

test('directory rejects stale or changing Graph revisions and checks permission again before returning',async()=>{
 const f=fixture();await assert.rejects(f.api.models(identity,{dataRevision:'0'}),{code:'SEMANTIC_REVISION_CHANGED'});
 const list=f.tx.listModels;f.tx.listModels=async(q:any)=>{f.setRevision('4');return list(q);};await assert.rejects(f.api.models(identity,{}),{code:'SEMANTIC_REVISION_CHANGED'});
 const revoked=fixture();let deny=false;revoked.lease.authorizer=async()=>{if(deny)throw new KernelError('FORBIDDEN','revoked');return {revision:'7'};};const active=revoked.tx.getActiveModel;revoked.tx.getActiveModel=async(id:string)=>{deny=true;return active(id);};await assert.rejects(revoked.api.models(identity,{}),{code:'FORBIDDEN'});
});

test('model reads deny before Graph initialization and recheck each resource and the final lease',async()=>{
 for(const method of ['models','checkModel']){const f=fixture();f.lease.authorizer=async()=>{throw new KernelError('FORBIDDEN','denied');};await assert.rejects(method==='models'?f.api.models(identity,{}):f.api.checkModel(identity,'a','1',1),{code:'FORBIDDEN'});assert.equal(f.initializes(),0);assert.equal(f.transactions(),0);}
 const scoped=fixture();await scoped.api.models(identity,{});assert.ok(scoped.requests.every(r=>r.action==='model:read'));assert.equal(scoped.requests.filter(r=>r.resourceId==='a').length>=2,true);assert.equal(scoped.requests.filter(r=>r.resourceId==='b').length>=2,true);
 for(const method of ['models','checkModel']){const f=fixture(),read=f.tx.getDataRevision;let count=0;f.tx.getDataRevision=async()=>{if(++count===2)f.expire();return read();};await assert.rejects(method==='models'?f.api.models(identity,{}):f.api.checkModel(identity,'a','1',1),{code:'FORBIDDEN'});assert.equal(f.writes(),0);}
});

test('check validates the saved expected revision with publish rules and never writes or marks an operation',async()=>{
 const f=fixture();const valid=await f.api.checkModel(identity,'a','1',1);assert.deepEqual(valid,{model:{modelId:'a',version:'1',digest:f.records[0].digest},revision:1,status:'draft',valid:true,issues:[]});
 f.records[0].definition.relationTypes=[{id:'供货',roles:[{id:'供应商',objectTypeIds:['missing'],min:1,max:1}]}];f.records[0].digest=canonicalDigest(f.records[0].definition);
 const invalid=await f.api.checkModel(identity,'a','1',1);assert.equal(invalid.valid,false);assert.deepEqual(invalid.issues,[{code:'UNKNOWN_OBJECT_TYPE'}]);assert.equal(invalid.model.digest,f.records[0].digest);assert.equal(f.writes(),0);
 await assert.rejects(f.api.checkModel(identity,'a','1',0),{code:'REVISION_CONFLICT',actualRevision:1});await assert.rejects(f.api.checkModel(identity,'missing','1',0),{code:'MODEL_NOT_FOUND'});
});

test('check propagates storage and authorization failures and guards changing Graph revisions',async()=>{
 const f=fixture();f.tx.getModel=async()=>{throw new KernelError('STORE_QUERY_FAILED','unavailable');};await assert.rejects(f.api.checkModel(identity,'a','1',1),{code:'STORE_QUERY_FAILED'});
 const changing=fixture(),read=changing.tx.getModel;changing.tx.getModel=async(key:any)=>{changing.setRevision('4');return read(key);};await assert.rejects(changing.api.checkModel(identity,'a','1',1),{code:'SEMANTIC_REVISION_CHANGED'});
 const revoked=fixture();let calls=0;revoked.lease.authorizer=async()=>{if(++calls>2)throw new KernelError('FORBIDDEN','revoked');return {revision:'7'};};await assert.rejects(revoked.api.checkModel(identity,'a','1',1),{code:'FORBIDDEN'});
});

test('legacy adapters fail explicitly for model browsing without affecting legacy model reads',async()=>{
 const f=fixture();delete f.tx.listModels;await assert.rejects(f.api.models(identity,{}),{code:'KERNEL_UNAVAILABLE'});assert.equal((await f.api.model(identity,'a','1')).revision,1);
});

test('direct directory service calls reject malformed page values before Graph access',async()=>{
 const f=fixture();
 for(const query of [null,[],{page:null},{pageSize:null},{page:0},{page:1000001},{pageSize:51},{page:1.1},{page:'1'},{dataRevision:3},{dataRevision:'01'},{workspaceId:'other'}])await assert.rejects(f.api.models(identity,query),{code:'INVALID_REQUEST'});
 assert.equal(f.initializes(),0);assert.equal(f.transactions(),0);
});

test('model workspace respects real Shared structural-read grants and authorization revisions',async()=>{
 const f=fixture(),state=initialSharedState('alice');f.lease.authorizationRevision=String(state.revision);f.lease.authorizer=platformAuthorizer(state,'w',identity,()=>{}) as any;
 assert.equal((await f.api.models(identity,{})).items.length,3);assert.equal((await f.api.checkModel(identity,'a','1',1)).valid,true);
 state.roles[0]!.effective!.grants[0]!.hiddenFields=['secret'];
 // A field mask is partial visibility; structural model reads stay available.
 assert.equal((await f.api.models(identity,{})).items.length,3);
 assert.equal((await f.api.checkModel(identity,'a','1',1)).valid,true);
 const changed=fixture();changed.lease.authorizer=async()=>({revision:'8'});await assert.rejects(changed.api.models(identity,{}),{code:'AUTHORIZATION_CHANGED'});await assert.rejects(changed.api.checkModel(identity,'a','1',1),{code:'AUTHORIZATION_CHANGED'});
});

test('model directory query and check controller enforce exact fields and map missing/conflict errors',async()=>{
 const {OntologyKernelController}=semanticControllers(fixture().api),controller:any=new OntologyKernelController();
 const req=(url:string,headers={})=>({url,headers,identity});
 assert.deepEqual(semanticRequest(req('/models?page=1&pageSize=50&dataRevision=3'),'models' as any),{page:1,pageSize:50,dataRevision:'3'});
 for(const query of ['','%70age=1','page=0','page=1000001','pageSize=51','page=01','page=1&page=2','dataRevision=01','workspaceId=w','modelId=..'])assert.throws(()=>semanticRequest(req('/models?'+query),'models' as any),{status:422});
 assert.throws(()=>semanticRequest(req('/models',{'x-metaontoos-principal':'other'}),'models' as any),{code:'CALLER_IDENTITY_FORBIDDEN'});
 assert.equal((await controller.models(req('/api/ontology/kernel/models'))).items.length,3);
 for(const body of [{},{expectedRevision:-1},{expectedRevision:1.5},{expectedRevision:1,workspaceId:'w'},{expectedRevision:'1'},null])assert.throws(()=>controller.checkModel(req('/check'),'a','1',body),{status:422});
 assert.equal((await controller.checkModel(req('/check'),'a','1',{expectedRevision:1})).valid,true);
 await assert.rejects(controller.checkModel(req('/check'),'a','1',{expectedRevision:0}),{status:409,code:'REVISION_CONFLICT'});await assert.rejects(controller.checkModel(req('/check'),'missing','1',{expectedRevision:0}),{status:404,code:'MODEL_NOT_FOUND'});
});

test('Neo4j model listing uses scoped current revisions, stable ordering, parameterized bounds and full records',async()=>{ const queries:any[]=[];const fetcher=(async(url:any,init:any)=>{
  if(String(url).endsWith('/tx'))return new Response(JSON.stringify({transaction:{id:'test'}}),{status:202});
  if(String(url).endsWith('/commit'))return new Response(JSON.stringify({bookmarks:['ok']}),{status:202});
  const q=JSON.parse(init.body);queries.push(q);let data;
  if(q.statement.includes('count(i)'))data={fields:['total'],values:[[2]]};
  else if(q.statement.includes('RETURN i.modelId'))data={fields:['modelId','version'],values:[['a','1']]};
  else if(q.statement.includes('RETURN properties(r) AS r'))data={fields:['r'],values:[[{key:'saved-revision',modelId:'a',version:'1',revision:1,status:'draft',digest:'a'.repeat(64)}]]};
  else data={fields:[],values:[]};
  return new Response(JSON.stringify({data}),{status:202});
 }) as typeof fetch;
 const store=new Neo4jKernelStore({origin:'http://localhost:7474',username:'fixture',password:'fixture',namespace:'model-test',fetch:fetcher});
 const result=await store.transaction('w',false,tx=>tx.listModels!({offset:1,limit:1}));assert.equal(result.total,2);assert.equal(result.items[0].status,'draft');assert.equal(result.items[0].revision,1);
 const listing=queries.find(q=>q.statement.includes('RETURN i.modelId'));assert.match(listing.statement,/r.revision=i.currentRevision/);assert.match(listing.statement,/ORDER BY modelId,version SKIP \$offset LIMIT \$limit/);assert.doesNotMatch(listing.statement,/status='published'/);assert.deepEqual(listing.parameters,{namespace:'model-test',workspaceId:'w',offset:1,limit:1});assert.ok(queries.every(q=>!/(CREATE|MERGE|SET|DELETE)\s/.test(q.statement)));
 await assert.rejects(store.transaction('w',false,tx=>tx.listModels!({offset:0,limit:51})),{code:'INVALID_REQUEST'});
});

test('the internal change channel reuses one reserved draft and retargeting keeps the digest evidence correct',()=>{
 const definition=(version:string)=>({modelId:'m',version,objectTypes:[{id:'type-a',properties:[]}],relationTypes:[]});
 const record=(version:string,revision:number,status:'draft'|'published')=>({definition:definition(version),revision,status,digest:canonicalDigest(definition(version))});
 // A published user version and a stale extra draft must not be chosen; the newest draft wins.
 const selected=selectInternalDraft([record('1',9,'published'),record('auto-2',2,'draft'),record('auto-9',7,'draft'),record('auto-5',7,'published')],'m');
 assert.equal(INTERNAL_DRAFT_PREFIX,'auto-');
 assert.deepEqual(selected,{version:'auto-9',record:record('auto-9',7,'draft')});
 assert.equal(selectInternalDraft([record('1',9,'published')],'m'),null);
 assert.equal(selectInternalDraft([record('auto-1',3,'draft')],'other'),null,'other models are never a target');
 const promoted={...record('auto-9',8,'draft'),definition:{...definition('auto-9'),sections:{internalDraft:{status:'promoted',promotedVersion:'1.0'}}}};
 assert.equal(selectInternalDraft([record('1',9,'published'),promoted],'m'),null,'a promoted internal draft is no longer a write head');
 assert.deepEqual(selectInternalDraft([record('1',9,'published'),promoted,record('auto-2',4,'draft')],'m')?.version,'auto-2');
 assert.equal(internalDraftVersionName(23),'auto-23');
 assert.throws(()=>internalDraftVersionName(-1));
 assert.throws(()=>internalDraftVersionName(1.5));
 // The version participates in canonicalDigest, so re-pointing a queued definition changes the
 // digest and the caller must persist the recomputed value for reconciliation.
 const queued=definition('auto-7'),retargeted=retargetInternalDefinition(queued,'m','auto-2');
 assert.equal(retargeted.version,'auto-2');assert.equal(retargeted.modelId,'m');
 assert.deepEqual(retargeted.objectTypes,queued.objectTypes);
 assert.notEqual(canonicalDigest(retargeted),canonicalDigest(queued));
 assert.equal(canonicalDigest(retargeted),canonicalDigest(definition('auto-2')));
});
