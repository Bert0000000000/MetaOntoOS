import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, request } from 'node:http';

const implementation = await import('../src/static.mjs').catch(() => ({}));

test('prototype files require admission and cannot escape their configured root', async () => {
  assert.equal(typeof implementation.createStaticHandler, 'function', 'authenticated prototype handler is missing');
  const folder = await mkdtemp(join(tmpdir(), 'metaontoos-dsh-'));
  const root = join(folder, 'prototypes');
  await mkdir(root);
  await writeFile(join(root, 'index.html'), '<h1>Prototype</h1>');
  await writeFile(join(folder, 'private.txt'), 'outside-root');
  await writeFile(join(folder, 'private.html'), 'outside-root-html');
  const handler = implementation.createStaticHandler({ root, authorize: req => req.headers.cookie === 'allowed' ? undefined : 401 });
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const call = (path, { cookie = 'allowed', method = 'GET' } = {}) => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.address().port, path, method, headers: { cookie } }, res => {
      let body = ''; res.on('data', data => body += data); res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    }); req.on('error', reject); req.end();
  });
  try {
    assert.equal((await call('/metaontoos/index.html', { cookie: '' })).status, 401);
    assert.equal((await call('/metaontoos/index.html')).body, '<h1>Prototype</h1>');
    assert.equal((await call('/metaontoos/index.html', { method: 'HEAD' })).body, '');
    assert.equal((await call('/metaontoos/index.html', { method: 'POST' })).status, 405);
    for (const path of ['/metaontoos/../private.txt', '/metaontoos/%2e%2e/private.txt', '/metaontoos/%2e%2e%5cprivate.txt', '/metaontoos/%00.html', '/metaontoos/%ZZ']) {
      const result = await call(path); assert.equal(result.status, 400, path); assert.ok(!result.body.includes('outside-root'));
    }
    assert.equal((await call('/metaontoos/missing.js')).status, 404);
    const admitted = await call('/metaontoos/index.html');
    assert.equal(admitted.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(admitted.headers['cache-control'], 'no-store');
    // Directory junctions require no elevated Windows symlink privilege.
    await symlink(folder, join(root, 'linked'), 'junction');
    const linked = await call('/metaontoos/linked/private.html');
    assert.equal(linked.status, 403);
    assert.ok(!linked.body.includes('outside-root-html'));
    try {
      await symlink(join(folder, 'private.txt'), join(root, 'escape.html'));
      assert.equal((await call('/metaontoos/escape.html')).status, 403);
    } catch (error) { if (error.code !== 'EPERM') throw error; }
  } finally {
    await new Promise(resolve => server.close(resolve)); await rm(folder, { recursive: true, force: true });
  }
});
