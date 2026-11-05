import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,dataButton,dataText} from './data-integration-component-driver.mjs';

const driver=integrationComponentDriver();
const metricId='11111111-1111-4111-8111-111111111111';
const definition={
  source:{kind:'asset',id:'asset-one'},
  measures:[{id:'m1',name:'金额合计',type:'sum',columnId:'column-2'}],
  dimensions:[{id:'d1',name:'客户',columnId:'column-1'}],
  filters:[],
};
const view=(overrides={})=>({
  id:metricId,name:'订单金额',revision:2,definition,digest:'a'.repeat(64),status:'active',
  createdBy:'owner',createdAt:'2026-11-05T08:00:00.000Z',updatedAt:'2026-11-05T08:00:00.000Z',...overrides,
});
const versions=[{revision:2,digest:'a'.repeat(64),createdBy:'owner',createdAt:'2026-11-05T08:00:00.000Z'},{revision:1,digest:'b'.repeat(64),createdBy:'owner',createdAt:'2026-11-04T08:00:00.000Z'}];
const columns=[{id:'column-1',column:1,name:'客户',types:{}},{id:'column-2',column:2,name:'金额',types:{}}];
const queryResult={
  rows:[{dimensions:{d1:'甲'},measures:{m1:'30'}},{dimensions:{d1:'乙'},measures:{m1:'20'}}],
  totals:{measures:{m1:'50'},rowCount:3},
  evidence:{definitionRevision:2,digest:'a'.repeat(64),sourceDigest:'c'.repeat(64),rowCount:3,matchedRowCount:3,groupCount:2,truncated:false,generatedAt:'2026-11-05T08:00:00.000Z'},
};
const diff={
  from:1,to:2,
  changes:[{kind:'measure',change:'modified',id:'m1',classification:'BREAKING',details:'金额合计（sum · column-2） → 金额合计（avg · column-2）'}],
  summary:{breaking:1,compatible:0},
};
const consistency={
  consistent:false,
  a:{revision:1,digest:'b'.repeat(64),rowCount:3,groupCount:2},
  b:{revision:2,digest:'a'.repeat(64),rowCount:3,groupCount:2},
  differences:{onlyInA:['d1=丙'],onlyInB:[],rows:[{group:'d1=甲',measures:{m1:{a:'30',b:'15'}}}],totals:{m1:{a:'50',b:'25'}}},
};
const baseService=(overrides={})=>({
  metricDefinitions:async()=>({items:[view()]}),
  metricDefinition:async()=>({...view(),recentVersions:versions}),
  metricVersions:async()=>({items:versions}),
  list:async()=>({items:[{id:'asset-one',name:'订单',kind:'table'}]}),
  get:async()=>({columns}),
  queryMetric:async()=>queryResult,
  diffMetricVersions:async()=>diff,
  checkMetricConsistency:async()=>consistency,
  ...overrides,
});
const change=(tree,name,value)=>{const element=findDataElement(tree,item=>item.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const clickLabel=(view,label)=>{const element=findDataElement(view.tree,item=>item.type==='button'&&item.props['aria-label']===label);assert.ok(element,label);element.props.onClick();};
const clickText=(view,text)=>{const element=findDataElement(view.tree,item=>item.type==='button'&&dataText([item]).includes(text));assert.ok(element,text);element.props.onClick();};

test('creating a metric sends declared measures, dimensions and optional grain only',async()=>{
 const calls=[],service=baseService({createMetricDefinition:async input=>{calls.push(input);return {...view(),...input,revision:1};}});
 const mounted=driver.mount(driver.DataMetricPanel,{service});await mounted.flush();
 change(mounted.tree,'metric-name','订单金额');await mounted.flush();
 change(mounted.tree,'metric-source','asset-one');await mounted.flush();
 change(mounted.tree,'metric-measure-name-0','金额合计');await mounted.flush();
 change(mounted.tree,'metric-measure-type-0','sum');await mounted.flush();
 change(mounted.tree,'metric-measure-column-0','column-2');await mounted.flush();
 clickText(mounted,'添加维度');await mounted.flush();
 change(mounted.tree,'metric-dimension-id-0','d1');await mounted.flush();
 change(mounted.tree,'metric-dimension-name-0','客户');await mounted.flush();
 change(mounted.tree,'metric-dimension-column-0','column-1');await mounted.flush();
 clickText(mounted,'保存指标定义');await mounted.flush();
 assert.deepEqual(calls.at(-1),{name:'订单金额',definition:{
  source:{kind:'asset',id:'asset-one'},
  measures:[{id:'m1',name:'金额合计',type:'sum',columnId:'column-2'}],
  dimensions:[{id:'d1',name:'客户',columnId:'column-1'}],filters:[],
 }});
 assert.match(dataText(mounted.tree),/已创建指标定义：订单金额（修订 1）/);
 mounted.unmount();
});

test('querying a metric sends the declared group, filters and bounded limit',async()=>{
 const calls=[],service=baseService({queryMetric:async(id,input)=>{calls.push({id,input});return queryResult;}});
 const mounted=driver.mount(driver.DataMetricPanel,{service});await mounted.flush();
 clickLabel(mounted,'查看指标定义 11111111…');await mounted.flush();
 const group=findDataElement(mounted.tree,item=>item.props['aria-label']==='分组 d1');assert.ok(group);
 group.props.onChange({target:{checked:true}});await mounted.flush();
 clickText(mounted,'添加查询过滤');await mounted.flush();
 change(mounted.tree,'query-metric-filter-column-0','column-1');await mounted.flush();
 change(mounted.tree,'query-metric-filter-value-0','甲');await mounted.flush();
 change(mounted.tree,'metric-query-limit','20');await mounted.flush();
 clickText(mounted,'执行指标查询');await mounted.flush();
 assert.equal(calls.length,1);assert.equal(calls[0].id,metricId);
 assert.deepEqual(calls[0].input,{filters:[{columnId:'column-1',op:'eq',value:'甲'}],groupBy:['d1'],limit:20});
 const text=dataText(mounted.tree);
 assert.match(text,/命中 3 行/);assert.match(text,/甲/);assert.match(text,/30/);assert.match(text,/合计：金额合计=50/);
 assert.match(text,/定义摘要 aaaaaaaaaaaa/);
 mounted.unmount();
});

test('version diff and consistency are shown with explicit classifications',async()=>{
 const mounted=driver.mount(driver.DataMetricPanel,{service:baseService()});await mounted.flush();
 clickLabel(mounted,'查看指标定义 11111111…');await mounted.flush();
 change(mounted.tree,'metric-diff-from','1');await mounted.flush();
 change(mounted.tree,'metric-diff-to','2');await mounted.flush();
 clickText(mounted,'口径版本对比');await mounted.flush();
 let text=dataText(mounted.tree);
 assert.match(text,/1 项破坏性变更/);assert.match(text,/BREAKING/);assert.match(text,/avg/);
 clickText(mounted,'一致性对比');await mounted.flush();
 text=dataText(mounted.tree);
 assert.match(text,/不一致/);assert.match(text,/仅起始版本有/);assert.match(text,/d1=甲/);assert.match(text,/50 → 25/);
 mounted.unmount();
});

test('metric errors, disabled definitions and unsupported services are explicit',async()=>{
 const denied=driver.mount(driver.DataMetricPanel,{service:baseService({metricDefinitions:async()=>{throw Object.assign(new Error('无权限'),{status:403});}})});await denied.flush();
 assert.match(dataText(denied.tree),/当前账号没有读取指标定义的权限。/);

 const disabled=driver.mount(driver.DataMetricPanel,{service:baseService({metricDefinitions:async()=>({items:[view({status:'disabled'})]})})});await disabled.flush();
 const execute=findDataElement(disabled.tree,item=>item.type==='button'&&dataText([item]).includes('执行指标查询'));
 assert.equal(execute,null,'query controls only appear after selecting a definition');
 clickLabel(disabled,'查看指标定义 11111111…');await disabled.flush();
 const disabledQuery=findDataElement(disabled.tree,item=>item.type==='button'&&dataText([item]).includes('执行指标查询'));
 assert.equal(disabledQuery.props.disabled,true);
 assert.match(dataText(disabled.tree),/指标定义已停用，不能查询/);

 const invalid=driver.mount(driver.DataMetricPanel,{service:baseService({queryMetric:async()=>{throw Object.assign(new Error('只能过滤已声明列'),{code:'METRIC_UNDECLARED_COLUMN'});}})});await invalid.flush();
 clickLabel(invalid,'查看指标定义 11111111…');await invalid.flush();
 clickText(invalid,'执行指标查询');await invalid.flush();
 assert.match(dataText(invalid.tree),/只能过滤指标已声明的维度或度量列/);

 const unsupported=driver.mount(driver.DataMetricPanel,{service:{list:async()=>({items:[]}),get:async()=>({columns:[]})}});await unsupported.flush();
 assert.match(dataText(unsupported.tree),/当前数据服务不支持指标定义/);
 denied.unmount();disabled.unmount();invalid.unmount();unsupported.unmount();
});
