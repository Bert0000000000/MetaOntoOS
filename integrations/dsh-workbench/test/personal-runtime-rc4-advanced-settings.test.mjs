import test from 'node:test';
import assert from 'node:assert/strict';
import {expandAdvancedSettings,expandModelOptions} from '../verification/personal-runtime/browser.mjs';

function rc4Editor(initialExpanded) {
 let expanded=initialExpanded;const calls=[];
 const toggle={
  async count(){return 1;},
  async getAttribute(name){assert.equal(name,'aria-expanded');return String(expanded);},
  async click(){calls.push('高级设置');assert.equal(expanded,false,'only a collapsed section may be toggled');expanded=true;},
 };
 return {
  calls,
  get expanded(){return expanded;},
  editor:{
   getByRole(role,options){assert.equal(role,'button');assert.deepEqual(options,{name:'高级设置',exact:true});return toggle;},
   locator(selector){assert.equal(selector,'summary');return {filter(){throw new Error('legacy summary must not be consulted when rc.4 heading exists');}};},
  },
 };
}

test('rc.4 advanced provider settings expand by their official aria-expanded control',async()=>{
 const state=rc4Editor(false);
 await expandAdvancedSettings(state.editor);
 assert.equal(state.expanded,true);
 assert.deepEqual(state.calls,['高级设置']);
});

test('rc.4 advanced provider settings that are already expanded are not collapsed',async()=>{
 const state=rc4Editor(true);
 await expandAdvancedSettings(state.editor);
 assert.equal(state.expanded,true);
 assert.deepEqual(state.calls,[]);
});

test('older shells still fall back to the legacy custom settings summary',async()=>{
 const calls=[];
 const legacy={
  filter(options){assert.deepEqual(options,{hasText:'自定义设置'});return legacy;},
  async count(){return 1;},
  async click(){calls.push('自定义设置');},
 };
 const editor={
  getByRole(role,options){assert.equal(role,'button');assert.deepEqual(options,{name:'高级设置',exact:true});return {async count(){return 0;}};},
  locator(selector){assert.equal(selector,'summary');return legacy;},
 };
 await expandAdvancedSettings(editor);
 assert.deepEqual(calls,['自定义设置']);
});

test('a provider editor with neither supported settings section fails explicitly',async()=>{
 const editor={
  getByRole(){return {async count(){return 0;}};},
  locator(selector){assert.equal(selector,'summary');return {filter(){return {async count(){return 0;}};}};},
 };
 await assert.rejects(()=>expandAdvancedSettings(editor),/缺少可展开的设置区域/);
});

function rc4ModelRow(initialExpanded) {
 let expanded=initialExpanded;const calls=[];
 const toggle={
  async count(){return 1;},
  async getAttribute(name){assert.equal(name,'aria-expanded');return String(expanded);},
  async click(){calls.push('模型选项 1');assert.equal(expanded,false,'only a folded model row may be toggled');expanded=true;},
 };
 return {
  calls,
  get expanded(){return expanded;},
  editor:{
   getByRole(role,options){assert.equal(role,'button');assert.deepEqual(options,{name:'模型选项 1',exact:true});return toggle;},
  },
 };
}

test('rc.4 existing provider model rows expand before editing their model ID',async()=>{
 const state=rc4ModelRow(false);
 await expandModelOptions(state.editor);
 assert.equal(state.expanded,true);
 assert.deepEqual(state.calls,['模型选项 1']);
});

test('rc.4 model rows that are already expanded are not collapsed',async()=>{
 const state=rc4ModelRow(true);
 await expandModelOptions(state.editor);
 assert.equal(state.expanded,true);
 assert.deepEqual(state.calls,[]);
});

test('shells without a folded model-row control keep their original model fields',async()=>{
 const editor={
  getByRole(role,options){assert.equal(role,'button');assert.deepEqual(options,{name:'模型选项 1',exact:true});return {async count(){return 0;}};},
 };
 await expandModelOptions(editor);
});
