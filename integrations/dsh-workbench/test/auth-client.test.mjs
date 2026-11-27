import test from 'node:test';
import assert from 'node:assert/strict';
const impl = await import('../src/framework/auth-client.ts').catch(() => ({}));
import { configureLiveOntology, liveOntologySnapshot, publishLiveOntology, subscribeLiveOntology } from '../src/framework/ontology-live-source.ts';
const live = await import('../src/framework/ontology-live-source.ts');
const alice = { id: 'account-alice', principalId: 'person-alice', label: '同名人员', isPreview: false };
const bob = { id: 'account-bob', principalId: 'person-bob', label: '同名人员', isPreview: false };

test('same-name accounts have separate identities and business editing sessions', () => {
  assert.equal(typeof impl.platformIdentityKey, 'function', 'identity isolation is missing');
  assert.notEqual(impl.platformIdentityKey(alice), impl.platformIdentityKey(bob));
  assert.equal(impl.accountSessionId(alice, 'conversation-1'), 'account:account-alice:conversation-1');
  assert.equal(impl.accountSessionId(bob), 'account:account-bob:workspace');
});

test('a request completed after account change cannot return the previous account payload', async () => {
  assert.equal(typeof impl.createIdentityFetch, 'function');
  let current = alice, release;
  const waiting = new Promise(resolve => { release = resolve; });
  const transport = impl.createIdentityFetch(() => current, async () => { await waiting; return new Response('{"private":"alice"}'); });
  const pending = transport('/metaontoos-platform/ontology-api/model');
  current = bob; release();
  await assert.rejects(pending, error => error.name === 'AbortError');
});

test('re-login of the same account rotates the binding key with the session expiry', () => {
  assert.equal(typeof impl.platformBindingIdentityKey, 'function', 'session-bound identity key is missing');
  const first = { ...alice, expiresAt: '2026-11-26T14:00:00.000Z' };
  const second = { ...alice, expiresAt: '2026-11-26T22:00:00.000Z' };
  assert.notEqual(impl.platformBindingIdentityKey(first, 0), impl.platformBindingIdentityKey(second, 0));
  assert.equal(impl.platformBindingIdentityKey(first, 0), impl.platformBindingIdentityKey(first, 0));
  assert.equal(impl.platformBindingIdentityKey(null, 0), undefined);
});

test('business 401 invalidates the current gate while permission-only 403 keeps the session', async () => {
  assert.equal(typeof impl.createIdentityFetch, 'function');
  const oldWindow = globalThis.window;
  try {
    const target = new EventTarget(); globalThis.window = target;
    let expired = 0; target.addEventListener('metaontoos:session-expired', () => expired++);
    const forbidden = impl.createIdentityFetch(() => alice, async () => new Response('{}', { status: 403 }));
    assert.equal((await forbidden('/metaontoos-platform/shared-api/state')).status, 403); assert.equal(expired, 0);
    const unauthorized = impl.createIdentityFetch(() => alice, async () => new Response('{}', { status: 401 }));
    assert.equal((await unauthorized('/metaontoos-platform/shared-api/state')).status, 401); assert.equal(expired, 1);
  } finally { globalThis.window = oldWindow; }
});

test('departing account clears only its unsent buffers and preserves persisted models and other accounts', () => {
  assert.equal(typeof impl.clearAccountEditBuffers, 'function');
  const values = new Map([
    ['metaontoos-shared-edit:person-alice', 'unsent-alice'], ['metaontoos-shared-edit:person-bob', 'unsent-bob'],
    ['metaontoos-ontology-edit-buffer-v1:account%3Aaccount-alice%3Aworkspace', 'unsent-alice'],
    ['metaontoos-object-unsent:account%3Aaccount-alice%3Aconversation-1:draft-1', 'unsent-alice'],
    ['metaontoos-modeling-input-v1:account%3Aaccount-alice%3Aworkspace', 'unsent-alice'],
    ['metaontoos-modeling-input-v1:account%3Aaccount-alice%3Aworkspace:publication', 'unsent-alice'],
    ['metaontoos-modeling-input-v1:account%3Aaccount-bob%3Aworkspace', 'unsent-bob'],
    ['metaontoos-ontology-edit-buffer-v1:account%3Aaccount-bob%3Aworkspace', 'unsent-bob'],
    ['metaontoos-ontology-model-v1', 'persisted-model'], ['unrelated', 'preserve'],
  ]);
  const storage = { get length() { return values.size; }, key: index => Array.from(values.keys())[index] ?? null, removeItem: key => values.delete(key) };
  impl.clearAccountEditBuffers(storage, alice);
  assert.deepEqual(Array.from(values.keys()), ['metaontoos-shared-edit:person-bob', 'metaontoos-modeling-input-v1:account%3Aaccount-bob%3Aworkspace', 'metaontoos-ontology-edit-buffer-v1:account%3Aaccount-bob%3Aworkspace', 'metaontoos-ontology-model-v1', 'unrelated']);
});

test('clearing the account also clears the in-memory dashboard ontology projection', () => {
  assert.equal(typeof live.clearLiveOntology, 'function');
  configureLiveOntology(async () => ({}));
  publishLiveOntology({ revision: 1, updatedAt: '2026-10-15T01:00:00Z', model: { working: {} } });
  let notifications = 0; const unsubscribe = subscribeLiveOntology(() => notifications++);
  live.clearLiveOntology(); unsubscribe();
  assert.equal(liveOntologySnapshot(), null); assert.equal(notifications, 1);
});
