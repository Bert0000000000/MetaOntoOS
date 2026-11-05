import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpDataMappingService} from '../src/services/http-data-mapping-service.ts';
import {mappingId,model,plan,context,run,outcome} from './mapping-fixture.mjs';
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
test('mapping consumer uses exact same-origin routes, preflight identity and revision-only explicit actions',async()=>{
 const calls=[],service=createHttpDataMappingService({fetch:async(url,init)=>{calls.push({url,init});return json(url.endsWith('/context')?context:url.includes('?')?{items:[run],page:1,pageSize:20,total:1}:url.endsWith('/apply')?outcome:run);}});
 assert.deepEqual(await service.context(),context);assert.deepEqual((await service.runs()).items,[run]);assert.deepEqual(await service.check({requestId:mappingId,plan}),run);assert.deepEqual(await service.apply(mappingId,{revision:0}),outcome);
 assert.equal(calls[1].url,'/metaontoos-platform/semantic-data-api/mapping/runs?page=1&pageSize=20');assert.deepEqual(JSON.parse(calls[3].init.body),{revision:0});assert.ok(calls.every(c=>c.init.credentials==='same-origin'&&c.init.cache==='no-store'&&c.init.redirect==='error'&&!new Headers(c.init.headers).has('Authorization')));
 await assert.rejects(service.check({requestId:mappingId,plan,rows:[]}));await assert.rejects(service.apply(mappingId,{revision:0,values:{}}));await assert.rejects(service.runs({page:0}));assert.equal(calls.length,4);
 for(const baseUrl of ['https://evil/api','//evil','/a/../b','/a%2fb'])assert.throws(()=>createHttpDataMappingService({baseUrl}));
});
test('mapping plans accept exactly one identity form and preserve composite order',async()=>{
 const compositePlan={datasetId:plan.datasetId,sourceRunId:plan.sourceRunId,model:plan.model,typeId:plan.typeId,identityColumnIds:['warehouse','material'],fields:plan.fields},compositeRun={...run,plan:compositePlan};
 let sent;const service=createHttpDataMappingService({fetch:async(_url,init)=>{sent=JSON.parse(init.body);return json(compositeRun);}});
 await service.check({requestId:mappingId,plan:compositePlan});assert.deepEqual(sent.plan.identityColumnIds,['warehouse','material']);
 for(const bad of [{...compositePlan,identityColumnId:'warehouse'},{...compositePlan,identityColumnIds:[]},{...compositePlan,identityColumnIds:['warehouse','warehouse']},{...compositePlan,identityColumnIds:Array.from({length:9},(_,i)=>'column-'+i)}])await assert.rejects(service.check({requestId:mappingId,plan:bad}));
});
test('mapping plans carry relation property columns and context exposes declared relation properties',async()=>{
 const values=[{propertyId:'quantity',columnId:'quantity',conversion:'number'},{propertyId:'effective',columnId:'effective',conversion:'date'}];
 const binding={relationId:'bom',foreignKeyColumnId:'material',targetTypeId:'material',targetIdentityColumnId:'material-key',values};
 const relationPlan={...plan,relations:[binding]},relationRun={...run,plan:relationPlan};
 const relationContext={...context,targets:[{...context.targets[0],relationTypes:[{id:'bom',properties:[{id:'quantity',kind:'number',required:true},{id:'effective',kind:'date',required:false}],roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:['material'],min:1,max:1}]}]}]};
 let sent;
 const service=createHttpDataMappingService({fetch:async(url,init)=>{if(String(url).endsWith('/context'))return json(relationContext);sent=JSON.parse(init.body);return json(relationRun);}});
 assert.deepEqual((await service.context()).targets[0].relationTypes[0].properties,[{id:'quantity',kind:'number',required:true},{id:'effective',kind:'date',required:false}]);
 await service.check({requestId:mappingId,plan:relationPlan});
 assert.deepEqual(sent.plan.relations[0].values,values);
 for(const bad of [
  {...binding,values:[{propertyId:'quantity',columnId:'quantity',conversion:'nope'}]},
  {...binding,values:[values[0],values[0]]},
  {...plan,relations:[{...binding,extra:true}]},
 ])await assert.rejects(service.check({requestId:mappingId,plan:bad}));
});
test('mapping DTOs reject substituted run/model/page/outcome and private fields',async()=>{
 for(const value of [{...run,id:'22222222-2222-4222-8222-222222222222'},{...run,operationId:'other'},{...run,plan:{...plan,model:{...model,digest:'bad'}}},{...run,source:{...run.source,keyDigest:'private'}},{...run,summary:{...run.summary,validRows:3}},{...run,canAct:'yes'}])await assert.rejects(createHttpDataMappingService({fetch:async()=>json(value)}).run(mappingId),e=>e.code==='INVALID_DATA_MAPPING_RESPONSE');
 for(const value of [{...outcome,operationId:'other'},{...outcome,receipt:{...outcome.receipt,revision:2}},{...outcome,receipt:{...outcome.receipt,kind:'putObject'}}]){let calls=0;const result=await createHttpDataMappingService({fetch:async()=>{calls++;return json(value);}}).apply(mappingId,{revision:0});assert.deepEqual(result,{state:'unknown',operationId:'mapping-'+mappingId,reconciliationRequired:true});assert.equal(calls,1);}
 await assert.rejects(createHttpDataMappingService({fetch:async()=>json({items:[run],page:2,pageSize:20,total:1})}).runs());
 await assert.rejects(createHttpDataMappingService({fetch:async()=>json({...run,plan:{...plan,typeId:'other'}})}).check({requestId:mappingId,plan}));
});
test('mapping preserves explicit HTTP failures and uncertain dispatched actions without retry, and bounds bodies',async()=>{
 for(const status of [401,403,409,503])await assert.rejects(createHttpDataMappingService({fetch:async()=>json({code:'DENIED',message:'权限已变化'},status)}).apply(mappingId,{revision:0}),e=>e.status===status&&e.code==='DENIED');
 let calls=0;assert.equal((await createHttpDataMappingService({fetch:async()=>{calls++;throw Error('lost');}}).apply(mappingId,{revision:0})).state,'unknown');assert.equal(calls,1);
 for(const response of [new Response('{}',{headers:{'Content-Type':'text/html'}}),new Response('x'.repeat(2*1024*1024+1))])await assert.rejects(createHttpDataMappingService({fetch:async()=>response}).context());
 const abort=new AbortController();abort.abort();await assert.rejects(createHttpDataMappingService({fetch:async()=>{throw Error('must not dispatch');}}).context(abort.signal),e=>e.name==='AbortError');
});
test('empty blocked runs retain their row-zero EMPTY_INPUT issue and known HTTP failures survive invalid error bodies',async()=>{
 const empty={...run,status:'blocked',source:{...run.source,rowCount:0},summary:{totalRows:0,validRows:0,issueCount:1,createCount:0,updateCount:0},issues:[{row:0,code:'EMPTY_INPUT',message:'输入为空'}]};
 assert.deepEqual(await createHttpDataMappingService({fetch:async()=>json(empty)}).run(mappingId),empty);
 for(const status of [401,403,409,503])await assert.rejects(createHttpDataMappingService({fetch:async()=>new Response('upstream error',{status,headers:{'Content-Type':'text/html'}})}).apply(mappingId,{revision:0}),e=>e.status===status);
 const abort=Object.assign(Error('account generation ended'),{name:'AbortError'});await assert.rejects(createHttpDataMappingService({fetch:async()=>{throw abort;}}).apply(mappingId,{revision:0}),e=>e.name==='AbortError');
});
test('known operation evidence survives lagging run and list reads for the current service only',async()=>{
 for(const receipt of [outcome,{state:'unknown',operationId:run.operationId,reconciliationRequired:true}]){
  const s=createHttpDataMappingService({fetch:async url=>json(url.endsWith('/apply')?receipt:url.includes('?')?{items:[run],page:1,pageSize:20,total:1}:run)});await s.apply(mappingId,{revision:0});assert.equal((await s.run(mappingId)).status,receipt.state);assert.equal((await s.runs()).items[0].status,receipt.state);
  assert.equal((await createHttpDataMappingService({fetch:async()=>json(run)}).run(mappingId)).status,'ready','new identity service has no prior receipt cache');
 }
});

test('mapping run queries carry a canonical asset scope and reject malformed identities',async()=>{
 const urls=[],assetId='a'.repeat(64)+'.t.'+Buffer.from('sheet','utf8').toString('base64url');
 const service=createHttpDataMappingService({fetch:async url=>{urls.push(String(url));return json({items:[],page:1,pageSize:20,total:0});}});
 assert.deepEqual((await service.runs({assetId})).items,[]);
 assert.ok(urls[0].includes('assetId='+encodeURIComponent(assetId)));
 await assert.rejects(service.runs({assetId:'bad'}));await assert.rejects(service.runs({assetId:'?x=1'}));assert.equal(urls.length,1);
});

test('coverage queries bound asset identities and validate the returned summary',async()=>{
 const urls=[],assetId='a'.repeat(64)+'.t.'+Buffer.from('sheet','utf8').toString('base64url');
 const service=createHttpDataMappingService({fetch:async url=>{urls.push(String(url));return json({items:[{assetId,typeId:'product',status:'blocked',issueCount:2,updatedAt:'2026-10-26T03:27:39.000Z'}]});}});
 assert.equal((await service.coverage([assetId])).items[0].issueCount,2);
 assert.ok(urls[0].includes('assetIds='+encodeURIComponent(assetId)));
 await assert.rejects(service.coverage([]));await assert.rejects(service.coverage([assetId,'bad']));assert.equal(urls.length,1);
});

test('mapping transport accepts additive transforms and rejects malformed ones before dispatch',async()=>{
 const numeric={...plan,fields:[{propertyId:'name',columnId:'name',conversion:'number',defaultValue:0,lookup:[{from:'1',to:'100'}],unitScale:{factor:0.01,offset:1,from:'分',to:'元'}}]};
 let calls=0;const ok=createHttpDataMappingService({fetch:async()=>{calls++;return json({...run,plan:numeric});}});
 assert.deepEqual((await ok.check({requestId:mappingId,plan:numeric})).plan,numeric);
 const bad=[
  {...numeric,fields:[{...numeric.fields[0],unitScale:{factor:0}}]},
  {...numeric,fields:[{...numeric.fields[0],lookup:[{from:'1',to:'2'},{from:'1',to:'3'}]}]},
  {...numeric,fields:[{...numeric.fields[0],defaultValue:'0'}]},
  {...numeric,fields:[{...numeric.fields[0],lookup:[{from:'1',to:'x',extra:true}]}]},
  {...plan,fields:[{propertyId:'name',columnId:'name',conversion:'string',unitScale:{factor:2}}]},
 ];
 for(const badPlan of bad)await assert.rejects(createHttpDataMappingService({fetch:async()=>json(run)}).check({requestId:mappingId,plan:badPlan}));
 assert.equal(calls,1);
});
