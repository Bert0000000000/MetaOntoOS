import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
const driver=modelComponentDriver();
const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
const record=async(revision=1,status='draft',def=definition)=>({definition:structuredClone(def),revision,status,digest:await canonicalModelDigest(def)});
const dir=items=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
const service=async(overrides={})=>{let current=await record();return{models:async()=>dir([{modelId:'供应模型',version:'1',digest:current.digest,revision:current.revision,status:current.status,active:current.status==='published'}]),model:async()=>current,checkModel:async()=>({model:{modelId:'供应模型',version:'1',digest:current.digest},revision:current.revision,status:current.status,valid:true,issues:[]}),command:async c=>{current=await record(c.expectedRevision+1,c.kind==='publishModel'?'published':'draft',c.kind==='saveModel'?c.payload:current.definition);return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:current.revision}};},operation:async()=>null,...overrides};};
const change=(view,name,value,checked)=>{const node=findDataElement(view.tree,e=>e.props.name===name);assert.ok(node,name);node.props.onChange({target:{value,checked}});};
const editor=view=>findDataElement(view.tree,e=>e.type===driver.ModelDefinitionEditor);
const directory=view=>findDataElement(view.tree,e=>e.type===driver.ModelVersionDirectory);
const workbench=view=>findDataElement(view.tree,e=>e.type===driver.OntologyWorkbenchEditor);
const directoryPage=view=>findDataElement(view.tree,e=>e.type===driver.ObjectDirectoryPage);
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
const waitDirectory=view=>view.waitFor(()=>directory(view)?.props.directory&&directory(view).props.busy===false,{label:'model directory loaded'});
const waitWorkbench=view=>view.waitFor(tree=>Boolean(buttonStartingWith(tree,'保存草稿')),{label:'kernel workbench rendered'});
const mountWorkbench=(api,session,identityKey='account-a')=>driver.mount(driver.OntologyWorkbenchEditor,{service:api,session,identityKey});
const buttonStartingWith=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).startsWith(label));

test('structured editor creates and edits object types and typed required properties with meaningful labels',async()=>{
 let value=structuredClone(definition),view;const props=()=>({value,onChange:v=>{value=v;view.render(props());},readonly:false,identityLocked:false});view=driver.mount(driver.ModelDefinitionEditor,props());
 change(view,'model-id','中文模型');assert.equal(value.modelId,'中文模型');dataButton(view.tree,'添加对象类型').props.onClick();assert.equal(value.objectTypes.length,2);change(view,'object-1-id','供应商');dataButton(view.tree,'添加属性到供应商').props.onClick();change(view,'object-1-property-0-id','数量');change(view,'object-1-property-0-kind','number');change(view,'object-1-property-0-required','',true);assert.deepEqual(value.objectTypes[1].properties,[{id:'数量',kind:'number',required:true}]);
 change(view,'object-1-name','供应商档案');change(view,'object-1-description','采购对象');change(view,'object-1-property-0-name','数量');change(view,'object-1-property-0-description','订单数量');
 assert.equal(value.objectTypes[1].name,'供应商档案');assert.equal(value.objectTypes[1].description,'采购对象');assert.equal(value.objectTypes[1].properties[0].name,'数量');assert.equal(value.objectTypes[1].properties[0].description,'订单数量');
 assert.match(dataText(view.tree),/对象类型 2 标识/);assert.match(dataText(view.tree),/对象类型 2 显示名/);assert.match(dataText(view.tree),/属性 1 标识/);assert.match(dataText(view.tree),/属性 1 显示名/);assert.match(dataText(view.tree),/日期/);assert.match(dataText(view.tree),/枚举/);assert.match(dataText(view.tree),/对象引用/);assert.match(dataText(view.tree),/是否必填/);view.unmount();
});

test('relationship editor supports permitted-type selection, cardinalities and optional relation limit; removed type references stay visible',()=>{
 let value={id:'供货',roles:[]},view;const props=()=>({value,objectTypes:[{id:'产品',properties:[]}],readonly:false,onChange:v=>{value=v;view.render(props());},onRemove:()=>{}});view=driver.mount(driver.RelationTypeEditor,props());
 dataButton(view.tree,'添加参与角色').props.onClick();change(view,'role-0-id','供货方');change(view,'role-0-type-0','',true);change(view,'role-0-min','1');change(view,'role-0-max','2');change(view,'role-0-limit','3');assert.deepEqual(value.roles,[{id:'供货方',objectTypeIds:['产品'],min:1,max:2,maxRelationsPerObject:3}]);change(view,'role-0-limit','');assert.equal(Object.hasOwn(value.roles[0],'maxRelationsPerObject'),false);
 value={...value,roles:[{...value.roles[0],objectTypeIds:['旧产品']}]};view.render(props());assert.match(dataText(view.tree),/旧产品.*已移除/);change(view,'role-0-type-1','',false);assert.deepEqual(value.roles[0].objectTypeIds,[]);view.unmount();
});

test('relationship editor declares typed association properties such as per-unit BOM quantity',()=>{
 let value={id:'组成',roles:[],properties:[]},view;const props=()=>({value,objectTypes:[{id:'产品',properties:[]}],readonly:false,onChange:v=>{value=v;view.render(props());},onRemove:()=>{}});view=driver.mount(driver.RelationTypeEditor,props());
 dataButton(view.tree,'添加关系属性到组成').props.onClick();
 change(view,'relation-0-property-0-id','单台用量');change(view,'relation-0-property-0-kind','number');change(view,'relation-0-property-0-required','',true);change(view,'relation-0-property-0-name','用量');change(view,'relation-0-property-0-description','每台产品的物料用量');
 assert.deepEqual(value.properties,[{id:'单台用量',kind:'number',required:true,name:'用量',description:'每台产品的物料用量'}]);
 assert.match(dataText(view.tree),/关系属性 1 标识/);assert.match(dataText(view.tree),/关系属性 1 数据类型/);assert.match(dataText(view.tree),/日期/);
 dataButton(view.tree,'移除关系属性 单台用量').props.onClick();assert.equal(Object.hasOwn(value,'properties'),false);view.unmount();
});

test('component semantic wait rejects an unmet condition within its timeout',async t=>{
 const view=driver.mount(()=>React.createElement('p',null,'等待中的组件'),{});
 t.after(()=>view.unmount());
 assert.equal(typeof view.waitFor,'function','Component driver must provide a bounded semantic wait');
 await assert.rejects(view.waitFor(()=>false,{timeoutMs:20,label:'published immutable revision'}),/Timed out waiting for published immutable revision/);
});

test('the center landing shows an ontology list without auto-opening a workspace model',async t=>{
 const workspaceDefinition={modelId:'工作区模型',version:'22',objectTypes:[{id:'工作区对象',properties:[]}],relationTypes:[]};
 const otherDefinition={modelId:'外部模型',version:'9',objectTypes:[{id:'外部对象',properties:[]}],relationTypes:[]};
 const workspaceDigest=await canonicalModelDigest(workspaceDefinition),otherDigest=await canonicalModelDigest(otherDefinition);
 const workspaceRecord={definition:workspaceDefinition,revision:4,status:'published',digest:workspaceDigest};
 const otherRecord={definition:otherDefinition,revision:3,status:'published',digest:otherDigest};
 const records=new Map([['工作区模型/22',workspaceRecord],['外部模型/9',otherRecord]]);
 const api={models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'外部模型',version:'9',digest:otherDigest,revision:3,status:'published',active:true,workspaceActive:false},
  {modelId:'工作区模型',version:'22',digest:workspaceDigest,revision:4,status:'published',active:true,workspaceActive:true},
 ],pagination:{page:1,pageSize:20,total:2,totalPages:1}}),model:async(modelId,version)=>records.get(modelId+'/'+version)};
 const session=new ModelWorkspaceSession(api);
 const view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 try{
  await waitDirectory(view);
  assert.equal(workbench(view),null,'a plain center visit must not open the workbench');
  assert.match(dataText(view.tree),/本体列表/);
  const listProps=directory(view).props;
  assert.equal(listProps.groupByOntology,true);
  assert.equal(listProps.heading,'本体列表');
  assert.equal(listProps.directory.items.length,2);
  const opening=view.waitFor(()=>!!workbench(view),{label:'kernel workbench rendered'});
  directory(view).props.onOpen({modelId:'工作区模型',version:'22'});
  await opening;
  assert.equal(session.snapshot.editor.key.modelId,'工作区模型');
  assert.equal(session.snapshot.editor.model.working.objects[0].id,'工作区对象');
 }finally{view.unmount();session.dispose();}
});

test('the landing list does not resolve the single workspace model through activeModel',async t=>{
 const definition={modelId:'工作区模型',version:'22',objectTypes:[{id:'工作区对象',properties:[]}],relationTypes:[]};
 const digest=await canonicalModelDigest(definition),recordValue={definition,revision:4,status:'published',digest};
 const other={modelId:'外部模型',version:'9',digest:'b'.repeat(64),revision:3,status:'published',active:true,workspaceActive:false};
 const workspace={modelId:'工作区模型',version:'22',digest,revision:4,status:'published',active:true,workspaceActive:true};
 const pages=[
  {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[other],pagination:{page:1,pageSize:20,total:2,totalPages:2}},
  {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[workspace],pagination:{page:2,pageSize:20,total:2,totalPages:2}},
 ];
 let activeCalls=0;
 const api={models:async({page})=>pages[page-1],model:async()=>recordValue,activeModel:async()=>{activeCalls++;return recordValue;}};
 const session=new ModelWorkspaceSession(api);
 const view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 try{
  await waitDirectory(view);
  await view.flush();
  assert.equal(activeCalls,0,'the list must not resolve a single model on mount');
  assert.equal(workbench(view),null);
  directory(view).props.onPage(2);
  await view.waitFor(()=>session.snapshot.directory?.pagination?.page===2&&session.snapshot.directory.items.some(item=>item.modelId==='工作区模型'),{label:'page two loaded'});
  assert.equal(workbench(view),null,'paging the list must not open a model');
  assert.equal(activeCalls,0);
 }finally{view.unmount();session.dispose();}
});

test('the version directory marks only the workspaceActive entry as current',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'外部模型',version:'9',digest:'b'.repeat(64),revision:3,status:'published',active:true,workspaceActive:false},
  {modelId:'工作区模型',version:'22',digest:'a'.repeat(64),revision:4,status:'published',active:true,workspaceActive:true},
  {modelId:'旧响应模型',version:'1',digest:'c'.repeat(64),revision:1,status:'published',active:true},
 ],pagination:{page:1,pageSize:20,total:3,totalPages:1}};
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,onOpen(){},onPage(){},onRefresh(){}});
 try{
  const button=modelId=>findDataElement(view.tree,element=>element.type==='button'&&dataText(element).includes(modelId));
  assert.doesNotMatch(dataText(button('外部模型')),/当前生效/);
  assert.match(dataText(button('工作区模型')),/当前生效/);
  assert.match(dataText(button('旧响应模型')),/当前生效/,'legacy active entries keep the old fallback');
 }finally{view.unmount();}
});

test('the grouped directory lists one row per ontology with its current effective version',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:4,status:'published',active:true,workspaceActive:true},
  {modelId:'供应模型',version:'21',digest:'d'.repeat(64),revision:3,status:'published',active:false},
  {modelId:'客户模型',version:'3',digest:'b'.repeat(64),revision:2,status:'draft',active:true},
 ],pagination:{page:1,pageSize:20,total:3,totalPages:1}};
 const opened=[];
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,groupByOntology:true,heading:'本体列表',onOpen:key=>opened.push(key),onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/本体列表/);
  assert.match(dataText(view.tree),/供应模型/);
  assert.match(dataText(view.tree),/当前生效 版本 22/);
  assert.match(dataText(view.tree),/客户模型/);
  assert.match(dataText(view.tree),/草稿/);
  dataButton(view.tree,'打开本体').props.onClick();
  assert.deepEqual(opened,[{modelId:'供应模型',version:'22'}]);
 }finally{view.unmount();}
});

test('the grouped directory opens the kernel-active version even when a newer draft is listed first',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'供应模型',version:'23',digest:'e'.repeat(64),revision:9,status:'draft',active:false},
  {modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:4,status:'published',active:true},
 ],pagination:{page:1,pageSize:20,total:2,totalPages:1}};
 const opened=[];
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,groupByOntology:true,heading:'本体列表',onOpen:key=>opened.push(key),onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/当前生效 版本 22 · 修订 4/);
  assert.doesNotMatch(dataText(view.tree),/当前生效 版本 23/);
  dataButton(view.tree,'打开本体').props.onClick();
  assert.deepEqual(opened,[{modelId:'供应模型',version:'22'}],'the open action targets the version the header names');
  assert.match(dataText(view.tree),/版本 23 · 修订 9/,'the newer draft stays reachable as a version card');
 }finally{view.unmount();}
});

test('a draft-only ontology is labelled as a draft instead of claiming an effective version',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'客户模型',version:'3',digest:'b'.repeat(64),revision:2,status:'draft',active:false},
 ],pagination:{page:1,pageSize:20,total:1,totalPages:1}};
 const opened=[];
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,groupByOntology:true,heading:'本体列表',onOpen:key=>opened.push(key),onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/仅草稿 版本 3 · 修订 2/);
  assert.doesNotMatch(dataText(view.tree),/当前生效 版本/);
  dataButton(view.tree,'打开本体').props.onClick();
  assert.deepEqual(opened,[{modelId:'客户模型',version:'3'}]);
 }finally{view.unmount();}
});

test('the grouped directory filters ontologies by name and restores the full list',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:4,status:'published',active:true},
  {modelId:'客户模型',version:'3',digest:'b'.repeat(64),revision:2,status:'published',active:true},
 ],pagination:{page:1,pageSize:20,total:2,totalPages:1}};
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,groupByOntology:true,heading:'本体列表',onOpen(){},onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/共 2 个本体 · 本页 2 个版本/);
  change(view,'ontology-filter','客户');view.render();
  assert.match(dataText(view.tree),/匹配 1 \/ 共 2 个本体/);
  assert.match(dataText(view.tree),/客户模型/);
  assert.doesNotMatch(dataText(view.tree),/供应模型/);
  change(view,'ontology-filter','不存在的本体');view.render();
  assert.match(dataText(view.tree),/没有名称包含“不存在的本体”的本体/);
  dataButton(view.tree,'清除筛选').props.onClick();view.render();
  assert.match(dataText(view.tree),/供应模型/);
  assert.match(dataText(view.tree),/客户模型/);
 }finally{view.unmount();}
});

test('the landing directory gates the version read and then opens the single kernel workbench',async t=>{
 const openGate=deferred(),base=await service();
 const api={...base,model:async(...args)=>{await openGate.promise;return base.model(...args);}};
 const session=new ModelWorkspaceSession(api),view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 t.after(()=>{openGate.resolve();view.unmount();session.dispose();});
 await waitDirectory(view);
 assert.equal(workbench(view),null,'no workbench before a version is opened');
 let opened=false;
 const opening=view.waitFor(()=>!!workbench(view),{label:'kernel workbench rendered'}).then(()=>{opened=true;});
 directory(view).props.onOpen({modelId:'供应模型',version:'1'});
 await view.flush();
 assert.equal(opened,false,'a gated model read must not satisfy workbench readiness');
 assert.match(dataText(view.tree),/正在读取本体定义/);
 openGate.resolve();await opening;
 assert.equal(session.snapshot.editor.model.working.objects[0].id,'产品');
 assert.equal(session.snapshot.editor.key.modelId,'供应模型');
 assert.equal(session.dirty,false);
});

test('the workbench requires a server check and an explicit confirmation before publishing an immutable version',async t=>{
 const base=await service(),session=new ModelWorkspaceSession(base);
 await session.open({modelId:'供应模型',version:'1'});
 const view=mountWorkbench(base,session);
 t.after(()=>view.unmount());
 await waitWorkbench(view);
 assert.equal(buttonStartingWith(view.tree,'发布版本').props.disabled,true);
 buttonStartingWith(view.tree,'发布校验').props.onClick();
 await view.waitFor(tree=>buttonStartingWith(tree,'发布版本')?.props.disabled===false,{label:'server publication check completed'});
 buttonStartingWith(view.tree,'发布版本').props.onClick();
 await view.waitFor(tree=>!!dataButton(tree,'确认发布'),{label:'explicit publish confirmation'});
 assert.match(dataText(view.tree),/发布后.*只读/);
 dataButton(view.tree,'确认发布').props.onClick();
 await view.waitFor(()=>session.snapshot.editor?.saved?.status==='published',{label:'published revision read back'});
 assert.match(dataText(view.tree),/已发布 · 只读/);
 assert.equal(directoryPage(view).props.readonly,true);
});

test('unsaved model changes require an explicit keep or discard choice before switching versions',async()=>{
 const api=await service(),session=new ModelWorkspaceSession(api);
 await session.open({modelId:'供应模型',version:'1'});
 const view=mountWorkbench(api,session);
 try{
  await waitWorkbench(view);
  session.editModel(model=>({...model,working:{...model.working,objects:[{id:'编辑中',name:'编辑中',key:'editing',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}]}}));
  assert.equal(session.dirty,true);
  dataButton(view.tree,'版本与发布').props.onClick();
  const page=await view.waitFor(tree=>findDataElement(tree,e=>e.type===driver.ReleasesPage),{label:'release page'});
  findDataElement(page,e=>e.type===driver.ReleasesPage).props.onOpenDirectory({modelId:'供应模型',version:'1'});
  await view.waitFor(tree=>!!dataButton(tree,'保留输入，取消切换'),{label:'navigation guard'});
  dataButton(view.tree,'保留输入，取消切换').props.onClick();
  await view.flush();
  assert.equal(session.snapshot.editor.model.working.objects[0].id,'编辑中');
  assert.match(dataText(view.tree),/草稿 · 未保存/);
 }finally{view.unmount();session.dispose();}
});

test('an unknown command freezes the workbench, keeps input, and only reconciling resolves it',async()=>{
 const api=await service({command:async c=>({state:'unknown',operationId:c.operationId,reconciliationRequired:true})}),session=new ModelWorkspaceSession(api);
 await session.open({modelId:'供应模型',version:'1'});
 const view=mountWorkbench(api,session);
 try{
  await waitWorkbench(view);
  buttonStartingWith(view.tree,'保存草稿').props.onClick();
  await view.waitFor(tree=>!!dataButton(tree,'核对原操作'),{label:'unknown command reconciliation control'});
  assert.equal(buttonStartingWith(view.tree,'保存草稿').props.disabled,true);
  assert.equal(buttonStartingWith(view.tree,'新建版本').props.disabled,true);
  assert.match(dataText(view.tree),/提交结果尚未确认/);
  dataButton(view.tree,'核对原操作').props.onClick();
  await view.waitFor(tree=>/操作标记尚未确认/.test(dataText(tree))&&dataButton(tree,'核对原操作')?.props.disabled===false,{label:'missing operation reconciliation completed'});
 }finally{view.unmount();session.dispose();}
});

test('the version page reads an explicit revision as read only and copies an unsaved new-version draft',async()=>{
 const reads=[],base=await service({model:async(_id,_version,revision)=>{reads.push(revision);return record(revision??2,revision===1?'draft':'published');}}),session=new ModelWorkspaceSession(base);
 await session.open({modelId:'供应模型',version:'1'});
 const view=mountWorkbench(base,session);
 try{
  await waitWorkbench(view);
  dataButton(view.tree,'版本与发布').props.onClick();
  await view.waitFor(tree=>findDataElement(tree,e=>e.type===driver.ReleasesPage),{label:'release page'});
  const page=()=>findDataElement(view.tree,e=>e.type===driver.ReleasesPage).props;
  page().onHistory('1');
  await view.flush();
  page().onReadHistory();
  await view.waitFor(()=>session.snapshot.editor?.historical===true,{label:'historical revision read'});
  assert.match(dataText(view.tree),/历史修订 · 只读/);
  assert.equal(session.readonly,true);
  page().onCopyVersionChange('2');
  await view.flush();
  page().onCopyVersion();
  await view.waitFor(()=>session.snapshot.editor?.key.version==='2',{label:'copy opened a new draft'});
  assert.equal(session.snapshot.editor.saved,undefined);
  assert.equal(session.readonly,false);
  assert.match(dataText(view.tree),/草稿 · 未保存/);
 }finally{view.unmount();session.dispose();}
});

test('identity/service changes immediately remove the editor and ignore old account late results',async()=>{
 const late=deferred();let requested=false;
 const old=await service({model:()=>{requested=true;return late.promise;}}),fresh=await service({model:async()=>record(1,'draft',{...definition,modelId:'新账号模型'})});
 const session=new ModelWorkspaceSession(old),freshSession=new ModelWorkspaceSession(fresh),view=driver.mount(driver.OntologyModelWorkspace,{service:old,identityKey:'a',session});
 await waitDirectory(view);
 directory(view).props.onOpen({modelId:'供应模型',version:'1'});
 await view.waitFor(()=>requested&&!!findDataElement(view.tree,e=>e.type==='main'&&e.props['aria-busy']),{label:'old account read in flight'});
 view.render({service:fresh,identityKey:'b',session:freshSession});
 assert.equal(directoryPage(view),null);
 late.resolve(await record());await late.promise;await waitDirectory(view);
 assert.equal(workbench(view),null);assert.equal(dataText(view.tree).includes('供应模型 / 1'),false);view.unmount();session.dispose();freshSession.dispose();
});

test('unconfigured model service shows readable retry without fabricated writable records',async()=>{
 let calls=0;const view=driver.mount(driver.OntologyModelWorkspace,{service:await service({models:async()=>{calls++;throw Object.assign(Error('internal'),{code:'SEMANTIC_UNCONFIGURED'});}})});await view.waitFor(()=>directory(view)?.props.error&&directory(view).props.busy===false,{label:'unconfigured directory response'});assert.match(directory(view).props.error,/尚未配置/);assert.equal(directory(view).props.directory,undefined);assert.equal(workbench(view),null);directory(view).props.onRefresh();await view.waitFor(()=>calls===2&&directory(view)?.props.error&&directory(view).props.busy===false,{label:'unconfigured directory retry completed'});assert.equal(calls,2);view.unmount();
});

test('account-owned workbench session preserves unsaved input when the official center unmounts and remounts',async()=>{
 const api=await service(),session=new ModelWorkspaceSession(api),props={service:api,session,identityKey:'account-a'};
 await session.open({modelId:'供应模型',version:'1'});
 const first=driver.mount(driver.OntologyWorkbenchEditor,props);
 await waitWorkbench(first);
 session.editModel(model=>({...model,working:{...model.working,objects:[{id:'跨中心输入',name:'跨中心输入',key:'cross',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}]}}));
 first.unmount();
 assert.equal(session.snapshot.editor.model.working.objects[0].id,'跨中心输入');
 const second=driver.mount(driver.OntologyWorkbenchEditor,props);
 await second.waitFor(()=>!!directoryPage(second),{label:'remounted workbench'});
 assert.equal(directoryPage(second).props.model.working.objects[0].id,'跨中心输入');
 assert.match(dataText(second.tree),/草稿 · 未保存/);
 second.unmount();session.dispose();
});

test('a pending command survives a hidden center and its late same-account commit is retained for remount',async()=>{
 let release;const base=await service(),api={...base,command:c=>new Promise(resolve=>{release=async()=>resolve(await base.command(c));})},session=new ModelWorkspaceSession(api),props={service:api,session,identityKey:'account-a'};
 await session.open({modelId:'供应模型',version:'1'});
 let view=driver.mount(driver.OntologyWorkbenchEditor,props);
 await waitWorkbench(view);
 buttonStartingWith(view.tree,'保存草稿').props.onClick();
 await view.waitFor(()=>session.snapshot.pending?.phase==='sending'&&!!release,{label:'gated command sending'});
 const id=session.snapshot.pending?.command.operationId;assert.ok(id);view.unmount();
 assert.equal(session.snapshot.pending.phase,'sending');
 view=driver.mount(driver.OntologyWorkbenchEditor,props);
 await view.waitFor(tree=>!!dataButton(tree,'核对原操作')||/正在提交/.test(dataText(tree)),{label:'pending command remounted'});
 assert.match(dataText(view.tree),new RegExp(id));
 view.unmount();await release();
 view=driver.mount(driver.OntologyWorkbenchEditor,props);
 await view.waitFor(()=>session.snapshot.pending===undefined&&session.snapshot.editor?.saved?.revision===2,{label:'late commit retained'});
 assert.match(dataText(view.tree),/修订 2/);view.unmount();session.dispose();
});

test('disposing an old account-owned session removes inputs and pending work before another account mounts',async()=>{
 const old=await service(),oldSession=new ModelWorkspaceSession(old);await oldSession.open({modelId:'供应模型',version:'1'});oldSession.editModel(model=>({...model,working:{...model.working,objects:[{id:'旧账号输入'}]}}));oldSession.dispose();assert.equal(oldSession.snapshot.editor,undefined);
 const fresh=await service(),freshSession=new ModelWorkspaceSession(fresh);
 await freshSession.open({modelId:'供应模型',version:'1'});
 const view=driver.mount(driver.OntologyWorkbenchEditor,{service:fresh,session:freshSession,identityKey:'account-b'});
 await waitWorkbench(view);
 assert.equal(directoryPage(view).props.model.working.objects[0].id,'产品');assert.equal(dataText(view.tree).includes('旧账号输入'),false);view.unmount();freshSession.dispose();
});

test('ontology center has a single entry and routes recognition/chart deep links into the kernel workbench',async()=>{
 const listeners=new Map(),previous=globalThis.window;globalThis.window={location:{hash:''},addEventListener:(name,f)=>listeners.set(name,f),removeEventListener:name=>listeners.delete(name)};
 try{const view=driver.mount(driver.OntologyCenterPage,{service:await service(),archive:React.createElement('div',null,'归档页面')});assert.ok(findDataElement(view.tree,e=>e.type===driver.OntologyModelWorkspace));assert.equal(findDataElement(view.tree,e=>e.type==='button'&&dataText(e)==='既有建模'),null,'legacy tab is removed');assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='既有建模工作区'),null);
  // Recognition deep links open the in-workbench tool panel instead of the removed legacy page.
  globalThis.window.location.hash='#ontology-recognition=11111111-1111-4111-8111-111111111111';listeners.get('hashchange')();await view.flush();assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体中心').props.hidden,false);assert.equal(findDataElement(view.tree,e=>e.type===driver.OntologyModelWorkspace).props.initialRecognitionTaskId,'11111111-1111-4111-8111-111111111111');
  // Chart object deep links route to the kernel workbench and select that object type.
  globalThis.window.location.hash='#ontology-object=product-1';listeners.get('hashchange')();await view.flush();assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体中心').props.hidden,false);assert.equal(findDataElement(view.tree,e=>e.type===driver.OntologyModelWorkspace).props.initialObjectId,'product-1');
  view.unmount();}finally{globalThis.window=previous;}
});

test('an explicit archive hash mounts only the read-only archive and its back action returns to the workbench',async()=>{
 const listeners=new Map(),previous=globalThis.window,replaced=[];globalThis.window={location:{hash:'#ontology-archive',pathname:'/',search:''},history:{replaceState:(_state,_title,url)=>replaced.push(url)},addEventListener:(name,f)=>listeners.set(name,f),removeEventListener:name=>listeners.delete(name)};
 try{const view=driver.mount(driver.OntologyCenterPage,{service:await service(),archive:React.createElement('div',null,'归档页面')});const archiveSection=findDataElement(view.tree,e=>e.props['aria-label']==='既有建模只读归档');assert.ok(archiveSection);assert.equal(archiveSection.props.hidden,false);assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体中心').props.hidden,true);assert.ok(dataText(view.tree).includes('归档页面'));
  dataButton(view.tree,'返回本体列表').props.onClick();await view.flush();assert.equal(dataText(view.tree).includes('归档页面'),false);assert.equal(replaced.at(-1),'/', 'archive hash is cleared so a refresh does not reopen the archive');
  globalThis.window.location.hash='#ontology-object=product-1';listeners.get('hashchange')();await view.flush();assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体中心').props.hidden,false,'chart deep link opens the kernel workbench');assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='既有建模只读归档'),null,'closed archive stays unmounted');
  view.unmount();}finally{globalThis.window=previous;}
});

test('a clean draft exposes object release and the modal fixes the object identity',async()=>{
 const api=await service(),session=new ModelWorkspaceSession(api);
 await session.open({modelId:'供应模型',version:'1'});
 const view=driver.mount(driver.OntologyWorkbenchEditor,{service:api,session,identityKey:'account-a'});
 try{
  await waitWorkbench(view);
  const button=buttonStartingWith(view.tree,'发布对象版本');assert.ok(button);assert.equal(button.props.disabled,false);
  button.props.onClick();await view.flush();
  const text=dataText(view.tree);assert.match(text,/发布对象版本/);assert.match(text,/只发布当前对象的新版本/);assert.match(text,/历史快照与旧对象版本保持只读/);
 }finally{view.unmount();session.dispose();}
});

test('without an archive element the archive hash cannot open a blank center',async()=>{
 const previous=globalThis.window;globalThis.window={location:{hash:'#ontology-archive'},addEventListener:()=>{},removeEventListener:()=>{}};
 try{const view=driver.mount(driver.OntologyCenterPage,{service:await service()});assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='既有建模只读归档')??undefined,undefined);assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体中心').props.hidden,false);assert.equal(findDataElement(view.tree,e=>e.type==='button'&&dataText(e)==='既有建模'),null);view.unmount();}finally{globalThis.window=previous;}
});
