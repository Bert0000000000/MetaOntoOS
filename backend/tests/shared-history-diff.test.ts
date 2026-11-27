import test from 'node:test';
import assert from 'node:assert/strict';
import {diffSharedState} from '../src/shared/history-diff.ts';

test('shared history derives bounded field-level changes from retained snapshots',()=>{
  const before={resources:[{id:'shared',name:'共享配置',centre:'SHARED',kind:'configuration'}],roles:[{id:'role-a',name:'旧角色',draft:{grants:[]}}],policies:[],credentials:[],members:[],groups:[]};
  const after={resources:[{id:'shared',name:'共享配置（新）',centre:'SHARED',kind:'configuration'},{id:'new',name:'新增资源',centre:'DATA',kind:'business'}],roles:[{id:'role-a',name:'新角色',draft:{grants:[]}}],policies:[],credentials:[],members:[],groups:[]};
  const changes=diffSharedState(before as Record<string,unknown>,after as Record<string,unknown>);
  assert.ok(changes.some(change=>change.collection==='resources'&&change.id==='shared'&&change.kind==='modified'&&change.fields.includes('name')&&change.before?.name==='共享配置'&&change.after?.name==='共享配置（新）'));
  assert.ok(changes.some(change=>change.collection==='resources'&&change.id==='new'&&change.kind==='added'));
  assert.ok(changes.some(change=>change.collection==='roles'&&change.id==='role-a'&&change.fields.includes('name')));
  assert.equal(JSON.stringify(changes).includes('hiddenFields'),false);
});

test('shared history reports removals and caps the result set',()=>{
  const before={resources:Array.from({length:120},(_,index)=>({id:`resource-${index}`,name:`资源 ${index}`})),roles:[],policies:[],credentials:[],members:[],groups:[]};
  const after={resources:[],roles:[],policies:[],credentials:[],members:[],groups:[]};
  const changes=diffSharedState(before,after);
  assert.equal(changes.length,100);
  assert.ok(changes.every(change=>change.kind==='removed'&&change.collection==='resources'));
});
