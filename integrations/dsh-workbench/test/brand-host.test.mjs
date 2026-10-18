import test from 'node:test';
import assert from 'node:assert/strict';
import {PLATFORM_NAME, brandIndexHtml, createBrandReadHandler, registerBrandHost} from '../src/brand-host.mjs';

test('brand host rewrites the served document title without touching the official dist', () => {
  assert.equal(PLATFORM_NAME, 'HuntianOS');
  assert.equal(
    brandIndexHtml('<!doctype html><head><title>DeepSeek Harness</title></head>'),
    '<!doctype html><head><title>HuntianOS</title><link rel="icon" type="image/svg+xml" href="/website/brand/huntian-icon.svg"></head>',
  );
});

test('brand host adds the packaged favicon once and leaves an existing icon link alone', () => {
  const html = '<head><title>Old</title><link rel="icon" href="/existing.svg"></head>';
  assert.equal(brandIndexHtml(html), '<head><title>HuntianOS</title><link rel="icon" href="/existing.svg"></head>');
  const once = brandIndexHtml('<head><title>Old</title></head>');
  assert.equal((once.match(/rel="icon"/g) ?? []).length, 1);
});

test('brand host registers one public index transform', () => {
  const transforms = [];
  const disposers = [];
  const ctx = {
    webServer: {
      tapIndex(transform) {
        transforms.push(transform);
        const dispose = () => {};
        disposers.push(dispose);
        return dispose;
      },
    },
    effect(callback, label) {
      assert.equal(label, 'metaontoos.brand.index');
      const dispose = callback();
      assert.equal(typeof dispose, 'function');
    },
  };
  registerBrandHost(ctx);
  assert.equal(transforms.length, 1);
  assert.equal(transforms[0]('<head><title>Old</title></head>'), '<head><title>HuntianOS</title><link rel="icon" type="image/svg+xml" href="/website/brand/huntian-icon.svg"></head>');
});

test('brand read handler forwards the private read with no-store and fails closed', async () => {
  const brand = {platformName: '验收品牌', headline: '新的起点', badge: '', iconSvg: '', wordmarkSvg: ''};
  let requested;
  const handler = createBrandReadHandler({
    config: {origin: 'http://backend.test', token: 'fixture-private-token'},
    authorize: () => undefined,
    fetchImpl: async (url, options) => {
      requested = {url, options};
      return new Response(JSON.stringify({version: 2, brand}), {status: 200, headers: {'content-type': 'application/json'}});
    },
  });
  const reply = () => {
    const result = {status: 0, headers: {}, body: undefined};
    return {result, response: {writeHead(status, headers) { result.status = status; result.headers = headers; }, end(body) { result.body = body; }}};
  };
  const success = reply();
  await handler({method: 'GET', url: '/metaontoos-platform/brand', headers: {}}, success.response);
  assert.equal(success.result.status, 200);
  assert.equal(requested.url, 'http://backend.test/api/internal/dsh/brand');
  assert.equal(requested.options.headers.Authorization, 'Bearer fixture-private-token');
  assert.deepEqual(JSON.parse(success.result.body), {version: 2, brand});
  assert.equal(success.result.headers['Cache-Control'], 'no-store');

  const method = reply();
  await handler({method: 'POST', url: '/metaontoos-platform/brand', headers: {}}, method.response);
  assert.equal(method.result.status, 405);

  const unavailable = createBrandReadHandler({
    config: {origin: 'http://backend.test', token: 'fixture-private-token'},
    authorize: () => undefined,
    fetchImpl: async () => { throw new Error('fixture offline'); },
  });
  const failure = reply();
  await unavailable({method: 'GET', url: '/metaontoos-platform/brand', headers: {}}, failure.response);
  assert.equal(failure.result.status, 503);
});
