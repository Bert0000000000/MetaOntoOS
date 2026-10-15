import test from 'node:test';
import assert from 'node:assert/strict';
import { modelDiff } from '../src/services/modeling-helpers.ts';
test('version differences identify changed object fields while ignoring PostgreSQL JSONB key order',()=>{
  assert.deepEqual(modelDiff({objects:[{id:'o',name:'设备',description:'旧'}]},{objects:[{description:'旧',name:'设备',id:'o'}]}),[]);
  assert.deepEqual(modelDiff({objects:[{id:'o',name:'设备',description:'旧'}]},{objects:[{description:'新',name:'设备',id:'o'}]}),[{path:'objects[o].description',before:'旧',after:'新'}]);
});
