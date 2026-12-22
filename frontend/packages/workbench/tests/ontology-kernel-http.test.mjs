import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHttpOntologyKernelService} from '../src/services/http-ontology-kernel-service.ts';

const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[{id:'名称',kind:'string',required:true}]}],relationTypes:[]};
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const digest=createHash('sha256').update(canonical(definition)).digest('hex');
const record={definition,digest,revision:1,status:'draft'};
const item={modelId:definition.modelId,version:'1',digest,revision:1,status:'draft',active:false};
const directory={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[item],pagination:{page:1,pageSize:20,total:1,totalPages:1}};
const command=()=>({operationId:'save-1',expectedRevision:0,kind:'saveModel',payload:structuredClone(definition)});
const receipt=(cmd=command())=>({state:'committed',operationId:cmd.operationId,receipt:{kind:cmd.kind,entityId:cmd.payload.modelId,revision:cmd.expectedRevision+1}});
const json=(v,options={})=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'},...options});

test('model client reads exact same-origin model identities, revisions, check and directory with session fetch',async()=>{
 const calls=[],service=createHttpOntologyKernelService({fetch:async(url,init)=>{calls.push({url,init});return json(url.endsWith('/check')?{model:{modelId:definition.modelId,version:'1',digest},revision:1,status:'draft',valid:true,issues:[]}:url.includes('/versions/')?record:directory);}});
 assert.deepEqual(await service.models({}),directory);
 assert.deepEqual(await service.model(definition.modelId,'1',1),record);
 assert.equal((await service.checkModel(definition.modelId,'1',1)).valid,true);
 assert.match(calls[1].url,/models\/%E4%BE%9B%E5%BA%94%E6%A8%A1%E5%9E%8B\/versions\/1\?revision=1$/);
 assert.equal(calls[2].init.body,'{"expectedRevision":1}');
 assert.ok(calls.every(c=>c.init.credentials==='same-origin'&&c.init.cache==='no-store'&&c.init.redirect==='error'&&!new Headers(c.init.headers).has('Authorization')));
 for(const baseUrl of ['https://other/api','//other/api','/x/../api','/x%2fapi','/x//api'])assert.throws(()=>createHttpOntologyKernelService({baseUrl}),/同源/);
 for(const query of [{page:0},{pageSize:51},{workspaceId:'forbidden'},{dataRevision:'01'}])await assert.rejects(service.models(query));
 assert.equal(calls.length,3);
});

test('model client rejects wrong identity, revision, canonical digest, extra fields and invalid structured definitions',async()=>{
 for(const value of [{...record,definition:{...definition,version:'2'}},{...record,revision:2},{...record,digest:'a'.repeat(64)},{...record,workspaceId:'secret'},{...record,definition:{...definition,objectTypes:[{id:'产品',properties:[{id:'x',kind:'date',required:true}]}]}}])await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json(value)}).model(definition.modelId,'1',1),e=>e.code==='INVALID_MODEL_RESPONSE');
 assert.equal(await createHttpOntologyKernelService({fetch:async()=>json(null)}).model('missing','1'),null);
 for(const value of [{...directory,items:[item,item]}, {...directory,items:[{...item,active:true}]},{...directory,items:[{...item,principalId:'secret'}]},{...directory,pagination:{...directory.pagination,total:2}},{...directory,dataRevision:'2'}])await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json(value)}).models({dataRevision:'1'}));
});

test('the model directory accepts an optional strict workspaceActive marker without changing the legacy shape',async()=>{
 const published={...item,status:'published',active:true};
 const directoryFor=items=>({...directory,items,pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
 const read=items=>createHttpOntologyKernelService({fetch:async()=>json(directoryFor(items))}).models({});
 assert.equal((await read([published])).items[0].active,true,'legacy entries without the marker still validate');
 assert.equal((await read([{...published,activeInModel:true,workspaceActive:true}])).items[0].workspaceActive,true,'the full new backend shape is accepted');
 const other={...published,modelId:'其他模型',version:'9'};
 // The markers are strict: non-boolean, disagreement with `active`, or more than one workspace
 // marker per page is an invalid directory rather than a silently mis-selected current model.
 for(const items of [
  [{...published,workspaceActive:'yes'}],
  [{...published,workspaceActive:true,active:false}],
  [{...published,activeInModel:false}],
  [{...published,activeInModel:'yes'}],
  [{...published,workspaceActive:true},{...other,workspaceActive:true}],
 ])await assert.rejects(read(items),e=>e.code==='INVALID_MODEL_RESPONSE',JSON.stringify(items));
});

test('the model directory accepts optional ADR 0024 type identity/name fields but rejects malformed ones',async()=>{
 const published={...item,status:'published',active:true};
 const directoryFor=items=>({...directory,items,pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
 const read=items=>createHttpOntologyKernelService({fetch:async()=>json(directoryFor(items))}).models({});
 const named=await read([{...published,objectTypeId:'ot-mfg-0001',objectTypeName:'制造·设备台账 0001'}]);
 assert.equal(named.items[0].objectTypeName,'制造·设备台账 0001');
 assert.equal(named.items[0].objectTypeId,'ot-mfg-0001');
 for(const extra of [{objectTypeId:'bad%id'},{objectTypeId:''},{objectTypeName:''},{objectTypeName:'x'.repeat(257)},{objectTypeName:42}])await assert.rejects(read([{...published,...extra}]),e=>e.code==='INVALID_MODEL_RESPONSE',JSON.stringify(extra));
});

test('digest-matching model reads reject non-string property kind enums',async()=>{
 for(const kind of [['string'],['number'],['boolean'],[['string']],null,true,1]){
  const malformed=structuredClone(definition);malformed.objectTypes[0].properties[0].kind=kind;
  const signed={...record,definition:malformed,digest:createHash('sha256').update(canonical(malformed)).digest('hex')};
  await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json(signed)}).model(definition.modelId,'1',1),e=>e.code==='INVALID_MODEL_RESPONSE');
 }
});

test('non-string property kinds fail local command preflight before HTTP dispatch',async()=>{
 let calls=0;const service=createHttpOntologyKernelService({fetch:async()=>{calls++;return json(receipt());}});
 for(const kind of [['string'],['number'],['boolean']]){const malformed=command();malformed.payload.objectTypes[0].properties[0].kind=kind;await assert.rejects(service.command(malformed),/属性/);}
 assert.equal(calls,0);assert.equal((await service.command(command())).state,'committed');assert.equal(calls,1);
});

test('activateModel command is accepted with a target revision receipt independent of expectedRevision',async()=>{
 let sent;const service=createHttpOntologyKernelService({fetch:async(_url,init)=>{sent=JSON.parse(init.body);return json({state:'committed',operationId:'act-1',receipt:{kind:'activateModel',entityId:definition.modelId,revision:7}});}});
 const activate={operationId:'act-1',expectedRevision:2,kind:'activateModel',payload:{modelId:definition.modelId,version:'1'}};
 assert.deepEqual(await service.command(activate),{state:'committed',operationId:'act-1',receipt:{kind:'activateModel',entityId:definition.modelId,revision:7}});
 assert.deepEqual(sent,activate);
 for(const bad of [{...activate,payload:{...activate.payload,digest:'a'.repeat(64)}},{...activate,payload:{modelId:definition.modelId}},{...activate,payload:{modelId:definition.modelId,version:'1',selection:'x'}},{...activate,expectedRevision:-1}])await assert.rejects(service.command(bad));
 for(const value of [{kind:'publishModel',entityId:definition.modelId,revision:7},{kind:'activateModel',entityId:'other',revision:7}])assert.deepEqual(await createHttpOntologyKernelService({fetch:async()=>json({state:'committed',operationId:'act-1',receipt:value})}).command(activate),{state:'unknown',operationId:'act-1',reconciliationRequired:true});
});

test('republishing accepts the idempotent already receipt without treating it as a newer revision',async()=>{
 const publish={operationId:'pub-1',expectedRevision:3,kind:'publishModel',payload:{modelId:definition.modelId,version:'1'}};
 const result={state:'committed',operationId:'pub-1',receipt:{kind:'publishModel',entityId:definition.modelId,revision:3},already:true};
 assert.deepEqual(await createHttpOntologyKernelService({fetch:async()=>json(result)}).command(publish),result);
 for(const bad of [{...result,receipt:{...result.receipt,revision:4}},{...result,already:false},{...result,state:'committed',already:true,extra:true}])assert.deepEqual(await createHttpOntologyKernelService({fetch:async()=>json(bad)}).command(publish),{state:'unknown',operationId:'pub-1',reconciliationRequired:true});
});

test('operation reads without a retained command reject coerced non-string receipt kind enums',async()=>{
 for(const kind of [['saveModel'],['publishModel'],['activateModel']]){
  const value={operationId:'save-1',principalId:'account',digest:'b'.repeat(64),result:{...receipt(),receipt:{...receipt().receipt,kind}}};
  await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json(value)}).operation('save-1'),e=>e.code==='INVALID_MODEL_RESPONSE');
 }
});

test('checks bind expected revision and reject inconsistent validity, version and private fields',async()=>{
 const check={model:{modelId:definition.modelId,version:'1',digest},revision:1,status:'draft',valid:true,issues:[]};
 for(const value of [{...check,revision:2},{...check,model:{...check.model,version:'2'}},{...check,issues:[{code:'CARDINALITY'}]},{...check,issues:[{code:'x',message:'private'}]},{...check,workspaceId:'private'}])await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json(value)}).checkModel(definition.modelId,'1',1));
});

test('submitted commands freeze payload and idempotency ID; known outcomes retain identity',async()=>{
 let release;const calls=[],cmd=command(),service=createHttpOntologyKernelService({fetch:async(_url,init)=>{calls.push(init.body);return new Promise(resolve=>{release=()=>resolve(json(receipt()));});}});
 const pending=service.command(cmd);cmd.payload.objectTypes[0].id='mutated';await Promise.resolve();release();
 assert.equal((await pending).operationId,'save-1');assert.equal(JSON.parse(calls[0]).payload.objectTypes[0].id,'产品');
 await assert.rejects(service.command(cmd),/同一操作/);assert.equal(calls.length,1);
 for(const state of ['rejected','conflict']){const value={state,operationId:'save-1',code:'REVISION_CONFLICT',...(state==='conflict'?{actualRevision:4}:{})};assert.deepEqual(await createHttpOntologyKernelService({fetch:async()=>json(value)}).command(command()),value);}
});

test('mismatched receipts and uncertain network or HTTP responses remain unknown, never successful or falsely rejected',async()=>{
 const good=receipt();
 for(const value of [{...good,operationId:'other'},{...good,receipt:{...good.receipt,kind:'publishModel'}},{...good,receipt:{...good.receipt,entityId:'other'}},{...good,receipt:{...good.receipt,revision:2}},{...good,principalId:'secret'}])assert.deepEqual(await createHttpOntologyKernelService({fetch:async()=>json(value)}).command(command()),{state:'unknown',operationId:'save-1',reconciliationRequired:true});
 for(const fetch of [async()=>{throw Error('network');},async()=>new Response('broken')])assert.equal((await createHttpOntologyKernelService({fetch}).command(command())).state,'unknown');
});

test('operation reconciliation accepts only matching original model command receipt; absent markers remain absent',async()=>{
 let mode='unknown';const cmd=command(),service=createHttpOntologyKernelService({fetch:async url=>url.endsWith('/commands')?json({state:'unknown',operationId:cmd.operationId,reconciliationRequired:true}):json(mode==='absent'?null:{operationId:cmd.operationId,principalId:'account',digest:'b'.repeat(64),result:mode==='bad'?{...receipt(),receipt:{...receipt().receipt,revision:2}}:receipt()})});
 await service.command(cmd);assert.equal((await service.operation(cmd.operationId)).result.operationId,cmd.operationId);mode='bad';await assert.rejects(service.operation(cmd.operationId));mode='absent';assert.equal(await service.operation(cmd.operationId),null);
});

test('bounded model reads reject body/header overflow, invalid content types, denied reads and pre-abort without transport',async()=>{
 for(const response of [new Response('{}',{headers:{'Content-Length':String(2*1024*1024+1)}}),new Response('x'.repeat(2*1024*1024+1)),new Response('{}',{headers:{'Content-Type':'text/html'}})])await assert.rejects(createHttpOntologyKernelService({fetch:async()=>response}).models({}));
 await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json({code:'FORBIDDEN',message:'无权限'},{status:403})}).models({}),e=>e.status===403&&e.code==='FORBIDDEN');
 let calls=0;const service=createHttpOntologyKernelService({fetch:async()=>{calls++;return json(null);}}),abort=new AbortController();abort.abort();await assert.rejects(service.model('产品','1',undefined,abort.signal));
 for(const identifier of ['a\u0085b','\ud800','%2F','a/b','😀'.repeat(65)])await assert.rejects(service.model(identifier,'1'));
 const allowed=command();allowed.operationId='save-allowed';allowed.payload.objectTypes=Array.from({length:4000},(_,i)=>({id:'type-'+i,properties:[]}));await service.command(allowed);assert.equal(calls,1);
 const oversized=command();oversized.operationId='save-oversized';oversized.payload.objectTypes=Array.from({length:9000},(_,i)=>({id:'type-'+i,name:'x'.repeat(600),properties:[]}));await assert.rejects(service.command(oversized),/4 MiB/);assert.equal(calls,1);
});

test('active model client uses the workspace-bound published record and treats a missing pointer as no active model', async () => {
 const published={...record,status:'published'};
 const service=createHttpOntologyKernelService({fetch:async url=>{assert.match(url,/\models\/active$/);return json(published);}});
 assert.deepEqual(await service.activeModel(),published);
 const missing=createHttpOntologyKernelService({fetch:async()=>json({message:'missing'},{status:404})});
 assert.equal(await missing.activeModel(),null);
 const malformed=createHttpOntologyKernelService({fetch:async()=>json({...record,status:'draft'})});
 await assert.rejects(malformed.activeModel(),e=>e.code==='INVALID_MODEL_RESPONSE');
});
test('an absent operation is a 404 that reads as null while a 200 null body still reads as null',async()=>{
 const absent=createHttpOntologyKernelService({fetch:async()=>new Response(JSON.stringify({message:'操作记录不存在。',code:'NOT_FOUND'}),{status:404})});
 assert.equal(await absent.operation('save-1'),null);
 assert.equal(await createHttpOntologyKernelService({fetch:async()=>json(null)}).operation('save-1'),null);
 await assert.rejects(createHttpOntologyKernelService({fetch:async()=>new Response(JSON.stringify({message:'暂不可用',code:'SEMANTIC_UNAVAILABLE'}),{status:503})}).operation('save-1'),e=>e.status===503&&e.code==='SEMANTIC_UNAVAILABLE');
});

test('model client serializes an exact modelId scope for per-type version history and rejects malformed filters',async()=>{
 const scoped={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[{...item,modelId:'ot-mfg-0001'}],pagination:{page:2,pageSize:20,total:21,totalPages:2}};
 const calls=[];
 const service=createHttpOntologyKernelService({fetch:async(url,init)=>{calls.push({url,init});return json(scoped);}});
 const result=await service.models({modelId:'ot-mfg-0001',page:2,pageSize:20});
 assert.deepEqual(result,scoped);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'/metaontoos-platform/ontology-kernel-api/models?page=2&pageSize=20&modelId=ot-mfg-0001');
 assert.equal(calls[0].init.credentials,'same-origin');
 for(const query of [{modelId:'..'},{modelId:''},{modelId:'a%20b'},{modelId:12}])await assert.rejects(service.models(query));
  assert.equal(calls.length,1,'invalid filters are rejected before any request');
});

test('active model overview reads one pinned batch and rejects mismatched digests, duplicates and extra fields',async()=>{
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[{model:{modelId:definition.modelId,version:'1',digest},revision:1,definition}]};
 const calls=[];
 const service=createHttpOntologyKernelService({fetch:async(url,init)=>{calls.push({url,init});return json(overview);}});
 assert.deepEqual(await service.activeModelOverview(),overview);
 assert.equal(calls.length,1);
 assert.match(calls[0].url,/\/models\/active-overview$/);
 assert.equal(calls[0].init.method,'GET');
 assert.equal(calls[0].init.body,undefined);
 assert.equal(calls[0].init.credentials,'same-origin');
 for(const value of [
  {...overview,engine:'other'},
  {...overview,workspaceId:'secret'},
  {...overview,models:[overview.models[0],overview.models[0]]},
  {...overview,models:[{...overview.models[0],revision:0}]},
  {...overview,models:[{...overview.models[0],principalId:'secret'}]},
  {...overview,models:[{...overview.models[0],model:{...overview.models[0].model,digest:'a'.repeat(64)}}]},
  {...overview,models:[{...overview.models[0],model:{...overview.models[0].model,version:'2'}}]},
  {...overview,models:[{...overview.models[0],definition:{...definition,relationTypes:[{id:'bad'}]}}]},
 ])await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json(value)}).activeModelOverview(),e=>e.code==='INVALID_MODEL_RESPONSE',JSON.stringify(value).slice(0,200));
 await assert.rejects(createHttpOntologyKernelService({fetch:async()=>json({message:'繁忙',code:'RATE_LIMITED'},{status:429})}).activeModelOverview(),e=>e.status===429&&e.code==='RATE_LIMITED');
});

test('structured 4xx command refusals are definitive rejected outcomes while ambiguous failures stay unknown',async()=>{
 for(const status of [400,401,403,404,405,409,411,413,414,415,422,429]){
  const result=await createHttpOntologyKernelService({fetch:async()=>json({code:'E_'+status,message:'refused'},{status})}).command(command());
  assert.deepEqual(result,{state:'rejected',operationId:'save-1',code:'E_'+status},String(status));
 }
 for(const status of [408,425,500,502,503,504]){
  const result=await createHttpOntologyKernelService({fetch:async()=>json({code:'E_'+status},{status})}).command(command());
  assert.equal(result.state,'unknown',String(status));
 }
 const unstructured=await createHttpOntologyKernelService({fetch:async()=>new Response('<html>denied</html>',{status:403,headers:{'Content-Type':'text/html'}})}).command(command());
 assert.equal(unstructured.state,'unknown','a non-JSON gateway refusal is not assumed to be a structured domain rejection');
 const noCode=await createHttpOntologyKernelService({fetch:async()=>json({message:'denied'},{status:403})}).command(command());
 assert.deepEqual(noCode,{state:'rejected',operationId:'save-1',code:'MODEL_API_UNAVAILABLE'});
});
