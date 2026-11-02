import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..'), repository = resolve(root, '../..');
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')); }
const origin = 'http://orbit-state.test';
const stateKey = 'metaontoos-platform-orbit-ui-v1', modelKey = 'metaontoos-ontology-workbench-v2';
const model = {
  schemaVersion: 2,
  working: {
    objects: Array.from({ length: 5 }, (_, index) => ({
      id: `root-${index}`, key: `root_${index}`, name: `根对象 ${index}`,
      parentId: '', description: '', lifecycle: [], properties: [],
    })),
    relations: [],
  },
};
const selected = { mode: '2d', selected: 'root-0', drawer: true, tab: 'properties', query: '根对象 0' };
const rawSource = { name: 'orbit-test-source', setup(builder) {
  builder.onResolve({ filter: /\?source$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -7)), namespace: 'orbit-source' }));
  builder.onLoad({ filter: /.*/, namespace: 'orbit-source' }, async args => ({ contents: `export default ${JSON.stringify(await readFile(args.path, 'utf8'))}`, loader: 'js' }));
} };
const bundle = await build({
  stdin: { contents: "import React from 'react'; import {createRoot} from 'react-dom/client'; import {OrbitHome} from './OrbitHome'; createRoot(document.getElementById('root')).render(React.createElement(OrbitHome,{onOpenCenter:()=>{}}));", resolveDir: resolve(root, 'src/framework'), loader: 'tsx', sourcefile: 'orbit-state-entry.tsx' },
  bundle: true, write: false, platform: 'browser', format: 'iife', alias: { react: resolve(repository, 'frontend/node_modules/react'), 'react-dom': resolve(repository, 'frontend/node_modules/react-dom') }, plugins: [rawSource],
  nodePaths: [resolve(repository, 'frontend/node_modules'), resolve(root, 'node_modules')],
});
const browser = await chromium.launch({ headless: true });
const checks = [], errors = [];
const reportRoot = resolve(process.env.ORBIT_STATE_REPORT_DIR || resolve(root, 'verification/orbit-state'));
await mkdir(reportRoot, { recursive: true });
const sources = ['docs/prototypes/orbit/index.html', 'docs/prototypes/orbit/orbit.css', 'docs/prototypes/orbit/orbit.js', 'docs/prototypes/orbit/orbit-effects.js', 'integrations/dsh-workbench/src/framework/OrbitHome.tsx', 'integrations/dsh-workbench/src/framework/use-ontology-orbit.ts', 'integrations/dsh-workbench/src/framework/ontology-orbit-model.ts', 'integrations/dsh-workbench/src/framework/dashboard.ts', 'integrations/dsh-workbench/scripts/test-orbit-state-browser.mjs'];
const fingerprints = async () => Object.fromEntries(await Promise.all(sources.map(async file => [file, createHash('sha256').update(await readFile(resolve(repository, file))).digest('hex')])));
const sourceBefore = await fingerprints();

async function fixture(ui) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(({ model, ui, stateKey, modelKey }) => {
    if (window !== window.top) return;
    localStorage.setItem(modelKey, JSON.stringify(model));
    if (ui) sessionStorage.setItem(stateKey, JSON.stringify(ui));
  }, { model, ui, stateKey, modelKey });
  await context.route(`${origin}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text });
    if (path.startsWith('/metaontoos/assets/')) {
      await new Promise(resolve => setTimeout(resolve, 350));
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(resolve(repository, 'docs/prototypes/assets', basename(path))) });
    }
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>html,body,#root,section,iframe{width:100%;height:100%;margin:0;border:0}</style></head><body><div id="root"></div><script src="/harness.js"></script></body></html>' });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.goto(origin);
  const frame = page.frameLocator('[data-testid="platform-home-orbit"]');
  const ready = () => frame.locator('#stat-objects').filter({ hasText: /^5$/ }).waitFor();
  const update = value => page.evaluate(({ value, modelKey }) => {
    localStorage.setItem(modelKey, typeof value === 'string' ? value : JSON.stringify(value));
    window.dispatchEvent(new StorageEvent('storage', { key: modelKey }));
  }, { value, modelKey });
  const saved = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), stateKey);
  return { context, page, frame, ready, update, saved };
}

async function check(name, action) {
  try { await action(); checks.push({ name, ok: true }); console.log(`PASS ${name}`); }
  catch (error) { checks.push({ name, ok: false, error: error.message }); console.error(`FAIL ${name}: ${error.message}`); }
}
try {
  await check('five independent roots remain individually clickable in 2D', async () => {
    const f = await fixture(null);
    try {
      await f.ready();
      await f.frame.locator('.ontology-node').first().waitFor({ state: 'visible' });
      const centers = await f.frame.locator('.ontology-node').evaluateAll(nodes => nodes.map(node => {
        const rect = node.querySelector('.node-orb').getBoundingClientRect(), x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        return { id: node.dataset.object, x, y, radius:rect.width/2, hit: document.elementFromPoint(x, y)?.closest('[data-object]')?.dataset.object };
      }));
      assert.equal(centers.length, 5);
      for (const node of centers) assert.equal(node.hit, node.id, `Covered node: ${JSON.stringify(node)}`);
      for (let i = 0; i < centers.length; i++) for (let j = i + 1; j < centers.length; j++)
        assert.ok(Math.hypot(centers[i].x - centers[j].x, centers[i].y - centers[j].y) > centers[i].radius+centers[j].radius+2, 'Visible root particles overlap');
      await f.page.screenshot({ path: resolve(reportRoot, 'five-roots.png') });
    } finally { await f.context.close(); }
  });
  await check('initial loading preserves a saved selection until the delayed model is ready', async () => {
    const f = await fixture(selected);
    try {
      await f.ready();
      await f.frame.locator('.selected-node[data-object="root-0"]').waitFor();
      assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'false');
      assert.equal((await f.saved()).selected, 'root-0');
      assert.equal((await f.saved()).drawer, true);
      await f.page.screenshot({ path: resolve(reportRoot, 'restored-selection.png') });
    } finally { await f.context.close(); }
  });
  await check('temporarily unavailable model preserves selection through recovery', async () => {
    const f = await fixture(null);
    try {
      await f.ready();
      await f.frame.locator('[data-object="root-0"]').press('Enter');
      await f.frame.locator('.selected-node').waitFor();
      await f.update('{broken');
      await f.frame.locator('#stat-objects').filter({ hasText: /^—$/ }).waitFor();
      assert.equal((await f.saved()).selected, 'root-0');
      await f.update(model);
      await f.ready();
      await f.frame.locator('.selected-node[data-object="root-0"]').waitFor();
      assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'false');
    } finally { await f.context.close(); }
  });
  await check('a valid empty model clears a selection without restoring a deleted object', async () => {
    const f = await fixture(null);
    try {
      await f.ready();
      await f.frame.locator('[data-object="root-0"]').press('Enter');
      await f.frame.locator('.selected-node').waitFor();
      await f.update({ schemaVersion: 2, working: { objects: [], relations: [] } });
      await f.frame.locator('#stat-objects').filter({ hasText: /^0$/ }).waitFor();
      await f.page.waitForFunction(key => JSON.parse(sessionStorage.getItem(key))?.selected === null, stateKey);
      await f.update(model); await f.ready();
      assert.equal(await f.frame.locator('.selected-node').count(), 0);
    } finally { await f.context.close(); }
  });
  assert.deepEqual(errors, []);
} finally {
  const sourceAfter = await fingerprints(), sourceStable = JSON.stringify(sourceBefore) === JSON.stringify(sourceAfter);
  const report = { at: new Date().toISOString(), scope: 'Actual OrbitHome component, isolated virtual origin, no shared services or business calls', passed: checks.filter(c => c.ok).length, failed: checks.filter(c => !c.ok).length, checks, errors, sourceBefore, sourceAfter, sourceStable };
  await writeFile(resolve(reportRoot, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  if (report.failed || errors.length || !sourceStable) process.exitCode = 1;
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, errors, sourceStable }));
}
