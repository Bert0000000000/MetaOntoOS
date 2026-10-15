import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createOntologySeed} from '../src/services/ontology-service.ts';

const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const {buildSync}=integrationRequire('esbuild');
const bundle=buildSync({stdin:{contents:`export { OntologyPage } from './features/ontology/OntologyPage.tsx';export { WorkbenchUIProvider } from './ui/WorkbenchUI.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {OntologyPage,WorkbenchUIProvider}=compiled.exports;
const ui={Button:({variant,size,icon,...props})=>React.createElement('button',props),Input:props=>React.createElement('input',props),Modal:({children})=>React.createElement('div',null,children)};

test('remounting object and property buffers preserves input behind explicit resume without suppressing the composer',()=>{
  const object=createOntologySeed().working.objects[0],originalWindow=globalThis.window;
  try{
    for(const [kind,value] of [['object',object],['property',object.properties[0]]]){
      const edit={kind,value:{...value,name:'保留的未提交名称'},base:value,isNew:false,revision:1,...(kind==='property'?{ownerId:object.id}:{})};
      const raw=JSON.stringify(edit),key='metaontoos-ontology-edit-buffer-v1:remount';
      const values=new Map([[key,raw]]);
      globalThis.window={sessionStorage:{getItem:key=>values.get(key)??null}};
      const html=renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},React.createElement(OntologyPage,{service:{},draftService:{},modeling:{},sessionId:'remount'})));
      assert.ok(html.includes('data-metaontoos-editing="false"'),'a retained draft must not suppress the official composer on remount');
      assert.ok(html.includes('保留的未提交名称'));
      assert.ok(html.includes('继续对象或属性编辑'));
      assert.equal(values.get(key),raw,'remount must not discard or rewrite the draft');
    }
  }finally{if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow;}
});
