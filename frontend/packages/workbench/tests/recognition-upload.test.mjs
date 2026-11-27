import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataButton,dataText,findDataElement} from './model-workspace-component-driver.mjs';

const driver=modelComponentDriver();
const all=(tree,predicate)=>{if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate));if(!React.isValidElement(tree))return [];return [...(predicate(tree)?[tree]:[]),...all(tree.props.children,predicate),...all(tree.props.footer,predicate)];};
const input=(tree)=>findDataElement(tree,element=>element.type==='input'&&element.props['aria-label']==='选择识别文件');
const uploadButton=(tree)=>findDataElement(tree,element=>element.type==='button'&&(dataText(element)==='上传并解析'||dataText(element)==='正在上传并解析…'));
const base64=value=>Buffer.from(value,'utf8').toString('base64');
const fakeFile=(name,size=2048)=>({name,size});
const existingTask={id:'task-one',revision:3,entry:'upload',createdAt:'x',updatedAt:'y',status:'ready',targetModelRevision:2,files:[],selections:[],runs:[],questions:[],candidates:[]};
const createdTask={...existingTask,id:'task-new',files:[]};
const service=({created=createdTask,create}={})=>{const calls={list:0,get:[],create:[]};const value={calls,
 list:async()=>{calls.list++;return [existingTask];},
 get:async id=>{calls.get.push(id);return id==='task-new'?created:existingTask;},
 create:async input=>{calls.create.push(input);return create?create(input):created;},
 adopt:async()=>{throw Error('legacy adopt must not be called');},
};return value;};
const withFileReader=async run=>{
 const previous=globalThis.FileReader;
 class FakeFileReader{result='';onload=null;onerror=null;readAsDataURL(file){this.result='data:application/octet-stream;base64,'+base64(String(file?.name??''));if(this.onload)this.onload();}}
 globalThis.FileReader=FakeFileReader;
 try{return await run();}finally{if(previous===undefined)delete globalThis.FileReader;else globalThis.FileReader=previous;}
};
const mount=async recognition=>{
 const view=driver.mount(driver.RecognitionToolPanel,{service:recognition,onClose(){}});
 await view.waitFor(tree=>!!input(tree),{label:'file selector rendered'});
 return view;
};

test('the upload entry selects files and sends the exact base64 create payload, then refreshes and selects the task',async()=>{
 await withFileReader(async()=>{
  const recognition=service(),view=await mount(recognition);
  try{
   assert.match(dataText(view.tree),/支持 \.xlsx\/\.csv\/\.docx\/\.pdf/);
   assert.equal(uploadButton(view.tree).props.disabled,true,'upload needs a file first');
   input(view.tree).props.onChange({target:{files:[fakeFile('设备台账.xlsx'),fakeFile('线体清单.csv')]}});
   view.render();
   assert.match(dataText(view.tree),/已选择 2 个文件：设备台账\.xlsx、线体清单\.csv/);
   assert.equal(uploadButton(view.tree).props.disabled,false);
   uploadButton(view.tree).props.onClick();
   await view.waitFor(()=>recognition.calls.create.length===1,{label:'recognition create called'});
   assert.deepEqual(recognition.calls.create[0],{entry:'upload',files:[
    {name:'设备台账.xlsx',base64:base64('设备台账.xlsx')},
    {name:'线体清单.csv',base64:base64('线体清单.csv')},
   ]});
   assert.ok(recognition.calls.list>=2,'task list refreshes after upload');
   await view.waitFor(()=>recognition.calls.get.includes('task-new'),{label:'uploaded task selected'});
   await view.waitFor(tree=>!/正在读取任务/.test(dataText(tree)),{label:'loading notice clears after task load'});
   assert.equal(all(view.tree,element=>element.type==='input'&&element.props['aria-label']==='选择识别文件').length,1);
   assert.doesNotMatch(dataText(view.tree),/已选择 2 个文件/,'selection clears after success');
  }finally{view.unmount();}
 });
});

test('invalid selections show the contract Chinese message and send nothing',async()=>{
 const recognition=service(),view=await mount(recognition);
 try{
  input(view.tree).props.onChange({target:{files:[fakeFile('a.xlsx'),fakeFile('b.csv'),fakeFile('c.docx'),fakeFile('d.pdf'),fakeFile('e.xlsx')]}});view.render();
  assert.match(dataText(view.tree),/请选择 1 至 4 个文件/);
  input(view.tree).props.onChange({target:{files:[fakeFile('说明.txt')]}});view.render();
  assert.match(dataText(view.tree),/支持 \.xlsx/);
  input(view.tree).props.onChange({target:{files:[fakeFile('大文件.xlsx',9*1024*1024)]}});view.render();
  assert.match(dataText(view.tree),/不超过 8 MiB/);
  input(view.tree).props.onChange({target:{files:[fakeFile('a.xlsx',6*1024*1024),fakeFile('b.xlsx',6*1024*1024),fakeFile('c.xlsx',6*1024*1024)]}});view.render();
  assert.match(dataText(view.tree),/合计不能超过 16 MiB/);
  assert.equal(uploadButton(view.tree).props.disabled,true,'invalid selection is cleared');
  assert.equal(recognition.calls.create.length,0);
 }finally{view.unmount();}
});

test('an upload failure keeps the selected files and the retry sends the same payload',async()=>{
 await withFileReader(async()=>{
  let fail=true;const recognition=service({create:()=>{if(fail)throw Error('文件解析失败，请重试。');return createdTask;}});
  const view=await mount(recognition);
  try{
   input(view.tree).props.onChange({target:{files:[fakeFile('设备台账.xlsx')]}});view.render();
   uploadButton(view.tree).props.onClick();
   await view.waitFor(tree=>/文件解析失败，请重试/.test(dataText(tree)),{label:'upload failure message'});
   assert.match(dataText(view.tree),/已选择 1 个文件：设备台账\.xlsx/);
   assert.equal(uploadButton(view.tree).props.disabled,false,'failed upload keeps files for retry');
   fail=false;
   uploadButton(view.tree).props.onClick();
   await view.waitFor(()=>recognition.calls.create.length===2,{label:'upload retried'});
   assert.deepEqual(recognition.calls.create[1],{entry:'upload',files:[{name:'设备台账.xlsx',base64:base64('设备台账.xlsx')}]});
  }finally{view.unmount();}
 });
});

test('the upload control shows an in-progress state and blocks a second submit',async()=>{
 await withFileReader(async()=>{
  let release;const gated=new Promise(resolve=>{release=resolve;});
  const recognition=service({create:()=>gated});
  const view=await mount(recognition);
  try{
   input(view.tree).props.onChange({target:{files:[fakeFile('设备台账.xlsx')]}});view.render();
   uploadButton(view.tree).props.onClick();
   await view.waitFor(()=>recognition.calls.create.length===1,{label:'upload request started'});
   await view.waitFor(tree=>/正在上传并解析…/.test(dataText(tree)),{label:'upload in progress state'});
   assert.equal(uploadButton(view.tree).props.disabled,true);
   uploadButton(view.tree).props.onClick();
   await view.flush();
   assert.equal(recognition.calls.create.length,1,'an in-flight upload cannot be submitted twice');
   release(createdTask);
   await view.waitFor(()=>recognition.calls.get.includes('task-new'),{label:'uploaded task selected after gate'});
  }finally{view.unmount();}
 });
});

test('without a recognition service the upload entry explains why it is unavailable',async()=>{
 const view=driver.mount(driver.RecognitionToolPanel,{onClose(){}});
 try{
  assert.equal(input(view.tree),null,'no file selector without a service');
  assert.match(dataText(view.tree),/识别服务尚未接入/);
  assert.match(dataText(view.tree),/无法读取任务与候选/);
 }finally{view.unmount();}
});
