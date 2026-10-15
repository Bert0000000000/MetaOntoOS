import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../src/host.mjs';

test('account host refuses an unguarded official webserver before registering any platform routes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'metaontoos-required-gate-'));
  const previousConfig = process.env.METAONTOOS_ONTOLOGY_CONFIG;
  const previousPlatform = process.env.METAONTOOS_PLATFORM_INSTANCE;
  const previousDirectory = process.env.METAONTOOS_PLATFORM_DIR;
  const file = join(root, 'fixture.json');
  process.env.METAONTOOS_ONTOLOGY_CONFIG = file; process.env.METAONTOOS_PLATFORM_INSTANCE = 'true'; process.env.METAONTOOS_PLATFORM_DIR = root;
  t.after(async () => {
    if (previousConfig === undefined) delete process.env.METAONTOOS_ONTOLOGY_CONFIG; else process.env.METAONTOOS_ONTOLOGY_CONFIG = previousConfig;
    if (previousPlatform === undefined) delete process.env.METAONTOOS_PLATFORM_INSTANCE; else process.env.METAONTOOS_PLATFORM_INSTANCE = previousPlatform;
    if (previousDirectory === undefined) delete process.env.METAONTOOS_PLATFORM_DIR; else process.env.METAONTOOS_PLATFORM_DIR = previousDirectory;
    await rm(root, { recursive: true, force: true });
  });
  await writeFile(file, JSON.stringify({ port: 3104, apiToken: 'fixture-private-transport-that-is-long-enough', workspaceId: 'fixture', operatorId: 'fixture', auth: {} }));
  const routes = [];
  const ctx = { webServer: { port: 3103, register: route => { routes.push(route); return () => {}; } }, connection: { requestRejection: () => undefined, authenticatedUrl: () => 'unused' }, effect: create => create() };
  await assert.rejects(apply(ctx), /account.*guard|account.*webserver/i);
  assert.equal(routes.length, 0);
});
