import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import {readConfig} from '../src/config.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {INTERNAL_DRAFT_PREFIX} from '../src/ontology/write-model-channel.ts';

/**
 * I2's acceptance standard, as chosen on 2026-10-30: 200 consecutive model saves with zero
 * divergence between the PostgreSQL snapshot and the kernel mirror. The window is counted in
 * writes rather than calendar time because a quiet local instance produces no traffic to observe.
 *
 * Opt-in: needs METAONTOOS_NEO4J_ORIGIN plus the local runtime configuration. Skipped otherwise.
 */
const origin = process.env.METAONTOOS_NEO4J_ORIGIN;
const skip = origin ? false : 'METAONTOOS_NEO4J_ORIGIN not set';
const SAVES = 200;

const buildModel = (n: number): OntologyModel => {
  const model = emptyModel();
  const objects = Array.from({length: 1 + (n % 4)}, (_, index) => ({
    id: `object-${index}`, name: `对象${index}`, key: `object_${index}`, parentId: '', description: '', identifier: '',
    lifecycle: [], semanticRefs: [],
    properties: [
      {id: `p-${index}-name`, name: '名称', key: 'name', type: 'string', origin: 'source', required: true, description: ''},
      ...(n % 3 === 0 ? [{id: `p-${index}-since`, name: '生效日', key: 'since', type: 'date', origin: 'source', required: false, description: ''}] : []),
      ...(n % 5 === 0 ? [{id: `p-${index}-count`, name: '数量', key: 'count', type: 'number', origin: 'source', required: false, description: ''}] : []),
    ],
  }));
  model.working.objects.push(...(objects as unknown as OntologyModel['working']['objects']));
  return model;
};

test(`${SAVES} consecutive model saves diverge zero times`, {skip, timeout: 600_000}, async t => {
  const config = await readConfig();
  const namespace = process.env.METAONTOOS_NEO4J_NAMESPACE ?? 'dual-write';
  if (namespace === 'metaontoos_local') throw new Error('refusing the fixed kernel namespace metaontoos_local');
  const kernel = {
    provider: 'neo4j' as const,
    origin: origin!,
    username: process.env.METAONTOOS_NEO4J_USER ?? 'neo4j',
    password: process.env.METAONTOOS_NEO4J_PASSWORD ?? '',
    namespace,
  };
  const workspace = `probe-dual-${Date.now().toString(36)}`;
  const repo = new OntologyRepository({...config, workspaceId: workspace, operatorId: 'probe-op', ontologyKernel: kernel, legacyModeling: {mode: 'writable'}});
  const admin = postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json', import.meta.url), 'utf8')).databaseUrl, {max: 1, onnotice: () => {}});
  let revision = 0;
  const diverged: Array<{save: number; reason: string}> = [];
  let slowestDrainMs = 0;
  const drain = async (): Promise<{pending: number; inSync: boolean; ms: number}> => {
    const started = Date.now();
    for (;;) {
      const state = await repo.reconcileModelSync();
      if (state.pending === 0 || Date.now() - started > 10_000) return {...state, ms: Date.now() - started};
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  };
  try {
    for (let n = 1; n <= SAVES; n++) {
      const saved = await repo.saveModel(buildModel(n), revision);
      revision = saved.revision;
      // The mirror is asynchronous by design, so the measurement is convergence, not the instant
      // after the commit. A pending intent that never drains is what would count as divergence.
      const state = await drain();
      slowestDrainMs = Math.max(slowestDrainMs, state.ms);
      if (!state.inSync || state.pending !== 0) diverged.push({save: n, reason: `pending=${state.pending} inSync=${state.inSync} after ${state.ms}ms`});
    }
    await t.test('every save converged to an identical snapshot', () => {
      assert.deepEqual(diverged.slice(0, 5), [], `${diverged.length} of ${SAVES} saves diverged; slowest drain ${slowestDrainMs}ms`);
    });
    await t.test('read path serves the final model from the kernel', async () => {
      const loaded = await repo.load();
      assert.equal(loaded.revision, revision);
      assert.equal(loaded.model.working.objects.length, 1 + (SAVES % 4));
    });
    // D7: all internal revisions append to one reserved draft version instead of creating a new
    // kernel model version per PostgreSQL revision.
    await t.test('every mirrored revision lands in one reserved internal draft version', async () => {
      const store = new Neo4jKernelStore(kernel);
      const page = await store.transaction(workspace, false, tx => tx.listModels!({ offset: 0, limit: 50 }));
      const records = page.items.filter(record => record.definition.modelId === workspace);
      assert.equal(records.length, 1, 'one internal draft version holds the whole history');
      assert.ok(records[0]!.definition.version.startsWith(INTERNAL_DRAFT_PREFIX), records[0]!.definition.version);
      assert.equal(records[0]!.status, 'draft');
      assert.equal(records[0]!.revision, revision);
      const [intent] = await admin`select digest from metaontoos_ontology.model_sync_intents where workspace_id=${workspace} and revision=${revision}`;
      assert.equal(intent!.digest, records[0]!.digest, 'intent digest matches the kernel record');
    });
  } finally {
    for (const table of ['objects', 'drafts', 'draft_history', 'model_history', 'model_sync_intents']) {
      await admin.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`, [workspace]);
    }
    await admin`delete from metaontoos_ontology.workspaces where id=${workspace}`;
    for (const table of ['history', 'secrets']) await admin.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`, [workspace]);
    await admin`delete from metaontoos_shared.workspaces where id=${workspace}`;
    await admin.end();
    await repo.close();
  }
});
