import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/framework/ontology-fullscreen.css', import.meta.url), 'utf8');
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const selectors = [...withoutComments.matchAll(/([^{}]+)\{[^{}]*\}/g)].map(match => match[1].trim());

test('the ontology workspace is embedded in the shell column instead of becoming a viewport overlay', () => {
  assert.doesNotMatch(withoutComments, /position:\s*fixed/i, 'a fixed layer escapes the main panel and can cover DSH navigation');
  assert.doesNotMatch(withoutComments, /inset:\s*0(?:\s|;|!)/i, 'inset:0 would cover the whole DSH frame');
  assert.doesNotMatch(withoutComments, /\b100(?:vw|vh|dvh|svh|lvh)\b/i, 'viewport-sized layers ignore the host sidebar width');
  assert.doesNotMatch(withoutComments, /z-index:\s*(?:[1-9]\d{2,}|9\d{3})/i, 'the workspace must not paint above shell navigation or overlays');
  assert.match(withoutComments, /\.ontology-center-page\s*\{[^}]*position:\s*relative\s*!important/s);
  assert.match(withoutComments, /\.ontology-center-page\s*\{[^}]*flex:\s*1 1 auto\s*!important/s);
  assert.match(withoutComments, /\.ontology-center-page\s*\{[^}]*min-width:\s*0\s*!important/s);
});

test('host sidebar and composer remain visible while the ontology workspace fills its own column', () => {
  assert.ok(selectors.length >= 3);
  for (const selector of selectors) {
    assert.match(selector, /^\.ontology-center-page(?:\s|$|>|\.)/, `unexpected host-wide override selector: ${selector}`);
  }
  const hiddenSelectors = [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(match => /display:\s*none|visibility:\s*hidden/i.test(match[2]))
    .map(match => match[1].trim());
  assert.deepEqual(hiddenSelectors, [], 'neither host navigation nor the workspace scroll spacer may be hidden');
  assert.match(withoutComments, /\.ontology-center-page\s*\{[^}]*padding:\s*0\s*!important/s);
  assert.doesNotMatch(withoutComments, /\.ontology-center-page\s*\{[^}]*--metaontoos-composer-clearance/s, 'the page root must fill behind the floating composer');
});
