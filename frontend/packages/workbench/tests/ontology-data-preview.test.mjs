import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataText,dataButton,findDataElement} from './semantic-component-driver.mjs';
const driver=semanticComponentDriver();
const model={modelId:'supply',version:'3',digest:'a'.repeat(64)};
const assetSource={kind:'file-asset',datasetId:'ds-1',assetId:'asset-9',row:415,inputDigest:'d'.repeat(64),mappingRunId:'run-7',batchId:'batch-3',planDigest:'p'.repeat(64)};
const snapshotSource={kind:'http-snapshot',datasetId:'ds-2',sourceId:'src-8',runId:'run-4',row:9,inputDigest:'i'.repeat(64),mappingRunId:'map-2',planDigest:'p'.repeat(64)};
const record=(overrides={})=>({objectId:'device-1',typeId:'device',model,revision:2,values:{name:'设备一',code:'D-1',amount:120,secret:'hidden'},source:assetSource,...overrides});
const page=(items=[record()],total=items.length,pageModel=model)=>({items,model:pageModel,dataRevision:'4',authorizationRevision:'auth',pagination:{page:1,pageSize:1,total,totalPages:Math.max(1,total)}});
const props=overrides=>({modelId:'supply',version:'3',objectId:'device',identityKey:'account-a',...overrides});
const button=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element)===label);

test('the object data summary reads one instance page and shows version, total, data revision and a sample source without any instance value',async()=>{
 const calls=[];const service={objects:async(query,...rest)=>{calls.push({query,args:rest.length});return page();}};
 let opened=0;
 globalThis.window={location:{hash:'#ontology-object=material'}};
 try{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service,onOpenDataCenter:()=>{opened++;}}));await view.flush();
 assert.deepEqual(calls[0].query,{modelId:'supply',version:'3',typeId:'device',page:1,pageSize:1},'the summary asks for the smallest page, not five rows');
 const text=dataText(view.tree);
 assert.match(text,/数据摘要（数据中心只读）/);
 assert.match(text,/本体中心是定义面/);
 assert.match(text,/本体版本：v3（已发布）/);
 assert.match(text,/实例总数：1 条/);
 assert.match(text,/数据修订：4/);
 assert.match(text,/样本来源（仅首条，非统计口径）/);
 assert.match(text,/来源类型：file-asset（文件资产）/);
 assert.match(text,/数据集：ds-1/);
 assert.match(text,/资产：asset-9/);
 assert.match(text,/映射运行：run-7/);
 assert.match(text,/数据批次：batch-3/);
 assert.match(text,/技术标识/);
 assert.match(text,/模型 supply · 本体 device/);
 for(const secret of ['设备一','D-1','hidden','120','device-1'])assert.equal(text.includes(secret),false,`instance value ${secret} must not reach the ontology center`);
 const jump=button(view.tree,'打开数据中心 · 业务对象');
 assert.ok(jump,'the data-center deep link stays available');jump.props.onClick();assert.equal(opened,1);
  assert.equal(globalThis.window.location.hash,'#data-object=device-1','the deep link opens the sampled instance, so the data center can resolve a real record');
 const section=findDataElement(view.tree,element=>element.props['data-testid']==='ontology-object-data-preview');
 assert.ok(section,'the stable test id is kept');assert.equal(section.props['aria-label'],'对象数据摘要');
 assert.equal(Boolean(findDataElement(view.tree,element=>element.type==='input')),false,'summary is read-only');
 view.unmount();
 }finally{delete globalThis.window;}
});

test('http-snapshot provenance reports the source and run ids and hides an absent batch',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>page([record({source:snapshotSource})])}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/来源类型：http-snapshot（HTTP 快照）/);
 assert.match(text,/快照来源：src-8/);
 assert.match(text,/快照运行：run-4/);
 assert.match(text,/映射运行：map-2/);
 assert.equal(text.includes('资产：'),false,'a snapshot source has no asset id');
 assert.equal(text.includes('数据批次：'),false,'an absent batch id is not invented');
 view.unmount();
});

test('an empty published version is reported honestly with the real zero, not a fabricated record',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>page([],0)},onOpenDataCenter(){}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/实例总数：0 条/);
 assert.match(text,/当前已发布版本暂无该对象实例/);
 assert.match(text,/这不表示“无数据”的最终结论/);
 assert.equal(text.includes('设备一'),false);
 assert.ok(dataButton(view.tree,'打开数据中心核对'),'the empty state still offers the data-center check link');
 view.unmount();
});

test('a sample without provenance says so instead of implying a source',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>page([record({source:undefined})])}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/首条实例未附带来源字段/);
 assert.equal(text.includes('来源类型：'),false);
 view.unmount();
});

test('without a sampled instance the data-center link never writes a dead object hash',async()=>{
 const previous=globalThis.window;globalThis.window={location:{hash:'#ontology-object=material'}};
 try{
  const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>page([],0)},onOpenDataCenter(){}}));await view.flush();
  button(view.tree,'打开数据中心核对').props.onClick();
  assert.equal(globalThis.window.location.hash,'#ontology-object=material','no sample means no #data-object= hash to misresolve');
  view.unmount();
 }finally{globalThis.window=previous;}
});

test('draft/unpublished or denied reads stay explicit and never fake an instance total',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>{throw Object.assign(Error('当前本体版本尚未发布。'),{status:404,code:'MODEL_NOT_ACTIVE'});}}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/数据中心对象数据摘要暂不可读/);
 assert.match(text,/当前编辑版本可能尚未发布/);
 assert.match(text,/MODEL_NOT_ACTIVE/);
 assert.match(text,/实例总数：未读取/);
 assert.equal(text.includes('实例总数：0'),false);
 view.unmount();
});

test('a response for another published version is rejected instead of shown as this version',async()=>{
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>page([record()],1,{...model,version:'2'})}}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/数据中心对象数据摘要暂不可读/);
 assert.match(text,/数据中心返回的对象数据与当前已发布本体版本不一致/);
 assert.match(text,/MODEL_MISMATCH/);
 assert.equal(text.includes('实例总数：1 条'),false);
 view.unmount();
});

test('without a semantic service or object context the summary explains the boundary instead of calling it 0',async()=>{
 const noService=driver.mount(driver.OntologyObjectDataPreview,props({}));await noService.flush();
 const boundary=dataText(noService.tree);
 assert.match(boundary,/数据中心语义服务尚未接入/);
 assert.equal(boundary.includes('实例总数：'),false,'no service means no summary numbers at all');
 noService.unmount();
 let called=0;const noObject=driver.mount(driver.OntologyObjectDataPreview,props({service:{objects:async()=>{called++;return page();}},objectId:''}));await noObject.flush();
 assert.equal(called,0,'no object type means no data-center request');noObject.unmount();
});

test('the summary re-reads when identity changes and drops late totals from the previous account',async()=>{
 let resolveFirst;
 const first={objects:()=>new Promise(resolve=>{resolveFirst=resolve;})},second={objects:async()=>page([record('device-2')],7)};
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:first}));await view.flush();
 view.render(props({service:second,identityKey:'account-b'}));await view.flush();
 resolveFirst(page([record('device-old')],12));
 await new Promise(resolve=>setTimeout(resolve,10));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/实例总数：7 条/);
 assert.equal(text.includes('实例总数：12'),false,'a late account response is not rendered');
 assert.equal(text.includes('device-old'),false,'instance ids never render');
 view.unmount();
});

test('a published object type reads its own semantic summary instead of failing on the retired workspace-active release plane',async()=>{
 let semanticReads=0,activeReads=0,releaseReads=0;
 const semantic={objects:async query=>{semanticReads++;assert.deepEqual(query,{modelId:'supply',version:'3',typeId:'device',page:1,pageSize:1});return page([],0);}};
 const kernel={activeModel:async()=>{activeReads++;return null;}};
 const query={query:async()=>{releaseReads++;throw Error('legacy release plane must not be consulted');}};
 const view=driver.mount(driver.OntologyObjectDataPreview,props({service:semantic,kernel,query}));await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/数据摘要（数据中心只读）/);
 assert.match(text,/本体版本：v3（已发布）/);
 assert.match(text,/实例总数：0 条/);
 assert.match(text,/当前已发布版本暂无该对象实例/);
 assert.equal(text.includes('对象发布数据暂不可读'),false);
 assert.equal(text.includes('当前工作区还没有生效本体版本'),false);
 assert.deepEqual({semanticReads,activeReads,releaseReads},{semanticReads:1,activeReads:0,releaseReads:0});
 view.unmount();
});
