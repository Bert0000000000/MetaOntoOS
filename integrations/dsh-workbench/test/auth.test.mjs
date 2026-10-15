import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlatformConfig, readPreviewIdentity, enterPreview, clearPreview, authErrorMessage, isMissingSession } from '../src/framework/auth.ts';

const empty = { supabaseUrl: null, supabasePublishableKey: null, allowPreview: true };
const configured = { supabaseUrl: 'https://project.supabase.co/', supabasePublishableKey: 'sb_publishable_example_public_key', allowPreview: true };
const jwt = (role) => [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'), Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url'), 'signature'].join('.');
function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
}

test('missing credentials expose preview only when explicitly enabled', () => {
  assert.equal(validatePlatformConfig(empty).kind, 'unconfigured');
  assert.equal(validatePlatformConfig(empty).previewAvailable, true);
  assert.equal(validatePlatformConfig({ ...empty, allowPreview: false }).previewAvailable, false);
});

test('configured hosted projects normalize the URL and never permit preview', () => {
  assert.deepEqual(validatePlatformConfig(configured), {
    kind: 'configured', url: 'https://project.supabase.co', key: 'sb_publishable_example_public_key', previewAvailable: false,
  });
});

test('partial configuration cannot silently fall back to preview', () => {
  for (const config of [{ ...empty, supabaseUrl: configured.supabaseUrl }, { ...empty, supabasePublishableKey: configured.supabasePublishableKey }]) {
    assert.equal(validatePlatformConfig(config).kind, 'invalid');
    assert.equal(validatePlatformConfig(config).previewAvailable, false);
  }
});

test('rejects server secret keys, service-role JWTs and malformed public keys', () => {
  for (const key of ['sb_secret_private_fixture', jwt('service_role'), jwt('authenticated'), 'eyJ.malformed.signature', 'not-a-public-key']) {
    const result = validatePlatformConfig({ ...configured, supabasePublishableKey: key });
    assert.equal(result.kind, 'invalid');
    assert.equal(result.previewAvailable, false);
    assert.equal(result.message.includes(key), false);
  }
  assert.equal(validatePlatformConfig({ ...configured, supabasePublishableKey: jwt('anon') }).kind, 'configured');
});

test('rejects insecure hosted URLs and embedded credentials while permitting local HTTP auth', () => {
  for (const url of ['http://project.supabase.co', 'https://user:password@project.supabase.co', 'https://project.supabase.co?token=private', 'https://project.supabase.co#private', 'file:///tmp/auth', 'not-a-url']) {
    assert.equal(validatePlatformConfig({ ...configured, supabaseUrl: url }).kind, 'invalid');
  }
  assert.equal(validatePlatformConfig({ ...configured, supabaseUrl: 'http://127.0.0.1:54321' }).kind, 'configured');
  assert.equal(validatePlatformConfig({ ...configured, supabaseUrl: 'http://localhost:54321' }).kind, 'configured');
});

test('preview survives a same-tab refresh and sign out clears its restoration state', () => {
  const store = storage();
  assert.equal(readPreviewIdentity(empty, store), null);
  assert.deepEqual(enterPreview(empty, store), { label: '本地预览', isPreview: true });
  assert.deepEqual(readPreviewIdentity(empty, store), { label: '本地预览', isPreview: true });
  clearPreview(store);
  assert.equal(readPreviewIdentity(empty, store), null);
});

test('an old preview marker cannot bypass a subsequently configured identity service', () => {
  const store = storage();
  enterPreview(empty, store);
  assert.equal(readPreviewIdentity(configured, store), null);
  assert.equal(readPreviewIdentity({ ...empty, allowPreview: false }, store), null);
  assert.throws(() => enterPreview(configured, store));
  assert.throws(() => enterPreview({ ...empty, allowPreview: false }, store));
});

test('storage failures stay signed out instead of inventing a persisted preview identity', () => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  assert.equal(readPreviewIdentity(empty, blocked), null);
  assert.throws(() => enterPreview(empty, blocked), /浏览器/);
  assert.doesNotThrow(() => clearPreview(blocked));
});

test('authentication errors are translated without echoing provider details or credentials', () => {
  assert.match(authErrorMessage({ code: 'invalid_credentials', message: 'private fixture' }), /邮箱或密码/);
  assert.match(authErrorMessage({ code: 'email_not_confirmed' }), /验证/);
  assert.match(authErrorMessage({ code: 'over_request_rate_limit' }), /频繁/);
  assert.match(authErrorMessage(new TypeError('Failed to fetch')), /连接/);
  assert.equal(authErrorMessage({ message: 'private fixture' }).includes('private fixture'), false);
});

test('absence of an existing session is separated from a failed restore request', () => {
  assert.equal(isMissingSession({ name: 'AuthSessionMissingError' }), true);
  assert.equal(isMissingSession({ code: 'session_not_found' }), true);
  assert.equal(isMissingSession({ code: 'invalid_credentials' }), false);
  assert.equal(isMissingSession(new TypeError('Failed to fetch')), false);
});

test('account mode ignores provider configuration and refuses every preview restoration path', () => {
  const account = { ...empty, authMode: 'account', allowPreview: true };
  assert.deepEqual(validatePlatformConfig(account), { kind: 'account', previewAvailable: false });
  const store = storage();
  enterPreview(empty, store);
  assert.equal(readPreviewIdentity(account, store), null);
  assert.throws(() => enterPreview(account, store));
});
