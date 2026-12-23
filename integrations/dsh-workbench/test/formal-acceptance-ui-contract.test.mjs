import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const platform = readFileSync(new URL('../scripts/test-platform-browser.mjs', import.meta.url), 'utf8');
const website = readFileSync(new URL('../../../frontend/tests/website-browser.mjs', import.meta.url), 'utf8');

test('platform and website acceptance wait for the formal graph home, not the retired Orbit iframe', () => {
  assert.doesNotMatch(platform, /platform-home-orbit/, 'platform acceptance must not require the retired OrbitHome iframe');
  assert.match(platform, /getByTestId\('ontology-graph-home'\)\.waitFor\(\)/, 'platform acceptance must wait for the formal graph home');
  for (const state of ['ontology-graph-viewport', 'ontology-graph-empty', 'ontology-graph-error']) {
    assert.ok(platform.includes(`[data-testid="${state}"]`), `platform acceptance must wait for the settled ${state} state`);
  }
  assert.match(platform, /if \(id === 'ONTO'\) \{ await page\.locator\('\[data-ols="new-ontology"\]'\)\.waitFor\(\); \}/, 'the ontology center must be checked through its canonical create action');
});

test('website acceptance opens the ontology center through its current lifecycle action', () => {
  assert.doesNotMatch(website, /新建 \/ 编辑本体/, 'website acceptance must not depend on the retired model landing button');
  assert.match(website, /await page\.locator\('\[data-ols="new-ontology"\]'\)\.waitFor\(\);/, 'website acceptance must wait for the ontology lifecycle overview action');
  assert.match(website, /getByTestId\('ontology-graph-home'\)\.waitFor\(\)/, 'website acceptance must still reach the formal graph home first');
});
