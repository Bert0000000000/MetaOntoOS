import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpDataIntegrationService} from '../src/services/http-data-integration-service.ts';
import {sourceId,requestId,runId,datasetId,httpSource,sourceList,dataset,datasetDetail,run,inspection} from './data-integration-fixtures.mjs';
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
