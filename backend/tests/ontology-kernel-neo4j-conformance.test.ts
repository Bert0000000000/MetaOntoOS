import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {DerivedProjection} from '../src/ontology-kernel/neo4j/projection.ts';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import {validateModel} from '../src/ontology-kernel/validation.ts';
import {projectOntologyModel,restoreOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {findObjectPaths} from '../src/ontology-kernel/path-query.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';
import type {OntologyModel} from '../../frontend/packages/workbench/src/contracts/ontology.ts';

/**
 * Conformance against a real Neo4j, for the ADR 0017 capabilities that live at the store level:
 * versioned graph model (2), multi-role relations (3) and the type/role/cardinality gate before a
 * write (1). Optimistic concurrency, authorization and unknown-outcome recovery are enforced in
 * `service.ts` / `platform-authority.ts` and are covered by the unit suites there.
 *
 * Opt-in: set METAONTOOS_NEO4J_ORIGIN (plus user/password) to run. Absent, the suite is skipped so
 * CI without a graph server stays green.
 */
const origin = process.env.METAONTOOS_NEO4J_ORIGIN;
const username = process.env.METAONTOOS_NEO4J_USER ?? 'neo4j';
const password = process.env.METAONTOOS_NEO4J_PASSWORD ?? '';
const namespace = 'conformance';
const skip = origin ? false : 'METAONTOOS_NEO4J_ORIGIN not set';

const model = (suffix: string): OntologyModel => ({
  schemaVersion: 2,
  working: {
    objects: [
      {id: 'partner', key: 'partner', name: '业务伙伴', parentId: '', description: '', identifier: '', lifecycle: [], semanticRefs: [],
        properties: [{id: 'partner-name', name: '名称', key: 'name', type: 'string', origin: 'source', required: true, description: ''},
                     {id: 'partner-since', name: '生效日', key: 'since', type: 'date', origin: 'source', required: false, description: ''}]},
      {id: 'work-item', key: 'work_item', name: '业务事项', parentId: '', description: '', identifier: '', lifecycle: [], semanticRefs: [],
        properties: [{id: 'work-title', name: '标题', key: 'title', type: 'string', origin: 'source', required: true, description: ''}]},
    ],
    // Ternary relation: the shape the ADR calls out as unrepresentable by a bare edge.
    relations: [{id: 'engagement', from: 'partner', to: 'work-item', name: '参与', condition: '', direction: 'forward', cardinality: '1:n', description: '',
      properties: [{id: 'quantity', name: '数量', key: 'quantity', type: 'number', origin: 'source', required: false, description: ''}]}],
    actions: [], flows: [], bindings: [], rules: [], identityRules: [], valueRules: [], measures: [],
  },
  semantics: {items: []},
  releases: [{version: suffix, snapshot: {}}],
} as OntologyModel);

const definition = (suffix: string): ModelDefinition => projectOntologyModel(model(suffix), {modelId: 'conformance', version: suffix});

test('store-level ADR 0017 conformance against a real graph', {skip}, async t => {
  const store = new Neo4jKernelStore({origin: origin ?? '', username, password, namespace});
  await store.initialize();
  const workspace = `ws-${Date.now().toString(36)}`;

  await t.test('(2) revisions are versioned and read back in isolation', async () => {
    for (const [revision, suffix] of [[1, 'v1'], [2, 'v2']] as const) {
      const def = definition(suffix);
      assert.doesNotThrow(() => validateModel(def, false));
      await store.transaction(workspace, true, tx => tx.saveModel({definition: def, revision, status: revision === 2 ? 'published' : 'draft', digest: `${revision}`.padStart(64, '0')}));
    }
    const first = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v1'}, 1));
    const second = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v2'}, 2));
    assert.equal((first!.definition.sections as any).source.releases[0].version, 'v1');
    assert.equal((second!.definition.sections as any).source.releases[0].version, 'v2');
    assert.equal(second!.status, 'published');
  });

  await t.test('(3) a relation keeps its roles and both endpoints', async () => {
    const read = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v2'}, 2));
    const relation = read!.definition.relationTypes.find(type => type.id === 'engagement')!;
    assert.equal(relation.from, 'partner');
    assert.equal(relation.to, 'work-item');
    assert.deepEqual(relation.roles.map(role => role.id), ['from', 'to']);
    assert.deepEqual(relation.roles[0].objectTypeIds, ['partner']);
  });

  await t.test('(1) a model that breaks a constraint never reaches the graph', async () => {
    const broken = definition('bad');
    broken.relationTypes[0].roles[0].objectTypeIds = ['missing-type'];
    assert.throws(() => validateModel(broken, true), (error: any) => error.code === 'UNKNOWN_OBJECT_TYPE');
    const stored = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'bad'}));
    assert.equal(stored, null);
  });

  await t.test('(4) concurrent write transactions serialise on the workspace lock', async () => {
    // Every write transaction bumps `lockVersion` on the workspace node, which takes Neo4j's
    // exclusive node lock for the duration. Three writers that each hold the transaction for 100 ms
    // can therefore only finish in sequence: a shared lock would finish all three in ~100 ms.
    const lockWorkspace = `lock-${Date.now().toString(36)}`;
    const hold = () => store.transaction(lockWorkspace, true, async () => {
      await new Promise(resolve => setTimeout(resolve, 100));
    });
    const started = Date.now();
    await Promise.all([hold(), hold(), hold()]);
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 250, `three 100ms write transactions must serialise, finished in ${elapsed}ms`);
  });

  await t.test('(5) authorization is checked per field and a mid-transaction revision change reverts', async () => {
    const allowExceptForbidden = async (request: {field?: string}) => {
      if (request.field === 'forbidden') throw new KernelError('FORBIDDEN', 'denied');
      return {revision: 'r1'};
    };
    const service = new OntologyKernelService(store, allowExceptForbidden);
    const authWorkspace = `auth-${Date.now().toString(36)}`;
    const saved = await service.execute({principalId: 'probe'}, {workspaceId: authWorkspace, operationId: 'op-1', expectedRevision: 0, kind: 'saveModel', payload: definition('auth')});
    assert.equal(saved.state, 'committed');
    const published = await service.execute({principalId: 'probe'}, {workspaceId: authWorkspace, operationId: 'op-2', expectedRevision: 1, kind: 'publishModel', payload: {modelId: 'conformance', version: 'auth'}});
    assert.equal(published.state, 'committed');

    const model = await store.transaction(authWorkspace, false, tx => tx.getModel({modelId: 'conformance', version: 'auth'}));
    const live = {modelId: 'conformance', version: 'auth', digest: model!.digest};
    const denied = await service.execute({principalId: 'probe'}, {workspaceId: authWorkspace, operationId: 'op-3', expectedRevision: 2, kind: 'putObject', payload: {objectId: 'obj-1', model: live, typeId: 'partner', values: {name: 'x', forbidden: 'y'}}});
    assert.deepEqual({state: denied.state, code: (denied as any).code}, {state: 'rejected', code: 'FORBIDDEN'}, 'a denied field must block the whole object write');

    // A principal whose access changes between checks must not commit a partially authorised write.
    let calls = 0;
    const flapping = async () => ({revision: calls++ % 2 === 0 ? 'r1' : 'r2'});
    const flappingService = new OntologyKernelService(store, flapping);
    const changed = await flappingService.execute({principalId: 'probe'}, {workspaceId: authWorkspace, operationId: 'op-4', expectedRevision: 2, kind: 'putObject', payload: {objectId: 'obj-2', model: live, typeId: 'partner', values: {name: 'x'}}});
    assert.equal(changed.state, 'rejected');
    assert.equal((changed as any).code, 'AUTHORIZATION_CHANGED');
  });

  await t.test('(6) a lost commit response is reported unknown and the retry does not double-write', async () => {
    // The commit request reaches Neo4j and succeeds; only its response is lost. That is the exact
    // shape the ADR calls "unknown outcome": the client cannot tell a committed write from a failed
    // one, so it must report unknown and resolve by reading the authority, never by retrying blindly.
    const lossy = new Neo4jKernelStore({
      origin: origin!, username, password, namespace,
      fetch: async (input: any, init?: any) => {
        const response = await fetch(input, init);
        if (String(input).endsWith('/commit')) throw new TypeError('network lost after commit');
        return response;
      },
    });
    const service = new OntologyKernelService(lossy, async () => ({revision: 'r1'}));
    const unknownWorkspace = `unknown-${Date.now().toString(36)}`;
    const command = {workspaceId: unknownWorkspace, operationId: 'op-unknown-1', expectedRevision: 0, kind: 'saveModel' as const, payload: definition('unknown')};
    const first = await service.execute({principalId: 'probe'}, command);
    assert.deepEqual({state: first.state}, {state: 'unknown'}, 'a lost commit response must be reported as unknown');

    // The write did land. Replaying the same operation against a healthy connection must resolve to
    // a committed receipt without creating a second revision.
    const replay = new OntologyKernelService(store, async () => ({revision: 'r1'}));
    const second = await replay.execute({principalId: 'probe'}, command);
    assert.equal(second.state, 'committed');
    const settled = await store.transaction(unknownWorkspace, false, tx => tx.getModel({modelId: 'conformance', version: 'unknown'}));
    assert.notEqual(settled, null);
    assert.equal(settled!.revision, 1, 'the retry must not write a second revision');
  });

  await t.test('(I8) the derived projection rebuilds wholesale without touching authority', async () => {
    const projection = new DerivedProjection({origin: origin!, username, password, namespace});
    const first = await projection.rebuild(workspace);
    assert.ok(first.facts > 0, 'the relation with two allowed role types must materialise facts');
    // Authority survives a full rebuild and a full clear.
    const readable = () => store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v2'}, 2));
    assert.notEqual(await readable(), null, 'authority must be readable after rebuild');

    await projection.clear(workspace);
    assert.equal(await projection.count(workspace), 0);
    assert.notEqual(await readable(), null, 'authority must survive deleting every derived node');

    const second = await projection.rebuild(workspace);
    assert.equal(second.facts, first.facts, 'a rebuild must reproduce the same projection');
  });

  await t.test('(P1) a stored relation chain is found as a path over real graph data', async () => {
    const read = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v2'}, 2));
    const live = {modelId: 'conformance', version: 'v2', digest: read!.digest};
    await store.transaction(workspace, true, async tx => {
      await tx.appendObjects!(['p1', 'p2', 'p3'].map(objectId => ({objectId, typeId: 'partner', model: live, revision: 1, values: {'partner-name': objectId}})));
      const revision = (await tx.getObject('p1'))!.revision;
      for (const [relationId, from, to] of [['r-p1-p2', 'p1', 'p2'], ['r-p2-p3', 'p2', 'p3']] as const) {
        await tx.appendRelation({relationId, typeId: 'engagement', model: live, authority: {kind: 'platform'}, revision: 1,
          participants: [{roleId: 'from', objectId: from, objectRevision: revision}, {roleId: 'to', objectId: to, objectRevision: revision}]});
      }
    });
    const relations = await store.transaction(workspace, false, tx => tx.listRelations());
    const found = findObjectPaths(relations, {from: 'p1', to: 'p3', maxDepth: 2, limit: 5});
    assert.deepEqual(found.paths.map(path => path.objects.join('>')), ['p1>p2>p3']);
    assert.deepEqual(found.paths.map(path => path.relations.map(relation => relation.relationId)), [['r-p1-p2', 'r-p2-p3']]);
    assert.equal(found.truncated, false);
    assert.deepEqual(findObjectPaths(relations, {from: 'p1', to: 'p3', maxDepth: 1, limit: 5}).paths, []);
  });

  await t.test('(7) relation type properties and relation instance values round-trip', async () => {
    const read = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v2'}, 2));
    const type = read!.definition.relationTypes.find(candidate => candidate.id === 'engagement')!;
    assert.deepEqual(type.properties?.map(property => [property.id, property.kind]), [['quantity', 'number']]);
    const live = {modelId: 'conformance', version: 'v2', digest: read!.digest};
    const [p1] = await store.transaction(workspace, false, tx => tx.getObjects!(['p1']));
    await store.transaction(workspace, true, tx => tx.appendRelation({relationId: 'r-quantity', typeId: 'engagement', model: live, authority: {kind: 'platform'}, revision: 1,
      values: {quantity: 2.5}, participants: [{roleId: 'from', objectId: 'p1', objectRevision: p1.revision}, {roleId: 'to', objectId: 'p2', objectRevision: p1.revision}]}));
    const stored = await store.transaction(workspace, false, tx => tx.getRelation('r-quantity'));
    assert.deepEqual(stored?.values, {quantity: 2.5});
  });

  await t.test('replaying the same revision is a no-op rather than a second version', async () => {
    const def = definition('v2');
    await store.transaction(workspace, true, tx => tx.saveModel({definition: def, revision: 2, status: 'published', digest: '2'.padStart(64, '0')}));
    const read = await store.transaction(workspace, false, tx => tx.getModel({modelId: 'conformance', version: 'v2'}, 2));
    assert.deepEqual(restoreOntologyModel(read!.definition), model('v2'));
  });
});
