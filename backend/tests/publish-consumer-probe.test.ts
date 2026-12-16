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
  await probe.withExclusivePublicationLock('workspace-a', async () => {
    await assert.rejects(probe.publishedApplications('workspace-b', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
    await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 0), /PUBLISH_CONSUMER_PROBE_LIMIT/);
    await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 1001), /PUBLISH_CONSUMER_PROBE_LIMIT/);
  });
});

test('publication probe refuses to start without an operator for operator-scoped RLS', () => {
  assert.throws(
    () => new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused', operatorId: ''} as never),
    /PUBLISH_CONSUMER_OPERATOR_REQUIRED/,
  );
});
