import test from 'node:test';
import assert from 'node:assert/strict';
import {dataComponentDriver,findDataElement,dataText} from './data-component-driver.mjs';
import {dataAsset,dataCatalog,dataDetail,dataRows} from './data-fixtures.mjs';

const driver=dataComponentDriver();
const dataset='a'.repeat(64);
const choose=async(page,name)=>{
 const back=findDataElement(page.tree,element=>element.type==='button'&&dataText(element)==='返回数据目录');
 if(back){back.props.onClick();await page.flush();}
 findDataElement(page.tree,element=>element.type==='button'&&element.props['aria-label']==='查看资产：'+name).props.onClick();
};
const tab=(page,name)=>findDataElement(page.tree,element=>element.type==='button'&&element.props.role==='tab'&&dataText(element)===name).props.onClick();
const impact={asset:{id:dataAsset.id,datasetId:dataset,kind:'table',sheet:'设备清单',name:'设备',sourceName:'设备台账.xlsx'},
 dataset:{id:dataset,name:'设备',mode:'copy',sourceKind:'file'},
 mappings:[{runId:'11111111-1111-4111-8111-111111111111',model:{modelId:'m-device',version:'1.0.0',digest:'b'.repeat(64)},typeId:'t_device',status:'committed',completedAt:'2026-11-05T01:00:00.000Z',columns:[{columnId:'column-2',columnName:'设备编码',propertyId:'p_code',propertyName:'设备编码'}]}],
 objects:[{typeId:'t_device',objectTypeName:'设备',properties:[{propertyId:'p_code',propertyName:'设备编码',kind:'string'}]}],
 relations:[{typeId:'r_site',name:'位于',roles:[{roleId:'from',objectTypeIds:['t_device']}],source:'mapping'}],
 models:[{modelId:'m-device',version:'1.0.0',published:true}],
 consumers:[{kind:'application-action',id:'a_update',name:'更新设备',evidence:'模型 m-device@1.0.0 的动作 a_update 引用对象类型 t_device。'}],
 warnings:[],generatedAt:'2026-11-05T02:00:00.000Z'};
const mount=(impactRead)=>driver.mount(driver.DataImpactPanel,{service:{impact:impactRead},assetId:dataAsset.id});

test('asset detail mounts the impact block in the business tab with the selected asset',async()=>{
 const page=driver.mount(driver.DataPage,{service:{list:async()=>dataCatalog,get:async()=>dataDetail,rows:async()=>dataRows}});
 await page.flush();await choose(page,'设备');await page.flush();tab(page,'业务关联');await page.flush();
 const panel=findDataElement(page.tree,element=>element.type?.name==='DataImpactPanel');
 assert.ok(panel);assert.equal(panel.props.assetId,dataAsset.id);
 page.unmount();
});

test('impact block shows the report with column-level localization and consumers',async()=>{
 const panel=mount(async()=>impact);await panel.flush();
 const text=dataText(panel.tree);
 assert.match(text,/影响分析/);assert.match(text,/设备编码/);assert.match(text,/p_code/);assert.match(text,/更新设备/);assert.match(text,/已关联/);assert.match(text,/位于/);
 panel.unmount();
});

test('an empty impact result is an explicit no-downstream state, not a failure',async()=>{
 const empty={...impact,mappings:[],objects:[],relations:[],models:[],consumers:[],warnings:[]};
 const panel=mount(async()=>empty);await panel.flush();
 const text=dataText(panel.tree);
 assert.match(text,/没有下游映射\/消费者/);assert.doesNotMatch(text,/影响分析暂不可用/);
 panel.unmount();
});

test('a denied impact read shows the permission state instead of stale facts',async()=>{
 const panel=mount(async()=>{throw Object.assign(new Error('forbidden'),{status:403});});await panel.flush();
 assert.match(dataText(panel.tree),/没有读取该资产影响分析的权限/);
 panel.unmount();
});

test('a service without impact support says so instead of pretending there is no downstream',async()=>{
 const panel=driver.mount(driver.DataImpactPanel,{service:{},assetId:dataAsset.id});await panel.flush();
 assert.match(dataText(panel.tree),/当前会话没有影响分析服务/);
 panel.unmount();
});

test('a release pre-check failure names an actionable next step instead of an internal retry prompt',async()=>{
 const panel=driver.mount(driver.DataCenterModelImpact,{service:{modelImpact:async()=>{throw Object.assign(new Error('当前个人工作台请求无法完成，请重试。'),{status:405,code:'PERSONAL_RUNTIME_UNAVAILABLE'});}},modelId:'m-device',version:'1.0.0',candidateDefinition:{modelId:'m-device',version:'1.0.0',objectTypes:[{id:'device',properties:[]}],relationTypes:[]}});await panel.flush();
 const text=dataText(panel.tree);
 assert.match(text,/影响摘要读取失败：当前个人工作台请求无法完成，请重试。/);
 assert.match(text,/可重新打开本面板重试/);
 assert.match(text,/发布前请在数据中心「业务关联」核对映射运行与应用动作/);
 assert.doesNotMatch(text,/请重试。。/);
 assert.doesNotMatch(text,/PERSONAL_RUNTIME_UNAVAILABLE/);
 assert.doesNotMatch(text,/NATIVE_METHOD_FORBIDDEN/);
 panel.unmount();
});

test('an internal failure code is stripped from the release pre-check copy',async()=>{
 const panel=driver.mount(driver.DataCenterModelImpact,{service:{modelImpact:async()=>{throw new Error('PERSONAL_RUNTIME_UNAVAILABLE');}},modelId:'m-device',version:'1.0.0',candidateDefinition:{modelId:'m-device',version:'1.0.0',objectTypes:[{id:'device',properties:[]}],relationTypes:[]}});await panel.flush();
 const text=dataText(panel.tree);
 assert.match(text,/影响摘要读取失败：未返回具体原因/);
 assert.doesNotMatch(text,/PERSONAL_RUNTIME_UNAVAILABLE/);
 assert.doesNotMatch(text,/。。/);
 panel.unmount();
});
