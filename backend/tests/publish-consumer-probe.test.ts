import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PostgresPublishConsumerProbe} from '../src/application/publish-consumer-probe.ts';

type Reply = readonly Record<string, unknown>[];
function fakeClient(answer: (text: string, values: unknown[], workspace: string | null) => Reply) {
  const calls: Array<{text: string; values: unknown[]}> = [];
  let releases = 0;
  let ends = 0;
  const state: {workspace: string | null; operator: string | null} = {workspace: null, operator: null};
  const connection = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.join('?');
      calls.push({text, values});
      const statement = text.trim().toLowerCase();
      if (statement === 'begin' || statement === 'commit' || statement === 'rollback') {
        state.workspace = null;
        state.operator = null;
      }
      if (text.includes("set_config('metaontoos.workspace_id'") && values[1] === true && values[3] === true) {
        state.workspace = String(values[0]);
        state.operator = String(values[2]);
      }
      return answer(text, values, state.workspace);
    },
    {release() { releases++; }},
  );
  const client = {
    reserve: async () => connection,
    end: async () => { ends++; },
  };
  return {client, calls, connection, stats: () => ({releases, ends}), workspace: () => state.workspace, operator: () => state.operator};
}

test('publication probe holds one reserved-session exclusive lock across verification and releases it', async () => {
  const fake = fakeClient((text, _values, workspace) => {
    if (text.includes('pg_try_advisory_lock')) return [{locked: true}];
    // Same visibility rule as the real FORCE ROW LEVEL SECURITY policy: no workspace setting means
    // the reserved session silently sees zero application rows.
    if (text.includes('from metaontoos_application.apps')) return workspace === 'workspace-a'
      ? [{record: {id: 'app-1', status: 'published', modelId: 'orders'}}]
      : [];
    return [];
  });
  // The probe receives the fake as an opt-in client, so it must never end a client it does not own.
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: 'operator-a'} as never, {client: fake.client});
  const apps = await probe.withExclusivePublicationLock('workspace-a', async () => {
    assert.equal(fake.stats().releases, 0);
    return probe.publishedApplications('workspace-a', 'orders', 10);
  });
  assert.deepEqual(apps, [{id: 'app-1', status: 'published', modelId: 'orders'}]);
  const lock = fake.calls.find(call => call.text.includes('pg_try_advisory_lock'));
  assert.deepEqual(lock?.values, [JSON.stringify(['application-assets-v1', 'workspace-a'])]);
  const scope = fake.calls.find(call => call.text.includes("set_config('metaontoos.workspace_id'"));
  assert.deepEqual(scope?.values, ['workspace-a', true, 'operator-a', true], 'consumer read must bind both RLS scopes transaction-locally');
  const read = fake.calls.find(call => call.text.includes('from metaontoos_application.apps'));
  assert.deepEqual(read?.values, ['workspace-a', 'orders', 10]);
  assert.ok(fake.calls.indexOf(scope!) < fake.calls.indexOf(read!), 'workspace scope must precede the RLS-protected read');
  assert.equal(fake.workspace(), null, 'the reserved session must not retain the workspace after the transaction');
  assert.equal(fake.operator(), null, 'the reserved session must not retain the operator after the transaction');
  assert.ok(fake.calls.some(call => call.text.includes('pg_advisory_unlock')));
  assert.equal(fake.stats().releases, 1);
  assert.equal(fake.stats().ends, 0);
  await probe.close();
  assert.equal(fake.stats().ends, 0, 'a caller-provided client is not owned by the probe');
});

test('publication probe releases its reservation and lock when verification throws', async () => {
  const fake = fakeClient(text => text.includes('pg_try_advisory_lock') ? [{locked: true}] : []);
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: 'operator-a'} as never, {client: fake.client, timeoutMs: 500});
  await assert.rejects(probe.withExclusivePublicationLock('workspace-a', async () => { throw new Error('verification failed'); }), /verification failed/);
  assert.equal(fake.stats().releases, 1);
  assert.ok(fake.calls.some(call => call.text.includes('pg_advisory_unlock')));
});

test('publication probe times out and returns its session when the exclusive lock stays busy', async () => {
  const fake = fakeClient(text => text.includes('pg_try_advisory_lock') ? [{locked: false}] : []);
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: 'operator-a'} as never, {client: fake.client, timeoutMs: 30, retryMs: 5});
  let entered = false;
  await assert.rejects(probe.withExclusivePublicationLock('workspace-a', async () => { entered = true; }), /PUBLISH_CONSUMER_LOCK_TIMEOUT/);
  assert.equal(entered, false);
  assert.equal(fake.stats().releases, 1);
  assert.ok(fake.calls.filter(call => call.text.includes('pg_try_advisory_lock')).length >= 2);
  assert.ok(fake.calls.every(call => !call.text.includes('pg_advisory_unlock')), 'a lock never obtained is never unlocked');
});

test('consumer reads require the same workspace lock and a bounded positive limit', async () => {
  const fake = fakeClient(text => text.includes('pg_try_advisory_lock') ? [{locked: true}] : []);
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: 'operator-a'} as never, {client: fake.client, timeoutMs: 500});
  await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
  await assert.rejects(probe.readyMappingRuns('workspace-a', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
  await probe.withExclusivePublicationLock('workspace-a', async () => {
    await assert.rejects(probe.publishedApplications('workspace-b', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
    await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 0), /PUBLISH_CONSUMER_PROBE_LIMIT/);
    await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 1001), /PUBLISH_CONSUMER_PROBE_LIMIT/);
    await assert.rejects(probe.readyMappingRuns('workspace-b', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
    await assert.rejects(probe.readyMappingRuns('workspace-a', 'orders', 0), /PUBLISH_CONSUMER_PROBE_LIMIT/);
    await assert.rejects(probe.readyMappingRuns('workspace-a', 'orders', 1001), /PUBLISH_CONSUMER_PROBE_LIMIT/);
  });
});

test('ready mapping probe reads only operator-scoped ready runs in a short scoped transaction', async () => {
  const model = {modelId: 'orders', version: '2.0', digest: 'a'.repeat(64)};
  const fake = fakeClient((text, values, workspace) => {
    if (text.includes('pg_try_advisory_lock')) return [{locked: true}];
    if (text.includes('from metaontoos_data.mapping_runs')) return workspace === 'workspace-a' && values[1] === 'orders'
      ? [{id: 'run-1', type_id: 'order', dataset_id: 'dataset-1', model}]
      : [];
    return [];
  });
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: 'operator-a'} as never, {client: fake.client});
  const runs = await probe.withExclusivePublicationLock('workspace-a', async () => {
    assert.equal(fake.workspace(), null);
    return probe.readyMappingRuns('workspace-a', 'orders', 10);
  });
  assert.deepEqual(runs, [{id: 'run-1', typeId: 'order', datasetId: 'dataset-1', model}]);
  assert.deepEqual(runs[0].model, model, 'the probe must preserve the persisted pinned model reference without reshaping it as a definition');
  const scope = fake.calls.find(call => call.text.includes("set_config('metaontoos.workspace_id'"));
  assert.deepEqual(scope?.values, ['workspace-a', true, 'operator-a', true]);
  const read = fake.calls.find(call => call.text.includes('from metaontoos_data.mapping_runs'));
  assert.deepEqual(read?.values, ['workspace-a', 'orders', 10]);
  assert.match(read!.text, /status = 'ready'/);
  assert.match(read!.text, /input->'plan'->'model'->>'modelId'/);
  assert.ok(fake.calls.indexOf(scope!) < fake.calls.indexOf(read!));
  for (const statement of ['begin', 'commit']) {
    assert.ok(fake.calls.some(call => call.text.trim().toLowerCase() === statement), `${statement} must frame the RLS-scoped read`);
  }
  assert.equal(fake.workspace(), null, 'the reserved session must not retain the workspace after the transaction');
  assert.equal(fake.operator(), null, 'the reserved session must not retain the operator after the transaction');
  assert.equal(fake.stats().releases, 1);
});

test('a failed ready mapping read rolls back its RLS transaction and releases the lock', async () => {
  const fake = fakeClient(text => {
    if (text.includes('pg_try_advisory_lock')) return [{locked: true}];
    if (text.includes('from metaontoos_data.mapping_runs')) throw new Error('mapping probe query failed');
    return [];
  });
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: 'operator-a'} as never, {client: fake.client});
  await assert.rejects(probe.withExclusivePublicationLock('workspace-a', () => probe.readyMappingRuns('workspace-a', 'orders', 10)), /mapping probe query failed/);
  assert.ok(fake.calls.some(call => call.text.trim().toLowerCase() === 'rollback'));
  assert.ok(fake.calls.some(call => call.text.includes('pg_advisory_unlock')));
  assert.equal(fake.workspace(), null);
  assert.equal(fake.operator(), null);
  assert.equal(fake.stats().releases, 1);
});

test('publication probe refuses to start without an operator for operator-scoped RLS', () => {
  assert.throws(
    () => new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: ''} as never),
    /PUBLISH_CONSUMER_OPERATOR_REQUIRED/,
  );
});
