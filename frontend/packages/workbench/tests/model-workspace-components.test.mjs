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
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
// Service lifecycles need semantic completion; flush is only for synchronous
// input/navigation renders and deliberate negative checks while a gate is closed.
const waitDirectory=view=>view.waitFor(()=>directory(view)?.props.directory&&directory(view).props.busy===false,{label:'model directory loaded'});
const waitEditor=(view,condition=()=>true)=>view.waitFor(()=>{
 const node=editor(view),busy=findDataElement(view.tree,e=>e.type==='main')?.props['aria-busy'];
 return !!node&&!busy&&condition(node.props);
},{label:'model definition validated and rendered'});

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

test('workspace requires save and server check before explicit confirmation publishes immutable version',async t=>{
 let releaseCommand;
 const gate=new Promise(resolve=>{releaseCommand=resolve;}),calls=[],base=await service();
 const view=driver.mount(driver.OntologyModelWorkspace,{service:{...base,command:async c=>{calls.push(c);await gate;return base.command(c);}}});
 t.after(()=>{releaseCommand();view.unmount();});
 assert.equal(typeof view.waitFor,'function','Component driver must wait for a semantic condition');
 await waitDirectory(view);
 directory(view).props.onOpen({modelId:'供应模型',version:'1'});
 await waitEditor(view);
 assert.equal(dataButton(view.tree,'发布版本').props.disabled,true);
 dataButton(view.tree,'发布校验').props.onClick();
 await view.waitFor(tree=>dataButton(tree,'发布版本')?.props.disabled===false,{label:'server publication check completed'});
 dataButton(view.tree,'发布版本').props.onClick();
 await view.waitFor(tree=>!!dataButton(tree,'确认发布'),{label:'explicit publish confirmation'});
 assert.equal(calls.length,0);
 assert.match(dataText(view.tree),/发布后.*只读/);
 dataButton(view.tree,'确认发布').props.onClick();
 let completed=false;
 const publication=view.waitFor(tree=>/已发布.*只读/.test(dataText(tree)),{label:'published immutable revision readback'}).then(()=>{completed=true;});
 await view.flush();
 assert.equal(calls.length,1);
 assert.equal(calls[0].kind,'publishModel');
 assert.equal(completed,false,'A pending command must not satisfy published readback');
 assert.match(dataText(view.tree),/正在提交/);
 assert.doesNotMatch(dataText(view.tree),/已发布.*只读/);
 releaseCommand();
 await publication;
 assert.equal(editor(view).props.readonly,true);
 assert.match(dataText(view.tree),/已发布.*只读/);
 editor(view).props.onChange({...definition,objectTypes:[{id:'不得写入已发布版本',properties:[]}]});
 await view.flush();
 assert.deepEqual(editor(view).props.value,definition);
 assert.equal(calls.length,1);
});

test('component semantic wait rejects an unmet condition within its timeout',async t=>{
 const view=driver.mount(()=>React.createElement('p',null,'等待中的组件'),{});
 t.after(()=>view.unmount());
 assert.equal(typeof view.waitFor,'function','Component driver must provide a bounded semantic wait');
 await assert.rejects(view.waitFor(()=>false,{timeoutMs:20,label:'published immutable revision'}),/Timed out waiting for published immutable revision/);
});

test('directory, model open and committed readback wait past legacy flush while their service responses are gated',async t=>{
 const directoryGate=deferred(),openGate=deferred(),readbackGate=deferred(),base=await service();
 let readbackStarted=false;
 const api={...base,models:async(...args)=>{await directoryGate.promise;return base.models(...args);},model:async(...args)=>{
  if(args[2]===undefined)await openGate.promise;
  else{readbackStarted=true;await readbackGate.promise;}
  return base.model(...args);
 }};
 const session=new ModelWorkspaceSession(api),view=driver.mount(driver.OntologyModelWorkspace,{service:api,session});
 t.after(()=>{directoryGate.resolve();openGate.resolve();readbackGate.resolve();view.unmount();session.dispose();});
 let directoryReady=false;
 const directoryWait=waitDirectory(view).then(()=>{directoryReady=true;});
 await view.flush();
 assert.equal(directoryReady,false,'A gated directory response must not satisfy directory readiness');
 assert.equal(directory(view).props.busy,true);
 directoryGate.resolve();await directoryWait;
 directory(view).props.onOpen({modelId:'供应模型',version:'1'});
 let openReady=false;
 const openWait=waitEditor(view).then(()=>{openReady=true;});
 await view.flush();
 assert.equal(openReady,false,'An unresolved model response must not satisfy validated editor readiness');
 assert.equal(editor(view),null);
 openGate.resolve();await openWait;
 dataButton(view.tree,'保存草稿').props.onClick();
 await view.waitFor(()=>readbackStarted&&session.snapshot.pending?.phase==='committed',{label:'committed command awaiting revision readback'});
 let readbackReady=false;
 const readbackWait=view.waitFor(()=>!session.snapshot.pending&&session.snapshot.editor?.saved?.revision===2&&!!editor(view),{label:'committed revision rendered'}).then(()=>{readbackReady=true;});
 await view.flush();
 assert.equal(readbackReady,false);
 assert.equal(session.snapshot.editor.saved.revision,1);
 assert.equal(editor(view).props.readonly,true);
 readbackGate.resolve();await readbackWait;
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(editor(view).props.readonly,false);
 assert.match(dataText(view.tree),/修订 2/);
});

test('workspace preserves unsaved changes during version navigation and resets check on input changes',async()=>{
 const view=driver.mount(driver.OntologyModelWorkspace,{service:await service()});await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await waitEditor(view);dataButton(view.tree,'发布校验').props.onClick();await view.waitFor(tree=>dataButton(tree,'发布版本')?.props.disabled===false,{label:'publication check completed'});editor(view).props.onChange({...definition,objectTypes:[{id:'供应商',properties:[]}]});await view.flush();assert.equal(dataButton(view.tree,'发布版本').props.disabled,true);
 directory(view).props.onOpen({modelId:'供应模型',version:'2'});await view.flush();assert.match(dataText(view.tree),/未保存/);assert.equal(editor(view).props.value.objectTypes[0].id,'供应商');dataButton(view.tree,'保留输入，取消切换').props.onClick();await view.flush();assert.equal(editor(view).props.value.objectTypes[0].id,'供应商');view.unmount();
});

test('pending unknown operation freezes controls, protects page reload, and missing reconciliation remains unresolved',async()=>{
 const listeners=new Map(),previous=globalThis.window;globalThis.window={addEventListener:(name,f)=>listeners.set(name,f),removeEventListener:(name)=>listeners.delete(name)};
 try{const view=driver.mount(driver.OntologyModelWorkspace,{service:await service({command:async c=>({state:'unknown',operationId:c.operationId,reconciliationRequired:true})})});await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await waitEditor(view);dataButton(view.tree,'保存草稿').props.onClick();await view.waitFor(tree=>!!dataButton(tree,'核对原操作'),{label:'unknown command reconciliation control'});assert.equal(editor(view).props.readonly,true);assert.equal(dataButton(view.tree,'新建模型').props.disabled,true);assert.ok(dataButton(view.tree,'核对原操作'));let prevented=false;listeners.get('beforeunload')({preventDefault(){prevented=true;},returnValue:null});assert.equal(prevented,true);dataButton(view.tree,'核对原操作').props.onClick();await view.waitFor(tree=>/操作标记尚未确认/.test(dataText(tree))&&dataButton(tree,'核对原操作')?.props.disabled===false,{label:'missing operation reconciliation completed'});assert.match(dataText(view.tree),/尚未确认/);view.unmount();assert.equal(listeners.has('beforeunload'),false);}finally{globalThis.window=previous;}
});

test('identity/service changes immediately remove editor and ignore old account late results',async()=>{
 const late=deferred();let requested=false;
 const old=await service({model:()=>{requested=true;return late.promise;}}),fresh=await service({model:async()=>record(1,'draft',{...definition,modelId:'新账号模型'})});const view=driver.mount(driver.OntologyModelWorkspace,{service:old,identityKey:'a'});await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await view.waitFor(()=>requested&&!!findDataElement(view.tree,e=>e.type==='main'&&e.props['aria-busy']),{label:'old account read in flight'});view.render({service:fresh,identityKey:'b'});assert.equal(editor(view),null);late.resolve(await record());await late.promise;await waitDirectory(view);assert.equal(editor(view),null);assert.equal(dataText(view.tree).includes('供应模型 / 1'),false);view.unmount();
});

test('history controls load an explicit revision as read only, while copy opens an unsaved new-version draft',async()=>{
 const reads=[],base=await service({model:async(_id,_version,revision)=>{reads.push(revision);return record(revision??2,revision===1?'draft':'published');}}),view=driver.mount(driver.OntologyModelWorkspace,{service:base});await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await waitEditor(view);assert.equal(editor(view).props.readonly,true);
 change(view,'model-history-revision','1');await view.flush();dataButton(view.tree,'读取历史修订').props.onClick();await waitEditor(view);assert.equal(reads.at(-1),1);assert.match(dataText(view.tree),/历史修订.*只读/);assert.equal(editor(view).props.readonly,true);assert.equal(dataButton(view.tree,'保存草稿').props.disabled,true);
 change(view,'model-copy-version','2');await view.flush();dataButton(view.tree,'复制到新版本').props.onClick();await view.flush();assert.equal(editor(view).props.value.version,'2');assert.equal(editor(view).props.readonly,false);assert.equal(editor(view).props.identityLocked,false);assert.match(dataText(view.tree),/未保存/);view.unmount();
});

test('unconfigured model service shows readable retry without fabricated writable records',async()=>{
 let calls=0;const view=driver.mount(driver.OntologyModelWorkspace,{service:await service({models:async()=>{calls++;throw Object.assign(Error('internal'),{code:'SEMANTIC_UNCONFIGURED'});}})});await view.waitFor(()=>directory(view)?.props.error&&directory(view).props.busy===false,{label:'unconfigured directory response'});assert.match(directory(view).props.error,/尚未配置/);assert.equal(directory(view).props.directory,undefined);assert.equal(editor(view),null);directory(view).props.onRefresh();await view.waitFor(()=>calls===2&&directory(view)?.props.error&&directory(view).props.busy===false,{label:'unconfigured directory retry completed'});assert.equal(calls,2);view.unmount();
});

test('account-owned model session preserves unsaved input when the official center unmounts and remounts',async()=>{
 const api=await service(),session=new ModelWorkspaceSession(api),props={service:api,session,identityKey:'account-a'};let view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await waitEditor(view);editor(view).props.onChange({...definition,objectTypes:[{id:'跨中心输入',properties:[]}]});await view.flush();view.unmount();assert.equal(session.snapshot.editor?.definition.objectTypes[0].id,'跨中心输入');
 view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);await waitEditor(view,props=>props.value.objectTypes[0].id==='跨中心输入');assert.equal(editor(view).props.value.objectTypes[0].id,'跨中心输入');assert.match(dataText(view.tree),/未保存/);view.unmount();session.dispose();
});

test('pending command survives hidden center and its late same-account commit is retained for remount',async()=>{
 let release;const base=await service(),api={...base,command:c=>new Promise(resolve=>{release=async()=>resolve(await base.command(c));})},session=new ModelWorkspaceSession(api),props={service:api,session,identityKey:'account-a'};
 let view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await waitEditor(view);dataButton(view.tree,'保存草稿').props.onClick();await view.waitFor(()=>session.snapshot.pending?.phase==='sending'&&!!release&&editor(view)?.props.readonly,{label:'gated command sending'});const id=session.snapshot.pending?.command.operationId;assert.ok(id);view.unmount();assert.equal(session.snapshot.pending.phase,'sending');
 view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);await waitEditor(view,props=>props.readonly);assert.equal(editor(view).props.readonly,true);assert.match(dataText(view.tree),new RegExp(id));view.unmount();await release();
 view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);await waitEditor(view,()=>session.snapshot.pending===undefined&&session.snapshot.editor?.saved?.revision===2);assert.equal(session.snapshot.pending,undefined);assert.equal(session.snapshot.editor.saved.revision,2);assert.match(dataText(view.tree),/修订 2/);view.unmount();session.dispose();
});

test('disposing an old account-owned session removes inputs and pending work before another account mounts',async()=>{
 const old=await service(),oldSession=new ModelWorkspaceSession(old);await oldSession.open({modelId:'供应模型',version:'1'});oldSession.edit({...definition,objectTypes:[{id:'旧账号输入',properties:[]}]});oldSession.dispose();assert.equal(oldSession.snapshot.editor,undefined);
 const fresh=await service(),freshSession=new ModelWorkspaceSession(fresh),view=driver.mount(driver.OntologyModelWorkspace,{service:fresh,session:freshSession,identityKey:'account-b'});await waitDirectory(view);assert.equal(editor(view),null);assert.equal(dataText(view.tree).includes('旧账号输入'),false);view.unmount();freshSession.dispose();
});

test('unknown and confirmed-readback-pending sessions retain their original operation across center remount',async()=>{
 for(const outcome of ['unknown','committed']){
  let writes=0;const api=await service({model:async(_id,_version,revision)=>{if(revision!==undefined)throw Error('readback pending');return record();},command:async c=>{writes++;return outcome==='unknown'?{state:'unknown',operationId:c.operationId,reconciliationRequired:true}:{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:2}};}}),session=new ModelWorkspaceSession(api),props={service:api,session,identityKey:'account-a'};
  const action=outcome==='unknown'?'核对原操作':'重新读取已提交修订';
  let view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);directory(view).props.onOpen({modelId:'供应模型',version:'1'});await waitEditor(view);dataButton(view.tree,'保存草稿').props.onClick();await view.waitFor(tree=>session.snapshot.pending?.phase===outcome&&!session.snapshot.busy&&dataButton(tree,action)?.props.disabled===false,{label:outcome+' command phase settled'});const original=session.snapshot.pending.command.operationId;view.unmount();view=driver.mount(driver.OntologyModelWorkspace,props);await waitDirectory(view);await waitEditor(view,props=>props.readonly&&session.snapshot.pending?.phase===outcome);assert.equal(session.snapshot.pending.command.operationId,original);assert.equal(session.snapshot.pending.phase,outcome);assert.equal(editor(view).props.readonly,true);assert.ok(dataButton(view.tree,action));assert.equal(writes,1);view.unmount();session.dispose();
 }
});

test('ontology center defaults to model workspace, retains it when legacy is selected and routes recognition/chart deep links',async()=>{
 const listeners=new Map(),previous=globalThis.window;globalThis.window={location:{hash:''},addEventListener:(name,f)=>listeners.set(name,f),removeEventListener:name=>listeners.delete(name)};
 try{const props={service:await service(),legacy:React.createElement('div',null,'原建模页面')},view=driver.mount(driver.OntologyCenterPage,props);assert.ok(findDataElement(view.tree,e=>e.type===driver.OntologyModelWorkspace));dataButton(view.tree,'既有建模').props.onClick();await view.flush();assert.ok(findDataElement(view.tree,e=>e.type===driver.OntologyModelWorkspace));assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体模型工作区容器').props.hidden,true);for(const hash of ['#ontology-recognition=11111111-1111-4111-8111-111111111111','#ontology-object=product-1']){dataButton(view.tree,'本体模型').props.onClick();await view.flush();globalThis.window.location.hash=hash;listeners.get('hashchange')();await view.flush();assert.equal(findDataElement(view.tree,e=>e.props['aria-label']==='本体模型工作区容器').props.hidden,true);}view.unmount();}finally{globalThis.window=previous;}
});
