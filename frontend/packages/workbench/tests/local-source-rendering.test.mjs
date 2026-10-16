import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:`export { LocalSourceCards } from './features/ontology/LocalSourceInfo.tsx';export {PreviewRecords} from './features/ontology/ModelingPreview.tsx';export {sourceBindingCount,ObjectSourceDescription} from './features/ontology/ObjectSourceSummary.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {LocalSourceCards,PreviewRecords}=compiled.exports;
const object={id:'o',name:'设备',properties:[{id:'p',name:'设备编码',key:'code',type:'string'}]},snapshot={revision:3,model:{working:{objects:[object],bindings:[]}}};
const file={taskId:'task',fileId:'file',name:'原文件.xlsx',sha256:'a'.repeat(64),size:600,format:'xlsx',entry:'upload',adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved',excerpts:[],tables:[{sheet:'设备表',headerRow:5,columnStart:2,rowCount:25,columnCount:1,sampledRows:2,sampleLimit:20,columns:[{column:2,name:'设备编码',nonEmpty:24,distinct:24,types:{string:24}}],rows:[{row:5,values:['','设备编码']},{row:6,values:['','A001']}]}]};
const storage={table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available',definitionRecords:1,businessRecords:null,columns:[{name:'definition',type:'jsonb',nullable:false}],fields:object.properties};
const result={revision:3,objectId:'o',objects:[{objectId:'o',objectName:'设备',propertyCount:1,origin:'file',files:[file],storage}]};

test('overview counts the local database once and shows real file/table identity alongside external mappings',()=>{
 const source=result.objects[0];assert.equal(compiled.exports.sourceBindingCount(source,0),1);assert.equal(compiled.exports.sourceBindingCount(source,2),3);
 const html=renderToStaticMarkup(React.createElement(compiled.exports.ObjectSourceDescription,{source,loading:false,externalNames:[]}));assert.match(html,/equipment/);assert.match(html,/metaontoos_ontology.objects/);assert.match(html,/原文件.xlsx/);assert.match(html,/设备表/);assert.doesNotMatch(html,/尚未绑定来源/);
 const failed=renderToStaticMarkup(React.createElement(compiled.exports.ObjectSourceDescription,{error:'读取失败',loading:false,externalNames:[]}));assert.match(failed,/role="alert"/);assert.doesNotMatch(failed,/尚未绑定来源/);
});
const render=(r,extra={})=>renderToStaticMarkup(React.createElement(LocalSourceCards,{snapshot,result:r,objectId:'o',query:'',...extra}));
const preview={revision:3,mode:'local',modelVersion:null,objectId:'o',status:'available',message:'已读取原文件',sources:[],localData:{...result.objects[0],files:[{...file,retrieval:'original-attachment'}],omittedFiles:0}};
const renderPreview=value=>renderToStaticMarkup(React.createElement(PreviewRecords,{snapshot,object,result:value}));

test('unpublished local preview displays source rows, preserves column offsets and explains database storage',()=>{
 const html=renderPreview(preview);assert.ok(html.includes('<td>A001</td>'));assert.ok(html.includes('<th>设备编码</th>'));assert.equal(html.includes('<td>5</td>'),false);assert.ok(html.includes('原文件.xlsx'));assert.ok(html.includes('重新解析'));assert.ok(html.includes('统一读取数据库'));
});

test('local preview rejects a foreign local object and does not fabricate data in a header-only sheet',()=>{
 for(const bad of [{...preview,revision:2},{...preview,objectId:'foreign'},{...preview,localData:{...preview.localData,objectId:'foreign'}}]){const html=renderPreview(bad);assert.ok(html.includes('role="alert"'));assert.equal(html.includes('A001'),false);}
 const empty=renderPreview({...preview,status:'empty',localData:{...preview.localData,files:[{...preview.localData.files[0],tables:[{...file.tables[0],rowCount:1,rows:[file.tables[0].rows[0]]}]}]}});assert.ok(empty.includes('没有数据行'));assert.equal(empty.includes('A001'),false);
});
test('local file cards show real workbook fields and count data without repeating the header or shifting selected columns',()=>{
  const html=render(result);assert.ok(html.includes('原文件.xlsx'));assert.ok(html.includes('设备表'));assert.ok(html.includes('24 行数据'));assert.ok(html.includes('<th>设备编码</th>'));assert.ok(html.includes('<td>A001</td>'));assert.equal(html.includes('<td>5</td>'),false);assert.ok(html.includes('本次识别保存本体定义'));
  assert.ok(html.includes('metaontoos_ontology.objects'));assert.ok(html.includes('本体标识：equipment'));assert.ok(html.includes('jsonb'));assert.ok(html.includes('业务实例表尚未建立'));
});

test('source trace counts exclude reserved empty spreadsheet rows when the parser has an exact record count',()=>{
 const emptyFile={...file,tables:[{...file.tables[0],dataRowCount:0,rows:[file.tables[0].rows[0]]}]};
 assert.ok(render({...result,objects:[{...result.objects[0],files:[emptyFile]}]}).includes('0 行数据'));
});
test('system cards show saved local definitions while stale or foreign results never reveal source rows',()=>{
  const manual=render({...result,objects:[{...result.objects[0],origin:'system',files:[]}]});assert.ok(manual.includes('系统创建'));assert.ok(manual.includes('平台本地'));assert.ok(manual.includes('设备编码'));assert.ok(manual.includes('尚未登记业务记录'));
  for(const bad of [{...result,revision:2},{...result,objectId:'other'},{...result,objects:[{...result.objects[0],objectId:'foreign'}]}]){const html=render(bad);assert.ok(html.includes('role="alert"'));assert.equal(html.includes('A001'),false);}
});
