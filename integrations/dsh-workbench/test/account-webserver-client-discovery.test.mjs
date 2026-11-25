import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as patch from '../src/account-webserver-patch.mjs';

const sourceEntry = new URL('../src/account-webserver.mjs', import.meta.url).href;
const isolatedEntry = new URL('../host/account-webserver/index.mjs', import.meta.url).href;

test('shared adapter entry is a separate host package and leaves generic patch URL semantics intact', () => {
  assert.equal(patch.accountWebserverEntry, isolatedEntry);
  const fixtureEntry = 'file:///D:/Fixture/adapter.mjs';
  assert.equal(patch.accountWebserverPatch(fixtureEntry).includes(JSON.stringify(fixtureEntry)), true);
});

test('host-only entry re-exports the original guarded class without creating a service', async () => {
  assert.equal(patch.accountWebserverEntry, isolatedEntry);
  const [wrapper, source] = await Promise.all([import(patch.accountWebserverEntry), import(sourceEntry)]);
  assert.equal(wrapper.default, source.default);
  assert.equal(wrapper.default.prototype.accountGuarded, true);
});

let ClientModuleRegistry, Context;
try {
  const runtimeRequire = createRequire(new URL('../.local/package.json', import.meta.url));
  ({ ClientModuleRegistry } = await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-client-modules')).href));
  ({ Context } = await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/cordis')).href));
} catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

async function clientFixture(t, name) {
  const root = await mkdtemp(join(tmpdir(), 'metaontoos-client-discovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ name, type: 'module', exports: { './client': './client.js' }, dsh: { client: { platform: 'web', inject: [] } } }));
  await writeFile(join(root, 'client.js'), '/* client graph fixture, never executed */');
  await writeFile(join(root, 'src/host.mjs'), 'export function apply() {}');
  return { root, entry: pathToFileURL(join(root, 'src/host.mjs')).href };
}

async function scan(t, entries, baseUrl, internal) {
  const ctx = new Context(); t.after(() => ctx.fiber.dispose());
  // Keep host plugins uninstantiated: only the official public discovery service scans
  // these active Loader source facts and real manifests/client snapshots.
  // 0.2.3 SyncedConfigPublisher dereferences entry.fiber.ctx.fiber; state 0 keeps the host uninstantiated.
  const rows = entries.map((name, index) => ({ options: { id: `fixture-${index}`, name }, fiber: { ctx: { fiber: { state: 0 } } }, disabled: false, parent: { tree: { ctx: { baseUrl } } } }));
  ctx.provide('loader', { entries: () => rows.values(), internal });
  await ctx.plugin(ClientModuleRegistry);
  return ctx.get('clientModules').graph().entries.map(entry => entry.id);
}

test('official discovery demonstrates that a host submodule inherits its ancestor client declaration', { skip: !Context || !ClientModuleRegistry }, async t => {
  const legacy = await clientFixture(t, '@metaontoos/dsh-workbench');
  assert.deepEqual(await scan(t, [legacy.entry], pathToFileURL(join(legacy.root, 'cordis.yml')).href), ['@metaontoos/dsh-workbench']);
});

test('official discovery loads only the staged platform frontend when the adapter has its own host-only package', { skip: !Context || !ClientModuleRegistry }, async t => {
  const staged = await clientFixture(t, '@metaontoos/platform-frontend');
  const ids = await scan(t, [patch.accountWebserverEntry ?? sourceEntry, staged.entry], pathToFileURL(join(staged.root, 'cordis.yml')).href);
  assert.deepEqual(ids, ['@metaontoos/platform-frontend']);
});

test('official discovery through the runtime resolver also omits the host-only adapter from the browser graph', { skip: !Context || !ClientModuleRegistry }, async t => {
  const staged = await clientFixture(t, '@metaontoos/platform-frontend');
  const internal = { version: 'v2', resolveSync: (baseUrl, request) => ({ url: new URL(request.specifier, baseUrl).href }) };
  const ids = await scan(t, [patch.accountWebserverEntry ?? sourceEntry, staged.entry], pathToFileURL(join(staged.root, 'cordis.yml')).href, internal);
  assert.deepEqual(ids, ['@metaontoos/platform-frontend']);
});
