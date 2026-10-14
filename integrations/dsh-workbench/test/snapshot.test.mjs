import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, symlink, rename } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createStaticHandler } from '../src/static.mjs';

const implementation = await import('../src/snapshot.mjs').catch(() => ({}));
const fixtures = fileURLToPath(new URL('../.local/snapshot-tests/', import.meta.url));

test('published prototype snapshots preserve earlier bytes and include traceable hashes without credentials or dependencies', async () => {
  assert.equal(typeof implementation.capturePrototypeSnapshot, 'function', 'immutable prototype capture is missing');
  const folder = join(fixtures, randomUUID()); const sourceRoot = join(folder, 'source'); const localRoot = join(folder, 'local');
  await mkdir(join(sourceRoot, 'assets'), { recursive: true });
  await mkdir(join(sourceRoot, 'tests'), { recursive: true });
  await mkdir(join(sourceRoot, 'verification'), { recursive: true });
  await mkdir(join(sourceRoot, 'node_modules'), { recursive: true });
  await writeFile(join(sourceRoot, 'index.html'), 'first page');
  await writeFile(join(sourceRoot, 'assets/module-catalog.js'), 'catalog');
  await writeFile(join(sourceRoot, 'tests/check.mjs'), 'test fixture');
  await writeFile(join(sourceRoot, 'verification/history.json'), '{}');
  await writeFile(join(sourceRoot, '.env'), 'fake credential fixture');
  await writeFile(join(sourceRoot, 'browser-state.json'), 'fake browser credential fixture');
  await writeFile(join(sourceRoot, 'node_modules/unnecessary.txt'), 'dependency');
  const first = await implementation.capturePrototypeSnapshot({ sourceRoot, localRoot });
  const server = createServer(createStaticHandler({ root: first.root, authorize: () => undefined, expectedHashes: new Map(first.manifest.files.map(file => [file.path, file.sha256])) }));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${server.address().port}/metaontoos/index.html`;
  try {
    assert.equal(await (await fetch(address)).text(), 'first page');
    await writeFile(join(sourceRoot, 'index.html'), 'source changed while host is running');
    assert.equal(await (await fetch(address)).text(), 'first page');
    await writeFile(join(first.root, 'index.html'), 'corrupted first snapshot');
    assert.equal((await fetch(address)).status, 409, 'Host must refuse bytes differing from the approved manifest');
    await writeFile(join(first.root, 'index.html'), 'first page');
  } finally { await new Promise(done => server.close(done)); }
  const manifest = JSON.parse(await readFile(first.manifestPath, 'utf8'));
  assert.match(first.digest, /^[a-f0-9]{64}$/);
  assert.equal(manifest.digest, first.digest);
  assert.equal(manifest.sourceRoot, resolve(sourceRoot));
  assert.ok(!Number.isNaN(Date.parse(manifest.capturedAt)));
  assert.deepEqual(manifest.files.map(file => file.path), ['assets/module-catalog.js', 'index.html', 'tests/check.mjs', 'verification/history.json']);
  assert.equal(manifest.files.find(file => file.path === 'index.html').sha256, createHash('sha256').update('first page').digest('hex'));
  assert.equal((await implementation.verifyActiveSnapshot({ localRoot })).root, first.root);
  await writeFile(join(sourceRoot, 'index.html'), 'second page');
  assert.equal(await readFile(join(first.root, 'index.html'), 'utf8'), 'first page');
  const second = await implementation.capturePrototypeSnapshot({ sourceRoot, localRoot });
  assert.notEqual(second.digest, first.digest);
  assert.equal(await readFile(join(first.root, 'index.html'), 'utf8'), 'first page');
  assert.equal(await readFile(join(second.root, 'index.html'), 'utf8'), 'second page');
  await writeFile(join(second.root, 'index.html'), 'tampered snapshot');
  await assert.rejects(implementation.verifyActiveSnapshot({ localRoot }), /integrity|hash|digest/i);
});

test('capture refuses directory junctions instead of copying files outside the prototype source root', async () => {
  assert.equal(typeof implementation.capturePrototypeSnapshot, 'function', 'immutable prototype capture is missing');
  const folder = join(fixtures, randomUUID()); const sourceRoot = join(folder, 'source'); const localRoot = join(folder, 'local');
  await mkdir(sourceRoot, { recursive: true });
  await mkdir(join(folder, 'outside'), { recursive: true });
  await writeFile(join(folder, 'outside/private.html'), 'do not copy');
  await symlink(join(folder, 'outside'), join(sourceRoot, 'junction'), 'junction');
  await assert.rejects(implementation.capturePrototypeSnapshot({ sourceRoot, localRoot }), /link|junction/i);
});

test('a source changing during capture fails explicitly and preserves the previous active snapshot', async () => {
  const folder = join(fixtures, randomUUID()); const sourceRoot = join(folder, 'source'); const localRoot = join(folder, 'local');
  await mkdir(join(sourceRoot, 'assets'), { recursive: true });
  for (let file = 0; file < 12; file++) await writeFile(join(sourceRoot, `assets/${file}.txt`), Buffer.alloc(65536, file));
  await writeFile(join(sourceRoot, 'index.html'), 'original stable page');
  const first = await implementation.capturePrototypeSnapshot({ sourceRoot, localRoot });
  let keepWriting = true; let version = 0; let writerError;
  const writer = (async () => {
    while (keepWriting) {
      const temporary = join(folder, `changing-${version}.html`);
      await writeFile(temporary, `changing page ${version++}`);
      for (let retry = 0; ; retry++) {
        try { await rename(temporary, join(sourceRoot, 'index.html')); break; }
        catch (error) {
          // Windows may briefly deny replacement while the capture reads the target.
          if (process.platform !== 'win32' || error.code !== 'EPERM' || retry >= 49) throw error;
          await delay(1);
        }
      }
    }
  })().catch(error => { writerError = error; });
  try { await assert.rejects(implementation.capturePrototypeSnapshot({ sourceRoot, localRoot, maxAttempts: 1 }), /did not stay consistent/); }
  finally { keepWriting = false; await writer; }
  assert.ifError(writerError);
  assert.equal((await implementation.verifyActiveSnapshot({ localRoot })).digest, first.digest);
  assert.equal(await readFile(join(first.root, 'index.html'), 'utf8'), 'original stable page');
});
