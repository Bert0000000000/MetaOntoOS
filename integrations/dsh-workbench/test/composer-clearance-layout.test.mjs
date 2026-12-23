import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const fullscreen = stripComments(read('src/framework/ontology-fullscreen.css'));
const homeGraph = stripComments(read('src/framework/ontology-graph/ontology-graph.css'));
const website = stripComments(read('src/framework/website-panel.css'));
const client = read('src/client.mjs');
const kernelWorkspace = stripComments(read('../../frontend/packages/workbench/src/features/ontology/kernel/model-workspace.css'));
const dock = read('src/conversation-dock.mjs');

test('floating composer clearance never shrinks MetaOntoOS page roots', () => {
  for (const [name, css] of [['ontology override', fullscreen], ['home graph', homeGraph], ['website panel', website], ['ontology kernel', kernelWorkspace]]) {
    assert.doesNotMatch(css, /--metaontoos-composer-clearance/, `${name} must not reserve composer clearance on its page root`);
  }
  assert.doesNotMatch(client, /\[data-metaontoos-main[^\]]*\][^{]*\{[^}]*padding-bottom\s*:\s*var\(--metaontoos-composer-clearance/, 'built-in center roots must fill the full host column');
  assert.match(fullscreen, /\.ontology-center-page\s*\{[^}]*padding:\s*0\s*!important/s);
});

test('scrollable canvases retain bottom clearance so their last item stays reachable', () => {
  assert.match(dock, /\.moo-home__content::after,\[data-metaontoos-composer-scroll\]::after\{[^}]*height:var\(--metaontoos-composer-clearance,0px\)/);
  assert.match(dock, /\.moo-home,\[data-metaontoos-composer-scroll\]\{scroll-padding-bottom:var\(--metaontoos-composer-clearance,0px\)\}/);
});
