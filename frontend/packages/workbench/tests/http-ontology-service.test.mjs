import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpLegacyArchiveServices } from '../src/services/http-ontology-service.ts';
import { createOntologySeed } from '../src/services/ontology-service.ts';
const snapshot = { schemaVersion: 1, revision: 3, updatedAt: '2026-10-15T00:00:00Z', source: 'database', model: createOntologySeed() };
const draftValue = { id: 'draft-one', revision: 2, status: 'draft', step: 2, maxStep: 2, createdAt: snapshot.updatedAt, updatedAt: snapshot.updatedAt, completionRequested: false, data: snapshot.model.working.objects[0] };

test('the archive reader loads the snapshot with same-origin credentials and no identity header', async () => {
  const calls = [], updates = [];
  const services = createHttpLegacyArchiveServices({ fetch: async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(snapshot), { status: 200 }); }, onSnapshot: value => updates.push(value) });
  const readback = await services.ontology.load();
  assert.equal(readback.source, 'database'); assert.equal(updates.length, 1);
  assert.equal(calls[0].url, '/metaontoos-platform/ontology-api/archive/model', 'the retired ordinary model read must not be called');
  assert.equal(calls[0].init.method, 'GET'); assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
  assert.deepEqual(Object.keys(services.ontology), ['load'], 'no legacy write/mirror/publication member survives');
  assert.deepEqual(Object.keys(services.drafts), ['list'], 'drafts are read-only');
});

test('unavailable or invalid snapshots fail explicitly without a seed/local fallback', async () => {
  const offline = createHttpLegacyArchiveServices({ fetch: async () => new Response('private upstream text', { status: 503 }) });
  await assert.rejects(offline.ontology.load(), /业务服务.*503/);
  const bad = { ...snapshot, revision: -1 };
  await assert.rejects(createHttpLegacyArchiveServices({ fetch: async () => new Response(JSON.stringify(bad)) }).ontology.load(), /返回.*无效/);
});

test('the archive lists creation drafts and rejects a malformed draft box', async () => {
  const calls = [];
  const services = createHttpLegacyArchiveServices({ fetch: async url => { calls.push(url); return new Response(JSON.stringify([draftValue])); } });
  const drafts = await services.drafts.list();
  assert.equal(drafts.length, 1); assert.equal(drafts[0].id, 'draft-one');
  assert.equal(calls[0], '/metaontoos-platform/ontology-api/drafts');
  await assert.rejects(createHttpLegacyArchiveServices({ fetch: async () => new Response(JSON.stringify({ not: 'an array' })) }).drafts.list(), /草稿箱无效/);
  await assert.rejects(createHttpLegacyArchiveServices({ fetch: async () => new Response(JSON.stringify([{ ...draftValue, id: 5 }])) }).drafts.list(), /创建草稿无效/);
});

test('abort signal goes to fetch and no client write is performed', async () => {
  const abort = new AbortController(); abort.abort();
  const services = createHttpLegacyArchiveServices({ fetch: async (_url, init) => { init.signal.throwIfAborted(); throw new Error('must not continue'); } });
  await assert.rejects(services.ontology.load(abort.signal), { name: 'AbortError' });
});
