import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
export {findDataElement,dataText,dataButton} from './data-component-driver.mjs';
/** Host-provided workbench primitives rendered as plain elements so event handlers stay testable. */
const fakeUI={Button:'button',Input:'input',Modal:'dialog',Icon:'span',};
export const modelUI=fakeUI;
export function modelComponentDriver(){
 let active;
 const react={...React,
  useState:(...a)=>active.useState(...a),
  useRef:(...a)=>active.useRef(...a),
  useEffect:(...a)=>active.useEffect(...a),
  useLayoutEffect:(...a)=>active.useEffect(...a),
  useContext:()=>fakeUI,
  useMemo:(factory,deps)=>active.useMemo(factory,deps),
  useCallback:(fn,deps)=>active.useMemo(()=>fn,deps),
  useReducer:(reducer,initial)=>{const [state,setState]=active.useState(initial);return[state,action=>setState(previous=>reducer(previous,action))];},
  useId:()=>active.useId(),
 };
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {OntologyModelWorkspace} from './features/ontology/kernel/OntologyModelWorkspace.tsx';export {OntologyWorkbenchEditor} from './features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx';export {ObjectDirectoryPage} from './features/ontology/kernel/workbench/ObjectDirectoryPage.tsx';export {MemoryObjectDraftStore} from './features/ontology/kernel/workbench/model-draft-store.ts';export {DefinitionsPage} from './features/ontology/kernel/workbench/sections/DefinitionsPage.tsx';export {SemanticsPage} from './features/ontology/kernel/workbench/sections/SemanticsPage.tsx';export {ActionsFlowsPage} from './features/ontology/kernel/workbench/sections/ActionsFlowsPage.tsx';export {BindingsPage} from './features/ontology/kernel/workbench/sections/BindingsPage.tsx';export {ReleasesPage} from './features/ontology/kernel/workbench/sections/ReleasesPage.tsx';export {RecordEditorDialog,DeleteRecordDialog,LegacyReleaseArchive} from './features/ontology/kernel/workbench/workbench-dialogs.tsx';export {RecognitionToolPanel} from './features/ontology/kernel/workbench/RecognitionToolPanel.tsx';export {ModelDefinitionEditor} from './features/ontology/kernel/ModelDefinitionEditor.tsx';export {RelationTypeEditor} from './features/ontology/kernel/RelationTypeEditor.tsx';export {ModelVersionDirectory} from './features/ontology/kernel/ModelVersionDirectory.tsx';export {ModelVersionCompare} from './features/ontology/kernel/ModelVersionCompare.tsx';export {ObjectTypeDirectory} from './features/ontology/kernel/ObjectTypeDirectory.tsx';export {OntologyCenterPage} from './features/ontology/kernel/OntologyCenterPage.tsx';export {OntologyLifecycleStudio} from './features/ontology/kernel/OntologyLifecycleStudio.tsx';export {ObjectEditor} from './features/ontology/ObjectEditor.tsx';export {PropertyEditor} from './features/ontology/PropertyEditor.tsx';export {ObjectCreation} from './features/ontology/ObjectCreation.tsx';export {ObjectDraftInbox} from './features/ontology/ObjectDraftInbox.tsx';export {BindingsPanel,BindingForm,FunctionForm,RulesFunctionsPanel,RuleForm,SemanticForm,SemanticsPanel} from './features/ontology/kernel/OntologyStudioCollections.tsx';export {PropertyContractPanel} from './features/ontology/kernel/OntologyModelingPanels.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?react:require(name),compiled,compiled.exports);
  function mount(component,initialProps){
  const slots=[];let cursor=0,dirty=true,tree,props=initialProps,effects=[],mounted=true,id=0;
  const hooks={
   useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};const slot=slots[i];return[slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},
   useRef(initial){const i=cursor++;if(!slots[i])slots[i]={value:{current:initial}};return slots[i].value;},
   useEffect(run,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k]))){const slot={deps,cleanup:old?.cleanup};slots[i]=slot;effects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}},
   useMemo(factory,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps[k])))slots[i]={deps,value:factory()};return slots[i].value;},
   useId(){const i=cursor++;if(!slots[i])slots[i]={value:'model-test-'+(++id)};return slots[i].value;},
  };
  /* Most workbench tests deliberately mount shallow function elements and inspect their props
   * (for example OntologyCard.summary). The lifecycle studio's extracted modeling panels are the
   * exception: assertions must exercise the real rows, selects and dialogs they render. Expand only
   * those panels, giving each component instance its own hook slots while preserving every other
   * function element exactly as before. */
  // Stateless overview components are expanded too: their real native buttons and guidance must be
  // observable in the rendered tree so entry-point and onboarding tests click the actual controls.
  const panelNames=new Set(['PanelDialog','PropertyFormFields','PropertyContractPanel','ObjectProperties','InterfaceProperties','RoleContractDialog','RelationsPanel','ActionsPanel','OverviewDemoStats','StudioOnboardingHint']);
  const instances=new Map();let panelEffects=[];
  const panelHooks=inst=>({
   useState(initial){const i=inst.index++;if(!(i in inst.hooks))inst.hooks[i]={value:typeof initial==='function'?initial():initial};const slot=inst.hooks[i];return[slot.value,next=>{const value=typeof next==='function'?next(slot.value):next;if(mounted&&!Object.is(slot.value,value)){slot.value=value;dirty=true;}}];},
   useRef(initial){const i=inst.index++;if(!(i in inst.hooks))inst.hooks[i]={value:{current:initial}};return inst.hooks[i].value;},
   useEffect(run,deps){const i=inst.index++,old=inst.hooks[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps?.[k]))){const slot={deps,cleanup:old?.cleanup};inst.hooks[i]=slot;panelEffects.push(()=>{slot.cleanup?.();slot.cleanup=run();});}},
   useMemo(factory,deps){const i=inst.index++,old=inst.hooks[i];if(!old||!deps||deps.some((v,k)=>!Object.is(v,old.deps?.[k])))inst.hooks[i]={deps,value:factory()};return inst.hooks[i].value;},
   useId(){const i=inst.index++;if(!(i in inst.hooks))inst.hooks[i]={value:'model-panel-test-'+(++id)};return inst.hooks[i].value;},
  });
  function expand(node,path){
   if(Array.isArray(node))return node.map((child,index)=>expand(child,path+'/'+(child?.key!==null&&child?.key!==undefined?'k:'+String(child.key):index)));
   if(!React.isValidElement(node))return node;
   if(typeof node.type==='function'){
    if(!panelNames.has(node.type.name))return node;
    let inst=instances.get(path);
    if(!inst||inst.type!==node.type){inst={type:node.type,hooks:[],index:0};instances.set(path,inst);}
    inst.index=0;
    const saved=active;active=panelHooks(inst);
    let output;
    try{output=node.type(node.props);}finally{active=saved;}
    return expand(output,path);
   }
   const nextChildren=node.props?.children===undefined?node.props?.children:expand(node.props.children,path);
   const nextFooter=node.props?.footer===undefined?node.props?.footer:expand(node.props.footer,path+'/footer');
   if(nextChildren===node.props?.children&&nextFooter===node.props?.footer)return node;
   const next={};if(nextChildren!==node.props?.children)next.children=nextChildren;if(nextFooter!==node.props?.footer)next.footer=nextFooter;
   return React.cloneElement(node,next);
  }
  function render(){dirty=false;cursor=0;active=hooks;try{tree=component(props);}finally{active=undefined;}tree=expand(tree,'root');const pending=effects;effects=[];for(const effect of pending)effect();const panelPending=panelEffects;panelEffects=[];for(const effect of panelPending)effect();return tree;}render();
  async function waitFor(condition,{timeoutMs=5000,label='component condition'}={}){
   const deadline=performance.now()+timeoutMs;
   while(mounted){
    if(dirty)render();
    if(condition(tree))return tree;
    const remaining=deadline-performance.now();
    if(remaining<=0)throw Error('Timed out waiting for '+label);
    await new Promise(resolve=>setTimeout(resolve,Math.min(5,remaining)));
   }
   throw Error('Component unmounted while waiting for '+label);
  }
  return{get tree(){return tree;},render(next=props){props=next;return render();},waitFor,async flush(){for(let i=0;i<100;i++){await new Promise(resolve=>setImmediate(resolve));if(dirty)render();}return tree;},unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();for(const inst of instances.values())for(const slot of inst.hooks){if(typeof slot?.cleanup==='function'){try{slot.cleanup();}catch{}}}}};
 }
 return{...compiled.exports,mount};
}
