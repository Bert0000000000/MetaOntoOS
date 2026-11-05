import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
import {chartObjectDetail,chartObjectInstanceSummary} from '../src/chart-object-detail.mjs';
const require=createRequire(import.meta.url),runtimeRequire=createRequire(new URL('../.local/package.json',import.meta.url)),frontendRequire=createRequire(new URL('../../../frontend/package.json',import.meta.url));
const {buildSync}=runtimeRequire('esbuild'),React=frontendRequire('react'),{renderToStaticMarkup}=frontendRequire('react-dom/server');
const bundled=buildSync({entryPoints:[new URL('../src/metaontoos-charts.tsx',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1')],bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundled.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?React:require(name),compiled,compiled.exports);
const {AgentChartView,AgentPathView,ChartObjectDrawerContent,chartDrawerSnapshot,closeChartObject,openChartObject}=compiled.exports;
const source={kind:'ontology-model',label:'内核已发布模型 · 属性数量',revision:3,readAt:'2026-10-16T06:00:00.000Z'};
const chart=type=>({schemaVersion:1,kind:'metaontoos-chart',chart:type,title:'对象统计',unit:'个',points:[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}},{label:'客户',value:1,target:{kind:'ontology-object',objectId:'customer'}}],source});
function find(tree,predicate){if(Array.isArray(tree)){for(const child of tree){const match=find(child,predicate);if(match)return match;}return null;}if(!React.isValidElement(tree))return null;if(predicate(tree))return tree;if(typeof tree.type==='function')return find(tree.type(tree.props),predicate);return find(tree.props.children,predicate);}
test('all chart types render visible source/values and accessible data fallback without remote assets',()=>{
 for(const type of ['bar','line','pie']){const html=renderToStaticMarkup(React.createElement(AgentChartView,{chart:chart(type),canNavigate:true,onOpen(){}}));assert.ok(html.includes('<svg'));assert.ok(html.includes('订单'));assert.ok(html.includes('内核已发布模型'));assert.ok(html.includes('v3'));assert.ok(html.includes('<table'));assert.ok(!html.includes('<script'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('https://'));}
});
test('bar activation opens only the server object identity and is inert after identity changes',()=>{
 const opened=[],tree=AgentChartView({chart:chart('bar'),canNavigate:true,onOpen:id=>opened.push(id)}),bar=find(tree,element=>element.props['data-chart-object']==='orders');
 assert.ok(bar);bar.props.onClick();bar.props.onKeyDown({key:'Enter',preventDefault(){}});assert.deepEqual(opened,['orders','orders']);
 const disabled=find(AgentChartView({chart:chart('bar'),canNavigate:false,onOpen:id=>opened.push(id)}),element=>element.props['data-chart-object']==='orders');assert.equal(disabled.props.role,undefined);disabled.props.onClick?.();assert.deepEqual(opened,['orders','orders']);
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
 }finally{closeChartObject();React.useRef=oldRef;React.useSyncExternalStore=oldSync;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;}
});

const detailSnapshot={schemaVersion:1,revision:9,updatedAt:'2026-10-17T03:00:00.000Z',source:'database',model:{working:{
 objects:[{id:'orders',name:'订单',key:'orders',parentId:'',description:'交易订单',identifier:'order_id',lifecycle:['active'],example:'',semanticRefs:[],properties:[{id:'p1',name:'订单编号',key:'orderNo',type:'string',origin:'source',required:true,description:'业务单号'}]}],
 relations:[{id:'r1',name:'下单客户',from:'orders',to:'customer',cardinality:'1..1'}],
 actions:[{id:'a1',objectId:'orders',name:'创建订单',key:'create',goal:'建立订单'}],flows:[],bindings:[{id:'b1',objectId:'orders',name:'订单映射',key:'orders',sourceId:'crm',sourceEntity:'orders'}],
 rules:[],identityRules:[],valueRules:[],
},sources:[{id:'crm',name:'CRM'}],semantics:{items:[]},releases:[]}};
test('drawer body renders the related model data in place with no script or remote navigation',()=>{
 const detail=chartObjectDetail(detailSnapshot,'orders');assert.ok(detail);
 const preview={revision:9,mode:'draft',modelVersion:null,objectId:'orders',status:'available',message:'只读来源副本，按来源并列展示。',sources:[{bindingId:'b1',sourceId:'crm',sourceName:'CRM',sourceEntity:'orders',example:false,adapter:'persisted-registered-source-copy',status:'available',message:'读取数据库中已登记的来源副本。',missingFields:[],rows:[{recordId:'ORD-001',updatedAt:'2026-10-17T02:00:00.000Z',values:{p1:'A-001'},missingFields:[]}]}]};
 const instances={status:'ready',snapshot:detailSnapshot,object:detailSnapshot.model.working.objects[0],result:preview,summary:chartObjectInstanceSummary(preview)};
 const html=renderToStaticMarkup(React.createElement(ChartObjectDrawerContent,{objectId:'orders',result:{status:'ready',detail,loadedAt:'2026-10-17T03:01:00.000Z'},instances,onClose(){},onRetry(){}}));
 for(const text of ['图表关联对象','订单','订单编号','下单客户','客户','创建订单','订单映射','orders · CRM','内核已发布模型','数据实例','数据由数据中心提供','ORD-001','A-001'])assert.ok(html.includes(text),text);
 assert.ok(html.indexOf('基本信息')<html.indexOf('数据实例'));assert.ok(html.includes('查看对象结构'));
 assert.ok(html.includes('role="dialog"'));assert.ok(html.includes('aria-modal="true"'));assert.ok(!html.includes('<script'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('https://'));
 const missing=renderToStaticMarkup(React.createElement(ChartObjectDrawerContent,{objectId:'gone',result:{status:'missing'},instances:{status:'error',message:'对象已移除'},onClose(){},onRetry(){}}));
 assert.ok(missing.includes('对象已移除或不在可查看范围'));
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
