import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PostgresPublishConsumerProbe} from '../src/application/publish-consumer-probe.ts';

type Reply = readonly Record<string, unknown>[];
function fakeClient(answer: (text: string, values: unknown[]) => Reply) {
  const calls: Array<{text: string; values: unknown[]}> = [];
  let releases = 0;
  let ends = 0;
  const connection = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.join('?');
      calls.push({text, values});
      return answer(text, values);
    },
    {release() { releases++; }},
  );
  const client = {
    reserve: async () => connection,
    end: async () => { ends++; },
  };
  return {client, calls, connection, stats: () => ({releases, ends})};
}

test('publication probe holds one reserved-session exclusive lock across verification and releases it', async () => {
  const fake = fakeClient(text => {
    if (text.includes('pg_try_advisory_lock')) return [{locked: true}];
    if (text.includes('from metaontoos_application.apps')) return [{record: {id: 'app-1', status: 'published', modelId: 'orders'}}];
    return [];
  });
  // The probe receives the fake as an opt-in client, so it must never end a client it does not own.
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused'} as never, {client: fake.client});
  const apps = await probe.withExclusivePublicationLock('workspace-a', async () => {
    assert.equal(fake.stats().releases, 0);
    return probe.publishedApplications('workspace-a', 'orders', 10);
  });
  assert.deepEqual(apps, [{id: 'app-1', status: 'published', modelId: 'orders'}]);
  const lock = fake.calls.find(call => call.text.includes('pg_try_advisory_lock'));
  assert.deepEqual(lock?.values, [JSON.stringify(['application-assets-v1', 'workspace-a'])]);
  const read = fake.calls.find(call => call.text.includes('from metaontoos_application.apps'));
  assert.deepEqual(read?.values, ['workspace-a', 'orders', 10]);
  assert.ok(fake.calls.some(call => call.text.includes('pg_advisory_unlock')));
  assert.equal(fake.stats().releases, 1);
  assert.equal(fake.stats().ends, 0);
  await probe.close();
  assert.equal(fake.stats().ends, 0, 'a caller-provided client is not owned by the probe');
});

test('publication probe releases its reservation and lock when verification throws', async () => {
  const fake = fakeClient(text => text.includes('pg_try_advisory_lock') ? [{locked: true}] : []);
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused'} as never, {client: fake.client, timeoutMs: 500});
  await assert.rejects(probe.withExclusivePublicationLock('workspace-a', async () => { throw new Error('verification failed'); }), /verification failed/);
  assert.equal(fake.stats().releases, 1);
  assert.ok(fake.calls.some(call => call.text.includes('pg_advisory_unlock')));
});

test('publication probe times out and returns its session when the exclusive lock stays busy', async () => {
  const fake = fakeClient(text => text.includes('pg_try_advisory_lock') ? [{locked: false}] : []);
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused'} as never, {client: fake.client, timeoutMs: 30, retryMs: 5});
  let entered = false;
  await assert.rejects(probe.withExclusivePublicationLock('workspace-a', async () => { entered = true; }), /PUBLISH_CONSUMER_LOCK_TIMEOUT/);
  assert.equal(entered, false);
  assert.equal(fake.stats().releases, 1);
  assert.ok(fake.calls.filter(call => call.text.includes('pg_try_advisory_lock')).length >= 2);
  assert.ok(fake.calls.every(call => !call.text.includes('pg_advisory_unlock')), 'a lock never obtained is never unlocked');
});

test('consumer reads require the same workspace lock and a bounded positive limit', async () => {
  const fake = fakeClient(text => text.includes('pg_try_advisory_lock') ? [{locked: true}] : []);
  const probe = new PostgresPublishConsumerProbe({databaseUrl: 'postgres://unused'} as never, {client: fake.client, timeoutMs: 500});
  await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
  await probe.withExclusivePublicationLock('workspace-a', async () => {
    await assert.rejects(probe.publishedApplications('workspace-b', 'orders', 10), /PUBLISH_CONSUMER_PROBE_UNLOCKED/);
    await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 0), /PUBLISH_CONSUMER_PROBE_LIMIT/);
    await assert.rejects(probe.publishedApplications('workspace-a', 'orders', 1001), /PUBLISH_CONSUMER_PROBE_LIMIT/);
  });
});
