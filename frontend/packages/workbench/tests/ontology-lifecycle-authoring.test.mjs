import test from 'node:test';
import assert from 'node:assert/strict';
import {modelComponentDriver,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {projectWorkbenchModel} from '../src/services/ontology-workbench-projection.ts';
import {normalizeOntologyModel} from '../src/services/modeling-helpers.ts';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';

/**
 * Lifecycle authoring regression tests (defects found by the read-only lifecycle audit).
 *
 * P0-1: opening a listed draft from the catalog must be editable and save with the read draft
 *       revision, while opening a historical version from the version history stays pinned/read-only.
 * P0-2: createVersion/copyVersion must keep an `ontology-*` container's identity for multi-object
 *       containers, must not rewrite a single object's id to the container modelId, and must keep
 *       the canonical-type adoption behaviour for non-container type models.
 */
const driver=modelComponentDriver();
const STAMP='2026-12-22T00:00:00.000Z';
const collect=(tree,predicate,out=[])=>{
 if(Array.isArray(tree)){for(const item of tree)collect(item,predicate,out);return out;}
 if(!tree||typeof tree!=='object'||!tree.props)return out;
 if(predicate(tree))out.push(tree);
 collect(tree.props.children,predicate,out);collect(tree.props.footer,predicate,out);
 return out;
};
const pageDir=(all,query={})=>{
 const page=query.page??1,pageSize=query.pageSize??20,start=(page-1)*pageSize,items=all.slice(start,start+pageSize);
 return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page,pageSize,total:all.length,totalPages:Math.max(1,Math.ceil(all.length/pageSize))}};
};
const workingModel=(modelId,{name='设备运维本体',objectNames=['设备','工单'],objectIds}={})=>normalizeOntologyModel({
 schemaVersion:2,
 working:{
  objects:objectNames.map((objectName,index)=>({id:objectIds?.[index]??`obj-${index+1}`,name:objectName,key:`object_${index+1}`,parentId:'',description:'',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],properties:[]})),
  relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[],
 },
 semantics:{items:[]},releases:[],
 meta:{name,domain:'设备运维',description:'生命周期审计回归'},
});
const makeRecord=async(working,{modelId,version},revision,status)=>{
 const definition=projectWorkbenchModel(working,{modelId,version},{revision,updatedAt:STAMP});
 return {definition,digest:await canonicalModelDigest(definition),revision,status};
};
const makeService=({items=[],records={}}={})=>{
 const store=new Map(Object.entries(records)),sent=[],reads=[];
 const service={
  models:async(query={})=>pageDir(items.filter(item=>!query.modelId||item.modelId===query.modelId),query),
  model:async(modelId,version,revision)=>{
   reads.push({modelId,version,revision});
   const record=store.get(`${modelId}@${version}`);
   if(!record)return null;
   if(revision!==undefined&&record.revision!==revision)return null;
   return structuredClone(record);
  },
  command:async(command)=>{
   sent.push(structuredClone(command));
   if(command.kind!=='saveModel')throw Error('unexpected command '+command.kind);
   const definition=structuredClone(command.payload),revision=command.expectedRevision+1;
   const record={definition,revision,status:'draft',digest:await canonicalModelDigest(definition)};
   store.set(`${definition.modelId}@${definition.version}`,record);
   return {state:'committed',operationId:command.operationId,receipt:{kind:'saveModel',entityId:definition.modelId,revision}};
  },
 };
 return {service,sent,reads,store};
};
const firstData=(view,name)=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
const tabButton=(view,name)=>collect(view.tree,element=>element.props?.['data-ols-tab']===name)[0];
const openObjectTab=async view=>{
 await view.waitFor(()=>!!firstData(view,'workspace')&&!!tabButton(view,'objects'),{label:'workspace editor opened'});
 const objectsTab=tabButton(view,'objects');
 assert.ok(objectsTab,'workspace exposes the objects tab');
 objectsTab.props.onClick();
 view.render();
 const input=findDataElement(view.tree,element=>element.type==='input'&&element.props?.['aria-label']==='对象类型名称');
 assert.ok(input,'objects tab edits the selected object type name');
 return input;
};
const mountStudio=service=>driver.mount(driver.OntologyLifecycleStudio,{service,identityKey:'account-a'});
const directoryItems=async entries=>Promise.all(entries.map(async entry=>({modelId:entry.record.definition.modelId,version:entry.record.definition.version,digest:entry.record.digest,revision:entry.record.revision,status:entry.record.status,active:entry.active===true,objectTypeName:entry.objectTypeName??'设备运维'})));

test('P0-1 catalog draft of a published ontology opens editable and saves with the read draft revision',async t=>{
 const modelId='ontology-equipment-ops';
 const published=await makeRecord(workingModel(modelId,{objectNames:['设备','工单']}),{modelId,version:'1.0'},1,'published');
 const draft=await makeRecord(workingModel(modelId,{objectNames:['设备（草稿）','工单']}),{modelId,version:'1.1'},3,'draft');
 const items=await directoryItems([{record:published,active:true},{record:draft}]);
 const {service,sent}=makeService({items,records:{[`${modelId}@1.0`]:published,[`${modelId}@1.1`]:draft}});
 const view=mountStudio(service);
 try{
  await view.waitFor(()=>!!firstData(view,'ontology-chip'),{label:'catalog rendered'});
  firstData(view,'ontology-chip').props.onClick();
  const input=await openObjectTab(view);
  assert.equal(input.props.value,'设备（草稿）');
  assert.equal(input.props.disabled,false,'a listed draft must be editable, not pinned-readonly');
  input.props.onChange({target:{value:'设备（草稿·已改）'}});
  view.render();
  const save=firstData(view,'save');
  assert.ok(save,'workspace exposes save');
  assert.equal(save.props.disabled,false,'an edited draft must be savable');
  save.props.onClick();
  await view.waitFor(()=>sent.length===1&&firstData(view,'notice')&&dataText(firstData(view,'notice')).includes('修订 4'),{label:'draft saved and revision read back'});
  const command=sent[0];
  assert.equal(command.kind,'saveModel');
  assert.equal(command.expectedRevision,3,'save must expect the draft revision that was read');
  assert.equal(command.payload.modelId,modelId);
  assert.equal(command.payload.version,'1.1');
  assert.equal(command.payload.objectTypes[0].name,'设备（草稿·已改）');
  assert.equal(command.payload.sections.source.working.objects[0].name,'设备（草稿·已改）');
  assert.equal(firstData(view,'save').props.disabled,true,'saved draft is clean again');
 }finally{view.unmount();}
});

test('P0-1 draft-only ontology row opens editable and saves against its own revision',async t=>{
 const modelId='ontology-draft-only';
 const draft=await makeRecord(workingModel(modelId,{objectNames:['草稿对象','第二对象']}),{modelId,version:'1.1'},3,'draft');
 const items=await directoryItems([{record:draft}]);
 const {service,sent}=makeService({items,records:{[`${modelId}@1.1`]:draft}});
 const view=mountStudio(service);
 try{
  await view.waitFor(()=>!!firstData(view,'ontology-chip'),{label:'catalog rendered'});
  firstData(view,'ontology-chip').props.onClick();
  const input=await openObjectTab(view);
  assert.equal(input.props.disabled,false,'a draft-only listed row must be editable');
  input.props.onChange({target:{value:'草稿对象·已改'}});
  view.render();
  const save=firstData(view,'save');
  assert.equal(save.props.disabled,false);
  save.props.onClick();
  await view.waitFor(()=>sent.length===1&&firstData(view,'notice')&&dataText(firstData(view,'notice')).includes('修订 4'),{label:'draft-only saved and read back'});
  assert.equal(sent[0].expectedRevision,3);
  assert.equal(sent[0].payload.version,'1.1');
  assert.equal(sent[0].payload.objectTypes[0].name,'草稿对象·已改');
 }finally{view.unmount();}
});

test('P0-1 viewing a historical version from the version history stays pinned and read-only',async t=>{
 const modelId='ontology-history-view';
 const older=await makeRecord(workingModel(modelId,{name:'旧草稿',objectNames:['旧对象','第二对象']}),{modelId,version:'1.0'},1,'draft');
 const current=await makeRecord(workingModel(modelId,{name:'当前草稿',objectNames:['当前对象','第二对象']}),{modelId,version:'1.1'},3,'draft');
 const items=await directoryItems([{record:current},{record:older}]);
 const {service,reads}=makeService({items,records:{[`${modelId}@1.0`]:older,[`${modelId}@1.1`]:current}});
 const view=mountStudio(service);
 try{
  await view.waitFor(()=>!!firstData(view,'ontology-chip'),{label:'catalog rendered'});
  firstData(view,'ontology-chip').props.onClick();
  const currentInput=await openObjectTab(view);
  assert.equal(currentInput.props.value,'当前对象');
  assert.equal(currentInput.props.disabled,false,'current draft opens editable');
  const versionsTab=tabButton(view,'versions');
  assert.ok(versionsTab,'workspace exposes the versions tab');
  versionsTab.props.onClick();
  view.render();
  await view.waitFor(()=>collect(view.tree,element=>element.type==='button'&&dataText(element)==='查看此版本').length===1,{label:'version history loaded'});
  const viewOlder=collect(view.tree,element=>element.type==='button'&&dataText(element)==='查看此版本')[0];
  viewOlder.props.onClick();
  await view.waitFor(()=>reads.some(read=>read.version==='1.0'&&read.revision===1)&&!!tabButton(view,'objects'),{label:'historical version read pinned at its listed revision'});
  const objectsTab=tabButton(view,'objects');
  assert.ok(objectsTab);
  objectsTab.props.onClick();
  view.render();
  const historicalInput=findDataElement(view.tree,element=>element.type==='input'&&element.props?.['aria-label']==='对象类型名称');
  assert.ok(historicalInput,'historical version shows its own object type');
  assert.equal(historicalInput.props.value,'旧对象');
  assert.equal(historicalInput.props.disabled,true,'a pinned historical version must stay read-only');
  assert.equal(firstData(view,'validate').props.disabled,true,'historical view cannot be validated for publishing');
  assert.equal(reads.some(read=>read.version==='1.0'&&read.revision===undefined),false,'historical view must not read the unpinned version');
 }finally{view.unmount();}
});

test('P0-2 createVersion on a multi-object ontology container keeps container identity and saves',async t=>{
 const modelId='ontology-equipment-ops';
 const working=workingModel(modelId,{objectNames:['设备','工单']});
 const published=await makeRecord(working,{modelId,version:'1.0'},1,'published');
 const {service,sent}=makeService({records:{[`${modelId}@1.0`]:published}});
 const session=new ModelWorkspaceSession(service);
 t.after(()=>session.dispose());
 assert.equal(await session.createVersion({modelId,version:'1.0'},'2.0'),true);
 assert.deepEqual(session.snapshot.editor?.key,{modelId,version:'2.0'});
 assert.equal(session.snapshot.editor?.historical,false);
 session.editModel(model=>{model.working.objects[1].name='工单（v2）';return model;});
 assert.equal(session.dirty,true);
 assert.equal(await session.save(),true,'multi-object container version must save');
 assert.equal(sent.length,1);
 const command=sent[0];
 assert.equal(command.kind,'saveModel');
 assert.equal(command.expectedRevision,0);
 assert.equal(command.payload.modelId,modelId);
 assert.equal(command.payload.version,'2.0');
 assert.deepEqual(command.payload.objectTypes.map(object=>object.id),['obj-1','obj-2']);
 assert.deepEqual(command.payload.sections.source.working.objects.map(object=>object.id),['obj-1','obj-2']);
 assert.equal(command.payload.sections.source.working.objects[1].name,'工单（v2）');
 assert.equal(session.snapshot.editor?.saved?.revision,1);
 assert.equal(session.snapshot.editor?.saved?.status,'draft');
 assert.equal(session.dirty,false);
 });

test('P0-2 createVersion on a single-object ontology container does not rewrite the object type id',async t=>{
 const modelId='ontology-single';
 const working=workingModel(modelId,{objectNames:['设备'],objectIds:['obj-original']});
 const published=await makeRecord(working,{modelId,version:'1.0'},1,'published');
 const {service,sent}=makeService({records:{[`${modelId}@1.0`]:published}});
 const session=new ModelWorkspaceSession(service);
 t.after(()=>session.dispose());
 assert.equal(await session.createVersion({modelId,version:'1.0'},'2.0'),true);
 assert.equal(session.snapshot.editor?.model.working.objects[0].id,'obj-original');
 session.editModel(model=>{model.working.objects[0].name='设备（v2）';return model;});
 assert.equal(await session.save(),true);
 assert.equal(sent.length,1);
 assert.equal(sent[0].payload.objectTypes[0].id,'obj-original','container object id must not be rewritten to the model id');
 assert.equal(sent[0].payload.objectTypes[0].name,'设备（v2）');
 assert.equal(sent[0].payload.sections.source.working.objects[0].id,'obj-original');
 assert.equal(session.snapshot.editor?.model.working.objects[0].id,'obj-original');
 assert.equal(session.snapshot.editor?.key.modelId,modelId);
 assert.equal(session.snapshot.editor?.saved?.status,'draft');
 });

test('P0-2 copyVersion on an opened multi-object ontology container saves both object types',async t=>{
 const modelId='ontology-equipment-ops';
 const working=workingModel(modelId,{objectNames:['设备','备件']});
 const published=await makeRecord(working,{modelId,version:'1.0'},1,'published');
 const {service,sent}=makeService({records:{[`${modelId}@1.0`]:published}});
 const session=new ModelWorkspaceSession(service);
 t.after(()=>session.dispose());
 await session.open({modelId,version:'1.0'});
 assert.equal(session.readonly,true,'published active version opens read-only');
 assert.equal(session.dirty,false);
 session.copyVersion('2.0');
 assert.deepEqual(session.snapshot.editor?.key,{modelId,version:'2.0'});
 assert.equal(session.snapshot.editor?.historical,false);
 assert.equal(session.readonly,false);
 session.editModel(model=>{model.working.objects[0].name='设备（副本）';return model;});
 assert.equal(await session.save(),true,'copied multi-object container version must save');
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0].payload.objectTypes.map(object=>object.id),['obj-1','obj-2']);
 assert.equal(sent[0].payload.objectTypes[0].name,'设备（副本）');
 assert.equal(sent[0].expectedRevision,0);
 });

test('P0-2 non-container type model keeps the existing single-object identity adoption on save',async t=>{
 const modelId='equipment-type';
 const working=workingModel(modelId,{objectNames:['设备类型'],objectIds:['object-legacy']});
 const published=await makeRecord(working,{modelId,version:'1.0'},1,'published');
 const {service,sent}=makeService({records:{[`${modelId}@1.0`]:published}});
 const session=new ModelWorkspaceSession(service);
 t.after(()=>session.dispose());
 assert.equal(await session.createVersion({modelId,version:'1.0'},'2.0'),true);
 assert.equal(session.snapshot.editor?.model.working.objects[0].id,'object-legacy');
 assert.equal(await session.save(),true);
 assert.equal(sent.length,1);
 assert.equal(sent[0].payload.objectTypes[0].id,modelId,'canonical type adoption still rewrites the single object id');
 assert.equal(sent[0].payload.objectTypes.length,1);
 });

test('kernel versions that already carry a v prefix render with a single v in catalog, tree and workspace',async t=>{
 const modelId='ontology-equipment-ops';
 const published=await makeRecord(workingModel(modelId,{objectNames:['设备','工单']}),{modelId,version:'v1.0'},1,'published');
 const items=await directoryItems([{record:published,active:true}]);
 const {service}=makeService({items,records:{[`${modelId}@v1.0`]:published}});
 const view=mountStudio(service);
 try{
  await view.waitFor(()=>!!firstData(view,'ontology-chip'),{label:'catalog rendered'});
  const catalogText=dataText(firstData(view,'studio'));
  assert.match(catalogText,/v1\.0/);
  assert.doesNotMatch(catalogText,/vv1\.0/,'catalog and tree must not double the v prefix');
  firstData(view,'ontology-chip').props.onClick();
  await view.waitFor(()=>!!firstData(view,'workspace')&&dataText(firstData(view,'studio')).includes('版本 v1.0'),{label:'workspace definition loaded'});
  const workspaceText=dataText(firstData(view,'studio'));
  assert.match(workspaceText,/版本 v1\.0/);
  assert.doesNotMatch(workspaceText,/vv1\.0/,'workspace hero and tree must not double the v prefix');
 }finally{view.unmount();}
});
