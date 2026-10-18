import test from 'node:test';
import assert from 'node:assert/strict';
import { publicationCommand,removalCommand } from '../src/features/ontology/modeling-intents.ts';
const snapshot={revision:4,model:{semantics:{items:[]}}};
const review={target:{kind:'object',objectId:'a'},version:'2.0',scope:'已保存范围',changeNote:'修订含义',ack:false,check:{revision:4,target:{kind:'object',objectId:'a'},reviewToken:'proof',canPublish:true,breaking:false}};
test('object publication requires the reviewed owner, current revision and acknowledged breaking changes',()=>{
  assert.deepEqual(publicationCommand(review,snapshot),{type:'publish-object',objectId:'a',version:'2.0',scope:'已保存范围',changeNote:'修订含义',reviewToken:'proof',acknowledgeBreaking:false});
  for(const patch of [{target:{kind:'object',objectId:''}},{check:{...review.check,revision:5}},{check:{...review.check,target:{kind:'object',objectId:'b'}}},{check:{...review.check,breaking:true}},{version:' '},{scope:' '},{changeNote:''}])assert.equal(publicationCommand({...review,...patch},snapshot),null);
  assert.ok(publicationCommand({...review,ack:true,check:{...review.check,breaking:true}},snapshot));
});
test('restoration matches both owner and version and legacy publication intents cannot issue commands',()=>{
  const restore={...review,target:{kind:'restore-object',objectId:'a',version:'1.0'},check:{...review.check,target:{kind:'restore-object',objectId:'a',version:'1.0'}}};
  assert.deepEqual(publicationCommand(restore,snapshot),{type:'restore-object-release',objectId:'a',version:'1.0',reviewToken:'proof',acknowledgeBreaking:false});
  for(const target of [{kind:'restore-object',objectId:'b',version:'1.0'},{kind:'restore-object',objectId:'a',version:'2.0'}])assert.equal(publicationCommand({...restore,check:{...restore.check,target}},snapshot),null);
  for(const target of [{kind:'model'},{kind:'semantic',id:'s'},{kind:'restore',version:'1.0'}])assert.equal(publicationCommand({...review,target,check:{...review.check,target}},snapshot),null);
});

test('publication input rejects free text, prefixes and malformed version codes',()=>{
 for(const version of ['任意文本','v1.0','1','01.0','1..0','1.0-beta','1.0 ','1.0\n'])assert.equal(publicationCommand({...review,version},snapshot),null);
 for(const version of ['1.0','1.2.3','0.1'])assert.equal(publicationCommand({...review,version},snapshot).version,version);
});
test('deletion or status intent never depends on a user controlled semantic name',()=>{
  assert.deepEqual(removalCommand({action:'delete',collection:'semantics',id:'s',name:'停用：合法名称'}),{type:'delete-semantic',id:'s'});
  assert.deepEqual(removalCommand({action:'deprecate',collection:'semantics',id:'s',name:'任意名称'}),{type:'set-semantic-deprecated',id:'s',deprecated:true});
});
