const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../assets/ontology-object-drafts.js');
const O=require('../assets/ontology-state.js');
const setup=()=>{const model=O.createDemo(),box=D.createBox(),result=D.save(box,D.makeDraft(),0);return {model,box,id:result.draft.id};};
function update(box,id,fields){const draft=D.clone(D.get(box,id));Object.assign(draft.data,fields);const result=D.save(box,draft,draft.revision);assert.equal(result.ok,true);return result.draft;}
function next(box,id,model,step){const draft=D.get(box,id),result=D.go(box,id,step,draft.revision,model);assert.equal(result.ok,true,result.errors.join(' '));return result.draft;}
function ready(){const context=setup();update(context.box,context.id,{name:'设备示例',key:'equipment_example',identifier:'设备编号',parentId:'work-item'});for(const step of [2,3,4])next(context.box,context.id,context.model,step);return context;}

test('incomplete creation is saved separately without adding an object or changing published model and facts',()=>{
  const model=O.createDemo(),before=D.clone(model),box=D.createBox();
  const saved=D.save(box,D.makeDraft({parentId:'work-item'}),0);assert.equal(saved.ok,true);assert.equal(saved.draft.status,'draft');assert.equal(saved.draft.step,1);
  assert.deepEqual(model,before);assert.equal(model.working.objects.length,3);assert.equal(saved.draft.data.parentId,'work-item');assert.deepEqual(saved.draft.data.properties,[]);assert.deepEqual(saved.draft.data.semanticRefs,[]);
});
test('partially filled basic information stays resumable after serialization',()=>{
  const {box,id}=setup();update(box,id,{name:'暂未完成的设备'});const restored=JSON.parse(JSON.stringify(box));assert.equal(D.get(restored,id).data.name,'暂未完成的设备');assert.equal(D.get(restored,id).data.key,'');assert.equal(D.get(restored,id).status,'draft');
});
test('missing or duplicate identifiers block next step while preserving typed content in draft',()=>{
  const {box,id,model}=setup();update(box,id,{name:'设备'});let result=D.go(box,id,2,D.get(box,id).revision,model);assert.equal(result.ok,false);assert.match(result.errors.join(' '),/对象标识/);
  update(box,id,{key:'partner'});result=D.go(box,id,2,D.get(box,id).revision,model);assert.equal(result.ok,false);assert.equal(D.get(box,id).data.name,'设备');assert.equal(D.get(box,id).step,1);
});
test('future steps and early completion cannot bypass the four step process',()=>{
  const {box,id,model}=setup();update(box,id,{name:'设备',key:'equipment'});assert.equal(D.go(box,id,4,D.get(box,id).revision,model).ok,false);assert.equal(D.requestCompletion(box,id,D.get(box,id).revision,model).ok,false);
});
test('selected organization and identity survive backward navigation and reload',()=>{
  const {box,id,model}=ready();next(box,id,model,2);const restored=JSON.parse(JSON.stringify(box));assert.equal(D.get(restored,id).data.parentId,'work-item');assert.equal(D.get(restored,id).data.identifier,'设备编号');assert.equal(D.get(restored,id).maxStep,4);assert.equal(D.get(restored,id).step,2);
});
test('deleted parents and missing identity block advance without promoting draft',()=>{
  const {box,id,model}=setup();update(box,id,{name:'设备',key:'equipment',parentId:'missing-parent',identifier:''});next(box,id,model,2);assert.equal(D.go(box,id,3,D.get(box,id).revision,model).ok,false);assert.equal(D.get(box,id).status,'draft');
});
test('lifecycle duplicates and unavailable semantic versions remain draft with specific validation',()=>{
  const {box,id,model}=setup();update(box,id,{name:'设备',key:'equipment'});next(box,id,model,2);next(box,id,model,3);update(box,id,{lifecycle:['active','active'],semanticRefs:[{semanticId:'partner',version:'999'}]});
  const result=D.go(box,id,4,D.get(box,id).revision,model);assert.equal(result.ok,false);assert.match(result.errors.join(' '),/生命周期状态不能重复/);assert.match(result.errors.join(' '),/固定发布版本不可用/);
});
test('review produces a creation payload with explicit semantic pins and no inherited definitions',()=>{
  const {box,id,model}=ready();update(box,id,{semanticRefs:[{semanticId:'partner',version:'1.0'}],name:' 设备示例 '});const before=D.clone(model),result=D.requestCompletion(box,id,D.get(box,id).revision,model);
  assert.equal(result.ok,true);assert.equal(result.data.name,'设备示例');assert.equal(result.data.parentId,'work-item');assert.deepEqual(result.data.semanticRefs,[{semanticId:'partner',version:'1.0'}]);assert.deepEqual(result.data.properties,[]);assert.deepEqual(model,before);assert.equal(D.get(box,id).status,'draft');
});
test('completion cannot archive an unsubmitted draft or a different object',()=>{
  const {box,id,model}=ready();assert.equal(D.complete(box,id,D.get(box,id).data.id).ok,false);const submitted=D.requestCompletion(box,id,D.get(box,id).revision,model);assert.equal(D.complete(box,id,'partner').ok,false);assert.equal(D.complete(box,id,submitted.data.id).ok,true);assert.equal(D.get(box,id).status,'completed');
});
test('record revisions prevent stale saves and preserve other drafts',()=>{
  const {box,id}=setup();const stale=D.clone(D.get(box,id)),second=D.save(box,D.makeDraft(),0).draft;update(box,id,{name:'另一页面更新'});const before=D.clone(box);stale.data.name='旧页面输入';
  assert.equal(D.save(box,stale,stale.revision).ok,false);assert.deepEqual(box,before);assert.equal(D.get(box,second.id).status,'draft');
});
test('moving a draft out of inbox retains fields and can be restored',()=>{
  const {box,id}=ready(),before=D.clone(D.get(box,id).data);assert.equal(D.moveToRemoved(box,id,D.get(box,id).revision).ok,true);assert.equal(D.get(box,id).status,'removed');assert.equal(D.restore(box,id).ok,true);assert.deepEqual(D.get(box,id).data,before);assert.equal(D.get(box,id).maxStep,4);
});
test('read only role cannot save advance complete or remove creation drafts',()=>{
  const {box,id,model}=ready(),before=D.clone(box),draft=D.clone(D.get(box,id));draft.data.name='只读写入';
  assert.equal(D.save(box,draft,draft.revision,'viewer').ok,false);assert.equal(D.go(box,id,3,draft.revision,model,'viewer').ok,false);assert.equal(D.requestCompletion(box,id,draft.revision,model,'viewer').ok,false);assert.equal(D.moveToRemoved(box,id,draft.revision,'viewer').ok,false);assert.deepEqual(box,before);
});
