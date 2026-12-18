import assert from 'node:assert/strict';

/** A canonical published type the employee acceptance flow can bind to. */
export const employeeCatalogModel = {
  modelId: 'ot-native-employee-catalog-0001',
  version: '1.0',
  objectTypes: [{id: 'ot-native-employee-catalog-0001', name: '个人目录验收对象', properties: []}],
  relationTypes: [],
};

/**
 * Roles used only by the owned acceptance workspace. Reading models through the platform
 * authority requires both ontology and data read grants; these are the same author/reader
 * boundaries the product uses, not a bypass of authorization.
 */
export function employeeCatalogRoles() {
  return ['employee-author', 'employee-reader'].map((id, index) => ({
    id,
    name: id,
    grants: [
      {resourceId: 'ai', actions: index === 0 ? ['read', 'write', 'publish', 'manage'] : ['read'], effect: 'allow', recordScope: 'all', hiddenFields: []},
      {resourceId: 'ontology', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: []},
      {resourceId: 'data', actions: ['read'], effect: 'allow', recordScope: 'all', hiddenFields: []},
    ],
  }));
}

/**
 * Seed the ontology binding through the public kernel commands. `listModels` and `command` are
 * supplied by the acceptance harness; the latter returns the parsed public command result.
 */
export async function seedEmployeeCatalogOntology({listModels, command}) {
  const model = structuredClone(employeeCatalogModel);
  const find = (directory) => directory.items.find(item => item.modelId === model.modelId && item.version === model.version);
  let directory = await listModels();
  assert.ok(directory && Array.isArray(directory.items), 'Public kernel directory must list model versions');
  let current = find(directory);
  if (!current) {
    const saved = await command('saveModel', model, 0);
    assert.equal(saved.state, 'committed', 'Acceptance ontology draft save: ' + JSON.stringify(saved));
    current = {revision: saved.receipt?.revision, status: saved.receipt?.status ?? 'draft', active: false};
    assert.ok(Number.isSafeInteger(current.revision) && current.revision > 0, 'Saved model must return a receipt revision');
  }
  if (current.status !== 'published' || !current.active) {
    const published = await command('publishModel', {modelId: model.modelId, version: model.version}, current.revision);
    assert.equal(published.state, 'committed', 'Acceptance ontology publication: ' + JSON.stringify(published));
  }
  directory = await listModels();
  const published = find(directory);
  assert.equal(published?.status, 'published', 'Employee binding requires a published ontology version');
  assert.equal(published?.active, true, 'Employee publication validates a binding against the active pointer');
  return {modelId: model.modelId, version: model.version, digest: published.digest};
}
