import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSharedEdit,storeSharedEdit} from '../src/features/shared/edit-buffer.ts';
test('shared edit recovery retains unsaved inputs and original revision but never persists credential material',()=>{
  let raw=null;const storage={setItem:(_key,value)=>{raw=value;},removeItem:()=>{raw=null;}};
  const edit={action:'member-save',title:'编辑身份',revision:8,payload:{id:'member',name:'未保存输入',kind:'human',roleIds:[]},base:{id:'member',name:'原名',kind:'human',roleIds:[]},existing:true};
  storeSharedEdit(storage,'edit',edit);assert.deepEqual(parseSharedEdit(raw),edit);
  storeSharedEdit(storage,'edit',{...edit,action:'credential-save',payload:{secret:'test-only-private'}});assert.equal(raw,null);
  assert.equal(parseSharedEdit(JSON.stringify({...edit,action:'credential-rotate',payload:{secret:'private'}})),null);
  assert.equal(parseSharedEdit(JSON.stringify({...edit,payload:{...edit.payload,roleIds:'invalid'}})),null);
  assert.equal(parseSharedEdit(JSON.stringify({...edit,action:'role-save',payload:{grants:[{}]}})),null);
  assert.equal(parseSharedEdit('{broken'),null);assert.doesNotThrow(()=>storeSharedEdit({setItem(){throw Error();},removeItem(){throw Error();}},'edit',edit));
});
