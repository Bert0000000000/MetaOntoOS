import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../scripts/test-shared-service-browser.mjs', import.meta.url), 'utf8');
const helper = source.match(/async function openSharedCenter\(current\)\{([\s\S]*?)\n\}/)?.[1] ?? '';

test('shared-service acceptance returns from a native DSH conversation through the platform home entry', () => {
  assert.match(source, /import\s*\{[^}]*\bopenCenter\b[^}]*\}\s*from\s*'\.\/browser-support\.mjs'/, 'acceptance must reuse the shared center navigation helper');
  assert.ok(helper, 'openSharedCenter helper must exist');
  assert.match(helper, /await openCenter\(current,'SHARED'\)/, 'the native sidebar has no shared center tab; navigate via the platform home entry first');
  assert.doesNotMatch(helper, /getByTestId\('metaontoos-center-SHARED'\)/, 'the platform header is not mounted inside a native DSH session');
  assert.match(source, /getByTestId\('shared-frontend'\)\.waitFor\(\)/, 'the shared frontend readiness assertion must stay in place');
});
