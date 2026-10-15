import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const impl = await import('../src/account-webserver-patch.mjs').catch(() => ({}));
const accountWebserverPatch = impl.accountWebserverPatch ?? (() => '');
const adapter = 'file:///D:/Fixture/Source%20Files/account-webserver.mjs';

test('patch accepts module file URLs and ends with a newline for later launcher layers', () => {
  const patch = accountWebserverPatch(adapter);
  assert.equal(typeof patch, 'string');
  assert.equal(patch.endsWith('\n'), true);
  assert.equal(accountWebserverPatch(new URL(adapter)), patch);
});

test('patch rejects non-file, ambiguous and credential-bearing module locators without echoing input', () => {
  for (const invalid of [null, {}, '', 'https://example.com/adapter.mjs', 'D:/fixture/adapter.mjs', 'file:///D:/fixture/adapter.mjs?private=fixture-secret', 'file:///D:/fixture/adapter.mjs#private']) {
    assert.throws(() => accountWebserverPatch(invalid), error => error instanceof TypeError && /file URL/i.test(error.message) && !error.message.includes('fixture-secret'));
  }
});

let composeEntries, yaml, entryListSchema, officialLayers;
try {
  const runtimeRequire = createRequire(new URL('../.local/package.json', import.meta.url));
  ({ composeEntries } = await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-app-boot')).href));
  ({ entryListSchema } = await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/cordis-plugin-include')).href));
  yaml = runtimeRequire('js-yaml');
  const layer = async name => {
    const packageDir = resolve(dirname(runtimeRequire.resolve(`@deepseek-ai/${name}`)), '..');
    return yaml.load(await readFile(resolve(packageDir, 'cordis.patch.yml'), 'utf8'), { schema: entryListSchema });
  };
  officialLayers = [await layer('dsh-base'), await layer('dsh-web-app')];
} catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('official composition treats the old id-plus-name replacement as a mismatched selector', { skip: !officialLayers }, () => {
  const warnings = [];
  const tree = composeEntries([...officialLayers, [{ id: 'webserver', name: adapter }]], message => warnings.push(message));
  const server = tree.find(row => row.id === 'webserver');
  assert.equal(server.name, '@deepseek-ai/dsh-host-webserver');
  assert.notEqual(server.disabled, true);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /name mismatch/i);
});

test('generated patch disables the original provider and inserts one guarded provider with the complete official config', { skip: !officialLayers }, () => {
  const official = composeEntries(officialLayers).find(row => row.id === 'webserver');
  const patch = yaml.load(accountWebserverPatch(adapter), { schema: entryListSchema }) ?? [];
  const warnings = [];
  const tree = composeEntries([...officialLayers, patch], message => warnings.push(message));
  assert.deepEqual(warnings, []);
  assert.equal(tree.find(row => row.id === 'webserver').disabled, true);
  const guarded = tree.filter(row => row.name === adapter && row.disabled !== true);
  assert.equal(guarded.length, 1);
  assert.equal(guarded[0].id, 'metaontoos-account-webserver');
  assert.deepEqual(guarded[0].inject, ['webStartup']);
  assert.deepEqual(guarded[0].config, official.config);
  assert.equal(tree.filter(row => row.name === '@deepseek-ai/dsh-host-webserver' && row.disabled !== true).length, 0);
});

test('generated YAML preserves an escaped adapter URL and composes safely with the following launcher patch', { skip: !officialLayers }, () => {
  const localAdapter = pathToFileURL(resolve(fileURLToPath(new URL('../', import.meta.url)), 'fixture #" directory', 'account-webserver.mjs'));
  const joined = accountWebserverPatch(localAdapter) + '- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n';
  const patch = yaml.load(joined, { schema: entryListSchema }) ?? [];
  const warnings = [];
  const tree = composeEntries([...officialLayers, patch], message => warnings.push(message));
  assert.deepEqual(warnings, []);
  assert.equal(tree.find(row => row.id === 'metaontoos-account-webserver')?.name, localAdapter.href);
  assert.deepEqual(tree.find(row => row.id === 'web-runtime').config, { openBrowser: false, printUrl: false });
});
