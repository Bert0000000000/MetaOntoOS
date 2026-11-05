import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {countDataElements,dataText,findDataElement} from './data-component-driver.mjs';

// Phase 1 Task 1.7 archive skeleton: the explicit archive entry renders the legacy model summary
// read-only. This is a component test (state/effects are scheduled deterministically), not browser
// acceptance; the 410 on the write APIs is covered by backend/tests/api.test.ts.

function archiveDriver(){
  let active;
  const react={...React,useState:(...args)=>active.useState(...args),useEffect:(...args)=>active.useEffect(...args)};
  const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
  const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {LegacyArchivePage,summarizeLegacyArchive} from './features/ontology/archive/LegacyArchivePage.tsx';export {isLegacyArchiveHash,legacyArchiveHref,LEGACY_ARCHIVE_HASH} from './features/ontology/archive/archive-link.ts';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
  const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
  function mount(component,initialProps){
    const slots=[];let cursor=0,dirty=true,tree,props=initialProps,effects=[],mounted=true;
    const hooks={
      useState(initial){const index=cursor++;if(!slots[index])slots[index]={value:typeof initial==='function'?initial():initial};const slot=slots[index];return[slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},
      useEffect(run,deps){const index=cursor++,old=slots[index];if(!old||!deps||deps.some((value,i)=>!Object.is(value,old.deps[i]))){const slot={deps,cleanup:old?.cleanup};slots[index]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}},
    };
    function render(){dirty=false;cursor=0;active=hooks;try{tree=component(props);}finally{active=undefined;}const pending=effects;effects=[];for(const effect of pending)effect();return tree;}
    render();
    return {get tree(){return tree;},render(next=props){props=next;return render();},async flush(){for(let i=0;i<40;i++){await Promise.resolve();if(dirty)render();}return tree;},unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();}};
  }
  return {...compiled.exports,mount};
}

const object=(id,name,properties)=>({id,name,key:id.replace(/-/g,'_'),parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties});
const model={
  schemaVersion:2,
  working:{
    objects:[
      object('object-a','设备',[{id:'p-name',name:'名称',key:'name',type:'string',origin:'source',required:true,description:''},{id:'p-since',name:'生效日',key:'since',type:'date',origin:'source',required:false,description:''}]),
      object('object-b','业务伙伴',[{id:'p-code',name:'编码',key:'code',type:'string',origin:'source',required:true,description:''}]),
    ],
    relations:[{id:'relation-a',from:'object-a',to:'object-b'}],
    actions:[{id:'action-a'}],flows:[{id:'flow-a'}],bindings:[{id:'binding-a'}],
    rules:[{id:'rule-a'},{id:'rule-b'}],identityRules:[{id:'identity-a'}],valueRules:[{id:'value-a'},{id:'value-b'}],
    measures:[],
  },
  semantics:{items:[{id:'semantic-a',versions:[{version:'1.0',snapshot:{kind:'term',name:'设备'}}]},{id:'semantic-b',versions:[]}]},
  releases:[
    {version:'1.0',objectId:'object-a',publication:'formal',publishedAt:'2026-10-01T00:00:00.000Z',snapshot:{}},
    {version:'0.9',publication:'imported',snapshot:{}},
  ],
  sources:[{id:'source-a',name:'本地数据源'}],
};
const snapshot={schemaVersion:1,revision:7,updatedAt:'2026-11-01T00:00:00.000Z',source:'database',model};
const drafts=[
  {id:'d1',revision:0,status:'draft',step:1,maxStep:1,createdAt:'',updatedAt:'',completionRequested:false,data:{}},
  {id:'d2',revision:0,status:'completed',step:4,maxStep:4,createdAt:'',updatedAt:'',completionRequested:true,data:{}},
  {id:'d3',revision:0,status:'removed',step:2,maxStep:2,createdAt:'',updatedAt:'',completionRequested:false,data:{}},
];
const tasks=[{id:'t1',status:'ready'},{id:'t2',status:'running'}];

test('archive page renders the legacy model summary read-only with no write control',async t=>{
  const d=archiveDriver(),v=d.mount(d.LegacyArchivePage,{service:{load:async()=>structuredClone(snapshot)},draftService:{list:async()=>structuredClone(drafts)},recognition:{list:async()=>structuredClone(tasks)}});
  try{
    await v.flush();
    const text=dataText(v.tree);
    assert.match(text,/旧建模归档/);
    assert.match(text,/只读归档：既有建模的用户写入通道已冻结/);
    assert.match(text,/当前归档修订 7/);
    // Summary counts from the real snapshot (33-object production shape is summarized the same way).
    for(const [label,value] of [['业务对象','2'],['对象属性','3'],['关系类型','1'],['动作','1'],['编排','1'],['数据源绑定','1'],['规则','2'],['身份规则','1'],['取值规则','2'],['语义','2'],['对象级发布','2'],['来源','1'],['创建草稿','3'],['识别任务','2']])
      assert.match(text,new RegExp(label+'\\s*'+value),`${label} count`);
    // Archive-only evidence: object releases, drafts and recognition task statuses.
    assert.match(text,/1\.0 · object-a · formal · 2026-10-01/);
    assert.match(text,/0\.9 · 整模型 · imported/);
    assert.match(text,/共 3 份：draft 1 \/ completed 1 \/ removed 1/);
    assert.match(text,/共 2 个：parsed 0 \/ running 1 \/ ready 1/);
    // Export/consistency explanation, not a write action.
    assert.match(text,/导出与一致性清单/);
    assert.match(text,/表行数、digest/);
    // No write control at all: no buttons, inputs, selects or textareas; no click handlers.
    for(const type of ['button','input','select','textarea'])assert.equal(countDataElements(v.tree,element=>element.type===type),0,`no ${type}`);
    assert.equal(countDataElements(v.tree,element=>typeof element.props?.onClick==='function'),0,'no click handlers');
  }finally{v.unmount();}
});

test('archive page reports unreadable archives and stays read-only',async t=>{
  const d=archiveDriver(),v=d.mount(d.LegacyArchivePage,{service:{load:async()=>{throw new Error('归档数据库不可用');}},draftService:{list:async()=>[]}});
  try{
    await v.flush();
    const text=dataText(v.tree);
    assert.match(text,/归档数据读取失败：归档数据库不可用/);
    assert.equal(countDataElements(v.tree,element=>element.type==='button'),0);
    const alert=findDataElement(v.tree,element=>element.props?.role==='alert');
    assert.ok(alert,'failure must be announced');
  }finally{v.unmount();}
});

test('empty archives state their emptiness instead of inventing records',async t=>{
  const d=archiveDriver(),empty={schemaVersion:1,revision:0,updatedAt:'2026-10-14T01:00:00.000Z',source:'database',model:{schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]}};
  const v=d.mount(d.LegacyArchivePage,{service:{load:async()=>structuredClone(empty)},draftService:{list:async()=>[]}});
  try{
    await v.flush();
    const text=dataText(v.tree);
    assert.match(text,/没有对象级发布记录/);
    assert.match(text,/没有创建草稿记录/);
    assert.match(text,/没有识别任务记录/);
    assert.match(text,/当前归档修订 0/);
  }finally{v.unmount();}
});

test('summarizeLegacyArchive is a pure count of the archived snapshot',()=>{
  const d=archiveDriver(),summary=d.summarizeLegacyArchive(snapshot,drafts,tasks);
  assert.deepEqual(summary,{revision:7,updatedAt:'2026-11-01T00:00:00.000Z',objects:2,properties:3,relations:1,actions:1,flows:1,bindings:1,rules:2,identityRules:1,valueRules:2,semantics:2,releases:2,sources:1,drafts:3,recognitionTasks:2});
  // Missing legacy definition collections normalize to empty counts instead of throwing.
  const legacy={schemaVersion:1,revision:3,updatedAt:'2026-10-01T00:00:00.000Z',source:'database',model:{schemaVersion:2,working:{objects:[]},semantics:{items:[]},releases:[]}};
  assert.deepEqual(d.summarizeLegacyArchive(legacy,[],[]),{revision:3,updatedAt:'2026-10-01T00:00:00.000Z',objects:0,properties:0,relations:0,actions:0,flows:0,bindings:0,rules:0,identityRules:0,valueRules:0,semantics:0,releases:0,sources:0,drafts:0,recognitionTasks:0});
});

test('only the explicit archive hash opens the archive entry',()=>{
  const d=archiveDriver();
  assert.equal(d.LEGACY_ARCHIVE_HASH,'#ontology-archive');
  assert.equal(d.legacyArchiveHref(),'#ontology-archive');
  for(const hash of ['#ontology-archive','#ontology-archive?mode=readonly','#ontology-archive#releases',' #ontology-archive '])assert.equal(d.isLegacyArchiveHash(hash),true,hash);
  for(const hash of ['','#ontology-recognition=task-1','#ontology-object=object-a','#ontology-archived','#application-proposal=x',undefined,null])assert.equal(d.isLegacyArchiveHash(hash),false,String(hash));
});
