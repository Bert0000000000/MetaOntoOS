import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const {buildSync}=integrationRequire('esbuild');
const bundle=buildSync({stdin:{contents:`export { PreviewRecords } from './features/ontology/ModelingPreview.tsx';export { GlobalModelingView } from './features/ontology/GlobalModelingView.tsx';export { DefinitionCatalog,DefinitionObjectScope } from './features/ontology/DefinitionCatalog.tsx';export { ModelingGraph } from './features/ontology/ModelingGraph.tsx';export { WorkbenchUIProvider } from './ui/WorkbenchUI.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {PreviewRecords,GlobalModelingView,DefinitionCatalog,DefinitionObjectScope,ModelingGraph,WorkbenchUIProvider}=compiled.exports;
const ui={Button:({variant,size,icon,...props})=>React.createElement('button',props),Input:props=>React.createElement('input',props),Modal:({children})=>React.createElement('div',null,children)};
const render=element=>renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},element));
const oldObject={id:'o',name:'对象',properties:[{id:'p',name:'正式旧名称'}]},workingObject={...oldObject,properties:[{id:'p',name:'草稿新名称'},{id:'new',name:'草稿新增属性'}]};
const snapshot={revision:5,model:{working:{objects:[workingObject]},releases:[{version:'1',publication:'formal',snapshot:{objects:[oldObject]}}]}};
const preview={revision:5,objectId:'o',mode:'published',modelVersion:'1',status:'available',message:'已读取',sources:[{bindingId:'b',sourceName:'登记副本',sourceEntity:'entity',status:'available',message:'来源可用',missingFields:[],rows:[{recordId:'r',values:{p:0,new:false},missingFields:[]}]}]};
test('formal preview uses its exact release property names and columns while draft uses its matching working revision',()=>{
  const formal=render(React.createElement(PreviewRecords,{snapshot,object:workingObject,result:preview}));
  assert.ok(formal.includes('<th>正式旧名称</th>'));
  assert.equal(formal.includes('<th>草稿新名称</th>'),false);assert.equal(formal.includes('<th>草稿新增属性</th>'),false);assert.ok(formal.includes('<td>0</td>'));
  const draft=render(React.createElement(PreviewRecords,{snapshot,object:workingObject,result:{...preview,mode:'draft',modelVersion:null}}));
  assert.ok(draft.includes('<th>草稿新名称</th>'));assert.ok(draft.includes('<th>草稿新增属性</th>'));assert.ok(draft.includes('<td>false</td>'));
});
test('mismatched preview revision or missing trusted release schema renders unavailable without draft fallback rows',()=>{
  for(const result of [{...preview,revision:6},{...preview,revision:4},{...preview,mode:'draft',modelVersion:null,revision:6},{...preview,modelVersion:'missing'}]){
    const html=render(React.createElement(PreviewRecords,{snapshot,object:workingObject,result}));
    assert.ok(html.includes('role="alert"'));assert.equal(html.includes('<table'),false);assert.equal(html.includes('<td>0</td>'),false);assert.equal(html.includes('<th>草稿新名称</th>'),false);
  }
  const imported={...snapshot,model:{...snapshot.model,releases:[{...snapshot.model.releases[0],publication:'imported'}]}};
  const html=render(React.createElement(PreviewRecords,{snapshot:imported,object:workingObject,result:preview}));assert.ok(html.includes('role="alert"'));assert.equal(html.includes('<table'),false);
  const missingSchema={...snapshot,model:{...snapshot.model,releases:[{...snapshot.model.releases[0],snapshot:{objects:[{id:'o',name:'没有属性定义'}]}}]}};
  const unavailable=render(React.createElement(PreviewRecords,{snapshot:missingSchema,object:workingObject,result:preview}));assert.ok(unavailable.includes('role="alert"'));assert.equal(unavailable.includes('<table'),false);
});
function findElement(element,predicate){if(!React.isValidElement(element))return null;if(predicate(element))return element;for(const child of React.Children.toArray(element.props.children)){const found=findElement(child,predicate);if(found)return found;}return null;}
test('global action navigation reaches all three rule collections and its real scope control filters every collection',()=>{
  const objects=[{id:'a',name:'对象甲'},{id:'b',name:'对象乙'}];
  const ruleSnapshot={revision:1,model:{working:{objects,rules:[{id:'r-a',objectId:'a',name:'甲业务规则'},{id:'r-b',objectId:'b',name:'乙业务规则'}],identityRules:[{id:'i-a',objectId:'a',name:'甲识别规则'},{id:'i-b',objectId:'b',name:'乙识别规则'}],valueRules:[{id:'v-a',objectId:'a',name:'甲取值规则'},{id:'v-b',objectId:'b',name:'乙取值规则'}],actions:[],flows:[]}}};
  let selected='actions',scope='';
  const content=view=>React.createElement(DefinitionCatalog,{view,snapshot:ruleSnapshot,scope,onScope:value=>{scope=value;},readonly:false,busy:false,onCreate(){},onInspect(){},onEdit(){},onDelete(){}});
  const navigation=GlobalModelingView({view:selected,onView:view=>{selected=view;},children:content});
  const rulesButton=findElement(navigation,e=>e.type==='button'&&e.props.children==='规则与取值');
  assert.ok(rulesButton,'the actual global page must expose a rule navigation button');rulesButton.props.onClick();assert.equal(selected,'rules');
  const all=render(React.createElement(GlobalModelingView,{view:selected,onView:view=>{selected=view;}},content));
  for(const name of ['甲业务规则','乙业务规则','甲识别规则','乙识别规则','甲取值规则','乙取值规则'])assert.ok(all.includes(name));
  const filter=DefinitionObjectScope({objects,scope,onScope:value=>{scope=value;}});
  findElement(filter,e=>e.type==='select').props.onChange({target:{value:'b'}});
  const filtered=render(content(selected));
  for(const name of ['乙业务规则','乙识别规则','乙取值规则'])assert.ok(filtered.includes(name));
  for(const name of ['甲业务规则','甲识别规则','甲取值规则'])assert.equal(filtered.includes(name),false);
  const reset=DefinitionObjectScope({objects,scope,onScope:value=>{scope=value;}});findElement(reset,e=>e.type==='select').props.onChange({target:{value:''}});
  assert.ok(render(content(selected)).includes('甲业务规则'));
});
test('saved graph direction renders two arrowheads for bidirectional and none for undirected relations',()=>{
  const model={working:{objects:[{id:'a',key:'a',name:'甲'},{id:'b',key:'b',name:'乙'}],relations:[{id:'two',name:'双向关联',from:'a',to:'b',direction:'bidirectional'},{id:'one',name:'单向关联',from:'a',to:'b',direction:'forward'},{id:'none',name:'无向关联',from:'a',to:'b',direction:'undirected'}]}};
  const html=render(React.createElement(ModelingGraph,{model,onObject(){}}));
  const edge=name=>html.match(new RegExp(`<g aria-label="${name}[^>]*>(.*?)</g>`))?.[1]||'';
  assert.ok(edge('双向关联').includes('marker-start='));assert.ok(edge('双向关联').includes('marker-end='));
  assert.equal(edge('单向关联').includes('marker-start='),false);assert.ok(edge('单向关联').includes('marker-end='));
  assert.equal(edge('无向关联').includes('marker-start='),false);assert.equal(edge('无向关联').includes('marker-end='),false);assert.ok(edge('无向关联').includes('无向'));
});
