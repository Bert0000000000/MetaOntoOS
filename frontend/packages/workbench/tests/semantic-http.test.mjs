import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpSemanticDataService} from '../src/services/http-semantic-data-service.ts';

const model={modelId:'supply',version:'1',digest:'a'.repeat(64)};
const object={objectId:'设备 A',typeId:'device',model,revision:2,values:{name:'设备',enabled:false,amount:0}};
const relation={relationId:'supply-1',typeId:'supplies',model,revision:1,authority:{kind:'platform'},participants:[{roleId:'supplier',objectId:'设备 A',objectRevision:2}]};
const page=items=>({items,model,dataRevision:'1',authorizationRevision:'a1',pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
test('public source provenance accepts exact fields and rejects internal key digests and raw keys on all revisions',async()=>{
 const source={kind:'http-snapshot',datasetId:'d'.repeat(64),sourceId:'11111111-1111-4111-8111-111111111111',runId:'22222222-2222-4222-8222-222222222222',row:2,inputDigest:'a'.repeat(64),mappingRunId:'33333333-3333-4333-8333-333333333333',planDigest:'b'.repeat(64)},value={...object,source};
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(value)}).object(object.objectId,2),value);
 const withBatch={...value,source:{...source,batchId:'batch-1'}};
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(withBatch)}).object(object.objectId,2),withBatch);
 await assert.rejects(createHttpSemanticDataService({fetch:async()=>json({...value,source:{...source,batchId:5}})}).object(object.objectId,2),e=>e.code==='INVALID_SEMANTIC_RESPONSE');
 for(const extra of [{keyDigest:'private'},{key:'private'},{rawKey:'private'},{row:0},{datasetId:'wrong'}])await assert.rejects(createHttpSemanticDataService({fetch:async()=>json({...value,source:{...source,...extra}})}).object(object.objectId,2),e=>e.code==='INVALID_SEMANTIC_RESPONSE');
});
const catalogModel=(overrides={})=>({model,active:true,objectTypes:[],relationTypes:[],...overrides});
const catalogBody=models=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models});
test('semantic catalog accepts the optional workspace marker, rejects untruthful values and keeps the legacy shape',async()=>{
 const legacy=catalogBody([catalogModel()]);
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(legacy)}).catalog(),legacy,'an older catalog without the additive fields is still accepted');
 const marked=catalogBody([catalogModel({model:{...model,modelId:'other'},activeInModel:true,workspaceActive:false}),catalogModel({activeInModel:true,workspaceActive:true})]);
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(marked)}).catalog(),marked,'the workspace marker and its explicit per-model twin are preserved');
 for(const models of [
  [catalogModel({workspaceActive:'yes'})],
  [catalogModel({workspaceActive:true,active:false})],
  [catalogModel({activeInModel:'yes'})],
  [catalogModel({activeInModel:false,active:true})],
  [catalogModel({activeInModel:true,workspaceActive:true}),catalogModel({model:{...model,modelId:'other'},activeInModel:true,workspaceActive:true})],
  [catalogModel({private:true})],
 ])await assert.rejects(createHttpSemanticDataService({fetch:async()=>json(catalogBody(models))}).catalog(),e=>e.code==='INVALID_SEMANTIC_RESPONSE',JSON.stringify(models));
});
test('L-01 semantic catalog carries an optional relation owner type and validates it strictly',async()=>{
 const roles=[{id:'locator',objectTypeIds:['device'],min:1,max:1}];
 const withOwner=catalogBody([catalogModel({relationTypes:[{id:'located-in',from:'site',roles}]})]);
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(withOwner)}).catalog(),withOwner,'the additive owner type is preserved');
 const legacy=catalogBody([catalogModel({relationTypes:[{id:'located-in',roles}]})]);
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(legacy)}).catalog(),legacy,'legacy catalogs without an owner type still load');
 for(const invalid of [{id:'located-in',from:'',roles},{id:'located-in',from:'bad/id',roles},{id:'located-in',from:' device',roles},{id:'located-in',from:3,roles},{id:'located-in',from:'site',roles,source:'extra'}])await assert.rejects(createHttpSemanticDataService({fetch:async()=>json(catalogBody([catalogModel({relationTypes:[invalid]})]))}).catalog(),e=>e.code==='INVALID_SEMANTIC_RESPONSE',JSON.stringify(invalid));
});
test('semantic consumer uses bounded same-origin reads and exact encoded identities without caller authority',async()=>{
 const calls=[],service=createHttpSemanticDataService({fetch:async(url,init)=>{calls.push({url,init});return json(url.includes('/objects/')?object:page([object]));}});
 assert.deepEqual(await service.objects({modelId:'supply',version:'1'}),page([object]));
 assert.deepEqual(await service.object('设备 A',2),object);
 assert.equal(calls[0].url,'/metaontoos-platform/semantic-data-api/objects?modelId=supply&version=1');
 assert.equal(calls[1].url,'/metaontoos-platform/semantic-data-api/objects/%E8%AE%BE%E5%A4%87%20A?revision=2');
 assert.ok(calls.every(c=>c.init.credentials==='same-origin'&&c.init.cache==='no-store'&&c.init.method==='GET'&&!new Headers(c.init.headers).has('Authorization')));
 await service.objects({modelId:'supply',version:'1',search:'设备 台账'});assert.equal(calls.at(-1).url,'/metaontoos-platform/semantic-data-api/objects?modelId=supply&version=1&search=%E8%AE%BE%E5%A4%87+%E5%8F%B0%E8%B4%A6');
 for(const query of [{modelId:'supply',version:'1',workspaceId:'foreign'},{modelId:'supply',version:'1',page:0},{modelId:'supply',version:'1',pageSize:51},{modelId:'supply',version:'1',search:''},{modelId:'supply',version:'1',search:'搜'.repeat(101)},{modelId:'supply',version:'1',search:'a\nb'}])await assert.rejects(service.objects(query));
 for(const baseUrl of ['https://foreign/api','//foreign/api','/x/../api','/x%2fapi','/x\\api'])assert.throws(()=>createHttpSemanticDataService({baseUrl}),/同源/);
 assert.equal(calls.length,3);
});
test('semantic DTO validation rejects substituted model, ID, revision, duplicate records, incomplete pages and private extra fields',async()=>{
 for(const value of [{...object,objectId:'foreign'},{...object,revision:1},{...object,model:{...model,digest:'invalid'}},{...object,workspaceId:'private'},{...object,values:{secret:null}}])await assert.rejects(createHttpSemanticDataService({fetch:async()=>json(value)}).object('设备 A',2),e=>e.code==='INVALID_SEMANTIC_RESPONSE');
 for(const value of [{...page([object]),model:{...model,modelId:'other'}},{...page([object]),items:[{...object,model:{...model,version:'2'}}]},{...page([object]),pagination:{page:1,pageSize:20,total:2,totalPages:1}},page([object,object]),{...page([object]),dataRevision:'2'}])await assert.rejects(createHttpSemanticDataService({fetch:async()=>json(value)}).objects({modelId:'supply',version:'1',dataRevision:'1'}),e=>e.code==='INVALID_SEMANTIC_RESPONSE');
 assert.deepEqual(await createHttpSemanticDataService({fetch:async()=>json(relation)}).relation('supply-1',1),relation);
 assert.equal(await createHttpSemanticDataService({fetch:async()=>json(null)}).object('missing'),null);
});
test('L-01 scoped object and relation detail reads add exact type parameters and reject an unrequested type',async()=>{
 const calls=[],service=createHttpSemanticDataService({fetch:async url=>{calls.push(url);return json(url.includes('/relations/')?relation:{...object,typeId:'device',revision:Number(new URL(url,'http://local').searchParams.get('revision')??2)});}});
 assert.deepEqual(await service.object('设备 A',2,undefined,{typeId:'device'}),{...object,typeId:'device',revision:2});
 assert.equal(calls.at(-1),'/metaontoos-platform/semantic-data-api/objects/%E8%AE%BE%E5%A4%87%20A?revision=2&typeId=device');
 assert.deepEqual(await service.relation('supply-1',1,undefined,{ownerTypeId:'supplies'}),relation);
 assert.equal(calls.at(-1),'/metaontoos-platform/semantic-data-api/relations/supply-1?revision=1&ownerTypeId=supplies');
 await assert.rejects(createHttpSemanticDataService({fetch:async()=>json({...object,typeId:'workshop'})}).object('设备 A',2,undefined,{typeId:'device'}),e=>e.code==='INVALID_SEMANTIC_RESPONSE');
});
test('L-01 malformed detail read scopes are rejected before any network request',async()=>{
 let calls=0;const service=createHttpSemanticDataService({fetch:async()=>{calls++;return json(object);}});
 for(const scope of [{typeId:''},{typeId:'device/1'},{typeId:' device'},{typeId:'device',ownerTypeId:'site'},{ownerTypeId:'device'},{},null,[],'device'])await assert.rejects(service.object('设备 A',2,undefined,scope),/读取范围无效/);
 for(const scope of [{ownerTypeId:''},{ownerTypeId:'supply/1'},{ownerTypeId:'supplies',typeId:'device'},{typeId:'supplies'},{},null,[]])await assert.rejects(service.relation('supply-1',2,undefined,scope),/读取范围无效/);
 assert.equal(calls,0);
});
test('semantic transport retains authorization/revision/unavailable errors, aborts, and rejects oversized or invalid response bodies',async()=>{
 for(const status of [401,403,409,503])await assert.rejects(createHttpSemanticDataService({fetch:async()=>new Response(JSON.stringify({code:'SEMANTIC_FAILURE',message:'读取失败'}),{status})}).status(),e=>e.status===status&&e.code==='SEMANTIC_FAILURE');
 for(const response of [new Response('{}',{headers:{'Content-Length':String(2*1024*1024+1)}}),new Response('x'.repeat(2*1024*1024+1)),new Response('{}',{headers:{'Content-Type':'text/html'}})])await assert.rejects(createHttpSemanticDataService({fetch:async()=>response}).status());
 let calls=0;const controller=new AbortController();controller.abort();await assert.rejects(createHttpSemanticDataService({fetch:async()=>{calls++;return json(null);}}).catalog(controller.signal),e=>e.name==='AbortError');assert.equal(calls,0);
});
test('public identifiers are bounded Unicode UTF-16 units and reject C1 controls before transport',async()=>{
 let calls=0;const service=createHttpSemanticDataService({fetch:async()=>{calls++;return json(null);}});
 for(const identifier of ['a\u0085b','\ud800','%2F','a/b','a\\b','😀'.repeat(65)])await assert.rejects(service.object(identifier));
 assert.equal(calls,0);assert.equal(await service.object('😀'.repeat(64)),null);assert.equal(calls,1);
});
test('path queries are bounded GET reads with exact model and endpoint parameters',async()=>{
 const from={...object,objectId:'设备 A'},to={...object,objectId:'车间 B'};
 const edge={...relation,relationId:'located',typeId:'located-in',participants:[{roleId:'from',objectId:'设备 A',objectRevision:2},{roleId:'to',objectId:'车间 B',objectRevision:2}]};
 const value={engine:'neo4j',model,dataRevision:'1',authorizationRevision:'a1',paths:[{objects:[from,to],relations:[edge]}],truncated:false,limits:{maxDepth:3,limit:10}};
 const calls=[],service=createHttpSemanticDataService({fetch:async(url,init)=>{calls.push({url,init});const params=new URL(url,'http://local').searchParams;return json({...value,limits:{maxDepth:Number(params.get('maxDepth')??3),limit:Number(params.get('limit')??10)}});}});
 assert.deepEqual(await service.paths({modelId:'supply',version:'1',from:'设备 A',to:'车间 B'}),value);
 assert.equal(calls[0].url,'/metaontoos-platform/semantic-data-api/paths?modelId=supply&version=1&from=%E8%AE%BE%E5%A4%87+A&to=%E8%BD%A6%E9%97%B4+B');
 assert.equal(calls[0].init.method,'GET');
 await service.paths({modelId:'supply',version:'1',from:'设备 A',to:'车间 B',maxDepth:4,limit:20,dataRevision:'1'});
 assert.equal(calls[1].url,'/metaontoos-platform/semantic-data-api/paths?modelId=supply&version=1&from=%E8%AE%BE%E5%A4%87+A&to=%E8%BD%A6%E9%97%B4+B&maxDepth=4&limit=20&dataRevision=1');
 for(const query of [{modelId:'supply',version:'1',from:'A',to:'A'},{modelId:'supply',version:'1',from:'A',to:'B',maxDepth:5},{modelId:'supply',version:'1',from:'A',to:'B',limit:21}])await assert.rejects(service.paths(query));
 assert.equal(calls.length,2);
});
test('absent object and relation details are 404s that read as null, other failures still reject',async()=>{
 const missing=()=>new Response(JSON.stringify({message:'对象不存在。',code:'NOT_FOUND'}),{status:404});
 const detail=createHttpSemanticDataService({fetch:async()=>missing()});
 assert.equal(await detail.object('missing'),null);
 assert.equal(await detail.relation('missing'),null);
 await assert.rejects(createHttpSemanticDataService({fetch:async()=>new Response(JSON.stringify({message:'暂不可用',code:'SEMANTIC_UNAVAILABLE'}),{status:503})}).object('missing'),e=>e.status===503&&e.code==='SEMANTIC_UNAVAILABLE');
});
