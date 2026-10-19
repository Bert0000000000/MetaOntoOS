import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';

// Use this workspace's declared TypeScript dependency, without a backend test runner.
const source=readFileSync(new URL('../src/features/ontology/recognition/DiscoverySummary.tsx',import.meta.url),'utf8');
const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
const compiled={exports:{}};
new Function('require','module','exports',output)(createRequire(import.meta.url),compiled,compiled.exports);
const {DiscoverySummary}=compiled.exports;
const render=props=>renderToStaticMarkup(React.createElement(DiscoverySummary,props));

test('review exposes composite identity, alias mapping, findings and hierarchy uncertainty in business terms',()=>{
 const definition={id:'supplier',name:'供应商',properties:[{id:'code',name:'供应商编码'},{id:'region',name:'区域'}],discovery:{engine:'reverse-ontology',identity:['code','region'],identityReason:'跨区域编码可能重复',mappings:[{fileId:'f',sheet:'明细',bindings:[{propertyId:'code',sourceField:'供应商号'}]}],warnings:['分类继承尚未接入；请人工建模。'],quality:{findings:[{message:'发现空身份记录。'}]}}};
 const html=render({definition,task:{files:[{id:'f',name:'采购.xlsx'}]},objects:[definition]});
 for(const phrase of ['供应商编码 + 区域','组合身份','供应商编码 ← 供应商号','采购.xlsx / 明细','分类继承尚未接入','发现空身份记录'])assert.ok(html.includes(phrase),phrase);
 assert.ok(!html.includes('reverse-ontology'));assert.ok(!html.includes('[object Object]'));
});
test('relationship review resolves both endpoint names and flags deleted fields; legacy candidates add no summary',()=>{
 const task={files:[]},objects=[{id:'a',properties:[{id:'pk',name:'订单号'}]},{id:'b',properties:[]}];
 const definition={id:'r',from:'a',to:'b',discovery:{engine:'reverse-ontology',joins:[{sourceProperty:'pk',targetProperty:'deleted'}]}};
 const html=render({definition,task,objects});
 assert.ok(html.includes('订单号 → 字段已变更，请重新分析'));assert.ok(html.includes('待人工确认'));
 assert.equal(render({definition:{id:'legacy'},task,objects}),'');
});
test('unresolved cardinality and group targets remain visibly uncertain',()=>{
 const definition={id:'r',cardinality:'',discovery:{engine:'reverse-ontology',joins:[],cardinalityStatus:'unresolved',proposedCardinality:'N:N',cardinalityReason:'没有完整目标身份',targetSelection:'group'}};
 const html=render({definition,task:{files:[]},objects:[]});
 assert.ok(html.includes('关系基数：</strong>尚未确定'));assert.ok(html.includes('没有完整目标身份'));assert.ok(html.includes('目标分组，可能包含多个实体'));assert.ok(!html.includes('N:N'));
});

test('complete batch notes are readable beyond the summary limit',()=>{
 const definition={id:'a',discovery:{engine:'reverse-ontology',analysisNotes:['第31条说明','第65条说明']}};
 const html=render({definition,task:{files:[]},objects:[]});
 assert.ok(html.includes('完整分析说明'));assert.ok(html.includes('第65条说明'));
});
