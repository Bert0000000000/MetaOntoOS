import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {dataButton,dataText} from './data-component-driver.mjs';

// OntologyPage reads window in navigation effects; this fixture keeps those
// effects inert while exercising the real component state and handlers.
function installWindow(t){
 const original=globalThis.window;
 const storage=new Map();
 globalThis.window={location:{hash:'',pathname:'/',search:''},addEventListener(){},removeEventListener(){},dispatchEvent(){},history:{replaceState(){}},sessionStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)},confirm:()=>true};
 t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original;});
}
function ontologyDriver(){
 let active;
 const ui={Button:'button',Input:'input',Modal:'dialog',Icon:'span'};
 const react={...React,
  useState:(...args)=>active.useState(...args),
  useRef:(...args)=>active.useRef(...args),
  useEffect:(...args)=>active.useEffect(...args),
  useMemo:(...args)=>active.useMemo(...args),
  useContext:()=>ui,
 };
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {OntologyPage} from './features/ontology/OntologyPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
 function mount(component,initialProps){
  const slots=[];let cursor=0,dirty=true,tree,props=initialProps,effects=[],mounted=true;
  const hooks={
   useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};const slot=slots[i];return[slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},
   useRef(initial){const i=cursor++;if(!slots[i])slots[i]={value:{current:initial}};return slots[i].value;},
   useEffect(run,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k]))){const slot={deps,run,cleanup:old?.cleanup};slots[i]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}},
   useMemo(run,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k])))slots[i]={value:run(),deps};return slots[i].value;},
  };
  function render(){dirty=false;cursor=0;active=hooks;try{tree=component(props);}finally{active=undefined;}const pending=effects;effects=[];for(const effect of pending)effect();return tree;}
  render();
  return {get tree(){return tree;},render(next=props){props=next;return render();},async flush(){for(let i=0;i<60;i++){await Promise.resolve();if(dirty)render();}return tree;},unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();}};
 }
 return {...compiled.exports,mount};
}
const model={schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
const snapshot={schemaVersion:1,revision:5,updatedAt:'2026-11-04T00:00:00.000Z',source:'database',model};
const status={configured:true,source:'pg-bootstrap',revision:5,digest:'a'.repeat(64),pending:2,inSync:false,hasRevision:false};
const synced={configured:true,source:'neo4j',revision:5,digest:'a'.repeat(64),pending:0,inSync:true,hasRevision:true};
const d=ontologyDriver();
test('unpublished revision shows guidance beside the publish action and refreshes after publishing',async t=>{
 installWindow(t);
 const responses=[status,synced];let publishes=0;
 const service={load:async()=>snapshot,mirrorStatus:async()=>responses.shift(),publishToKernel:async revision=>{publishes++;return{published:true,already:false,modelId:'local',version:String(revision),revision,digest:'a'.repeat(64)};}};
 const v=d.mount(d.OntologyPage,{service,draftService:{list:async()=>[]},modeling:{},sessionId:'mirror'});await v.flush();
 assert.match(dataText(v.tree),/当前修订 5 尚未发布到语义内核，数据中心\/应用中心暂不可见/);
 const publish=dataButton(v.tree,'发布模型到语义内核');assert.ok(publish);publish.props.onClick();await v.flush();
 assert.equal(publishes,1);
 assert.match(dataText(v.tree),/已发布到语义内核（修订 5）/);
 assert.equal(dataButton(v.tree,'发布模型到语义内核'),null,'the guidance must disappear once the mirror reports in sync');
 v.unmount();
});
test('read-only readers see the reason but never the publish action',async t=>{
 installWindow(t);
 const service={load:async()=>snapshot,mirrorStatus:async()=>status,publishToKernel:async()=>{throw Error('must not publish');}};
 const v=d.mount(d.OntologyPage,{service,draftService:{list:async()=>[]},modeling:{},sessionId:'readonly',readonly:true});await v.flush();
 assert.match(dataText(v.tree),/尚未发布到语义内核/);
 assert.equal(dataButton(v.tree,'发布模型到语义内核'),null);
 v.unmount();
});
test('a browser-local model without a configured kernel shows no misleading publish gap',async t=>{
 installWindow(t);
 const service={load:async()=>snapshot,mirrorStatus:async()=>({configured:false,source:'none',revision:5,digest:null,pending:0,inSync:false,hasRevision:false}),publishToKernel:async()=>{throw Error('must not publish');}};
 const v=d.mount(d.OntologyPage,{service,draftService:{list:async()=>[]},modeling:{},sessionId:'local'});await v.flush();
 assert.equal(dataText(v.tree).includes('尚未发布到语义内核'),false);
 v.unmount();
});
