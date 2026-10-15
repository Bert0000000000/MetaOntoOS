import test from 'node:test';
import assert from 'node:assert/strict';
import { rebaseModelingEdit, publicationRevisionMatches } from '../src/features/ontology/modeling-recovery.ts';
import { prepareEditor,rowFields } from '../src/features/ontology/modeling-fields.ts';
import { createOntologySeed } from '../src/services/ontology-service.ts';

test('recovery replays only my changed fields and row cells over concurrent updates', () => {
  const base={name:'动作',description:'原说明',parameters:[{id:'a',name:'参数A',type:'string',required:false,extension:1},{id:'b',name:'参数B',type:'number',required:false}]};
  const mine=structuredClone(base); mine.name='我的动作'; mine.parameters[0].required=true;
  const latest=structuredClone(base); latest.description='同事说明'; latest.parameters[0].type='boolean'; latest.parameters.push({id:'c',name:'同事参数',type:'date',required:false});
  const result=rebaseModelingEdit(base,mine,latest);
  assert.equal(result.value.name,'我的动作'); assert.equal(result.value.description,'同事说明');
  assert.deepEqual(result.value.parameters,[{id:'a',name:'参数A',type:'boolean',required:true,extension:1},{id:'b',name:'参数B',type:'number',required:false},{id:'c',name:'同事参数',type:'date',required:false}]);
  assert.equal(result.conflicts.length,0);
});
test('recovery surfaces overlapping cells and does not resurrect concurrently deleted edited rows silently', () => {
  const base={steps:[{id:'a',name:'原名',nextIds:[]}]};
  const result=rebaseModelingEdit(base,{steps:[{id:'a',name:'我的名称',nextIds:[]}]},{steps:[]});
  assert.ok(result.conflicts.some(i=>i.path.includes('a')));
  assert.equal(result.value.steps[0].name,'我的名称');
});
test('recovery keeps concurrent fixed semantic pins when adding another pin', () => {
  const base={semanticRefs:[{semanticId:'s',version:'1'}]};
  const result=rebaseModelingEdit(base,{semanticRefs:[...base.semanticRefs,{semanticId:'t',version:'2'}]},{semanticRefs:[...base.semanticRefs,{semanticId:'u',version:'3',extension:true}]});
  assert.deepEqual(result.value.semanticRefs,[{semanticId:'s',version:'1'},{semanticId:'u',version:'3',extension:true},{semanticId:'t',version:'2'}]);
});

for(const [name,mine,want] of [
  ['upgrade',[{semanticId:'s',version:'2'}],[{semanticId:'s',version:'2'}]],
  ['unlink',[],[]],
])test(`concurrent pin ${name} requires confirmation and replays that choice without the competing upgrade`,()=>{
  const base={semanticRefs:[{semanticId:'s',version:'1'},{semanticId:'s',version:'legacy',extension:'original'}]};
  const retained={semanticId:'s',version:'legacy',extension:'latest'};
  const result=rebaseModelingEdit(base,{semanticRefs:[...mine,base.semanticRefs[1]]},{semanticRefs:[{semanticId:'s',version:'3'},retained,{semanticId:'other',version:'4',extension:true}]});
  assert.equal(result.conflicts.length,1);
  assert.deepEqual(result.conflicts[0].mine,[...mine,base.semanticRefs[1]]);
  assert.deepEqual(result.value.semanticRefs,[...want,retained,{semanticId:'other',version:'4',extension:true}]);
  const again=rebaseModelingEdit(result.base,result.value,{semanticRefs:[{semanticId:'s',version:'5'},retained,{semanticId:'other',version:'4',extension:true},{semanticId:'added',version:'6'}]});
  assert.equal(again.conflicts.length,1);
  assert.deepEqual(again.value.semanticRefs,[...want,retained,{semanticId:'other',version:'4',extension:true},{semanticId:'added',version:'6'}]);
});

test('unchanged pins follow upgrades, identical upgrades agree, and independent same-semantic additions remain pins',()=>{
  const base={semanticRefs:[{semanticId:'s',version:'1'},{semanticId:'s',version:'legacy'}]};
  const latest={semanticRefs:[{semanticId:'s',version:'3'},base.semanticRefs[1]]};
  for(const mine of [base,latest]){
    const result=rebaseModelingEdit(base,mine,latest);
    assert.deepEqual(result.value,latest);assert.equal(result.conflicts.length,0);
  }
  const result=rebaseModelingEdit(base,{semanticRefs:[{semanticId:'s',version:'2'},base.semanticRefs[1]]},{semanticRefs:[...base.semanticRefs,{semanticId:'s',version:'extra',extension:true}]});
  assert.deepEqual(result.value.semanticRefs,[base.semanticRefs[1],{semanticId:'s',version:'extra',extension:true},{semanticId:'s',version:'2'}]);
  assert.equal(result.conflicts.length,0);
});

test('choosing a version in an overlapping pin group retains latest extensions for that exact published tuple',()=>{
  const result=rebaseModelingEdit([{semanticId:'s',version:'1'}],[{semanticId:'s',version:'2'}],[{semanticId:'s',version:'3'},{semanticId:'s',version:'2',extension:{latest:true}}]);
  assert.equal(result.conflicts.length,1);
  assert.deepEqual(result.value,[{semanticId:'s',version:'2',extension:{latest:true}}]);
});
test('publication cannot use a latest check to publish content unseen by the user', () => {
  assert.equal(publicationRevisionMatches(7,{revision:8}),false);
  assert.equal(publicationRevisionMatches(8,{revision:8}),true);
});
test('legacy named parameter acquires stable editor identity without losing a concurrent cell update',()=>{
  const base={parameters:[{id:'editor-row',name:'原参数',type:'string'}]};
  const result=rebaseModelingEdit(base,{parameters:[{id:'editor-row',name:'重命名',type:'string'}]},{parameters:[{name:'原参数',type:'number',extension:true}]});
  assert.deepEqual(result.value.parameters,[{id:'editor-row',name:'重命名',type:'number',extension:true}]);
});
test('explicit row reorder is replayed while preserving concurrent added rows',()=>{
  const base={parameters:[{id:'a',name:'A'},{id:'b',name:'B'}]};
  const result=rebaseModelingEdit(base,{parameters:[base.parameters[1],base.parameters[0]]},{parameters:[...base.parameters,{id:'c',name:'C'}]});
  assert.deepEqual(result.value.parameters.map(v=>v.id),['b','a','c']);
});
test('adopting a recovery provides a stable baseline for a second concurrent recovery',()=>{
  const base={parameters:[{id:'stable-row',name:'原参数',type:'string',required:false}]};
  const first=rebaseModelingEdit(base,{parameters:[{...base.parameters[0],name:'重命名'}]},{parameters:[{name:'原参数',type:'number',required:false}]});
  assert.ok(first.base,'preview must provide the aligned latest baseline');
  const second=rebaseModelingEdit(first.base,first.value,{parameters:[{name:'原参数',type:'boolean',required:false}]});
  assert.deepEqual(second.value.parameters,[{id:'stable-row',name:'重命名',type:'boolean',required:false}]);
});
test('new rows explicitly inserted between existing rows retain their placement in recovery',()=>{
  const base={parameters:[{id:'a',name:'A'},{id:'b',name:'B'}]};
  const mine={parameters:[base.parameters[0],{id:'new',name:'New'},base.parameters[1]]};
  const result=rebaseModelingEdit(base,mine,{parameters:[...base.parameters,{id:'colleague',name:'Colleague'}]});
  assert.deepEqual(result.value.parameters.map(v=>v.id),['a','new','b','colleague']);
});
test('two first editing sessions identify one legacy parameter and merge independent cells without duplication',()=>{
  const original={id:'legacy-action',parameters:[{name:'p',type:'string',required:false,importedExtension:'retained'}]};
  const first=prepareEditor(original),second=prepareEditor(original),mine=structuredClone(first);
  mine.parameters[0].required=true;second.parameters[0].type='number';
  const result=rebaseModelingEdit(first,mine,second);
  assert.equal(result.value.parameters.length,1);
  assert.deepEqual(result.value.parameters[0],{...second.parameters[0],required:true});
  assert.equal(result.conflicts.length,0);
});
test('legacy binding mappings and enum rows retain shared identity across first editing sessions',()=>{
  for(const original of [{id:'binding',mappings:[{propertyId:'p',sourceField:'original',extension:1}]},{id:'enum',settings:{values:[{value:'a',name:'原名',meaning:'原含义'}]}}]){
    const first=prepareEditor(original),second=prepareEditor(original),mine=structuredClone(first);
    if(original.mappings){mine.mappings[0].extension=2;second.mappings[0].sourceField='latest';}
    else{mine.settings.values[0].name='我的名称';second.settings.values[0].meaning='新的含义';}
    const result=rebaseModelingEdit(first,mine,second).value,rows=result.mappings||result.settings.values;
    assert.equal(rows.length,1);
    if(original.mappings){assert.equal(rows[0].sourceField,'latest');assert.equal(rows[0].extension,2);}
    else{assert.equal(rows[0].name,'我的名称');assert.equal(rows[0].meaning,'新的含义');}
  }
});
test('genuinely independent new rows keep distinct identities even if entered names match',()=>{
  const empty=rowFields('actions',createOntologySeed(),{} )[0].empty;
  const mine={parameters:[{...empty(),name:'same'}]},latest={parameters:[{...empty(),name:'same'}]};
  assert.notEqual(mine.parameters[0].id,latest.parameters[0].id);
  const result=rebaseModelingEdit({parameters:[]},mine,latest);
  assert.equal(result.value.parameters.length,2);
  assert.deepEqual(new Set(result.value.parameters.map(r=>r.id)),new Set([mine.parameters[0].id,latest.parameters[0].id]));
});
