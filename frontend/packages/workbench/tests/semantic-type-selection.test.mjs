import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogTypes} from '../src/services/semantic-type-selection.ts';

const entry=(modelId,version,active)=>({model:{modelId,version,digest:'a'.repeat(64)},active,activeInModel:active,objectTypes:[],relationTypes:[]});

test('catalog collapses to one active version per object type and sorts anchors last',()=>{
 const types=catalogTypes([
  entry('ot-ret-0002','1.0',false),
  entry('ot-ret-0002','1.1',true),
  entry('ot-anchor-mfg','1.0',true),
  entry('ot-mfg-0001','1.0',true),
 ]);
 assert.deepEqual(types.map(item=>item.model.modelId),['ot-mfg-0001','ot-ret-0002','ot-anchor-mfg']);
 const ret=types.find(item=>item.model.modelId==='ot-ret-0002');
 assert.equal(ret.model.version,'1.1');
 assert.equal(ret.active,true);
});

test('a type without an active version still appears once',()=>{
 const types=catalogTypes([entry('a','1.0',false),entry('a','1.1',false),entry('b','2.0',true)]);
 assert.deepEqual(types.map(item=>item.model.modelId),['a','b']);
 assert.equal(types[0].model.version,'1.0');
});
