import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
import {chartObjectDetail,chartObjectInstanceError,chartObjectInstanceSummary} from '../src/chart-object-detail.mjs';
import * as detail from '../src/chart-object-detail.mjs';
import {chartsFromToolData} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
import {readFileSync as readSource} from 'node:fs';
const require=createRequire(import.meta.url),runtimeRequire=createRequire(new URL('../.local/package.json',import.meta.url)),frontendRequire=createRequire(new URL('../../../frontend/package.json',import.meta.url));
const {buildSync}=runtimeRequire('esbuild'),React=frontendRequire('react'),{renderToStaticMarkup}=frontendRequire('react-dom/server');
const bundled=buildSync({entryPoints:[new URL('../src/metaontoos-charts.tsx',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1')],bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundled.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?React:require(name),compiled,compiled.exports);
const {AgentChartView,AgentPathView,ChartEntityDrawerContent,ChartObjectDrawerContent,chartDrawerSnapshot,closeChartObject,loadChartObjectDetail,openChartObject}=compiled.exports;
const source={kind:'ontology-model',label:'内核已发布模型 · 属性数量',revision:3,readAt:'2026-10-16T06:00:00.000Z'};
const chart=type=>({schemaVersion:1,kind:'metaontoos-chart',chart:type,title:'对象统计',unit:'个',points:[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}},{label:'客户',value:1,target:{kind:'ontology-object',objectId:'customer'}}],source});
const typeRecord={status:'published',revision:2,digest:'b'.repeat(64),definition:{modelId:'ot-mfg-0001',version:'1.1',objectTypes:[{id:'ot-mfg-0001',name:'设备台账',key:'equipment',properties:[
 {id:'ot-mfg-0001-code',name:'设备编码',key:'code',type:'string',required:true},
 {id:'ot-mfg-0001-amount',name:'金额',key:'amount',type:'number',required:false},
]}],relationTypes:[]}};
const entityRecord={objectId:'ot-mfg-0001-0001',typeId:'ot-mfg-0001',revision:3,model:{modelId:'ot-mfg-0001',version:'1.0',digest:'d'.repeat(64)},values:{'ot-mfg-0001-code':'EQ-001','ot-mfg-0001-amount':4515},source:{kind:'file-asset',assetId:'a'.repeat(64)+'.d',datasetId:'c'.repeat(64),row:96,inputDigest:'d'.repeat(64),mappingRunId:'123e4567-e89b-12d3-a456-426614174000',planDigest:'e'.repeat(64)}};
const typeDetail=detail.chartObjectTypeDetail(typeRecord,'ot-mfg-0001'),instanceRecord=detail.chartObjectInstanceRecord(entityRecord,'ot-mfg-0001','ot-mfg-0001-0001');
const entityDetail=detail.chartObjectEntityDetail({type:typeDetail,object:instanceRecord,totalRows:100,readAt:'2026-10-16T06:05:00.000Z'},'ot-mfg-0001','ot-mfg-0001-0001');
const entitySource={kind:'object-type',label:'制造 · 设备台账 0001',typeId:'ot-mfg-0001',typeVersion:'1.1',digest:'a'.repeat(64),revision:2,readAt:'2026-10-16T06:00:00.000Z',totalRows:100,scannedRows:100,complete:true};
const entityChart=(patch={})=>({schemaVersion:1,kind:'metaontoos-chart',chart:'bar',title:'设备台账 · 金额 Top 1',unit:'元',points:[{label:'设备 A',value:4515,target:{kind:'object-instance',objectId:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'}}],source:{...entitySource,...patch}});
function find(tree,predicate){if(Array.isArray(tree)){for(const child of tree){const match=find(child,predicate);if(match)return match;}return null;}if(!React.isValidElement(tree))return null;if(predicate(tree))return tree;if(typeof tree.type==='function')return find(tree.type(tree.props),predicate);return find(tree.props.children,predicate);}
test('all chart types render visible source/values and accessible data fallback without remote assets',()=>{
 for(const type of ['bar','line','pie']){const html=renderToStaticMarkup(React.createElement(AgentChartView,{chart:chart(type),canNavigate:true,onOpen(){}}));assert.ok(html.includes('<svg'));assert.ok(html.includes('订单'));assert.ok(html.includes('内核已发布模型'));assert.ok(html.includes('v3'));assert.ok(html.includes('<table'));assert.ok(!html.includes('<script'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('https://'));}
});
test('bar activation opens only the server object identity and is inert after identity changes',()=>{
 const opened=[],tree=AgentChartView({chart:chart('bar'),canNavigate:true,onOpen:id=>opened.push(id)}),bar=find(tree,element=>element.props['data-chart-object']==='orders');
 assert.ok(bar);bar.props.onClick();bar.props.onKeyDown({key:'Enter',preventDefault(){}});assert.deepEqual(opened,['orders','orders']);
 const disabled=find(AgentChartView({chart:chart('bar'),canNavigate:false,onOpen:id=>opened.push(id)}),element=>element.props['data-chart-object']==='orders');assert.equal(disabled.props.role,undefined);disabled.props.onClick?.();assert.deepEqual(opened,['orders','orders']);
});
test('object-type chart states the type version, read time and honest coverage',()=>{
 const html=renderToStaticMarkup(React.createElement(AgentChartView,{chart:entityChart(),canNavigate:true,onOpen(){}}));
 for(const text of ['制造 · 设备台账 0001','对象类型 ot-mfg-0001 · 类型版本 v1.1 · 内核修订 v2','已覆盖 100/100 条','读取于','实体/类别','数值','设备 A','4,515'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('样本，不完整'));
 assert.ok(html.includes('data-chart-kind="bar"'));
 const partial=renderToStaticMarkup(React.createElement(AgentChartView,{chart:entityChart({scannedRows:50,complete:false}),canNavigate:true,onOpen(){}}));
 assert.ok(partial.includes('已覆盖 50/100 条'));
 assert.ok(partial.includes('样本，不完整，勿当作全量'));
 assert.ok(partial.includes('moo-agent-chart-partial'));
});
test('entity chart activation opens the target together with its object type identity',()=>{
 const opened=[],tree=AgentChartView({chart:entityChart(),canNavigate:true,onOpen:(id,typeId)=>opened.push([id,typeId])});
 const bar=find(tree,element=>element.props['data-chart-object']==='ot-mfg-0001-0001');assert.ok(bar);
 bar.props.onClick();bar.props.onKeyDown({key:'Enter',preventDefault(){}});
 assert.deepEqual(opened,[['ot-mfg-0001-0001','ot-mfg-0001'],['ot-mfg-0001-0001','ot-mfg-0001']]);
 const row=find(tree,element=>element.props['aria-label']==='在本页查看实体详情：设备 A');assert.ok(row);
 row.props.onClick();assert.deepEqual(opened.at(-1),['ot-mfg-0001-0001','ot-mfg-0001']);
 const disabled=find(AgentChartView({chart:entityChart(),canNavigate:false,onOpen:(id,typeId)=>opened.push([id,typeId])}),element=>element.props['aria-label']==='在本页查看实体详情：设备 A');
 assert.equal(disabled.props.disabled,true);disabled.props.onClick?.();assert.equal(opened.length,3);
});
test('durable tool-result replay renders the same object-type card and opens the entity drawer',()=>{
 const replayed=chartsFromToolData([{root:{kind:'tool-result',callId:'entity-replay',name:'metaontoos_object_chart',isError:false,meta:{metaontoosChart:entityChart()},subCalls:[]}}]);
 assert.equal(replayed.length,1);assert.equal(replayed[0].chart.source.kind,'object-type');
 const opened=[],html=renderToStaticMarkup(React.createElement(AgentChartView,{chart:replayed[0].chart,canNavigate:true,onOpen:(id,typeId)=>opened.push([id,typeId])}));
 for(const text of ['对象类型 ot-mfg-0001 · 类型版本 v1.1 · 内核修订 v2','已覆盖 100/100 条','实体/类别'])assert.ok(html.includes(text),text);
 const tree=AgentChartView({chart:replayed[0].chart,canNavigate:true,onOpen:(id,typeId)=>opened.push([id,typeId])});
 const row=find(tree,element=>element.props['aria-label']==='在本页查看实体详情：设备 A');assert.ok(row);
 row.props.onClick();assert.deepEqual(opened,[['ot-mfg-0001-0001','ot-mfg-0001']]);
});
test('entity target loads the type-first detail and never the legacy workspace snapshot',async()=>{
 const calls=[];let legacy=0;
 const loaded=await loadChartObjectDetail({id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'},{
  loadObjectDetail:async input=>{calls.push(input);return {type:typeDetail,object:instanceRecord,totalRows:100,readAt:'2026-10-16T06:05:00.000Z'};},
  loadSnapshot:async()=>{legacy++;throw Error('legacy snapshot must not be read');},
  readObjectInstances:async()=>{throw Error('legacy instance reader must not be read');},
 },new AbortController().signal);
 assert.deepEqual(calls,[{typeId:'ot-mfg-0001',objectId:'ot-mfg-0001-0001'}]);
 assert.equal(legacy,0,'the old workspace active snapshot is not on the entity path');
 assert.equal(loaded.detail.status,'ready');assert.equal(loaded.detail.variant,'instance');
 assert.equal(loaded.detail.detail.typeName,'设备台账');assert.equal(loaded.detail.detail.totalRows,100);
 assert.equal(loaded.instances.status,'error','the entity drawer does not reuse the ontology instance summary');
});
test('ontology-model targets keep the legacy definition drawer path',async()=>{
 const calls=[];
 const snapshot={schemaVersion:1,revision:9,updatedAt:'2026-10-17T03:00:00.000Z',source:'database',modelRef:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},model:{working:{
  objects:[{id:'orders',name:'订单',key:'orders',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}],
  relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],
 },sources:[],semantics:{items:[]},releases:[]}};
 const page={items:[],model:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},dataRevision:'1',authorizationRevision:'auth',pagination:{page:1,pageSize:1,total:0,totalPages:1}};
 const loaded=await loadChartObjectDetail({id:'orders'},{
  loadSnapshot:async()=>{calls.push('snapshot');return snapshot;},
  readObjectInstances:async input=>{calls.push(input);return page;},
  loadObjectDetail:async()=>{throw Error('must not use the type-first reader for an ontology-object target');},
 },new AbortController().signal);
 assert.deepEqual(calls,['snapshot',{objectTypeId:'orders',modelId:'local-ontology',version:'22'}]);
 assert.equal(loaded.detail.status,'ready');assert.equal(loaded.detail.variant,'ontology');
 assert.equal(loaded.instances.status,'ready');assert.equal(loaded.instances.summary.total,0);
});
test('type-first detail failures surface Chinese states instead of fabricated data',async()=>{
 const signal=new AbortController().signal,throwing=status=>async()=>{throw Object.assign(Error('denied'),{code:'CHART_TYPE_UNAVAILABLE',status});};
 const denied=await loadChartObjectDetail({id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'},{loadObjectDetail:throwing(403)},signal);
 assert.equal(denied.detail.status,'error');assert.match(denied.detail.message,/没有读取该对象类型或实体详情的权限/);
 const missing=await loadChartObjectDetail({id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'},{loadObjectDetail:throwing(404)},signal);
 assert.match(missing.detail.message,/没有可读取的已发布版本/);
 const conflict=await loadChartObjectDetail({id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'},{loadObjectDetail:throwing(409)},signal);
 assert.match(conflict.detail.message,/已变化/);
 const unconfigured=await loadChartObjectDetail({id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'},{},signal);
 assert.match(unconfigured.detail.message,/尚未就绪/);
 const invalid=await loadChartObjectDetail({id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'},{loadObjectDetail:async()=>({type:null,object:null})},signal);
 assert.match(invalid.detail.message,/响应无效/);
});
test('entity drawer renders the type identity, values and source evidence only',()=>{
 const render=result=>renderToStaticMarkup(React.createElement(ChartEntityDrawerContent,{objectId:'ot-mfg-0001-0001',result,onClose(){},onRetry(){}}));
 const html=render({status:'ready',variant:'instance',detail:entityDetail,loadedAt:'2026-10-17T03:01:00.000Z'});
 for(const text of ['图表关联实体','设备台账','ot-mfg-0001','v1.1','实体 ot-mfg-0001-0001','设备编码','EQ-001','金额','4,515','文件资产','第 96 行','映射运行','读取时间'])assert.ok(html.includes(text),text);
 assert.ok(html.includes('role="dialog"'));assert.ok(html.includes('aria-modal="true"'));assert.ok(html.includes('data-chart-target="object-instance"'));
 assert.ok(!html.includes('<script'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('https://'));
 assert.ok(!html.includes('数据实例（数据中心语义契约）'),'the entity drawer is not the ontology drawer');
 const hostile={...entityDetail,properties:[...entityDetail.properties,{id:'hostile',name:'<img src=x onerror=alert(1)>',key:'hostile',type:'',required:false,value:'<script>alert(1)</script>'}]};
 const escaped=render({status:'ready',variant:'instance',detail:hostile,loadedAt:'2026-10-17T03:01:00.000Z'});
 assert.ok(escaped.includes('&lt;img'));assert.ok(!escaped.includes('<img'));assert.ok(!escaped.includes('<script'));
 const error=render({status:'error',message:detail.chartObjectEntityError({code:'CHART_TYPE_UNAVAILABLE',status:404})});
 assert.ok(error.includes('实体详情暂时不可用'));assert.ok(error.includes('没有可读取的已发布版本'));
 const loading=render({status:'loading'});assert.ok(loading.includes('正在按对象类型读取'));
});
test('provided chart is marked unverified, hostile labels are escaped, and empty/all-zero pies stay honest',()=>{
 const value={...chart('bar'),points:[{label:'<img src=x onerror=alert(1)>',value:1}],source:{kind:'provided',label:'用户提供'}};
 const html=renderToStaticMarkup(React.createElement(AgentChartView,{chart:value,canNavigate:true,onOpen(){}}));assert.ok(html.includes('未经平台取数核验'));assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img'));assert.ok(!html.includes('打开对象'));
 const empty=renderToStaticMarkup(React.createElement(AgentChartView,{chart:{...chart('bar'),points:[]},canNavigate:true,onOpen(){}}));assert.ok(empty.includes('暂无数据'));
 const zero=renderToStaticMarkup(React.createElement(AgentChartView,{chart:{...chart('pie'),points:[{label:'a',value:0}]},canNavigate:true,onOpen(){}}));assert.ok(zero.includes('暂无可展示的占比'));
});
test('actual registered chart activation remains revoked across account A to B to a later A login',()=>{
 const slots=new Map(),oldRef=React.useRef,oldSync=React.useSyncExternalStore,oldWindow=globalThis.window;
 let token='account-a@1',owner={current:token};
 React.useRef=()=>owner;React.useSyncExternalStore=(_subscribe,getSnapshot)=>getSnapshot();
 globalThis.window={location:{hash:''},dispatchEvent(){}};
 try{
  closeChartObject();
  const ctx={effect:run=>run(),slots:{inject:(_name,run)=>run(),register:(options,component)=>{slots.set(options.key??options.id,component);return()=>{};}}};
  compiled.exports.registerMetaOntoOSChartViews(ctx,{identityKey:()=>token,subscribe:()=>()=>{}});
  const View=slots.get('metaontoos_ontology_chart'),props={phase:'result',block:{kind:'tool-result',name:'metaontoos_ontology_chart',callId:'chart-call',isError:false,meta:{metaontoosChart:chart('bar')},subCalls:[]}};
  const first=View(props);first.props.onOpen('orders');assert.deepEqual(chartDrawerSnapshot(),{id:'orders',request:1,owner:'account-a@1'});assert.equal(window.location.hash,'');closeChartObject();
  token=undefined;assert.equal(View(props),null);token='account-b@3';assert.equal(View(props),null);token='account-a@5';assert.equal(View(props),null);first.props.onOpen('orders');assert.equal(window.location.hash,'');
  assert.equal(chartDrawerSnapshot(),null);
  owner={current:token};const cold=View(props);assert.ok(cold);cold.props.onOpen('orders');assert.deepEqual(chartDrawerSnapshot(),{id:'orders',request:1,owner:'account-a@5'});assert.equal(window.location.hash,'');closeChartObject();
  assert.equal(openChartObject('orders',''),undefined);assert.equal(chartDrawerSnapshot(),null);openChartObject('../secret','account-a@5');assert.equal(chartDrawerSnapshot(),null);
   const PathView=slots.get('metaontoos_ontology_path');assert.ok(PathView);
   const pathView=PathView({phase:'result',block:{kind:'tool-result',name:'metaontoos_ontology_path',callId:'path-call',isError:false,meta:{metaontoosPath:pathFixture},subCalls:[]}});
   assert.ok(pathView);pathView.props.onOpen('work-order');assert.deepEqual(chartDrawerSnapshot(),{id:'work-order',request:1,owner:'account-a@5'});
   closeChartObject();
   const ObjectView=slots.get('metaontoos_object_chart');assert.ok(ObjectView,'the object chart tool card is registered for live turns');
   const objectView=ObjectView({phase:'result',block:{kind:'tool-result',name:'metaontoos_object_chart',callId:'entity-call',isError:false,meta:{metaontoosChart:entityChart()},subCalls:[]}});
   assert.ok(objectView);
   objectView.props.onOpen('ot-mfg-0001-0001','ot-mfg-0001');
   assert.deepEqual(chartDrawerSnapshot(),{id:'ot-mfg-0001-0001',typeId:'ot-mfg-0001',request:1,owner:'account-a@5'});
  }finally{closeChartObject();React.useRef=oldRef;React.useSyncExternalStore=oldSync;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;}
});

const detailSnapshot={schemaVersion:1,revision:9,updatedAt:'2026-10-17T03:00:00.000Z',source:'database',model:{working:{
 objects:[{id:'orders',name:'订单',key:'orders',parentId:'',description:'交易订单',identifier:'order_id',lifecycle:['active'],example:'',semanticRefs:[],properties:[{id:'p1',name:'订单编号',key:'orderNo',type:'string',origin:'source',required:true,description:'业务单号'}]}],
 relations:[{id:'r1',name:'下单客户',from:'orders',to:'customer',cardinality:'1..1'}],
 actions:[{id:'a1',objectId:'orders',name:'创建订单',key:'create',goal:'建立订单'}],flows:[],bindings:[{id:'b1',objectId:'orders',name:'订单映射',key:'orders',sourceId:'crm',sourceEntity:'orders'}],
 rules:[],identityRules:[],valueRules:[],
},sources:[{id:'crm',name:'CRM'}],semantics:{items:[]},releases:[]}};
test('drawer body renders kernel definitions and the data-center semantic instance summary in place',()=>{
 const detail=chartObjectDetail(detailSnapshot,'orders');assert.ok(detail);
 const page={items:[{objectId:'ORD-001',typeId:'orders',model:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},revision:1,values:{}}],model:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},dataRevision:'11',authorizationRevision:'auth',pagination:{page:1,pageSize:1,total:42,totalPages:42}};
 const instances={status:'ready',summary:chartObjectInstanceSummary(page),readAt:'2026-10-17T03:02:00.000Z'};
 const html=renderToStaticMarkup(React.createElement(ChartObjectDrawerContent,{objectId:'orders',result:{status:'ready',detail,loadedAt:'2026-10-17T03:01:00.000Z'},instances,onClose(){},onRetry(){}}));
 for(const text of ['图表关联对象','订单','订单编号','下单客户','客户','创建订单','订单映射','orders · CRM','内核已发布模型','数据实例（数据中心语义契约）','数据中心语义对象契约','共 42 条','实例总数','分页','语义模型','local-ontology v22','不提供文件行证据'])assert.ok(html.includes(text),text);
 assert.ok(html.indexOf('基本信息')<html.indexOf('数据实例'));
 assert.ok(html.includes('role="dialog"'));assert.ok(html.includes('aria-modal="true"'));assert.ok(!html.includes('<script'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('https://'));
 assert.equal(html.includes('ORD-001'),false,'the semantic summary never invents rows from the page item');
 const empty=renderToStaticMarkup(React.createElement(ChartObjectDrawerContent,{objectId:'orders',result:{status:'ready',detail,loadedAt:'2026-10-17T03:01:00.000Z'},instances:{status:'ready',summary:chartObjectInstanceSummary({items:[],model:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},dataRevision:'11',authorizationRevision:'auth',pagination:{page:1,pageSize:1,total:0,totalPages:1}}),readAt:'2026-10-17T03:02:00.000Z'},onClose(){},onRetry(){}}));
 assert.ok(empty.includes('数据中心暂无该对象类型的实例记录'),'explicit empty state');
 assert.ok(empty.includes('不读取旧建模预览'),'empty state never falls back to legacy preview');
 const unavailable=renderToStaticMarkup(React.createElement(ChartObjectDrawerContent,{objectId:'orders',result:{status:'ready',detail,loadedAt:'2026-10-17T03:01:00.000Z'},instances:{status:'error',message:chartObjectInstanceError({code:'SEMANTIC_UNCONFIGURED'})},onClose(){},onRetry(){}}));
 assert.ok(unavailable.includes('数据实例暂时不可用'));
 assert.ok(unavailable.includes('尚未配置'));
 const missing=renderToStaticMarkup(React.createElement(ChartObjectDrawerContent,{objectId:'gone',result:{status:'missing'},instances:{status:'error',message:'对象已移除'},onClose(){},onRetry(){}}));
 assert.ok(missing.includes('对象已移除或不在可查看范围'));
});

test('the chart drawer consumes only the data-center semantic object contract, never the legacy modeling preview',()=>{
 const charts=readSource(new URL('../src/metaontoos-charts.tsx',import.meta.url),'utf8');
 const client=readSource(new URL('../src/client.tsx',import.meta.url),'utf8');
 // The last product consumer of the legacy preview route is gone: no preview import/type/injection.
 for(const forbidden of ['/api/ontology/modeling/preview','DataPreviewResult','DataPreviewRequest','PreviewRecords','chartObjectPreviewModes','preview:(request','preview={options.preview}','modeling.preview'])assert.equal(charts.includes(forbidden)||client.includes('modeling.preview')&&forbidden==='modeling.preview',false,'legacy preview consumer removed: '+forbidden);
 assert.ok(charts.includes('readObjectInstances'),'the drawer takes an injected semantic object reader');
 assert.ok(client.includes('readObjectInstances'),'the host injects the semantic object reader');
 assert.ok(client.includes("semantic.objects({modelId,version,typeId:objectTypeId,page:1,pageSize:1}"),'the reader calls GET /api/data/semantic/objects page 1 size 1');
 assert.ok(client.includes('loadObjectDetail'),'the host injects the type-first entity detail reader');
 assert.ok(client.includes('loadTypeSnapshot'),'the type active version is read by typeId');
 assert.ok(client.includes('?typeId=${encodeURIComponent(typeId)}'),'the active model read names the object type');
 assert.ok(client.includes('readTypeInstances'),'instance totals use the type-first objects read');
 assert.ok(client.includes("new URLSearchParams({ typeId: input.typeId, page: String(input.page), pageSize: String(input.pageSize) })"),'the objects read carries typeId/page/pageSize for the host rewrite');
 assert.ok(charts.includes('metaontoos_object_chart'),'the object chart tool view is registered');
 assert.equal(charts.includes('/api/ontology/model')||client.includes('/api/ontology/model'),false,'never calls the retired /api/ontology/model route');
});

const pathFixture={schemaVersion:1,kind:'metaontoos-path',mode:'ontology',status:'complete',title:'订单 → 工单',nodes:[
 {objectId:'orders',label:'订单',key:'order'},{objectId:'work-order',label:'工单',key:'workOrder'},
],edges:[{relationId:'rel-work-order',label:'has_work_order',from:'orders',to:'work-order',traversal:'forward',cardinality:'0..n'}],source:{kind:'ontology-model',label:'本体关系路径 · 建模定义',revision:9,readAt:'2026-10-17T03:00:00.000Z'}};
test('path card renders an auditable ontology chain and keeps node activation explicit',()=>{
 const opened=[],html=renderToStaticMarkup(React.createElement(AgentPathView,{path:pathFixture,canNavigate:true,onOpen:id=>opened.push(id)}));
 for(const text of ['图谱推理路径','订单 → 工单','订单','工单','has_work_order','本体关系定义路径','不代表已核验的业务实例证据'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('<script'));assert.ok(!html.includes('https://'));
 const tree=AgentPathView({path:pathFixture,canNavigate:true,onOpen:id=>opened.push(id)}),node=find(tree,element=>element.props['aria-label']==='查看对象：订单');
 assert.ok(node);node.props.onClick();assert.deepEqual(opened,['orders']);
 const disabled=find(AgentPathView({path:pathFixture,canNavigate:false,onOpen:id=>opened.push(id)}),element=>element.props['aria-label']==='查看对象：订单');
 assert.equal(disabled.props.disabled,true);
 const noPath=renderToStaticMarkup(React.createElement(AgentPathView,{path:{...pathFixture,status:'no-path',edges:[],message:'未找到路径。'},canNavigate:true,onOpen(){}}));
 assert.ok(noPath.includes('未找到路径'));
});
