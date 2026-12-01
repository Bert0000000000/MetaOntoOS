import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {openBoundObjectReader} from '../src/ontology/bound-data.ts';
import {translateApplicationError} from '../src/application/controller.ts';

// Round 2 contract review: A-F-08 (object read errors kept their real cause) and A-F-09
// (application failures carry a Chinese message instead of the bare contract code).
const snapshot=()=>({revision:0,model:{
 objects:[{id:'thing',properties:[]}],
 bindings:[],
 releases:[{publication:'formal',objectId:'thing',version:'1.1',snapshot:{objects:[{id:'thing',properties:[]}],bindings:[],sources:[]}}],
 working:{objects:[{id:'thing',properties:[]}],bindings:[],sources:[]},
}}) as unknown as Parameters<typeof openBoundObjectReader>[1]['snapshot'];
const context=()=>({scope:{} as never,snapshot:snapshot(),assertDataRead:async()=>{},assertActive:()=>{}});

test('an unknown formal object version is reported as a missing release, not an unavailable source',async()=>{
 await assert.rejects(()=>openBoundObjectReader({} as never,context(),{objectId:'thing',mode:'published',version:'9.9'}),(error:any)=>{
  assert.equal(error.status,404);assert.equal(error.code,'RELEASE_NOT_FOUND');assert.equal(error.message,'指定正式版本不可读取。');
  return true;
 });
});
test('an unknown object id is reported as a missing object, not an unavailable source',async()=>{
 await assert.rejects(()=>openBoundObjectReader({} as never,context(),{objectId:'missing',mode:'draft'}),(error:any)=>{
  assert.equal(error.status,404);assert.equal(error.code,'OBJECT_NOT_FOUND');assert.equal(error.message,'本体不存在。');
  return true;
 });
});
test('a readable draft object is still opened with its form fields',async()=>{
 const reader=await openBoundObjectReader({} as never,context(),{objectId:'thing',mode:'draft'});
 assert.deepEqual(reader.selection,{objectId:'thing',mode:'draft'});
 assert.equal(reader.revision,0);
});

test('application codes are translated into Chinese while status and code stay intact',()=>{
 const cases:[string,number,string][]=[
  ['APPLICATION_APP_NOT_FOUND',404,'应用不存在。'],
  ['APPLICATION_NOT_FOUND',404,'应用提案不存在。'],
  ['APPLICATION_WORKSPACE_UNAVAILABLE',503,'当前工作区不可用，请重新登录。'],
  ['APPLICATION_APP_STALE',409,'应用状态已变化，请重新读取提案。'],
  ['APPLICATION_ACTOR_FORBIDDEN',403,'当前账号不是演示成员，无法访问应用中心。'],
  ['APPLICATION_COMMIT_UNKNOWN',500,'应用请求未完成，请核对提案内容。'],
 ];
 for(const [code,status,message] of cases){
  assert.throws(()=>translateApplicationError(new DomainError(code,status,code)),(error:any)=>{
   assert.equal(error.code,code,code);assert.equal(error.status,status,code);assert.equal(error.message,message,code);
   return true;
  });
 }
});
test('already-localized and non-domain failures pass through unchanged',()=>{
 const localized=new DomainError('请登录。',401,'UNAUTHORIZED');
 assert.throws(()=>translateApplicationError(localized),(error:any)=>error===localized);
 const foreign=new Error('boom');
 assert.throws(()=>translateApplicationError(foreign),(error:any)=>error===foreign);
});
