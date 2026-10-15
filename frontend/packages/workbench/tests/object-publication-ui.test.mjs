import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createOntologySeed} from '../src/services/ontology-service.ts';
import {semanticOptions} from '../src/features/ontology/semantic-options.ts';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const {buildSync}=integrationRequire('esbuild');
const bundle=buildSync({stdin:{contents:`export { PreviewRecords } from './features/ontology/ModelingPreview.tsx';export { PropertyEditor } from './features/ontology/PropertyEditor.tsx';export { StructuredModelingForm } from './features/ontology/StructuredModelingForm.tsx';export { ModelingPanels } from './features/ontology/ModelingPanels.tsx';export { ObjectTree } from './features/ontology/ObjectTree.tsx';export { DefinitionDiff } from './features/ontology/ModelingReview.tsx';export { WorkbenchUIProvider } from './ui/WorkbenchUI.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {PreviewRecords,PropertyEditor,StructuredModelingForm,ModelingPanels,ObjectTree,DefinitionDiff,WorkbenchUIProvider}=compiled.exports;
const ui={Button:({variant,size,icon,...props})=>React.createElement('button',props),Input:props=>React.createElement('input',props),Modal:({children})=>React.createElement('div',null,children),Icon:()=>React.createElement('span')};
const render=element=>renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},element));

test('semantic selectors offer durable drafts and show frozen owner labels without opaque version IDs',()=>{
  const model=createOntologySeed(),item=model.semantics.items[0];
  item.draft={...item.versions[0].snapshot,name:'草稿含义'};
  const opaque='ontology:partner:2.0';
  item.versions.push({version:opaque,objectId:'partner',objectVersion:'2.0',snapshot:{...item.draft,name:'冻结含义'}});
  const options=semanticOptions(model);
  assert.ok(options.some(option=>option.id===item.id&&option.version==='__draft__'&&option.label.includes('草稿')));
  const frozen=options.find(option=>option.version===opaque);assert.ok(frozen.label.includes('业务伙伴 v2.0'));assert.equal(frozen.label.includes(opaque),false);
  const value={id:'p',name:'属性',key:'p',type:'string',origin:'platform',required:false,description:'',semanticId:item.id,semanticIdVersion:'__draft__'};
  const html=render(React.createElement(PropertyEditor,{model,value,busy:false,isNew:false,error:'',onChange(){},onSave(){},onCancel(){}}));
  assert.ok(html.includes(`value="${item.id}@__draft__" selected=""`));assert.equal(html.includes(`>${opaque}<`),false);
  const metric=render(React.createElement(StructuredModelingForm,{collection:'semantics',model,value:{...item.draft,kind:'metric',settings:{inputConcepts:[{semanticId:item.id,version:'__draft__'}]}},onChange(){}}));
  assert.ok(metric.includes('草稿含义'));assert.equal(metric.includes('v__draft__'),false);
});
test('formal preview selects the current owner among same-number versions and refuses legacy global history',()=>{
  const object={id:'a',name:'甲',properties:[{id:'p',name:'甲草稿'}]};
  const release=(objectId,name)=>({objectId,version:'1.0',publication:'formal',snapshot:{objects:[{...object,id:objectId,properties:[{id:'p',name}]}],bindings:[]}});
  const snapshot={revision:3,model:{working:{objects:[object]},releases:[release('b','乙正式'),release('a','甲正式')]}};
  const result={revision:3,objectId:'a',mode:'published',modelVersion:'1.0',status:'available',message:'读取完成',sources:[{bindingId:'b',sourceName:'副本',sourceEntity:'e',status:'available',missingFields:[],rows:[{recordId:'r',values:{p:'内容'},missingFields:[]}]}]};
  const html=render(React.createElement(PreviewRecords,{snapshot,object,result}));
  assert.ok(html.includes('<th>甲正式</th>'));assert.equal(html.includes('<th>乙正式</th>'),false);
  const legacy={...snapshot,model:{...snapshot.model,releases:snapshot.model.releases.map(({objectId,...release})=>release)}};
  const unavailable=render(React.createElement(PreviewRecords,{snapshot:legacy,object,result}));
  assert.ok(unavailable.includes('role="alert"'));assert.equal(unavailable.includes('<table'),false);
});
test('version pages use one owner workflow, retain removed owners and keep global legacy history read only',()=>{
  const model=createOntologySeed(),owner=model.working.objects[0];
  model.releases.push({objectId:owner.id,objectName:owner.name,version:'2.0',publication:'formal',snapshot:{objects:[owner]}},{objectId:'removed',objectName:'已移除对象',version:'2.0',publication:'formal',snapshot:{objects:[{...owner,id:'removed'}]}});
  const props={view:'versions',snapshot:{revision:1,model},modeling:{},service:{},sessionId:'test',readonly:false,background:{current:null},onSnapshot(){},onObject(){},onEditObject(){},onEditing(){}};
  const global=render(React.createElement(ModelingPanels,props));
  assert.ok(global.includes('发布对象'));assert.ok(global.includes('已移除对象'));assert.equal(global.includes('核对并发布模型'),false);
  const scoped=render(React.createElement(ModelingPanels,{...props,object:owner}));
  assert.ok(scoped.includes('核对并发布本体'));assert.ok(scoped.includes('核对恢复为本体草稿'));assert.equal(scoped.includes('已移除对象'),false);
  assert.ok(global.includes('旧模型整体历史'));assert.ok(global.includes('只读归档'));
});
test('directory identifies unpublished drafts instead of implying that creation published an object',()=>{
  const model=createOntologySeed();
  const html=render(React.createElement(ObjectTree,{objects:model.working.objects,model,selectedId:'',query:'',onSelect(){}}));
  assert.ok(html.includes('未发布草稿'));
});
test('comparison renders frozen ontology names and draft references without opaque semantic version IDs',()=>{
  const model=createOntologySeed(),opaque='ontology:partner:2.0';
  const html=render(React.createElement(DefinitionDiff,{model,diff:[{path:'semanticRefs[0].version',before:opaque,after:'__draft__'},{path:'nested',before:{semanticId:'partner',version:opaque},after:{semanticId:'partner',version:'__draft__'}}]}));
  assert.ok(html.includes('业务伙伴 v2.0'));assert.ok(html.includes('草稿'));assert.equal(html.includes(opaque),false);assert.equal(html.includes('__draft__'),false);
});
test('remounting a retained publication input identifies its owner and proposed version without restoring review authority',()=>{
  const model=createOntologySeed(),originalStorage=globalThis.sessionStorage;
  const stored={target:{kind:'object',objectId:'partner'},version:'2.0',scope:'保留范围',changeNote:'保留说明',ack:true,check:{reviewToken:'must-not-render'}};
  try{
    globalThis.sessionStorage={getItem:key=>key.endsWith(':publication')?JSON.stringify(stored):null};
    const html=render(React.createElement(ModelingPanels,{view:'semantics',snapshot:{revision:3,model},modeling:{},service:{},sessionId:'retained-publication',readonly:false,background:{current:null},onSnapshot(){},onObject(){},onEditObject(){},onEditing(){}}));
    assert.ok(html.includes('业务伙伴 v2.0'));assert.ok(html.includes('继续发布核对'));assert.equal(html.includes('must-not-render'),false);assert.equal(html.includes('确认正式发布'),false);
  }finally{if(originalStorage===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=originalStorage;}
});
test('resuming an A semantic draft on B shows the saved owner in both retained input and dialog and submits A',async()=>{
  const model=createOntologySeed(),owner=model.working.objects.find(object=>object.id==='partner'),current=model.working.objects.find(object=>object.id==='resource');
  const value={id:'retained-semantic',name:'保留语义',kind:'concept',key:'retained_semantic',definition:'保留含义',scope:'业务',settings:{},changeNote:'编辑说明'};
  const retained={collection:'semantics',id:value.id,value,base:value,objectId:owner.id,revision:3,open:false,isNew:true};
  const values=new Map([['metaontoos-modeling-input-v1:owner-switch',JSON.stringify(retained)]]),original={storage:globalThis.sessionStorage,document:globalThis.document,HTMLElement:globalThis.HTMLElement,consoleError:console.error};
  const submitted=[];let resume,dialog;
  const localUI={...ui,Button:props=>{if(props.children==='继续未提交编辑')resume=props.onClick;return ui.Button(props);},Modal:({children})=>{dialog=children;return React.createElement('div',null,children);}};
  const props={view:'semantics',object:current,snapshot:{revision:3,model},modeling:{command:async command=>{submitted.push(command);return {revision:4,model};}},service:{},sessionId:'owner-switch',readonly:false,background:{current:null},onSnapshot(){},onObject(){},onEditObject(){},onEditing(){}};
  const renderLocal=()=>renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:localUI},React.createElement(ModelingPanels,props)));
  const find=(element,predicate)=>{if(!React.isValidElement(element))return null;if(predicate(element))return element;for(const child of React.Children.toArray(element.props.children)){const match=find(child,predicate);if(match)return match;}return null;};
  try{
    // This test deliberately renders a client modal on the server; keep React's
    // expected layout-effect warning out of the assertion output only.
    console.error=(...args)=>{if(!String(args[0]).includes('useLayoutEffect does nothing on the server'))original.consoleError(...args);};
    globalThis.sessionStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
    globalThis.HTMLElement=class{};globalThis.document={activeElement:null,dispatchEvent(){}};
    const closed=renderLocal();assert.ok(closed.includes('保存归属：业务伙伴'));assert.equal(closed.includes('保存归属：资源'),false);
    resume();assert.equal(JSON.parse(values.get('metaontoos-modeling-input-v1:owner-switch')).objectId,'partner');
    const opened=renderLocal();assert.ok(opened.includes('保存归属：业务伙伴'));assert.equal(opened.includes('保存后关联当前本体'),false);
    const form=find(dialog,element=>element.type==='form');assert.ok(form);form.props.onSubmit({preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));assert.equal(submitted.length,1);assert.equal(submitted[0].type,'save-semantic');assert.equal(submitted[0].objectId,'partner');assert.equal(submitted[0].draft.name,'保留语义');
  }finally{
    console.error=original.consoleError;
    if(original.storage===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=original.storage;
    if(original.document===undefined)delete globalThis.document;else globalThis.document=original.document;
    if(original.HTMLElement===undefined)delete globalThis.HTMLElement;else globalThis.HTMLElement=original.HTMLElement;
  }
});
test('retained semantic ownership uses the captured release name after owner removal and keeps global drafts global',()=>{
  const model=createOntologySeed(),originalStorage=globalThis.sessionStorage;
  const value={id:'retained',name:'保留语义'},base={collection:'semantics',id:value.id,value,base:value,revision:3,open:false,isNew:true};
  model.releases.push({objectId:'removed-owner',objectName:'已发布甲',version:'1.0',publication:'formal',snapshot:{objects:[]}});
  const props={view:'semantics',object:model.working.objects.find(object=>object.id==='resource'),snapshot:{revision:3,model},modeling:{},service:{},sessionId:'ownership-history',readonly:false,background:{current:null},onSnapshot(){},onObject(){},onEditObject(){},onEditing(){}};
  try{
    for(const [buffer,label] of [[{...base,objectId:'removed-owner',ownerName:'原始甲'},'保存归属：已发布甲'],[{...base,objectId:'new-owner',ownerName:'未发布甲'},'保存归属：未发布甲'],[base,'保存归属：语义库草稿']]){
      globalThis.sessionStorage={getItem:key=>key.endsWith(':publication')?null:JSON.stringify(buffer)};
      assert.ok(render(React.createElement(ModelingPanels,props)).includes(label));
    }
  }finally{if(originalStorage===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=originalStorage;}
});
