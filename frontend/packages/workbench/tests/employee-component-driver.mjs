import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';

/** Execute the actual compiled component handlers/effects with deterministic hook scheduling.
 * This is a focused source/event driver, not DOM or browser acceptance. */
export function employeeComponentDriver(){
 let active;
 const ui={Button:'button',Input:'input',Modal:'dialog',Icon:'span'};
 const react={...React,useState:(...args)=>active.useState(...args),useRef:(...args)=>active.useRef(...args),useEffect:(...args)=>active.useEffect(...args),useContext:()=>ui};
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:`export * from './features/ai/AiHubPage.tsx'; export * from './features/ai/employees/EmployeeDetail.tsx'; export * from './features/ai/runs/RunWorkspace.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
 function mount(component,initialProps){
  const slots=[];let cursor=0,dirty=true,tree,props=initialProps,effects=[];
  const hooks={
   useState(initial){const index=cursor++;if(!slots[index])slots[index]={value:typeof initial==='function'?initial():initial};const slot=slots[index];return [slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},
   useRef(initial){const index=cursor++;if(!slots[index])slots[index]={value:{current:initial}};return slots[index].value;},
   useEffect(run,deps){const index=cursor++,old=slots[index];if(!old||!deps||deps.some((v,i)=>!Object.is(v,old.deps[i]))){const slot={deps,cleanup:old?.cleanup};slots[index]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}}
  };
  function render(){dirty=false;cursor=0;active=hooks;try{tree=component(props);}finally{active=undefined;}const pending=effects;effects=[];for(const effect of pending)effect();return tree;}
  render();
  return {get tree(){return tree;},render(next=props){props=next;return render();},async flush(){for(let i=0;i<40;i++){await Promise.resolve();if(dirty)render();}return tree;},unmount(){for(const slot of slots)slot?.cleanup?.();}};
 }
 return {...compiled.exports,mount};
}
export function findEmployeeElement(tree,predicate){
 if(Array.isArray(tree)){for(const item of tree){const found=findEmployeeElement(item,predicate);if(found)return found;}return null;}
 if(!React.isValidElement(tree))return null;if(predicate(tree))return tree;return findEmployeeElement(tree.props.children,predicate);
}
export const employeeComponent=(tree,name)=>findEmployeeElement(tree,e=>e.type?.name===name);
export const employeeButton=(tree,label)=>findEmployeeElement(tree,e=>e.type==='button'&&e.props.children===label);
export function deferredEmployeeResult(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
