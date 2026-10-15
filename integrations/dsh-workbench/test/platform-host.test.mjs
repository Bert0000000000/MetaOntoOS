import { test } from 'node:test';
import assert from 'node:assert/strict';
const impl = await import('../src/platform-host.mjs').catch(() => ({}));

test('public auth configuration rejects privileged credentials and invalid URLs', () => {
  assert.equal(typeof impl.readPlatformConfig, 'function', 'platform configuration is missing');
  assert.deepEqual(impl.readPlatformConfig({}), { supabaseUrl: null, supabasePublishableKey: null, allowPreview: true });
  assert.throws(() => impl.readPlatformConfig({ METAONTOOS_SUPABASE_URL: 'https://example.com', METAONTOOS_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_private' }), /public|publishable/i);
  const key = ['e30', Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url'), 'signature'].join('.');
  assert.throws(() => impl.readPlatformConfig({ METAONTOOS_SUPABASE_URL: 'https://example.com', METAONTOOS_SUPABASE_PUBLISHABLE_KEY: key }), /public|publishable/i);
  assert.throws(() => impl.readPlatformConfig({ METAONTOOS_SUPABASE_URL: 'http://example.com', METAONTOOS_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' }), /HTTPS/i);
  assert.deepEqual(impl.readPlatformConfig({ METAONTOOS_SUPABASE_URL: 'https://example.com', METAONTOOS_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' }), { supabaseUrl: 'https://example.com', supabasePublishableKey: 'sb_publishable_test', allowPreview: false });
});

test('configuration retains official host admission and never serves mutations', async () => {
  assert.equal(typeof impl.createPlatformConfigHandler, 'function', 'platform config handler is missing');
  async function request(method, rejected) {
    const handler = impl.createPlatformConfigHandler({ config: impl.readPlatformConfig({}), authorize: () => rejected });
    const result = {};
    await handler({ method }, { writeHead(status, headers) { result.status = status; result.headers = headers; }, end(body) { result.body = body; } });
    return result;
  }
  assert.equal((await request('GET', 401)).status, 401);
  assert.equal((await request('GET', 403)).status, 403);
  assert.equal((await request('POST')).status, 405);
  const ok = await request('GET');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['Cache-Control'], 'no-store');
  assert.deepEqual(JSON.parse(ok.body), impl.readPlatformConfig({}));
  assert.equal((await request('HEAD')).body, undefined);
});

test('account mode disables preview and exposes no provider settings from legacy environment', () => {
  const config = impl.readPlatformConfig({ METAONTOOS_ALLOW_PREVIEW: 'true', METAONTOOS_SUPABASE_URL: 'https://auth.example', METAONTOOS_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }, { authMode: 'account' });
  assert.deepEqual(config, { supabaseUrl: null, supabasePublishableKey: null, allowPreview: false, authMode: 'account' });
});
