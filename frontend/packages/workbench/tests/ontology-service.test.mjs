import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createOntologyService, createOntologySeed, validateOntologyModel, objectDependencies, propertyDependencies, ONTOLOGY_STORAGE_KEY, readOntologyFrontendModel } from '../src/services/ontology-service.ts';

const legacyKey = 'metaontoos-ontology-workbench-v2';
const prototype = createRequire(import.meta.url)('../../../../docs/prototypes/assets/ontology-state.js');
const copy = value => structuredClone(value);
function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
function draft(id = 'draft', parentId = '') {
  return { id, name: '草稿', key: id.replaceAll('-', '_'), parentId, description: '', identifier: '', lifecycle: [], semanticRefs: [], properties: [] };
}

test('canonical seed preserves complete prototype collections and independent instances', () => {
  const seed = createOntologySeed();
  const expected = structuredClone(prototype.createDemo());
  expected.working.measures = [];
  assert.deepEqual(seed, expected);
  assert.equal(seed.working.objects.length, 3);
  assert.equal(seed.working.bindings.length, 9);
  assert.equal(seed.releases.length, 1);
  assert.deepEqual(validateOntologyModel(seed), []);
  seed.working.objects[0].name = 'changed';
  assert.equal(createOntologySeed().working.objects[0].name, '业务伙伴');
});

test('save survives new service instances and leaves legacy storage untouched', async () => {
  const old = JSON.stringify(prototype.createDemo());
  const store = storage({ [legacyKey]: old });
  const first = await createOntologyService(store).load();
  first.model.working.objects[0].description = '';
  const saved = await createOntologyService(store).save(first.model, first.revision);
  const loaded = await createOntologyService(store).load();
  assert.equal(saved.revision, 1);
  assert.deepEqual(loaded, saved);
  assert.equal(loaded.source, 'local');
  assert.equal(store.data.get(legacyKey), old);
  assert.deepEqual(loaded.model.releases, prototype.createDemo().releases);
});

test('explicit import preserves all old content and writes only the new namespace', async () => {
  const old = prototype.createDemo();
  old.working.objects[0].example = '用户示例';
  old.customMetadata = { retained: true };
  const encoded = JSON.stringify(old);
  const store = storage({ [legacyKey]: encoded });
  const service = createOntologyService(store);
  assert.equal((await service.load()).source, 'seed');
  assert.equal(store.data.has(ONTOLOGY_STORAGE_KEY), false);
  const result = await service.importPrototype(0);
  assert.equal(result.source, 'imported');
  assert.deepEqual(result.model, old);
  assert.equal(store.data.get(legacyKey), encoded);
  assert.deepEqual(await createOntologyService(store).load(), result);
});

test('parallel saves with the same revision cannot overwrite one another', async () => {
  const store = storage();
  const modelA = createOntologySeed(), modelB = createOntologySeed();
  modelA.working.objects[0].name = 'A';
  modelB.working.objects[0].name = 'B';
  const results = await Promise.allSettled([createOntologyService(store).save(modelA, 0), createOntologyService(store).save(modelB, 0)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /修订|冲突/);
  assert.equal((await createOntologyService(store).load()).model.working.objects[0].name, 'A');
});

test('malformed persisted data fails rather than returning a seed', async () => {
  const store = storage({ [ONTOLOGY_STORAGE_KEY]: '{broken' });
  await assert.rejects(createOntologyService(store).load(), /格式|读取/);
  for (const mutate of [m => m.working.objects[0].properties.push(null), m => m.semantics.items[0].versions.push(null), m => m.working.flows[0].steps = [null], m => m.working.bindings[0].mappings = [null], m => m.releases[0].snapshot.objects[0].lifecycle = null]) {
    const model = createOntologySeed(); mutate(model);
    store.data.set(ONTOLOGY_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, revision: 1, updatedAt: '2026-10-15T00:00:00.000Z', source: 'local', model }));
    await assert.rejects(createOntologyService(store).load(), /格式|无效|列表/);
  }
});

test('storage failures propagate and never report a successful save', async () => {
  await assert.rejects(createOntologyService({ getItem() { throw new Error('denied'); }, setItem() {} }).load(), /denied/);
  const store = storage();
  store.setItem = () => { throw new Error('quota'); };
  await assert.rejects(createOntologyService(store).save(createOntologySeed(), 0), /quota/);
  assert.equal(store.data.has(ONTOLOGY_STORAGE_KEY), false);
});

test('aborting before commit causes no storage mutation', async () => {
  const controller = new AbortController(), store = storage();
  const request = createOntologyService(store).save(createOntologySeed(), 0, controller.signal);
  controller.abort();
  await assert.rejects(request, error => error.name === 'AbortError');
  assert.equal(store.data.has(ONTOLOGY_STORAGE_KEY), false);
  const second = new AbortController();
  store.getItem = () => { second.abort(); return null; };
  await assert.rejects(createOntologyService(store).save(createOntologySeed(), 0, second.signal), error => error.name === 'AbortError');
  assert.equal(store.data.has(ONTOLOGY_STORAGE_KEY), false);
});

test('hierarchy supports empty-description drafts without copying parent properties', async () => {
  const store = storage(), model = createOntologySeed();
  model.working.objects.push(draft('child', 'partner'));
  const saved = await createOntologyService(store).save(model, 0);
  assert.deepEqual(saved.model.working.objects.at(-1).properties, []);
  const cycle = copy(saved.model);
  cycle.working.objects[0].parentId = 'child';
  assert.match(validateOntologyModel(cycle).join('\n'), /循环/);
});

test('draft validation rejects duplicate identifiers, invalid fields and dangling references', () => {
  for (const mutate of [m => m.working.objects.push(copy(m.working.objects[0])), m => m.working.objects[0].parentId = 'missing', m => m.working.objects[0].lifecycle.push('active'), m => m.working.objects[0].properties[0].origin = 'invalid', m => m.working.objects[0].properties[0].type = 'invalid', m => m.working.objects[0].properties[0].required = 'yes', m => m.working.rules[0].propertyIds = ['missing'], m => m.working.rules[0].dependsOnRuleIds = ['missing'], m => m.working.flows[0].steps[0].nextIds = ['missing'], m => m.working.flows[0].steps[1].actionId = 'missing', m => m.working.relations[0].to = 'missing', m => m.working.actions[0].parameters[0].propertyId = 'resource-name', m => m.working.objects[0].properties[0].inputPropertyIds = ['missing'], m => m.working.bindings[0].sourceId = 'missing']) {
    const model = createOntologySeed(); mutate(model);
    assert.ok(validateOntologyModel(model).length > 0);
  }
});

test('semantic references require pinned versions of the correct kind', () => {
  for (const mutate of [m => delete m.working.objects[0].properties[1].enumSemanticIdVersion, m => m.working.objects[0].properties[1].enumSemanticId = 'quantity-unit', m => m.working.objects[0].properties[2].unitSemanticId = 'status', m => m.working.objects[0].semanticRefs[0].version = '9.9', m => m.working.objects[0].properties[0].semanticId = 'candidate']) {
    const model = createOntologySeed(); mutate(model);
    assert.ok(validateOntologyModel(model).length > 0);
  }
  const model = createOntologySeed();
  model.semantics.items.find(item => item.id === 'status').versions.push({ version: '2.0', snapshot: { kind: 'term' } });
  assert.deepEqual(validateOntologyModel(model), []);
});

test('object and property dependency reports protect live references without blocking edits on immutable history', () => {
  const model = createOntologySeed();
  assert.match(objectDependencies(model, 'work-item').join('\n'), /子对象/);
  assert.match(objectDependencies(model, 'partner').join('\n'), /关系/);
  assert.doesNotMatch(objectDependencies(model, 'partner').join('\n'), /发布历史/);
  const deps = propertyDependencies(model, 'partner', 'partner-name').join('\n');
  assert.match(deps, /绑定/); assert.match(deps, /识别/); assert.match(deps, /动作/); assert.doesNotMatch(deps, /发布历史/);
  model.working.objects[0].identifier = 'name';
  assert.match(propertyDependencies(model, 'partner', 'partner-name').join('\n'), /标识/);
});

test('direct array deletion and property key changes cannot bypass dependencies', async () => {
  for (const mutate of [m => m.working.objects = m.working.objects.filter(o => o.id !== 'partner'), m => m.working.objects[0].properties = m.working.objects[0].properties.filter(p => p.id !== 'partner-name'), m => m.working.objects[0].properties[0].key = 'renamed', m => m.releases = [], m => m.releases[0].snapshot.objects[0].name = 'tampered']) {
    const store = storage(), model = createOntologySeed(); mutate(model);
    await assert.rejects(createOntologyService(store).save(model, 0), /引用|依赖|历史/);
    assert.equal(store.data.has(ONTOLOGY_STORAGE_KEY), false);
  }
});

test('unreferenced objects and properties can be removed after save', async () => {
  const store = storage(), service = createOntologyService(store), model = createOntologySeed();
  const object = draft();
  object.properties.push({ id: 'p', name: '属性', key: 'p', type: 'string', origin: 'platform', required: false, description: '' });
  model.working.objects.push(object);
  const first = await service.save(model, 0);
  first.model.working.objects.at(-1).properties = [];
  const second = await service.save(first.model, first.revision);
  second.model.working.objects = second.model.working.objects.filter(o => o.id !== 'draft');
  assert.equal((await service.save(second.model, second.revision)).revision, 3);
});

test('initialized frontend state is retained even when legacy data is corrupt', async () => {
  const store = storage({ [legacyKey]: '{broken' }), service = createOntologyService(store);
  const snapshot = await service.save(createOntologySeed(), 0);
  const before = store.data.get(ONTOLOGY_STORAGE_KEY);
  await assert.rejects(service.importPrototype(snapshot.revision), /已有|首次|初始化/);
  assert.equal(store.data.get(ONTOLOGY_STORAGE_KEY), before);
});

test('same-save unlinking cannot bypass old object or property dependencies', async () => {
  const store = storage(), service = createOntologyService(store), model = createOntologySeed();
  const owner = draft('owner'), child = draft('dependent', 'owner');
  owner.identifier = 'identity';
  owner.properties = [{ id: 'identity', name: '标识', key: 'identity', type: 'string', origin: 'platform', required: true, description: '' }];
  model.working.objects.push(owner, child);
  const first = await service.save(model, 0);
  const removeBoth = copy(first.model);
  removeBoth.working.objects = removeBoth.working.objects.filter(o => !['owner', 'dependent'].includes(o.id));
  await assert.rejects(service.save(removeBoth, first.revision), /子对象/);
  const renameIdentity = copy(first.model);
  renameIdentity.working.objects.find(o => o.id === 'owner').identifier = '';
  renameIdentity.working.objects.find(o => o.id === 'owner').properties[0].key = 'changed';
  await assert.rejects(service.save(renameIdentity, first.revision), /标识/);
});

test('save captures submitted values and reports failed write readback', async () => {
  const store = storage(), model = createOntologySeed();
  model.working.objects[0].name = 'submitted';
  const request = createOntologyService(store).save(model, 0);
  model.working.objects[0].name = 'later edit';
  assert.equal((await request).model.working.objects[0].name, 'submitted');
  const discarded = storage(); discarded.setItem = () => {};
  await assert.rejects(createOntologyService(discarded).save(createOntologySeed(), 0), /读回/);
});

test('semantic publication snapshots cannot be modified through draft save', async () => {
  for (const mutate of [m => m.semantics.items[0].versions[0].snapshot.definition = 'changed', m => m.semantics.items[0].versions.push({ version: '2.0', snapshot: { kind: 'concept' } })]) {
    const model = createOntologySeed(); mutate(model);
    await assert.rejects(createOntologyService(storage()).save(model, 0), /语义.*历史|语义.*发布/);
  }
});

test('archived semantic publications validate historical references but cannot be newly referenced', async () => {
  const model = createOntologySeed();
  const semantic = model.semantics.items.find(item => item.id === 'partner');
  model.archivedSemantics.push(semantic);
  model.semantics.items = model.semantics.items.filter(item => item.id !== 'partner');
  model.working.objects[0].semanticRefs = [];
  assert.deepEqual(validateOntologyModel(model), []);
  const old = JSON.stringify(model), store = storage({ [legacyKey]: old });
  assert.deepEqual((await createOntologyService(store).importPrototype(0)).model, model);
  model.working.objects[0].semanticRefs = [{ semanticId: 'partner', version: '1.0' }];
  assert.match(validateOntologyModel(model).join('\n'), /工作草稿.*语义/);
});

test('flow step property lists reject dangling or malformed references', () => {
  for (const value of [['missing'], [null], 'partner-name']) {
    const model = createOntologySeed();
    model.working.flows[0].steps[0].propertyIds = value;
    assert.ok(validateOntologyModel(model).length);
  }
});

test('enum properties require a pinned enum meaning', () => {
  const model = createOntologySeed();
  delete model.working.objects[0].properties[1].enumSemanticId;
  delete model.working.objects[0].properties[1].enumSemanticIdVersion;
  assert.match(validateOntologyModel(model).join('\n'), /枚举|enum/);
});

test('a genuinely empty model remains empty after readback', async () => {
  const model = { schemaVersion: 2, working: { objects: [], relations: [], actions: [], flows: [], bindings: [], rules: [], identityRules: [], valueRules: [] }, semantics: { items: [] }, releases: [] };
  const store = storage({ [legacyKey]: JSON.stringify(model) });
  assert.deepEqual(validateOntologyModel(model), []);
  await createOntologyService(store).importPrototype(0);
  assert.deepEqual((await createOntologyService(store).load()).model, model);
});

test('readonly dashboard helper returns null only when the new storage key is absent', () => {
  const store = storage({ [legacyKey]: '{broken' });
  assert.equal(readOntologyFrontendModel(store), null);
  assert.equal(store.data.has(ONTOLOGY_STORAGE_KEY), false);
  for (const raw of ['', '{broken', JSON.stringify({ schemaVersion: 99, model: createOntologySeed() })]) {
    store.data.set(ONTOLOGY_STORAGE_KEY, raw);
    assert.throws(() => readOntologyFrontendModel(store), /格式/);
  }
  assert.throws(() => readOntologyFrontendModel({ getItem() { throw new Error('access denied'); } }), /access denied/);
});

test('readonly dashboard helper preserves empty models and rejects malformed nested data', async () => {
  const empty = { schemaVersion: 2, working: { objects: [], relations: [], actions: [], flows: [], bindings: [], rules: [], identityRules: [], valueRules: [] }, semantics: { items: [] }, releases: [] };
  const store = storage({ [legacyKey]: JSON.stringify(empty) });
  await createOntologyService(store).importPrototype(0);
  const before = store.data.get(ONTOLOGY_STORAGE_KEY);
  assert.deepEqual(readOntologyFrontendModel(store), empty);
  assert.equal(store.data.get(ONTOLOGY_STORAGE_KEY), before);
  const snapshot = JSON.parse(before);
  snapshot.model.working.objects = [null];
  store.data.set(ONTOLOGY_STORAGE_KEY, JSON.stringify(snapshot));
  assert.throws(() => readOntologyFrontendModel(store), /无效/);
});

test('legacy migration rejects every existing new-key envelope including revision zero', async () => {
  const old = createOntologySeed();
  old.releases[0].version = 'legacy-history';
  for (const revision of [0, 4]) {
    const model = createOntologySeed();
    model.working.objects[0].name = '正式用户编辑';
    const encoded = JSON.stringify({ schemaVersion: 1, revision, updatedAt: '2026-10-15T00:00:00.000Z', source: 'local', model });
    const store = storage({ [ONTOLOGY_STORAGE_KEY]: encoded, [legacyKey]: JSON.stringify(old) });
    await assert.rejects(createOntologyService(store).importPrototype(revision), /已有|首次|初始化/);
    assert.equal(store.data.get(ONTOLOGY_STORAGE_KEY), encoded);
  }
});

test('property ID lists in every typed collection protect prior dependencies during same-save deletion', async () => {
  for (const collection of ['actions', 'flows', 'bindings', 'rules', 'identityRules', 'valueRules']) {
    const model = createOntologySeed(), store = storage(), service = createOntologyService(store);
    model.working.objects[0].properties.push({ id: 'extra-property', name: '额外属性', key: 'extra', type: 'string', origin: 'platform', required: false, description: '' });
    const reference = model.working[collection][0];
    reference.propertyIds = [...(reference.propertyIds || []), 'extra-property'];
    const baseline = await service.save(model, 0);
    const next = copy(baseline.model);
    next.working[collection][0].propertyIds = next.working[collection][0].propertyIds.filter(id => id !== 'extra-property');
    next.working.objects[0].properties = next.working.objects[0].properties.filter(prop => prop.id !== 'extra-property');
    assert.deepEqual(validateOntologyModel(next), []);
    assert.ok(propertyDependencies(baseline.model, 'partner', 'extra-property').length, collection);
    await assert.rejects(service.save(next, baseline.revision), /依赖/, collection);
    assert.equal((await service.load()).revision, baseline.revision);
  }
});

test('business types, origins and keys reject padded noncanonical codes', () => {
  for (const mutate of [
    m => { m.working.objects[0].properties[1].type = ' enum '; delete m.working.objects[0].properties[1].enumSemanticId; delete m.working.objects[0].properties[1].enumSemanticIdVersion; },
    m => m.working.objects[0].properties[0].type = ' string ',
    m => m.working.objects[0].properties[0].origin = ' source ',
    m => m.working.objects[0].key = ' partner ',
    m => m.working.objects[0].properties[0].key = ' name ',
    m => m.working.actions[0].key = ' maintain_partner ',
  ]) {
    const model = createOntologySeed(); mutate(model);
    assert.ok(validateOntologyModel(model).length, 'padded code must fail');
  }
});
