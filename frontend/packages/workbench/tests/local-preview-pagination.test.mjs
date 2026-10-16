import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createHttpOntologyServices} from '../src/services/http-ontology-service.ts';

const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:`export {LocalDataRecords} from './features/ontology/LocalDataRecords.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const storage={table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:[]};
function payload(page=1){
 const first=(page-1)*20+1,count=page===7?15:20;
 const table={sheet:'设备表',headerRow:1,columnStart:1,rowCount:136,dataRowCount:135,columnCount:1,sampledRows:count+1,sampleLimit:21,columns:[{column:1,name:'设备编码',nonEmpty:135,distinct:135,types:{string:135}}],rows:[{row:1,values:['设备编码']},...Array.from({length:count},(_,i)=>({row:first+i+1,values:['A'+(first+i)]}))],pagination:{page,pageSize:20,totalRows:135,totalPages:7,scope:'original'}};
 const file={taskId:'task',fileId:'file',name:'设备.xlsx',sha256:'a'.repeat(64),size:600,format:'xlsx',entry:'upload',adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved',retrieval:'original-attachment',message:'读取原文件',tables:[table],excerpts:[]};
 return {revision:3,mode:'local',objectId:'o',modelVersion:null,status:'available',message:'已读取',sources:[],localData:{objectId:'o',objectName:'设备',propertyCount:0,origin:'file',files:[file],storage,omittedFiles:0}};
}
const render=result=>renderToStaticMarkup(React.createElement(compiled.exports.LocalDataRecords,{revision:3,data:result.localData,message:result.message,loadPage:async()=>result}));
const control=(html,name)=>html.match(new RegExp('<button[^>]*aria-label="'+name+'"[^>]*>'))?.[0]??'';

test('local preview exposes real page totals and disables first/previous versus last/next at their boundaries',()=>{
 const first=render(payload());
 assert.match(first,/第 1 \/ 7 页/);assert.match(first,/共 135 条/);
 assert.match(control(first,'设备表上一页'),/disabled/);assert.ok(control(first,'设备表下一页'));assert.doesNotMatch(control(first,'设备表下一页'),/disabled/);
 const last=render(payload(7));assert.match(last,/第 7 \/ 7 页/);assert.match(last,/<td>A135<\/td>/);assert.match(control(last,'设备表下一页'),/disabled/);assert.doesNotMatch(control(last,'设备表上一页'),/disabled/);
 assert.match(first,/每页条数/);
});

test('legacy samples remain explicitly limited to saved samples rather than claiming all original records are pageable',()=>{
 const result=payload();result.localData.files[0].tables[0].pagination={page:1,pageSize:20,totalRows:20,totalPages:1,scope:'saved-sample'};
 const html=render(result);assert.match(html,/已保存样本/);assert.match(html,/共 20 条/);assert.match(control(html,'设备表下一页'),/disabled/);
});

test('HTTP page readback rejects wrong pages, source identities, totals and incomplete data windows',async()=>{
 const request={objectId:'o',mode:'local',pagination:{page:2,pageSize:20,target:{taskId:'task',fileId:'file',sheet:'设备表'}}};
 const service=value=>createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(value))}).modeling;
 assert.equal((await service(payload(2)).preview(request)).localData.files[0].tables[0].rows[1].values[0],'A21');
 for(const change of [value=>value.localData.files[0].tables[0].pagination.page=1,value=>value.localData.files[0].tables[0].pagination.pageSize=50,value=>value.localData.files[0].tables[0].pagination.totalPages=1,value=>value.localData.files[0].tables[0].pagination.totalRows=1,value=>value.localData.files[0].fileId='foreign',value=>value.localData.files[0].tables[0].sheet='unrelated',value=>value.localData.files[0].tables[0].rows.pop()]){
  const bad=payload(2);change(bad);await assert.rejects(service(bad).preview(request),/预览.*无效/);
 }
});

test('published file pagination keeps the exact published version and validates local file payloads',async()=>{
 const request={objectId:'o',mode:'published',version:'v1.0',pagination:{page:2,pageSize:20,target:{taskId:'task',fileId:'file',sheet:'设备表'}}};
 const result={...payload(2),mode:'published',modelVersion:'v1.0'};
 const service=value=>createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(value))}).modeling;
 assert.equal((await service(result).preview(request)).localData.files[0].tables[0].rows[1].values[0],'A21');
 for(const change of [value=>value.modelVersion='2.0',value=>value.mode='local',value=>value.localData.objectId='foreign',value=>value.localData.files[0].sha256='invalid',value=>value.localData.files[0].tables[0].rows.pop()]){
  const bad=structuredClone(result);change(bad);await assert.rejects(service(bad).preview(request),/预览.*无效/);
 }
});
