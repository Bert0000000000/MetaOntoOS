import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpDataService} from '../src/services/http-data-service.ts';
import {dataAsset,dataCatalog,dataDetail,editableDataDetail,dataRows} from './data-fixtures.mjs';

const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
const update={revision:0,name:'设备信息',description:'已核对来源',status:'disabled',category:'设备与生产'};

test('registration sends task-only authority and validates its receipt before reporting saved',async()=>{
 const input={requestId:'request',taskId:'task',taskRevision:3,modelRevision:7,files:[{fileId:'file',sheets:['CSV'],includeDocument:false}]};
 const dataset='a'.repeat(64),receipt={requestId:'request',taskId:'task',taskRevision:4,modelRevision:8,registered:[{fileId:'file',sourceId:'file-'+dataset.slice(0,24),dataSetId:dataset,assetIds:[dataset+'.t.Q1NW'],entities:[{id:'CSV',sheet:'CSV',fields:['id','amount']}]}]};
 let request;
 const service=createHttpDataService({fetch:async(url,init)=>{request={url,init};return response(receipt);}});
 assert.deepEqual(await service.register(input),receipt);assert.equal(request.url,'/metaontoos-platform/data-api/registrations');assert.equal(request.init.method,'POST');assert.deepEqual(JSON.parse(request.init.body),input);
 await assert.rejects(service.register({...input,dataSetId:dataset}),/登记/);
 for(const value of [{...receipt,taskId:'foreign'},{...receipt,requestId:'foreign'},{...receipt,taskRevision:3},{...receipt,registered:[]},{...receipt,registered:[{...receipt.registered[0],entities:[{id:'other',sheet:'other',fields:['id']}]}]}]){
  await assert.rejects(createHttpDataService({fetch:async()=>response(value)}).register(input),error=>error.code==='INVALID_DATA_RESPONSE');
 }
});

test('catalog requests keep search and paging in the same-origin data API without caller identity',async()=>{
  let request;
  const abort=new AbortController();
  const service=createHttpDataService({fetch:async(url,init)=>{request={url,init};return response(dataCatalog);}});
  assert.equal((await service.list({page:1,pageSize:25,search:'设备 & 位置',kind:'table',status:'active'},abort.signal)).items[0].name,'设备');
  assert.equal(request.url,'/metaontoos-platform/data-api/assets?page=1&pageSize=25&search=%E8%AE%BE%E5%A4%87+%26+%E4%BD%8D%E7%BD%AE&kind=table&status=active');
  assert.equal(request.init.credentials,'same-origin');assert.equal(request.init.method,'GET');assert.equal(request.init.cache,'no-store');assert.equal(request.init.signal,abort.signal);
  assert.equal(new Headers(request.init.headers).has('Authorization'),false);assert.equal(request.init.body,undefined);
  await assert.rejects(service.list({workspaceId:'foreign'}),/参数/);
});

test('row pages preserve sparse source rows and selected column positions and encode the asset identity',async()=>{
  let url;
  const service=createHttpDataService({baseUrl:'/test-data/',fetch:async(path)=>{url=path;return response({...dataRows,assetId:'asset/one'});}});
  const result=await service.rows('asset/one',{page:1,pageSize:2});
  assert.equal(url,'/test-data/assets/asset%2Fone/rows?page=1&pageSize=2');
  assert.deepEqual(result.columns.map(column=>column.column),[2,5]);assert.deepEqual(result.rows,[{row:7,values:['EQ-01','仓库']},{row:12,values:['EQ-02','']}]);
});

test('asset and page responses cannot substitute a different asset, page, shape, or completeness',async()=>{
  const invalid=[
    {method:'get',value:{...dataDetail,asset:{...dataAsset,id:'foreign'}}},
    {method:'get',value:{...dataDetail,canEdit:true}},
    {method:'get',value:{...dataDetail,columns:[dataDetail.columns[0],dataDetail.columns[0]]}},
    {method:'rows',value:{...dataRows,assetId:'foreign'}},
    {method:'rows',value:{...dataRows,pagination:{page:2,pageSize:2,total:3,totalPages:2}}},
    {method:'rows',value:{...dataRows,rows:dataRows.rows.slice(0,1)}},
    {method:'rows',value:{...dataRows,rows:[{row:7,values:['EQ-01']},dataRows.rows[1]]}},
    {method:'list',value:{...dataCatalog,pagination:{...dataCatalog.pagination,totalPages:2}}},
  ];
  for(const {method,value} of invalid){
    const service=createHttpDataService({fetch:async()=>response(value)});
    await assert.rejects(method==='list'?service.list():method==='rows'?service.rows('asset-one',{page:1,pageSize:2}):service.get('asset-one'),/无效|不一致/);
  }
});

test('empty tables and documents remain valid saved assets rather than request failures',async()=>{
  const empty={...dataRows,rows:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}};
  const service=createHttpDataService({fetch:async()=>response(empty)});
  assert.deepEqual((await service.rows('asset-one',{page:1,pageSize:20})).rows,[]);
  const document={...dataDetail,asset:{...dataAsset,kind:'document',sheet:'',columnCount:0,rowCount:0},columns:[],hiddenColumnCount:0};
  assert.equal((await createHttpDataService({fetch:async()=>response(document)}).get('asset-one')).asset.kind,'document');
});

test('metadata saves send CAS and only accept the matching committed configuration',async()=>{
  let request;
  const saved={...editableDataDetail,asset:{...editableDataDetail.asset,...update,revision:1,updatedAt:'2026-10-20T02:00:00Z'}};
  const service=createHttpDataService({fetch:async(url,init)=>{request={url,init};return response(saved);}});
  const result=await service.save('asset-one',{...update,name:' 设备信息 '});
  assert.equal(request.init.method,'PUT');assert.deepEqual(JSON.parse(request.init.body),update);assert.equal(result.asset.revision,1);
  for(const asset of [{...saved.asset,revision:0},{...saved.asset,name:'其他名称'},{...saved.asset,status:'active'}]){
    await assert.rejects(createHttpDataService({fetch:async()=>response({...saved,asset})}).save('asset-one',update),/读回不一致/);
  }
});

test('permission, disabled-asset and conflict errors retain useful status without private non-JSON text',async()=>{
  for(const [status,code] of [[403,'DATA_FORBIDDEN'],[409,'ASSET_DISABLED'],[409,'REVISION_CONFLICT']]){
    const service=createHttpDataService({fetch:async()=>new Response(JSON.stringify({message:'当前操作不可用',code}),{status})});
    await assert.rejects(service.get('asset-one'),error=>error.status===status&&error.code===code&&error.message==='当前操作不可用');
  }
  await assert.rejects(createHttpDataService({fetch:async()=>new Response('password=private',{status:503})}).list(),error=>error.status===503&&!error.message.includes('private'));
});

test('oversized declared or streamed responses are rejected rather than accepted as complete data',async()=>{
  const declared=createHttpDataService({fetch:async()=>new Response('{}',{headers:{'Content-Length':String(2*1024*1024+1)}})});
  await assert.rejects(declared.list(),/过大|缩小/);
  let cancelled=false;
  const streamed=createHttpDataService({fetch:async()=>new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(2*1024*1024+1));},cancel(){cancelled=true;}}))});
  await assert.rejects(streamed.rows('asset-one'),/过大|缩小/);assert.equal(cancelled,true);
});

test('invalid requests and aborted responses never become current data',async()=>{
  let calls=0;
  const abort=new AbortController(),service=createHttpDataService({fetch:async()=>{calls++;abort.abort();return response(dataCatalog);}});
  for(const query of [{page:0},{page:1000001},{pageSize:51},{search:'x'.repeat(201)},{kind:'unknown'}])await assert.rejects(service.list(query),/参数|搜索|页/);
  assert.equal(calls,0);
  await assert.rejects(service.list(undefined,abort.signal),error=>error.name==='AbortError');
  const before=calls;await assert.rejects(service.list(undefined,abort.signal),error=>error.name==='AbortError');assert.equal(calls,before);
  await assert.rejects(createHttpDataService({fetch:async()=>response(dataDetail)}).save('asset-one',{...update,description:'x'.repeat(2001)}),/说明/);
  assert.throws(()=>createHttpDataService({baseUrl:'https://foreign.example/data'}),/同源/);
});

test('favorites and version chains use exact routes and reject inconsistent readbacks',async()=>{
 let calls=[];
 const good=createHttpDataService({fetch:async(url,init)=>{calls.push({url,init});if(url.endsWith('/favorite'))return response({favorite:JSON.parse(init.body).favorite});if(url.endsWith('/versions'))return response({items:[{assetId:'asset-old',name:'设备',rowCount:2,createdAt:'2026-10-19T00:00:00Z',current:false},{assetId:'asset-one',name:'设备',rowCount:3,createdAt:'2026-10-20T00:00:00Z',current:true}]});return response(dataCatalog);}});
 assert.deepEqual(await good.favorite('asset-one',true),{favorite:true});
 assert.equal(JSON.parse(calls[0].init.body).favorite,true);
 assert.equal((await good.versions('asset-one')).items.at(-1).current,true);
 calls=[];await good.list({favorite:true,category:'设备与生产'});const url=calls.at(-1).url;
 assert.match(url,/favorite=true/);assert.ok(url.includes(encodeURIComponent('设备与生产')));
 calls=[];await good.list({history:'all'});assert.match(calls.at(-1).url,/history=all/);
 const wrong=createHttpDataService({fetch:async()=>response({favorite:false})});
 await assert.rejects(wrong.favorite('asset-one',true));
});

test('impact analysis forwards only asset identity and model filters and rejects substituted evidence',async()=>{
 const dataset='a'.repeat(64),assetId=dataset+'.t.'+Buffer.from('设备清单','utf8').toString('base64url');
 const impact={asset:{id:assetId,datasetId:dataset,kind:'table',sheet:'设备清单',name:'设备',sourceName:'设备台账.xlsx'},
  dataset:{id:dataset,name:'设备',mode:'copy',sourceKind:'file'},
  mappings:[{runId:'11111111-1111-4111-8111-111111111111',model:{modelId:'m-device',version:'1.0.0',digest:'b'.repeat(64)},typeId:'t_device',status:'committed',completedAt:'2026-11-05T01:00:00.000Z',columns:[{columnId:'column-2',columnName:'设备编码',propertyId:'p_code',propertyName:'设备编码'}]}],
  objects:[{typeId:'t_device',objectTypeName:'设备',properties:[{propertyId:'p_code',propertyName:'设备编码',kind:'string'}]}],
  relations:[{typeId:'r_site',name:'位于',roles:[{roleId:'from',objectTypeIds:['t_device']}],source:'mapping'}],
  models:[{modelId:'m-device',version:'1.0.0',published:true}],
  consumers:[{kind:'application-action',id:'a_update',name:'更新设备',evidence:'模型 m-device@1.0.0 的动作 a_update 引用对象类型 t_device。'}],
  warnings:[],generatedAt:'2026-11-05T02:00:00.000Z'};
 let request;
 const service=createHttpDataService({fetch:async(url,init)=>{request={url,init};return response(impact);}});
 assert.equal((await service.impact(assetId)).mappings[0].columns[0].columnName,'设备编码');
 assert.equal(request.url,'/metaontoos-platform/data-api/assets/'+encodeURIComponent(assetId)+'/impact');
 assert.equal(request.init.method,'GET');assert.equal(request.init.cache,'no-store');
 assert.equal((await service.impact(assetId,{modelId:'m-device',version:'1.0.0'})).models[0].published,true);
 assert.ok(request.url.endsWith('/impact?modelId=m-device&version=1.0.0'));
 assert.equal((await service.impact(dataset)).dataset.id,dataset);
 for(const query of [{unknown:'x'},{version:'1.0.0'},{modelId:'..'},{modelId:'m',version:' 1.0.0'}])await assert.rejects(service.impact(assetId,query),/影响分析|模型/);
 for(const bad of [{...impact,asset:{...impact.asset,id:'another-asset'}},{...impact,mappings:[{...impact.mappings[0],columns:[{columnId:'column-2',columnName:'设备',propertyId:'',propertyName:'设备'}]}]},{...impact,consumers:[{kind:'unknown',id:'x',name:'x',evidence:'x'}]},{...impact,models:[{modelId:'m-device',version:'1.0.0',published:'yes'}]}]){
  await assert.rejects(createHttpDataService({fetch:async()=>response(bad)}).impact(assetId),error=>error.code==='INVALID_DATA_RESPONSE');
 }
});

const serviceId='33333333-3333-4333-8333-333333333333';
const serviceAsset='a'.repeat(64)+'.t.Q1NW';
const serviceDefinition={source:{kind:'asset',id:serviceAsset},columns:['column-1'],filters:[],maxRows:100};
const serviceView=(overrides={})=>({id:serviceId,name:'订单服务',revision:1,definition:serviceDefinition,digest:'a'.repeat(64),status:'draft',createdBy:'owner',createdAt:'2026-11-05T00:00:00.000Z',updatedAt:'2026-11-05T00:00:00.000Z',publishedAt:null,invocationCount:0,...overrides});
const serviceVersion=(revision=1)=>({revision,digest:'a'.repeat(64),createdBy:'owner',createdAt:'2026-11-05T00:00:00.000Z'});
const serviceConsumer=(overrides={})=>({serviceId,consumerId:'analyst',label:'分析组',status:'pending',quotaPerHour:5,usedLastHour:2,createdBy:'owner',createdAt:'2026-11-05T00:00:00.000Z',approvedBy:null,approvedAt:null,...overrides});
const serviceInvocation=(overrides={})=>({id:'44444444-4444-4444-8444-444444444444',serviceId,serviceRevision:1,consumerId:'analyst',requestId:'req-1',at:'2026-11-05T00:00:00.000Z',status:'succeeded',rowCount:1,durationMs:4,errorCode:null,
 evidence:{requestId:'req-1',service:{id:serviceId,revision:1,digest:'a'.repeat(64)},source:{kind:'asset',id:serviceAsset,version:null,digest:'b'.repeat(64)},rowCount:1,columns:['column-1'],maskedColumns:[],durationMs:4},...overrides});

test('data service catalogue requests use fixed paths, bounded bodies and validated responses',async()=>{
 let request;
 const call=async(value,run)=>{const service=createHttpDataService({fetch:async(url,init)=>{request={url,init};return response(value);}});return run(service);};
 assert.equal((await call({items:[serviceView()]},service=>service.dataServices())).items.length,1);
 assert.equal(request.url,'/metaontoos-platform/data-api/services');assert.equal(request.init.method,'GET');
 assert.equal((await call({...serviceView(),recentVersions:[serviceVersion()]},service=>service.dataService(serviceId))).id,serviceId);
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId);
 assert.equal((await call(serviceView(),service=>service.createDataService({name:'订单服务',definition:serviceDefinition}))).status,'draft');
 assert.equal(request.init.method,'POST');assert.deepEqual(JSON.parse(request.init.body),{name:'订单服务',definition:serviceDefinition});
 assert.equal((await call(serviceView({revision:2,name:'订单服务 v2'}),service=>service.updateDataService(serviceId,{revision:1,name:'订单服务 v2'}))).revision,2);
 assert.equal(request.init.method,'PUT');assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId);
 assert.equal((await call({...serviceView({revision:2,status:'published',publishedAt:'2026-11-05T01:00:00.000Z'}),recentVersions:[serviceVersion(2)]},service=>service.publishDataService(serviceId))).status,'published');
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/publish');assert.equal(request.init.method,'POST');assert.deepEqual(JSON.parse(request.init.body),{});
 assert.equal((await call(serviceView({status:'retired'}),service=>service.retireDataService(serviceId))).status,'retired');
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/retire');
 await assert.rejects(createHttpDataService({fetch:async()=>response(serviceView({status:'published',publishedAt:'2026-11-05T01:00:00.000Z'}))}).createDataService({name:'订单服务',definition:serviceDefinition}),error=>error.code==='INVALID_DATA_RESPONSE');
 await assert.rejects(createHttpDataService({fetch:async()=>response(serviceView({invocationCount:-1}))}).dataServices(),error=>error.code==='INVALID_DATA_RESPONSE');
 await assert.rejects(createHttpDataService({fetch:async()=>response(serviceView())}).createDataService({name:'订单服务',definition:{...serviceDefinition,columns:[]}}),/数据服务/);
});

test('consumer, invocation and record requests stay bounded and reject substituted evidence',async()=>{
 let request;
 const call=async(value,run)=>{const service=createHttpDataService({fetch:async(url,init)=>{request={url,init};return response(value);}});return run(service);};
 assert.equal((await call({items:[serviceConsumer()]},service=>service.serviceConsumers(serviceId))).items[0].consumerId,'analyst');
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/consumers');
 assert.equal((await call(serviceConsumer(),service=>service.registerServiceConsumer(serviceId,{consumerId:'analyst',quotaPerHour:5}))).status,'pending');
 assert.equal(request.init.method,'POST');assert.deepEqual(JSON.parse(request.init.body),{consumerId:'analyst',quotaPerHour:5});
 assert.equal((await call(serviceConsumer({status:'active'}),service=>service.approveServiceConsumer(serviceId,'analyst'))).status,'active');
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/consumers/analyst/approve');
 assert.equal((await call(serviceConsumer({status:'revoked'}),service=>service.revokeServiceConsumer(serviceId,'analyst'))).status,'revoked');
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/consumers/analyst/revoke');
 const columns=[{id:'column-1',name:'客户',type:'string'}];
 const result={invocation:serviceInvocation(),columns,rows:[{row:1,values:['A']}],replayed:false};
 assert.equal((await call(result,service=>service.invokeDataService(serviceId,{requestId:'req-1',consumerId:'analyst',filters:[{columnId:'column-1',op:'eq',value:'A'}],limit:5}))).rows.length,1);
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/invoke');assert.equal(request.init.method,'POST');
 assert.deepEqual(JSON.parse(request.init.body),{requestId:'req-1',consumerId:'analyst',filters:[{columnId:'column-1',op:'eq',value:'A'}],limit:5});
 const records={items:[serviceInvocation()],pagination:{page:2,pageSize:20,total:21,totalPages:2}};
 assert.equal((await call(records,service=>service.serviceInvocations(serviceId,{page:2,from:'2026-11-01T00:00:00.000Z',status:'succeeded'}))).pagination.total,21);
 assert.equal(request.url,'/metaontoos-platform/data-api/services/'+serviceId+'/invocations?page=2&from=2026-11-01T00%3A00%3A00.000Z&status=succeeded');
 for(const bad of [{...result,rows:[{row:1,values:['A','B']}]},{...result,invocation:serviceInvocation({serviceId:'55555555-5555-4555-8555-555555555555'})},{...result,invocation:serviceInvocation({evidence:{...serviceInvocation().evidence,service:{id:serviceId,revision:1,digest:'x'}}})}]){
  await assert.rejects(createHttpDataService({fetch:async()=>response(bad)}).invokeDataService(serviceId,{requestId:'req-1'}),error=>error.code==='INVALID_DATA_RESPONSE');
 }
 await assert.rejects(createHttpDataService({fetch:async()=>response(records)}).serviceInvocations(serviceId,{pageSize:101}),/调用记录/);
 await assert.rejects(createHttpDataService({fetch:async()=>response(result)}).invokeDataService(serviceId,{requestId:'req-1',limit:1001}),/调用/);
});

test('notification inbox routes are bounded and acknowledgement responses are validated',async()=>{
 let answer;const calls=[];
 const service=createHttpDataService({fetch:async(url,init)=>{calls.push({url,method:init.method});return response(answer);}});
 const id='99999999-9999-4999-8999-999999999999';
 const item={id,kind:'run-failed',severity:'critical',title:'运行失败：订单',detail:{code:'DATA_HTTP_UNAVAILABLE'},datasetId:null,runId:null,status:'unread',createdAt:'2026-11-05T10:00:00.000Z',readAt:null};
 answer={items:[item],nextCursor:null,unreadCount:1,staleCheck:{enabled:false,intervalMs:3600000}};
 assert.equal((await service.notifications({limit:20,status:'unread',kind:'run-failed'})).unreadCount,1);
 assert.equal(calls.at(-1).url,'/metaontoos-platform/data-api/notifications?limit=20&status=unread&kind=run-failed');
 assert.equal(calls.at(-1).method,'GET');
 answer={...item,status:'read',readAt:'2026-11-05T10:01:00.000Z'};
 assert.equal((await service.readNotification(id)).status,'read');
 assert.equal(calls.at(-1).url,'/metaontoos-platform/data-api/notifications/'+id+'/read');
 assert.equal(calls.at(-1).method,'POST');
 answer={read:1};assert.equal((await service.readAllNotifications()).read,1);
 assert.equal(calls.at(-1).url,'/metaontoos-platform/data-api/notifications/read-all');
 answer={...item,status:'dismissed',readAt:'2026-11-05T10:02:00.000Z'};
 assert.equal((await service.dismissNotification(id)).status,'dismissed');
 assert.equal(calls.at(-1).url,'/metaontoos-platform/data-api/notifications/'+id+'/dismiss');
 await assert.rejects(service.notifications({limit:101}),/参数/);
 await assert.rejects(service.readNotification('not-a-uuid'),/标识/);
 answer={...item,status:'unread',readAt:'2026-11-05T10:01:00.000Z'};
 await assert.rejects(service.readNotification(id),/无效|不一致/);
});
