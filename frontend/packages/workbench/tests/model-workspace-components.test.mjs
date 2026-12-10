import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
import {ownModelDirectory} from '../src/features/ontology/kernel/model-directory.ts';
const driver=modelComponentDriver();
const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
const record=async(revision=1,status='draft',def=definition)=>({definition:structuredClone(def),revision,status,digest:await canonicalModelDigest(def)});
const dir=items=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
const service=async(overrides={})=>{let current=await record();return{models:async()=>dir([{modelId:'供应模型',version:'1',digest:current.digest,revision:current.revision,status:current.status,active:current.status==='published'}]),activeModel:async()=>current,model:async()=>current,checkModel:async()=>({model:{modelId:'供应模型',version:'1',digest:current.digest},revision:current.revision,status:current.status,valid:true,issues:[]}),command:async c=>{current=await record(c.expectedRevision+1,c.kind==='publishModel'?'published':'draft',c.kind==='saveModel'?c.payload:current.definition);return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:current.revision}};},operation:async()=>null,...overrides};};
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

const objectDirectory=view=>findDataElement(view.tree,e=>e.type===driver.ObjectTypeDirectory);

test('the center landing lists ontology objects from the effective version without opening a model',async t=>{
 const definition={modelId:'local-ontology',version:'22',objectTypes:[{id:'业务伙伴',name:'业务伙伴',properties:[{id:'名称',kind:'string',required:true}]},{id:'订单',name:'订单',properties:[]}],relationTypes:[{id:'下单',roles:[{id:'委托方',objectTypeIds:['业务伙伴'],min:1,max:1},{id:'受托方',objectTypeIds:['订单'],min:1,max:1}]}]};
 const digest=await canonicalModelDigest(definition),value={definition,revision:23,status:'published',digest};
 const api={models:async()=>dir([{modelId:'local-ontology',version:'22',digest,revision:23,status:'published',active:true,workspaceActive:true}]),model:async()=>value,activeModel:async()=>value};
 const session=new ModelWorkspaceSession(api);
 const view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 try{
  await view.waitFor(()=>objectDirectory(view)?.props.record,{label:'effective ontology snapshot loaded'});
  assert.equal(workbench(view),null,'a plain center visit must not open the workbench');
   assert.match(dataText(view.tree),/本体列表/);
   assert.match(dataText(view.tree),/本体库 · 企业本体库/,'the ontology identity is the page context, not a row');
  const props=objectDirectory(view).props;
  assert.deepEqual(props.record.definition.objectTypes.map(object=>object.id),['业务伙伴','订单']);
  const opening=view.waitFor(()=>!!workbench(view),{label:'kernel workbench rendered'});
  props.onOpen({modelId:'local-ontology',version:'22'},'订单');
  await opening;
  assert.equal(session.snapshot.editor.key.modelId,'local-ontology');
  assert.equal(workbench(view).props.initialObjectId,'订单','the clicked ontology object is the one selected in the workbench');
 }finally{view.unmount();session.dispose();}
});

test('landing rows are the ontology objects themselves with counts and a filter',()=>{
 const recordValue={definition:{modelId:'local-ontology',version:'22',objectTypes:[
  {id:'业务伙伴',name:'业务伙伴',properties:[{id:'名称',kind:'string',required:true}]},
  {id:'订单',properties:[{id:'金额',kind:'number',required:true}]},
  {id:'仓库',name:'仓库',properties:[]},
 ],relationTypes:[{id:'下单',roles:[{id:'委托方',objectTypeIds:['业务伙伴'],min:1,max:1},{id:'受托方',objectTypeIds:['订单'],min:1,max:1}]}]},revision:23,status:'published',digest:'a'.repeat(64)};
 const opened=[];
 const view=driver.mount(driver.ObjectTypeDirectory,{record:recordValue,busy:false,onOpen:(key,objectId)=>opened.push([key,objectId]),onRefresh(){}});
 try{
   assert.match(dataText(view.tree),/共 3 个本体/);
  assert.match(dataText(view.tree),/业务伙伴/);
  assert.match(dataText(view.tree),/1 个属性 · 1 条关系/);
  assert.match(dataText(view.tree),/0 个属性 · 0 条关系/);
  const row=findDataElement(view.tree,element=>element.type==='button'&&dataText(element).includes('订单')&&dataText(element).includes('个属性'));
  assert.ok(row,'each ontology object is its own row');
  row.props.onClick();
  assert.deepEqual(opened,[[{modelId:'local-ontology',version:'22'},'订单']]);
  change(view,'object-filter','仓');view.render();
   assert.match(dataText(view.tree),/匹配 1 \/ 共 3 个本体/);
  assert.match(dataText(view.tree),/仓库/);
  assert.doesNotMatch(dataText(view.tree),/业务伙伴/);
  change(view,'object-filter','不存在');view.render();
   assert.match(dataText(view.tree),/匹配 0 \/ 共 3 个本体/);
  dataButton(view.tree,'清除筛选').props.onClick();view.render();
  assert.match(dataText(view.tree),/业务伙伴/);
  assert.equal(dataButton(view.tree,'本体版本'),null,'the landing offers no version-record level');
 }finally{view.unmount();}
});

test('the center landing reads the effective snapshot once and has a single level of ontology objects',async t=>{
 const definition={modelId:'local-ontology',version:'22',objectTypes:[{id:'业务伙伴',name:'业务伙伴',properties:[]}],relationTypes:[]};
 const digest=await canonicalModelDigest(definition),recordValue={definition,revision:23,status:'published',digest};
 let activeCalls=0;
 const api={models:async()=>dir([{modelId:'local-ontology',version:'22',digest,revision:23,status:'published',active:true,workspaceActive:true}]),model:async()=>recordValue,activeModel:async()=>{activeCalls++;return recordValue;}};
 const session=new ModelWorkspaceSession(api);
 const view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 try{
  await view.waitFor(()=>objectDirectory(view)?.props.record,{label:'effective ontology snapshot loaded'});
  await view.flush();
  assert.equal(activeCalls,1,'the landing reads the effective snapshot exactly once');
  assert.equal(workbench(view),null);
  assert.equal(objectDirectory(view).props.onOpenVersions,undefined,'no version-record entry is wired into the landing');
  assert.equal(directory(view),null,'the center never lists model containers as a level');
 }finally{view.unmount();session.dispose();}
});

test('the version directory marks each model active version as current',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'外部模型',version:'9',digest:'b'.repeat(64),revision:3,status:'published',active:true,workspaceActive:false},
  {modelId:'工作区模型',version:'22',digest:'a'.repeat(64),revision:4,status:'published',active:true,workspaceActive:true},
  {modelId:'旧响应模型',version:'1',digest:'c'.repeat(64),revision:1,status:'published',active:true},
 ],pagination:{page:1,pageSize:20,total:3,totalPages:1}};
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,onOpen(){},onPage(){},onRefresh(){}});
 try{
  const button=modelId=>findDataElement(view.tree,element=>element.type==='button'&&dataText(element).includes(modelId));
assert.match(dataText(button('外部模型')),/当前版本/,'every active model entry is current for its own type');
assert.match(dataText(button('工作区模型')),/当前版本/);
assert.match(dataText(button('旧响应模型')),/当前版本/,'per-model active pointers need no workspace marker');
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
  assert.match(dataText(view.tree),/当前版本 22/);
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
  assert.match(dataText(view.tree),/当前版本 22 · 内核修订 4/);
  assert.doesNotMatch(dataText(view.tree),/当前版本 23/);
  dataButton(view.tree,'打开本体').props.onClick();
  assert.deepEqual(opened,[{modelId:'供应模型',version:'22'}],'the open action targets the version the header names');
  assert.match(dataText(view.tree),/版本 23 · 内核修订 9/,'the newer draft stays reachable as a version card');
 }finally{view.unmount();}
});

test('a draft-only ontology is labelled as a draft instead of claiming an effective version',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'客户模型',version:'3',digest:'b'.repeat(64),revision:2,status:'draft',active:false},
 ],pagination:{page:1,pageSize:20,total:1,totalPages:1}};
 const opened=[];
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,groupByOntology:true,heading:'本体列表',onOpen:key=>opened.push(key),onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/仅草稿 版本 3 · 内核修订 2/);
  assert.doesNotMatch(dataText(view.tree),/当前版本/);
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

test('the landing row gates the version read and then opens the single kernel workbench',async t=>{
 const openGate=deferred(),base=await service();
 const api={...base,model:async(...args)=>{await openGate.promise;return base.model(...args);}};
 const session=new ModelWorkspaceSession(api),view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 t.after(()=>{openGate.resolve();view.unmount();session.dispose();});
 await view.waitFor(()=>objectDirectory(view)?.props.record,{label:'ontology objects loaded'});
 assert.equal(workbench(view),null,'no workbench before an ontology object is opened');
 let opened=false;
 const opening=view.waitFor(()=>!!workbench(view),{label:'kernel workbench rendered'}).then(()=>{opened=true;});
 objectDirectory(view).props.onOpen({modelId:'供应模型',version:'1'},'产品');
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
  const batchButton=tree=>findDataElement(tree,e=>e.type==='button'&&dataText(e)==='发布本体版本'&&typeof e.props.disabled==='boolean');
  assert.equal(batchButton(view.tree).props.disabled,true);
  buttonStartingWith(view.tree,'发布校验').props.onClick();
  await view.waitFor(tree=>batchButton(tree)?.props.disabled===false,{label:'server publication check completed'});
  batchButton(view.tree).props.onClick();
 await view.waitFor(tree=>!!dataButton(tree,'确认发布'),{label:'explicit publish confirmation'});
 assert.match(dataText(view.tree),/发布后.*只读/);
 dataButton(view.tree,'确认发布').props.onClick();
 await view.waitFor(()=>session.snapshot.editor?.saved?.status==='published',{label:'published revision read back'});
 assert.match(dataText(view.tree),/已发布 · 只读/);
 dataButton(view.tree,'本体目录').props.onClick();await view.flush();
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
  dataButton(view.tree,'本体版本').props.onClick();
  const page=await view.waitFor(tree=>findDataElement(tree,e=>e.type===driver.ReleasesPage),{label:'release page'});
  findDataElement(page,e=>e.type===driver.ReleasesPage).props.onOpenDirectory({modelId:'供应模型',version:'1'});
  await view.waitFor(tree=>!!dataButton(tree,'保留输入，取消切换'),{label:'navigation guard'});
  dataButton(view.tree,'保留输入，取消切换').props.onClick();
  await view.flush();
  assert.equal(session.snapshot.editor.model.working.objects[0].id,'编辑中');
  assert.match(dataText(view.tree),/草稿 · 未保存/);
 }finally{view.unmount();session.dispose();}
});

test('the publishing page scopes version records to this ontology only',()=>{
 const directoryValue=dir([
  {modelId:'供应模型',version:'1',digest:'a'.repeat(64),revision:1,status:'published',active:true},
  {modelId:'外部模型',version:'9',digest:'b'.repeat(64),revision:3,status:'published',active:true},
  {modelId:'供应模型',version:'2',digest:'c'.repeat(64),revision:2,status:'draft'},
 ]);
 const scoped=ownModelDirectory(directoryValue,'供应模型');
 assert.deepEqual(scoped.items.map(item=>`${item.modelId}@${item.version}`),['供应模型@1','供应模型@2'],'other model containers are not offered as a level');
 assert.equal(scoped.pagination.total,2);
 const view=driver.mount(driver.ModelVersionDirectory,{directory:scoped,busy:false,heading:'本体版本记录',showModelId:false,onOpen(){},onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/本体版本记录/);
  assert.match(dataText(view.tree),/版本 1 · 内核修订 1/);
  assert.match(dataText(view.tree),/版本 2 · 内核修订 2/);
  assert.doesNotMatch(dataText(view.tree),/供应模型/,'the ontology identifier is not repeated as a pickable level');
  assert.doesNotMatch(dataText(view.tree),/外部模型/);
 }finally{view.unmount();}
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
  assert.equal(buttonStartingWith(view.tree,'新建本体版本草稿').props.disabled,true);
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
  dataButton(view.tree,'本体版本').props.onClick();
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
 const old=await service({model:()=>{requested=true;return late.promise;}});
 const freshDefinition={...definition,modelId:'新账号模型'};
 const fresh=await service({model:async()=>record(1,'draft',freshDefinition),activeModel:async()=>record(1,'draft',freshDefinition)});
 const session=new ModelWorkspaceSession(old),freshSession=new ModelWorkspaceSession(fresh),view=driver.mount(driver.OntologyModelWorkspace,{service:old,identityKey:'a',session});
 await view.waitFor(()=>objectDirectory(view)?.props.record,{label:'old account objects loaded'});
 objectDirectory(view).props.onOpen({modelId:'供应模型',version:'1'},'产品');
 await view.waitFor(()=>requested&&!!findDataElement(view.tree,e=>e.type==='main'&&e.props['aria-busy']),{label:'old account read in flight'});
 view.render({service:fresh,identityKey:'b',session:freshSession});
 assert.equal(workbench(view),null,'the old account editor leaves at once');
 late.resolve(await record());await late.promise;
 await view.waitFor(()=>objectDirectory(view)?.props.record?.definition.modelId==='新账号模型',{label:'new account objects loaded'});
 assert.equal(workbench(view),null,'a late old-account result must not open the workbench');
 assert.equal(dataText(view.tree).includes('供应模型'),false);
 view.unmount();session.dispose();freshSession.dispose();
});

test('unconfigured model service shows readable retry without fabricated writable records',async()=>{
 let calls=0;
 const api=await service({activeModel:async()=>{calls++;throw Object.assign(Error('internal'),{code:'SEMANTIC_UNCONFIGURED'});}});
 const view=driver.mount(driver.OntologyModelWorkspace,{service:api,session:new ModelWorkspaceSession(api)});
 await view.waitFor(()=>objectDirectory(view)?.props.error&&objectDirectory(view).props.busy===false,{label:'unconfigured object response'});
 assert.match(objectDirectory(view).props.error,/尚未配置/);
 assert.equal(objectDirectory(view).props.record,undefined);
 assert.equal(workbench(view),null);
 objectDirectory(view).props.onRefresh();
 await view.waitFor(()=>calls===2&&objectDirectory(view)?.props.error&&objectDirectory(view).props.busy===false,{label:'unconfigured object retry completed'});
 assert.equal(calls,2);
 view.unmount();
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

/** One ontology (object type) with and without its own release log. */
const bareModel={working:{objects:[{id:'产品',name:'产品',key:'product',parentId:'',description:'',lifecycle:[],properties:[],semanticRefs:[]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
const objectPageProps=overrides=>({model:bareModel,revision:1,selectedId:'产品',tab:'overview',query:'',readonly:true,busy:false,draftCount:0,
 onSelect(){},onTab(){},onQuery(){},onCreate(){},onOpenInbox(){},onBeginObject(){},onBeginProperty(){},onRequestDelete(){},onCreateRecord(){},onEditRecord(){},onDeleteRecord(){},...overrides});

test("a single ontology's state comes from its own release, never from the library batch version",()=>{
 const unpublished=driver.mount(driver.ObjectDirectoryPage,objectPageProps({}));
 try{
  const text=dataText(unpublished.tree);
  assert.match(text,/未发布草稿/,'an ontology without a release is unpublished');
  assert.doesNotMatch(text,/已随本体版本/,'the library batch version never marks an individual ontology as published');
 }finally{unpublished.unmount();}
 const releasedModel={...bareModel,releases:[{objectId:'产品',version:'1.0',publication:'formal',simulated:false,publishedAt:'2026-12-10T00:00:00.000Z',snapshot:bareModel.working}]};
 const released=driver.mount(driver.ObjectDirectoryPage,objectPageProps({model:releasedModel}));
 try{
  const text=dataText(released.tree);
  assert.match(text,/已发布/,'the ontology reports its own release');
  assert.match(text,/1\.0/);
 }finally{released.unmount();}
});

test('the ontology version tab lists that ontology release and points version publication to the version page',()=>{
 const releasedModel={...bareModel,releases:[{objectId:'产品',version:'1.0',publication:'formal',simulated:false,publishedAt:'2026-12-10T00:00:00.000Z',scope:'生产',note:'首次发布',snapshot:bareModel.working}]};
 const view=driver.mount(driver.ObjectDirectoryPage,objectPageProps({model:releasedModel,tab:'versions',onPublishObject(){}}));
 try{
  const text=dataText(view.tree);
  assert.match(text,/本体版本/);
  assert.match(text,/版本 1\.0/);
  assert.match(text,/首次发布/);
  assert.equal(dataButton(view.tree,'发布本体版本'),null,'ADR 0024 publishes type versions from the 本体版本 page, not the object tab');
 }finally{view.unmount();}
 const empty=driver.mount(driver.ObjectDirectoryPage,objectPageProps({tab:'versions',onPublishObject(){}}));
  try{assert.match(dataText(empty.tree),/该对象类型尚无正式版本/);}finally{empty.unmount();}
});

test('the workbench hands the opened version status to the object directory and owns the only publish gate',async()=>{
 const api=await service({model:async()=>record(1,'published')}),session=new ModelWorkspaceSession(api);
 await session.open({modelId:'供应模型',version:'1'});
 const view=mountWorkbench(api,session);
 try{
  await waitWorkbench(view);
  assert.equal(directoryPage(view).props.published,undefined,'the object page no longer inherits the library batch status');
  assert.equal(directoryPage(view).props.modelVersion,undefined);
  const text=dataText(view.tree);
  assert.match(text,/本体版本 1 · 已发布 · 只读 · 内核修订 1/,'the header names the library batch and the kernel revision');
  assert.equal(buttonStartingWith(view.tree,'发布「'),null,'the object-level publish entry is retired');
  assert.equal(buttonStartingWith(view.tree,'保存草稿').props.disabled,true,'a published version is read only');
  assert.ok(buttonStartingWith(view.tree,'发布本体版本'),'the type version keeps its own publish entry');
 }finally{view.unmount();session.dispose();}
 const draftApi=await service(),draftSession=new ModelWorkspaceSession(draftApi);
 await draftSession.open({modelId:'供应模型',version:'1'});
 const draftView=mountWorkbench(draftApi,draftSession);
 try{
  await waitWorkbench(draftView);
  assert.equal(directoryPage(draftView).props.published,undefined);
  assert.match(dataText(draftView.tree),/本体版本 1 · 草稿 · 已保存 · 内核修订 1/);
 }finally{draftView.unmount();draftSession.dispose();}
});

test('the version page scopes version records to this ontology and keeps object-level archives out',async()=>{
 const api=await service(),session=new ModelWorkspaceSession(api);
 await session.open({modelId:'供应模型',version:'1'});
 const server=dir([{modelId:'供应模型',version:'1',digest:'a'.repeat(64),revision:1,status:'published',active:true},{modelId:'供应模型',version:'auto-2',digest:'b'.repeat(64),revision:6,status:'draft'}]);
 const view=driver.mount(driver.ReleasesPage,{session,model:session.snapshot.editor.model,directory:server,directoryBusy:false,check:undefined,busy:false,identityLocked:true,
  history:'',onHistory(){},onReadHistory(){},copyVersion:'',onCopyVersionChange(){},onCopyVersion(){},
  onOpenDirectory(){},onPageDirectory(){},onRefreshDirectory(){}});
 try{
  const text=dataText(view.tree);
    assert.match(text,/每个对象类型独立版本/);
  assert.doesNotMatch(text,/对象级正式版本/);
  assert.doesNotMatch(text,/发布对象版本/);
  assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='对象级正式版本只读归档'),null);
  assert.equal(findDataElement(view.tree,e=>e.type===driver.LegacyReleaseArchive),null,'the release page renders no object-level archive');
   assert.equal(findDataElement(view.tree,e=>e.type===driver.ModelVersionDirectory).props.heading,'本体版本记录');
   assert.equal(findDataElement(view.tree,e=>e.type===driver.ModelVersionCompare),null,'the version page keeps object-version comparison out');
 }finally{view.unmount();session.dispose();}
});

test('the version directory keeps auto-* internal copies out of the user version list',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'供应模型',version:'22',digest:'a'.repeat(64),revision:4,status:'published',active:true,workspaceActive:true},
  {modelId:'供应模型',version:'auto-3',digest:'d'.repeat(64),revision:9,status:'draft'},
 ],pagination:{page:1,pageSize:20,total:2,totalPages:1}};
 const opened=[];
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,groupByOntology:true,heading:'本体列表',onOpen:key=>opened.push(key),onPage(){},onRefresh(){}});
 try{
  assert.match(dataText(view.tree),/当前版本 22 · 内核修订 4/);
  assert.doesNotMatch(dataText(view.tree),/当前版本 auto-3/,'an internal working copy is never the effective version');
  const userVersions=findDataElement(view.tree,element=>element.props.className==='model-ontology-versions');
  assert.ok(userVersions,'the user version list is rendered');
  assert.equal(dataText(userVersions).includes('auto-3'),false,'the user version list contains no auto-* entry');
  assert.match(dataText(view.tree),/隐藏 1 个内部工作副本/);
  assert.match(dataText(view.tree),/内部工作副本（1）· 非本体版本/);
  const internalButton=findDataElement(view.tree,element=>element.type==='button'&&dataText(element).includes('auto-3'));
  assert.ok(internalButton,'internal copies stay openable in a separate region');
  internalButton.props.onClick();
  assert.deepEqual(opened,[{modelId:'供应模型',version:'auto-3'}]);
 }finally{view.unmount();}
});

test('a page holding only internal copies names them instead of pretending there are no versions',()=>{
 const directoryValue={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[
  {modelId:'供应模型',version:'auto-7',digest:'e'.repeat(64),revision:5,status:'draft'},
 ],pagination:{page:1,pageSize:20,total:1,totalPages:1}};
 const view=driver.mount(driver.ModelVersionDirectory,{directory:directoryValue,busy:false,heading:'本体版本记录',onOpen(){},onPage(){},onRefresh(){}});
 try{
  const text=dataText(view.tree);
  assert.match(text,/共 1 个版本 · 本页 0 个 · 隐藏 1 个内部工作副本/);
  assert.match(text,/本页 1 个条目都是内部工作副本（auto-\*），不是本体版本/);
  assert.match(text,/内部工作副本（1）· 非本体版本/);
 }finally{view.unmount();}
});

test('without an archive element the archive hash cannot open a blank center',async()=>{
 const previous=globalThis.window;globalThis.window={location:{hash:'#ontology-archive'},addEventListener:()=>{},removeEventListener:()=>{}};
 try{const view=driver.mount(driver.OntologyCenterPage,{service:await service()});assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='既有建模只读归档')??undefined,undefined);assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体中心').props.hidden,false);assert.equal(findDataElement(view.tree,e=>e.type==='button'&&dataText(e)==='既有建模'),null);view.unmount();}finally{globalThis.window=previous;}
});

test('without a workspace model the landing lists object types from the bounded directory',async()=>{
 const typeDefinition={modelId:'ot-mfg-0001',version:'1.1',objectTypes:[{id:'ot-mfg-0001',properties:[]}],relationTypes:[]};
 const typeRecord={definition:typeDefinition,revision:2,status:'published',digest:await canonicalModelDigest(typeDefinition)};
 const items=[
  {modelId:'ot-mfg-0001',version:'1.0',digest:'a'.repeat(64),revision:2,status:'published',active:false},
  {modelId:'ot-mfg-0001',version:'1.1',digest:typeRecord.digest,revision:2,status:'published',active:true},
  {modelId:'ot-ret-0002',version:'1.1',digest:'b'.repeat(64),revision:2,status:'published',active:true},
 ];
 const api={models:async()=>dir(items),activeModel:async()=>{throw Object.assign(Error('没有工作区模型'),{status:404});},model:async(id,version)=>id==='ot-mfg-0001'&&version==='1.1'?typeRecord:null,checkModel:async()=>null,command:async()=>{throw Error('not used');},operation:async()=>null};
 const view=driver.mount(driver.OntologyModelWorkspace,{service:api});
 try{
  await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/制造 · 0001/);
  assert.match(text,/版本 1\.1/);
  assert.doesNotMatch(text,/发布批次|整库快照/);
  const row=findDataElement(view.tree,e=>e.type==='button'&&dataText(e).includes('制造 · 0001'));
  assert.ok(row,'the landing lists the object type');
  row.props.onClick();await view.flush();
  assert.ok(workbench(view),'opening a type row enters its workbench');
 }finally{view.unmount();}
});
