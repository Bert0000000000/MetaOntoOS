import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
const require=createRequire(import.meta.url),runtimeRequire=createRequire(new URL('../.local/package.json',import.meta.url)),frontendRequire=createRequire(new URL('../../../frontend/package.json',import.meta.url));
const {buildSync}=runtimeRequire('esbuild'),React=frontendRequire('react'),{renderToStaticMarkup}=frontendRequire('react-dom/server');
const bundled=buildSync({entryPoints:[new URL('../src/metaontoos-charts.tsx',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1')],bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundled.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?React:require(name),compiled,compiled.exports);
const {AgentChartView}=compiled.exports;
const source={kind:'ontology-model',label:'本体草稿 · 属性数量',revision:3,readAt:'2026-10-16T06:00:00.000Z'};
const chart=type=>({schemaVersion:1,kind:'metaontoos-chart',chart:type,title:'对象统计',unit:'个',points:[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}},{label:'客户',value:1,target:{kind:'ontology-object',objectId:'customer'}}],source});
function find(tree,predicate){if(Array.isArray(tree)){for(const child of tree){const match=find(child,predicate);if(match)return match;}return null;}if(!React.isValidElement(tree))return null;if(predicate(tree))return tree;if(typeof tree.type==='function')return find(tree.type(tree.props),predicate);return find(tree.props.children,predicate);}
test('all chart types render visible source/values and accessible data fallback without remote assets',()=>{
 for(const type of ['bar','line','pie']){const html=renderToStaticMarkup(React.createElement(AgentChartView,{chart:chart(type),canNavigate:true,onOpen(){}}));assert.ok(html.includes('<svg'));assert.ok(html.includes('订单'));assert.ok(html.includes('本体草稿'));assert.ok(html.includes('v3'));assert.ok(html.includes('<table'));assert.ok(!html.includes('<script'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('https://'));}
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
  const ctx={effect:run=>run(),slots:{inject:(_name,run)=>run(),register:(options,component)=>{slots.set(options.key??options.id,component);return()=>{};}}};
  compiled.exports.registerMetaOntoOSChartViews(ctx,{identityKey:()=>token,subscribe:()=>()=>{}});
  const View=slots.get('metaontoos_ontology_chart'),props={phase:'result',block:{kind:'tool-result',name:'metaontoos_ontology_chart',callId:'chart-call',isError:false,meta:{metaontoosChart:chart('bar')},subCalls:[]}};
  const first=View(props);first.props.onOpen('orders');assert.equal(window.location.hash,'#ontology-object=orders');window.location.hash='';
  token=undefined;assert.equal(View(props),null);token='account-b@3';assert.equal(View(props),null);token='account-a@5';assert.equal(View(props),null);first.props.onOpen('orders');assert.equal(window.location.hash,'');
  owner={current:token};const cold=View(props);assert.ok(cold);cold.props.onOpen('orders');assert.equal(window.location.hash,'#ontology-object=orders');
 }finally{React.useRef=oldRef;React.useSyncExternalStore=oldSync;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;}
});
