import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';

const model={modelId:'supply',version:'1',digest:'a'.repeat(64)};
const definition={modelId:'supply',version:'1',objectTypes:[{id:'device',properties:[
 {id:'name',kind:'string',required:true,name:'名称'},
 {id:'amount',kind:'number',required:false,name:'数量'},
 {id:'enabled',kind:'boolean',required:false,name:'启用'},
]}],relationTypes:[]};
const catalog={engine:'neo4j',dataRevision:'2',authorizationRevision:'auth',models:[{model,active:true,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[]}]};
const kernel={model:async()=>({definition,revision:1,status:'published',digest:model.digest})};
const record={objectId:'d1',typeId:'device',model,revision:2,values:{name:'设备一',amount:2,enabled:true}};
const result=(input,revision,replayed=false)=>({state:'committed',operationId:input.operationId,receipt:{kind:'putObject',entityId:input.objectId,revision},model,record:{objectId:input.objectId,typeId:'device',model,revision,values:input.values},replayed});
const service=(overrides={})=>({
 write:async()=>{throw Error('write was not expected');},
 read:async()=>null,
 history:async()=>({objectId:'d1',typeId:'device',limit:20,truncated:false,revisions:[record,{...record,revision:1,values:{name:'旧设备'}}]}),
 remove:async()=>{throw Object.assign(Error('语义内核尚无删除命令，本轮不支持删除平台记录。'),{status:501,code:'PLATFORM_RECORD_DELETE_UNSUPPORTED'});},
 ...overrides,
});
const driver=semanticComponentDriver();
const change=(view,name,value)=>{const node=findDataElement(view.tree,e=>e.props.name===name);assert.ok(node,name);node.props.onChange({target:{value}});};
const submit=(view)=>findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录').props.onSubmit({preventDefault(){}});
const mount=(overrides={},props={})=>driver.mount(driver.PlatformRecordsPanel,{service:service(overrides),kernel,catalog,...props});

test('create submits every declared field with revision 0 and shows the kernel receipt',async()=>{
 const calls=[];const view=mount({write:async(typeId,input)=>{calls.push({typeId,input});return result(input,1);}});await view.flush();
 assert.match(dataText(view.tree),/平台记录/);assert.match(dataText(view.tree),/活动模型 supply · 1/);assert.match(dataText(view.tree),/名称/);assert.match(dataText(view.tree),/必填/);
 change(view,'platform-record-object','d1');change(view,'platform-record-name','新设备');change(view,'platform-record-amount','2.5');change(view,'platform-record-enabled','true');await view.flush();
 submit(view);await view.flush();
 assert.equal(calls.length,1);assert.equal(calls[0].typeId,'device');
 assert.equal(calls[0].input.objectId,'d1');assert.equal(calls[0].input.expectedRevision,0);assert.match(calls[0].input.operationId,/^[A-Za-z0-9-]+$/);
 assert.deepEqual(calls[0].input.values,{name:'新设备',amount:2.5,enabled:true});
 assert.match(dataText(view.tree),/写入已提交/);assert.match(dataText(view.tree),/回执修订 1/);assert.match(dataText(view.tree),/新设备/);
 view.unmount();
});

test('platform records target the workspaceActive model instead of the first active entry',async()=>{
 const marked={...catalog,models:[
  {model:{modelId:'外部模型',version:'9',digest:'b'.repeat(64)},active:true,activeInModel:true,workspaceActive:false,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[]},
  {model:{modelId:'工作区模型',version:'22',digest:'a'.repeat(64)},active:true,activeInModel:true,workspaceActive:true,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[]},
 ]};
 const reads=[],markedKernel={model:async(modelId,version)=>{reads.push({modelId,version});return{definition:{...definition,modelId,version},revision:1,status:'published',digest:'a'.repeat(64)};}};
 const view=mount({},{catalog:marked,kernel:markedKernel});await view.flush();
 assert.deepEqual(reads,[{modelId:'工作区模型',version:'22'}]);assert.match(dataText(view.tree),/活动模型 工作区模型 · 22/);view.unmount();
 const falseOnly={...catalog,models:[{...marked.models[0],workspaceActive:false}]},none=[];const noneKernel={model:async(...args)=>{none.push(args);return{definition,revision:1,status:'published',digest:model.digest};}};
 const empty=mount({},{catalog:falseOnly,kernel:noneKernel});await empty.flush();
 assert.match(dataText(empty.tree),/当前工作区没有生效的已发布本体/);assert.deepEqual(none,[]);empty.unmount();
});
test('reading an existing record prefills the form and update carries its current revision',async()=>{
 const calls=[],view=mount({read:async()=>record,write:async(typeId,input)=>{calls.push({typeId,input});return result(input,3);}});await view.flush();
 change(view,'platform-record-object','d1');await view.flush();dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 assert.match(dataText(view.tree),/当前记录/);assert.match(dataText(view.tree),/修订 2/);
 change(view,'platform-record-name','设备二');await view.flush();submit(view);await view.flush();
 assert.equal(calls.length,1);assert.equal(calls[0].input.expectedRevision,2);assert.deepEqual(calls[0].input.values,{name:'设备二',amount:2,enabled:true});
 assert.match(dataText(view.tree),/回执修订 3/);view.unmount();
});

test('a revision conflict is shown explicitly and reloads through the read path',async()=>{
 let reads=0;const view=mount({read:async()=>{reads++;return record;},write:async()=>{throw Object.assign(Error('记录修订已变化，请重新读取后再提交。'),{status:409,code:'REVISION_CONFLICT'});}});await view.flush();
 change(view,'platform-record-object','d1');await view.flush();dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 change(view,'platform-record-name','冲突值');await view.flush();submit(view);await view.flush();
 const text=dataText(view.tree);assert.match(text,/REVISION_CONFLICT/);assert.match(text,/其他写入已更新该记录/);assert.equal(text.includes('写入已提交'),false);
 assert.ok(dataButton(view.tree,'重新读取'));const before=reads;dataButton(view.tree,'重新读取').props.onClick();await view.flush();assert.equal(reads,before+1);
 view.unmount();
});

test('history renders every returned revision and keeps a failure state',async()=>{
 const view=mount({read:async()=>record});await view.flush();change(view,'platform-record-object','d1');await view.flush();dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 dataButton(view.tree,'读取历史').props.onClick();await view.flush();
 const text=dataText(view.tree);assert.match(text,/历史修订/);assert.match(text,/修订 2/);assert.match(text,/修订 1/);assert.match(text,/旧设备/);assert.match(text,/设备一/);
 view.unmount();
 const failure=mount({read:async()=>record,history:async()=>{throw Object.assign(Error('历史修订不可读或已缺失。'),{status:503,code:'HISTORY_UNAVAILABLE'});}});await failure.flush();change(failure,'platform-record-object','d1');await failure.flush();dataButton(failure.tree,'读取记录').props.onClick();await failure.flush();dataButton(failure.tree,'读取历史').props.onClick();await failure.flush();
 assert.match(dataText(failure.tree),/HISTORY_UNAVAILABLE/);assert.equal(dataText(failure.tree).includes('修订 1'),false);failure.unmount();
});

test('delete stays visible, states the kernel gap and never renders a fake success',async()=>{
 const view=mount();await view.flush();change(view,'platform-record-object','d1');await view.flush();
 assert.match(dataText(view.tree),/内核暂不支持删除平台记录/);
 dataButton(view.tree,'尝试删除（将明确拒绝）').props.onClick();await view.flush();
 const text=dataText(view.tree);assert.match(text,/PLATFORM_RECORD_DELETE_UNSUPPORTED/);assert.match(text,/501/);assert.equal(text.includes('删除成功'),false);view.unmount();
});

test('permission denial and missing model definitions remain actionable error states',async()=>{
 const denied=mount({write:async()=>{throw Object.assign(Error('当前身份没有此操作的权限。'),{status:403,code:'FORBIDDEN'});}});await denied.flush();change(denied,'platform-record-object','d1');change(denied,'platform-record-name','x');await denied.flush();submit(denied);await denied.flush();
 const text=dataText(denied.tree);assert.match(text,/FORBIDDEN/);assert.match(text,/403/);assert.equal(text.includes('写入已提交'),false);denied.unmount();
 const unavailable=driver.mount(driver.PlatformRecordsPanel,{service:service(),catalog});await unavailable.flush();assert.match(dataText(unavailable.tree),/本体定义读取不可用/);assert.equal(Boolean(findDataElement(unavailable.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录')),false);unavailable.unmount();
});

test('the business-object work entry mounts platform record maintenance',async()=>{
 const page={items:[],model,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:0,totalPages:1}};
 const semantic={status:async()=>({engine:'neo4j',state:'ready'}),catalog:async()=>catalog,objects:async()=>page,relations:async()=>page,object:async()=>null,relation:async()=>null,paths:async()=>({engine:'neo4j',model,dataRevision:'2',authorizationRevision:'auth',paths:[],truncated:false,limits:{maxDepth:3,limit:10}})};
 const records=service();
 const view=driver.mount(driver.DataCenterPage,{service:{},integration:{},semantic,records,kernel});await view.flush();
 dataButton(view.tree,'业务对象').props.onClick();await view.flush();
 const entry=findDataElement(view.tree,e=>e.type===driver.SemanticDataExplorer);
 assert.ok(entry,'business objects must mount the semantic explorer');assert.equal(entry.props.records,records);assert.equal(entry.props.kernel,kernel);
 view.unmount();
 const explorer=driver.mount(driver.SemanticDataExplorer,{service:semantic,records,kernel},{descendants:[driver.PlatformRecordsPanel]});await explorer.flush();
 assert.ok(findDataElement(explorer.tree,e=>e.props['data-testid']==='platform-records'));assert.match(dataText(explorer.tree),/平台记录/);
 explorer.unmount();
});

test('the panel uses a single-column narrow layout',()=>{
 const css=readFileSync(new URL('../src/features/data/semantic-data.css',import.meta.url),'utf8');
 assert.match(css,/@media\(max-width:760px\)\{[\s\S]*?\.moo-platform-record-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
});
