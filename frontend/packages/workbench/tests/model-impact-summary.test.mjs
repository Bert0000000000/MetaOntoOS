import test from 'node:test';
import assert from 'node:assert/strict';
import {dataComponentDriver,dataText,findDataElement} from './data-component-driver.mjs';
const driver=dataComponentDriver();
const modelId='supply',version='22';
const definition={modelId,version,objectTypes:[{id:'device',properties:[]}],relationTypes:[]};
const impact={model:{modelId,version,fromDigest:'a'.repeat(64),candidateDigest:'b'.repeat(64)},scope:{assets:2,runs:3,truncated:false},breaking:[{assetId:'asset-a',assetName:'设备表',datasetId:'d'.repeat(64),typeId:'device',runId:'run-1',collection:'property',item:'status',kind:'property-removed',reason:'映射运行 run-1 写入的属性 status 不在候选对象 device 中。'}],additive:[{collection:'property',item:'device.name',kind:'property-added',reason:'候选模型新增属性。'}],consumers:{applicationActions:[{kind:'application-action',id:'supply:inspect',name:'巡检',evidence:'候选模型动作 inspect 引用受影响对象类型 device。'}],applicationFlows:[],semanticQueries:[{kind:'semantic-query',id:'object:supply:device',name:'设备（语义对象查询）',evidence:'候选模型通过对象查询暴露 device。'}],mappings:[{kind:'mapping',id:'run-1',name:'映射运行 · 设备表 / device',evidence:'映射运行 run-1 写入对象类型 device。'}]},incomplete:{warnings:['MAPPING_RUNS_TRUNCATED: 仅分析最近 200 次。']},generatedAt:'2026-11-06T00:00:00.000Z'};
test('model impact summary shows an explicit not-connected state instead of fabricated numbers',async()=>{
 const view=driver.mount(driver.DataCenterModelImpact,{modelId,version,candidateDefinition:definition});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/尚未接入/);assert.match(text,/不显示 0 或伪造影响数字/);
 assert.equal(text.includes('Breaking'),false);
 view.unmount();
});
test('model impact summary reads the data center contract and renders scope, breaking evidence, consumers and warnings',async()=>{
 const calls=[];const service={modelImpact:async(input)=>{calls.push(input);return impact;}};
 const view=driver.mount(driver.DataCenterModelImpact,{service,modelId,version,candidateDefinition:definition});await view.flush();
 assert.equal(calls.length,1);
 assert.equal(calls[0].modelId,modelId);assert.equal(calls[0].version,version);assert.equal(calls[0].candidateDefinition,definition);
 const text=dataText(view.tree);
 assert.match(text,/2 个数据资产/);assert.match(text,/3 个映射运行/);assert.match(text,/Breaking/);assert.match(text,/设备表/);assert.match(text,/property-removed/);assert.match(text,/应用动作|application-action/);assert.match(text,/MAPPING_RUNS_TRUNCATED/);assert.match(text,/只读分析，不写库/);
 // 本体身份就是页面上下文，摘要只提候选版本，不再把模型容器拼成 “local-ontology / 22” 层级。
 assert.match(text,/候选版本/);assert.equal(text.includes('supply'),false,'the model id is not repeated as a hierarchy');
 view.unmount();
});
test('empty breaking keeps scope and consumer evidence instead of claiming zero risk',async()=>{
 const empty={...impact,breaking:[],additive:[],consumers:{applicationActions:[],applicationFlows:[],semanticQueries:[],mappings:[]},incomplete:{warnings:['NO_MAPPING_RUNS: 当前工作区没有引用该模型的映射运行。']}};
 const view=driver.mount(driver.DataCenterModelImpact,{service:{modelImpact:async()=>empty},modelId,version,candidateDefinition:definition});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/没有已登记映射运行会被此候选定义破坏/);assert.match(text,/不代表不存在未登记消费者/);assert.match(text,/NO_MAPPING_RUNS/);
 assert.equal(text.includes('0 项风险'),false);
 view.unmount();
});
test('contract failures are shown as errors and never rendered as an empty summary',async()=>{
 const view=driver.mount(driver.DataCenterModelImpact,{service:{modelImpact:async()=>{throw Object.assign(Error('当前身份没有此操作的权限。'),{code:'FORBIDDEN',status:403});}},modelId,version,candidateDefinition:definition});await view.flush();
 const tree=view.tree,alert=findDataElement(tree,element=>element.type==='p'&&element.props.role==='alert');
 assert.ok(alert);assert.match(dataText(alert),/没有此操作的权限/);
 assert.equal(dataText(tree).includes('2 个数据资产'),false);
 view.unmount();
});
test('a candidate without a workbench draft shows an explicit missing-draft state',async()=>{
 const view=driver.mount(driver.DataCenterModelImpact,{service:{modelImpact:async()=>impact},modelId,version});await view.flush();
 assert.match(dataText(view.tree),/缺少当前模型草稿标识/);
 view.unmount();
});

test('readable impact labels lead with business meaning and keep raw codes in expandable technical details',async()=>{
 const view=driver.mount(driver.DataCenterModelImpact,{service:{modelImpact:async()=>impact},modelId,version,candidateDefinition:definition});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/属性被移除/);assert.match(text,/技术详情/);assert.match(text,/property-removed/,'raw code stays available in the technical fold');
 assert.match(text,/应用动作/);assert.match(text,/映射运行/);assert.match(text,/映射运行数量超过分析上限|映射运行超过/);
 const details=findDataElement(view.tree,e=>e.type==='details'&&dataText(e).includes('property-removed'));
 assert.ok(details,'the raw breaking code lives inside a details disclosure');
 view.unmount();
});
