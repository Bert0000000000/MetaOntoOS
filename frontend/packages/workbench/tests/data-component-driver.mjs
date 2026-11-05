import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';

/** Runs the compiled production handlers and effects with deterministic hook scheduling.
 * This is a component event test, not browser acceptance. */
export function dataComponentDriver(){
  let active,id=0;
  const ui={Button:'button',Input:'input',Modal:'dialog',Icon:'span'};
  const react={...React,useState:(...args)=>active.useState(...args),useRef:(...args)=>active.useRef(...args),useEffect:(...args)=>active.useEffect(...args),useId:()=>active.useRef('data-test-'+(++id)).current,useContext:()=>ui};
  const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
  const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:`export {DataPage} from './features/data/DataPage.tsx'; export {DataAssetEditor} from './features/data/DataAssetEditor.tsx'; export {DataRegistrationPanel} from './features/data/DataRegistrationPanel.tsx'; export {DataAddWizard} from './features/data/DataAddWizard.tsx'; export {DataImpactPanel} from './features/data/DataImpactPanel.tsx'; export {DataColumnarPanel} from './features/data/DataColumnarPanel.tsx'; export {DataCenterModelImpact} from './features/data/ModelImpactSummary.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
  const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
  function mount(component,initialProps){
    const slots=[];let cursor=0,dirty=true,tree,props=initialProps,effects=[],mounted=true;
    const hooks={
      useState(initial){const index=cursor++;if(!slots[index])slots[index]={value:typeof initial==='function'?initial():initial};const slot=slots[index];return [slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},
      useRef(initial){const index=cursor++;if(!slots[index])slots[index]={value:{current:initial}};return slots[index].value;},
      useEffect(run,deps){const index=cursor++,old=slots[index];if(!old||!deps||deps.some((value,i)=>!Object.is(value,old.deps[i]))){const slot={deps,cleanup:old?.cleanup};slots[index]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}},
    };
    function render(){dirty=false;cursor=0;active=hooks;try{tree=component(props);}finally{active=undefined;}const pending=effects;effects=[];for(const effect of pending)effect();return tree;}
    render();
    return {get tree(){return tree;},render(next=props){props=next;return render();},async flush(){for(let i=0;i<40;i++){await Promise.resolve();if(dirty)render();}return tree;},unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();}};
  }
  return {...compiled.exports,mount};
}
export function findDataElement(tree,predicate){
  if(Array.isArray(tree)){for(const item of tree){const found=findDataElement(item,predicate);if(found)return found;}return null;}
  if(!React.isValidElement(tree))return null;
  if(predicate(tree))return tree;
  return findDataElement(tree.props.children,predicate)||findDataElement(tree.props.footer,predicate);
}
export function countDataElements(tree,predicate){
  if(Array.isArray(tree))return tree.reduce((count,item)=>count+countDataElements(item,predicate),0);
  if(!React.isValidElement(tree))return 0;
  return (predicate(tree)?1:0)+countDataElements(tree.props.children,predicate)+countDataElements(tree.props.footer,predicate);
}
export function dataText(tree){
  if(Array.isArray(tree))return tree.map(dataText).join('');
  if(React.isValidElement(tree))return dataText(tree.props.children)+dataText(tree.props.footer);
  return typeof tree==='string'||typeof tree==='number'?String(tree):'';
}
export const dataButton=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element)===label);
