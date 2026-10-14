'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const modulePath = path.resolve(__dirname, '../assets/application-flow-reference.js');
const R = fs.existsSync(modulePath) ? require(modulePath) : {};
const O = require('../assets/ontology-state.js');
const clone = value => JSON.parse(JSON.stringify(value));
function catalog() {
  return {schemaVersion: 1, apps: [{id: 'operations', name: '协作应用', draft: {refs: [{kind: 'object', id: 'partner', version: '1.0'}]}}], flows: [
    {id: 'flow-own-1', appId: 'operations', name: '伙伴核对', status: 'published', draft: {name: '尚未发布的修改', objectRefs: [{id: 'resource', version: '1.0'}]}, versions: [{version: '1.0', snapshot: {name: '伙伴核对', objectRefs: [{id: 'partner', version: '1.0'}]}}, {version: '1.1', snapshot: {name: '伙伴核对新版', objectRefs: [{id: 'partner', version: '1.0'}]}}]},
    {id: 'flow-draft', appId: 'operations', name: '未发布流程', status: 'draft', versions: []}
  ]};
}
function input(overrides = {}) { return {applicationId: 'operations', flowId: 'flow-own-1', flowVersion: '1.0', objectId: 'partner', ...overrides}; }
function attach(store, reference = input()) {
  store.working.flows[0].steps.push({id: 'app-ref-1', name: '引用应用流程', kind: 'application-flow', applicationId: reference.applicationId, flowId: reference.flowId, flowVersion: reference.flowVersion, nextIds: []});
  store.working.flows[0].objectId = reference.objectId;
  return store;
}

test('fixed references use application ownership and a published snapshot without copying the flow', () => {
  assert.equal(typeof R.createStep, 'function');
  const source = catalog(), before = clone(source);
  const result = R.createStep(source, input());
  assert.equal(result.ok, true);
  assert.equal(result.step.kind, 'application-flow');
  assert.equal(result.step.applicationId, 'operations');
  assert.equal(result.step.flowId, 'flow-own-1');
  assert.equal(result.step.flowVersion, '1.0');
  assert.equal(result.step.name, '伙伴核对');
  assert.ok(!('snapshot' in result.step));
  assert.ok(!('steps' in result.step));
  assert.deepEqual(source, before);
});

test('references reject missing, unpublished, cross-application, wrong-version and unrelated shared object selections', () => {
  assert.equal(typeof R.createStep, 'function');
  for (const overrides of [{flowId: 'missing'}, {flowId: 'flow-draft'}, {applicationId: 'other-app'}, {flowVersion: 'draft'}, {objectId: 'resource'}]) {
    const source = catalog(), before = clone(source);
    assert.equal(R.createStep(source, input(overrides)).ok, false, JSON.stringify(overrides));
    assert.deepEqual(source, before);
  }
});

test('published older versions remain fixed when the draft and newest version change', () => {
  assert.equal(typeof R.createStep, 'function');
  const source = catalog();
  source.flows[0].status = 'draft';
  assert.equal(R.createStep(source, input()).ok, true);
  assert.equal(R.createStep(source, input()).step.name, '伙伴核对');
  source.flows[0].versions[1].snapshot.objectRefs = [{id: 'resource'}];
  assert.equal(R.createStep(source, input()).ok, true);
  assert.equal(R.createStep(source, input({flowVersion: '1.1'})).ok, false);
});

test('draft check and publish require the freshly read catalog while legacy ontology compositions still validate', () => {
  assert.equal(typeof O.validateAppFlowRefs, 'function');
  assert.deepEqual(O.validateAppFlowRefs(O.createDemo(), null), []);
  const store = attach(O.createDemo()), source = catalog();
  assert.deepEqual(O.validateAppFlowRefs(store, source), []);
  assert.equal(O.checkRelease(store, '示例范围', '固定应用流程引用', source).ok, true);
  const removed = clone(source); removed.flows = [];
  const before = clone(store.releases);
  assert.equal(O.publish(store, '示例范围', '固定应用流程引用', 'editor', removed).ok, false);
  assert.deepEqual(store.releases, before);
  assert.equal(O.publish(store, '示例范围', '固定应用流程引用', 'editor', source).ok, true);
  assert.ok(O.validateAppFlowRefs(store, null).length > 0);
});

test('removing an ontology step only removes its relation and reconnects no nonexistent step', () => {
  assert.equal(typeof R.removeStepReference, 'function');
  const source = catalog(), before = clone(source), store = attach(O.createDemo());
  store.working.flows[0].steps[0].nextIds.push('app-ref-1');
  const releases = clone(store.releases);
  assert.equal(R.removeStepReference(store, 'partner-maintenance', 'app-ref-1', 'viewer').ok, false);
  assert.equal(R.removeStepReference(store, 'partner-maintenance', 'app-ref-1', 'editor').ok, true);
  assert.ok(!store.working.flows[0].steps.some(step => step.id === 'app-ref-1'));
  assert.ok(!store.working.flows[0].steps.some(step => step.nextIds.includes('app-ref-1')));
  assert.deepEqual(source, before);
  assert.deepEqual(store.releases, releases);
});

test('application flow links preserve the dsh embed route and independently identify app plus flow', () => {
  assert.equal(typeof R.applicationUrl, 'function');
  assert.equal(R.applicationUrl('operations', 'flow-own-1'), 'application-center.html#operations/flows/flow-own-1');
  const url = R.applicationUrl('operations', 'flow-own-1', {enabled: true, urlFor: (_file, _center, page) => new URL('https://example.test/application-center.html?embed=dsh&center=APP&page=' + page)});
  assert.equal(url, 'https://example.test/application-center.html?embed=dsh&center=APP&page=APP-05#operations/flows/flow-own-1');
});

test('catalog readback fails closed on malformed storage rather than inventing a source flow', () => {
  assert.equal(typeof R.readCatalog, 'function');
  const M = {createDemo: catalog, upgrade: value => value};
  const source = catalog();
  assert.deepEqual(R.readCatalog({getItem: () => JSON.stringify(source)}, M), source);
  assert.ok(R.readCatalog({getItem: () => '{broken'}, M).loadError);
  assert.deepEqual(R.readCatalog({getItem: () => '{broken'}, M).flows, []);
  assert.deepEqual(R.readCatalog({getItem: () => null}, M), source);
});

test('unreferenced property editing and removal still work when the model contains a valid application flow reference', () => {
  const store = attach(O.createDemo()), source = catalog();
  const created = O.upsertProperty(store, 'partner', {name: '补充说明', key: 'extra_note', type: 'string', origin: 'platform'}, 'editor', source);
  assert.equal(created.ok, true);
  assert.equal(O.removeProperty(store, 'partner', created.id, 'editor', source).ok, true);
  assert.ok(!store.working.objects.find(object => object.id === 'partner').properties.some(property => property.id === created.id));
  assert.equal(store.working.flows[0].steps.at(-1).flowId, 'flow-own-1');
});
