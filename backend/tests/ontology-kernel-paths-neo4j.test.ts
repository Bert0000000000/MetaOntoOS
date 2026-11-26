import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {platformAuthorizer} from '../src/ontology-kernel/platform-authority.ts';
import {initialSharedState} from '../src/shared/domain.ts';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';

/**
 * Path queries against a real graph, exercised through the platform service rather than the store.
 * The fake-store suite proves the authorization composition; this one proves the same composition
 * holds when `listRelations`, `getObject` and `getRelation` come from Neo4j.
 *
 * Opt-in: set METAONTOOS_NEO4J_ORIGIN (plus user/password) to run.
 */
const origin = process.env.METAONTOOS_NEO4J_ORIGIN;
const username = process.env.METAONTOOS_NEO4J_USER ?? 'neo4j';
const password = process.env.METAONTOOS_NEO4J_PASSWORD ?? '';
const skip = origin ? false : 'METAONTOOS_NEO4J_ORIGIN not set';

const model: ModelDefinition = {
  modelId: 'paths', version: '1',
  objectTypes: [{id: 'thing', properties: [{id: 'name', kind: 'string', required: false}]}],
  relationTypes: [{id: 'link', roles: [
    {id: 'a', objectTypeIds: ['thing'], min: 1, max: Number.MAX_SAFE_INTEGER},
    {id: 'b', objectTypeIds: ['thing'], min: 1, max: Number.MAX_SAFE_INTEGER},
  ]}],
};
const digest = canonicalDigest(model);
const identity = {id: 'p', principalId: 'probe', email: 'p@example.test', label: 'p', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60000).toISOString(), sessionAgeMinutes: 0, sessionId: 's'};

test('path queries stay authorized end to end over a real graph', {skip}, async t => {
  const store = new Neo4jKernelStore({origin: origin!, username, password, namespace: 'paths-service'});
  await store.initialize();
  const workspace = `ws-${Date.now().toString(36)}`;

  await store.transaction(workspace, true, async tx => {
    await tx.saveModel({definition: model, revision: 1, status: 'draft', digest});
    await tx.saveModel({definition: model, revision: 2, status: 'published', digest});
    const ref = {modelId: 'paths', version: '1', digest};
    await tx.appendObjects!(['p1', 'p2', 'p3'].map(objectId => ({objectId, typeId: 'thing', model: ref, revision: 1, values: {name: objectId, secret: 'hidden'}})));
    for (const [relationId, from, to] of [['r-1', 'p1', 'p2'], ['r-2', 'p2', 'p3']] as const) {
      await tx.appendRelation({relationId, typeId: 'link', model: ref, authority: {kind: 'platform'}, revision: 1,
        participants: [{roleId: 'a', objectId: from, objectRevision: 1}, {roleId: 'b', objectId: to, objectRevision: 1}]});
    }
  });

  const hidden = new Set<string>();
  const lease = {
    workspaceId: workspace, principalId: 'probe', authorizationRevision: '0', assertUnexpired: () => {},
    authorizer: async (request: {action: string; resourceId?: string; field?: string}) => {
      if (request.action === 'object:read' && request.resourceId && hidden.has(request.resourceId)) throw new KernelError('FORBIDDEN', 'denied');
      if (request.field === 'secret') throw new KernelError('FORBIDDEN', 'denied');
      return {revision: '0'};
    },
  };
  const authority = {withLease: async (_identity: unknown, run: (lease: unknown) => Promise<unknown>) => run(lease), close: async () => {}};
  const api = new PlatformKernelService({ontologyKernel: {provider: 'neo4j'}} as never, authority as never, () => store);

  await t.test('the full chain is returned with hidden fields masked', async () => {
    const result = await api.paths(identity, {modelId: 'paths', version: '1', from: 'p1', to: 'p3'});
    assert.equal(result.paths.length, 1);
    assert.deepEqual(result.paths[0].objects.map(object => object.objectId), ['p1', 'p2', 'p3']);
    assert.deepEqual(result.paths[0].objects.map(object => object.values), [{name: 'p1'}, {name: 'p2'}, {name: 'p3'}]);
    assert.deepEqual(result.paths[0].relations.map(relation => relation.relationId), ['r-1', 'r-2']);
    assert.equal(result.dataRevision, '1', 'one write transaction bumped the workspace lock once');
  });

  await t.test('hiding the intermediate node removes the path', async () => {
    hidden.add('p2');
    assert.deepEqual((await api.paths(identity, {modelId: 'paths', version: '1', from: 'p1', to: 'p3'})).paths, []);
    hidden.delete('p2');
  });

  await t.test('depth limits the search but not the stored graph', async () => {
    assert.deepEqual((await api.paths(identity, {modelId: 'paths', version: '1', from: 'p1', to: 'p3', maxDepth: 1})).paths, []);
    assert.equal((await api.paths(identity, {modelId: 'paths', version: '1', from: 'p1', to: 'p2', maxDepth: 1})).paths.length, 1);
  });

  await t.test('shared object grants prune each path node without leaking existence', async () => {
    const state = initialSharedState('probe');
    const grant = (objectId: string) => ({resourceId: `object:${objectId}`, actions: ['read' as const], effect: 'allow' as const, recordScope: 'all' as const, hiddenFields: []});
    state.roles.push({id: 'object-reader', name: 'object reader', status: 'active', builtin: false,
      draft: {grants: [grant('p1')]}, effective: {grants: [grant('p1')]}, version: 1});
    state.members[0]!.roleIds = ['object-reader'];
    const authorizer = platformAuthorizer(state, workspace, identity as never, () => {});
    const scoped = new PlatformKernelService({ontologyKernel: {provider: 'neo4j'}} as never,
      {withLease: async (_identity: unknown, run: (lease: unknown) => Promise<unknown>) => run({workspaceId: workspace, principalId: 'probe', authorizationRevision: '0', assertUnexpired: () => {}, authorizer}), close: async () => {}} as never,
      () => store);
    assert.deepEqual((await scoped.paths(identity, {modelId: 'paths', version: '1', from: 'p1', to: 'p3'})).paths, []);
    await assert.rejects(scoped.relation(identity, 'r-1'), {code: 'FORBIDDEN'});
    state.roles.find(role => role.id === 'object-reader')!.effective!.grants.push(grant('p2'), grant('p3'));
    assert.equal((await scoped.object(identity, 'p2'))!.objectId, 'p2');
    assert.equal((await scoped.paths(identity, {modelId: 'paths', version: '1', from: 'p1', to: 'p3'})).paths.length, 1);
  });
});
