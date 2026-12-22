import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';

// Regression coverage for Demo -> formal workbench parity: the bridge must persist every Demo
// collection in sections.source (and rich typed-core fields), and the formal read path must open
// both newly saved models and legacy seeded records whose sections.source was the sparse
// synthesizeWorkbenchModel reconstruction.
const require = createRequire(import.meta.url);
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const bundle = integrationRequire('esbuild').buildSync({
  stdin: {
    contents: "export {definitionFromOntology, kernelCoreFromOntology, seedState} from './features/ontology/kernel/studio/demo-bridge.ts';export {workbenchModelFromDefinition, projectWorkbenchModel, synthesizeWorkbenchModel} from './services/ontology-workbench-projection.ts';",
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
const compiled = {exports: {}};
compileFunction(bundle.outputFiles[0].text, ['require', 'module', 'exports'])(require, compiled, compiled.exports);
const {definitionFromOntology, kernelCoreFromOntology, seedState, workbenchModelFromDefinition, projectWorkbenchModel, synthesizeWorkbenchModel} = compiled.exports;

const now = '2026-12-22T12:00:00.000Z';
const projectMeta = {revision: 3, updatedAt: now};
const list = value => Array.isArray(value) ? value : [];
const count = (model, key) => list(model.working[key]).length;
const instancesOf = model => list(model.working.objects).reduce((total, object) => total + list(object.instances).length, 0);

const EXPECTED = {
  'ontology-equipment-ops': {objects: 4, interfaces: 2, relations: 5, actions: 2, rules: 12, business: 4, identity: 4, value: 4, semantics: 7, published: 6, drafts: 1, bindings: 4, functions: 2, instances: 15},
  'ontology-rd-ops': {objects: 3, interfaces: 1, relations: 2, actions: 1, rules: 8, business: 2, identity: 3, value: 3, semantics: 3, published: 2, drafts: 1, bindings: 3, functions: 1, instances: 9},
  'ontology-finance-ops': {objects: 2, interfaces: 1, relations: 0, actions: 1, rules: 5, business: 1, identity: 2, value: 2, semantics: 2, published: 2, drafts: 0, bindings: 2, functions: 1, instances: 6},
  'ontology-hr-ops': {objects: 2, interfaces: 1, relations: 1, actions: 1, rules: 4, business: 0, identity: 2, value: 2, semantics: 2, published: 1, drafts: 1, bindings: 2, functions: 1, instances: 6},
};
const TOTALS = {objects: 11, interfaces: 5, relations: 8, actions: 5, rules: 29, business: 7, identity: 11, value: 11, semantics: 14, published: 11, drafts: 3, bindings: 11, functions: 5, instances: 36};

function seedOntologies() {
  return seedState().ontologies;
}
function definitionFor(ontology) {
  return definitionFromOntology(ontology, ontology.versionState.active, ontology.versionState.active, ontology.versionState.draft);
}
function countsOf(workingModel) {
  const semantics = list(workingModel.semantics?.items);
  return {
    objects: count(workingModel, 'objects'),
    interfaces: count(workingModel, 'interfaces'),
    relations: count(workingModel, 'relations'),
    actions: count(workingModel, 'actions'),
    rules: count(workingModel, 'rules') + count(workingModel, 'identityRules') + count(workingModel, 'valueRules'),
    business: count(workingModel, 'rules'),
    identity: count(workingModel, 'identityRules'),
    value: count(workingModel, 'valueRules'),
    semantics: semantics.length,
    published: semantics.filter(item => list(item.versions).length > 0).length,
    drafts: semantics.filter(item => !list(item.versions).length && item.draft).length,
    bindings: count(workingModel, 'bindings'),
    functions: count(workingModel, 'functions'),
    instances: instancesOf(workingModel),
  };
}
function propertyId(ontology, ownerObjectId, apiName) {
  const owner = ontology.objectTypes.find(object => object.id === ownerObjectId);
  const property = owner?.properties.find(item => item.apiName === apiName);
  assert.ok(property, `seed property ${ownerObjectId}.${apiName} exists`);
  return property.id;
}

test('definitionFromOntology persists every Demo collection as rich sections.source with exact counts', () => {
  for (const ontology of seedOntologies()) {
    const definition = definitionFor(ontology);
    const source = definition.sections.source;
    assert.deepEqual(countsOf(source), EXPECTED[ontology.id], `${ontology.id} rich counts`);
    assert.deepEqual(definition.sections.demoOntology, ontology, `${ontology.id} Demo section is untouched`);
    assert.deepEqual(definition.sections.demoStudio, {schema: 1, displayActiveVersion: ontology.versionState.active, displayDraftVersion: ontology.versionState.draft});
    assert.equal(source.meta.name, ontology.displayName);
    assert.equal(source.meta.description, ontology.description);
    assert.equal(source.versionState.active, ontology.versionState.active);
    assert.equal(source.versionState.draft, ontology.versionState.draft);
    const seedInstances = ontology.objectTypes.flatMap(object => object.instances);
    assert.deepEqual(source.working.objects.flatMap(object => object.instances), seedInstances, `${ontology.id} instance rows round trip verbatim`);

    // A freshly saved model reads back identically, including through the typed-core projection.
    assert.deepEqual(workbenchModelFromDefinition(definition), source);
    const projected = projectWorkbenchModel(source, {modelId: ontology.id, version: ontology.versionState.active}, projectMeta);
    assert.deepEqual(workbenchModelFromDefinition(projected), source, `${ontology.id} project -> reopen is lossless`);
  }
});

test('Demo parity totals match the real seed: 11 objects, 5 interfaces, 8 relations, 5 actions, 29 rules, 14 semantics, 11 bindings, 5 functions, 36 instances', () => {
  const totals = {};
  for (const ontology of seedOntologies()) {
    const observed = countsOf(definitionFor(ontology).sections.source);
    for (const [key, value] of Object.entries(observed)) totals[key] = (totals[key] ?? 0) + value;
  }
  assert.deepEqual(totals, TOTALS);
});

test('rich property fields survive bridge -> typed core -> projection: primaryKey, enumValues, targetObjectId (working key stays a string)', () => {
  const ontology = seedOntologies().find(item => item.id === 'ontology-equipment-ops');
  const definition = definitionFor(ontology);
  const source = definition.sections.source;
  const equipment = source.working.objects.find(object => object.id === 'ot-equipment');
  const byKey = key => equipment.properties.find(property => property.key === key);
  assert.deepEqual(byKey('equipmentId'), {
    id: 'p-equipmentId', name: '设备编号', key: 'equipmentId', type: 'string', origin: 'demo-studio',
    required: true, description: '设备台账唯一编号，业务主键', primaryKey: true,
  });
  assert.equal(byKey('status').primaryKey, undefined);
  assert.deepEqual(byKey('status').enumValues, ['运行中', '待机', '故障', '维修中']);
  assert.equal(byKey('name').enumValues, undefined);
  assert.equal(byKey('name').targetObjectId, undefined);
  assert.equal(byKey('productionLineId').type, 'reference');
  assert.equal(byKey('productionLineId').targetObjectId, 'ot-production-line');

  const allObjects = seedOntologies().flatMap(item => definitionFor(item).sections.source.working.objects);
  assert.equal(allObjects.flatMap(object => object.properties).filter(property => property.primaryKey === true).length, 11);
  assert.equal(allObjects.flatMap(object => object.properties).filter(property => Array.isArray(property.enumValues)).length, 14);
  assert.equal(allObjects.flatMap(object => object.properties).filter(property => typeof property.targetObjectId === 'string').length, 5);

  // Typed core from the Demo bridge keeps the new closed-set fields.
  const core = kernelCoreFromOntology(ontology);
  const coreEquipment = core.objectTypes.find(type => type.id === 'ot-equipment');
  assert.deepEqual(coreEquipment.properties.find(property => property.id === 'p-equipmentId'), {
    id: 'p-equipmentId', kind: 'string', required: true, origin: 'demo-studio', name: '设备编号', key: 'equipmentId',
    description: '设备台账唯一编号，业务主键', primaryKey: true,
  });
  assert.deepEqual(coreEquipment.properties.find(property => property.id === 'p-status').enumValues, ['运行中', '待机', '故障', '维修中']);
  assert.equal(coreEquipment.properties.find(property => property.id === 'p-status').primaryKey, undefined);
  assert.equal(coreEquipment.properties.find(property => property.id === 'p-productionLineId').targetObjectId, 'ot-production-line');

  // projection carries the rich property fields onto the typed core for every value kind.
  const projected = projectWorkbenchModel(source, {modelId: ontology.id, version: ontology.versionState.active});
  const typedEquipment = projected.objectTypes.find(type => type.id === 'ot-equipment');
  assert.deepEqual(typedEquipment.properties.find(property => property.id === 'p-equipmentId'), {
    id: 'p-equipmentId', kind: 'string', required: true, primaryKey: true, name: '设备编号', key: 'equipmentId', origin: 'demo-studio',
    description: '设备台账唯一编号，业务主键',
  });
  assert.deepEqual(typedEquipment.properties.find(property => property.id === 'p-status').enumValues, ['运行中', '待机', '故障', '维修中']);
  assert.equal(typedEquipment.properties.find(property => property.id === 'p-productionLineId').targetObjectId, 'ot-production-line');

  // relation roles/cardinality/properties survive projection as formal contracts, not demo words.
  const install = projected.relationTypes.find(type => type.id === 'rel-installedOn');
  assert.equal(install.cardinality, 'n:1');
  assert.deepEqual(install.roles, [
    {id: 'from', objectTypeIds: ['ot-equipment'], min: 0, max: 1},
    {id: 'to', objectTypeIds: ['ot-production-line'], min: 0, max: 1},
  ]);
  assert.deepEqual(install.properties, [{
    id: 'rel-installedOn-installedAt', kind: 'date', required: false, name: '安装日期', key: 'installedAt', origin: 'demo-studio', description: '',
  }]);
  assert.equal(projected.relationTypes.find(type => type.id === 'rel-servesLine').cardinality, 'n:n');
  assert.equal(projected.relationTypes.find(type => type.id === 'rel-hasWorkOrders').cardinality, '1:n');

  // Kernel-origin models without sections still synthesize rich property fields instead of dropping them.
  const synthesized = workbenchModelFromDefinition({modelId: ontology.id, version: 'v9.0.0', objectTypes: projected.objectTypes, relationTypes: projected.relationTypes});
  const synthesizedEquipment = synthesized.working.objects.find(object => object.id === 'ot-equipment');
  const synthesizedId = synthesizedEquipment.properties.find(property => property.key === 'equipmentId');
  assert.equal(synthesizedId.primaryKey, true);
  assert.equal(synthesizedId.key, 'equipmentId');
  assert.deepEqual(synthesizedEquipment.properties.find(property => property.key === 'status').enumValues, ['运行中', '待机', '故障', '维修中']);
  assert.equal(synthesizedEquipment.properties.find(property => property.key === 'productionLineId').targetObjectId, 'ot-production-line');
  assert.equal(synthesizedEquipment.properties.find(property => property.key === 'name').primaryKey, undefined);
});

test('rules, semantics, bindings, functions, actions, interfaces map every Demo field to the formal collections', () => {
  const ontologies = seedOntologies();
  for (const ontology of ontologies) {
    const source = definitionFor(ontology).sections.source;
    const working = source.working;

    // Business rules: refs -> propertyIds of the owner object.
    assert.equal(working.rules.length, ontology.rules.business.length);
    for (const [index, rule] of ontology.rules.business.entries()) {
      const mapped = working.rules[index];
      assert.equal(mapped.id, rule.id);
      assert.equal(mapped.key, rule.apiName);
      assert.equal(mapped.apiName, rule.apiName);
      assert.equal(mapped.name, rule.displayName);
      assert.equal(mapped.displayName, rule.displayName);
      assert.equal(mapped.kind, 'business');
      assert.equal(mapped.objectId, rule.ownerObjectId);
      assert.equal(mapped.ownerObjectId, rule.ownerObjectId);
      assert.equal(mapped.description, rule.description);
      assert.equal(mapped.expression, rule.expression);
      assert.equal(mapped.priority, rule.priority);
      assert.equal(mapped.exceptionHandling, rule.exceptionHandling);
      assert.deepEqual(mapped.refs, rule.refs);
      assert.deepEqual(mapped.propertyIds, rule.refs.map(ref => propertyId(ontology, rule.ownerObjectId, ref)));
      assert.deepEqual(mapped.semanticRefs, []);
    }

    // Identity rules: keyProperties -> keys of the owner object; runtime is executable.
    assert.equal(working.identityRules.length, ontology.rules.identity.length);
    for (const [index, rule] of ontology.rules.identity.entries()) {
      const mapped = working.identityRules[index];
      assert.equal(mapped.id, rule.id);
      assert.equal(mapped.kind, 'identity');
      assert.equal(mapped.key, rule.apiName);
      assert.equal(mapped.name, rule.displayName);
      assert.equal(mapped.objectId, rule.ownerObjectId);
      assert.equal(mapped.ownerObjectId, rule.ownerObjectId);
      assert.equal(mapped.matchPolicy, rule.matchPolicy);
      assert.deepEqual(mapped.runtime, {kind: 'exact-tuple', version: 1});
      assert.deepEqual(mapped.keyProperties, rule.keyProperties);
      assert.deepEqual(mapped.keys, rule.keyProperties.map(apiName => propertyId(ontology, rule.ownerObjectId, apiName)));
      assert.equal(mapped.priority, rule.priority);
    }

    // Value rules: property -> propertyId and authoritativeSource -> the owner's real binding.
    assert.equal(working.valueRules.length, ontology.rules.value.length);
    for (const [index, rule] of ontology.rules.value.entries()) {
      const mapped = working.valueRules[index];
      assert.equal(mapped.id, rule.id);
      assert.equal(mapped.kind, 'value');
      assert.equal(mapped.key, rule.apiName);
      assert.equal(mapped.name, rule.displayName);
      assert.equal(mapped.objectId, rule.ownerObjectId);
      assert.equal(mapped.property, rule.property);
      assert.equal(mapped.propertyId, propertyId(ontology, rule.ownerObjectId, rule.property));
      assert.equal(mapped.authoritativeSource, rule.authoritativeSource);
      assert.equal(mapped.fallback, rule.fallback);
      const ownerBindings = ontology.bindings.filter(binding => binding.objectTypeId === rule.ownerObjectId);
      const expectedSourceId = ontology.bindings.find(binding => binding.sourceName === rule.authoritativeSource)?.sourceId
        ?? (ownerBindings.length === 1 ? ownerBindings[0].sourceId : '');
      assert.ok(expectedSourceId, `authority resolves for ${rule.id}`);
      assert.equal(mapped.authoritativeSourceId, expectedSourceId, `${rule.id} authority source id`);
    }

    // Semantics: published versions keep snapshots, draft semantics stay drafts, linked properties resolve.
    assert.equal(source.semantics.items.length, ontology.semantics.length);
    for (const [index, semantic] of ontology.semantics.entries()) {
      const item = source.semantics.items[index];
      assert.equal(item.id, semantic.id);
      const expectedLinked = semantic.linkedProperties.map(apiName => propertyId(ontology, semantic.ownerObjectId, apiName));
      const snapshot = item.versions.length ? item.versions[0].snapshot : item.draft;
      assert.equal(snapshot.key, semantic.key);
      assert.equal(snapshot.apiName, semantic.key);
      assert.equal(snapshot.name, semantic.name);
      assert.equal(snapshot.displayName, semantic.name);
      assert.equal(snapshot.kind, semantic.kind);
      assert.equal(snapshot.definition, semantic.definition);
      assert.deepEqual(snapshot.synonyms, semantic.synonyms);
      assert.deepEqual(snapshot.linkedProperties, expectedLinked);
      assert.equal(snapshot.ownerObjectId, semantic.ownerObjectId);
      assert.equal(snapshot.status, semantic.status);
      assert.equal(snapshot.version, semantic.version);
      if (semantic.status === '草稿') {
        assert.deepEqual(item.versions, []);
        assert.ok(item.draft);
        assert.equal(item.draft.version, semantic.version);
      } else {
        assert.deepEqual(item.versions.map(version => version.version), [semantic.version]);
        assert.equal(item.draft, undefined);
      }
    }

    // Bindings: source identity, entity and every mapping field round trip.
    assert.equal(working.bindings.length, ontology.bindings.length);
    for (const [index, binding] of ontology.bindings.entries()) {
      const mapped = working.bindings[index];
      assert.equal(mapped.id, binding.id);
      assert.equal(mapped.key, binding.apiName);
      assert.equal(mapped.name, binding.displayName);
      assert.equal(mapped.displayName, binding.displayName);
      assert.equal(mapped.objectId, binding.objectTypeId);
      assert.equal(mapped.objectTypeId, binding.objectTypeId);
      assert.equal(mapped.sourceId, binding.sourceId);
      assert.equal(mapped.sourceName, binding.sourceName);
      assert.equal(mapped.sourceType, binding.sourceType);
      assert.equal(mapped.entity, binding.entity);
      assert.equal(mapped.sourceEntity, binding.entity);
      assert.equal(mapped.sourceKey, binding.sourceKey);
      assert.equal(mapped.revision, binding.revision);
      assert.equal(mapped.description, binding.description);
      assert.deepEqual(mapped.mappings, binding.mappings.map(mapping => ({
        property: mapping.property,
        propertyId: propertyId(ontology, binding.objectTypeId, mapping.property),
        sourceField: mapping.sourceField,
        transform: mapping.transform,
      })));
    }

    // Functions: owner, return type and definition status round trip.
    assert.equal(working.functions.length, ontology.functions.length);
    for (const [index, fn] of ontology.functions.entries()) {
      const mapped = working.functions[index];
      assert.equal(mapped.id, fn.id);
      assert.equal(mapped.key, fn.apiName);
      assert.equal(mapped.apiName, fn.apiName);
      assert.equal(mapped.name, fn.displayName);
      assert.equal(mapped.displayName, fn.displayName);
      assert.equal(mapped.objectId, fn.ownerObjectId);
      assert.equal(mapped.ownerObjectId, fn.ownerObjectId);
      assert.equal(mapped.description, fn.description);
      assert.equal(mapped.returns, fn.returns);
      assert.equal(mapped.returnType, fn.returns);
      assert.equal(mapped.status, fn.status);
      assert.equal(mapped.executable, false);
    }

    // Actions: contract prose, capability provider (never a forged providerId), target and parameters.
    assert.equal(working.actions.length, ontology.actions.length);
    for (const [index, action] of ontology.actions.entries()) {
      const mapped = working.actions[index];
      assert.equal(mapped.id, action.id);
      assert.equal(mapped.key, action.apiName);
      assert.equal(mapped.apiName, action.apiName);
      assert.equal(mapped.name, action.displayName);
      assert.equal(mapped.displayName, action.displayName);
      assert.equal(mapped.description, action.description);
      assert.equal(mapped.objectId, action.targetObjectId);
      assert.equal(mapped.targetObjectId, action.targetObjectId);
      assert.equal(mapped.goal, action.goal);
      assert.equal(mapped.precondition, action.precondition);
      assert.equal(mapped.expectedResult, action.expectedResult);
      assert.equal(mapped.failureMeaning, action.failureMeaning);
      assert.equal(mapped.confirmation, action.confirmation);
      assert.equal(mapped.compensation, action.compensation);
      assert.equal(mapped.provider, action.provider);
      assert.equal(Object.hasOwn(mapped, 'providerId'), false, `${action.id} Demo provider must not be copied into providerId`);
      assert.deepEqual(mapped.parameters, action.parameters.map((parameter, parameterIndex) => ({
        id: `parameter-${parameterIndex + 1}`,
        name: parameter.name,
        key: parameter.name,
        type: parameter.dataType,
        required: parameter.required,
        description: parameter.description,
      })));
    }

    // Interfaces: required properties resolve to formal property definitions and owners get implements.
    assert.equal(working.interfaces.length, ontology.interfaces.length);
    for (const [index, iface] of ontology.interfaces.entries()) {
      const mapped = working.interfaces[index];
      assert.equal(mapped.id, iface.id);
      assert.equal(mapped.key, iface.apiName);
      assert.equal(mapped.name, iface.displayName);
      assert.equal(mapped.description, iface.description);
      assert.deepEqual(mapped.properties.map(property => property.key), iface.requiredProperties);
      for (const [propIndex, apiName] of iface.requiredProperties.entries()) {
        const sourceObject = iface.implementedBy.find(objectId => ontology.objectTypes.find(object => object.id === objectId)?.properties.some(property => property.apiName === apiName));
        const seedProp = ontology.objectTypes.find(object => object.id === sourceObject).properties.find(property => property.apiName === apiName);
        assert.deepEqual(mapped.properties[propIndex], {
          id: `${iface.id}-${apiName}`,
          name: seedProp.displayName,
          key: apiName,
          type: seedProp.dataType,
          required: true,
          description: seedProp.description,
        });
      }
      for (const object of working.objects) {
        const expected = ontology.interfaces.filter(item => item.implementedBy.includes(object.id)).map(item => item.id);
        assert.deepEqual(object.implements, expected, `${object.id} implements`);
      }
    }
  }
});

test('action provider and explicit providerId stay separate: Demo capability never becomes a data-source id', () => {
  const ontology = structuredClone(seedOntologies().find(item => item.id === 'ontology-equipment-ops'));
  const [first, second] = ontology.actions;
  assert.equal(first.provider, 'platform-property-update@1');
  assert.equal(Object.hasOwn(first, 'providerId'), false);

  // Seed Demo actions declare only the capability: every mapped action keeps `provider` and has no providerId.
  const seeded = definitionFor(ontology).sections.source;
  for (const mapped of seeded.working.actions) {
    assert.equal(typeof mapped.provider, 'string');
    assert.equal(Object.hasOwn(mapped, 'providerId'), false);
  }

  // Explicit providerId only: write providerId alone and never derive provider from it.
  delete second.provider;
  second.providerId = 'src-mes-equipment';
  // Both declared: preserve both distinct values without aliasing.
  const both = structuredClone(first);
  both.id = 'act-contract-probe';
  both.apiName = 'contractProbe';
  both.displayName = '契约探针';
  both.provider = 'custom-execution@2';
  both.providerId = 'src-explicit';
  // Blank values are not declarations and must not invent either field.
  const blank = {...structuredClone(first), id: 'act-empty-provider', apiName: 'emptyProvider', displayName: '空标识', provider: '', providerId: ''};
  ontology.actions = [first, second, both, blank];

  const definition = definitionFor(ontology);
  for (const [label, model] of [['sections.source', definition.sections.source], ['formal read', workbenchModelFromDefinition(definition)]]) {
    const byId = Object.fromEntries(model.working.actions.map(action => [action.id, action]));
    assert.equal(byId[first.id].provider, 'platform-property-update@1', `${label}: Demo capability kept`);
    assert.equal(Object.hasOwn(byId[first.id], 'providerId'), false, `${label}: Demo capability not copied to providerId`);
    assert.equal(Object.hasOwn(byId[second.id], 'provider'), false, `${label}: provider not derived from providerId`);
    assert.equal(byId[second.id].providerId, 'src-mes-equipment', `${label}: explicit providerId kept`);
    assert.equal(byId['act-contract-probe'].provider, 'custom-execution@2', `${label}: explicit provider kept`);
    assert.equal(byId['act-contract-probe'].providerId, 'src-explicit', `${label}: explicit providerId kept alongside provider`);
    assert.equal(Object.hasOwn(byId['act-empty-provider'], 'provider'), false, `${label}: blank provider omitted`);
    assert.equal(Object.hasOwn(byId['act-empty-provider'], 'providerId'), false, `${label}: blank providerId omitted`);
  }
});

test('finance value rules resolve to the owner binding when the demo authority label is shorter than the source name', () => {
  const finance = definitionFor(seedOntologies().find(item => item.id === 'ontology-finance-ops')).sections.source;
  const byId = Object.fromEntries(finance.working.valueRules.map(rule => [rule.id, rule]));
  assert.equal(byId['rule-VoucherStatusValueRule'].authoritativeSource, 'ERP 总账');
  assert.equal(byId['rule-VoucherStatusValueRule'].authoritativeSourceId, 'src-erp-vouchers');
  assert.equal(byId['rule-VoucherStatusValueRule'].propertyId, 'p-status');
  assert.equal(byId['rule-BudgetUsedValueRule'].authoritativeSource, 'ERP 预算模块');
  assert.equal(byId['rule-BudgetUsedValueRule'].authoritativeSourceId, 'src-erp-budgets');
  assert.equal(byId['rule-BudgetUsedValueRule'].propertyId, 'p-usedWan');
  // 财经本体：1 业务规则 + 2 身份规则 + 2 取值规则 + 2 语义 + 2 绑定 + 1 函数 + 1 动作 + 1 接口 + 2 对象。
  assert.deepEqual(countsOf(finance), EXPECTED['ontology-finance-ops']);
});

test('legacy seeded records with sparse synthesized sections.source open with the full rich Demo model', () => {
  const ontology = seedOntologies().find(item => item.id === 'ontology-equipment-ops');
  const definition = definitionFor(ontology);
  const typedCore = {modelId: definition.modelId, version: definition.version, objectTypes: definition.objectTypes, relationTypes: definition.relationTypes};
  // What the old bridge wrote for every seeded/published model: sparse source without rich keys.
  const legacySource = synthesizeWorkbenchModel(typedCore);
  assert.equal(legacySource.working.interfaces, undefined);
  assert.equal(legacySource.working.functions, undefined);
  assert.equal(legacySource.working.rules.length, 0);
  assert.equal(legacySource.semantics.items.length, 0);
  const legacyRecord = {
    ...definition,
    sections: {source: legacySource, demoOntology: definition.sections.demoOntology, demoStudio: definition.sections.demoStudio},
  };

  const opened = workbenchModelFromDefinition(legacyRecord);
  assert.deepEqual(countsOf(opened), EXPECTED['ontology-equipment-ops']);
  assert.deepEqual(opened, definition.sections.source);
  assert.equal(opened.meta.name, '设备运营本体');
  assert.equal(opened.working.objects.find(object => object.id === 'ot-equipment').properties.find(property => property.key === 'equipmentId').primaryKey, true);
  assert.equal(opened.working.bindings.find(binding => binding.id === 'bind-mesEquipmentLedger').mappings[0].propertyId, 'p-equipmentId');
  assert.deepEqual(opened.versionState.history.map(item => item.version), ['v1.4.0', 'v1.3.0', 'v1.2.0']);
});

test('a fresh sections.source stays authoritative even when it intentionally deletes rich content or a property', () => {
  const ontology = seedOntologies().find(item => item.id === 'ontology-equipment-ops');
  const definition = definitionFor(ontology);
  const edited = structuredClone(definition.sections.source);
  edited.working.interfaces = [];
  edited.working.actions = [];
  edited.working.rules = [];
  edited.working.identityRules = [];
  edited.working.valueRules = [];
  edited.working.bindings = [];
  edited.working.functions = [];
  edited.semantics = {items: []};
  edited.meta.description = '正式工作台删减后的模型';
  const equipment = edited.working.objects.find(object => object.id === 'ot-equipment');
  equipment.properties = equipment.properties.filter(property => property.key !== 'workshop');
  equipment.implements = [];
  const record = {...definition, sections: {...definition.sections, source: edited}};

  const opened = workbenchModelFromDefinition(record);
  assert.deepEqual(opened, edited);
  assert.equal(opened.working.rules.length, 0);
  assert.equal(opened.working.interfaces.length, 0);
  assert.equal(opened.working.objects.find(object => object.id === 'ot-equipment').properties.some(property => property.key === 'workshop'), false);
  assert.equal(opened.meta.description, '正式工作台删减后的模型');
  // The stale Demo snapshot is still preserved verbatim for audit, but must not resurrect deleted content.
  assert.equal(record.sections.demoOntology.rules.business.length, 4);
  assert.equal(workbenchModelFromDefinition(record).working.bindings.length, 0);
});

test('models without demoOntology but with only typed core still open through the kernel-origin synthesis', () => {
  const ontology = seedOntologies().find(item => item.id === 'ontology-equipment-ops');
  const definition = definitionFor(ontology);
  const {sections: _sections, ...coreOnly} = definition;
  const opened = workbenchModelFromDefinition(coreOnly);
  assert.deepEqual(opened.working.objects.map(object => object.id), ontology.objectTypes.map(object => object.id));
  const status = opened.working.objects.find(object => object.id === 'ot-equipment').properties.find(property => property.key === 'status');
  assert.deepEqual(status.enumValues, ['运行中', '待机', '故障', '维修中']);
  assert.equal(status.primaryKey, undefined);
  assert.equal(opened.working.objects.find(object => object.id === 'ot-equipment').properties.find(property => property.key === 'equipmentId').primaryKey, true);
  assert.equal(opened.working.rules.length, 0);
  assert.equal(opened.working.functions, undefined);
});
