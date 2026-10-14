const test = require('node:test');
const assert = require('node:assert/strict');
let O = {};
try { O = require('../assets/ontology-state.js'); } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || !error.message.includes('ontology-state.js')) throw error;
}
const clone = value => JSON.parse(JSON.stringify(value));
const object = (id = 'extra') => ({id, name: '附加业务对象', key: id, description: '业务定义示例', identifier: 'id', lifecycle: ['active'], semanticRefs: [], properties: []});
const ready = store => assert.equal(O.checkRelease(store, '示例企业业务范围', '核对本次变更').ok, true);
const blocked = result => { assert.equal(result.ok, false); assert.ok(result.errors.length); };

test('demo exposes a valid integrated working model with pinned semantics and three objects', () => {
  assert.equal(typeof O.createDemo, 'function', 'Integrated ontology state API is available');
  const store = O.createDemo();
  assert.equal(store.schemaVersion, 2);
  assert.deepEqual(store.working.objects.map(o => o.id), ['partner', 'work-item', 'resource']);
  assert.equal(store.sources.length, 3);
  assert.ok(store.working.objects.every(o => o.semanticRefs.every(r => r.version === '1.0')));
  assert.deepEqual(O.validate(store), []);
});

test('object hierarchy organizes three existing objects without inheriting definitions', () => {
  assert.equal(typeof O.objectHierarchy, 'function');
  const store = O.createDemo();
  const hierarchy = O.objectHierarchy(store);
  assert.equal(store.working.objects.length, 3);
  assert.deepEqual(hierarchy.find(node => node.id === 'resource'), {id: 'resource', depth: 1, parentId: 'work-item', path: ['work-item', 'resource'], children: []});
  assert.ok(hierarchy.find(node => node.id === 'work-item').children.includes('resource'));
  assert.equal(hierarchy.find(node => node.id === 'partner').depth, 0);
  const data = {...object('child'), parentId: 'partner', properties: []};
  assert.equal(O.upsert(store, 'objects', data).ok, true);
  assert.deepEqual(O.currentObject(store, 'child').properties, []);
  assert.ok(!store.working.actions.some(action => action.objectId === 'child'));
});

test('object hierarchy rejects missing parents self parenting and ancestor cycles without mutation', () => {
  const store = O.createDemo(), before = clone(store);
  blocked(O.upsert(store, 'objects', {...clone(O.currentObject(store, 'partner')), parentId: 'missing'}));
  blocked(O.upsert(store, 'objects', {...clone(O.currentObject(store, 'partner')), parentId: 'partner'}));
  const cycle = O.upsert(store, 'objects', {...clone(O.currentObject(store, 'work-item')), parentId: 'resource'});
  blocked(cycle);
  assert.ok(cycle.errors.some(error => error.includes('循环')));
  assert.deepEqual(store, before);
});

test('child objects appear in parent deletion impacts even without business relations', () => {
  const store = O.createDemo();
  O.upsert(store, 'objects', object('root-only'));
  O.upsert(store, 'objects', {...object('child-only'), parentId: 'root-only'});
  const result = O.remove(store, 'objects', 'root-only');
  blocked(result);
  assert.ok(result.impacts.some(impact => impact.id === 'child-only' && impact.collection === 'objects' && impact.reason.includes('父')));
  assert.equal(O.remove(store, 'objects', 'child-only').ok, true);
  assert.equal(O.remove(store, 'objects', 'root-only').ok, true);
});

test('legacy schema two objects without parentId remain valid independent roots', () => {
  const store = O.createDemo();
  store.working.objects.forEach(object => delete object.parentId);
  assert.deepEqual(O.validate(store), []);
  assert.ok(O.objectHierarchy(store).every(node => node.depth === 0 && node.parentId === ''));
});

test('business lineage follows transitive upstream and downstream relations independently of hierarchy', () => {
  assert.equal(typeof O.objectLineage, 'function');
  const store = O.createDemo();
  const partner = O.objectLineage(store, 'partner');
  assert.deepEqual(partner.upstream, []);
  assert.deepEqual(partner.downstream, ['work-item', 'resource']);
  assert.deepEqual(partner.edges.map(edge => edge.id), ['partner-work', 'work-resource']);
  const middle = O.objectLineage(store, 'work-item');
  assert.deepEqual(middle.upstream, ['partner']);
  assert.deepEqual(middle.downstream, ['resource']);
  O.remove(store, 'relations', 'work-resource');
  assert.ok(!O.objectLineage(store, 'work-item').downstream.includes('resource'));
  assert.equal(O.objectHierarchy(store).find(node => node.id === 'resource').parentId, 'work-item');
});

test('business lineage handles relation cycles and bidirectional edges without duplicate or self results', () => {
  assert.equal(typeof O.objectLineage, 'function');
  const store = O.createDemo();
  assert.equal(O.upsert(store, 'relations', {id: 'resource-partner', name: '资源反馈伙伴', from: 'resource', to: 'partner', direction: 'forward', cardinality: 'one-many', condition: '反馈关联'}).ok, true);
  const cyclic = O.objectLineage(store, 'partner');
  assert.deepEqual(new Set(cyclic.upstream), new Set(['work-item', 'resource']));
  assert.deepEqual(new Set(cyclic.downstream), new Set(['work-item', 'resource']));
  assert.equal(cyclic.edges.length, 3);
  O.remove(store, 'relations', 'resource-partner');
  const relation = clone(store.working.relations[0]);
  assert.equal(O.upsert(store, 'relations', {...relation, direction: 'bidirectional'}).ok, true);
  const both = O.objectLineage(store, 'partner');
  assert.deepEqual(both.upstream, ['work-item']);
  assert.deepEqual(both.downstream, ['work-item', 'resource']);
  assert.ok(!both.upstream.includes('partner') && !both.downstream.includes('partner'));
});

test('entity summary deduplicates three source records into one released business entity', () => {
  assert.equal(typeof O.entitySummary, 'function');
  const store = O.createDemo(), before = clone(store);
  const summary = O.entitySummary(store, 'partner');
  assert.equal(summary.count, 1);
  assert.deepEqual(summary.recordIds, ['partner-001']);
  assert.equal(summary.status, 'ready');
  assert.equal(summary.definitionVersion, '1.0');
  assert.equal(summary.availableSources, 3);
  assert.equal(summary.totalSources, 3);
  assert.deepEqual(store, before);
});

test('entity summary counts additional known identifiers once and does not accumulate child objects', () => {
  assert.equal(typeof O.entitySummary, 'function');
  const store = O.createDemo();
  for (const source of store.sources.slice(0, 2)) source.entities.find(entity => entity.id === 'partner').records.push({id: 'partner-002', name: '另一示例对象', updatedAt: '2026-10-14T04:00:00.000Z'});
  assert.equal(O.entitySummary(store, 'partner').count, 2);
  assert.equal(O.entitySummary(store, 'work-item').count, 1);
});

test('partial source availability returns an explicitly partial known entity count', () => {
  assert.equal(typeof O.entitySummary, 'function');
  const store = O.createDemo();
  store.sources.find(source => source.id === 'source-b').status = 'unavailable';
  const summary = O.entitySummary(store, 'partner');
  assert.equal(summary.count, 1);
  assert.equal(summary.status, 'partial');
  assert.equal(summary.availableSources, 2);
  assert.equal(summary.totalSources, 3);
  assert.ok(summary.reason);
  store.sources.forEach(source => source.status = 'unavailable');
  assert.equal(O.entitySummary(store, 'partner').count, null);
  assert.equal(O.entitySummary(store, 'partner').status, 'unavailable');
});

test('available sources with no fixed records yield zero instead of an unavailable count', () => {
  assert.equal(typeof O.entitySummary, 'function');
  const store = O.createDemo();
  store.sources.forEach(source => source.entities.find(entity => entity.id === 'partner').records = []);
  assert.equal(O.entitySummary(store, 'partner').count, 0);
  assert.equal(O.entitySummary(store, 'partner').status, 'ready');
});

test('nonempty records without any unified identifier yield unknown count rather than zero entities', () => {
  const store = O.createDemo();
  store.sources.forEach(source => source.entities.find(entity => entity.id === 'partner').records = [{name: '缺少标识的记录'}, {id: ' ', name: '空白标识的记录'}]);
  const before = clone(store), summary = O.entitySummary(store, 'partner');
  assert.equal(summary.count, null);
  assert.equal(summary.status, 'unavailable');
  assert.equal(summary.availableSources, 0);
  assert.ok(summary.reason.includes('标识'));
  assert.deepEqual(store, before);
});

test('mixed valid and missing identifiers preserve known counts and identify partial source coverage', () => {
  const store = O.createDemo();
  store.sources[0].entities.find(entity => entity.id === 'partner').records.push({name: '没有标识的额外记录'});
  store.sources[1].entities.find(entity => entity.id === 'partner').records = [{id: '', name: '不可识别记录'}];
  const before = clone(store), summary = O.entitySummary(store, 'partner');
  assert.equal(summary.count, 1);
  assert.equal(summary.status, 'partial');
  assert.equal(summary.availableSources, 2);
  assert.deepEqual(summary.recordIds, ['partner-001']);
  assert.deepEqual(store, before);
});

test('a binding whose identifier field is absent from the source structure cannot report an entity count', () => {
  const store = O.createDemo();
  store.sources.forEach(source => source.entities.find(entity => entity.id === 'partner').fields = ['name', 'status', 'quantity']);
  const summary = O.entitySummary(store, 'partner');
  assert.equal(summary.count, null);
  assert.equal(summary.status, 'unavailable');
  assert.ok(summary.reason.includes('标识'));
});

test('entity summary uses published bindings and distinguishes an unbound or unpublished object', () => {
  assert.equal(typeof O.entitySummary, 'function');
  const store = O.createDemo();
  store.working.bindings = store.working.bindings.filter(binding => binding.objectId !== 'partner');
  assert.equal(O.entitySummary(store, 'partner').count, 1);
  store.releases[0].snapshot.bindings = store.releases[0].snapshot.bindings.filter(binding => binding.objectId !== 'partner');
  assert.equal(O.entitySummary(store, 'partner').count, null);
  assert.equal(O.entitySummary(store, 'partner').status, 'no-bindings');
  store.releases = [];
  assert.equal(O.entitySummary(store, 'partner').count, null);
  assert.equal(O.entitySummary(store, 'partner').status, 'not-published');
});

test('object create update and delete operate on working definitions', () => {
  const store = O.createDemo();
  const history = clone(store.releases);
  assert.equal(O.upsert(store, 'objects', object()).ok, true);
  assert.equal(O.currentObject(store, 'extra').name, '附加业务对象');
  assert.equal(O.upsert(store, 'objects', {...object(), name: '修订业务对象'}).ok, true);
  assert.equal(O.currentObject(store, 'extra').name, '修订业务对象');
  assert.equal(O.remove(store, 'objects', 'extra').ok, true);
  assert.equal(O.currentObject(store, 'extra'), null);
  assert.deepEqual(store.releases, history);
});

test('referenced objects cannot be deleted and report concrete definitions', () => {
  const store = O.createDemo();
  const before = clone(store);
  const impacts = O.dependencies(store, 'objects', 'partner');
  assert.ok(impacts.some(i => i.collection === 'relations' && i.id && i.name && i.reason));
  assert.ok(impacts.some(i => i.collection === 'actions'));
  const result = O.remove(store, 'objects', 'partner');
  blocked(result);
  assert.deepEqual(result.impacts, impacts);
  assert.deepEqual(store, before);
});

test('properties can be added edited and deleted without changing released snapshots', () => {
  const store = O.createDemo(), history = clone(store.releases);
  const data = {id: 'partner-note', name: '补充说明', key: 'note', type: 'string', origin: 'platform', required: false, description: '企业补充含义'};
  assert.equal(O.upsertProperty(store, 'partner', data).ok, true);
  assert.equal(O.upsertProperty(store, 'partner', {...data, name: '业务补充说明'}).ok, true);
  assert.equal(O.currentObject(store, 'partner').properties.find(p => p.id === data.id).name, '业务补充说明');
  assert.equal(O.removeProperty(store, 'partner', data.id).ok, true);
  assert.deepEqual(store.releases, history);
});

test('property removal is blocked by bindings identity and value rules', () => {
  const store = O.createDemo();
  const result = O.removeProperty(store, 'partner', 'partner-name');
  blocked(result);
  assert.ok(result.impacts.some(i => i.collection === 'bindings'));
  assert.ok(result.impacts.some(i => i.collection === 'identityRules'));
  assert.ok(result.impacts.some(i => i.collection === 'valueRules'));
});

test('public property dependencies identify the same impacts as protected property removal', () => {
  const store = O.createDemo();
  const impacts = O.dependencies(store, 'properties', 'partner-name');
  assert.ok(impacts.some(i => i.collection === 'bindings'));
  assert.ok(impacts.some(i => i.collection === 'identityRules'));
  assert.ok(impacts.every(i => i.id && i.name && i.reason));
  assert.deepEqual(impacts, O.removeProperty(store, 'partner', 'partner-name').impacts);
  assert.deepEqual(O.dependencies(store, 'properties', 'unknown-property'), []);
});

test('action definitions referenced by process steps cannot be deleted', () => {
  const store = O.createDemo();
  const result = O.remove(store, 'actions', 'maintain-partner');
  blocked(result);
  assert.ok(result.impacts.some(i => i.collection === 'flows'));
});

test('changing an actions object cannot retain a parameter reference from another object', () => {
  const store = O.createDemo();
  const action = {...clone(store.working.actions[0]), id: 'context-action', key: 'context_action'};
  assert.equal(O.upsert(store, 'actions', action).ok, true);
  const before = clone(store);
  const invalid = O.upsert(store, 'actions', {...action, objectId: 'resource'});
  blocked(invalid);
  assert.ok(invalid.errors.some(error => error.includes('参数') && error.includes('属性')));
  assert.deepEqual(store, before);
  assert.equal(O.upsert(store, 'actions', {...action, objectId: 'resource', parameters: [{name: 'name', type: 'string', required: true, propertyId: 'resource-name'}]}).ok, true);
  assert.equal(O.upsert(store, 'actions', {...action, objectId: 'resource', parameters: [{name: 'name', type: 'string', required: true, propertyId: ''}]}).ok, true);
});

for (const collection of ['relations', 'actions', 'flows', 'rules', 'identityRules', 'valueRules']) {
  test(`${collection} support create update and delete of an unreferenced definition`, () => {
    const store = O.createDemo(), history = clone(store.releases);
    const data = {...clone(store.working[collection][0]), id: `extra-${collection}`, key: `extra_${collection}`, name: `附加${collection}定义`};
    assert.equal(O.upsert(store, collection, data).ok, true);
    assert.equal(O.upsert(store, collection, {...data, name: '修订定义说明'}).ok, true);
    assert.equal(store.working[collection].find(i => i.id === data.id).name, '修订定义说明');
    assert.equal(O.remove(store, collection, data.id).ok, true);
    assert.ok(!store.working[collection].some(i => i.id === data.id));
    assert.deepEqual(store.releases, history);
  });
}

test('bindings can be revised and removed when an alternative retains required property sources', () => {
  const store = O.createDemo(), history = clone(store.releases);
  const data = {...clone(store.working.bindings[0]), id: 'extra-binding', name: '补充来源对应'};
  assert.equal(O.upsert(store, 'bindings', data).ok, true);
  assert.equal(O.upsert(store, 'bindings', {...data, description: '重新核对源对应'}).ok, true);
  assert.equal(O.remove(store, 'bindings', data.id).ok, true);
  const dependent = O.remove(store, 'bindings', store.working.bindings[0].id);
  blocked(dependent);
  assert.ok(dependent.impacts.some(i => i.collection === 'valueRules'));
  assert.deepEqual(store.releases, history);
});

test('invalid references cannot replace a valid working definition', () => {
  const store = O.createDemo(), before = clone(store);
  blocked(O.upsert(store, 'relations', {id: 'bad-relation', name: '无效关系', from: 'missing', to: 'partner', direction: 'forward', cardinality: '1:n', condition: ''}));
  assert.deepEqual(store, before);
});

test('incomplete business descriptions can be saved as drafts but block release review', () => {
  const store = O.createDemo();
  const action = {id: 'draft-action', name: '尚待完善的动作', objectId: 'partner'};
  assert.equal(O.upsert(store, 'actions', action).ok, true);
  const rule = {id: 'draft-rule', name: '尚待澄清的业务规则', objectId: 'partner', expression: ''};
  assert.equal(O.upsert(store, 'rules', rule).ok, true);
  blocked(O.checkRelease(store, '示例范围', '补充草稿'));
  assert.ok(store.working.actions.some(a => a.id === action.id));
});

test('an empty record reference uses the objects default fixed example', () => {
  const store = O.createDemo();
  assert.equal(O.queryObject(store, 'partner', '').recordId, 'partner-001');
  assert.equal(O.queryObject(store, 'partner', '').status, 'ready');
});

test('neutral object examples do not claim an unrelated published semantic', () => {
  const store = O.createDemo();
  assert.ok(!O.currentObject(store, 'work-item').semanticRefs.some(r => r.semanticId === 'partner'));
  assert.ok(!O.currentObject(store, 'resource').properties.some(p => p.semanticId === 'partner'));
});

test('duplicate property keys and missing semantic versions are rejected', () => {
  const store = O.createDemo();
  blocked(O.upsertProperty(store, 'partner', {id: 'duplicate-name', name: '重复属性', key: 'name', type: 'string', origin: 'platform'}));
  blocked(O.upsert(store, 'objects', {...object(), semanticRefs: [{semanticId: 'partner', version: '9.9'}]}));
});

test('source configuration is excluded from ontology CRUD', () => {
  const store = O.createDemo(), sources = clone(store.sources);
  blocked(O.upsert(store, 'sources', {id: 'source-a', name: '修改源配置'}));
  blocked(O.remove(store, 'sources', 'source-a'));
  assert.deepEqual(store.sources, sources);
});

test('semantic removal blocks object and property references and archives unused published history', () => {
  const store = O.createDemo();
  const result = O.remove(store, 'semantics', 'partner');
  blocked(result);
  assert.ok(result.impacts.some(i => i.collection === 'objects' && i.reason));
  const semantic = store.semantics.items.find(i => i.id === 'entity-key');
  const history = clone(semantic.versions);
  blocked(O.remove(store, 'semantics', 'entity-key', 'viewer'));
  assert.equal(O.remove(store, 'semantics', 'entity-key').ok, true);
  assert.ok(!store.semantics.items.some(i => i.id === 'entity-key'));
  assert.deepEqual(store.archivedSemantics.find(i => i.id === 'entity-key').versions, history);
});

test('semantic deletion retains meanings referenced by published snapshots after all working references are removed', () => {
  const store = O.createDemo(), releases = clone(store.releases);
  for (const object of [...store.working.objects]) {
    const next = clone(object);
    next.semanticRefs = next.semanticRefs.filter(ref => ref.semanticId !== 'partner');
    for (const property of next.properties) for (const field of ['semanticId', 'unitSemanticId', 'enumSemanticId']) if (property[field] === 'partner') delete property[field];
    assert.equal(O.upsert(store, 'objects', next).ok, true);
  }
  const before = clone(store), query = O.queryObject(store, 'partner', 'partner-001');
  const result = O.remove(store, 'semantics', 'partner');
  blocked(result);
  assert.ok(result.impacts.some(impact => impact.reason.includes('1.0') && impact.reason.includes('历史引用')));
  assert.ok(store.semantics.items.find(item => item.id === 'partner').versions.some(version => version.version === '1.0'));
  assert.deepEqual(O.queryObject(store, 'partner', 'partner-001'), query);
  assert.deepEqual(store.releases, releases);
  assert.deepEqual(store, before);
});

test('viewer cannot change definitions properties restore or candidate decisions', () => {
  const store = O.createDemo();
  O.propose(store, '增加一个业务对象和数量核对规则');
  const before = clone(store);
  blocked(O.upsert(store, 'objects', object(), 'viewer'));
  blocked(O.remove(store, 'objects', 'resource', 'viewer'));
  blocked(O.upsertProperty(store, 'partner', {id: 'x', name: '只读属性', key: 'x', type: 'string', origin: 'platform'}, 'viewer'));
  blocked(O.removeProperty(store, 'partner', 'partner-name', 'viewer'));
  blocked(O.restore(store, '1.0', 'viewer'));
  blocked(O.applyCandidate(store, store.candidates[0].id, 'viewer'));
  blocked(O.rejectCandidate(store, store.candidates[0].id, 'viewer'));
  blocked(O.resolveException(store, store.exceptions[0].id, '核对说明', '示例范围', 'viewer'));
  assert.deepEqual(store, before);
});

test('publication requires successful current review scope and change note', () => {
  const store = O.createDemo(), before = clone(store.releases);
  blocked(O.publish(store, '示例范围', '变更说明'));
  blocked(O.checkRelease(store, '', '说明'));
  blocked(O.checkRelease(store, '范围', ''));
  assert.deepEqual(store.releases, before);
});

test('publishing captures isolated definitions and does not modify semantics facts or historical releases', () => {
  const store = O.createDemo(), before = clone(store);
  assert.equal(O.upsert(store, 'objects', {...clone(store.working.objects[0]), description: '新的业务含义'}).ok, true);
  ready(store);
  const result = O.publish(store, '示例企业业务范围', '核对本次变更');
  assert.equal(result.ok, true);
  assert.equal(result.version, '1.1');
  assert.deepEqual(store.releases[0], before.releases[0]);
  assert.deepEqual(store.sources, before.sources);
  assert.deepEqual(store.semantics, before.semantics);
  store.working.objects[0].description = '未发布追加修改';
  assert.equal(store.releases.at(-1).snapshot.objects[0].description, '新的业务含义');
});

test('edits or changed scope after review require a fresh review', () => {
  const store = O.createDemo();
  ready(store);
  blocked(O.publish(store, '不同范围', '核对本次变更'));
  ready(store);
  O.upsert(store, 'objects', object());
  blocked(O.publish(store, '示例企业业务范围', '核对本次变更'));
});

test('an editor without publish permission can edit but cannot publish', () => {
  const store = O.createDemo();
  assert.equal(O.upsert(store, 'objects', object(), 'no-publish').ok, true);
  ready(store);
  const before = clone(store.releases);
  blocked(O.publish(store, '示例企业业务范围', '核对本次变更', 'no-publish'));
  assert.deepEqual(store.releases, before);
});

test('restoring an older release creates a draft and preserves all history and facts', () => {
  const store = O.createDemo();
  O.upsert(store, 'objects', object()); ready(store); O.publish(store, '示例企业业务范围', '核对本次变更');
  const history = clone(store.releases), facts = clone(store.sources);
  assert.equal(O.restore(store, '1.0').ok, true);
  assert.equal(O.currentObject(store, 'extra'), null);
  assert.deepEqual(store.releases, history);
  assert.deepEqual(store.sources, facts);
  blocked(O.publish(store, '示例企业业务范围', '核对本次变更'));
});

test('business object query uses released definitions and keeps source values and maintenance locations', () => {
  const store = O.createDemo(), before = clone(store);
  const view = O.queryObject(store, 'partner', 'partner-001');
  assert.equal(view.definitionVersion, '1.0');
  const quantity = view.values.find(v => v.propertyId === 'partner-quantity');
  assert.equal(quantity.adoptedValue, 8);
  assert.ok(quantity.conflict);
  assert.ok(quantity.reason);
  assert.ok(quantity.sources.length >= 2);
  assert.ok(quantity.sources.every(s => s.sourceId && s.name && s.updatedAt && s.maintenanceLocation));
  assert.deepEqual(store, before);
  O.upsertProperty(store, 'partner', {id: 'only-draft', name: '仅草稿', key: 'only_draft', type: 'string', origin: 'platform'});
  assert.ok(!O.queryObject(store, 'partner', 'partner-001').values.some(v => v.propertyId === 'only-draft'));
});

test('unavailable authoritative source cannot silently fall back to a lower priority source', () => {
  const store = O.createDemo();
  store.sources.find(s => s.id === 'source-a').status = 'unavailable';
  const before = clone(store);
  const view = O.queryObject(store, 'partner', 'partner-001');
  const quantity = view.values.find(v => v.propertyId === 'partner-quantity');
  assert.equal(quantity.adoptedValue, null);
  assert.equal(view.status, 'exception');
  assert.ok(quantity.reason.includes('不可用'));
  assert.ok(quantity.sources.some(s => s.sourceId === 'source-b' && s.value === 11));
  assert.deepEqual(store, before);
});

test('an unpublished model and an unknown record return an explicit unavailable view', () => {
  const store = O.createDemo();
  assert.equal(O.queryObject(store, 'partner', 'missing-record').status, 'not-found');
  store.releases = [];
  assert.equal(O.queryObject(store, 'partner', 'partner-001').status, 'not-published');
});

test('AI proposal remains a candidate until explicitly applied to a working draft', () => {
  const store = O.createDemo(), working = clone(store.working), releases = clone(store.releases);
  const candidates = O.propose(store, '补充一个业务协作对象以及数量不能为负的规则');
  assert.ok(candidates.some(c => c.kind === 'object'));
  assert.ok(candidates.some(c => c.kind === 'rule'));
  assert.ok(candidates.every(c => c.basis && c.question && c.status === 'pending'));
  assert.deepEqual(store.working, working);
  const candidate = candidates.find(c => c.kind === 'object');
  const result = O.applyCandidate(store, candidate.id);
  assert.equal(result.ok, true);
  assert.ok(O.currentObject(store, result.id));
  assert.deepEqual(store.releases, releases);
  blocked(O.applyCandidate(store, candidate.id));
});

test('natural language modeling proposes objects relations rules and flows with explicit simulation and questions', () => {
  const store = O.createDemo(), working = clone(store.working), releases = clone(store.releases);
  const candidates = O.propose(store, '业务伙伴参与业务事项，维护信息前先核对状态。');
  assert.deepEqual(new Set(candidates.map(c => c.kind)), new Set(['object', 'relation', 'rule', 'flow']));
  assert.ok(candidates.every(c => c.status === 'pending' && c.basis.includes('模拟') && c.question));
  assert.deepEqual(store.working, working);
  assert.deepEqual(store.releases, releases);
});

test('modeling candidates use the selected object as relation rule and flow context', () => {
  const store = O.createDemo();
  const action = {...clone(store.working.actions[0]), id: 'maintain-resource', key: 'maintain_resource', objectId: 'resource', parameters: [{name: 'name', type: 'string', required: true, propertyId: 'resource-name'}]};
  assert.equal(O.upsert(store, 'actions', action).ok, true);
  const candidates = O.propose(store, '业务资源参与事项并核对数量', 'resource');
  assert.equal(candidates.find(c => c.kind === 'relation').data.from, 'resource');
  assert.equal(candidates.find(c => c.kind === 'rule').data.objectId, 'resource');
  assert.ok(candidates.find(c => c.kind === 'rule').data.propertyIds.includes('resource-quantity'));
  const flow = candidates.find(c => c.kind === 'flow');
  assert.equal(flow.data.objectId, 'resource');
  assert.ok(flow.data.steps.some(s => s.actionId === 'maintain-resource'));
  assert.equal(O.applyCandidate(store, flow.id).ok, true);
});

test('pending candidates can be revised without applying their definition or replacing their basis', () => {
  assert.equal(typeof O.updateCandidate, 'function');
  const store = O.createDemo();
  const candidate = O.propose(store, '核对业务数量').find(c => c.kind === 'rule');
  const before = clone(store.working), releases = clone(store.releases), facts = clone(store.sources);
  const basis = candidate.basis;
  const result = O.updateCandidate(store, candidate.id, {...clone(candidate.data), name: '修订数量判断', description: '限定有效业务对象', expression: 'quantity >= 1', candidateClarification: '已补充适用范围，仍需业务人员核对例外'});
  assert.equal(result.ok, true);
  const revised = store.candidates.find(c => c.id === candidate.id);
  assert.equal(revised.basis, basis);
  assert.equal(revised.status, 'pending');
  assert.equal(revised.revised, true);
  assert.equal(revised.name, '修订数量判断');
  assert.equal(revised.question, '已补充适用范围，仍需业务人员核对例外');
  assert.equal(revised.data.expression, 'quantity >= 1');
  assert.ok(!('candidateClarification' in revised.data));
  assert.deepEqual(store.working, before);
  assert.deepEqual(store.releases, releases);
  assert.deepEqual(store.sources, facts);
  assert.equal(O.applyCandidate(store, candidate.id).ok, true);
  blocked(O.updateCandidate(store, candidate.id, {...candidate.data, name: '不能修改已采用候选'}));
});

test('candidate revision blocks viewer and leaves rejected candidates immutable', () => {
  assert.equal(typeof O.updateCandidate, 'function');
  const store = O.createDemo();
  const candidate = O.propose(store, '定义业务对象')[0];
  const before = clone(store);
  blocked(O.updateCandidate(store, candidate.id, {...candidate.data, name: '只读修订'}, 'viewer'));
  assert.deepEqual(store, before);
  assert.equal(O.rejectCandidate(store, candidate.id).ok, true);
  const rejected = clone(store);
  blocked(O.updateCandidate(store, candidate.id, {...candidate.data, name: '重写已拒绝候选'}));
  assert.deepEqual(store, rejected);
});

test('revised candidate references are validated on explicit adoption and never auto applied', () => {
  assert.equal(typeof O.updateCandidate, 'function');
  const store = O.createDemo(), before = clone(store.working);
  const candidate = O.propose(store, '修订关系').find(c => c.kind === 'relation');
  assert.equal(O.updateCandidate(store, candidate.id, {...candidate.data, name: '尚待明确的关系', from: 'unknown-object', description: '需要继续核对目标'}).ok, true);
  blocked(O.applyCandidate(store, candidate.id));
  assert.deepEqual(store.working, before);
  assert.equal(store.candidates.find(c => c.id === candidate.id).status, 'pending');
});

for (const [kind, collection] of [['relation', 'relations'], ['flow', 'flows']]) {
  test(`applying an AI ${kind} candidate only creates a connected working definition`, () => {
    const store = O.createDemo(), releases = clone(store.releases), facts = clone(store.sources);
    const candidate = O.propose(store, '补充业务参与关系及维护信息流程').find(c => c.kind === kind);
    assert.ok(candidate, `A ${kind} candidate is available for review`);
    const result = O.applyCandidate(store, candidate.id);
    assert.equal(result.ok, true);
    const definition = store.working[collection].find(d => d.id === result.id);
    assert.ok(definition);
    if (kind === 'relation') {
      assert.equal(definition.from, 'partner');
      assert.equal(definition.to, 'work-item');
    } else {
      assert.equal(definition.objectId, 'partner');
      assert.ok(definition.steps.some(s => s.actionId === 'maintain-partner'));
      assert.ok(definition.scope && definition.exceptionPath && definition.endCondition);
    }
    assert.deepEqual(O.validate(store), []);
    assert.deepEqual(store.releases, releases);
    assert.deepEqual(store.sources, facts);
  });
}

test('rule candidates create a rule draft while rejected candidates never alter definitions', () => {
  const store = O.createDemo();
  const candidates = O.propose(store, '数量校验');
  const rule = candidates.find(c => c.kind === 'rule');
  const result = O.applyCandidate(store, rule.id);
  assert.equal(result.ok, true);
  assert.ok(store.working.rules.some(r => r.id === result.id));
  const before = clone(store.working);
  assert.equal(O.rejectCandidate(store, candidates.find(c => c.status === 'pending').id).ok, true);
  assert.deepEqual(store.working, before);
});

test('exception resolution records explanation and scope without writing source facts', () => {
  const store = O.createDemo(), facts = clone(store.sources), history = clone(store.releases);
  const id = store.exceptions[0].id;
  blocked(O.resolveException(store, id, '', '示例范围'));
  assert.equal(O.resolveException(store, id, '已核对不同来源的计量含义，暂保持原权威规则', '本次核对示例').ok, true);
  const exception = store.exceptions.find(e => e.id === id);
  assert.equal(exception.status, 'resolved');
  assert.ok(exception.resolution.note);
  assert.equal(exception.resolution.scope, '本次核对示例');
  assert.deepEqual(store.sources, facts);
  assert.deepEqual(store.releases, history);
});

test('exception revisions preserve prior conclusions and explain unchanged adopted values', () => {
  const store = O.createDemo(), facts = clone(store.sources), history = clone(store.releases);
  const id = store.exceptions[0].id;
  assert.equal(O.resolveException(store, id, '第一轮核对，保留权威来源值', '当前业务对象').ok, true);
  const first = clone(store.exceptions[0].resolution);
  assert.equal(first.before.adoptedValue, 8);
  assert.deepEqual(first.before, first.after);
  assert.ok(first.explanation);
  assert.equal(O.resolveException(store, id, '补充差异原因，仍不覆盖任何事实', '当前业务对象数量').ok, true);
  const exception = store.exceptions[0];
  assert.deepEqual(exception.resolutionHistory, [first]);
  assert.equal(exception.resolution.note, '补充差异原因，仍不覆盖任何事实');
  assert.equal(exception.resolution.before.definitionVersion, '1.0');
  assert.deepEqual(exception.resolution.before, exception.resolution.after);
  assert.deepEqual(store.sources, facts);
  assert.deepEqual(store.releases, history);
  const before = clone(store);
  blocked(O.resolveException(store, id, '只读修改', '范围', 'viewer'));
  assert.deepEqual(store, before);
});
