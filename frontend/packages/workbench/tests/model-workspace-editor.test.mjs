import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {projectWorkbenchModel} from '../src/services/ontology-workbench-projection.ts';
import {definitionFields} from '../src/features/ontology/modeling-fields.ts';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
import {MemoryObjectDraftStore} from '../src/features/ontology/kernel/workbench/model-draft-store.ts';

const driver=modelComponentDriver();
const fixture=JSON.parse(readFileSync(new URL('./fixtures/legacy-mirror-model.json',import.meta.url),'utf8'));
const source=fixture.sections.source;
const key={modelId:'local-ontology',version:'22'};
const definition=projectWorkbenchModel(source,key,{revision:22,updatedAt:'2026-10-26T02:39:14.803Z'});
/** The persisted fixture predates a versions array on one draft semantic; the workbench read path requires one. */
const uiModel=structuredClone(source);
for(const item of uiModel.semantics.items)if(!Array.isArray(item.versions))item.versions=[];
const alphaKey={modelId:'alpha',version:'1.0'};
const alphaSource=structuredClone(source);
alphaSource.working={objects:[{...structuredClone(source.working.objects[0]),id:'alpha',key:'alpha',name:'Alpha'}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]};
const alphaDefinition=projectWorkbenchModel(alphaSource,alphaKey,{revision:1,updatedAt:'2026-12-16T14:00:00.000Z'});
const directory=async(items=[])=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
const buttonStartingWith=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).startsWith(label));

/** A kernel service stub whose record is exactly what the previous command wrote. */
async function kernel(overrides={},initial=definition){
 const initialKey={modelId:initial.modelId,version:initial.version};
 let current={definition:structuredClone(initial),revision:23,status:'draft',digest:await canonicalModelDigest(initial)};
 const writes=[];
 const service={
  models:async()=>directory([{modelId:initialKey.modelId,version:initialKey.version,digest:current.digest,revision:current.revision,status:current.status,active:current.status==='published'}]),
  model:async(_id,_version,revision)=>({definition:structuredClone(current.definition),revision:revision??current.revision,status:current.status,digest:current.digest}),
  checkModel:async()=>({model:{modelId:initialKey.modelId,version:initialKey.version,digest:current.digest},revision:current.revision,status:current.status,valid:true,issues:[]}),
  command:async command=>{
   writes.push(command);
   const revision=command.expectedRevision+1;
   current=command.kind==='saveModel'
    ?{definition:structuredClone(command.payload),revision,status:'draft',digest:await canonicalModelDigest(command.payload)}
    :{...current,revision,status:'published'};
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision}};
  },
  operation:async()=>null,
  ...overrides,
 };
 return {service,writes};
}
const openSession=async(service,modelKey=key)=>{const session=new ModelWorkspaceSession(service);await session.open(modelKey);assert.ok(session.snapshot.editor,'model must open');return session;};
const mountEditor=(session,identityKey='test',props={})=>driver.mount(driver.OntologyWorkbenchEditor,{session,identityKey,...props});
const directoryOf=view=>findDataElement(view.tree,element=>element.type===driver.ObjectDirectoryPage);
const waitDirectory=view=>view.waitFor(()=>!!directoryOf(view),{label:'object directory rendered'});

test('the single workspace renders the six business pages and the eight object tabs with the legacy layout',async()=>{
 const {service}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  const tree=await view.waitFor(()=>!!directoryOf(view)&&Boolean(buttonStartingWith(view.tree,'保存草稿')),{label:'workbench editor rendered'});
  const navigation=findDataElement(tree,element=>element.props['aria-label']==='本体业务导航');
  assert.ok(navigation,'business navigation is present');
  assert.deepEqual(navigation.props.children.map(button=>button.props.children),['本体目录','本体图谱','语义与口径','动作与编排','数据源绑定','本体版本']);
  assert.match(dataText(view.tree),/本体工作台/);
  assert.match(dataText(view.tree),/一体化建模/);
 }finally{view.unmount();session.dispose();}
  // The object directory page renders the nine object tabs itself.
  const view2=driver.mount(driver.ObjectDirectoryPage,{model:uiModel,revision:23,selectedId:'partner',tab:'overview',query:'',readonly:false,busy:false,draftCount:0,onSelect(){},onTab(){},onQuery(){},onCreate(){},onOpenInbox(){},onBeginObject(){},onBeginProperty(){},onRequestDelete(){},onCreateRecord(){},onEditRecord(){},onDeleteRecord(){}});
  try{
   const tabs=findDataElement(view2.tree,element=>element.props.role==='tablist'&&element.props['aria-label']==='对象定义');
   assert.ok(tabs,'eight object tabs are rendered');
  assert.deepEqual(tabs.props.children.map(button=>button.props.children),['概览','属性','关联语义','关系','动作与编排','数据源绑定','规则与取值','数据摘要','版本']);
  assert.ok(findDataElement(view2.tree,element=>element.type==='button'&&dataText(element)==='版本'),'each ontology owns its version tab');
   assert.match(dataText(view2.tree),/对象类型/);
  assert.match(dataText(view2.tree),/父子组织层级/);
 }finally{view2.unmount();}
});

test('a model carrying sections opens every partition in the workbench and keeps the typed core',async()=>{
 const {service}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  const props=directoryOf(view).props;
  assert.equal(props.selectedId,'partner');
  assert.equal(props.model.working.objects.length,2);
  assert.equal(props.model.working.relations.length,1);
  assert.equal(props.model.working.actions[0].name,'维护业务伙伴');
  assert.equal(props.model.working.bindings.length,1);
  assert.equal(props.model.working.rules.length,1);
  assert.equal(props.model.working.identityRules.length,1);
  assert.equal(props.model.working.valueRules.length,1);
  assert.equal(props.model.semantics.items.length,2);
  assert.ok(props.model.releases.length>=1);
  assert.match(dataText(view.tree),/本体版本 22/);
  assert.doesNotMatch(dataText(view.tree),/local-ontology/);
  assert.match(dataText(view.tree),/草稿 · 已保存/);
 }finally{view.unmount();session.dispose();}
});

test('property editing saves through saveModel and keeps sections.source and the typed core in sync',async()=>{
 const {service,writes}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  directoryOf(view).props.onBeginProperty(directoryOf(view).props.model.working.objects[0].properties[0]);
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.PropertyEditor),{label:'property editor opened'});
  const propertyEditor=findDataElement(view.tree,element=>element.type===driver.PropertyEditor);
  propertyEditor.props.onChange({...propertyEditor.props.value,name:'伙伴名称',description:'保存到内核'});
  await view.flush();
  findDataElement(view.tree,element=>element.type===driver.PropertyEditor).props.onSave();
  await view.waitFor(()=>writes.length===1&&!!session.snapshot.editor?.saved&&!session.snapshot.busy&&!session.snapshot.pending,{label:'property saved through kernel command'});
  const command=writes[0];
  assert.equal(command.kind,'saveModel');
  const savedProperty=command.payload.sections.source.working.objects[0].properties.find(item=>item.id==='partner-name');
  assert.equal(savedProperty.name,'伙伴名称');
  const typedProperty=command.payload.objectTypes[0].properties.find(item=>item.id==='partner-name');
  assert.equal(typedProperty.name,'伙伴名称');
  assert.equal(command.payload.sections.source.working.actions[0].name,'维护业务伙伴','unedited partitions are not dropped');
  assert.equal(command.payload.sections.snapshot.revision,22,'the mirrored snapshot meta is preserved');
  assert.equal(session.snapshot.editor.saved.digest,await canonicalModelDigest(command.payload),'digest read back from the kernel matches the payload');
  assert.ok(session.snapshot.editor.saved.revision>23);
  assert.equal(session.dirty,false);
 }finally{view.unmount();session.dispose();}
});

test('copying to a new version keeps every workbench partition and opens it as an unsaved draft',async()=>{
 const {service}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  dataButton(view.tree,'本体版本').props.onClick();
  const tree=await view.waitFor(()=>!!findDataElement(view.tree,element=>element.type===driver.ReleasesPage),{label:'release page mounted'});
  const page=findDataElement(tree,element=>element.type===driver.ReleasesPage);
  page.props.onCopyVersionChange('23');
  await view.flush();
  findDataElement(view.tree,element=>element.type===driver.ReleasesPage).props.onCopyVersion();
  await view.waitFor(()=>session.snapshot.editor?.key.version==='23',{label:'new version draft opened'});
  assert.equal(session.snapshot.editor.saved,undefined);
  assert.deepEqual(session.snapshot.editor.model.working.actions,source.working.actions);
  assert.deepEqual(session.snapshot.editor.model.semantics,source.semantics);
  assert.deepEqual(session.snapshot.editor.definition.sections.source,session.snapshot.editor.model);
  assert.equal(session.readonly,false);
 }finally{view.unmount();session.dispose();}
});

test('published and historical revisions stay read only and the save control is disabled',async()=>{
 const digest=await canonicalModelDigest(definition);
 const published=await kernel({model:async(_id,_version,revision)=>({definition:structuredClone(definition),revision:revision??23,status:'published',digest})});
 const session=new ModelWorkspaceSession(published.service);await session.open(key);
 const view=mountEditor(session);
 try{
  await waitDirectory(view);
  assert.match(dataText(view.tree),/已发布 · 只读/);
  assert.equal(directoryOf(view).props.readonly,true);
  assert.equal(buttonStartingWith(view.tree,'保存草稿').props.disabled,true);
  assert.equal(buttonStartingWith(view.tree,'发布校验').props.disabled,true);
 }finally{view.unmount();session.dispose();}
 const history=await kernel();
 const historicalSession=new ModelWorkspaceSession(history.service);await historicalSession.open(key,22);
 const historicalView=mountEditor(historicalSession);
 try{
  await waitDirectory(historicalView);
  assert.match(dataText(historicalView.tree),/历史修订 · 只读/);
  assert.equal(directoryOf(historicalView).props.readonly,true);
 }finally{historicalView.unmount();historicalSession.dispose();}
});

test('publication requires a server check and an explicit confirmation, and the data center impact state is explicit',async()=>{
 const {service,writes}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  const batchButton=tree=>findDataElement(tree,e=>e.type==='button'&&dataText(e)==='发布本体版本'&&typeof e.props.disabled==='boolean');
  assert.equal(batchButton(view.tree).props.disabled,true);
  buttonStartingWith(view.tree,'发布校验').props.onClick();
  await view.waitFor(tree=>batchButton(tree)?.props.disabled===false,{label:'server check completed'});
  assert.match(dataText(view.tree),/校验通过/);
  batchButton(view.tree).props.onClick();
  await view.waitFor(tree=>!!dataButton(tree,'确认发布'),{label:'explicit publish confirmation'});
  assert.match(dataText(view.tree),/数据中心影响分析接口尚未接入/);
  assert.equal(writes.length,0,'opening the confirmation must not publish');
  dataButton(view.tree,'确认发布').props.onClick();
  await view.waitFor(()=>writes.length===1&&session.snapshot.editor?.saved?.status==='published',{label:'published version read back'});
  assert.equal(writes[0].kind,'publishModel');
  assert.match(dataText(view.tree),/已发布 · 只读/);
 }finally{view.unmount();session.dispose();}
});

test('the data summary tab is a cross-center read-only placeholder that never fabricates instance counts',()=>{
  const state={tab:'overview'};
  let view;
  const props=()=>({model:uiModel,revision:23,selectedId:'partner',tab:state.tab,query:'',readonly:false,busy:false,draftCount:0,
   onSelect(){},onTab(value){state.tab=value;view.render(props());},onQuery(){},onCreate(){},onOpenInbox(){},onBeginObject(){},onBeginProperty(){},onRequestDelete(){},onCreateRecord(){},onEditRecord(){},onDeleteRecord(){}});
  view=driver.mount(driver.ObjectDirectoryPage,props());
  try{
   dataButton(view.tree,'数据摘要').props.onClick();
   const text=dataText(view.tree);
   assert.match(text,/数据中心数据尚未接入/);
   assert.match(text,/跨中心只读摘要占位/);
   assert.match(text,/数据摘要（数据中心只读）/);
   assert.match(text,/实例明细在数据中心查看/);
   assert.equal((text.match(/数据摘要/g)||[]).length,3,'tab label, object action and the not-connected placeholder heading');
   assert.doesNotMatch(text,/条记录/);
   assert.equal(dataButton(view.tree,'打开数据中心 · 业务对象/数据目录'),null,'without an injected data center action no jump is offered');
  }finally{view.unmount();}
});

test('a chart deep link to an object type absent from the opened version explains it instead of silently selecting another object',async()=>{
 const {service}=await kernel(),session=await openSession(service),view=driver.mount(driver.OntologyWorkbenchEditor,{session,identityKey:'test',initialObjectId:'object-type-from-an-archived-version'});
 try{
  await waitDirectory(view);
  assert.match(dataText(view.tree),/深层链接对象「object-type-from-an-archived-version」不在当前本体版本/);
  assert.match(dataText(view.tree),/可能已归档或版本已切换/);
  findDataElement(view.tree,element=>element.props['data-testid']==='deep-link-missing-object');
  directoryOf(view).props.onSelect(source.working.objects[0].id);await view.flush();
  assert.doesNotMatch(dataText(view.tree),/不在当前本体版本/,'the notice clears once the user selects a current object');
 }finally{view.unmount();}
});

test('the object directory keeps the four-step creation and the session-local draft inbox wiring',async()=>{
 const {service}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  assert.ok(buttonStartingWith(view.tree,'查看草稿箱'),'the draft inbox control stays available in the editor header');
  directoryOf(view).props.onCreate();
  const tree=await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.ObjectCreation),{label:'four-step creation opened'});
  const creation=findDataElement(tree,element=>element.type===driver.ObjectCreation);
  assert.equal(creation.props.model.working.objects.length,2);
  const store=creation.props.service;
  const draft=await store.create();
  const completion=await store.complete(draft.id,draft.revision);
  assert.ok(completion.snapshot.model.working.objects.some(object=>object.id===completion.objectId));
  creation.props.onComplete(completion);
  await view.flush();
  assert.ok(session.snapshot.editor.model.working.objects.some(object=>object.id===completion.objectId),'completed creation joins the session model');
  assert.equal(session.dirty,true,'joining the model is not saved until the kernel command runs');
 }finally{view.unmount();session.dispose();}
});

test('kernel failures and missing models surface readable Chinese errors on the landing page and the directory',async()=>{
 let calls=0;
 const failing={activeModel:async()=>{calls++;throw Object.assign(Error('internal'),{code:'SEMANTIC_UNCONFIGURED'});},models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}}),model:async()=>null,checkModel:async()=>{throw Error('unused');},command:async()=>{throw Error('unused');},operation:async()=>null};
 const session=new ModelWorkspaceSession(failing);
 const view=driver.mount(driver.OntologyModelWorkspace,{service:failing,session});
 const objectsOf=()=>findDataElement(view.tree,element=>element.type===driver.ObjectTypeDirectory);
 try{
  await view.waitFor(()=>objectsOf()?.props.error,{label:'unconfigured effective-version error'});
  assert.match(objectsOf().props.error,/尚未配置/);
  objectsOf().props.onRefresh();
  await view.waitFor(()=>calls===2,{label:'effective version retried'});
  session.open(key);
  await view.waitFor(()=>/本体版本或指定修订不存在/.test(dataText(view.tree)),{label:'missing model error rendered'});
 }finally{view.unmount();session.dispose();}
});

test('creating a relation from the object directory updates sections and the typed core relation roles',async()=>{
 const {service,writes}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  directoryOf(view).props.onCreateRecord('relations');
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecordEditorDialog),{label:'relation editor opened'});
  const dialog=()=>findDataElement(view.tree,element=>element.type===driver.RecordEditorDialog).props;
  dialog().onChange({...dialog().value,id:'relation-partner-work',name:'对象参与事项',from:'partner',to:'work-item',cardinality:'1:n'});
  await view.flush();
  dialog().onSave();
  await view.waitFor(()=>writes.length===1&&!session.snapshot.pending&&!!session.snapshot.editor?.saved,{label:'relation saved through kernel command'});
  const payload=writes[0].payload;
  const relation=payload.sections.source.working.relations.find(item=>item.id==='relation-partner-work');
  assert.ok(relation,'relation lands in the lossless sections partition');
  const relationType=payload.relationTypes.find(item=>item.id==='relation-partner-work');
  assert.ok(relationType,'relation is projected into the typed core');
  assert.deepEqual(relationType.roles.map(role=>[role.id,role.objectTypeIds,role.min,role.max]),[['from',['partner'],1,1],['to',['work-item'],0,Number.MAX_SAFE_INTEGER]]);
  assert.equal(dataButton(view.tree,'保存定义草稿'),null,'the editor closes after the kernel readback');
 }finally{view.unmount();session.dispose();}
});

test('a type workbench offers other registered types as relation endpoints and saves cross-type roles losslessly',async()=>{
 const {service,writes}=await kernel({},alphaDefinition),session=await openSession(service,alphaKey),view=mountEditor(session,'test',{relationTypes:[{id:'beta',name:'Beta'},{id:'gamma',name:'Gamma'}]});
 try{
  await waitDirectory(view);
  directoryOf(view).props.onCreateRecord('relations');
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecordEditorDialog),{label:'cross-type relation editor opened'});
  const dialog=()=>findDataElement(view.tree,element=>element.type===driver.RecordEditorDialog).props;
  assert.deepEqual(dialog().relationTypeChoices,[{value:'beta',label:'Beta'},{value:'gamma',label:'Gamma'}]);
  const fields=definitionFields('relations',dialog().model,dialog().value,dialog().relationTypeChoices);
  const endpoints=fields.find(field=>field.key==='to').choices;
  assert.deepEqual(endpoints.map(choice=>choice.value),['alpha','beta','gamma']);
  assert.equal(endpoints.find(choice=>choice.value==='beta').label,'Beta（其他类型）');
  assert.equal(endpoints.find(choice=>choice.value==='alpha').label,'Alpha','own type keeps its business label without external suffix');
  dialog().onChange({...dialog().value,id:'rel-alpha-beta',name:'Alpha owns Beta',from:'alpha',to:'beta',cardinality:'n:1'});
  await view.flush();
  dialog().onSave();
  await view.waitFor(()=>writes.length===1&&!session.snapshot.pending&&!!session.snapshot.editor?.saved,{label:'cross-type relation saved'});
  const payload=writes[0].payload;
  const relation=payload.sections.source.working.relations.find(item=>item.id==='rel-alpha-beta');
  assert.equal(relation.to,'beta');
  assert.equal(relation.roleContract,undefined,'a newly entered relation does not carry a stale role contract');
  const relationType=payload.relationTypes.find(item=>item.id==='rel-alpha-beta');
  assert.deepEqual(relationType.roles.map(role=>[role.id,role.objectTypeIds,role.min,role.max]),[['from',['alpha'],1,Number.MAX_SAFE_INTEGER],['to',['beta'],0,1]]);
 }finally{view.unmount();session.dispose();}
});

test('editing a rich role contract keeps its roles and clears the preserved contract when an endpoint changes',async()=>{
 const rich=structuredClone(alphaSource);rich.working.relations=[{id:'rel-rich',name:'买卖关系',from:'alpha',to:'beta',direction:'forward',cardinality:'n:n',roleContract:{from:'alpha',to:'beta',cardinality:'n:n',roles:[{id:'buyer',objectTypeIds:['alpha','beta'],min:1,max:3,maxRelationsPerObject:5},{id:'seller',objectTypeIds:['beta'],min:0,max:2}]}}];
 const {service,writes}=await kernel({},projectWorkbenchModel(rich,alphaKey,{revision:1,updatedAt:'2026-12-16T14:00:00.000Z'}));
 const session=await openSession(service,alphaKey),view=mountEditor(session,'test',{relationTypes:[{id:'beta',name:'Beta'}]});
 try{
  await waitDirectory(view);
  const edit=()=>directoryOf(view).props.onEditRecord('relations',directoryOf(view).props.model.working.relations[0]);
  edit();
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecordEditorDialog),{label:'rich relation editor opened'});
  const dialog=()=>findDataElement(view.tree,element=>element.type===driver.RecordEditorDialog).props;
  dialog().onChange({...dialog().value,name:'买卖关系（已复核）'});
  await view.flush();dialog().onSave();
  await view.waitFor(()=>writes.length===1&&!session.snapshot.pending&&!!session.snapshot.editor?.saved,{label:'renamed rich relation saved'});
  const kept=writes[0].payload.relationTypes.find(item=>item.id==='rel-rich');
  assert.deepEqual(kept.roles,[{id:'buyer',objectTypeIds:['alpha','beta'],min:1,max:3,maxRelationsPerObject:5},{id:'seller',objectTypeIds:['beta'],min:0,max:2}]);
  await view.waitFor(tree=>!findDataElement(tree,element=>element.type===driver.RecordEditorDialog),{label:'rich relation editor closed'});
  edit();
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecordEditorDialog),{label:'rich relation editor reopened'});
  dialog().onChange({...dialog().value,to:'alpha'});
  await view.flush();dialog().onSave();
  await view.waitFor(()=>writes.length===2&&!session.snapshot.pending&&!!session.snapshot.editor?.saved,{label:'changed-endpoint relation saved'});
  const changed=writes[1].payload;
  const raw=changed.sections.source.working.relations.find(item=>item.id==='rel-rich');
  assert.equal(raw.roleContract,undefined,'old multi-role contract must not survive an endpoint change');
  assert.deepEqual(changed.relationTypes.find(item=>item.id==='rel-rich').roles.map(role=>[role.id,role.objectTypeIds,role.min,role.max]),[['from',['alpha'],1,Number.MAX_SAFE_INTEGER],['to',['alpha'],0,Number.MAX_SAFE_INTEGER]]);
 }finally{view.unmount();session.dispose();}
});

test('creating an action from the actions page updates the lossless actions partition only',async()=>{
 const {service,writes}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  await waitDirectory(view);
  dataButton(view.tree,'动作与编排').props.onClick();
  const page=await view.waitFor(tree=>findDataElement(tree,element=>element.type===driver.ActionsFlowsPage),{label:'actions page mounted'});
  findDataElement(page,element=>element.type===driver.ActionsFlowsPage).props.onCreate('actions');
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecordEditorDialog),{label:'action editor opened'});
  const dialog=()=>findDataElement(view.tree,element=>element.type===driver.RecordEditorDialog).props;
  dialog().onChange({...dialog().value,id:'action-review',name:'复核业务伙伴',key:'review_partner',objectId:'partner',description:'业务复核动作'});
  await view.flush();
  dialog().onSave();
  await view.waitFor(()=>writes.length===1&&!session.snapshot.pending&&!!session.snapshot.editor?.saved,{label:'action saved through kernel command'});
  const payload=writes[0].payload;
  const action=payload.sections.source.working.actions.find(item=>item.id==='action-review');
  assert.ok(action,'action lands in the lossless actions partition');
  assert.equal(action.name,'复核业务伙伴');
  assert.equal(payload.sections.source.working.actions.length,2,'existing actions are preserved');
  assert.equal(payload.sections.source.working.bindings.length,1,'unrelated partitions are untouched');
 }finally{view.unmount();session.dispose();}
});

test('session-local creation drafts keep revisions, conflicts and completion semantics',async()=>{
 const model=structuredClone(source);
 const store=new MemoryObjectDraftStore(()=>({model,revision:7,updatedAt:'2026-11-06T00:00:00.000Z'}));
 const draft=await store.create('partner');
 assert.equal(draft.step,1);assert.equal((await store.list()).length,1);
 const saved=await store.save(draft.id,{data:{...draft.data,name:'新对象'},revision:draft.revision});
 assert.equal(saved.revision,draft.revision+1);
 assert.equal(saved.data.name,'新对象');
 await assert.rejects(store.save(draft.id,{data:draft.data,revision:draft.revision}),error=>error.status===409);
 const copied=await store.copy(saved.data);
 assert.notEqual(copied.id,draft.id);assert.notEqual(copied.data.id,saved.data.id);
 const completion=await store.complete(saved.id,saved.revision);
 assert.equal(completion.objectId,saved.data.id);
 assert.ok(completion.snapshot.model.working.objects.some(object=>object.id===saved.data.id));
 assert.equal((await store.list()).length,1,'completed drafts leave the inbox');
});

test('the draft inbox control lives in the editor header so a single-object layout can reclaim the sidebar',async()=>{
 const {service}=await kernel(),session=await openSession(service),view=mountEditor(session);
 try{
  const tree=await view.waitFor(()=>!!buttonStartingWith(view.tree,'查看草稿箱'),{label:'draft inbox control rendered'});
  const inbox=buttonStartingWith(tree,'查看草稿箱');
  assert.ok(inbox);assert.match(dataText(inbox),/查看草稿箱·未保存创建 0/);
  const header=findDataElement(tree,element=>element.props.className==='moo-workbench-heading');
  assert.ok(header,'workbench heading exists');
  assert.ok(findDataElement(header,element=>element.type==='button'&&dataText(element).startsWith('查看草稿箱')),'the inbox control is in the heading actions, not only the object sidebar');
 }finally{view.unmount();session.dispose();}
});
