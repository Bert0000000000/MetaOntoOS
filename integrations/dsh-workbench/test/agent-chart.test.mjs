import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAgentChart,ontologyChart,providedChart,chartsFromToolData,ontologyObjectFromHash,ontologyObjectHash,businessObjectFromHash,businessObjectHash} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';

const readAt='2026-10-16T06:00:00.000Z';
const snapshot=()=>({schemaVersion:1,revision:7,updatedAt:'2026-10-16T05:00:00.000Z',source:'database',model:{schemaVersion:2,working:{objects:[{id:'orders',name:'订单',properties:[{id:'id'},{id:'amount'}]},{id:'customer',name:'客户',properties:[{id:'id'}]}],relations:[{from:'orders',to:'customer'},{from:'orders',to:'orders'}]}}});
const sample=()=>({schemaVersion:1,kind:'metaontoos-chart',chart:'bar',title:'各对象属性数量',unit:'个',points:[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}}],source:{kind:'ontology-model',label:'本体草稿 · 属性数量',revision:7,readAt}});

test('ontology charts calculate authorized snapshot values and server-owned drilldown identities',()=>{
 const input=snapshot(),before=structuredClone(input),value=ontologyChart(input,{chart:'bar',metric:'properties'},readAt);
 assert.deepEqual(value.points,[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}},{label:'客户',value:1,target:{kind:'ontology-object',objectId:'customer'}}]);
 assert.deepEqual(value.source,{kind:'ontology-model',label:'本体草稿 · 属性数量',revision:7,readAt});assert.deepEqual(input,before);
 assert.deepEqual(ontologyChart(input,{chart:'pie',metric:'relations'},readAt).points.map(p=>p.value),[2,1]);
 assert.deepEqual(ontologyChart(input,{chart:'line',metric:'properties',objectIds:['customer']},readAt).points,[{label:'客户',value:1,target:{kind:'ontology-object',objectId:'customer'}}]);
 assert.throws(()=>ontologyChart(input,{chart:'bar',metric:'properties',objectIds:['missing']},readAt));
 assert.throws(()=>ontologyChart(input,{chart:'bar',metric:'properties',objectIds:['orders','orders']},readAt));
});

test('provided charts never accept a business target or promote claimed source to platform evidence',()=>{
 const value=providedChart({chart:'line',title:'月度分析',unit:'万元',source:'用户粘贴的三个月统计',points:[{label:'一月',value:12.5},{label:'二月',value:0}]});
 assert.deepEqual(value.source,{kind:'provided',label:'用户粘贴的三个月统计'});assert.equal(value.points[0].target,undefined);
 assert.throws(()=>providedChart({chart:'bar',title:'x',unit:'',source:'提供数据',points:[{label:'x',value:2,target:{kind:'ontology-object',objectId:'orders'}}]}));
 assert.throws(()=>validateAgentChart({...value,source:{kind:'provided',label:'提供数据'},points:sample().points}));
});

test('chart validation rejects malformed replay, nonfinite/huge numbers, excessive points and active content fields',()=>{
 for(const value of [NaN,Infinity,-Infinity,1e100])assert.throws(()=>validateAgentChart({...sample(),points:[{label:'bad',value}]}));
 for(const patch of [{chart:'html'},{schemaVersion:2},{url:'https://example.com'},{script:'alert(1)'},{points:Array.from({length:51},()=>({label:'x',value:1}))},{title:'x'.repeat(201)},{source:{kind:'ontology-model',label:'x',revision:-1,readAt}},{source:{kind:'ontology-model',label:'x',revision:7,readAt:'not-a-date'}}])assert.throws(()=>validateAgentChart({...sample(),...patch}));
 assert.throws(()=>validateAgentChart({...sample(),chart:'pie',points:[{label:'negative',value:-1}]}));
 const a=sample(),valid=validateAgentChart(a);a.points[0].value=100;assert.equal(valid.points[0].value,2);
 assert.deepEqual(validateAgentChart({...sample(),points:[]}).points,[]);
});

test('reply replay extracts only successful registered chart results and deduplicates nested calls',()=>{
 const chart=sample(),root={kind:'tool-result',callId:'c1',name:'metaontoos_ontology_chart',isError:false,meta:{metaontoosChart:chart},subCalls:[]};
 const data=[{root},{root:{...root,callId:'c2',name:'untrusted_tool'}},{root:{...root,callId:'c3',isError:true}},{root:{...root,callId:'parent',name:'run_code',meta:null,subCalls:[root]}}];
 assert.deepEqual(chartsFromToolData(data),[{callId:'c1',chart}]);
 assert.deepEqual(chartsFromToolData([{root:{...root,meta:{metaontoosChart:{...chart,script:'bad'}}}}]),[]);
 assert.deepEqual(chartsFromToolData([{root:{...root,kind:'tool-call'}}]),[]);
});

test('object navigation is exact, encoded and rejects other fragments or injected destinations',()=>{
 assert.equal(ontologyObjectHash('orders'),'#ontology-object=orders');assert.equal(ontologyObjectFromHash('#ontology-object=orders'),'orders');
 for(const value of ['#ontology-recognition=orders','#ontology-object=orders&url=evil','#ontology-object=..%2Fsecret','#ontology-object=%00','#ontology-object=https%3A%2F%2Fevil'])assert.equal(ontologyObjectFromHash(value),undefined);
 assert.throws(()=>ontologyObjectHash('../secret'));
});
test('data center business-object deep links stay in the read-only data surface and are exact',()=>{
 assert.equal(businessObjectHash('record-1'),'#data-object=record-1');assert.equal(businessObjectFromHash('#data-object=record-1'),'record-1');
 for(const value of ['#ontology-object=record-1','#data-object=record-1&url=evil','#data-object=..%2Fsecret','#data-object=%00'])assert.equal(businessObjectFromHash(value),undefined);
 assert.throws(()=>businessObjectHash('../secret'));
});

const typeSource=()=>({kind:'object-type',label:'制造 · 设备台账 0001',typeId:'ot-mfg-0001',typeVersion:'1.1',digest:'a'.repeat(64),revision:2,readAt,totalRows:100,scannedRows:100,complete:true});
const entityChart=()=>({schemaVersion:1,kind:'metaontoos-chart',chart:'bar',title:'设备台账 · 金额 Top 2',unit:'元',points:[{label:'设备 A',value:4515,target:{kind:'object-instance',objectId:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'}}],source:typeSource()});

test('object-type entity charts bind verified coverage and entity detail targets to one type version',()=>{
 const value=validateAgentChart(entityChart());
 assert.deepEqual(value.source,typeSource());
 assert.deepEqual(value.points[0].target,{kind:'object-instance',objectId:'ot-mfg-0001-0001',typeId:'ot-mfg-0001'});
 const partial=validateAgentChart({...entityChart(),source:{...typeSource(),scannedRows:50,complete:false}});
 assert.equal(partial.source.complete,false);assert.equal(partial.source.scannedRows,50);
 for(const patch of [
  {source:{...typeSource(),complete:true,scannedRows:50}},
  {source:{...typeSource(),scannedRows:101}},
  {source:{...typeSource(),totalRows:-1}},
  {source:{...typeSource(),digest:'not-a-digest'}},
  {source:{...typeSource(),typeVersion:'bad version'}},
  {points:[{label:'x',value:1,target:{kind:'ontology-object',objectId:'ot-mfg-0001'}}]},
  {points:[{label:'x',value:1,target:{kind:'object-instance',objectId:'ot-mfg-0001-0001',typeId:'ot-other'}}]},
 ])assert.throws(()=>validateAgentChart({...entityChart(),...patch}));
});

test('entity chart replay is accepted only from the object chart tool with object-type evidence',()=>{
 const chart=entityChart(),root={kind:'tool-result',callId:'e1',name:'metaontoos_object_chart',isError:false,meta:{metaontoosChart:chart},subCalls:[]};
 assert.deepEqual(chartsFromToolData([{root}]),[{callId:'e1',chart}]);
 assert.deepEqual(chartsFromToolData([{root:{...root,name:'metaontoos_ontology_chart'}}]),[]);
 const malformed={...root,meta:{metaontoosChart:{...chart,source:{...typeSource(),complete:true,scannedRows:1}}}};
 assert.deepEqual(chartsFromToolData([{root:malformed}]),[]);
});
