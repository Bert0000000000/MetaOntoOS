import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyModel, makeDraft, saveDraft, changeStatus, completeDraft, validateTransition } from '../src/ontology/domain.ts';

test('partial input is saved without adding an object; ids and revision are stable', () => {
  const model = emptyModel(), draft = makeDraft();
  const saved = saveDraft(draft, { data: { ...draft.data, name: '设备' }, revision: 0 }, model);
  assert.equal(saved.data.name, '设备'); assert.equal(saved.data.key, ''); assert.equal(saved.data.id, draft.data.id);
  assert.equal(saved.revision, 1); assert.equal(model.working.objects.length, 0);
  assert.throws(() => saveDraft(saved, { data: {...saved.data,id:'forged'},revision:1 },model), /标识/);
  assert.throws(() => saveDraft(saved, { data:saved.data,revision:0 },model), /修订/);
});
test('steps advance sequentially and missing name, parent or semantic pin blocks advance', () => {
  const model = emptyModel(); let draft = makeDraft();
  assert.throws(() => saveDraft(draft,{data:draft.data,revision:0,step:2},model), /名称/);
  assert.throws(() => saveDraft(draft,{data:{...draft.data,name:'设备',key:'equipment'},revision:0,step:4},model), /顺序/);
  draft = saveDraft(draft,{data:{...draft.data,name:'设备',key:'equipment',parentId:'missing'},revision:0,step:2},model);
  assert.throws(() => saveDraft(draft,{data:draft.data,revision:1,step:3},model), /上级/);
  draft = saveDraft(draft,{data:{...draft.data,parentId:''},revision:1,step:3},model);
  assert.throws(() => saveDraft(draft,{data:{...draft.data,semanticRefs:[{semanticId:'missing',version:'1'}]},revision:2,step:4},model), /固定发布版本/);
  draft = saveDraft(draft,{data:draft.data,revision:2,step:4},model);
  assert.equal(draft.maxStep,4); assert.equal(completeDraft(draft,3,model).model.working.objects.length,1);
});
test('remove and restore preserve content, while completion cannot restore or duplicate', () => {
  const model=emptyModel(); let draft=makeDraft();
  draft=saveDraft(draft,{data:{...draft.data,name:'设备',key:'equipment'},revision:0,step:2},model);
  const removed=changeStatus(draft,1,'remove'), restored=changeStatus(removed,2,'restore');
  assert.deepEqual(restored.data,draft.data);
  draft=saveDraft(restored,{data:restored.data,revision:3,step:3},model);
  draft=saveDraft(draft,{data:draft.data,revision:4,step:4},model);
  const done=completeDraft(draft,5,model);
  assert.equal(done.draft.status,'completed'); assert.throws(()=>changeStatus(done.draft,6,'restore'),/状态/);
});
test('schema2 publications and releases cannot be edited through model save', () => {
  const before=emptyModel(); before.semantics.items=[{id:'s',versions:[{version:'1',snapshot:{kind:'term'}}]}];
  const after=structuredClone(before); after.semantics.items[0]!.versions[0]!.snapshot={kind:'changed'};
  assert.throws(()=>validateTransition(before,after),/发布历史/);
});
test('an existing business key cannot silently receive a replacement object id', () => {
  const before=emptyModel(),data={...makeDraft().data,name:'设备',key:'equipment'};
  before.working.objects=[data];const after=structuredClone(before);after.working.objects[0]!.id='replacement';
  assert.throws(()=>validateTransition(before,after),/标识/);
});
test('JSONB property ordering preserves unchanged semantic publication history', () => {
  const before=emptyModel();before.semantics.items=[{id:'s',versions:[{version:'1',snapshot:{kind:'term',name:'设备'}}]}];
  const after=structuredClone(before);after.semantics.items[0]!.versions[0]!.snapshot={name:'设备',kind:'term'};
  assert.doesNotThrow(()=>validateTransition(before,after));
});

test('object creation can complete with a saved semantic draft and remains an unpublished object draft',()=>{
  const model=emptyModel();model.semantics.items=[{id:'s',versions:[],draft:{name:'设备',key:'equipment',kind:'concept'}}];
  let draft=makeDraft();
  for(const step of [2,3,4])draft=saveDraft(draft,{data:{...draft.data,name:'设备',key:'equipment',semanticRefs:[{semanticId:'s',version:'__draft__'}]},revision:draft.revision,step},model);
  const done=completeDraft(draft,draft.revision,model);
  assert.deepEqual(done.model.working.objects[0]!.semanticRefs,[{semanticId:'s',version:'__draft__'}]);assert.deepEqual(done.model.releases,[]);
});
test('missing identity and duplicate lifecycle block progress while partial drafts retain input',()=>{
  const model=emptyModel();let draft=makeDraft();
  draft=saveDraft(draft,{data:{...draft.data,name:'设备',key:'equipment',identifier:''},revision:0,step:2},model);
  assert.throws(()=>saveDraft(draft,{data:draft.data,revision:1,step:3},model),/身份/);
  draft=saveDraft(draft,{data:{...draft.data,identifier:'设备编号',lifecycle:['有效','有效']},revision:1,step:3},model);
  assert.throws(()=>saveDraft(draft,{data:draft.data,revision:2,step:4},model),/重复/);
  assert.deepEqual(draft.data.lifecycle,['有效','有效']);
});
