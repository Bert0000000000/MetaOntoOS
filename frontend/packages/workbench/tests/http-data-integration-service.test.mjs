import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpDataIntegrationService} from '../src/services/http-data-integration-service.ts';
import {sourceId,requestId,runId,datasetId,httpSource,sourceList,dataset,datasetDetail,datasetContract,contractCheck,contractDatasetDetail,run,inspection,pgSourceId,pgConfig,pgSource,pgSourceList,pgInspection,pgDiscovery,pgDataset,pgDatasetDetail,connectors,sloConfig,sloDatasetDetail,sloEvaluationResult,sloEvaluationList,httpConfig,sourceOperation,operationSource,operationInvokeResult,operationReceiptList,operationReceipt,operationReconcileResult,partitionDatasetId,partitionList,partitionBackfill,failedBackfill,partitionBackfillId,failedBackfillId} from './data-integration-fixtures.mjs';
const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
const sourceInput={name:httpSource.name,description:httpSource.description,status:httpSource.status,config:httpSource.config};
const datasetInput={name:dataset.name,description:dataset.description,status:dataset.status,sourceId,sourceRevision:1,mode:'live',fields:dataset.fields};

test('HTTP integration transports scoped routes, revisions and request IDs without caller identity',async()=>{
  const calls=[],abort=new AbortController();let answer=sourceList;
  const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,init});return response(answer);}});
  assert.equal((await service.sources(abort.signal)).allowedOrigins[0],'https://data.example.test');
  answer=httpSource;await service.createSource({...sourceInput,requestId},abort.signal);
  answer=inspection;await service.inspectSource(sourceId,{revision:1},abort.signal);
  answer=datasetDetail;await service.createDataset({...datasetInput,requestId},abort.signal);
  answer=run;await service.startRun(datasetId,{requestId,revision:0,kind:'query'},abort.signal);
  assert.deepEqual(calls.map(x=>[x.path,x.init.method]),[
    ['/metaontoos-platform/data-api/integration/sources','GET'],['/metaontoos-platform/data-api/integration/sources','POST'],
    ['/metaontoos-platform/data-api/integration/sources/'+sourceId+'/inspect','POST'],['/metaontoos-platform/data-api/integration/datasets','POST'],
    ['/metaontoos-platform/data-api/integration/datasets/'+datasetId+'/runs','POST']]);
  assert.deepEqual(JSON.parse(calls[4].init.body),{requestId,revision:0,kind:'query'});
  for(const {init} of calls){assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');assert.equal(init.signal,abort.signal);assert.equal(new Headers(init.headers).has('Authorization'),false);}
  await assert.rejects(service.startRun(datasetId,{requestId,revision:0,kind:'query',accountId:'other'}),/参数/);
});

test('PostgreSQL connector operations use scoped routes, credential references and explicit capability declarations',async()=>{
  const calls=[],answers={connectors,pgSourceList,pgSource,pgInspection,pgDiscovery,pgDatasetDetail};
  let answer=answers.connectors;
  const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:init.body?JSON.parse(init.body):undefined,method:init.method});return response(answer);}});
  const input={name:pgSource.name,description:pgSource.description,status:pgSource.status,connector:pgSource.connector,config:pgConfig};
  answer=answers.connectors;assert.deepEqual((await service.connectors()).items.map(item=>item.type).at(-1),'postgresql');
  answer=answers.pgSourceList;assert.equal((await service.postgresSources()).allowedTargets[0].port,56422);
  answer={connector:{type:'postgresql',version:1},config:pgConfig,capabilities:answers.pgSourceList.items[0].capabilities};
  assert.equal((await service.specPostgresConfig({config:pgConfig})).config.database,'postgres');
  answer=answers.pgSource;await service.createPostgresSource({...input,requestId});
  answer={...answers.pgSource,revision:2,check:null};await service.savePostgresSource(pgSourceId,{...input,revision:1});
  answer=answers.pgInspection;assert.equal((await service.checkPostgresSource(pgSourceId,{revision:1})).tables.length,2);
  answer=answers.pgDiscovery;assert.equal((await service.discoverPostgresSource(pgSourceId,{revision:1})).tables[0].name,'orders');
  answer=answers.pgDatasetDetail;assert.equal((await service.createDataset({name:pgDataset.name,description:pgDataset.description,status:pgDataset.status,sourceId:pgSourceId,sourceRevision:1,mode:'copy',fields:pgDataset.fields,postgres:pgDataset.postgres,requestId})).dataset.postgres.table,'orders');
  assert.deepEqual(calls.map(call=>[call.path,call.method]),[
    ['/metaontoos-platform/data-api/integration/connectors','GET'],
    ['/metaontoos-platform/data-api/integration/connectors/postgresql/sources','GET'],
    ['/metaontoos-platform/data-api/integration/connectors/postgresql/spec','POST'],
    ['/metaontoos-platform/data-api/integration/connectors/postgresql/sources','POST'],
    ['/metaontoos-platform/data-api/integration/connectors/postgresql/sources/'+pgSourceId,'PUT'],
    ['/metaontoos-platform/data-api/integration/connectors/postgresql/sources/'+pgSourceId+'/check','POST'],
    ['/metaontoos-platform/data-api/integration/connectors/postgresql/sources/'+pgSourceId+'/discover','POST'],
    ['/metaontoos-platform/data-api/integration/datasets','POST']]);
  assert.deepEqual(calls[2].body,{config:pgConfig});
  assert.equal(calls[3].body.config.auth.credentialRef,'pg-key');assert.equal(calls[3].body.config.password,undefined);
  assert.deepEqual(calls[5].body,{revision:1});assert.equal(calls[7].body.postgres.keyColumns[0],'id');
});

test('PostgreSQL readback rejects mismatched sources, revisions and unconfirmed capability snapshots',async()=>{
  const foreign=createHttpDataIntegrationService({fetch:async()=>response({...pgSource,id:'55555555-5555-4555-8555-555555555555'})});
  await assert.rejects(foreign.savePostgresSource(pgSourceId,{name:pgSource.name,description:pgSource.description,status:pgSource.status,connector:pgSource.connector,config:pgConfig,revision:1}),/不一致/);
  const stale=createHttpDataIntegrationService({fetch:async()=>response({...pgInspection,revision:0})});
  await assert.rejects(stale.checkPostgresSource(pgSourceId,{revision:1}),/无效/);
  const missingOperation=createHttpDataIntegrationService({fetch:async()=>response({...pgDiscovery,capabilities:{...pgDiscovery.capabilities,operations:{spec:true,check:true,discover:true,read:true}}})});
  await assert.rejects(missingOperation.discoverPostgresSource(pgSourceId,{revision:1}),/无效/);
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...pgDatasetDetail,dataset:{...pgDatasetDetail.dataset,postgres:undefined}})}).createDataset({name:pgDataset.name,description:pgDataset.description,status:pgDataset.status,sourceId:pgSourceId,sourceRevision:1,mode:'copy',fields:pgDataset.fields,postgres:pgDataset.postgres,requestId}),/无效/);
  for(const bad of [{...pgConfig,password:'inline-secret'},{...pgConfig,tls:{mode:'off'}},{...pgConfig,auth:{kind:'password'}}])await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({connector:{type:'postgresql',version:1},config:bad,capabilities:pgSource.capabilities})}).specPostgresConfig({config:bad}),/无效/);
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response(pgSource)}).savePostgresSource('not-a-uuid',{name:pgSource.name,description:pgSource.description,status:pgSource.status,connector:pgSource.connector,config:pgConfig,revision:1}),/参数/);
});

test('foreign entities, stale inspection and incomplete row pages are rejected before becoming visible',async()=>{
  for(const [operation,value] of [
    [s=>s.getDataset(datasetId),{...datasetDetail,dataset:{...dataset,id:'b'.repeat(64)}}],
    [s=>s.inspectSource(sourceId,{revision:1}),{...inspection,revision:0}],
    [s=>s.getRun(runId),{...run,id:requestId}],
    [s=>s.startRun(datasetId,{requestId,revision:0,kind:'query'}),{...run,requestId:sourceId}],
    [s=>s.rows(datasetId,{runId,page:2,pageSize:2}),{assetId:'asset-http',columns:datasetDetail.columns,rows:[],pagination:{page:2,pageSize:2,total:3,totalPages:2},scope:'original'}],
  ])await assert.rejects(operation(createHttpDataIntegrationService({fetch:async()=>response(value)})),/无效|不一致/);
});

test('source and dataset CAS saves require matching committed configuration and newer revisions',async()=>{
  const savedSource={...httpSource,name:'新名称',revision:2,check:null};
  let answer=savedSource;const service=createHttpDataIntegrationService({fetch:async()=>response(answer)});
  assert.equal((await service.saveSource(sourceId,{...sourceInput,name:' 新名称 ',revision:1})).revision,2);
  answer={...savedSource,revision:1};await assert.rejects(service.saveSource(sourceId,{...sourceInput,name:'新名称',revision:1}),/读回不一致/);
  answer={...datasetDetail,dataset:{...dataset,name:'别人的名称',revision:1}};
  await assert.rejects(service.saveDataset(datasetId,{...datasetInput,revision:0}),/读回不一致/);
});

test('network policy errors and non-JSON failures remain failures; abort and oversized streams never return data',async()=>{
  const denied=createHttpDataIntegrationService({fetch:async()=>new Response(JSON.stringify({code:'DATA_ORIGIN_NOT_APPROVED',message:'该 HTTP 目标尚未批准。'}),{status:403})});
  await assert.rejects(denied.inspectSource(sourceId,{revision:1}),e=>e.status===403&&e.code==='DATA_ORIGIN_NOT_APPROVED');
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>new Response('secret-private-stack',{status:500})}).sources(),e=>!e.message.includes('private'));
  const abort=new AbortController(),cancelled=createHttpDataIntegrationService({fetch:async()=>{abort.abort();return response(sourceList);}});
  await assert.rejects(cancelled.sources(abort.signal),e=>e.name==='AbortError');
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>new Response('{}',{headers:{'Content-Length':String(2*1024*1024+1)}})}).sources(),/过大/);
});

test('file import keeps its stable request association and rejects invalid or oversized input locally',async()=>{
  const calls=[],service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:JSON.parse(init.body)});return response({requestId,assetIds:['asset-one'],reusedAssets:0});}});
  const input={requestId,files:[{name:'orders.csv',base64:'aWQsYW1vdW50Cg=='}]};
  await service.importFiles(input);await service.importFiles(input);
  assert.deepEqual(calls.map(c=>c.body),[input,input]);
  await assert.rejects(service.importFiles({...input,files:[]}),/文件/);
  await assert.rejects(service.importFiles({...input,files:[{name:'orders.exe',base64:'YQ=='}]}),/文件/);
  await assert.rejects(service.importFiles({...input,files:[{name:'large.csv',base64:'A'.repeat(12*1024*1024)}]}),/文件|过大/);
  assert.equal(calls.length,2);
  assert.throws(()=>createHttpDataIntegrationService({baseUrl:'https://external.test/data'}),/同源/);
});

test('source readback accepts canonical URL and reordered JSON keys from PostgreSQL JSONB',async()=>{
  const canonical={...httpSource,config:{pagination:{kind:'none'},keyPath:'/id',recordsPath:'/items',auth:{kind:'none'},body:null,query:{},method:'GET',url:'https://data.example.test/'}};
  const service=createHttpDataIntegrationService({fetch:async()=>response(canonical)});
  assert.equal((await service.createSource({...sourceInput,config:{...sourceInput.config,url:'https://data.example.test'},requestId})).config.url,'https://data.example.test/');
});

test('integration row reads bind the exact HTTP asset identity and preserve the selected run query',async()=>{
  const answer={assetId:datasetId+'.t.5o6l5Y-j6K6w5b2V',columns:datasetDetail.columns,rows:[{row:21,values:['A21','0']}],pagination:{page:2,pageSize:20,total:21,totalPages:2},scope:'original'};
  let path;const service=createHttpDataIntegrationService({fetch:async url=>{path=url;return response(answer);}});
  assert.equal((await service.rows(datasetId,{runId,page:2,pageSize:20})).rows[0].values[1],'0');
  assert.equal(path,'/metaontoos-platform/data-api/integration/datasets/'+datasetId+'/rows?runId='+runId+'&page=2&pageSize=20');
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...answer,assetId:datasetId+'.t.foreign-sheet'})}).rows(datasetId,{runId,page:2,pageSize:20}),/无效|不一致/);
});

test('import readback accepts reuse references across several identical files without recounting assets',async()=>{
  const result={requestId,assetIds:['asset-one'],reusedAssets:4};
  const service=createHttpDataIntegrationService({fetch:async()=>response(result)});
  assert.equal((await service.importFiles({requestId,files:[{name:'one.csv',base64:'YQ=='}]})).assetIds.length,1);
});

test('source and inspection decoders reject incomplete JSON configuration and mismatched sample counts',async()=>{
  const missingBody={...httpSource,config:{...httpSource.config}};delete missingBody.config.body;
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...sourceList,items:[missingBody]})}).sources(),/无效|不一致/);
  await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...inspection,sampleCount:2})}).inspectSource(sourceId,{revision:1}),/无效|不一致/);
});

test('schedule slots carry stable request IDs and the due trigger is scoped to the host route',async()=>{
 const slot='2026-11-02T12:00:00.000Z',scheduledRequest='55555555-5555-4555-8555-555555555555';
 let answer={now:slot,items:[{datasetId,name:'定时副本',intervalMinutes:5,lastSuccessAt:null,nextDueAt:null,due:true,slot,dueAt:slot,requestId:scheduledRequest}]};
 const calls=[],service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,init});return response(answer);}});
 const list=await service.schedules();assert.equal(list.items[0].requestId,scheduledRequest);assert.equal(list.items[0].dueAt,slot);
 answer={...run,kind:'sync'};
 const input={datasetId,expectedDueAt:slot},started=await service.runSchedule(input);
 assert.equal(started.id,runId);
 assert.deepEqual(calls.map(call=>[call.path,call.init.method]),[
  ['/metaontoos-platform/data-api/integration/schedules','GET'],
  ['/metaontoos-platform/data-api/integration/schedules/run','POST']]);
 assert.deepEqual(JSON.parse(calls[1].init.body),input);
 await assert.rejects(service.runSchedule({datasetId,expectedDueAt:'not-a-date'}),/参数/);
 await assert.rejects(service.runSchedule({datasetId,workspaceId:'other'}),/参数/);
 assert.equal(calls.length,2);
});

test('dataset contract policy and approval controls are validated and sent only when provided',async()=>{
 const calls=[],answer={...datasetDetail,dataset:{...dataset,revision:1}};
 const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:init.body?JSON.parse(init.body):undefined});return response(answer);}});
 await service.saveDataset(datasetId,{...datasetInput,revision:0});
 assert.equal(Object.hasOwn(calls[0].body,'contract'),false);
 assert.equal(Object.hasOwn(calls[0].body,'acknowledgeBreakingContract'),false);
 assert.equal(Object.hasOwn(calls[0].body,'contractApprovalReason'),false);
 await service.saveDataset(datasetId,{...datasetInput,revision:0,contract:{compatPolicy:'additive'},acknowledgeBreakingContract:true,contractApprovalReason:'已核对下游消费方'});
 assert.deepEqual(calls[1].body.contract,{compatPolicy:'additive'});
 assert.equal(calls[1].body.acknowledgeBreakingContract,true);
 assert.equal(calls[1].body.contractApprovalReason,'已核对下游消费方');
 for(const patch of [
  {contract:{compatPolicy:'strict',columns:[]}},{contract:{compatPolicy:'lenient'}},{contract:'strict'},
  {acknowledgeBreakingContract:true},{contractApprovalReason:'原因'},{acknowledgeBreakingContract:true,contractApprovalReason:' 原因 '},
  {acknowledgeBreakingContract:true,contractApprovalReason:'x'.repeat(241)},
 ])await assert.rejects(service.saveDataset(datasetId,{...datasetInput,revision:0,...patch}),/参数/,JSON.stringify(patch));
 assert.equal(calls.length,2);
});

test('dataset SLO configuration and summaries are validated strictly and sent only when provided',async()=>{
 const calls=[];let answer={...datasetDetail,dataset:{...dataset,revision:1}};
 const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:init.body?JSON.parse(init.body):undefined,method:init.method});return response(answer);}});
 await service.saveDataset(datasetId,{...datasetInput,revision:0});
 assert.equal(Object.hasOwn(calls[0].body,'slo'),false);
 answer={...datasetDetail,dataset:{...dataset,revision:1,slo:sloConfig}};
 await service.saveDataset(datasetId,{...datasetInput,revision:0,slo:sloConfig});
 assert.deepEqual(calls[1].body.slo,sloConfig);
 for(const patch of [
  {slo:{}},{slo:{freshness:{maxAgeMinutes:0}}},{slo:{volume:{minRowsPerRun:1}}},{slo:{volume:{minRowsPerRun:1,maxDropPercent:101}}},
  {slo:{schema:{maxBreakingChanges:-1}}},{slo:{quality:{maxIssueCount:0},extra:true}},{slo:'freshness'},
 ])await assert.rejects(service.saveDataset(datasetId,{...datasetInput,revision:0,...patch}),/参数/,JSON.stringify(patch));
 const c=await createHttpDataIntegrationService({fetch:async()=>response(sloDatasetDetail)}).getDataset(datasetId);
 assert.deepEqual(c.dataset.slo,sloConfig);assert.equal(c.dataset.sloEvaluation.overall,'fail');
 for(const bad of [
  {...sloDatasetDetail,dataset:{...sloDatasetDetail.dataset,slo:{freshness:{maxAgeMinutes:0}}}},
  {...sloDatasetDetail,dataset:{...sloDatasetDetail.dataset,sloEvaluation:{overall:'degraded',evaluatedAt:'2026-11-05T01:00:00Z',stale:false}}},
  {...datasetDetail,dataset:{...dataset,sloEvaluation:{overall:'pass',evaluatedAt:'2026-11-05T01:00:00Z',stale:false}}},
 ])await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response(bad)}).getDataset(datasetId),/无效|不一致/);
 assert.equal(calls.length,2);
});

test('SLO evaluations forward CAS revisions and require consistent latest/history responses',async()=>{
 const calls=[],service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:init.body?JSON.parse(init.body):undefined,method:init.method});return response(sloEvaluationResult);}});
 const result=await service.runSloEvaluation(datasetId,{revision:0});
 assert.equal(result.overall,'fail');assert.equal(result.datasetRevision,1);
 assert.deepEqual(calls[0],{path:'/metaontoos-platform/data-api/integration/datasets/'+datasetId+'/slo-evaluations',body:{revision:0},method:'POST'});
 await assert.rejects(service.runSloEvaluation(datasetId,{revision:0,extra:true}),/参数/);
 await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response(sloEvaluationResult)}).runSloEvaluation(datasetId,{revision:1}),/无效/);

 const list=await createHttpDataIntegrationService({fetch:async()=>response(sloEvaluationList)}).sloEvaluations(datasetId);
 assert.equal(list.history.length,2);assert.equal(list.latest.overall,'fail');
 for(const bad of [
  {...sloEvaluationList,history:[]},
  {...sloEvaluationList,latest:null},
  {...sloEvaluationList,history:[sloEvaluationList.history[0]]},
  {...sloEvaluationList,latest:{...sloEvaluationResult,overall:'pass'}},
  {...sloEvaluationList,latest:{...sloEvaluationResult,datasetRevision:'1'}},
  {...sloEvaluationList,history:Array.from({length:21},()=>sloEvaluationList.history[0])},
 ])await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response(bad)}).sloEvaluations(datasetId),/无效|不一致/);
});

test('dataset contract responses require a matching latest check and a bounded ordered history',async()=>{
 const service=value=>createHttpDataIntegrationService({fetch:async()=>response(value)});
 assert.equal((await service(contractDatasetDetail).getDataset(datasetId)).dataset.contract.version,3);
 assert.equal((await service(contractDatasetDetail).getDataset(datasetId)).contractHistory.length,2);
 assert.equal((await service({...datasetDetail,dataset:{...dataset,contract:datasetContract,contractCheck}}).getDataset(datasetId)).dataset.contract.version,1);
 for(const bad of [
  {...datasetDetail,dataset:{...dataset,contract:datasetContract}},
  {...datasetDetail,dataset:{...dataset,contract:datasetContract,contractCheck:{...contractCheck,contractVersion:2}}},
  {...contractDatasetDetail,contractHistory:[{...datasetContract,version:3}]},
  {...contractDatasetDetail,contractHistory:[{...datasetContract,version:2},{...datasetContract,version:1}]},
  {...contractDatasetDetail,contractHistory:Array.from({length:11},(_,i)=>({...datasetContract,version:i+1}))},
  {...contractDatasetDetail,dataset:{...contractDatasetDetail.dataset,contractCheck:{...contractDatasetDetail.dataset.contractCheck,result:'UNKNOWN'}}},
 ])await assert.rejects(service(bad).getDataset(datasetId),/无效|不一致/);
});

test('source operation routes transport only the declared revision, request id and flat input',async()=>{
  const calls=[];let answer;
  const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,method:init.method,body:init.body?JSON.parse(init.body):undefined});return response(answer);}});
  answer=operationInvokeResult;const invoked=await service.invokeSourceOperation(sourceId,sourceOperation.id,{revision:1,requestId,input:{sku:'A1'}});
  assert.equal(invoked.receipt.requestId,requestId);assert.equal(invoked.sourceRevision,2);
  answer=operationReceiptList;const list=await service.sourceOperationReceipts(sourceId,sourceOperation.id,{page:1,pageSize:10});
  assert.equal(list.total,1);assert.equal(list.operationId,sourceOperation.id);
  answer=operationReceipt;assert.equal((await service.sourceOperationReceipt(sourceId,sourceOperation.id,requestId)).status,'succeeded');
  answer=operationReconcileResult;assert.equal((await service.reconcileSourceOperation(sourceId,sourceOperation.id,{requestId})).reason,'UPSTREAM_RECONCILE_UNAVAILABLE');
  assert.deepEqual(calls.map(call=>[call.path,call.method]),[
    ['/metaontoos-platform/data-api/integration/sources/'+sourceId+'/operations/'+sourceOperation.id+'/invoke','POST'],
    ['/metaontoos-platform/data-api/integration/sources/'+sourceId+'/operations/'+sourceOperation.id+'/receipts?page=1&pageSize=10','GET'],
    ['/metaontoos-platform/data-api/integration/sources/'+sourceId+'/operations/'+sourceOperation.id+'/receipts/'+requestId,'GET'],
    ['/metaontoos-platform/data-api/integration/sources/'+sourceId+'/operations/'+sourceOperation.id+'/reconcile','POST'],
  ]);
  assert.deepEqual(calls[0].body,{revision:1,requestId,input:{sku:'A1'}});
  assert.deepEqual(calls[3].body,{requestId});
  await assert.rejects(service.invokeSourceOperation(sourceId,'op_bad',{revision:1,requestId}),/参数/);
  await assert.rejects(service.invokeSourceOperation(sourceId,sourceOperation.id,{revision:1,requestId,input:{sku:'A1',nested:{}}}),/参数/);
  await assert.rejects(service.sourceOperationReceipts(sourceId,sourceOperation.id,{pageSize:21}),/参数/);
  await assert.rejects(service.sourceOperationReceipts(sourceId,sourceOperation.id,{page:0}),/参数/);
  await assert.rejects(service.sourceOperationReceipt(sourceId,sourceOperation.id,'not-a-uuid'),/参数/);
  await assert.rejects(service.reconcileSourceOperation(sourceId,sourceOperation.id,{requestId,extra:true}),/参数/);
  assert.equal(calls.length,4);
});

test('source saves carry declared operations and read the same declarations back',async()=>{
  const calls=[];let answer={...operationSource,revision:2,check:null};
  const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:JSON.parse(init.body)});return response(answer);}});
  const saved=await service.saveSource(sourceId,{name:operationSource.name,description:operationSource.description,status:'active',config:httpConfig,operations:operationSource.operations,revision:1});
  assert.equal(saved.revision,2);assert.deepEqual(saved.operations,operationSource.operations);assert.equal(saved.operationSummary.operations,1);
  assert.deepEqual(calls[0].body.operations,operationSource.operations);
  answer={...operationSource,id:sourceId,revision:0,check:null};
  await assert.rejects(service.createSource({name:operationSource.name,description:operationSource.description,status:'active',config:httpConfig,operations:[{...sourceOperation,path:'/inventory?scope=1'}],requestId}),/参数/);
});

test('scheduler dispatch list, cancel and retry use bounded routes and read the payload back',async()=>{
 const slot='2026-11-05T00:00:00.000Z',scheduledRequest='55555555-5555-4555-8555-555555555555';
 const dispatch={datasetId,datasetName:'定时副本',slot,requestId:scheduledRequest,state:'failed',attempt:1,maxAttempts:3,runId:null,errorCode:'DATA_SOURCE_CHECK_REQUIRED',nextAttemptAt:slot,createdAt:slot,updatedAt:slot};
 const worker={enabled:false,intervalMs:15000,concurrency:2,maxAttempts:3};
 const calls=[];let answer={items:[dispatch],page:1,pageSize:20,total:1,worker};
 const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:init.body?JSON.parse(init.body):undefined,method:init.method});return response(answer);}});
 const list=await service.scheduleDispatches({page:1,pageSize:20,state:'failed'});
 assert.equal(list.worker.enabled,false);assert.equal(list.items[0].errorCode,'DATA_SOURCE_CHECK_REQUIRED');
 answer={...dispatch,state:'pending',attempt:0,errorCode:null};
 const retried=await service.retryScheduleDispatch({datasetId,slot});
 assert.equal(retried.state,'pending');assert.equal(retried.attempt,0);
 answer={cancelled:1,skipped:0,items:[{...dispatch,state:'cancelled'}]};
 const cancelled=await service.cancelScheduleDispatch(datasetId,{slot,requestId:scheduledRequest});
 assert.equal(cancelled.cancelled,1);assert.equal(cancelled.items[0].state,'cancelled');
 assert.deepEqual(calls.map(call=>[call.path,call.method]),[
  ['/metaontoos-platform/data-api/integration/schedules/dispatches?page=1&pageSize=20&state=failed','GET'],
  ['/metaontoos-platform/data-api/integration/schedules/dispatches/retry','POST'],
  ['/metaontoos-platform/data-api/integration/schedules/'+datasetId+'/cancel','POST']]);
 assert.deepEqual(calls[1].body,{datasetId,slot});assert.deepEqual(calls[2].body,{slot,requestId:scheduledRequest});
 await assert.rejects(service.scheduleDispatches({state:'running',pageSize:51}),/参数/);
 await assert.rejects(service.scheduleDispatches({datasetId:'not-a-dataset'}),/参数/);
 await assert.rejects(service.retryScheduleDispatch({datasetId,slot:'not-a-date'}),/参数/);
 await assert.rejects(service.cancelScheduleDispatch(datasetId,{state:'failed'}),/参数/);
 await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...answer,worker:{...worker,enabled:'no'}})}).cancelScheduleDispatch(datasetId,{slot}),/无效/);
});


test('partition and backfill routes are bounded, idempotent and read the payload back',async()=>{
 const calls=[];let answer=partitionList;
 const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,body:init.body?JSON.parse(init.body):undefined,method:init.method});return response(answer);}});
 const partitions=await service.partitions(partitionDatasetId,{page:1,pageSize:20});
 assert.equal(partitions.items[0].emptyPartition,true);assert.equal(partitions.partitioning.columnId,'column-1');
 answer={items:[failedBackfill],page:1,pageSize:10,total:1};
 assert.equal((await service.backfills(partitionDatasetId,{page:1,pageSize:10})).items[0].state,'failed');
 const createInput={requestId:'aaaa1111-2222-4333-8444-555566667777',revision:0,startDate:'2026-11-04',endDate:'2026-11-06'};
 answer={...partitionBackfill,requestId:createInput.requestId,startDate:createInput.startDate,endDate:createInput.endDate};
 assert.equal((await service.createBackfill(partitionDatasetId,createInput)).plan.length,2);
 answer={...failedBackfill,state:'queued'};assert.equal((await service.retryBackfill(failedBackfillId)).state,'queued');
 answer={...partitionBackfill,state:'cancelled'};assert.equal((await service.cancelBackfill(partitionBackfillId)).state,'cancelled');
 answer=partitionBackfill;assert.equal((await service.getBackfill(partitionBackfillId)).id,partitionBackfillId);
 assert.deepEqual(calls.map(call=>[call.path,call.method]),[
  ['/metaontoos-platform/data-api/integration/datasets/'+partitionDatasetId+'/partitions?page=1&pageSize=20','GET'],
  ['/metaontoos-platform/data-api/integration/datasets/'+partitionDatasetId+'/backfills?page=1&pageSize=10','GET'],
  ['/metaontoos-platform/data-api/integration/datasets/'+partitionDatasetId+'/backfills','POST'],
  ['/metaontoos-platform/data-api/integration/backfills/'+failedBackfillId+'/retry','POST'],
  ['/metaontoos-platform/data-api/integration/backfills/'+partitionBackfillId+'/cancel','POST'],
  ['/metaontoos-platform/data-api/integration/backfills/'+partitionBackfillId,'GET']]);
 assert.deepEqual(calls[2].body,createInput);assert.deepEqual(calls[3].body,{});assert.deepEqual(calls[4].body,{});
 await assert.rejects(service.createBackfill(partitionDatasetId,{...createInput,startDate:'11/04/2026'}),/参数/);
 await assert.rejects(service.createBackfill(partitionDatasetId,{...createInput,unit:'week'}),/参数/);
 await assert.rejects(service.partitions(partitionDatasetId,{pageSize:101}),/参数/);
 await assert.rejects(service.backfills(partitionDatasetId,{pageSize:51}),/参数/);
 await assert.rejects(service.retryBackfill(partitionBackfillId,{extra:true}),/参数/);
 await assert.rejects(service.rows(partitionDatasetId,{partition:'11/04/2026'}),/参数/);
 await assert.rejects(service.rows(partitionDatasetId,{partition:'2026-11-04',runId}),/参数/);
});

test('OpenLineage event routes are bounded, cursor-based and replay reads the payload back',async()=>{
 const calls=[],eventId='88888888-8888-4888-8888-888888888888';
 const item={id:eventId,eventType:'COMPLETE',occurredAt:'2026-11-05T12:00:00.000Z',aggregateKind:'run',aggregateId:'run-1',status:'delivered',attempts:1,replays:0};
 const list={items:[item],nextCursor:null,relay:{enabled:false,intervalMs:15000,maxAttempts:5,sinkConfigured:false}};
 const detail={...item,lastError:null,availableAt:'2026-11-05T12:00:01.000Z',deliveredAt:'2026-11-05T12:00:02.000Z',lastReplayedAt:null,createdAt:'2026-11-05T12:00:00.000Z',payload:{eventType:'COMPLETE',run:{runId:'run-1'}}};
 let answer=list;
 const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,method:init.method,body:init.body?JSON.parse(init.body):undefined});return response(answer);}});
 const events=await service.events({limit:20,type:'COMPLETE',aggregateKind:'run'});
 assert.equal(events.items[0].id,eventId);assert.equal(events.relay.enabled,false);
 const cursorList={...list,nextCursor:'abc_-1'};answer=cursorList;
 assert.equal((await service.events({cursor:'abc_-1'})).nextCursor,'abc_-1');
 answer=detail;assert.equal((await service.event(eventId)).payload.eventType,'COMPLETE');
 answer={events:[detail.payload],nextCursor:null};assert.equal((await service.exportEvents({limit:500})).events.length,1);
 answer={...detail,status:'pending',deliveredAt:null,replays:1};
 const replayed=await service.replayEvent(eventId);assert.equal(replayed.status,'pending');assert.equal(replayed.replays,1);
 assert.deepEqual(calls.map(call=>[call.path,call.method]),[
  ['/metaontoos-platform/data-api/integration/events?limit=20&type=COMPLETE&aggregateKind=run','GET'],
  ['/metaontoos-platform/data-api/integration/events?cursor=abc_-1','GET'],
  ['/metaontoos-platform/data-api/integration/events/'+eventId,'GET'],
  ['/metaontoos-platform/data-api/integration/events/export?limit=500','GET'],
  ['/metaontoos-platform/data-api/integration/events/'+eventId+'/replay','POST']]);
 assert.deepEqual(calls.at(-1).body,{});
 await assert.rejects(service.events({limit:101}),/参数/);
 await assert.rejects(service.exportEvents({limit:501}),/参数/);
 await assert.rejects(service.events({cursor:'bad cursor'}),/参数/);
 await assert.rejects(service.events({status:'unknown'}),/参数/);
 await assert.rejects(service.event('not-a-uuid'),/参数/);
 await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...list,items:[{...item,eventType:'UNKNOWN'}]})}).events(),/无效|不一致/);
 await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...detail,payload:null})}).event(eventId),/无效|不一致/);
 await assert.rejects(createHttpDataIntegrationService({fetch:async()=>response({...detail,status:'pending',replays:0,deliveredAt:null})}).replayEvent(eventId),/无效|不一致/);
});

test('run evidence and cross-dataset backfills use bounded read-only routes',async()=>{
  const calls=[];let answer;
  const service=createHttpDataIntegrationService({fetch:async(path,init)=>{calls.push({path,method:init.method});return response(answer);}});
  const evidence={run:{...run,datasetName:'订单'},dataset:{id:datasetId,name:'订单',revision:0,status:'active',mode:'live',currentRunId:null,lastQueryRunId:null,rowCount:0,updatedAt:'2026-10-20T01:02:00Z'},checkpoint:{index:0,pageCount:0,rowCount:0,partitionKey:null,incrementalRows:null,contractResult:null,driftBlocking:null},quality:null,slo:null,events:[],backfillId:null};
  answer=evidence;
  assert.deepEqual(await service.runEvidence(runId),evidence);
  assert.deepEqual(calls.at(-1),{path:'/metaontoos-platform/data-api/integration/runs/'+runId+'/evidence',method:'GET'});
  answer={items:[partitionBackfill],page:1,pageSize:20,total:1};
  assert.equal((await service.allBackfills({page:1,pageSize:20})).total,1);
  assert.deepEqual(calls.at(-1),{path:'/metaontoos-platform/data-api/integration/backfills?page=1&pageSize=20',method:'GET'});
  await assert.rejects(service.allBackfills({pageSize:51}),/参数/);
  await assert.rejects(service.runEvidence('not-a-uuid'),/参数/);
  answer={...evidence,backfillId:'not-a-uuid'};
  await assert.rejects(service.runEvidence(runId),/无效|不一致/);
});
