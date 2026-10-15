import test from 'node:test';
import assert from 'node:assert/strict';
import { createOntologySeed, ONTOLOGY_STORAGE_KEY } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ontology = require('../../../docs/prototypes/assets/ontology-state.js');
const data = require('../../../docs/prototypes/assets/data-state.js');
const application = require('../../../docs/prototypes/assets/application-state.js');
const implementation = await import('../src/framework/dashboard.ts').catch(() => ({}));
const readDashboard = implementation.readDashboard ?? (() => undefined);
const models = { ontology: ontology.createDemo, data: data.createDemo, application: application.createDemo };
const keys = { ontology: 'metaontoos-ontology-workbench-v2', data: 'metaontoos-data-workbench-v1', application: 'metaontoos-application-center-v1' };
const storage = (values = {}) => ({ getItem: key => values[key] ?? null });
test('dashboard uses the same formal model as the object frontend',()=>{
  const model=createOntologySeed();
  model.working.objects.push({id:'device',key:'device',name:'设备',parentId:'',identifier:'设备编号',description:'',lifecycle:[],semanticRefs:[],properties:[]});
  const envelope=JSON.stringify({schemaVersion:1,revision:1,source:'local',updatedAt:'2026-10-15T00:00:00.000Z',model});
  assert.equal(readDashboard(storage({[ONTOLOGY_STORAGE_KEY]:envelope}),models).ontology.objects,4);
  assert.equal(readDashboard(storage({[ONTOLOGY_STORAGE_KEY]:'{bad'}),models).ontology.objects,null);
});

test('a fresh browser counts the same examples as the three center pages', () => {
  const result = readDashboard(storage(), models);
  assert.deepEqual(result, {
    ontology: { objects: 3, relations: 2, properties: 9, semantics: 7, actions: 1, flows: 1 },
    data: { sources: 4, assets: 4 },
    application: { apps: 1, flows: 1, forms: 1, dashboards: 1 },
  });
});

test('saved working definitions take precedence over seed data and published snapshots', () => {
  const state = ontology.createDemo();
  state.working.objects.push({ id: 'new-object', name: '新对象', properties: [] });
  state.working.relations = [];
  const result = readDashboard(storage({ [keys.ontology]: JSON.stringify(state) }), models);
  assert.equal(result?.ontology.objects, 4);
  assert.equal(result?.ontology.relations, 0);
});

test('data metrics use the data center envelope and application dashboards are counted once per page', () => {
  const source = data.createDemo();
  source.sources = [{ id: 'only-source' }];
  source.assets = [];
  const apps = application.createDemo();
  apps.apps[0].draft.pages.push({ id: 'second-board', name: '另一看板', type: 'dashboard', components: [] });
  apps.apps[0].releases.push(structuredClone(apps.apps[0].releases[0]));
  const result = readDashboard(storage({
    [keys.data]: JSON.stringify({ state: source, ui: { nav: 'assets' } }),
    [keys.application]: JSON.stringify(apps),
  }), models);
  assert.deepEqual(result?.data, { sources: 1, assets: 0 });
  assert.equal(result?.application.dashboards, 2);
});

test('valid empty collections display zero instead of the initial examples', () => {
  const empty = ontology.createDemo();
  for (const key of ['objects', 'relations', 'actions', 'flows']) empty.working[key] = [];
  empty.semantics.items = [];
  const result = readDashboard(storage({ [keys.ontology]: JSON.stringify(empty) }), models);
  assert.deepEqual(result?.ontology, { objects: 0, relations: 0, properties: 0, semantics: 0, actions: 0, flows: 0 });
});

test('malformed saved content stays unavailable without hiding healthy centers', () => {
  for (const raw of ['{bad', '', 'null', '{"schemaVersion":1}', '{"schemaVersion":2,"working":{"objects":[null]}}']) {
    const result = readDashboard(storage({ [keys.ontology]: raw }), models);
    assert.equal(result?.ontology.objects, null);
    assert.equal(result?.data.sources, 4);
    assert.equal(result?.application.apps, 1);
  }
});

test('unreadable storage and missing model files never invent zero or example counts', () => {
  const unavailable = { ontology: { objects: null, relations: null, properties: null, semantics: null, actions: null, flows: null }, data: { sources: null, assets: null }, application: { apps: null, flows: null, forms: null, dashboards: null } };
  assert.deepEqual(readDashboard({ getItem() { throw new Error('Storage denied'); } }, models), unavailable);
  assert.deepEqual(readDashboard(storage(), {}), unavailable);
});

test('refresh reads the latest saved state without modifying browser data', () => {
  const values = {};
  const store = storage(values);
  assert.equal(readDashboard(store, models)?.application.apps, 1);
  const state = application.createDemo();
  state.apps = [];
  values[keys.application] = JSON.stringify(state);
  const before = JSON.stringify(values);
  assert.equal(readDashboard(store, models)?.application.apps, 0);
  assert.equal(JSON.stringify(values), before);
});

test('resource totals follow application directories and omit soft-deleted flows and forms', () => {
  const state = application.createDemo();
  state.flows[0].deleted = true;
  state.forms[0].deleted = true;
  const result = readDashboard(storage({ [keys.application]: JSON.stringify(state) }), models);
  assert.equal(result?.application.flows, 0);
  assert.equal(result?.application.forms, 0);
  assert.equal(result?.application.apps, 1);
});
