import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDataSources,parsedDataSetId} from '../src/recognition/data-store.ts';
import type {LocalFileSource} from '../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
test('duplicate uploads union overlapping sheet associations so each dataset/sheet is queried once',()=>{
 const source:LocalFileSource={taskId:'task',fileId:'one',name:'source.xlsx',sha256:'a'.repeat(64),size:123,format:'xlsx',entry:'upload',adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved',tables:[],excerpts:[],tableSheets:['A'],textBlockIds:['one']};
 const result=canonicalDataSources([source,{...source,fileId:'two',tableSheets:['A','B'],textBlockIds:['one','two']}]);
 assert.equal(result.length,1);assert.deepEqual(result[0].tableSheets,['A','B']);assert.deepEqual(result[0].textBlockIds,['one','two']);assert.deepEqual(source.tableSheets,['A']);
 assert.equal(parsedDataSetId(source.sha256),parsedDataSetId(source.sha256,[]));
 assert.notEqual(parsedDataSetId(source.sha256,[{sheet:'A',headerRow:1,rowStart:2,rowEnd:3}]),parsedDataSetId(source.sha256,[{sheet:'A',headerRow:1,rowStart:2,rowEnd:4}]));
});
