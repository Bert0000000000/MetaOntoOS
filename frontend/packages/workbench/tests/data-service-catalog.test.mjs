import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,dataText} from './data-integration-component-driver.mjs';

const driver=integrationComponentDriver();
const serviceId='11111111-1111-4111-8111-111111111111';
const digest='a'.repeat(64);
const definition={source:{kind:'asset',id:'asset-one'},columns:['column-1','column-2'],filters:[],maxRows:100};
const view=(overrides={})=>({
 id:serviceId,name:'订单服务',revision:1,definition,digest,status:'draft',createdBy:'owner',
 createdAt:'2026-11-05T08:00:00.000Z',updatedAt:'2026-11-05T08:00:00.000Z',publishedAt:null,invocationCount:0,...overrides,
});
const consumer=(overrides={})=>({serviceId,consumerId:'analyst',label:'分析组',status:'pending',quotaPerHour:2,usedLastHour:0,createdBy:'owner',createdAt:'2026-11-05T08:00:00.000Z',approvedBy:null,approvedAt:null,...overrides});
const invocation=(overrides={})=>({
 id:'22222222-2222-4222-8222-222222222222',serviceId,serviceRevision:1,consumerId:'analyst',requestId:'req-1',
 at:'2026-11-05T08:00:00.000Z',status:'succeeded',rowCount:1,durationMs:4,errorCode:null,
 evidence:{requestId:'req-1',service:{id:serviceId,revision:1,digest},source:{kind:'asset',id:'asset-one',version:null,digest:'b'.repeat(64)},
  rowCount:1,columns:['column-1','column-2'],maskedColumns:[],durationMs:4,result:{columns:[{id:'column-1',name:'客户',type:'string'},{id:'column-2',name:'金额',type:'number'}],rows:[{row:1,values:['A','10']}]}},
 ...overrides,
});
const baseService=(overrides={})=>({
 dataServices:async()=>({items:[view()]}),
 list:async()=>({items:[{id:'asset-one',name:'订单',kind:'table'}]}),
 get:async()=>({columns:[{id:'column-1',column:1,name:'客户',types:{}},{id:'column-2',column:2,name:'金额',types:{}}]}),
 serviceConsumers:async()=>({items:[consumer()]}),
 serviceInvocations:async()=>({items:[],pagination:{page:1,pageSize:10,total:0,totalPages:1}}),
 ...overrides,
});
const change=(tree,name,value)=>{const element=findDataElement(tree,item=>item.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const check=(tree,label,checked=true)=>{const element=findDataElement(tree,item=>item.props['aria-label']===label);assert.ok(element,label);element.props.onChange({target:{checked}});};
const clickLabel=(mounted,prefix)=>{const element=findDataElement(mounted.tree,item=>item.type==='button'&&String(item.props['aria-label']??'').startsWith(prefix));assert.ok(element,prefix);element.props.onClick();};
const clickText=(mounted,text)=>{const element=findDataElement(mounted.tree,item=>item.type==='button'&&dataText([item]).includes(text));assert.ok(element,text);element.props.onClick();};

test('creating a service draft sends only declared source, columns, filters and row cap',async()=>{
 const calls=[];
 const service=baseService({createDataService:async input=>{calls.push(input);return view({...input,id:serviceId});}});
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service});await mounted.flush();
 change(mounted.tree,'service-name','订单服务');await mounted.flush();
 change(mounted.tree,'service-source','asset-one');await mounted.flush();
 check(mounted.tree,'输出列 column-1');await mounted.flush();check(mounted.tree,'输出列 column-2');await mounted.flush();
 change(mounted.tree,'service-max-rows','50');await mounted.flush();
 change(mounted.tree,'service-description','只读订单金额');await mounted.flush();
 clickText(mounted,'添加过滤');await mounted.flush();
 change(mounted.tree,'service-form-filter-column-0','column-2');await mounted.flush();
 change(mounted.tree,'service-form-filter-op-0','gt');await mounted.flush();
 change(mounted.tree,'service-form-filter-value-0','10');await mounted.flush();
 clickText(mounted,'保存数据服务');await mounted.flush();
 assert.deepEqual(calls.at(-1),{name:'订单服务',definition:{
  source:{kind:'asset',id:'asset-one'},columns:['column-1','column-2'],
  filters:[{columnId:'column-2',op:'gt',value:'10'}],maxRows:50,description:'只读订单金额',
 }});
 assert.match(dataText(mounted.tree),/已创建数据服务草稿：订单服务（修订 1）/);
 mounted.unmount();
});

test('publishing a draft and approving consumers use owner actions with explicit identities',async()=>{
 const published=view({status:'published',publishedAt:'2026-11-05T09:00:00.000Z'});
 const calls={publish:[],approve:[],revoke:[],register:[]};
 const service=baseService({
  dataServices:async()=>({items:[view()]}),
  publishDataService:async id=>{calls.publish.push(id);return published;},
  serviceConsumers:async()=>({items:[consumer(),consumer({consumerId:'reader',status:'active',usedLastHour:1,approvedBy:'owner',approvedAt:'2026-11-05T08:30:00.000Z'})]}),
  registerServiceConsumer:async(id,input)=>{calls.register.push({id,input});return consumer({consumerId:input.consumerId,label:input.label,quotaPerHour:input.quotaPerHour});},
  approveServiceConsumer:async(id,consumerId)=>{calls.approve.push({id,consumerId});return consumer({consumerId,status:'active',approvedBy:'owner',approvedAt:'2026-11-05T09:10:00.000Z'});},
  revokeServiceConsumer:async(id,consumerId)=>{calls.revoke.push({id,consumerId});return consumer({consumerId,status:'revoked'});},
 });
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service});await mounted.flush();
 clickLabel(mounted,'发布数据服务 ');await mounted.flush();
 assert.deepEqual(calls.publish,[serviceId]);
 clickLabel(mounted,'查看数据服务 ');await mounted.flush();
 clickLabel(mounted,'批准消费方 analyst');await mounted.flush();
 assert.deepEqual(calls.approve,[{id:serviceId,consumerId:'analyst'}]);
 assert.match(dataText(mounted.tree),/消费方 analyst 已批准/);
 clickLabel(mounted,'撤销消费方 reader');await mounted.flush();
 assert.deepEqual(calls.revoke,[{id:serviceId,consumerId:'reader'}]);
 change(mounted.tree,'service-consumer-id','team-b');await mounted.flush();
 change(mounted.tree,'service-consumer-label','另一个消费方');await mounted.flush();
 change(mounted.tree,'service-consumer-quota','5');await mounted.flush();
 clickText(mounted,'注册消费方');await mounted.flush();
 assert.deepEqual(calls.register.at(-1),{id:serviceId,input:{consumerId:'team-b',label:'另一个消费方',quotaPerHour:5}});
 assert.match(dataText(mounted.tree),/消费方 team-b 已注册，等待批准/);
 mounted.unmount();
});

test('invocation test sends a bounded request id and renders replayed rows and evidence',async()=>{
 const calls=[];
 const service=baseService({
  dataServices:async()=>({items:[publishedView()]}),
  serviceConsumers:async()=>({items:[consumer({status:'active',approvedBy:'owner',approvedAt:'2026-11-05T08:30:00.000Z'})]}),
  invokeDataService:async(id,input)=>{calls.push({id,input});return {
   invocation:invocation({requestId:input.requestId,evidence:{...invocation().evidence,requestId:input.requestId}}),
   columns:[{id:'column-1',name:'客户',type:'string'},{id:'column-2',name:'金额',type:'number'}],
   rows:[{row:1,values:['A','10']}],replayed:true,
  };},
 });
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service});await mounted.flush();
 clickLabel(mounted,'查看数据服务 ');await mounted.flush();
 change(mounted.tree,'service-invoke-consumer','analyst');await mounted.flush();
 change(mounted.tree,'service-invoke-limit','5');await mounted.flush();
 clickText(mounted,'添加调用过滤');await mounted.flush();
 change(mounted.tree,'service-invoke-filter-column-0','column-1');await mounted.flush();
 change(mounted.tree,'service-invoke-filter-value-0','A');await mounted.flush();
 clickText(mounted,'调用服务');await mounted.flush();
 const call=calls.at(-1);
 assert.equal(call.id,serviceId);
 assert.match(call.input.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 assert.equal(call.input.consumerId,'analyst');assert.equal(call.input.limit,5);
 assert.deepEqual(call.input.filters,[{columnId:'column-1',op:'eq',value:'A'}]);
 const text=dataText(mounted.tree);
 assert.match(text,/重复 requestId：返回首次调用的结果，未重复计数/);
 assert.match(text,/A/);assert.match(text,/契约摘要 aaaaaaaaaaaa…/);
 mounted.unmount();
});

test('permission, unpublished, quota and empty states stay explicit',async()=>{
 const denied=baseService({dataServices:async()=>{throw Object.assign(new Error('拒绝'),{status:403});}});
 const deniedMount=driver.mount(driver.DataServiceCatalogPanel,{service:denied});await deniedMount.flush();
 assert.match(dataText(deniedMount.tree),/当前账号没有读取数据服务的权限。/);
 deniedMount.unmount();

 const empty=baseService({dataServices:async()=>({items:[]})});
 const emptyMount=driver.mount(driver.DataServiceCatalogPanel,{service:empty});await emptyMount.flush();
 assert.match(dataText(emptyMount.tree),/还没有数据服务/);
 emptyMount.unmount();

 const draft=baseService({dataServices:async()=>({items:[view()]}),invokeDataService:async()=>{throw new Error('unpublished');}});
 const draftMount=driver.mount(driver.DataServiceCatalogPanel,{service:draft});await draftMount.flush();
 clickLabel(draftMount,'查看数据服务 ');await draftMount.flush();
 assert.match(dataText(draftMount.tree),/服务未发布，不能调用。/);
 const invokeButton=findDataElement(draftMount.tree,item=>item.type==='button'&&dataText([item]).includes('调用服务'));
 assert.ok(invokeButton);assert.equal(invokeButton.props.disabled,true);
 draftMount.unmount();

 const quota=baseService({
  dataServices:async()=>({items:[publishedView()]}),
  serviceConsumers:async()=>({items:[consumer({status:'active'})]}),
  invokeDataService:async()=>{throw Object.assign(new Error('配额已用尽'),{status:429,code:'QUOTA_EXCEEDED'});},
 });
 const quotaMount=driver.mount(driver.DataServiceCatalogPanel,{service:quota});await quotaMount.flush();
 clickLabel(quotaMount,'查看数据服务 ');await quotaMount.flush();
 clickText(quotaMount,'调用服务');await quotaMount.flush();
 assert.match(dataText(quotaMount.tree),/消费方每小时调用配额已用尽/);
 quotaMount.unmount();
});

test('a semantic source pins a published model version, object type and projected columns',async()=>{
 const calls=[];
 const model={modelId:'local-ontology',version:'23.1',digest:'c'.repeat(64)};
 const semantic={
  catalog:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'1',models:[{model,active:true,objectTypes:[{id:'object-poc-material',propertyCount:2}],relationTypes:[]}]}),
  objects:async()=>({items:[{objectId:'object-one',typeId:'object-poc-material',model,revision:1,values:{'property-poc-material-code':'M-1','property-poc-material-name':'物料一'}}],model,dataRevision:'1',authorizationRevision:'1',pagination:{page:1,pageSize:1,total:1,totalPages:1}}),
 };
 const service=baseService({createDataService:async input=>{calls.push(input);return view({...input,id:serviceId});}});
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service,semantic});await mounted.flush();
 change(mounted.tree,'service-name','语义物料服务');await mounted.flush();
 change(mounted.tree,'service-source-kind','semantic');await mounted.flush();
 change(mounted.tree,'service-source','local-ontology@@23.1');await mounted.flush();
 change(mounted.tree,'service-semantic-type','object-poc-material');await mounted.flush();
 check(mounted.tree,'输出列 objectId');await mounted.flush();
 check(mounted.tree,'输出列 property-poc-material-name');await mounted.flush();
 change(mounted.tree,'service-max-rows','20');await mounted.flush();
 clickText(mounted,'保存数据服务');await mounted.flush();
 assert.deepEqual(calls.at(-1),{name:'语义物料服务',definition:{
  source:{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'object-poc-material'},
  columns:['objectId','property-poc-material-name'],filters:[],maxRows:20,
 }});
 mounted.unmount();
});

test('a retired service is rebuilt from its frozen definition instead of mutating history',async()=>{
 const retired=view({id:'33333333-3333-4333-8333-333333333333',name:'订单服务',status:'retired',revision:3,
  definition:{...definition,maxRows:20,description:'旧契约'}});
 const calls=[];
 const service=baseService({
  dataServices:async()=>({items:[retired]}),
  createDataService:async input=>{calls.push(input);return view({...input,id:'44444444-4444-4444-8444-444444444444',revision:1});},
 });
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service});await mounted.flush();
 clickLabel(mounted,'以旧定义重建数据服务 ');await mounted.flush();
 assert.deepEqual(calls,[{name:'订单服务（恢复）',definition:retired.definition}]);
 assert.match(dataText(mounted.tree),/已按旧契约创建恢复草稿：订单服务（恢复）（修订 1）/);
 clickLabel(mounted,'查看数据服务 33333333…');await mounted.flush();
 assert.match(dataText(mounted.tree),/服务已停用；历史契约与调用记录仍可读取。可按旧契约重建草稿并重新发布。/);
 mounted.unmount();
});

test('an invocation over a partially scanned source states its total as a lower bound',async()=>{
 const service=baseService({
  dataServices:async()=>({items:[publishedView()]}),
  serviceConsumers:async()=>({items:[consumer({status:'active',approvedBy:'owner',approvedAt:'2026-11-05T08:30:00.000Z'})]}),
  invokeDataService:async(id,input)=>({
   invocation:invocation({requestId:input.requestId,rowCount:10,evidence:{...invocation().evidence,requestId:input.requestId}}),
   columns:[{id:'column-1',name:'客户',type:'string'},{id:'column-2',name:'金额',type:'number'}],
   rows:[{row:1,values:['A','10']}],replayed:false,complete:false,truncated:true,
   pagination:{page:1,pageSize:10,total:42,totalPages:5,complete:false,truncated:true,scanned:100,totalIsLowerBound:true},
  }),
 });
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service});await mounted.flush();
 clickLabel(mounted,'查看数据服务 ');await mounted.flush();
 change(mounted.tree,'service-invoke-consumer','analyst');await mounted.flush();
 clickText(mounted,'调用服务');await mounted.flush();
 const text=dataText(mounted.tree);
 assert.match(text,/至少 42 行/);
 assert.match(text,/结果不完整：来源只扫描了前 100 行/);
 assert.match(text,/上面的总行数只是下限/);
 assert.doesNotMatch(text,/共 42 行/);
 mounted.unmount();
});

test('a fully scanned invocation keeps the plain total and shows no incomplete notice',async()=>{
 const service=baseService({
  dataServices:async()=>({items:[publishedView()]}),
  serviceConsumers:async()=>({items:[consumer({status:'active',approvedBy:'owner',approvedAt:'2026-11-05T08:30:00.000Z'})]}),
  invokeDataService:async(id,input)=>({
   invocation:invocation({requestId:input.requestId,rowCount:1,evidence:{...invocation().evidence,requestId:input.requestId}}),
   columns:[{id:'column-1',name:'客户',type:'string'},{id:'column-2',name:'金额',type:'number'}],
   rows:[{row:1,values:['A','10']}],replayed:false,complete:true,
   pagination:{page:1,pageSize:10,total:1,totalPages:1,complete:true},
  }),
 });
 const mounted=driver.mount(driver.DataServiceCatalogPanel,{service});await mounted.flush();
 clickLabel(mounted,'查看数据服务 ');await mounted.flush();
 change(mounted.tree,'service-invoke-consumer','analyst');await mounted.flush();
 clickText(mounted,'调用服务');await mounted.flush();
 const text=dataText(mounted.tree);
 assert.match(text,/共 1 行/);
 assert.doesNotMatch(text,/结果不完整/);
 mounted.unmount();
});

function publishedView(){return view({status:'published',revision:2,publishedAt:'2026-11-05T09:00:00.000Z',definition:{...definition,maxRows:100}});}
