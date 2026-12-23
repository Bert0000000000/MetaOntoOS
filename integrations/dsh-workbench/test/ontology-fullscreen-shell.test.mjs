import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const client = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/framework/ontology-fullscreen.css', import.meta.url), 'utf8');
const rule = selector => new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 's').exec(css)?.[1] ?? '';

test('formal ontology center fills the host main panel to its bottom behind the floating composer', () => {
  const page = rule('.ontology-center-page');
  assert.match(page, /position:\s*relative\s*!important/);
  assert.match(page, /inset:\s*auto\s*!important/);
  assert.match(page, /z-index:\s*auto\s*!important/);
  assert.match(page, /flex:\s*1 1 auto\s*!important/);
  assert.match(page, /width:\s*auto\s*!important/);
  assert.match(page, /height:\s*100%\s*!important/);
  assert.match(page, /min-width:\s*0\s*!important/);
  assert.match(page, /padding:\s*0\s*!important/);
  assert.doesNotMatch(page, /--metaontoos-composer-clearance/);
  assert.doesNotMatch(page, /position:\s*fixed|inset:\s*0|100vw|100vh|100dvh|z-index:\s*9000/);
  const section = rule('.ontology-center-page > section:not([hidden])');
  assert.match(section, /flex:\s*1 1 auto\s*!important/);
  assert.match(section, /overflow:\s*hidden\s*!important/);
  const studio = rule('.ontology-center-page .ols');
  assert.match(studio, /width:\s*100%\s*!important/);
  assert.match(studio, /height:\s*100%\s*!important/);
});

test('the ontology override does not suppress the shared scroll spacer', () => {
  assert.doesNotMatch(css, /::after\s*\{[^}]*content:\s*none/s);
});

test('host bundles the fullscreen override after the base workbench styles', () => {
  assert.match(client, /import ontologyFullscreenStyles from '\.\/framework\/ontology-fullscreen\.css';/);
  const kernel = client.indexOf('kernelStudioStyles +');
  const fullscreen = client.indexOf('ontologyFullscreenStyles +');
  const schema = client.indexOf('schemaGraphStyles +');
  assert.ok(kernel >= 0 && fullscreen > kernel && schema > fullscreen, 'fullscreen override must follow lifecycle/kernel styles');
});
