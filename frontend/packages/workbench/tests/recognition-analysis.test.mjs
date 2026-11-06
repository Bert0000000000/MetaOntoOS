import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {modelComponentDriver,dataText,findDataElement} from './model-workspace-component-driver.mjs';

const driver=modelComponentDriver();
const allElements=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>allElements(item,predicate));
 if(!React.isValidElement(tree))return [];
 return [...(predicate(tree)?[tree]:[]),...allElements(tree.props.children,predicate),...allElements(tree.props.footer,predicate)];
};
const buttonContaining=(tree,label)=>findDataElement(tree,element=>element.type==='button'&&dataText(element).includes(label));
const file={id:'file-one',name:'设备台账.xlsx',sha256:'a'.repeat(64),size:2048,format:'xlsx',parser:'excel',status:'parsed',availableSheets:[{sheet:'设备',firstRow:1,lastRow:5,columns:3}],tables:[],blocks:[],warnings:[]};
const parsedTask={id:'task-one',revision:3,entry:'upload',createdAt:'2026-11-06T10:00:00Z',updatedAt:'2026-11-06T10:00:00Z',status:'parsed',targetModelRevision:2,files:[file],selections:[],runs:[],questions:[],candidates:[]};
const readyTask={...parsedTask,revision:4,status:'ready',candidates:[{id:'candidate-object',kind:'object',definition:{id:'equipment',name:'设备',key:'equipment'},evidence:[],rationale:'台账每行是一台设备',questions:[]}]};

function recognitionFor(){
 const calls=[];
 const service={
  calls,
  list:async()=>[parsedTask],
  get:async id=>{calls.push(['get',id]);return parsedTask;},
  analyze:async(id,input)=>{calls.push(['analyze',id,input]);return readyTask;},
  adopt:async()=>{throw Error('adopt must not be called');},
 };
 return service;
}

test('a parsed upload can start AI analysis and the completed candidates are shown',async()=>{
 const recognition=recognitionFor();
 const kernel={models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:100,total:0,totalPages:1}}),model:async()=>null};
 const view=driver.mount(driver.RecognitionToolPanel,{service:recognition,kernel,taskId:'task-one',onClose(){}});
 try{
  await view.waitFor(tree=>/开始 AI 分析/.test(dataText(tree)),{label:'parsed task exposes analysis action'});
  assert.match(dataText(view.tree),/文件已解析/);
  const analyze=buttonContaining(view.tree,'开始 AI 分析');
  assert.ok(analyze,'analysis button exists');
  assert.equal(analyze.props.disabled,false);
  analyze.props.onClick();
  await view.waitFor(tree=>/AI 分析完成：1 个候选待审核/.test(dataText(tree)),{label:'analysis completion notice'});
  const analyzeCall=recognition.calls.find(call=>call[0]==='analyze');
  assert.deepEqual(analyzeCall,['analyze','task-one',{revision:3}]);
  assert.match(dataText(view.tree),/候选定义/);
  assert.match(dataText(view.tree),/设备/);
 }finally{view.unmount();}
});

test('analysis stays disabled while any uploaded file is not parsed',async()=>{
 const recognition=recognitionFor();
 const failed={...parsedTask,status:'parse-failed',files:[{...file,status:'parse-failed'}]};
 recognition.list=async()=>[failed];
 recognition.get=async()=>failed;
 const kernel={models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:100,total:0,totalPages:1}}),model:async()=>null};
 const view=driver.mount(driver.RecognitionToolPanel,{service:recognition,kernel,taskId:'task-one',onClose(){}});
 try{
  await view.waitFor(tree=>/开始 AI 分析/.test(dataText(tree)),{label:'failed task shows analysis action'});
  const analyze=allElements(view.tree,element=>element.type==='button'&&dataText(element).includes('开始 AI 分析'))[0];
  assert.ok(analyze,'analysis button exists');
  assert.equal(analyze.props.disabled,true);
  assert.match(dataText(view.tree),/解析失败/);
 }finally{view.unmount();}
});
