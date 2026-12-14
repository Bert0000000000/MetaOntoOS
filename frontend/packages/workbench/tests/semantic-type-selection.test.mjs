import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogTypes,platformRecordTypes} from '../src/services/semantic-type-selection.ts';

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

const withTypes=(modelId,version,active,objectTypes=[])=>({
 ...entry(modelId,version,active),
 objectTypes:objectTypes.map(type=>typeof type==='string'?{id:type,propertyCount:0}:type),
});

test('platform record types flatten every object type of every active catalog entry only',()=>{
 const options=platformRecordTypes([
  withTypes('ot-ret-0002','1.0',false,['ot-ret-0002']),
  withTypes('ot-ret-0002','1.1',true,['ot-ret-0002']),
  withTypes('ot-mfg-0001','2.0',true,[{id:'ot-mfg-0001',propertyCount:2}]),
  withTypes('ot-mfg-0002','3.0',true,['ot-mfg-0002','ot-mfg-0002-line']),
  withTypes('ot-old-0001','1.0',false,['ot-old-0001']),
 ]);
 assert.deepEqual(options.map(option=>`${option.typeId}@${option.modelId}/${option.version}`),[
  'ot-mfg-0001@ot-mfg-0001/2.0',
  'ot-mfg-0002@ot-mfg-0002/3.0',
  'ot-mfg-0002-line@ot-mfg-0002/3.0',
  'ot-ret-0002@ot-ret-0002/1.1',
 ]);
 assert.equal(options.every(option=>option.ambiguous===false),true);
 assert.equal(options.find(option=>option.typeId==='ot-mfg-0001').propertyCount,2);
 assert.equal(options.some(option=>option.typeId==='ot-old-0001'),false);
 assert.deepEqual(platformRecordTypes([]),[]);
});

test('platform record types flag duplicate active declarations as ambiguous and ignore inactive duplicates',()=>{
 const options=platformRecordTypes([
  withTypes('model-a','1.0',true,['shared','only-a']),
  withTypes('model-b','2.0',true,['shared']),
  withTypes('model-c','1.0',false,['shared','only-inactive']),
  withTypes('ot-ret-0001','1.0',false,['ot-ret-0001']),
  withTypes('ot-ret-0001','1.1',true,['ot-ret-0001']),
 ]);
 const shared=options.filter(option=>option.typeId==='shared');
 assert.equal(shared.length,2);
 assert.equal(shared.every(option=>option.ambiguous===true),true);
 assert.deepEqual(shared.map(option=>option.modelId).sort(),['model-a','model-b']);
 assert.equal(options.find(option=>option.typeId==='only-a').ambiguous,false);
 assert.equal(options.some(option=>option.typeId==='only-inactive'),false);
 assert.equal(options.filter(option=>option.typeId==='ot-ret-0001').length,1);
 assert.equal(options.find(option=>option.typeId==='ot-ret-0001').ambiguous,false);
});
