import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
import {
 DEFAULT_TYPE_VERSION,INVALID_TYPE_IDENTIFIER,TYPE_MODEL_MULTIPLE_OBJECTS,TYPE_MODEL_SINGLE_OBJECT,TYPE_NAME_REQUIRED,TYPE_NAME_TOO_LONG,
 isTypeModel,typeIdentifier,typeKey,
} from '../src/features/ontology/kernel/type-model.ts';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';

/**
 * ADR 0024 single-creation acceptance at the frontend boundary:
 * - a new ontology is born as one object type whose id is the model id (`objectTypes[0].id === modelId`);
 * - a draft that would carry more than one object type cannot be saved;
 * - the landing creates through an explicit, accessible dialog (no blank draft + hand-filled container id);
 * - library-batch wording is gone from the ontology kernel.
 */
const driver=modelComponentDriver();
const typeDefinition=(modelId='ot-accept-0001')=>({modelId,version:'1.0',objectTypes:[{id:modelId,properties:[]}],relationTypes:[]});
const recordFor=async(def,revision=1,status='draft')=>({definition:structuredClone(def),revision,status,digest:await canonicalModelDigest(def)});
const directoryOf=items=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:1,pageSize:20,total:items.length,totalPages:1}});
const directoryItem=current=>({modelId:current.definition.modelId,version:current.definition.version,digest:current.digest,revision:current.revision,status:current.status,active:current.status==='published'});

/** One memory-only kernel: a save/publish advances the single record the session reads back. */
async function makeService({initial=typeDefinition(),revision=1,status='draft',...overrides}={}){
 let current=await recordFor(initial,revision,status);
 const commands=[];
 const service={
  models:async()=>directoryOf([directoryItem(current)]),
  // ADR 0024 type-first deployment: there is no workspace-wide active model.
  activeModel:async()=>{throw Object.assign(Error('没有工作区模型'),{status:404});},
  model:async()=>current,
  checkModel:async()=>({model:{modelId:current.definition.modelId,version:current.definition.version,digest:current.digest},revision:current.revision,status:current.status,valid:true,issues:[]}),
  command:async command=>{
   commands.push(command);
   const definition=command.kind==='saveModel'?command.payload:current.definition;
   current=await recordFor(definition,command.expectedRevision+1,command.kind==='publishModel'?'published':'draft');
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:current.revision}};
  },
  operation:async()=>null,
  ...overrides,
 };
 return {service,commands,get current(){return current;}};
}
const waitWorkbench=view=>view.waitFor(tree=>Boolean(dataButton(tree,'保存草稿')),{label:'kernel workbench rendered'});

test('creating an ontology creates one object type whose id is the model id',async()=>{
 const {service}=await makeService(),session=new ModelWorkspaceSession(service);
 try{
  assert.equal(session.createType({modelId:'ot-accept-0001',name:'验收对象'}),true);
  const editor=session.snapshot.editor;
  assert.equal(editor.key.modelId,'ot-accept-0001');
  assert.equal(editor.key.version,DEFAULT_TYPE_VERSION);
  assert.equal(editor.saved,undefined);
  assert.equal(editor.definition.objectTypes.length,1);
  assert.equal(editor.definition.objectTypes[0].id,'ot-accept-0001');
  assert.equal(editor.definition.objectTypes[0].name,'验收对象');
  assert.deepEqual(editor.definition.objectTypes[0].properties,[]);
  assert.deepEqual(editor.definition.relationTypes,[]);
  const working=editor.model.working;
  assert.equal(working.objects.length,1);
  assert.equal(working.objects[0].id,'ot-accept-0001','the only object is the type itself, never object-*');
  assert.equal(working.objects[0].key,'ot_accept_0001','the machine key is normalized from the name');
  for(const partition of ['relations','actions','flows','bindings','rules','identityRules','valueRules','measures'])assert.deepEqual(working[partition],[],partition+' must start empty');
  assert.deepEqual(editor.model.semantics.items,[]);
  assert.deepEqual(editor.model.releases,[]);
  assert.equal(isTypeModel(editor.model,'ot-accept-0001'),true);
  assert.equal(typeKey('Supplier Key','验收对象','ot-accept-0001'),'supplier_key','an explicit key wins and is normalized');
  assert.equal(typeKey(undefined,'验收对象','ot-accept-0001'),'ot_accept_0001','a non-ASCII name falls back to the model id');
 }finally{session.dispose();}
});

test('creating an ontology rejects identifiers that would not survive a URL and an empty name',async()=>{
 const {service}=await makeService(),session=new ModelWorkspaceSession(service);
 try{
  for(const modelId of ['','   ','ot accept','本体标识','a%b','a\\b','a/b','.','..','x'.repeat(129)]){
   assert.equal(session.createType({modelId,name:'验收对象'}),false,JSON.stringify(modelId));
   assert.equal(session.snapshot.editor,undefined);
   assert.equal(session.snapshot.error,INVALID_TYPE_IDENTIFIER);
   assert.equal(typeIdentifier(modelId),undefined);
  }
  assert.equal(session.createType({modelId:'ot-accept-0001',name:'   '}),false);
  assert.equal(session.snapshot.error,TYPE_NAME_REQUIRED);
  assert.equal(session.createType({modelId:'ot-accept-0001',name:'x'.repeat(121)}),false);
  assert.equal(session.snapshot.error,TYPE_NAME_TOO_LONG);
  assert.equal(session.snapshot.editor,undefined,'a rejected input never opens a draft');
 }finally{session.dispose();}
});

test('saving a newly created ontology sends exactly one object type whose id is the model id',async()=>{
 const {service,commands}=await makeService(),session=new ModelWorkspaceSession(service);
 try{
  session.createType({modelId:'ot-accept-0001',name:'验收对象'});
  assert.equal(await session.save(),true);
  assert.equal(commands.length,1);
  const {payload,kind,expectedRevision}=commands[0];
  assert.equal(kind,'saveModel');
  assert.equal(expectedRevision,0);
  assert.equal(payload.modelId,'ot-accept-0001');
  assert.equal(payload.version,'1.0');
  assert.equal(payload.objectTypes.length,1);
  assert.equal(payload.objectTypes[0].id,'ot-accept-0001','the saved typed core is a type model');
  assert.equal(payload.sections.source.working.objects[0].id,'ot-accept-0001');
  assert.equal(session.snapshot.editor.saved.revision,1);
  assert.equal(session.dirty,false);
  assert.equal(session.snapshot.pending,undefined);
 }finally{session.dispose();}
});

test('a draft with more than one object type cannot be saved as one ontology',async()=>{
 const {service,commands}=await makeService(),session=new ModelWorkspaceSession(service);
 try{
  session.createType({modelId:'ot-accept-0001',name:'验收对象'});
  session.editModel(model=>({...model,working:{...model.working,objects:[...model.working.objects,{id:'object-extra',name:'多余对象',key:'extra',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}]}}));
  assert.equal(await session.save(),false);
  assert.equal(commands.length,0,'nothing is dispatched while the shape is refused');
  assert.equal(session.snapshot.error,TYPE_MODEL_MULTIPLE_OBJECTS);
  assert.match(session.snapshot.error,/本体就是一个对象类型/);
  assert.equal(session.snapshot.pending,undefined);
  assert.equal(session.snapshot.editor.model.working.objects.length,2,'the input stays editable so the extra object can be removed');
  session.editModel(model=>({...model,working:{...model.working,objects:model.working.objects.filter(object=>object.id==='ot-accept-0001')}}));
  assert.equal(await session.save(),true);
  assert.equal(commands.length,1);
 }finally{session.dispose();}
});

test('a legacy object-* draft is rewritten onto the type identity together with its references',async()=>{
 const {service,commands}=await makeService(),session=new ModelWorkspaceSession(service);
 try{
  session.create(); // legacy path: empty draft whose model id is only collected later
  session.setKey({modelId:'ot-legacy-0001',version:'1.0'});
  session.editModel(model=>({...model,working:{...model.working,
   objects:[{id:'object-7c1f',name:'遗留对象',key:'legacy',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}],
   relations:[{id:'relation-1',name:'自关联',from:'object-7c1f',to:'object-7c1f',cardinality:'1:1',direction:'forward',condition:'',description:''}],
   bindings:[{id:'binding-1',name:'绑定',objectId:'object-7c1f',sourceId:'source',sourceEntity:'entity',mappings:[]}],
   actions:[{id:'action-1',name:'动作',objectId:'object-7c1f'}],
  }}));
  assert.equal(await session.save(),true);
  const payload=commands[0].payload;
  assert.equal(payload.modelId,'ot-legacy-0001');
  assert.equal(payload.objectTypes.length,1);
  assert.equal(payload.objectTypes[0].id,'ot-legacy-0001');
  assert.deepEqual(payload.relationTypes[0].roles.map(role=>role.objectTypeIds[0]),['ot-legacy-0001','ot-legacy-0001'],'relation endpoints follow the object');
  const source=payload.sections.source.working;
  assert.equal(source.objects[0].id,'ot-legacy-0001');
  assert.equal(source.bindings[0].objectId,'ot-legacy-0001','binding owner follows the object');
  assert.equal(source.actions[0].objectId,'ot-legacy-0001','action owner follows the object');
  assert.equal(session.snapshot.editor.model.working.objects[0].id,'ot-legacy-0001','the live editor adopts the repaired identity');
 }finally{session.dispose();}
});

test('a saved multi-object model stays readable and is never silently rewritten',async()=>{
 const saved={modelId:'ot-library',version:'9',objectTypes:[{id:'产品',properties:[]},{id:'订单',properties:[]}],relationTypes:[]};
 const {service,commands}=await makeService({initial:saved,revision:4});
 const session=new ModelWorkspaceSession(service);
 try{
  await session.open({modelId:'ot-library',version:'9'});
  assert.equal(session.snapshot.editor.definition.objectTypes.length,2);
  assert.deepEqual(session.snapshot.editor.definition.objectTypes.map(type=>type.id),['产品','订单'],'historical models read unchanged');
  assert.equal(await session.save(),true);
  assert.equal(commands.length,1);
  assert.deepEqual(commands[0].payload.objectTypes.map(type=>type.id),['产品','订单']);
 }finally{session.dispose();}
});

test('the landing creates an ontology through an accessible dialog, not a blank draft',async()=>{
 const {service}=await makeService(),session=new ModelWorkspaceSession(service);
 const view=driver.mount(driver.OntologyModelWorkspace,{service,session});
 try{
  await view.waitFor(tree=>Boolean(dataButton(tree,'新建 / 编辑本体')),{label:'ontology landing action'});
  assert.equal(findDataElement(view.tree,element=>element.props.name==='type-model-id'),null,'no dialog before the action is taken');
  assert.equal(session.snapshot.editor,undefined);
  dataButton(view.tree,'新建 / 编辑本体').props.onClick();
  await view.flush();
  const dialog=findDataElement(view.tree,element=>element.props.title==='新建本体');
  assert.ok(dialog,'the landing opens a create dialog');
  const text=dataText(view.tree);
  assert.match(text,/新建本体（对象类型）/);
  assert.match(text,/本体标识（对象类型标识）/);
  assert.match(text,/本体名称/);
  assert.match(text,/不能包含空格、控制字符、% 或路径符号/);
  const idInput=()=>findDataElement(view.tree,element=>element.props.name==='type-model-id');
  const nameInput=()=>findDataElement(view.tree,element=>element.props.name==='type-model-name');
  nameInput().props.onChange({target:{value:'验收对象'}});
  idInput().props.onChange({target:{value:'ot accept'}});
  await view.flush();
  dataButton(view.tree,'确认创建').props.onClick();
  await view.flush();
  assert.match(dataText(view.tree),/本体标识须为 1–128 个 ASCII 字符/,'an invalid identity is explained in the dialog');
  assert.equal(session.snapshot.editor,undefined,'an invalid identity does not open a draft');
  idInput().props.onChange({target:{value:'ot-accept-0001'}});
  await view.flush();
  dataButton(view.tree,'确认创建').props.onClick();
  await view.waitFor(()=>session.snapshot.editor?.key.modelId==='ot-accept-0001',{label:'type draft opened'});
  assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'ot-accept-0001');
  assert.ok(findDataElement(view.tree,element=>element.type===driver.OntologyWorkbenchEditor),'the new type opens in the workbench');
  assert.equal(findDataElement(view.tree,element=>element.props.name==='type-model-id'),null,'the dialog closes after creation');
 }finally{view.unmount();session.dispose();}
});

test('the new type draft guides the author, saves cleanly, and locks the second-object entry',async()=>{
 const {service}=await makeService(),session=new ModelWorkspaceSession(service);
 session.createType({modelId:'ot-accept-0001',name:'验收对象'});
 const view=driver.mount(driver.OntologyWorkbenchEditor,{service,session,identityKey:'account-a'});
 try{
  await waitWorkbench(view);
  const guide=()=>findDataElement(view.tree,element=>element.props['data-testid']==='new-type-guide');
  assert.ok(guide(),'a new type draft is explained at the top of the editor');
  assert.match(dataText(view.tree),/已创建对象类型草稿/);
  assert.match(dataText(view.tree),/请添加属性后保存并发布/);
  const page=findDataElement(view.tree,element=>element.type===driver.ObjectDirectoryPage);
  assert.equal(page.props.typeLocked,true);
  page.props.onBeginObject();
  await view.flush();
  assert.match(dataText(view.tree),/本体只包含一个对象类型；请编辑当前对象类型。/,'the blocked entry explains itself');
  dataButton(view.tree,'保存草稿').props.onClick();
  await view.waitFor(()=>session.snapshot.editor?.saved?.revision===1,{label:'first draft saved'});
  assert.equal(session.snapshot.error,undefined,'the first save needs no extra step and raises no generic error');
  assert.equal(guide(),null,'the guide disappears once the draft is saved');
  assert.match(dataText(view.tree),/草稿 · 已保存/);
 }finally{view.unmount();session.dispose();}
});

test('the type model disables its object creation entry with an explanation',()=>{
 const model={working:{objects:[{id:'ot-accept-0001',name:'验收对象',key:'accept',parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
 const props={model,revision:1,selectedId:'ot-accept-0001',tab:'overview',query:'',readonly:false,busy:false,draftCount:0,
  onSelect(){},onTab(){},onQuery(){},onCreate(){},onOpenInbox(){},onBeginObject(){},onBeginProperty(){},onRequestDelete(){},onCreateRecord(){},onEditRecord(){},onDeleteRecord(){}};
 const locked=driver.mount(driver.ObjectDirectoryPage,{...props,typeLocked:true});
 try{
  const create=findDataElement(locked.tree,element=>element.type==='button'&&dataText(element)==='+ 创建');
  assert.ok(create,'the object creation entry is still rendered');
  assert.equal(create.props.disabled,true,'a type model cannot author a second object');
  assert.equal(create.props.title,TYPE_MODEL_SINGLE_OBJECT);
  const child=findDataElement(locked.tree,element=>element.type==='button'&&dataText(element)==='创建子对象');
  assert.equal(child.props.disabled,true);
  assert.equal(child.props.title,TYPE_MODEL_SINGLE_OBJECT);
 }finally{locked.unmount();}
 const open=driver.mount(driver.ObjectDirectoryPage,props);
 try{
  const create=findDataElement(open.tree,element=>element.type==='button'&&dataText(element)==='+ 创建');
  assert.equal(Boolean(create.props.disabled),false,'a non-type model keeps its creation entry');
 }finally{open.unmount();}
});

test('the version page names the object type identity and version without library-batch wording',async()=>{
 const {service}=await makeService(),session=new ModelWorkspaceSession(service);
 session.create();
 const view=driver.mount(driver.ReleasesPage,{session,directory:undefined,directoryBusy:false,check:undefined,busy:false,identityLocked:false,
  history:'',onHistory(){},onReadHistory(){},copyVersion:'',onCopyVersionChange(){},onCopyVersion(){},
  onOpenDirectory(){},onPageDirectory(){},onRefreshDirectory(){}});
 try{
  const text=dataText(view.tree);
  assert.match(text,/本体标识（对象类型标识）/);
  assert.match(text,/版本标识/);
  assert.doesNotMatch(text,/批次标识|发布批次|整库快照|本体库标识/);
  const version=findDataElement(view.tree,element=>element.props.name==='model-version');
  assert.equal(version.props.placeholder,'例如：1.0');
 }finally{view.unmount();session.dispose();}
});

test('a fixed ontology identity is page context, not a field to retype',async()=>{
 const {service}=await makeService(),session=new ModelWorkspaceSession(service);
 session.createType({modelId:'ot-accept-0001',name:'验收对象'});
 const view=driver.mount(driver.ReleasesPage,{session,directory:undefined,directoryBusy:false,check:undefined,busy:false,identityLocked:true,
  history:'',onHistory(){},onReadHistory(){},copyVersion:'',onCopyVersionChange(){},onCopyVersion(){},
  onOpenDirectory(){},onPageDirectory(){},onRefreshDirectory(){}});
 try{
  assert.equal(findDataElement(view.tree,element=>element.props.name==='model-id'),null);
  assert.equal(findDataElement(view.tree,element=>element.props.name==='model-version'),null);
  assert.doesNotMatch(dataText(view.tree),/批次标识|发布批次|整库快照/);
 }finally{view.unmount();session.dispose();}
});

test('ontology kernel source carries no library-batch wording',async()=>{
 const root=fileURLToPath(new URL('../src/features/ontology/kernel',import.meta.url));
 const walk=async directory=>{
  const files=[];
  for(const entry of await readdir(directory,{withFileTypes:true})){
   const path=join(directory,entry.name);
   if(entry.isDirectory())files.push(...await walk(path));
   else if(['.ts','.tsx'].includes(extname(entry.name)))files.push(path);
  }
  return files;
 };
 const offenders=[];
 for(const file of await walk(root)){
  const text=await readFile(file,'utf8');
  for(const banned of ['批次标识','发布批次','整库快照','本体库标识','复制到新批次']){
   if(text.includes(banned))offenders.push(`${file.slice(root.length)} · ${banned}`);
  }
 }
 assert.deepEqual(offenders,[],`ADR 0024 removes the library-batch layer: ${offenders.join(', ')}`);
});
