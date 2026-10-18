import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { previewEditRecovery } from '../src/features/ontology/edit-recovery.ts';

const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const {buildSync}=integrationRequire('esbuild');
const bundle=buildSync({stdin:{contents:`export { EditRecoveryDialog } from './features/ontology/EditRecoveryDialog.tsx';export { PreviewRecords } from './features/ontology/ModelingPreview.tsx';export { GlobalModelingView } from './features/ontology/GlobalModelingView.tsx';export { DefinitionCatalog,DefinitionObjectScope } from './features/ontology/DefinitionCatalog.tsx';export { ModelingGraph,FlowTopology } from './features/ontology/ModelingGraph.tsx';export { WorkbenchUIProvider } from './ui/WorkbenchUI.tsx';export { NativeSelect } from './ui/NativeSelect.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {EditRecoveryDialog,PreviewRecords,GlobalModelingView,DefinitionCatalog,DefinitionObjectScope,ModelingGraph,FlowTopology,WorkbenchUIProvider,NativeSelect}=compiled.exports;
const ui={Button:({variant,size,icon,...props})=>React.createElement('button',props),Input:props=>React.createElement('input',props),Modal:({children})=>React.createElement('div',null,children)};
const render=element=>renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},element));
const oldObject={id:'o',name:'对象',properties:[{id:'p',name:'正式旧名称'}]},workingObject={...oldObject,properties:[{id:'p',name:'草稿新名称'},{id:'new',name:'草稿新增属性'}]};
const snapshot={revision:5,model:{working:{objects:[workingObject]},releases:[{objectId:'o',version:'1',publication:'formal',snapshot:{objects:[oldObject]}}]}};
const preview={revision:5,objectId:'o',mode:'published',modelVersion:'1',status:'available',message:'已读取',sources:[{bindingId:'b',sourceName:'登记副本',sourceEntity:'entity',status:'available',message:'来源可用',missingFields:[],rows:[{recordId:'r',values:{p:0,new:false},missingFields:[]}]}]};

test('object recovery dialog separately renders my unlink and the merged candidate and asks explicit conflict confirmation',()=>{
  const base={id:'o',semanticRefs:[{semanticId:'s',version:'1'}]};
  const saved={...base,semanticRefs:[{semanticId:'s',version:'3'},{semanticId:'added',version:'4'}]};
  const recovery=previewEditRecovery({kind:'object',base,value:{...base,semanticRefs:[]},isNew:false,revision:1},{revision:2,model:{working:{objects:[saved]}}});
  const dialogUi={...ui,Modal:({children,footer})=>React.createElement('div',null,children,footer)};
  const html=renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:dialogUi},React.createElement(EditRecoveryDialog,{recovery,onAccept(){},onBack(){}})));
  assert.ok(html.includes('双方均有修改'));
  assert.ok(html.includes('<td>[]</td>'));
  assert.ok(html.includes('&quot;semanticId&quot;:&quot;added&quot;'));
  assert.ok(html.includes('确认重放我的修改'));
});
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

test('preview resolves missing source fields through returned-version bindings without property-id collisions or falsy loss',()=>{
  const properties=[{id:'p',name:'已映射名称'},{id:'name',name:'未映射属性'},{id:'zero',name:'零'},{id:'flag',name:'否'},{id:'nil',name:'空'}];
  const bindings=[{id:'b',objectId:'o',mappings:[{propertyId:'p',sourceField:'name'},{propertyId:'zero',sourceField:'count'},{propertyId:'flag',sourceField:'enabled'},{propertyId:'nil',sourceField:'optional'}]}];
  const trusted={objects:[{...oldObject,properties}],bindings};
  const definitions={revision:5,model:{working:{...trusted,bindings:[{...bindings[0],mappings:[{propertyId:'p',sourceField:'different'}]}]},releases:[{objectId:'o',version:'1',publication:'formal',snapshot:trusted}]}};
  const result={...preview,status:'missing-field',sources:[{...preview.sources[0],missingFields:['name'],rows:[{recordId:'r',values:{zero:0,flag:false,nil:null},missingFields:['name']}]}]};
  const html=render(React.createElement(PreviewRecords,{snapshot:definitions,object:workingObject,result}));
  assert.ok(html.includes('<td>字段缺失</td><td>未映射</td><td>0</td><td>false</td><td>空值</td>'));
  const draft=render(React.createElement(PreviewRecords,{snapshot:definitions,object:workingObject,result:{...result,mode:'draft',modelVersion:null}}));
  assert.ok(draft.includes('<td>未映射</td><td>未映射</td><td>0</td><td>false</td><td>空值</td>'));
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
  findElement(filter,e=>e.type===NativeSelect).props.onChange({target:{value:'b'}});
  const filtered=render(content(selected));
  for(const name of ['乙业务规则','乙识别规则','乙取值规则'])assert.ok(filtered.includes(name));
  for(const name of ['甲业务规则','甲识别规则','甲取值规则'])assert.equal(filtered.includes(name),false);
  const reset=DefinitionObjectScope({objects,scope,onScope:value=>{scope=value;}});findElement(reset,e=>e.type===NativeSelect).props.onChange({target:{value:''}});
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

test('graph hierarchy keeps sibling objects in the same column and routes child nodes after their parent',()=>{
  const model={working:{objects:[{id:'root',key:'root',name:'根对象'},{id:'a',key:'a',name:'子对象甲',parentId:'root'},{id:'b',key:'b',name:'子对象乙',parentId:'root'},{id:'c',key:'c',name:'孙对象',parentId:'a'}],relations:[]}};
  const html=render(React.createElement(ModelingGraph,{model,onObject(){}}));
  const position=name=>{const match=html.match(new RegExp(`<g[^>]*transform="translate\\((\\d+),(\\d+)\\)"[^>]*aria-label="${name}"`));assert.ok(match,`missing node ${name}`);return {x:Number(match[1]),y:Number(match[2])};};
  const root=position('根对象'),a=position('子对象甲'),b=position('子对象乙'),c=position('孙对象');
  assert.equal(a.x,b.x,'siblings should be grouped in the same hierarchy column');
  assert.ok(a.x>root.x);assert.ok(c.x>a.x);assert.ok(Math.abs(a.y-b.y)>=60,'sibling cards must not overlap');
});

test('dense ontology graphs stay inside one fixed viewport with zoom and node-size controls',()=>{
  const objects=Array.from({length:33},(_,index)=>({id:`object-${index}`,key:`object_${index}`,name:`业务对象 ${index+1}`}));
  const html=render(React.createElement(ModelingGraph,{model:{working:{objects,relations:[]}},onObject(){}}));
  assert.ok(html.includes('viewBox="0 0 1100 560"'));
  assert.ok(html.includes('preserveAspectRatio="xMidYMid meet"'));
  assert.ok(html.includes('data-graph-node-count="33"'));
  assert.ok(html.includes('aria-label="放大图谱"'));
  assert.ok(html.includes('aria-label="缩小图谱"'));
  assert.ok(html.includes('aria-label="适应画布"'));
  assert.ok(html.includes('aria-label="节点尺寸"'));
  assert.ok(html.includes('moo-graph-hint'));
  assert.equal(html.includes('style="width:'),false);
  assert.equal((html.match(/class="moo-graph-node"/g)||[]).length,33);
});

test('flow topology keeps a compact preview without the full graph toolbar or object index',()=>{
  const html=render(React.createElement(FlowTopology,{value:{steps:[{id:'start',name:'开始',kind:'start',nextIds:['act']},{id:'act',name:'核对',kind:'action',nextIds:[]}]}}));
  assert.ok(html.includes('is-compact'));
  assert.ok(html.includes('语义编排后续步骤拓扑'));
  assert.equal(html.includes('放大图谱'),false);
  assert.equal(html.includes('对象索引'),false);
  assert.equal((html.match(/class="moo-graph-node"/g)||[]).length,2);
});

test('graph nodes and the object index show only ontology names, never object codes or ids',()=>{
  const model={working:{objects:[{id:'object-private-id',key:'partner_code',name:'业务伙伴'}],relations:[]}};
  const html=render(React.createElement(ModelingGraph,{model,onObject(){}}));
  assert.ok(html.includes('业务伙伴'));
  assert.equal(html.includes('partner_code'),false);
  assert.equal(html.includes('object-private-id'),false);
});

test('cyclic and self relationships retain finite graph positions without overlapping nodes or dangling edges',()=>{
  const model={working:{objects:[{id:'a',key:'a',name:'对象甲'},{id:'b',key:'b',name:'对象乙'},{id:'c',key:'c',name:'对象丙'}],relations:[{from:'a',to:'b',name:'甲乙关系'},{from:'b',to:'a',name:'乙甲关系'},{from:'a',to:'a',name:'自身关系'},{from:'missing',to:'a',name:'不可用关系'}]}};
  const html=render(React.createElement(ModelingGraph,{model,onObject(){}}));
  assert.equal(/NaN|Infinity/.test(html),false);assert.equal(html.includes('aria-label="不可用关系'),false);
  const positions=[...html.matchAll(/transform="translate\((\d+),(\d+)\)"/g)].map(m=>m[1]+','+m[2]);
  assert.equal(positions.length,3);assert.equal(new Set(positions).size,3);assert.ok(html.includes('aria-label="自身关系 · 单向"'));
  const selfPath=html.match(/<g aria-label="自身关系 · 单向"[^>]*>.*?<path[^>]*d="([^"]+)"/)?.[1];assert.ok(selfPath);
  const coordinates=selfPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const nodeX=Number(html.match(/transform="translate\((\d+),\d+\)"[^>]*aria-label="对象甲"/)?.[1]);
  const nodeWidth=Number(html.match(/aria-label="对象甲".*?<rect[^>]*width="(\d+)"/)?.[1]);
  assert.ok(coordinates.filter((_,i)=>i%2===0).some(x=>x>nodeX+nodeWidth),'self relationship must route outside the opaque node rectangle');
});

test('business cycles and sibling relationships do not change the saved organization hierarchy',()=>{
  const objects=[{id:'root',key:'root',name:'父对象'},{id:'a',key:'a',name:'兄弟甲',parentId:'root'},{id:'b',key:'b',name:'兄弟乙',parentId:'root'}];
  for(const relations of [[{from:'b',to:'root',name:'返回父对象'}],[{from:'a',to:'b',name:'兄弟协作'}]]){
    const html=render(React.createElement(ModelingGraph,{model:{working:{objects,relations}},onObject(){}}));
    const x=name=>Number(html.match(new RegExp(`<g[^>]*transform="translate\\((\\d+),\\d+\\)"[^>]*aria-label="${name}"`))?.[1]);
    assert.equal(x('兄弟甲'),x('兄弟乙'));assert.ok(x('兄弟甲')>x('父对象'),'business links must not flatten or reparent saved hierarchy');
  }
});

test('relations between organization roots route outside the node column instead of through hierarchy links',()=>{
  const model={working:{objects:[{id:'a',key:'a',name:'根甲'},{id:'b',key:'b',name:'根乙'},{id:'c',key:'c',name:'甲子对象',parentId:'a'}],relations:[{from:'a',to:'b',name:'根间关系'}]}};
  const html=render(React.createElement(ModelingGraph,{model,onObject(){}}));
  const path=html.match(/<g aria-label="根间关系 · 单向"[^>]*>.*?<path[^>]*d="([^"]+)"/)?.[1];assert.ok(path);
  const coordinates=path.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const nodeX=Number(html.match(/transform="translate\((\d+),\d+\)"[^>]*aria-label="根甲"/)?.[1]);
  assert.ok(coordinates.filter((_,i)=>i%2===0).some(x=>x<nodeX),'root relation must use the outside lane away from parent-child links');
});

test('opposite saved relationships use distinct curves and number positions in both cyclic and hierarchical graphs',()=>{
  for(const objects of [[{id:'a',key:'a',name:'甲'},{id:'b',key:'b',name:'乙'}],[{id:'a',key:'a',name:'甲'},{id:'b',key:'b',name:'乙',parentId:'a'}]]){
    const html=render(React.createElement(ModelingGraph,{model:{working:{objects,relations:[{from:'a',to:'b',name:'去程'},{from:'b',to:'a',name:'回程'}]}},onObject(){}}));
    const group=name=>html.match(new RegExp(`<g aria-label="${name} · 单向"[^>]*>(.*?)</g>`))?.[1];
    const points=name=>group(name).match(/<path[^>]*d="([^"]+)"/)[1].match(/-?\d+(?:\.\d+)?/g).map(Number);
    const forward=points('去程'),back=points('回程'),reverse=[back[6],back[7],back[4],back[5],back[2],back[3],back[0],back[1]];
    assert.notDeepEqual(forward,reverse,'opposite definitions must not occupy one shared curve');
    const number=name=>group(name).match(/<text[^>]*x="([^"]+)" y="([^"]+)"/).slice(1);
    assert.notDeepEqual(number('去程'),number('回程'),'relationship numbers must not overprint');
  }
});
