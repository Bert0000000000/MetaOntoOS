import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
export {findDataElement,dataText,dataButton} from './data-component-driver.mjs';
export function semanticComponentDriver(){
 let active;const ui={Button:'button',Input:'input',Modal:'dialog',Icon:'span'};
 const react={...React,useState:(...a)=>active.useState(...a),useRef:(...a)=>active.useRef(...a),useEffect:(...a)=>active.useEffect(...a),useContext:()=>ui};
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {SemanticDataExplorer} from './features/data/SemanticDataExplorer.tsx';export {DataCenterPage} from './features/data/DataCenterPage.tsx';export {DataMappingPanel} from './features/data/DataMappingPanel.tsx';export {MappingRunPanel,MappingRunDetails} from './features/data/MappingRunPanel.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
 function mount(component,initialProps){
  const slots=[];let cursor=0,dirty=true,tree,props=initialProps,effects=[],mounted=true;
  const hooks={useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};const slot=slots[i];return[slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},useRef(initial){const i=cursor++;if(!slots[i])slots[i]={value:{current:initial}};return slots[i].value;},useEffect(run,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k]))){const slot={deps,cleanup:old?.cleanup};slots[i]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}}};
  function render(){dirty=false;cursor=0;active=hooks;try{tree=component(props);}finally{active=undefined;}const pending=effects;effects=[];for(const effect of pending)effect();return tree;}render();
  return{get tree(){return tree;},render(next=props){props=next;return render();},async flush(){for(let i=0;i<100;i++){await Promise.resolve();if(dirty)render();}return tree;},unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();}};
 }
 return{...compiled.exports,mount};
}
