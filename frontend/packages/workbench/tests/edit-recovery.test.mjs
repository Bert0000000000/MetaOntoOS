import test from 'node:test';
import assert from 'node:assert/strict';
import { previewEditRecovery } from '../src/features/ontology/edit-recovery.ts';

const copy = value => structuredClone(value);
const property = () => ({ id: 'amount', name: '金额', key: 'amount', type: 'number', origin: 'source', required: false, description: '原属性说明', semanticId: 'money', semanticIdVersion: '1.0' });
const object = () => ({ id: 'order', name: '订单', key: 'order', parentId: '', description: '原对象说明', identifier: '订单号', lifecycle: ['active'], semanticRefs: [{ semanticId: 'order', version: '1.0' }], properties: [property()] });
const snapshot = objects => ({ schemaVersion: 1, revision: 9, updatedAt: '2026-10-15T00:00:00Z', source: 'local', model: { schemaVersion: 2, working: { objects, relations: [], actions: [], flows: [], bindings: [], rules: [], identityRules: [], valueRules: [] }, semantics: { items: [] }, releases: [] } });
const objectEdit = (base = object()) => ({ kind: 'object', value: copy(base), base: copy(base), isNew: false, revision: 2 });
const propertyEdit = (base = property()) => ({ kind: 'property', ownerId: 'order', value: copy(base), base: copy(base), isNew: false, revision: 2 });
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

test('rebases my description onto the newer object, retaining its name, attributes and metadata', () => {
  const edit = objectEdit(); edit.value.description = '我的说明';
  edit.value.properties = []; edit.value.metadata = { stale: true };
  const saved = object(); saved.name = '销售订单'; saved.properties[0].name = '最新金额';
  saved.properties.push({ ...property(), id: 'tax', key: 'tax', name: '税额' });
  saved.metadata = { importedBy: 'newer' };
  const latest = snapshot([saved]);
  const result = previewEditRecovery(edit, latest);
  assert.equal(result.missing, false);
  assert.equal(result.edit.value.description, '我的说明');
  assert.equal(result.edit.value.name, '销售订单');
  assert.deepEqual(result.edit.value.properties, saved.properties);
  assert.deepEqual(result.edit.value.metadata, { importedBy: 'newer' });
  assert.equal(result.edit.revision, 9);
  assert.equal(result.edit.isNew, false);
  assert.deepEqual(result.edit.base, saved);
  assert.deepEqual(result.latest, latest);
  assert.deepEqual(result.differences.map(item => [item.key, item.latest, item.mine, item.conflict]), [
    ['name', '销售订单', '订单', false], ['description', '原对象说明', '我的说明', false],
  ]);
  assert.equal(result.differences.find(item => item.key === 'description').label, '业务说明');
});

test('flags fields changed differently by both editors, but preserves my reviewed choice', () => {
  const edit = objectEdit(); edit.value.name = '我的订单'; edit.value.description = '共同说明';
  const saved = object(); saved.name = '其他订单'; saved.description = '共同说明';
  const result = previewEditRecovery(edit, snapshot([saved]));
  assert.equal(result.edit.value.name, '我的订单');
  assert.deepEqual(result.differences.map(item => [item.key, item.conflict]), [['name', true]]);
});

test('property recovery keeps newer metadata and semantic pin versions unless I changed them', () => {
  const edit = propertyEdit(); edit.value.description = '我的属性说明'; edit.value.metadata = { stale: true };
  const saved = object();
  Object.assign(saved.properties[0], { semanticIdVersion: '2.0', unitSemanticId: 'currency', unitSemanticIdVersion: '3.0', enumSemanticId: 'status', enumSemanticIdVersion: '4.0', metadata: { newer: true } });
  const result = previewEditRecovery(edit, snapshot([saved]));
  assert.equal(result.edit.ownerId, 'order');
  assert.equal(result.edit.value.description, '我的属性说明');
  assert.equal(result.edit.value.semanticIdVersion, '2.0');
  assert.equal(result.edit.value.unitSemanticIdVersion, '3.0');
  assert.equal(result.edit.value.enumSemanticIdVersion, '4.0');
  assert.deepEqual(result.edit.value.metadata, { newer: true });
  assert.deepEqual(result.edit.base, saved.properties[0]);
  assert.equal(result.differences.some(item => item.key === 'metadata'), false);
});

test('property user edits can remove optional fields and detect semantic version conflicts', () => {
  const base = { ...property(), expression: 'old', example: 'old' };
  const edit = propertyEdit(base); delete edit.value.expression; edit.value.example = ''; edit.value.required = true; edit.value.semanticIdVersion = 'mine';
  const saved = object(); saved.properties[0] = { ...base, semanticIdVersion: 'latest' };
  const result = previewEditRecovery(edit, snapshot([saved]));
  assert.equal(result.edit.value.expression, undefined);
  assert.equal(result.edit.value.example, '');
  assert.equal(result.edit.value.required, true);
  assert.equal(result.differences.find(item => item.key === 'semanticIdVersion')?.conflict, true);
  assert.equal(result.differences.find(item => item.key === 'required')?.mine, '是');
});

test('missing existing objects retain input and do not become new records', () => {
  const edit = objectEdit(); edit.value.description = '保留我的输入';
  const result = previewEditRecovery(edit, snapshot([]));
  assert.equal(result.missing, true);
  assert.equal(result.edit.isNew, false);
  assert.deepEqual(result.edit.value, edit.value);
  assert.equal(result.edit.revision, 9);
  assert.deepEqual(result.differences, []);
});

test('missing properties and removed owners both retain the existing property input', () => {
  const edit = propertyEdit(); edit.value.description = '保留属性输入';
  const saved = object(); saved.properties = [];
  for (const latest of [snapshot([saved]), snapshot([])]) {
    const result = previewEditRecovery(edit, latest);
    assert.equal(result.missing, true);
    assert.equal(result.edit.isNew, false);
    assert.deepEqual(result.edit.value, edit.value);
    assert.equal(result.edit.ownerId, 'order');
  }
});

test('new unsaved objects and properties retain complete input even without an owner or with a matching ID', () => {
  for (const edit of [objectEdit(), propertyEdit()]) {
    edit.isNew = true; delete edit.base; edit.value.metadata = { privateDraft: true };
    edit.value.name = '未保存输入';
    for (const latest of [snapshot([]), snapshot([object()])]) {
      const result = previewEditRecovery(edit, latest);
      assert.equal(result.missing, false);
      assert.equal(result.edit.isNew, true);
      assert.equal(result.edit.revision, 9);
      assert.deepEqual(result.edit.value, edit.value);
      assert.deepEqual(result.differences, []);
    }
  }
});

test('legacy buffers without a base apply editable input and expose differences for review', () => {
  const edit = objectEdit(); delete edit.base; edit.value.description = '<b>缓冲说明</b>'; edit.value.properties = [];
  const saved = object(); saved.name = '更新的订单'; saved.metadata = { latestOnly: true };
  const result = previewEditRecovery(edit, snapshot([saved]));
  assert.equal(result.edit.value.name, '订单');
  assert.equal(result.edit.value.description, '<b>缓冲说明</b>');
  assert.deepEqual(result.edit.value.properties, saved.properties);
  assert.deepEqual(result.edit.value.metadata, { latestOnly: true });
  assert.deepEqual(result.edit.base, saved);
  assert.deepEqual(result.differences.map(item => [item.key, item.conflict]), [['name', false], ['description', false]]);
  assert.equal(result.differences.find(item => item.key === 'description').mine, '<b>缓冲说明</b>');
});

test('array field comparison uses content and semantic references remain pinned', () => {
  const edit = objectEdit(); edit.value.lifecycle = ['active', 'closed'];
  edit.value.semanticRefs = [{ version: '1.0', semanticId: 'order' }];
  const saved = object(); saved.semanticRefs = [{ semanticId: 'order', version: '2.0' }];
  const result = previewEditRecovery(edit, snapshot([saved]));
  assert.deepEqual(result.edit.value.lifecycle, ['active', 'closed']);
  assert.deepEqual(result.edit.value.semanticRefs, [{ semanticId: 'order', version: '2.0' }]);
  assert.equal(result.differences.find(item => item.key === 'semanticRefs').conflict, false);
  assert.equal(typeof result.differences.find(item => item.key === 'lifecycle').mine, 'string');
});

test('recovery never mutates inputs and returns an independently editable draft and base', () => {
  const edit = objectEdit(); edit.value.description = '我的说明';
  const latest = snapshot([object()]);
  const editBefore = copy(edit), latestBefore = copy(latest);
  freeze(edit); freeze(latest);
  const result = previewEditRecovery(edit, latest);
  assert.notEqual(result.edit.value, edit.value);
  assert.notEqual(result.edit.base, latest.model.working.objects[0]);
  result.edit.value.properties[0].name = '后续属性编辑';
  result.edit.value.semanticRefs[0].version = 'new';
  result.edit.base.properties[0].name = '基线副本';
  assert.deepEqual(edit, editBefore);
  assert.deepEqual(latest, latestBefore);
  assert.equal(result.edit.value.properties[0].name, '后续属性编辑');
  assert.equal(result.edit.base.semanticRefs[0].version, '1.0');
});
