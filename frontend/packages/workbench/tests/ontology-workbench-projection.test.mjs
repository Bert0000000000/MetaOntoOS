import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  ProjectionError,
  projectWorkbenchModel,
  restoreWorkbenchModel,
  synthesizeWorkbenchModel,
  workbenchModelFromDefinition,
} from '../src/services/ontology-workbench-projection.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/legacy-mirror-model.json', import.meta.url), 'utf8'));
const workbenchModel = fixture.sections.source;
const key = {modelId: 'local-ontology', version: '22'};
const meta = {revision: 22, updatedAt: '2026-10-26T02:39:14.803Z'};

test('every workbench partition survives project -> restore (lossless round trip)', () => {
  const definition = projectWorkbenchModel(workbenchModel, key, meta);
  assert.deepEqual(Object.keys(definition).sort(), ['modelId', 'objectTypes', 'relationTypes', 'sections', 'version']);
  assert.deepEqual(definition.sections.snapshot, meta);
  assert.deepEqual(restoreWorkbenchModel(definition), workbenchModel);
});

test('the typed core is a derived view: property kinds, relation roles and cardinality bounds', () => {
  const definition = projectWorkbenchModel(workbenchModel, key);
  assert.deepEqual(definition.objectTypes.map(type => type.id), ['partner', 'work-item']);
  assert.deepEqual(definition.objectTypes[0].properties.map(property => property.kind), ['string', 'enum', 'date']);
  const relation = definition.relationTypes[0];
  assert.deepEqual(relation.roles.map(role => [role.id, role.objectTypeIds, role.min, role.max]), [
    ['from', ['partner'], 1, 1],
    ['to', ['work-item'], 0, Number.MAX_SAFE_INTEGER],
  ]);
  const {sections: _sections, ...typedCore} = definition;
  assert.deepEqual(typedCore.objectTypes[0].properties[0], {id: 'partner-name', kind: 'string', required: true, name: '名称', key: 'partner_name', origin: 'source', description: '业务名称'});
});

test('an unknown property type or cardinality is refused instead of silently dropped', () => {
  const brokenType = structuredClone(workbenchModel);
  brokenType.working.objects[0].properties[0].type = 'geometry';
  assert.throws(() => projectWorkbenchModel(brokenType, key), (error) => error instanceof ProjectionError && error.code === 'UNSUPPORTED_PROPERTY_TYPE');
  const brokenCardinality = structuredClone(workbenchModel);
  brokenCardinality.working.relations[0].cardinality = 'many:many';
  assert.throws(() => projectWorkbenchModel(brokenCardinality, key), (error) => error instanceof ProjectionError && error.code === 'UNSUPPORTED_CARDINALITY');
  const brokenRelation = structuredClone(workbenchModel);
  delete brokenRelation.working.relations[0].from;
  assert.throws(() => projectWorkbenchModel(brokenRelation, key), (error) => error instanceof ProjectionError && error.code === 'INVALID_RELATION');
});

test('restore refuses a definition without the lossless sections source', () => {
  const {sections: _sections, ...core} = projectWorkbenchModel(workbenchModel, key);
  assert.throws(() => restoreWorkbenchModel(core), (error) => error instanceof ProjectionError && error.code === 'SECTIONS_MISSING');
});

test('a kernel-origin model without sections is synthesised into the workbench shape instead of failing to open', () => {
  const {sections: _sections, ...core} = projectWorkbenchModel(workbenchModel, key);
  const opened = workbenchModelFromDefinition(core);
  assert.deepEqual(opened.working.objects.map(object => object.id), ['partner', 'work-item']);
  assert.deepEqual(opened.working.relations[0].cardinality, '1:n');
  assert.deepEqual(opened.working.actions, []);
  assert.deepEqual(opened.working.measures, []);
  assert.deepEqual(opened.semantics.items, []);
  assert.deepEqual(opened.releases, []);
  assert.equal(opened.working.objects[0].properties[0].type, 'string');
  assert.deepEqual(synthesizeWorkbenchModel(core).working.objects[1].properties.map(property => property.id), ['work-title']);
});

test('the sections-bearing definition keeps fields the typed core cannot express', () => {
  const definition = projectWorkbenchModel(workbenchModel, key, meta);
  const restored = workbenchModelFromDefinition(definition);
  assert.deepEqual(restored.working.actions[0], {id: 'action-maintain-partner', objectId: 'partner', name: '维护业务伙伴', key: 'maintain_partner', description: '只定义动作意义'});
  assert.deepEqual(restored.working.identityRules[0].keys, ['partner-name']);
  assert.deepEqual(restored.semantics.items.map(item => item.id), ['partner', 'partner-tier']);
  assert.deepEqual(restored.releases.map(release => release.version), ['v1.0']);
  assert.equal(restored.working.objects[0].identifier, '统一业务标识');
});

test('a rich relation role contract survives projection and kernel-origin synthesis without flattening to from/to', () => {
  const rich = structuredClone(workbenchModel);
  const relation = rich.working.relations[0];
  const roles = [
    {id: 'buyer', objectTypeIds: ['partner', 'work-item'], min: 1, max: 3, maxRelationsPerObject: 5},
    {id: 'seller', objectTypeIds: ['partner'], min: 0, max: 2},
  ];
  relation.from = 'partner';
  relation.to = 'partner';
  relation.cardinality = 'n:n';
  relation.roleContract = {from: 'partner', to: 'partner', cardinality: 'n:n', roles};
  const projected = projectWorkbenchModel(rich, key);
  assert.deepEqual(projected.relationTypes[0].roles, roles);

  const synthesized = synthesizeWorkbenchModel(projected);
  assert.deepEqual(synthesized.working.relations[0].roleContract.roles, roles);
  assert.deepEqual(projectWorkbenchModel(synthesized, key).relationTypes[0].roles, roles);

  const changed = structuredClone(synthesized);
  changed.working.relations[0].to = 'work-item';
  assert.deepEqual(projectWorkbenchModel(changed, key).relationTypes[0].roles.map(role => role.objectTypeIds), [['partner'], ['work-item']]);
});

test('a malformed preserved role contract is ignored instead of leaking invalid typed roles', () => {
  const broken = structuredClone(workbenchModel);
  broken.working.relations[0].roleContract = {
    from: 'partner', to: 'work-item', cardinality: '1:n',
    roles: [{id: 'from', objectTypeIds: ['partner'], min: 2, max: 1}, {id: 'to', objectTypeIds: ['work-item'], min: 0, max: 2}],
  };
  assert.deepEqual(projectWorkbenchModel(broken, key).relationTypes[0].roles, [
    {id: 'from', objectTypeIds: ['partner'], min: 1, max: 1},
    {id: 'to', objectTypeIds: ['work-item'], min: 0, max: Number.MAX_SAFE_INTEGER},
  ]);
});
