import test from 'node:test';
import assert from 'node:assert/strict';
import {schemaGraphCountLabel,schemaNodeTitle} from '../src/features/ontology/schema/graph-labels.ts';

test('ordinary ten-character object names render in full and only longer names are clipped',()=>{
 assert.equal(schemaNodeTitle('农业·农场 0010'),'农业·农场 0010');
 assert.equal(schemaNodeTitle('一二三四五六七八九十'),'一二三四五六七八九十');
 assert.equal(schemaNodeTitle('一二三四五六七八九十甲乙丙丁'),'一二三四五六七八九十甲乙…');
 assert.equal(schemaNodeTitle('制造·设备台账 0201'),'制造·设备台账 0201');
});

test('the graph header distinguishes filtered object types from relation instances',()=>{
 assert.equal(schemaGraphCountLabel(1,1,0),'显示 1 / 共 1 个对象类型 · 0 条关系');
 assert.equal(schemaGraphCountLabel(3,5,2),'显示 3 / 共 5 个对象类型 · 2 条关系');
});
