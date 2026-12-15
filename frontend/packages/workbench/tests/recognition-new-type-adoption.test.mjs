import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {NEW_TYPE_DESTINATION,adoptionError,autoDraftEntriesForModel,nextVersion,publishVersion,selectLiveAutoDraft} from '../src/features/ontology/recognition/adoption-target.ts';

const driver=modelComponentDriver();
const allElements=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>allElements(item,predicate));
 if(!React.isValidElement(tree))return [];
 return [...(predicate(tree)?[tree]:[]),...allElements(tree.props.children,predicate),...allElements(tree.props.footer,predicate)];
};
const checkboxes=tree=>allElements(tree,element=>element.type==='input'&&element.props.type==='checkbox');
const targetSelect=tree=>findDataElement(tree,element=>element.type==='select'&&element.props.name==='recognition-target-type');
const buttonWith=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).includes(label));
const chooseDestination=(view,value)=>{const select=targetSelect(view.tree);assert.ok(select,'destination selector exists');select.props.onChange({target:{value}});view.render();};
const toggle=(view,index,checked)=>{const box=checkboxes(view.tree)[index];assert.ok(box,'candidate checkbox '+index);box.props.onChange({target:{checked}});view.render();};

const objectCandidate=(id,definitionId,name)=>({id,kind:'object',definition:{id:definitionId,name,key:definitionId,description:'',parentId:'',identifier:'',lifecycle:['active'],semanticRefs:[],properties:[]},evidence:[],rationale:'识别理由',questions:[]});
const relationCandidate={id:'candidate-relation',kind:'relation',definition:{id:'equipment-product',name:'设备产出产品',key:'equipment_product',from:'equipment',to:'product',cardinality:'1:n'},evidence:[],rationale:'关系候选',questions:[]};
const semanticCandidate={id:'candidate-semantic',kind:'semantic',definition:{id:'equipment-status',name:'设备状态口径',key:'equipment_status',kind:'enum',definition:'设备状态口径',scope:'设备'},evidence:[],rationale:'语义候选',questions:[]};
const baseTask={
 id:'task-one',revision:3,entry:'upload',createdAt:'2026-11-05T10:00:00Z',updatedAt:'2026-11-05T10:05:00Z',status:'ready',targetModelRevision:2,
 files:[],selections:[],runs:[],questions:[],
 candidates:[
  objectCandidate('candidate-object','equipment','设备'),
  objectCandidate('candidate-object-two','supplier','供应商'),
  relationCandidate,
  semanticCandidate,
 ],
};
const serviceFor=task=>{const calls=[];const service={calls,legacyAdopt:0,list:async()=>[task],get:async id=>{calls.push(['get',id]);return {...task,id};},adopt:async()=>{service.legacyAdopt++;throw Error('legacy adopt must not be called');}};return service;};
const mountPanel=(service,kernel,identityKey='test-account')=>driver.mount(driver.RecognitionToolPanel,{service,kernel,taskId:'task-one',identityKey,onClose(){}});
const waitReady=view=>view.waitFor(tree=>/候选定义/.test(dataText(tree))&&targetSelect(tree)&&targetSelect(tree).props.disabled===false&&checkboxes(tree).length===4,{label:'recognition panel ready with destination selector and candidates'});

const makeDefinition=(modelId,version,name)=>({modelId,version,objectTypes:[{id:modelId,properties:[],name,key:modelId,parentId:'',description:''}],relationTypes:[],sections:{source:{schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]}}});
/**
 * Memory kernel for the adoption→publish→promote loop. It records every command, keeps the auto-*
 * drafts (promoted history and live head alike) and the user version as separate records, creates a
 * fresh live auto-* draft when no live head remains, and can fail the post-publish mark with a CAS
 * conflict or make an auto-* draft unreadable so those paths stay testable without a real kernel.
 */
function memoryKernel({initialTypes=[],initialDrafts=[],markResponse='committed',autoDraftRevision=3,createLiveDraftOnAdopt=true,unreadableDraftVersions=[],losePublishResponseOnce=false,publishAddsBaseline=false}={}){
 const records=new Map(),calls=[];
 let markMode=markResponse,nextAutoNumber=autoDraftRevision,round=0,losePublishOnce=losePublishResponseOnce;
 const clone=value=>structuredClone(value);
 const put=record=>records.set(`${record.definition.modelId}@${record.definition.version}`,record);
 const isPromoted=definition=>{const marker=definition?.sections?.internalDraft;return Boolean(marker&&typeof marker==='object'&&!Array.isArray(marker)&&marker.status==='promoted');};
 const draftDefinition=(modelId,version,name,description)=>{const definition=makeDefinition(modelId,version,name);definition.sections.source.working.objects=[{id:modelId,name,key:modelId,description,properties:[]}];return definition;};
 for(const type of initialTypes)put({definition:makeDefinition(type.modelId,type.version,type.name),revision:type.revision,status:'published',digest:'a'.repeat(64),active:true});
 for(const draft of initialDrafts){
  const source=initialTypes.find(type=>type.modelId===draft.modelId);
  const name=draft.name??source?.name??(draft.modelId==='equipment'?'设备':draft.modelId);
  const definition=draftDefinition(draft.modelId,draft.version,name,draft.content??`${draft.version} 内容`);
  if(draft.promoted)definition.sections.internalDraft={status:'promoted',promotedVersion:draft.promotedVersion??'1.0',promotedAt:'2026-11-01T00:00:00.000Z'};
  put({definition,revision:draft.revision,status:'draft',digest:'b'.repeat(64),active:false});
 }
 const kernel={
  calls,
  setMarkResponse(value){markMode=value;},
  record(modelId,version){return records.get(`${modelId}@${version}`);},
  models:async query=>{
   const items=[...records.values()].map(record=>({modelId:record.definition.modelId,version:record.definition.version,digest:record.digest,revision:record.revision,status:record.status,active:record.status==='published'&&record.active===true,objectTypeId:record.definition.modelId,objectTypeName:record.definition.objectTypes?.[0]?.name}));
   return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:query.page??1,pageSize:query.pageSize??50,total:items.length,totalPages:1}};
  },
  model:async(modelId,version)=>{
   if(unreadableDraftVersions.includes(version))throw Error('草稿读取失败');
   const record=records.get(`${modelId}@${version}`);
   return record?clone({definition:record.definition,revision:record.revision,status:record.status,digest:record.digest}):null;
  },
  checkModel:async()=>{throw Error('unused');},
  operation:async()=>null,
  command:async command=>{
   calls.push(clone(command));
   const base={operationId:command.operationId};
   if(command.kind==='adoptRecognitionCandidates'){
    const target=command.payload.modelId;
    const live=[...records.values()].find(record=>record.definition.modelId===target&&record.definition.version.startsWith('auto-')&&record.status==='draft'&&!isPromoted(record.definition));
    round+=1;
    if(live){
     live.revision+=1;
     live.definition=draftDefinition(target,live.definition.version,live.definition.objectTypes?.[0]?.name??target,`采纳轮次 ${round}`);
     live.definition.sections.adoptionRound=round;
    }else if(createLiveDraftOnAdopt){
     const published=[...records.values()].find(record=>record.definition.modelId===target&&record.status==='published');
     const name=published?.definition.objectTypes?.[0]?.name??(target==='equipment'?'设备':target);
     const version=`auto-${nextAutoNumber}`,revision=nextAutoNumber;nextAutoNumber+=1;
     const definition=draftDefinition(target,version,name,`采纳轮次 ${round}`);definition.sections.adoptionRound=round;
     put({definition,revision,status:'draft',digest:'b'.repeat(64),active:false});
    }
    return {...base,state:'committed',receipt:{kind:'adoptRecognitionCandidates',entityId:command.payload.taskId,revision:4}};
   }
   if(command.kind==='saveModel'){
    const payload=command.payload,key=`${payload.modelId}@${payload.version}`,record=records.get(key);
    if(payload.version.startsWith('auto-')){
     if(!record)return {...base,state:'rejected',code:'MODEL_NOT_FOUND'};
     if(markMode==='conflict')return {...base,state:'conflict',code:'REVISION_CONFLICT',actualRevision:record.revision+1};
     if(markMode==='rejected')return {...base,state:'rejected',code:'MODEL_WRITE_REJECTED'};
     if(command.expectedRevision!==record.revision)return {...base,state:'conflict',code:'REVISION_CONFLICT',actualRevision:record.revision};
     record.definition=clone(payload);record.revision+=1;record.digest='b'.repeat(64);
     return {...base,state:'committed',receipt:{kind:'saveModel',entityId:payload.modelId,revision:record.revision}};
    }
    if(record)return {...base,state:'conflict',code:'REVISION_CONFLICT',actualRevision:record.revision};
    if(command.expectedRevision!==0)return {...base,state:'conflict',code:'REVISION_CONFLICT'};
    const saved=clone(payload);
    if(publishAddsBaseline&&saved.sections){
     const activeType=[...records.values()].find(item=>item.definition.modelId===payload.modelId&&item.status==='published'&&item.active===true);
     if(activeType)saved.sections.publishBase={version:activeType.definition.version,revision:activeType.revision,digest:activeType.digest};
    }
    put({definition:saved,revision:1,status:'draft',digest:'c'.repeat(64),active:false});
    return {...base,state:'committed',receipt:{kind:'saveModel',entityId:payload.modelId,revision:1}};
   }
   if(command.kind==='publishModel'){
    const record=records.get(`${command.payload.modelId}@${command.payload.version}`);
    if(!record)return {...base,state:'rejected',code:'MODEL_NOT_FOUND'};
    if(command.expectedRevision!==record.revision)return {...base,state:'conflict',code:'REVISION_CONFLICT',actualRevision:record.revision};
    for(const other of records.values())if(other.definition.modelId===command.payload.modelId&&other.status==='published')other.active=false;
    record.status='published';record.active=true;record.revision+=1;record.digest='d'.repeat(64);
    if(losePublishOnce){losePublishOnce=false;return {...base,state:'unknown',operationId:command.operationId,reconciliationRequired:true};}
    return {...base,state:'committed',receipt:{kind:'publishModel',entityId:command.payload.modelId,revision:record.revision}};
   }
   throw Error('unexpected command '+command.kind);
  },
 };
 return kernel;
}

test('adoptionError explains the single-type contract and gives actionable identity-conflict guidance',()=>{
 const single=adoptionError('NEW_TYPE_REQUIRES_SINGLE_OBJECT');
 assert.match(single,/新建独立本体/);assert.match(single,/1 个/);assert.match(single,/关联已有对象/);
 const own=adoptionError('NEW_OBJECT_REQUIRES_OWN_TYPE');
 assert.match(own,/一个本体只对应一个对象类型/);assert.match(own,/新建为独立本体（来自单个对象候选）/);assert.match(own,/采纳并关联已有对象/);
 const invalid=adoptionError('INVALID_CANDIDATE');
 assert.match(invalid,/INVALID_CANDIDATE/);assert.match(invalid,/重复采纳/);assert.match(invalid,/标识/);
 assert.doesNotMatch(invalid,/目标对象、来源或属性映射不完整/,'the old vague message is replaced');
 assert.equal(adoptionError('UNKNOWN_CODE'),'');
});

test('a new type publishes its first user version 1.0 while existing types increment their current version',()=>{
 assert.equal(publishVersion({kind:'new-type',modelId:'equipment',name:'设备',baseVersion:'1.0'}),'1.0');
 assert.equal(publishVersion({kind:'existing-type',modelId:'ot-supply',name:'供应模型',baseVersion:'2.0',revision:7}),'2.1');
 assert.equal(nextVersion('22'),'22.1');
});

test('an existing-type destination blocks create-mode object candidates and guides to the two valid paths',async()=>{
 const kernel=memoryKernel({initialTypes:[{modelId:'ot-supply',version:'2.0',revision:7,name:'供应模型'}]});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,'ot-supply');await view.flush();
  toggle(view,0,true);await view.flush();
  const text=dataText(view.tree);
  assert.match(text,/已有对象类型不能追加新对象/);
  assert.match(text,/新建为独立本体（来自单个对象候选）/);
  assert.match(text,/采纳并关联已有对象/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,true,'the invalid create-object plan is blocked before sending');
  assert.equal(kernel.calls.length,0,'nothing is sent for the blocked existing-type create');
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false,'switching to the new-type destination makes the single object valid');
  assert.match(dataText(view.tree),/新建独立本体：只采纳 1 个/);
  assert.doesNotMatch(dataText(view.tree),/已有对象类型不能追加新对象/,'the stale destination issue clears with the destination change');
 }finally{view.unmount();}
});

test('the new-type destination accepts exactly one create-mode object and blocks multiple or non-object candidates',async()=>{
 const kernel=memoryKernel();
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,3,true);await view.flush();
  assert.match(dataText(view.tree),/新建独立本体只接受对象候选/);
  assert.match(dataText(view.tree),/语义口径/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,true);
  toggle(view,3,false);toggle(view,2,true);await view.flush();
  assert.match(dataText(view.tree),/新建独立本体只接受对象候选/);
  assert.match(dataText(view.tree),/关系/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,true);
  toggle(view,2,false);toggle(view,0,true);toggle(view,1,true);await view.flush();
  assert.match(dataText(view.tree),/新建独立本体只能采纳 1 个对象候选/);
  assert.match(dataText(view.tree),/当前勾选了 2 个候选/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（2）').props.disabled,true);
  assert.equal(findDataElement(view.tree,element=>element.type==='select'&&String(element.props['aria-label']).startsWith('采纳方式')),null,'no link-existing configuration is offered for a new independent type');
  assert.equal(kernel.calls.length,0,'invalid new-type selections never reach the kernel');
 }finally{view.unmount();}
});

test('adopting one object as a new type publishes its first user version 1.0, marks the consumed auto-* draft promoted, and keeps the success notice after clearing the adopted state',async()=>{
 const kernel=memoryKernel();
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  assert.equal(buttonWith(view.tree,'核对采纳变更（1）').props.disabled,false);
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  assert.match(dataText(view.tree),/新建独立本体 设备（标识 equipment）· 首个用户版本 1\.0 · 预期修订 0/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/已写入内核 draft/.test(dataText(tree))&&/发布为新对象类型“设备”的首个版本 1\.0/.test(dataText(tree)),{label:'new-type adoption draft notice'});
  const adopt=kernel.calls[0];
  assert.equal(adopt.kind,'adoptRecognitionCandidates');
  assert.equal(adopt.expectedRevision,0);
  assert.deepEqual(adopt.payload,{modelId:'equipment',taskId:'task-one',expectedModelRevision:0,candidates:[
   {candidateId:'candidate-object',decision:'adopt',mode:'create'},
   {candidateId:'candidate-object-two',decision:'skip'},
   {candidateId:'candidate-relation',decision:'skip'},
   {candidateId:'candidate-semantic',decision:'skip'},
  ]});
  assert.match(dataText(view.tree),/尚未发布/);
  assert.doesNotMatch(dataText(view.tree),/需在本体目录保存\/发布/,'the panel keeps the publish step');
  const publish=buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0');
  assert.ok(publish,'new-type publish action is labelled by destination');
  assert.equal(publish.props.disabled,false);
  publish.props.onClick();
  await view.waitFor(tree=>/已发布新对象类型“设备”（equipment）的首个用户版本 1\.0/.test(dataText(tree))&&/已标记为已提升/.test(dataText(tree)),{label:'new-type published and draft marked'});
  assert.equal(kernel.calls.length,4,'adopt, save 1.0, publish 1.0, mark draft');
  assert.deepEqual(kernel.calls.map(command=>command.kind),['adoptRecognitionCandidates','saveModel','publishModel','saveModel']);
  const save=kernel.calls[1],published=kernel.calls[2],mark=kernel.calls[3];
  assert.equal(save.expectedRevision,0);
  assert.equal(save.payload.modelId,'equipment');assert.equal(save.payload.version,'1.0');
  assert.deepEqual(save.payload.objectTypes.map(type=>type.id),['equipment'],'the new type model holds only its object type');
  assert.deepEqual(published.payload,{modelId:'equipment',version:'1.0'});
  assert.equal(published.expectedRevision,1);
  assert.equal(mark.kind,'saveModel');assert.equal(mark.expectedRevision,3,'the mark pins the initially read draft revision');
  assert.equal(mark.payload.modelId,'equipment');assert.equal(mark.payload.version,'auto-3');
  assert.deepEqual(mark.payload.objectTypes.map(type=>type.id),['equipment']);
  const marker=mark.payload.sections.internalDraft;
  assert.equal(marker.status,'promoted');assert.equal(marker.promotedVersion,'1.0');
  assert.ok(!Number.isNaN(Date.parse(marker.promotedAt)),'promotedAt is a timestamp');
  assert.ok(mark.payload.sections.source,'existing sections are preserved');
  assert.equal(buttonWith(view.tree,'发布为新对象类型'),null,'the publish block is cleared after publishing');
  assert.doesNotMatch(dataText(view.tree),/已写入内核 draft/,'the old draft notice is cleared after publish');
  assert.doesNotMatch(dataText(view.tree),/旧内部草稿未标记/);
  await view.waitFor(tree=>dataText(targetSelect(tree)).includes('已有类型：设备')&&/目标对象类型：设备（equipment）· 版本 1\.0 · 已发布生效修订 2/.test(dataText(tree)),{label:'refreshed directory shows the published new type'});
  assert.equal(targetSelect(view.tree).props.value,'equipment','the published new type becomes the selected existing destination');
  await view.flush();
  assert.match(dataText(view.tree),/已发布新对象类型“设备”（equipment）的首个用户版本 1\.0/,'publish success notice stays visible');
  assert.match(dataText(view.tree),/旧内部草稿 auto-3 已标记为已提升/);
  assert.match(dataText(view.tree),/已有类型：设备/);
  assert.equal(buttonWith(view.tree,'核对采纳变更（0）').props.disabled,true,'selection is cleared after adoption');
 }finally{view.unmount();}
});

test('a failed draft-promotion mark keeps the publish success notice, warns for audit, and retries the exact frozen command',async()=>{
 const kernel=memoryKernel({markResponse:'conflict'});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/发布为新对象类型“设备”的首个版本 1\.0/.test(dataText(tree)),{label:'new-type draft ready'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/旧内部草稿未标记/.test(dataText(tree)),{label:'mark failure warning visible'});
  const text=dataText(view.tree);
  assert.match(text,/已发布新对象类型“设备”（equipment）的首个用户版本 1\.0/,'publish success stays visible');
  assert.match(text,/已发布成功，但旧内部草稿未标记，后续采纳前需审计/);
  assert.match(text,/修订冲突（REVISION_CONFLICT）/);
  assert.match(text,/不会自动改用新修订写入/);
  assert.doesNotMatch(text,/发布采纳结果失败/,'mark failure is not reported as a publish failure');
  assert.equal(kernel.calls.length,4);
  const firstMark=kernel.calls[3];
  assert.equal(firstMark.kind,'saveModel');assert.equal(firstMark.expectedRevision,3);
  assert.ok(buttonWith(view.tree,'重试标记旧内部草稿'),'mark retry is offered');
  assert.equal(buttonWith(view.tree,'发布为新对象类型'),null,'the publish step is cleared even when the mark failed');
  assert.match(dataText(view.tree),/完成审计或重试标记前，不能继续采纳或登记来源/);
  assert.equal(checkboxes(view.tree).length,0,'further adoption is blocked until the consumed draft is marked or audited');
  assert.equal(buttonWith(view.tree,'核对采纳变更（0）').props.disabled,true);
  kernel.setMarkResponse('committed');
  buttonWith(view.tree,'重试标记旧内部草稿').props.onClick();
  await view.waitFor(tree=>/已标记为已提升/.test(dataText(tree))&&!/旧内部草稿未标记/.test(dataText(tree)),{label:'mark retry succeeded'});
  assert.equal(kernel.calls.length,5);
  assert.deepEqual(kernel.calls[4],firstMark,'retry reuses the frozen command and the original draft revision');
  assert.match(dataText(view.tree),/已发布新对象类型“设备”（equipment）的首个用户版本 1\.0/,'success notice persists across retry');
  assert.match(dataText(view.tree),/旧内部草稿 auto-3 已标记为已提升/);
  assert.equal(buttonWith(view.tree,'重试标记旧内部草稿'),null,'retry control disappears after a successful mark');
  assert.equal(checkboxes(view.tree).length,4,'adoption becomes available again after a successful mark retry');
 }finally{view.unmount();}
});

test('an existing type publishes the next user version, marks its consumed draft, and keeps the success notice after clearing the adopted state',async()=>{
 const kernel=memoryKernel({initialTypes:[{modelId:'ot-supply',version:'2.0',revision:7,name:'供应模型'}]});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,'ot-supply');await view.flush();
  toggle(view,3,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  assert.match(dataText(view.tree),/目标对象类型 供应模型（ot-supply）· 版本 2\.0 · 已发布生效修订 7/);
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!buttonWith(tree,'发布采纳结果为新版本'),{label:'existing-type publish action'});
  assert.match(dataText(view.tree),/下一个用户版本 2\.1（当前 2\.0）/);
  buttonWith(view.tree,'发布采纳结果为新版本').props.onClick();
  await view.waitFor(tree=>/已把采纳草稿发布为 供应模型 的新版本 2\.1/.test(dataText(tree))&&/已标记为已提升/.test(dataText(tree)),{label:'existing-type publish success'});
  assert.deepEqual(kernel.calls.map(command=>command.kind),['adoptRecognitionCandidates','saveModel','publishModel','saveModel']);
  const save=kernel.calls[1],published=kernel.calls[2],mark=kernel.calls[3];
  assert.equal(save.payload.modelId,'ot-supply');assert.equal(save.payload.version,'2.1');assert.equal(save.expectedRevision,0);
  assert.deepEqual(published.payload,{modelId:'ot-supply',version:'2.1'});
  assert.equal(mark.expectedRevision,3);
  assert.equal(mark.payload.sections.internalDraft.status,'promoted');
  assert.equal(mark.payload.sections.internalDraft.promotedVersion,'2.1');
  assert.doesNotMatch(dataText(view.tree),/旧内部草稿未标记/);
  await view.waitFor(tree=>/目标对象类型：供应模型（ot-supply）· 版本 2\.1/.test(dataText(tree)),{label:'refreshed directory shows the published version'});
  await view.flush();
  assert.match(dataText(view.tree),/已把采纳草稿发布为 供应模型 的新版本 2\.1/);
  assert.match(dataText(view.tree),/已有类型：供应模型/);
  assert.equal(buttonWith(view.tree,'发布采纳结果为新版本'),null,'publish block clears after publishing');
 }finally{view.unmount();}
});

test('auto draft selection keeps directory order, filters promoted history, and reports none or ambiguous live heads',()=>{
 const definition=(status)=>({modelId:'equipment',version:'auto-x',objectTypes:[{id:'equipment',properties:[]}],relationTypes:[],sections:status?{internalDraft:{status}}:{}});
 const items=[
  {modelId:'equipment',version:'auto-2',status:'draft'},
  {modelId:'equipment',version:'1.0',status:'published'},
  {modelId:'equipment',version:'auto-4',status:'draft'},
  {modelId:'equipment',version:'auto-6',status:'draft'},
  {modelId:'other',version:'auto-5',status:'draft'},
 ];
 assert.deepEqual(autoDraftEntriesForModel(items,'equipment').map(entry=>entry.version),['auto-2','auto-4','auto-6']);
 const drafts=[{version:'auto-2',definition:definition('promoted')},{version:'auto-4',definition:definition()},{version:'auto-6',definition:definition()}];
 const one=selectLiveAutoDraft([drafts[0],{...drafts[1],definition:definition('promoted')},{...drafts[2],definition:{...definition(),sections:{internalDraft:{status:'promoted'}}}}]);
 assert.equal(one.ok,false);
 assert.equal(one.reason,'none');
 const live=selectLiveAutoDraft([drafts[0],{...drafts[1]},{version:'auto-6',definition:definition('promoted')}]);
 assert.equal(live.ok,true);
 assert.equal(live.draft.version,'auto-4','the live draft after promoted history is selected');
 const many=selectLiveAutoDraft(drafts);
 assert.equal(many.ok,false);
 assert.equal(many.reason,'ambiguous');
 assert.deepEqual(many.versions,['auto-4','auto-6']);
});

test('publishing reads every auto-* draft and uses the unique live one even when promoted drafts are listed first; a later cycle again uses only the new live draft',async()=>{
 const kernel=memoryKernel({initialDrafts:[{modelId:'equipment',version:'auto-2',revision:2,promoted:true,promotedVersion:'0.9',content:'旧已消耗内容'}]});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/发布为新对象类型“设备”的首个版本 1\.0/.test(dataText(tree)),{label:'new-type draft ready'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/已发布新对象类型“设备”（equipment）的首个用户版本 1\.0/.test(dataText(tree))&&/已标记为已提升/.test(dataText(tree)),{label:'first publish used the live draft and marked it'});
  assert.deepEqual(kernel.calls.map(command=>command.kind),['adoptRecognitionCandidates','saveModel','publishModel','saveModel']);
  const firstSave=kernel.calls[1],firstPublish=kernel.calls[2],firstMark=kernel.calls[3];
  assert.equal(firstSave.payload.version,'1.0');
  assert.equal(firstSave.payload.sections.source.working.objects[0].description,'采纳轮次 1','published content comes from the live auto-3 draft, not the older promoted auto-2');
  assert.equal(firstSave.payload.sections.adoptionRound,1);
  assert.equal(firstSave.payload.sections.internalDraft,undefined,'the user version itself is not marked as an internal draft');
  assert.deepEqual(firstPublish.payload,{modelId:'equipment',version:'1.0'});
  assert.equal(firstMark.expectedRevision,3);
  assert.equal(firstMark.payload.version,'auto-3');
  assert.equal(firstMark.payload.sections.internalDraft.status,'promoted');
  assert.equal(firstMark.payload.sections.internalDraft.promotedVersion,'1.0');
  assert.equal(kernel.record('equipment','auto-2').definition.sections.source.working.objects[0].description,'旧已消耗内容','the old promoted draft was not used or mutated');
  assert.equal(kernel.record('equipment','auto-2').definition.sections.internalDraft.promotedVersion,'0.9');
  await view.waitFor(tree=>/目标对象类型：设备（equipment）· 版本 1\.0/.test(dataText(tree)),{label:'new type available as an existing destination'});
  // Second adoption cycle on the now-published type: auto-2 and auto-3 are promoted; only auto-4 is live.
  toggle(view,3,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!buttonWith(tree,'发布采纳结果为新版本'),{label:'second adoption committed'});
  buttonWith(view.tree,'发布采纳结果为新版本').props.onClick();
  await view.waitFor(tree=>/已把采纳草稿发布为 设备 的新版本 1\.1/.test(dataText(tree))&&/已标记为已提升/.test(dataText(tree)),{label:'second publish used the new live draft'});
  assert.equal(kernel.calls.length,8);
  const secondSave=kernel.calls[5],secondPublish=kernel.calls[6],secondMark=kernel.calls[7];
  assert.equal(kernel.calls[4].kind,'adoptRecognitionCandidates');
  assert.equal(secondSave.payload.version,'1.1');
  assert.equal(secondSave.payload.sections.source.working.objects[0].description,'采纳轮次 2','second publish takes the new live auto-4 content, never a promoted draft');
  assert.equal(secondSave.payload.sections.adoptionRound,2);
  assert.deepEqual(secondPublish.payload,{modelId:'equipment',version:'1.1'});
  assert.equal(secondMark.payload.version,'auto-4');
  assert.equal(secondMark.expectedRevision,4);
  assert.equal(secondMark.payload.sections.internalDraft.status,'promoted');
  assert.equal(secondMark.payload.sections.internalDraft.promotedVersion,'1.1');
  assert.equal(kernel.record('equipment','auto-3').definition.sections.internalDraft.promotedVersion,'1.0','a previously promoted draft stays consumed');
  await view.flush();
  assert.match(dataText(view.tree),/已把采纳草稿发布为 设备 的新版本 1\.1/,'second publish success notice persists');
 }finally{view.unmount();}
});

test('publishing fails explicitly without creating a user version when every auto-* draft is already promoted',async()=>{
 const kernel=memoryKernel({initialDrafts:[{modelId:'equipment',version:'auto-2',revision:2,promoted:true,promotedVersion:'0.9',content:'旧已消耗内容'}],createLiveDraftOnAdopt:false});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/发布为新对象类型“设备”的首个版本 1\.0/.test(dataText(tree)),{label:'draft step ready'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/未找到.*可写内部采纳草稿/.test(dataText(tree)),{label:'no-live-draft error'});
  const text=dataText(view.tree);
  assert.match(text,/未找到新对象类型“设备”（equipment）的可写内部采纳草稿/);
  assert.match(text,/旧草稿不会再次发布/);
  assert.doesNotMatch(text,/已发布新对象类型/,'no publish success for an old consumed draft');
  assert.deepEqual(kernel.calls.map(command=>command.kind),['adoptRecognitionCandidates'],'no save/publish command is sent without a live draft');
  assert.equal(kernel.record('equipment','auto-2').definition.sections.internalDraft.promotedVersion,'0.9','the old promoted draft is untouched');
  assert.equal(kernel.record('equipment','auto-2').revision,2);
  assert.ok(buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0'),'the publish action remains available after the explicit failure');
  assert.equal(kernel.record('equipment','1.0'),undefined,'no user version was created');
 }finally{view.unmount();}
});

test('publishing refuses to guess when an auto-* draft cannot be read',async()=>{
 const kernel=memoryKernel({initialDrafts:[{modelId:'equipment',version:'auto-2',revision:2,promoted:true,content:'旧已消耗内容'}],unreadableDraftVersions:['auto-2']});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/发布为新对象类型“设备”的首个版本 1\.0/.test(dataText(tree)),{label:'draft step ready'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/读取内部草稿 auto-2 失败或内容不可用/.test(dataText(tree)),{label:'unreadable auto draft error'});
  assert.match(dataText(view.tree),/不能猜测可写草稿/);
  assert.deepEqual(kernel.calls.map(command=>command.kind),['adoptRecognitionCandidates'],'nothing is published when any auto draft cannot be read');
  assert.equal(kernel.record('equipment','1.0'),undefined);
 }finally{view.unmount();}
});

test('publishing refuses to guess when several live auto-* drafts exist',async()=>{
 const kernel=memoryKernel({initialDrafts:[
  {modelId:'equipment',version:'auto-2',revision:2,promoted:false,content:'草稿 A'},
  {modelId:'equipment',version:'auto-3',revision:3,promoted:false,content:'草稿 B'},
 ]});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>/发布为新对象类型“设备”的首个版本 1\.0/.test(dataText(tree)),{label:'draft step ready'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/存在 2 个可写的内部 auto-\* 草稿/.test(dataText(tree)),{label:'ambiguous live drafts error'});
  assert.match(dataText(view.tree),/auto-2、auto-3/);
  assert.match(dataText(view.tree),/不会猜测旧草稿/);
  assert.deepEqual(kernel.calls.map(command=>command.kind),['adoptRecognitionCandidates'],'nothing is published while several live drafts exist');
  assert.equal(kernel.record('equipment','1.0'),undefined);
 }finally{view.unmount();}
});

test('promotion content comparison ignores server-added publishBase metadata but still requires exact content',async()=>{
 const {promotedDefinitionMatches,hasPromotedMarker}=await import('../src/features/ontology/recognition/promotion-state.ts');
 const draft=makeDefinition('equipment','auto-3','设备');draft.sections.source.working.objects=[{id:'equipment',name:'设备',key:'equipment',description:'采纳轮次 1',properties:[]}];
 const existing={...structuredClone(draft),version:'1.0',sections:{...structuredClone(draft.sections),publishBase:{version:'0.9',revision:2,digest:'a'.repeat(64)}}};
 assert.equal(promotedDefinitionMatches(existing,draft,'1.0'),true,'only version and server publishBase are ignored');
 const changed={...structuredClone(existing),objectTypes:[{...existing.objectTypes[0],name:'其他'}]};
 assert.equal(promotedDefinitionMatches(changed,draft,'1.0'),false);
 assert.equal(promotedDefinitionMatches(existing,draft,'1.1'),false);
 assert.equal(hasPromotedMarker({...draft,sections:{internalDraft:{status:'promoted',promotedVersion:'1.0'}}},'1.0'),true);
 assert.equal(hasPromotedMarker({...draft,sections:{internalDraft:{status:'promoted',promotedVersion:'0.9'}}},'1.0'),false);
 assert.equal(hasPromotedMarker(draft,'1.0'),false);
});

test('a lost publish response is retried idempotently for an existing type without creating a duplicate version',async()=>{
 const kernel=memoryKernel({initialTypes:[{modelId:'ot-supply',version:'2.0',revision:7,name:'供应模型'}],publishAddsBaseline:true,losePublishResponseOnce:true});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,'ot-supply');await view.flush();
  toggle(view,3,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!buttonWith(tree,'发布采纳结果为新版本'),{label:'existing-type publish action'});
  buttonWith(view.tree,'发布采纳结果为新版本').props.onClick();
  await view.waitFor(tree=>/MODEL_PUBLISH_REJECTED/.test(dataText(tree)),{label:'lost publish response error visible'});
  assert.equal(kernel.calls.filter(c=>c.kind==='publishModel').length,1);
  const firstPublished=kernel.record('ot-supply','2.1');assert.equal(firstPublished.status,'published');assert.equal(firstPublished.active,true);
  assert.ok(firstPublished.definition.sections.publishBase,'the mock persisted a server-added baseline like the real backend');
  const retryButton=buttonWith(view.tree,'发布采纳结果为新版本');assert.ok(retryButton,'the explicit retry action remains available after the uncertain failure');
  retryButton.props.onClick();
  await view.waitFor(tree=>/已标记为已提升/.test(dataText(tree))&&/已把采纳草稿发布为 供应模型 的新版本 2\.1/.test(dataText(tree)),{label:'idempotent retry recognized the published version and marked the draft'});
  assert.equal(kernel.calls.filter(c=>c.kind==='publishModel').length,1,'no second publish command is sent for the already-published version');
  assert.equal(kernel.calls.filter(c=>c.kind==='saveModel').length,2,'one save of 2.1 plus one mark; no duplicate user version save');
  assert.equal(kernel.record('ot-supply','2.2'),undefined,'no 2.2 version is allocated by a retry');
  assert.equal(kernel.record('ot-supply','auto-3').definition.sections.internalDraft.status,'promoted');
  assert.equal(kernel.record('ot-supply','auto-3').definition.sections.internalDraft.promotedVersion,'2.1');
  assert.doesNotMatch(dataText(view.tree),/旧内部草稿未标记/);
 }finally{view.unmount();}
});

test('a lost first publish response for a new type marks its promoted draft instead of failing with a duplicate version error',async()=>{
 const kernel=memoryKernel({losePublishResponseOnce:true});
 const view=mountPanel(serviceFor(baseTask),kernel);
 try{
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!buttonWith(tree,'发布为新对象类型“设备”的首个版本 1.0'),{label:'new-type publish action'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/MODEL_PUBLISH_REJECTED/.test(dataText(tree)),{label:'lost new-type publish response visible'});
  assert.equal(kernel.calls.filter(c=>c.kind==='publishModel').length,1);
  assert.equal(kernel.record('equipment','1.0').status,'published');
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/已标记为已提升/.test(dataText(tree))&&/已发布新对象类型“设备”（equipment）的首个用户版本 1\.0/.test(dataText(tree)),{label:'new-type retry finished the mark without republishing'});
  assert.equal(kernel.calls.filter(c=>c.kind==='publishModel').length,1,'the published 1.0 matching draft content is recognized; no second publish');
  assert.equal(kernel.calls.filter(c=>c.kind==='saveModel').length,2,'no second 1.0 or 1.1 user version is saved');
  assert.equal(kernel.record('equipment','auto-3').definition.sections.internalDraft.promotedVersion,'1.0');
  assert.equal(kernel.record('equipment','1.1'),undefined,'new types never allocate a 1.1 fallback');
 }finally{view.unmount();}
});

test('an unconfirmed draft mark survives panel unmount and task reload per account, keeps adoption blocked, and clears after a successful retry',async()=>{
 const data=new Map();
 const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>{data.set(key,String(value));},removeItem:key=>{data.delete(key);}};
 const previousWindow=globalThis.window;globalThis.window={sessionStorage:storage};
 const kernel=memoryKernel({markResponse:'rejected'});const service=serviceFor(baseTask);
 const openPanel=identityKey=>mountPanel(service,kernel,identityKey);
 let view=null;
 try{
  view=openPanel('account-a');
  await waitReady(view);
  chooseDestination(view,NEW_TYPE_DESTINATION);await view.flush();
  toggle(view,0,true);await view.flush();
  buttonWith(view.tree,'核对采纳变更（1）').props.onClick();view.render();
  dataButton(view.tree,'确认采纳并写入内核').props.onClick();
  await view.waitFor(tree=>!!buttonWith(tree,'发布为新对象类型“设备”的首个版本 1.0'),{label:'new-type publish action'});
  buttonWith(view.tree,'发布为新对象类型“设备”的首个版本 1.0').props.onClick();
  await view.waitFor(tree=>/旧内部草稿未标记/.test(dataText(tree)),{label:'mark failure warning visible'});
  await view.flush();
  assert.equal(kernel.calls.filter(c=>c.kind==='publishModel').length,1);
  assert.ok([...data.values()].some(value=>value.includes('auto-3')&&value.includes('1.0')),'the unconfirmed mark and target version are persisted for this account');
  view.unmount();view=null;
  // Other accounts on the same origin do not inherit the warning or the blocked adoption state.
  const other=openPanel('account-b');
  try{await waitReady(other);assert.equal(checkboxes(other.tree).length,4);assert.doesNotMatch(dataText(other.tree),/旧内部草稿未标记/);}finally{other.unmount();}
  // Same account remounts the panel: the warning and frozen command come back without another publish.
  view=openPanel('account-a');
  await view.waitFor(tree=>/旧内部草稿未标记/.test(dataText(tree))&&/重试标记旧内部草稿/.test(dataText(tree)),{label:'persisted pending mark restored after remount'});
  assert.match(dataText(view.tree),/已发布成功，但旧内部草稿未标记，后续采纳前需审计/);
  assert.match(dataText(view.tree),/草稿 auto-3（原修订 3）/);
  assert.equal(checkboxes(view.tree).length,0,'new adoption stays blocked until the persisted mark is confirmed');
  assert.equal(kernel.calls.filter(c=>c.kind==='publishModel').length,1,'remounting never republishes');
  kernel.setMarkResponse('committed');
  buttonWith(view.tree,'重试标记旧内部草稿').props.onClick();
  await view.waitFor(tree=>/已标记为已提升/.test(dataText(tree))&&!/旧内部草稿未标记/.test(dataText(tree)),{label:'persisted mark retried successfully'});
  await view.flush();
  assert.ok(![...data.values()].some(value=>value.includes('auto-3')),'the persisted mark clears after confirmed success');
  view.unmount();view=null;
  view=openPanel('account-a');
  await waitReady(view);
  assert.doesNotMatch(dataText(view.tree),/旧内部草稿未标记|重试标记旧内部草稿/);
  assert.equal(checkboxes(view.tree).length,4,'adoption is available again after clearing the confirmed mark');
 }finally{view?.unmount();if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}
});
