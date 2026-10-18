import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {verifyPersonalClientResources} from '../scripts/personal-client-proof.mjs';

async function fixture(t, {assetStatus = 200, assetType = 'text/javascript'} = {}) {
  const server = createServer((req, res) => {
    if (req.headers.host !== 'personal.example.test' || req.headers.cookie !== 'fixture_cookie=synthetic') {
      res.writeHead(403); res.end(); return;
    }
    if (req.url === '/') {
      res.writeHead(200, {'Content-Type': 'text/html'});
      res.end(`<html><head><script>window.__DSH_BOOT__={};</script>
        <script type="module" src="/assets/client.js"></script>
        <link rel="modulepreload" href="/assets/vendor.js">
        <link rel="preload" as="script" href="/plugins/client.js?rev=fixture&amp;batch=one">
        <script src="https://other.example.test/external.js"></script>
      </head></html>`);
      return;
    }
    if (['/assets/client.js', '/assets/vendor.js', '/plugins/client.js?rev=fixture&batch=one'].includes(req.url)) {
      res.writeHead(assetStatus, {'Content-Type': assetType});
      res.end(assetType === 'text/html' ? '<html>fallback</html>' : 'window.fixture=true;');
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return {origin: `http://127.0.0.1:${server.address().port}`, authority: 'personal.example.test', cookie: 'fixture_cookie=synthetic'};
}

test('personal image client proof fetches authenticated native HTML and local bootstrap/application resources without forwarding credentials externally', async t => {
  const instance = await fixture(t);
  const result = await verifyPersonalClientResources(instance);
  assert.deepEqual(result.resources.map(resource => resource.path), ['/assets/client.js', '/assets/vendor.js', '/plugins/client.js?rev=fixture&batch=one']);
  assert.ok(result.resources.every(resource => resource.status === 200 && resource.bytes > 0));
  assert.equal(result.externalResourceCount, 1);
  assert.equal(JSON.stringify(result).includes('fixture_cookie'), false);
});

test('personal image client proof rejects unauthenticated native HTML', async t => {
  const instance = await fixture(t);
  await assert.rejects(verifyPersonalClientResources({...instance, cookie: 'refused'}), /native HTML HTTP status/);
});

test('personal image client proof rejects a missing application resource', async t => {
  const instance = await fixture(t, {assetStatus: 404});
  await assert.rejects(verifyPersonalClientResources(instance), /client resource HTTP status/);
});

test('personal image client proof rejects an HTML fallback returned for JavaScript', async t => {
  const instance = await fixture(t, {assetType: 'text/html'});
  await assert.rejects(verifyPersonalClientResources(instance), /JavaScript content type/);
});
