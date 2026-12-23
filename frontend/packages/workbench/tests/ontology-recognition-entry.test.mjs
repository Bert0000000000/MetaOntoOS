import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import {modelComponentDriver,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';

const driver=modelComponentDriver();
const collect=(tree,predicate,out=[])=>{
 if(Array.isArray(tree)){for(const item of tree)collect(item,predicate,out);return out;}
 if(!React.isValidElement(tree))return out;
 if(predicate(tree))out.push(tree);
 collect(tree.props.children,predicate,out);collect(tree.props.footer,predicate,out);
 return out;
};
const entry=tree=>collect(tree,element=>element.type==='button'&&element.props['data-ols']==='open-recognition');
const kernel=async()=>{
 const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
 const digest=await canonicalModelDigest(definition),record={definition,revision:1,status:'draft',digest};
 return {
  models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[{modelId:'供应模型',version:'1',digest,revision:1,status:'draft',active:false}],pagination:{page:1,pageSize:20,total:1,totalPages:1}}),
  model:async()=>record,
  activeModelOverview:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[]}),
 };
};

test('the nine-tab Studio exposes document recognition on its catalog and respects read-only access',async()=>{
 const api=await kernel();let opened=0;
 const view=driver.mount(driver.OntologyLifecycleStudio,{service:api,identityKey:'account-a',onOpenRecognition:()=>{opened++;}});
 try{
  await view.waitFor(tree=>entry(tree).length===1,{label:'catalog document recognition entry rendered'});
  assert.match(dataText(entry(view.tree)[0]),/上传文档识别/);
  assert.equal(entry(view.tree)[0].props['aria-label'],'上传文档识别','the decorative upload glyph must not leak into the accessible name');
  entry(view.tree)[0].props.onClick();
  assert.equal(opened,1,'the catalog entry requests the recognition overlay');
 }finally{view.unmount();}
 const readOnly=driver.mount(driver.OntologyLifecycleStudio,{service:api,identityKey:'account-a',canWrite:false,onOpenRecognition:()=>{}});
 try{
  await readOnly.flush();
  assert.equal(entry(readOnly.tree).length,0,'read-only users do not get an upload entry');
 }finally{readOnly.unmount();}
 const noService=driver.mount(driver.OntologyLifecycleStudio,{service:api,identityKey:'account-a'});
 try{
  await noService.flush();
  assert.equal(entry(noService.tree).length,0,'no entry is shown without a recognition implementation');
 }finally{noService.unmount();}
});

test('every formal recognition entry exposes the clean accessible name used by browser acceptance',async()=>{
 const source=await readFile(new URL('../src/features/ontology/kernel/OntologyLifecycleStudio.tsx',import.meta.url),'utf8');
 const buttons=[...source.matchAll(/<button\b[^>]*className="ols-btn ols-btn--recognition"[^>]*>/g)].map(match=>match[0]);
 assert.equal(buttons.length,3,'domain, catalog overview and concept headers each render a recognition entry');
 for(const button of buttons)assert.match(button,/aria-label="上传文档识别"/,'the exact role name must not include the visible decorative glyph');
});

test('opening recognition from the Studio keeps the authoring surface mounted and closes back to it',async()=>{
 const api=await kernel();
 const recognition={list:async()=>[],get:async()=>{throw Error('no task selected');}};
 const view=driver.mount(driver.OntologyCenterPage,{service:api,identityKey:'account-a',recognition});
 try{
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.OntologyLifecycleStudio),{label:'Studio mounted by the center'});
  const studio=findDataElement(view.tree,element=>element.type===driver.OntologyLifecycleStudio);
  assert.equal(typeof studio.props.onOpenRecognition,'function','the center wires its recognition overlay opener into the Studio');
  studio.props.onOpenRecognition();
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.RecognitionToolPanel),{label:'recognition overlay mounted over the Studio'});
  const panel=findDataElement(view.tree,element=>element.type===driver.RecognitionToolPanel);
  assert.equal(panel.props.service,recognition,'the real recognition service is wired to the overlay');
  assert.equal(panel.props.kernel,api,'adoption and publishing still use the real kernel');
  assert.ok(findDataElement(view.tree,element=>element.type===driver.OntologyLifecycleStudio),'the authoring Studio remains mounted so an unsaved draft is not discarded');
  assert.equal(findDataElement(view.tree,element=>element.type===driver.OntologyModelWorkspace).props.initialRecognitionOpen,false,'normal Studio entry does not activate the legacy workbench route');
  panel.props.onClose();
  await view.waitFor(tree=>!findDataElement(tree,element=>element.type===driver.RecognitionToolPanel),{label:'recognition overlay closed back to the Studio'});
  assert.ok(findDataElement(view.tree,element=>element.type===driver.OntologyLifecycleStudio));
  assert.equal(typeof findDataElement(view.tree,element=>element.type===driver.OntologyLifecycleStudio).props.onOpenRecognition,'function');
 }finally{view.unmount();}
});

test('without a recognition service the Studio falls back to the host supplied opener',async()=>{
 const api=await kernel();let opened=0;
 const view=driver.mount(driver.OntologyCenterPage,{service:api,identityKey:'account-a',onOpenRecognition:()=>{opened++;}});
 try{
  await view.waitFor(tree=>!!findDataElement(tree,element=>element.type===driver.OntologyLifecycleStudio),{label:'Studio mounted with a host supplied opener'});
  const studio=findDataElement(view.tree,element=>element.type===driver.OntologyLifecycleStudio);
  assert.equal(typeof studio.props.onOpenRecognition,'function');
  studio.props.onOpenRecognition();
  assert.equal(opened,1);
  await view.flush();
  assert.equal(findDataElement(view.tree,element=>element.type===driver.RecognitionToolPanel),null,'no local overlay is fabricated without a service');
 }finally{view.unmount();}
});
