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

test('rc.4 compact dock hit-testing is limited to the official card and interactive footer controls', () => {
  assert.ok(dock.includes('.metaontoos-chat-dock[data-presentation="compact"] [data-composer-seat]{--dsh-composer-text-max-height:64px;background:transparent;pointer-events:none}'));
  assert.ok(dock.includes('.metaontoos-chat-dock[data-presentation="compact"] [data-composer-card]{pointer-events:auto}'));
  assert.ok(dock.includes('.metaontoos-chat-dock[data-presentation="compact"] [data-composer-dock]{pointer-events:none}'));
  assert.ok(dock.includes('[data-composer-dock] :is(a,button,input,select,textarea,[role="button"],[tabindex]:not([tabindex="-1"])){pointer-events:auto}'));
});

test('compact dock clears bottom-pinned graph controls by the measured card edge', () => {
  assert.match(dock, /const COMPACT_BOTTOM_INSET = 80;/);
  assert.match(dock, /bottom - COMPACT_BOTTOM_INSET - cardEdge/);
  assert.match(dock, /cardBox\.bottom - seatBox\.top/);
  assert.match(dock, /--metaontoos-composer-clearance:\$\{inset\}px;--metaontoos-panel-clearance:\$\{inset\}px/);
});

test('graph stage publishes composer bounds and compact detail scrolls above the card', () => {
  const graphHome = read('src/framework/ontology-graph/OntologyGraphHome.tsx');
  const canvas = read('src/composer-canvas.mjs');
  assert.match(graphHome, /className="moo-graph__stage"\s+data-metaontoos-composer-bounds=""/);
  assert.match(canvas, /main\.querySelector\('\[data-metaontoos-composer-bounds\]'\)/);
  assert.match(homeGraph, /\.moo-graph__detail-body\s*\{[^}]*padding-bottom:\s*max\(16px, var\(--metaontoos-panel-clearance, 0px\)\)/s);
  assert.match(homeGraph, /\.moo-graph__detail-body\s*\{[^}]*scroll-padding-bottom:\s*max\(16px, var\(--metaontoos-panel-clearance, 0px\)\)/s);
});
