import test from 'node:test';
import assert from 'node:assert/strict';
import { publicationCommand,removalCommand } from '../src/features/ontology/modeling-intents.ts';
const snapshot={revision:4,model:{semantics:{items:[{id:'s',draft:{scope:'已保存范围'}}]}}};
const review={target:{kind:'semantic',id:'s'},version:'2.0',scope:'已保存范围',changeNote:'修订含义',ack:false,check:{revision:4,target:{kind:'semantic',id:'s'},reviewToken:'proof',canPublish:true,breaking:false}};
test('publication command is derived from saved scope and refuses mismatched revision, target, scope or unacknowledged breaking changes',()=>{
  assert.deepEqual(publicationCommand(review,snapshot),{type:'publish-semantic',id:'s',version:'2.0',scope:'已保存范围',changeNote:'修订含义',reviewToken:'proof',acknowledgeBreaking:false});
  for(const patch of [{scope:'其他范围'},{check:{...review.check,revision:5}},{check:{...review.check,target:{kind:'semantic',id:'other'}}},{check:{...review.check,breaking:true}},{version:' '},{changeNote:''}])assert.equal(publicationCommand({...review,...patch},snapshot),null);
  assert.ok(publicationCommand({...review,ack:true,check:{...review.check,breaking:true}},snapshot));
});
test('deletion or status intent never depends on a user controlled semantic name',()=>{
  assert.deepEqual(removalCommand({action:'delete',collection:'semantics',id:'s',name:'停用：合法名称'}),{type:'delete-semantic',id:'s'});
  assert.deepEqual(removalCommand({action:'deprecate',collection:'semantics',id:'s',name:'任意名称'}),{type:'set-semantic-deprecated',id:'s',deprecated:true});
});
