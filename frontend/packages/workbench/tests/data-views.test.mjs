import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {dataAsset,dataDetail,dataRows} from './data-fixtures.mjs';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:`export * from './features/data/DataAssetViews.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const render=(name,props)=>renderToStaticMarkup(React.createElement(compiled.exports[name],props));

test('saved rows keep original row and column positions while hidden values and internal identities stay absent',()=>{
  const html=render('DataRowsView',{asset:dataAsset,page:dataRows});
  for(const value of ['设备编码','位置','<td>7</td>','<td>12</td>','<td>EQ-01</td>','<td>仓库</td>'])assert.ok(html.includes(value),value);
  assert.equal(html.includes('asset-one'),false);assert.equal(html.includes('dataset-one'),false);assert.equal(html.includes('column-two'),false);
  const schema=render('DataSchemaView',{detail:dataDetail});assert.match(schema,/第 2 列/);assert.match(schema,/第 5 列/);assert.match(schema,/1 个字段/);
});

test('empty table and empty document views explain emptiness without inventing records',()=>{
  const empty={...dataRows,rows:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}};
  assert.match(render('DataRowsView',{asset:{...dataAsset,rowCount:0},page:empty}),/空表/);
  assert.match(render('DataRowsView',{asset:{...dataAsset,kind:'document',rowCount:0},page:{...empty,columns:[]}}),/没有已保存的段落/);
  const document=render('DataRowsView',{asset:{...dataAsset,kind:'document'},page:dataRows});assert.match(document,/段落 7/);assert.match(document,/EQ-01/);
});

test('sample scope describes only saved records and never claims complete original coverage',()=>{
  const detail={...dataDetail,asset:{...dataAsset,scope:'saved-sample'}};
  const overview=render('DataOverview',{detail});assert.match(overview,/抽样/);assert.match(overview,/已保存/);assert.equal(overview.includes('dataset-one'),false);
  const rows=render('DataRowsView',{asset:detail.asset,page:{...dataRows,scope:'saved-sample'}});assert.match(rows,/抽样/);
});

test('provenance uses real source evidence, distinguishes dataset index summaries and respects consumer restrictions',()=>{
  const html=render('DataProvenanceView',{detail:dataDetail});
  for(const value of ['设备台账.xlsx','上传创建','设备对象','数据集关联构建'])assert.ok(html.includes(value),value);
  for(const value of ['task-one','file-one','object-one','数据库表名','质量已检验'])assert.equal(html.includes(value),false,value);
  const restricted=render('DataProvenanceView',{detail:{...dataDetail,consumers:[],consumersRestricted:true}});
  assert.match(restricted,/权限/);assert.equal(restricted.includes('尚无本体消费者'),false);
});
