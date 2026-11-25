import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

// RED may select the original alpha.2 graph without installing into or editing it.
const dependencyRoot = process.env.DSH_SETTINGS_TEST_DEPENDENCY_ROOT
  ?? fileURLToPath(new URL('../.local', import.meta.url));
const require = createRequire(pathToFileURL(resolve(dependencyRoot, 'package.json')));
const load = name => import(pathToFileURL(require.resolve(name)).href);
const [cordis, boot, {build}, {SettingsController}] = await Promise.all([
  load('@deepseek-ai/cordis'), load('@deepseek-ai/dsh-app-boot'),
  load('esbuild'), load('@deepseek-ai/dsh-api-settings-controller'),
]);
const {Context} = cordis;
// The store is browser code; its upstream Node entry leaves its browser build
// dependencies external. Bundle the real entry using this worktree's dev tools.
const bundledStore = await build({entryPoints: [require.resolve('@deepseek-ai/dsh-client-store')],
  bundle: true, write: false, platform: 'browser', format: 'cjs',
  nodePaths: [fileURLToPath(new URL('../node_modules', import.meta.url))]});
const storeModule = {exports: {}};
new Function('module', 'exports', bundledStore.outputFiles[0].text)(storeModule, storeModule.exports);
const store = storeModule.exports;
let clientPlugin;
// Execute the shipped browser factory in this realm, so plain JSON values retain
// their ordinary prototype when they reach Cordis and the real Settings service.
new Function('window', await readFile(require.resolve('@deepseek-ai/dsh-client-ui-settings/client'), 'utf8'))({
  __ModuleLoader__: {load({factory}) {
    clientPlugin = factory(name => {
      if (name === '@deepseek-ai/cordis') return cordis;
      if (name === '@deepseek-ai/dsh-client-store') return store;
      throw new Error(`Unexpected settings browser dependency: ${name}`);
    });
  }},
});

async function settingsFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'authenticated-dsh-settings-'));
  const profile = join(directory, 'profiles', 'web');
  const bundle = join(profile, 'node_modules', 'fixture-settings');
  const clients = new Set();
  t.after(async () => {
    for (const client of clients) await client.close();
    await rm(directory, {recursive: true, force: true});
  });
  await mkdir(bundle, {recursive: true});
  await writeFile(join(profile, 'package.json'), JSON.stringify({name: 'settings-acceptance', private: true, dsh: {profile: {bundles: ['fixture-settings']}}}));
  await writeFile(join(bundle, 'package.json'), JSON.stringify({name: 'fixture-settings', version: '1.0.0', dsh: {bundle: {patch: './base.yml'}}}));
  const module = name => pathToFileURL(require.resolve('@deepseek-ai/' + name)).href;
  await writeFile(join(bundle, 'secret.mjs'), `import z from ${JSON.stringify(module('schemastery'))};
export const Config=z.object({token:z.string().role('secret').volatile()});
export function apply(){}\n`);
  await writeFile(join(bundle, 'base.yml'), JSON.stringify([{insert: [
    {id: 'config-editor', name: module('dsh-config-editor')},
    {id: 'settings', name: module('dsh-settings')},
    {id: 'ui-settings', name: module('dsh-client-ui-settings')},
    {id: 'fixture-secret', name: pathToFileURL(join(bundle, 'secret.mjs')).href, config: {token: 'fixture-only-not-a-credential'}},
  ]}]));
  const patchPath = join(profile, 'cordis.patch.yml'), configPath = join(profile, 'cordis.yml');
  await writeFile(patchPath, '[]\n');
  await writeFile(configPath, '[]\n');
  const hostFact = Object.freeze({isLoopback: false});

  async function openClient({readOnly = false} = {}) {
    const profileContext = {name: 'web', dir: profile, patchPath, home: directory, installAnchor: require.resolve('@deepseek-ai/dsh/package.json'), overlayPaths: []};
    const host = await boot.boot('authenticated-settings-test', configPath,
      boot.readProfilePatches('dsh', profileContext), ctx => ctx.provide('profileContext', profileContext));
    // Only the Remote wire is controlled. Its endpoint runs the official
    // controller over the real Settings/ConfigEditor and a disposable profile.
    const controller = Object.create(SettingsController.prototype);
    controller.provider = () => host.settings;
    const wire = async operation => {
      try { return {ok: true, value: JSON.parse(JSON.stringify(await operation()))}; }
      catch (error) { return {ok: false, error: {code: error.code, message: error.message}}; }
    };
    const remote = {
      $host: hostFact,
      $on: () => () => {},
      settings: {
        describe: () => wire(() => ({...controller.describe(), writable: !readOnly && host.settings.writable})),
        mutate: (ns, ops, revision) => wire(() => {
          if (readOnly) throw new Error('Host settings are read-only');
          return controller.mutate(ns, ops, revision);
        }),
      },
    };
    const client = new Context();
    await client.plugin({apply(ctx) {
      ctx.provide('remote', remote);
      ctx.provide('remote.settings', remote.settings);
    }});
    const fiber = await client.plugin(clientPlugin);
    assert.equal(fiber.state, 2, 'The real browser settings provider must activate');
    const opened = {forms: client.configForms, async close() {
      if (!clients.delete(opened)) return;
      await client.fiber.dispose();
      await host.fiber.dispose();
      assert.equal(remote.$host.isLoopback, false, 'The non-loopback Host fact must never change');
    }};
    clients.add(opened);
    assert.equal(remote.$host.isLoopback, false);
    return opened;
  }
  return {openClient, patchPath, hostFact};
}

// Reintroducing the loopback-only memory branch must fail this test before
// any set() call: a public browser must receive an authenticated Host mirror.
test('official non-loopback settings client persists accepted preferences across cold profile loads and refuses stale writes', async t => {
  const {openClient, patchPath, hostFact} = await settingsFixture(t);
  const client = await openClient();
  await client.forms.describe().ensure();
  assert.ok(client.forms.describe().getSnapshot().view, 'A non-loopback browser needs its authenticated Host settings view');
  const secret = client.forms.describe().getSnapshot().view.namespaces.find(row => row.ns === 'fixture-secret');
  assert.deepEqual(secret.value, {}, 'The Host must redact the synthetic secret');
  assert.deepEqual(secret.secrets, [{path: ['token'], set: true}]);
  const form = client.forms.get('ui-settings');
  assert.equal(form.getSnapshot().writable, true);
  assert.equal(form.getSnapshot().value.enabled, true);
  const oldRevision = form.getSnapshot().revision;
  assert.equal(await form.set('enabled', false), true);
  assert.equal(form.getSnapshot().value.enabled, false);
  const saved = await readFile(patchPath, 'utf8');
  assert.match(saved, /enabled: false/);
  assert.equal(await form.mutate([{op: 'set', path: ['enabled'], value: true}], oldRevision), false, 'A stale Host revision must remain refused');
  assert.equal(form.getSnapshot().value.enabled, false);
  assert.equal(await readFile(patchPath, 'utf8'), saved, 'A refused write must not touch the persisted document');
  await client.close();
  const reopened = await openClient();
  await reopened.forms.describe().ensure();
  assert.equal(reopened.forms.get('ui-settings').getSnapshot().value.enabled, false);
  const reopenedSecret = reopened.forms.describe().getSnapshot().view.namespaces.find(row => row.ns === 'fixture-secret');
  assert.deepEqual(reopenedSecret.value, {});
  assert.deepEqual(reopenedSecret.secrets, [{path: ['token'], set: true}], 'Editing a public preference must preserve the write-only value');
  assert.equal(hostFact.isLoopback, false);
});

test('official non-loopback settings client cannot promote a read-only Host view to a writable form', async t => {
  const {openClient, patchPath, hostFact} = await settingsFixture(t);
  const before = await readFile(patchPath, 'utf8');
  const client = await openClient({readOnly: true});
  await client.forms.describe().ensure();
  assert.ok(client.forms.describe().getSnapshot().view);
  const form = client.forms.get('ui-settings');
  assert.equal(form.getSnapshot().writable, false);
  assert.equal(await form.set('enabled', false), false);
  assert.equal(await readFile(patchPath, 'utf8'), before);
  assert.equal(hostFact.isLoopback, false);
});
