import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';
const require=createRequire(import.meta.url),build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
const driver=semanticComponentDriver(),record=(view,id)=>findDataElement(view.tree,e=>e.type==='button'&&(dataText(e).includes(id)||e.props.title===id));
const model={modelId:'supply',version:'1',digest:'a'.repeat(64)};
const item={objectId:'设备一',typeId:'device',model,revision:2,values:{name:'已授权设备',amount:0,enabled:false}};
const catalog={engine:'neo4j',dataRevision:'2',authorizationRevision:'auth',models:[{model,active:true,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[{id:'supply',roles:[{id:'supplier',objectTypeIds:['device'],min:1,max:1}]}]}]};
const page=(items=[item],page=1,total=21)=>({items,model,dataRevision:'2',authorizationRevision:'auth',pagination:{page,pageSize:20,total,totalPages:2}});
const relation={relationId:'relation-one',model,typeId:'supply',revision:1,authority:{kind:'platform'},participants:[{roleId:'supplier',objectId:'设备一',objectRevision:2}]};
const service=(overrides={})=>({status:async()=>({engine:'neo4j',state:'ready'}),catalog:async()=>catalog,objects:async()=>page(),relations:async()=>page([relation],1,1),object:async()=>item,relation:async()=>relation,...overrides});
const change=(view,name,value)=>{const node=findDataElement(view.tree,e=>e.props.name===name);assert.ok(node,name);node.props.onChange({target:{value}});};
test('semantic explorer reads published models, filters and bounded real pages, renders projected fields and selected historical revisions',async()=>{
 const calls=[],reads=[],view=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async(q)=>{calls.push(q);return page(q.page===2?[{...item,objectId:'最后设备',values:{name:'最后设备'}}]:[item],q.page??1);},object:async(id,revision,signal,scope)=>{reads.push({id,revision,scope});return{...item,revision:revision??2,values:{name:revision===1?'历史设备':'已授权设备'}};}})});await view.flush();
 assert.match(dataText(view.tree),/本体权威存储/);assert.equal(calls[0].dataRevision,'2');assert.equal(calls[0].pageSize,20);
 record(view,'设备一').props.onClick();await view.flush();assert.match(dataText(view.tree),/已授权设备/);assert.equal(dataText(view.tree).includes('secret'),false);
 change(view,'semantic-revision','1');await view.flush();findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='读取历史修订').props.onSubmit({preventDefault(){}});await view.flush();assert.deepEqual(reads.at(-1),{id:'设备一',revision:1,scope:{typeId:'device'}});assert.match(dataText(view.tree),/历史设备/);
 dataButton(view.tree,'下一页').props.onClick();await view.flush();assert.equal(calls.at(-1).page,2);assert.equal(dataText(view.tree).includes('历史设备'),false);assert.match(dataText(view.tree),/最后设备/);
 dataButton(view.tree,'device').props.onClick();await view.flush();assert.equal(calls.at(-1).typeId,'device');assert.equal(calls.at(-1).page,1);view.unmount();
});
const otherCatalogModel={model:{modelId:'外部模型',version:'9',digest:'b'.repeat(64)},active:true,activeInModel:true,workspaceActive:false,objectTypes:[{id:'external',propertyCount:1}],relationTypes:[]};
const workspaceCatalogModel={model:{modelId:'工作区模型',version:'22',digest:'c'.repeat(64)},active:true,activeInModel:true,workspaceActive:true,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[]};
test('the explorer lists object types and defaults to the first active type version',async()=>{
 const calls=[],value={...catalog,models:[otherCatalogModel,workspaceCatalogModel]};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>value,objects:async query=>{calls.push(query);return{...page([{...item,model:workspaceCatalogModel.model}],1,1),model:workspaceCatalogModel.model};}})});await view.flush();
 assert.equal(calls[0].modelId,'工作区模型');assert.equal(calls[0].version,'22');
 const select=findDataElement(view.tree,e=>e.props.name==='semantic-model');assert.equal(String(select.props.value),'0');
 assert.match(dataText(view.tree),/当前版本/);assert.equal(dataText(view.tree).includes('外部模型 · 9 · 当前生效'),false);
 view.unmount();
});
test('a type without an active version is listed but not read until one exists',async()=>{
 let reads=0;const value={...catalog,models:[{...otherCatalogModel,active:false,activeInModel:false}]};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>value,objects:async()=>{reads++;return page();}})});await view.flush();
 assert.equal(reads,0,'no version is active, so nothing may be read');
 const select=findDataElement(view.tree,e=>e.props.name==='semantic-model');assert.equal(select.props.value,'');
 assert.match(dataText(view.tree),/请选择对象类型/);assert.equal(dataText(view.tree).includes('当前生效'),false);view.unmount();
});
test('a legacy catalog without the marker field still defaults to its active entry',async()=>{
 const legacy={model:{modelId:'旧后端模型',version:'1',digest:'d'.repeat(64)},active:true,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[]},calls=[];
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>({...catalog,models:[legacy]}),objects:async query=>{calls.push(query);return{...page(),model:legacy.model};}})});await view.flush();
 assert.equal(calls[0].modelId,'旧后端模型');assert.match(dataText(view.tree),/当前版本/);view.unmount();
});
test('data service workspace labels only the workspaceActive model as current',async()=>{
 const value={...catalog,models:[otherCatalogModel,workspaceCatalogModel]};
 const view=driver.mount(driver.DataServiceWorkspace,{service:service({catalog:async()=>value})});await view.flush();
 const text=dataText(view.tree);assert.match(text,/当前工作区生效本体版本：工作区模型 · 22/);assert.equal((text.match(/当前生效/g)??[]).length,1);view.unmount();
 const falseOnly={...catalog,models:[{...otherCatalogModel,workspaceActive:false}]};
 const empty=driver.mount(driver.DataServiceWorkspace,{service:service({catalog:async()=>falseOnly})});await empty.flush();
 assert.match(dataText(empty.tree),/当前工作区尚无生效的已发布本体/);assert.equal((dataText(empty.tree).match(/当前生效/g)??[]).length,0);empty.unmount();
});
test('relation detail exposes roles and fixed object revisions, and participant reads use the fixed revision',async()=>{
 const reads=[],view=driver.mount(driver.SemanticDataExplorer,{service:service({object:async(id,revision,signal,scope)=>{reads.push({id,revision,scope});return item;}})});await view.flush();dataButton(view.tree,'关系').props.onClick();await view.flush();record(view,'relation-one').props.onClick();await view.flush();assert.match(dataText(view.tree),/supplier/);assert.match(dataText(view.tree),/固定修订 2/);record(view,'设备一').props.onClick();await view.flush();assert.deepEqual(reads.at(-1),{id:'设备一',revision:2,scope:{typeId:'device'}});view.unmount();
});
test('relation detail shows association property values, and shows no empty block when absent',async()=>{
 const valued={...relation,values:{quantity:2.5,effective:'2026-01-15'}};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({relations:async()=>page([valued],1,1),relation:async()=>valued})});await view.flush();dataButton(view.tree,'关系').props.onClick();await view.flush();record(view,'relation-one').props.onClick();await view.flush();
 assert.match(dataText(view.tree),/关系属性/);assert.match(dataText(view.tree),/quantity/);assert.match(dataText(view.tree),/2\.5/);assert.match(dataText(view.tree),/2026-01-15/);view.unmount();
 const plain=driver.mount(driver.SemanticDataExplorer,{service:service()});await plain.flush();dataButton(plain.tree,'关系').props.onClick();await plain.flush();record(plain,'relation-one').props.onClick();await plain.flush();
 assert.equal(dataText(plain.tree).includes('关系属性'),false,'a relation without values must not render an empty property block');plain.unmount();
});
test('service and identity changes clear visible records immediately and abort old account late responses',async()=>{
 let release;const signals=[],old=service({objects:(_q,signal)=>{signals.push(signal);return new Promise(r=>{release=r;});}}),fresh=service({objects:async()=>page([{...item,objectId:'新账号设备',values:{name:'新账号设备'}}])});
 const view=driver.mount(driver.SemanticDataExplorer,{service:old,identityKey:'a'});await view.flush();view.render({service:fresh,identityKey:'b'});assert.equal(dataText(view.tree).includes('设备一'),false);await view.flush();assert.equal(signals[0].aborted,true);release(page([{...item,objectId:'旧账号设备',values:{name:'旧账号设备'}}]));await view.flush();assert.match(dataText(view.tree),/新账号设备/);assert.equal(dataText(view.tree).includes('旧账号设备'),false);
 view.render({service:fresh,identityKey:'c'});assert.equal(dataText(view.tree).includes('新账号设备'),false);view.unmount();
});
test('unconfigured, unavailable, empty and revision-conflict states remain actionable without fabricated results',async()=>{
 for(const state of ['unconfigured','unavailable']){let queried=false;const view=driver.mount(driver.SemanticDataExplorer,{service:service({status:async()=>({engine:'neo4j',state}),catalog:async()=>{queried=true;return catalog;}})});await view.flush();assert.match(dataText(view.tree),state==='unconfigured'?/未配置/:/不可用/);assert.ok(dataButton(view.tree,'重新读取'));assert.equal(queried,false);view.unmount();}
  const empty=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>({...catalog,models:[]})})});await empty.flush();assert.match(dataText(empty.tree),/没有可读取的已发布对象类型/);empty.unmount();
 const failure=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async()=>{throw Object.assign(Error('数据修订已变化'),{status:409,code:'SEMANTIC_REVISION_CHANGED'});}})});await failure.flush();assert.match(dataText(failure.tree),/SEMANTIC_REVISION_CHANGED/);assert.equal(dataText(failure.tree).includes('设备一'),false);assert.ok(dataButton(failure.tree,'重新读取'));failure.unmount();
});
test('formal data center retains files and adds semantic asset and actual query entry points',async()=>{
 const view=driver.mount(driver.DataCenterPage,{service:{},integration:{},semantic:service(),ontology:{load:async()=>{throw new Error('the data center must not read the retired legacy model');}}});assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataPage'));dataButton(view.tree,'业务对象').props.onClick();await view.flush();const explorer=findDataElement(view.tree,e=>e.type===driver.SemanticDataExplorer);assert.ok(explorer);assert.equal(explorer.props.ontology,undefined,'the data center no longer forwards the archive ontology reader');assert.equal(dataText(view.tree).includes('计算成功'),false);view.unmount();
});
test('page model digests must match the selected published catalog before records become visible',async()=>{
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async()=>({...page(),model:{...model,digest:'b'.repeat(64)}})})});await view.flush();assert.equal(dataText(view.tree).includes('设备一'),false);assert.match(dataText(view.tree),/模型.*不一致/);view.unmount();
});
test('file import started from semantic assets returns to its confirmed file asset instead of hiding the receipt',async()=>{
 const view=driver.mount(driver.DataCenterPage,{service:{},integration:{},semantic:service()});dataButton(view.tree,'添加数据').props.onClick();await view.flush();const creator=findDataElement(view.tree,e=>e.type?.name==='DataDatasetCreator');assert.ok(creator);creator.props.onImported({assetIds:['new-file-asset'],reusedAssets:0});await view.flush();const directory=findDataElement(view.tree,e=>e.type?.name==='DataPage');assert.ok(directory,'confirmed import must open the file asset directory');assert.equal(directory.props.openAssetId,'new-file-asset');assert.match(dataText(view.tree),/文件导入已由服务端确认/);view.unmount();
});
test('a dataset created from the semantic entry returns to the existing file and API directory',async()=>{
 const view=driver.mount(driver.DataCenterPage,{service:{},integration:{},semantic:service()});dataButton(view.tree,'添加数据').props.onClick();await view.flush();findDataElement(view.tree,e=>e.type?.name==='DataDatasetCreator').props.onCreated({dataset:{id:'new-http-dataset'}});await view.flush();const panel=findDataElement(view.tree,e=>e.type?.name==='DataDatasetPanel');assert.equal(panel.props.datasetId,'new-http-dataset');panel.props.onBack();await view.flush();assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataPage'));view.unmount();
});
test('historical object revisions show their actual published model instead of requiring the current model version',async()=>{
 for(const historicalId of ['supply','legacy-supply']){
  const currentModel={...model,version:'2',digest:'b'.repeat(64)},historicalModel={...model,modelId:historicalId};
  const current={...item,model:currentModel},historical={...item,model:historicalModel,revision:1,values:{name:'跨模型历史设备'}};
   // The historical type version stays in the catalog for the detail check but is not the type's
   // active version, so the page still defaults to the current type.
   const models=[{...catalog.models[0],model:currentModel},{...catalog.models[0],model:historicalModel,active:false}];
  const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>({...catalog,models}),objects:async()=>({...page([current]),model:currentModel}),object:async(_id,revision)=>revision===1?historical:current})});await view.flush();
   const recordButton=record(view,'设备一');assert.ok(recordButton,dataText(view.tree));recordButton.props.onClick();await view.flush();change(view,'semantic-revision','1');await view.flush();findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='读取历史修订').props.onSubmit({preventDefault(){}});await view.flush();
  assert.match(dataText(view.tree),/跨模型历史设备/);assert.match(dataText(view.tree),new RegExp('模型 '+historicalId+' / 1'));assert.equal(dataText(view.tree).includes('详情模型与当前选择不一致'),false);view.unmount();
 }
});
test('history cannot display a model absent from the verified published catalog',async()=>{
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({object:async()=>({...item,model:{...model,version:'unpublished'},values:{name:'未发布版本数据'}})})});await view.flush();record(view,'设备一').props.onClick();await view.flush();assert.equal(dataText(view.tree).includes('未发布版本数据'),false);assert.match(dataText(view.tree),/已发布目录/);view.unmount();
});
test('a valid cross-model historical response remains invisible after its account generation ends',async()=>{
 const currentModel={...model,version:'2',digest:'b'.repeat(64)},current={...item,model:currentModel};let release,historySignal;
 const old=service({catalog:async()=>({...catalog,models:[{...catalog.models[0],model:currentModel},{...catalog.models[0],active:false}]}),objects:async()=>({...page([current]),model:currentModel}),object:async(_id,revision,signal)=>{if(revision!==1)return current;historySignal=signal;return new Promise(resolve=>{release=resolve;});}}),fresh=service({objects:async()=>page([{...item,objectId:'新身份记录',values:{name:'新身份记录'}}])});
 const view=driver.mount(driver.SemanticDataExplorer,{service:old,identityKey:'old'});await view.flush();record(view,'设备一').props.onClick();await view.flush();change(view,'semantic-revision','1');await view.flush();findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='读取历史修订').props.onSubmit({preventDefault(){}});await view.flush();
 view.render({service:fresh,identityKey:'new'});assert.equal(dataText(view.tree).includes('已授权设备'),false);await view.flush();assert.equal(historySignal.aborted,true);release({...item,revision:1,values:{name:'旧身份历史数据'}});await view.flush();assert.match(dataText(view.tree),/新身份记录/);assert.equal(dataText(view.tree).includes('旧身份历史数据'),false);view.unmount();
});

const target={...item,objectId:'车间一',typeId:'workshop',values:{name:'装配车间'}};
const pathRelation={...relation,relationId:'path-rel',typeId:'located-in',participants:[{roleId:'from',objectId:'设备一',objectRevision:2},{roleId:'to',objectId:'车间一',objectRevision:2}]};
const pathValue={engine:'neo4j',model,dataRevision:'2',authorizationRevision:'auth',paths:[{objects:[item,target],relations:[pathRelation]}],truncated:false,limits:{maxDepth:3,limit:10}};
const submitPath=async(view,from='设备一',to='车间一')=>{change(view,'path-from',from);change(view,'path-to',to);await view.flush();findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='路径查询').props.onSubmit({preventDefault(){}});await view.flush();};
test('path query sends the selected endpoints and bounds and renders readable nodes, relation types and depth',async()=>{
 const calls=[],view=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async()=>page([item,target],1,2),paths:async q=>{calls.push(q);return pathValue;}})});await view.flush();
 await submitPath(view);
 assert.deepEqual(calls[0],{modelId:'supply',version:'1',from:'设备一',to:'车间一',maxDepth:3,limit:10,dataRevision:'2'});
 const text=dataText(view.tree);assert.match(text,/路径 1 · 1 跳/);assert.match(text,/装配车间/);assert.match(text,/located-in/);assert.match(text,/path-rel/);assert.match(text,/修订 2/);
 assert.equal(calls.length,1);view.unmount();
});
test('path query keeps empty, unreadable endpoint and server error states distinct and never fabricates paths',async()=>{
 const empty=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async()=>page([item,target],1,2),paths:async()=>({...pathValue,paths:[]})})});await empty.flush();await submitPath(empty);assert.match(dataText(empty.tree),/没有可读路径/);assert.equal(dataText(empty.tree).includes('路径 1'),false);empty.unmount();
 let deniedReads=0;const denied=driver.mount(driver.SemanticDataExplorer,{service:service({paths:async()=>{deniedReads++;throw Object.assign(Error('当前身份没有此操作的权限。'),{status:403,code:'FORBIDDEN'});}})});await denied.flush();await submitPath(denied);assert.equal(deniedReads,1);assert.match(dataText(denied.tree),/FORBIDDEN/);assert.match(dataText(denied.tree),/403/);assert.equal(dataText(denied.tree).includes('路径 1'),false);denied.unmount();
 let pathReads=0;const missing=driver.mount(driver.SemanticDataExplorer,{service:service({object:async id=>id==='车间一'?null:item,paths:async()=>{pathReads++;return pathValue;}})});await missing.flush();await submitPath(missing);assert.match(dataText(missing.tree),/OBJECT_NOT_READABLE/);assert.match(dataText(missing.tree),/不存在或当前身份不可读取/);assert.equal(pathReads,0);missing.unmount();
});
test('object search queries the whole published set and renders projected fields',async()=>{
 const calls=[],other={...item,objectId:'车间一',values:{name:'装配车间',amount:1,enabled:true}};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async query=>{calls.push(query);const items=query.search?[other]:[item,other];return page(items,1,items.length);}})});await view.flush();
 assert.match(dataText(view.tree),/名称/);assert.match(dataText(view.tree),/已授权设备/);assert.match(dataText(view.tree),/装配车间/);
 change(view,'semantic-search','装配');await view.flush();
 findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='搜索业务对象').props.onSubmit({preventDefault(){}});await view.flush();
 assert.equal(calls.at(-1).search,'装配');assert.equal(calls.at(-1).page,1);
 assert.equal(dataText(view.tree).includes('设备一'),false);assert.match(dataText(view.tree),/装配车间/);view.unmount();
});
const publishedModel={schemaVersion:2,working:{
 objects:[{id:'device',name:'设备',key:'device',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[{id:'p1',name:'编号',key:'code',type:'string',origin:'source',required:true,description:''}]}],
 relations:[],actions:[],flows:[],bindings:[{id:'b1',objectId:'device',name:'设备映射',sourceId:'s1',sourceEntity:'rows',mappings:[{propertyId:'p1',sourceField:'code'}]}],rules:[],identityRules:[],valueRules:[],
 measures:[{id:'m1',objectId:'device',propertyId:'p1',name:'金额合计',aggregation:'sum'}],
},sources:[{id:'s1',name:'CRM'}],semantics:{items:[]},releases:[]};
const publishedDefinition={modelId:'supply',version:'1',objectTypes:[{id:'device',properties:[]}],relationTypes:[],sections:{source:publishedModel}};
test('property lineage reads the selected kernel published model and keeps the read-only attribution',async()=>{
 const reads=[],kernel={async model(modelId,version,revision,signal){reads.push({modelId,version,revision});return{definition:publishedDefinition,revision:7,status:'published',digest:'a'.repeat(64)};},async operation(){return null;},async models(){throw Error('unused');}};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service(),kernel});await view.flush();
 assert.match(dataText(view.tree),/设备/,'the published kernel definition supplies the readable type name');
 assert.equal(dataText(view.tree).includes('device'),false,'raw object-type ids are not mangled into invented words');
 dataButton(view.tree,'设备').props.onClick();await view.flush();
 assert.deepEqual(reads.at(-1),{modelId:'supply',version:'1',revision:undefined});
 assert.equal(reads.length,2,'one read resolves readable type names and one resolves the selected property lineage');
 const text=dataText(view.tree);assert.match(text,/属性来源映射/);assert.match(text,/只读 · 内核已发布本体版本 1/);assert.match(text,/CRM/);assert.match(text,/rows · code/);assert.match(text,/金额合计\(sum\)/);
 view.unmount();
});
test('property lineage reports an archived object or denied model read instead of falling back to the legacy draft',async()=>{
 const archived={async model(){return{definition:{...publishedDefinition,sections:{source:{...publishedModel,working:{...publishedModel.working,objects:[],bindings:[],measures:[]}}}},revision:7,status:'published',digest:'a'.repeat(64)};}};
 const missing=driver.mount(driver.SemanticDataExplorer,{service:service(),kernel:archived});await missing.flush();
 dataButton(missing.tree,'device').props.onClick();await missing.flush();
 assert.match(dataText(missing.tree),/OBJECT_NOT_FOUND/);assert.match(dataText(missing.tree),/没有此对象/);
 missing.unmount();
 const denied=driver.mount(driver.SemanticDataExplorer,{service:service(),kernel:{async model(){throw Object.assign(Error('当前身份没有此操作的权限。'),{status:403,code:'FORBIDDEN'});}}});await denied.flush();
 dataButton(denied.tree,'device').props.onClick();await denied.flush();
 assert.match(dataText(denied.tree),/FORBIDDEN/);assert.match(dataText(denied.tree),/403/);
 denied.unmount();
});
test('a chart object deep link opens the verified published object and filters the list to its type',async()=>{
 const calls=[],reads=[],view=driver.mount(driver.SemanticDataExplorer,{service:service({objects:async q=>{calls.push(q);return page();},object:async(id,revision,signal,scope)=>{reads.push({id,revision,scope});return item;}}),initialObject:{objectId:'设备一'}});
 await view.flush();
 assert.deepEqual(reads[0],{id:'设备一',revision:undefined,scope:{typeId:'device'}});
 assert.ok(calls.some(call=>call.typeId==='device'&&call.modelId==='supply'));
 assert.match(dataText(view.tree),/已授权设备/);
 assert.equal(dataText(view.tree).includes('无法打开深层链接对象'),false);
 view.unmount();
});
test('a deep link whose object belongs to another published version is reported instead of guessed',async()=>{
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({object:async()=>({...item,model:{...model,digest:'b'.repeat(64)}})}),initialObject:{objectId:'设备一',modelId:'supply',version:'1'}});
 await view.flush();
 assert.match(dataText(view.tree),/深层链接的对象不属于该已发布对象类型版本/);
 assert.match(dataText(view.tree),/无法打开深层链接对象/);
 view.unmount();
});
test('a catalog failure after a ready status becomes an explicit retryable error instead of endless loading',async()=>{
 let fail=true;
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>{if(fail)throw Object.assign(Error('目录读取失败'),{status:503,code:'SEMANTIC_CATALOG_UNAVAILABLE'});return catalog;}})});
 await view.flush();
 assert.doesNotMatch(dataText(view.tree),/正在读取已发布本体版本/,'a failed catalog read must not keep the loading copy');
 const alert=findDataElement(view.tree,e=>e.props['data-testid']==='semantic-catalog-error');
 assert.ok(alert,'the catalog failure is explicit');assert.equal(alert.props.role,'alert');
 assert.match(dataText(alert),/目录读取失败/);assert.match(dataText(alert),/SEMANTIC_CATALOG_UNAVAILABLE/);
 assert.match(dataText(view.tree),/已就绪/,'a catalog failure keeps the healthy storage status visible');
 fail=false;
 dataButton(view.tree,'重新读取').props.onClick();
 await view.flush();
 assert.match(dataText(view.tree),/已授权设备/);
 assert.equal(findDataElement(view.tree,e=>e.props['data-testid']==='semantic-catalog-error'),null,'a successful retry clears the catalog error');
 view.unmount();
});
test('catalog failures keep a timeout explanation and ordinary failures keep their code',async()=>{
 const result=build({stdin:{contents:"export {catalogFailureText} from './features/data/SemanticDataExplorer.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 assert.match(module.exports.catalogFailureText(Object.assign(Error('超时'),{name:'TimeoutError'})),/读取已发布本体版本超时/);
  assert.match(module.exports.catalogFailureText(Object.assign(Error('服务不可用'),{status:503,code:'SEMANTIC_API_UNAVAILABLE'})),/服务不可用 · 503 · SEMANTIC_API_UNAVAILABLE/);
});

test('a single-type explorer shows the published business type name and an empty state that names its scope and offers other types',async()=>{
 const accModel={modelId:'ot-acc-retest1212',version:'1.0',digest:'a'.repeat(64)},demoModel={modelId:'ot-demo-0001',version:'1.2',digest:'b'.repeat(64)};
 const twoTypes={...catalog,models:[
  {model:accModel,active:true,activeInModel:true,workspaceActive:false,objectTypes:[{id:'ot-acc-retest1212',propertyCount:1}],relationTypes:[]},
  {model:demoModel,active:true,activeInModel:true,workspaceActive:true,objectTypes:[{id:'ot-demo-0001',propertyCount:1}],relationTypes:[]},
 ]};
 const calls=[],names={'ot-acc-retest1212':'验收设备台账 1212','ot-demo-0001':'演示设备台账'};
 const kernel={async model(modelId,version){return{definition:{modelId,version,objectTypes:[{id:modelId,name:names[modelId],properties:[]}],relationTypes:[]},revision:1,status:'published',digest:'a'.repeat(64)};}};
 const demoItem={...item,objectId:'DEV-001',typeId:'ot-demo-0001',model:demoModel,values:{name:'空压机'}};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>twoTypes,objects:async query=>{calls.push(query);if(query.modelId==='ot-demo-0001')return{items:[demoItem],model:demoModel,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:1,totalPages:1}};return{items:[],model:accModel,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:0,totalPages:0}};}}),kernel});
 try{
  await view.flush();await view.flush();
  assert.equal(calls[0].modelId,'ot-acc-retest1212');
  let text=dataText(view.tree);
  assert.match(text,/验收设备台账 1212/,'the selected type uses its published business name');
  assert.equal(text.includes('ot acc retest1212'),false,'technical ids are not turned into invented words');
  const empty=findDataElement(view.tree,e=>e.props['data-testid']==='semantic-object-empty');assert.ok(empty);
  assert.match(dataText(empty),/「验收设备台账 1212」当前没有可读取的对象/);
  assert.match(dataText(empty),/这不代表其他已发布类型的数据丢失/);
  dataButton(view.tree,'查看其他已发布类型').props.onClick();await view.flush();await view.flush();
  assert.equal(calls.at(-1).modelId,'ot-demo-0001','the empty-state action switches to another published type');
  text=dataText(view.tree);
  assert.match(text,/演示设备台账/);
  assert.match(text,/空压机/);
  assert.equal(text.includes('ot demo 0001'),false);
  assert.equal(findDataElement(view.tree,e=>e.props['data-testid']==='semantic-object-empty'),null);
 }finally{view.unmount();}
});

test('unknown technical type ids stay intact instead of being rewritten into misleading words',async()=>{
 const m={modelId:'ot-demo-0001',version:'1.0',digest:'a'.repeat(64)};
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>({...catalog,models:[{model:m,active:true,objectTypes:[{id:'ot-demo-0001',propertyCount:0}],relationTypes:[]}]}),objects:async()=>({items:[],model:m,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:0,totalPages:0}})})});
 try{
  await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/ot-demo-0001/);
  assert.equal(text.includes('ot demo 0001'),false);
  assert.match(text,/「ot-demo-0001」当前没有可读取的对象/);
 }finally{view.unmount();}
});

test('L-01 same object id in two published types is read with the selected type and history keeps that scope',async()=>{
 const typeA={modelId:'ot-aaa-device',version:'1',digest:'a'.repeat(64)},typeB={modelId:'ot-zzz-workshop',version:'1',digest:'b'.repeat(64)};
 const a={...item,objectId:'共享一号',typeId:typeA.modelId,model:typeA,revision:2,values:{name:'甲型设备',amount:0}};
 const b={...item,objectId:'共享一号',typeId:typeB.modelId,model:typeB,revision:3,values:{name:'乙型车间'}};
 const library={...catalog,models:[
  {model:typeA,active:true,objectTypes:[{id:typeA.modelId,propertyCount:1}],relationTypes:[]},
  {model:typeB,active:true,objectTypes:[{id:typeB.modelId,propertyCount:1}],relationTypes:[]},
 ]};
 const reads=[],view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>library,objects:async q=>({items:q.modelId===typeA.modelId?[a]:[b],model:q.modelId===typeA.modelId?typeA:typeB,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:1,totalPages:1}}),object:async(id,revision,signal,scope)=>{
  reads.push({id,revision,scope});
  if(scope?.typeId===typeA.modelId)return revision===1?{...a,revision:1,values:{name:'甲型设备历史'}}:a;
  if(scope?.typeId===typeB.modelId)return b;
  throw Error('missing explicit object type scope');
 }})});
 try{
  await view.flush();await view.flush();
  assert.match(dataText(view.tree),/甲型设备/);
  record(view,'共享一号').props.onClick();await view.flush();
  assert.deepEqual(reads.at(-1),{id:'共享一号',revision:2,scope:{typeId:typeA.modelId}});
  assert.match(dataText(view.tree),/模型 ot-aaa-device \/ 1/);
  change(view,'semantic-revision','1');await view.flush();
  findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='读取历史修订').props.onSubmit({preventDefault(){}});await view.flush();
  assert.deepEqual(reads.at(-1),{id:'共享一号',revision:1,scope:{typeId:typeA.modelId}},'history retains the selected type when ids collide');
  assert.match(dataText(view.tree),/甲型设备历史/);
  change(view,'semantic-model',1);await view.flush();await view.flush();
  assert.equal(dataText(view.tree).includes('甲型设备历史'),false,'switching type closes the other type detail');
  assert.match(dataText(view.tree),/乙型车间/);
  record(view,'共享一号').props.onClick();await view.flush();
  assert.deepEqual(reads.at(-1),{id:'共享一号',revision:3,scope:{typeId:typeB.modelId}});
  const text=dataText(view.tree);assert.match(text,/模型 ot-zzz-workshop \/ 1/);assert.equal(reads.length,3);
 }finally{view.unmount();}
});
test('L-01 a detail response claiming another object type is hidden and reported',async()=>{
 const view=driver.mount(driver.SemanticDataExplorer,{service:service({object:async(id,revision,signal,scope)=>{assert.deepEqual(scope,{typeId:'device'});return{...item,typeId:'workshop',values:{name:'串型机密详情'}};}})});
 try{
  await view.flush();record(view,'设备一').props.onClick();await view.flush();
  const text=dataText(view.tree);assert.match(text,/详情响应与请求的对象类型不一致/);assert.equal(text.includes('串型机密详情'),false);
 }finally{view.unmount();}
});
test('L-01 deep links send a known type, refuse a mismatched type, and never guess among a library model types',async()=>{
 const typeA={modelId:'ot-aaa-device',version:'1',digest:'a'.repeat(64)},typeB={modelId:'ot-zzz-workshop',version:'1',digest:'b'.repeat(64)};
 const a={...item,objectId:'共享一号',typeId:typeA.modelId,model:typeA,values:{name:'甲型设备'}},b={...item,objectId:'共享一号',typeId:typeB.modelId,model:typeB,values:{name:'乙型车间'}};
 const library={...catalog,models:[{model:typeA,active:true,objectTypes:[{id:typeA.modelId,propertyCount:1}],relationTypes:[]},{model:typeB,active:true,objectTypes:[{id:typeB.modelId,propertyCount:1}],relationTypes:[]}]};
 const reads=[],calls=[];
 const scoped=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>library,objects:async q=>{calls.push(q);const chosen=q.modelId===typeB.modelId?b:a;return{items:[chosen],model:chosen.model,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:1,totalPages:1}};},object:async(id,revision,signal,scope)=>{reads.push({id,revision,scope});return b;}}),initialObject:{objectId:'共享一号',typeId:typeB.modelId}});
 try{
  await scoped.flush();await scoped.flush();
  assert.deepEqual(reads[0],{id:'共享一号',revision:undefined,scope:{typeId:typeB.modelId}});
  assert.equal(calls.at(-1).modelId,typeB.modelId,'the deep link switches the page to the declared type');
  assert.match(dataText(scoped.tree),/模型 ot-zzz-workshop \/ 1/);
 }finally{scoped.unmount();}
 let invalidReads=0;const invalid=driver.mount(driver.SemanticDataExplorer,{service:service({object:async()=>{invalidReads++;return item;}}),initialObject:{objectId:'共享一号',typeId:'unknown-type'}});
 try{
  await invalid.flush();
  assert.equal(invalidReads,0);assert.match(dataText(invalid.tree),/深层链接指定的对象类型不属于/);assert.match(dataText(invalid.tree),/无法打开深层链接对象/);
 }finally{invalid.unmount();}
 let duplicateReads=0;const duplicate=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>({...catalog,models:[{model:typeA,active:true,objectTypes:[{id:'device',propertyCount:1}],relationTypes:[]},{model:typeB,active:true,objectTypes:[{id:'device',propertyCount:1}],relationTypes:[]}]}),object:async()=>{duplicateReads++;return item;}}),initialObject:{objectId:'共享一号',typeId:'device'}});
 try{
  await duplicate.flush();await duplicate.flush();
  assert.equal(duplicateReads,0,'two active declarations of one type id must not be resolved by catalog order');
  assert.match(dataText(duplicate.tree),/多个已发布对象类型均声明了该对象类型/);assert.match(dataText(duplicate.tree),/无法打开深层链接对象/);
 }finally{duplicate.unmount();}
 const libModelId='ot-library-1',libModel={modelId:libModelId,version:'1',digest:'c'.repeat(64)},libItem={...a,typeId:'device',model:libModel},libLibrary={...catalog,models:[{model:libModel,active:true,objectTypes:[{id:'device',propertyCount:1},{id:'workshop',propertyCount:1}],relationTypes:[]}]};
 const ambiguousReads=[],ambiguous=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>libLibrary,objects:async()=>({items:[libItem],model:libModel,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:1,totalPages:1}}),object:async(id,revision,signal,scope)=>{ambiguousReads.push({id,revision,scope});throw Object.assign(Error('对象 ID 跨类型重名，请指定 typeId。'),{status:409,code:'AMBIGUOUS_OBJECT_ID'});}}),initialObject:{objectId:'共享一号'}});
 try{
  await ambiguous.flush();await ambiguous.flush();
  assert.deepEqual(ambiguousReads,[{id:'共享一号',revision:undefined,scope:undefined}],'a multi-type legacy model must not infer a type from the first checkbox');
  assert.match(dataText(ambiguous.tree),/AMBIGUOUS_OBJECT_ID/);assert.match(dataText(ambiguous.tree),/无法打开深层链接对象/);
 }finally{ambiguous.unmount();}
});
test('L-01 relation reads use the catalog owner type and participant reads use the role type',async()=>{
 const libModel={modelId:'ot-library-role',version:'1',digest:'c'.repeat(64)},device={...item,objectId:'共享一号',typeId:'device',model:libModel,values:{name:'库内设备'}};
 const link={relationId:'r-link',typeId:'located-in',model:libModel,revision:4,authority:{kind:'platform'},participants:[{roleId:'source',objectId:'共享一号',objectRevision:2},{roleId:'target',objectId:'车间一',objectRevision:5}]};
 const library={...catalog,models:[{model:libModel,active:true,objectTypes:[{id:'device',propertyCount:1},{id:'workshop',propertyCount:1},{id:'site',propertyCount:1}],relationTypes:[{id:'located-in',from:'site',roles:[{id:'target',objectTypeIds:['workshop'],min:1,max:1},{id:'source',objectTypeIds:['device'],min:1,max:1}]}]}]};
 const list=items=>({items,model:libModel,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
 const relationReads=[],objectReads=[],view=driver.mount(driver.SemanticDataExplorer,{service:service({catalog:async()=>library,objects:async()=>list([device]),relations:async()=>list([link]),relation:async(id,revision,signal,scope)=>{relationReads.push({id,revision,scope});return link;},object:async(id,revision,signal,scope)=>{objectReads.push({id,revision,scope});return device;}})});
 try{
  await view.flush();await view.flush();dataButton(view.tree,'关系').props.onClick();await view.flush();await view.flush();
  record(view,'r-link').props.onClick();await view.flush();
  assert.deepEqual(relationReads,[{id:'r-link',revision:4,scope:{ownerTypeId:'site'}}],'explicit relation.from wins over the first declared role type');
  dataButton(view.tree,'共享一号 · 修订 2').props.onClick();await view.flush();
  assert.deepEqual(objectReads,[{id:'共享一号',revision:2,scope:{typeId:'device'}}],'participant reads keep the fixed revision and unique role type');
  assert.match(dataText(view.tree),/模型 ot-library-role \/ 1/);assert.match(dataText(view.tree),/库内设备/);
 }finally{view.unmount();}
});
