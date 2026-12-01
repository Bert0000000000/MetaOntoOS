import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataText,dataButton,findDataElement} from './semantic-component-driver.mjs';
const driver=semanticComponentDriver();
const model={modelId:'supply',version:'3',digest:'a'.repeat(64)};
const record=(objectId='device-1')=>({objectId,typeId:'device',model,revision:2,values:{name:'设备一',code:'D-1',amount:120,secret:'hidden'}});
const page=(items=[record()],total=items.length)=>({items,model,dataRevision:'4',authorizationRevision:'auth',pagination:{page:1,pageSize:5,total,totalPages:Math.max(1,Math.ceil(total/5))}});
const props=overrides=>({modelId:'supply',version:'3',objectId:'device',identityKey:'account-a',...overrides});

test('object data preview reads only the published data-center contract and renders bounded read-only instances',async()=>{
 const calls=[];const service={objects:async(query,...rest)=>{calls.push({query,args:rest.length});return page();}};
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service}));await view.flush();
 assert.deepEqual(calls[0].query,{modelId:'supply',version:'3',typeId:'device',page:1,pageSize:5});
 const text=dataText(view.tree);
 assert.match(text,/数据来源：数据中心 · 已发布本体 v3/);
 assert.match(text,/已读取 1 \/ 共 1 条实例/);
 assert.match(text,/技术标识/);
 assert.match(text,/模型 supply · 对象类型 device/);
 assert.match(text,/设备一/);assert.match(text,/D-1/);
 assert.equal(text.includes('hidden'),false,'only bounded visible fields are rendered');
 assert.ok(findDataElement(view.tree,e=>e.props['data-testid']==='ontology-object-data-preview'));
 assert.equal(Boolean(findDataElement(view.tree,e=>e.type==='input')),false,'preview is read-only');
 view.unmount();
});

test('empty published data is reported without fabricated zero or records',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>page([],0)}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/当前已发布版本暂无该对象实例/);
 assert.match(text,/这不表示“无数据”的最终结论/);
 assert.equal(text.includes('设备一'),false);
 view.unmount();
});

test('draft/unpublished or denied reads stay explicit and never fake a row count',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>{throw Object.assign(Error('当前本体版本尚未发布。'),{status:404,code:'MODEL_NOT_ACTIVE'});}}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/数据中心对象实例暂不可读/);
 assert.match(text,/当前编辑版本可能尚未发布/);
 assert.match(text,/MODEL_NOT_ACTIVE/);
 assert.equal(text.includes('已读取 0'),false);
 view.unmount();
});

test('without a semantic service or object context the preview explains the boundary instead of calling it 0',async()=>{
 const noService=driver.mount(driver.OntologyObjectDataPreview,props({}));await noService.flush();
 assert.match(dataText(noService.tree),/数据中心语义服务尚未接入/);
 noService.unmount();
 let called=0;const noObject=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>{called++;return page();}},objectId:''}));await noObject.flush();
 assert.equal(called,0,'no object type means no data-center request');noObject.unmount();
});

test('the preview re-reads when identity changes and drops late responses from the previous account',async()=>{
 let resolveFirst;
 const first={objects:()=>new Promise(resolve=>{resolveFirst=resolve;})},second={objects:async()=>page([record('device-2')])};
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:first}));await view.flush();
 view.render(props({service:second,identityKey:'account-b'}));await view.flush();
 resolveFirst(page([record('device-old')]));
 await new Promise(resolve=>setTimeout(resolve,10));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/device-2/);assert.equal(text.includes('device-old'),false,'a late account response is not rendered');
 view.unmount();
});
