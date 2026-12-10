import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
export {findDataElement,dataText,dataButton} from './data-component-driver.mjs';
export function semanticComponentDriver(){
 let active;const ui={Button:'button',Input:'input',Modal:'dialog',Icon:'span'};
 const react={...React,useState:(...a)=>active.useState(...a),useRef:(...a)=>active.useRef(...a),useEffect:(...a)=>active.useEffect(...a),useMemo:(factory,deps)=>active.useMemo(factory,deps),useContext:()=>ui};
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {SemanticDataExplorer} from './features/data/SemanticDataExplorer.tsx';export {ReleaseObjectExplorer,buildReleaseObjectPage} from './features/data/ReleaseObjectExplorer.tsx';export {DataCenterPage} from './features/data/DataCenterPage.tsx';export {DataMappingPanel} from './features/data/DataMappingPanel.tsx';export {MappingRunPanel,MappingRunDetails} from './features/data/MappingRunPanel.tsx';export {DataEventPanel} from './features/data/DataEventPanel.tsx';export {DataNotificationInbox} from './features/data/DataNotificationInbox.tsx';export {DataBackfillCenter} from './features/data/DataBackfillCenter.tsx';export {DataRunEvidencePanel} from './features/data/DataRunEvidencePanel.tsx';export {PlatformRecordsPanel} from './features/data/PlatformRecordsPanel.tsx';export {DataServiceWorkspace} from './features/data/DataServiceWorkspace.tsx';export {OntologyObjectDataPreview,SemanticObjectDataPreview,ReleaseObjectDataPreview} from './features/data/OntologyObjectDataPreview.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
 const previewDescendants=[compiled.exports.SemanticObjectDataPreview,compiled.exports.ReleaseObjectDataPreview].filter(Boolean);
 function mount(component,initialProps,{descendants=previewDescendants}={}){
  const slots=[],children=new Map();let cursor=0,dirty=true,tree,rawTree,props=initialProps,effects=[],mounted=true;
  const hooks={useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};const slot=slots[i];return[slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},useRef(initial){const i=cursor++;if(!slots[i])slots[i]={value:{current:initial}};return slots[i].value;},useEffect(run,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k]))){const slot={deps,run,cleanup:old?.cleanup};slots[i]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}},useMemo(factory,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k])))slots[i]={deps,value:factory()};return slots[i].value;}};
  function reconcile(){
   const seen=new Set();
   function expand(node,path){
    if(Array.isArray(node))return node.map((entry,index)=>expand(entry,path+'/'+(entry?.key??index)));
    if(!React.isValidElement(node))return node;
    if(descendants.includes(node.type)||descendants.includes(node.type?.name)){
     seen.add(path);let child=children.get(path);
     if(child?.type!==node.type||child.key!==node.key){child?.view.unmount();child={type:node.type,key:node.key,view:mount(node.type,node.props,{descendants})};children.set(path,child);}else child.view.render(node.props);
     return child.view.tree;
    }
    if(typeof node.type==='function')return node;
    return React.cloneElement(node,{children:expand(node.props.children,path+'/children')});
   }
   tree=expand(rawTree,'root');for(const [path,child]of children)if(!seen.has(path)){child.view.unmount();children.delete(path);}
  }
  function render(){dirty=false;cursor=0;active=hooks;try{rawTree=component(props);}finally{active=undefined;}const pending=effects;effects=[];for(const effect of pending)effect();reconcile();return tree;}
  function tick(){if(dirty)render();for(const child of children.values())child.view.tick();if(children.size)reconcile();}render();
  return{get tree(){return tree;},render(next=props){props=next;return render();},tick,replayEffects(){for(const slot of slots)slot?.cleanup?.();for(const slot of slots)if(slot?.run)slot.cleanup=slot.run();},async flush(){for(let i=0;i<100;i++){await Promise.resolve();tick();}return tree;},unmount(){mounted=false;for(const child of children.values())child.view.unmount();for(const slot of slots)slot?.cleanup?.();}};
 }
 return{...compiled.exports,mount};
}
