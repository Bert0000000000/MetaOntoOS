import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {inject} from '../src/host.mjs';

let runtime;
try {
  const require = createRequire(new URL('../.local/package.json', import.meta.url));
  const cordis = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')).href);
  const persistence = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-session-persistence-jsonl')).href);
  runtime = {Context: cordis.Context, JsonlSessionPersistence: persistence.default ?? persistence};
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

test('production host scope can read back a durable recognition session through public persistence', {skip: !runtime}, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'recognition-host-runtime-'));
  const root = new runtime.Context();
  t.after(async () => {
    await root.fiber.dispose();
    await rm(directory, {recursive: true, force: true});
  });
  await root.plugin(runtime.JsonlSessionPersistence, {root: directory});
  // Only unrelated host services are placeholders; scope resolution and durable storage are real.
  await root.plugin({apply(ctx) {
    for (const name of inject) if (name !== 'sessionPersistence') ctx.provide(name, {});
  }});
  const writer = await root.sessionPersistence.create({
    version: 4, id: 'ontology-recognition-host-regression', createdAt: 0, isSeeded: false,
  });
  await writer.flush();
  await writer.close();

  let scope;
  const fiber = await root.plugin({inject, apply(ctx) { scope = ctx; }});
  assert.equal(fiber.state, 2);
  // The inference availability check succeeds even when property access lacks a declaration.
  assert.ok(scope.get('sessionPersistence'));
  const reader = await scope.sessionPersistence.open('ontology-recognition-host-regression', 'read');
  try {
    assert.deepEqual((await reader.read(0, 1000)).events, []);
  } finally {
    await reader.close();
  }
});
