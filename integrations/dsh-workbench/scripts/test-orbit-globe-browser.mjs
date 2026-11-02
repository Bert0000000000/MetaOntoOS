import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..'), repository = resolve(root, '../..');
const require = createRequire(import.meta.url);
const { chromium } = require(resolve(repository, 'docs/prototypes/tests/browser-runtime.cjs'));
const origin = 'http://orbit-globe.test';
const output = resolve(process.env.ORBIT_GLOBE_REPORT_DIR || resolve(root, 'verification/orbit-globe/latest'));
const stateKey = 'metaontoos-platform-orbit-ui-v1', modelKey = 'metaontoos-ontology-workbench-v2';
const definitions = [
  ['partner', '业务伙伴', ''], ['customer', '客户', 'partner'],
  ['work_item', '业务事项', ''], ['order', '订单', 'work_item'],
  ['sales_order', '销售订单', 'order'], ['purchase_order', '采购订单', 'order'],
  ['task', '任务', 'work_item'], ['contract', '合同', 'work_item'],
  ['resource', '业务资源', ''], ['product', '产品', 'resource'],
];
const model = { schemaVersion: 2, working: { objects: definitions.map(([id, name, parentId]) => ({
  id, key: id, name, parentId, description: `${name}的隔离交互样本`, lifecycle: [],
  properties: [{ id: 'id', key: 'id', name: '统一标识', type: 'string', required: true, identifier: true }],
})), relations: [] } };
const sourceNames = ['docs/prototypes/orbit/index.html', 'docs/prototypes/orbit/orbit.css', 'docs/prototypes/orbit/orbit-effects.js', 'docs/prototypes/orbit/orbit.js', 'integrations/dsh-workbench/src/framework/OrbitHome.tsx', 'integrations/dsh-workbench/src/framework/theme.ts', 'integrations/dsh-workbench/src/framework/use-ontology-orbit.ts', 'integrations/dsh-workbench/src/framework/ontology-orbit-model.ts', 'integrations/dsh-workbench/scripts/test-orbit-globe-browser.mjs'];
const fingerprints = async () => Object.fromEntries(await Promise.all(sourceNames.map(async file => [file, createHash('sha256').update(await readFile(resolve(repository, file))).digest('hex')])));
const before = await fingerprints();
const prototype = Object.fromEntries(await Promise.all(['index.html', 'orbit.css', 'orbit-effects.js', 'orbit.js'].map(async file => [file, await readFile(resolve(repository, 'docs/prototypes/orbit', file))])));
const rawSource = { name: 'globe-exact-source', setup(builder) {
  builder.onResolve({ filter: /\?source$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -7)), namespace: 'globe-source' }));
  builder.onLoad({ filter: /.*/, namespace: 'globe-source' }, async args => ({ contents: `export default ${JSON.stringify(await readFile(args.path, 'utf8'))}`, loader: 'js' }));
} };
const entry = `import React from 'react';
import {createRoot} from 'react-dom/client';
import {OrbitHome} from './OrbitHome';
import {registerPlatformTheme} from './theme';
const media=matchMedia('(prefers-color-scheme: dark)'),listeners=new Set();let preference='system',registered={};
const scheme=()=>preference==='system'?(media.matches?'dark':'light'):preference;
const changed=()=>{document.body.dataset.dsDarkTheme=String(scheme()==='dark');for(const[key,value]of Object.entries(registered))document.body.style.setProperty(key,typeof value==='string'?value:value[scheme()]);for(const listener of listeners)listener();};
window.setHostTheme=value=>{preference=value;changed();};media.addEventListener('change',changed);
registerPlatformTheme({effect:fn=>fn(),on:(_,fn)=>{listeners.add(fn);return()=>listeners.delete(fn);},theme:{overrideTokens:(_,tokens)=>{registered=tokens;changed();return()=>{};},getTheme:()=>({active:{colorScheme:scheme()}})}});
createRoot(document.getElementById('root')).render(React.createElement(OrbitHome,{onOpenCenter:id=>window.openedCenter=id}));`;
const bundle = await build({ stdin: { contents: entry, resolveDir: resolve(root, 'src/framework'), loader: 'tsx', sourcefile: 'orbit-globe-entry.tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', alias: { react: resolve(repository, 'frontend/node_modules/react'), 'react-dom': resolve(repository, 'frontend/node_modules/react-dom') }, plugins: [rawSource], loader: { '.css': 'text' }, nodePaths: [resolve(repository, 'frontend/node_modules'), resolve(root, 'node_modules')] });
const browser = await chromium.launch({ headless: true });
const checks = [], errors = [], requests = [], observations = [];
await mkdir(output, { recursive: true });

async function fixture({ standalone = false, mode = '3d', width = 1440, reducedMotion = 'reduce' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 950 }, colorScheme: 'dark', reducedMotion, locale: 'zh-CN' });
  try {
    await context.addInitScript(({ model, modelKey }) => {
      if (window === window.top && !sessionStorage.getItem('globe-fixture-installed')) {
        localStorage.setItem(modelKey, JSON.stringify(model)); sessionStorage.setItem('globe-fixture-installed', '1');
      }
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      window.globeFrames = 0;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) { if (this.canvas.id === 'network-canvas') window.globeFrames++; return clear.apply(this, args); };
    }, { model, modelKey });
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin || request.method() !== 'GET') { requests.push({ method: request.method(), url: request.url() }); return route.abort(); }
      const path = url.pathname;
      if (standalone) {
        const file = path === '/' ? 'index.html' : basename(path);
        if (!prototype[file]) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: prototype[file] });
      }
      if (path === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text });
      if (path.startsWith('/metaontoos/assets/')) return route.fulfill({ contentType: 'text/javascript', body: await readFile(resolve(repository, 'docs/prototypes/assets', basename(path))) });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>html,body,#root,section,iframe{width:100%;height:100%;margin:0;border:0}</style></head><body><div id="root"></div><script src="/harness.js"></script></body></html>' });
    });
    const page = await context.newPage(); page.setDefaultTimeout(6500);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/#view=${mode}`, { waitUntil: 'networkidle' });
    const frame = standalone ? page : page.frameLocator('[data-testid="platform-home-orbit"]');
    const doc = async () => standalone ? page : await (await page.locator('[data-testid="platform-home-orbit"]').elementHandle()).contentFrame();
    const ready = async (count = standalone ? 24 : 10) => frame.locator('#stat-objects').filter({ hasText: new RegExp(`^${count}$`) }).waitFor();
    await ready();
    if (await frame.locator('#orbit-app').getAttribute('data-mode') !== mode) await frame.locator('#view-toggle').click();
    const saved = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key) || 'null'), stateKey);
    const update = value => page.evaluate(({ value, modelKey }) => { localStorage.setItem(modelKey, typeof value === 'string' ? value : JSON.stringify(value)); window.dispatchEvent(new StorageEvent('storage', { key: modelKey })); }, { value, modelKey });
    return { context, page, frame, doc, ready, saved, update, standalone, width };
  } catch (error) { await context.close(); throw error; }
}

async function check(name, config, action) {
  if (process.env.ORBIT_GLOBE_FILTER && !name.includes(process.env.ORBIT_GLOBE_FILTER)) return;
  let f;
  try { f = await fixture(config); await action(f); checks.push({ name, ok: true }); console.log(`PASS ${name}`); }
  catch (error) {
    checks.push({ name, ok: false, error: error.message }); console.error(`FAIL ${name}: ${error.message}`);
    if (f) await f.page.screenshot({ path: resolve(output, `${name}-failure.png`) }).catch(() => {});
  } finally { await f?.context.close(); }
}

async function searchFor(f, id, query, keyboard = false) {
  await f.frame.getByRole('combobox', { name: '搜索本体' }).fill(query);
  if (keyboard) await f.frame.getByRole('combobox', { name: '搜索本体' }).press('Enter');
  else await f.frame.locator(`[data-result="${id}"]`).click();
}
async function focused(f, id) {
  assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'true', 'Searching must locate the ontology before opening its drawer');
  assert.equal(await f.frame.locator('.selected-node').count(), 0, 'Search must not mark an ontology as expanded');
  assert.equal(await f.frame.locator('.child-node,.property-node').count(), 0, 'Search must retain the whole globe instead of rendering a branch');
  await (await f.doc()).waitForFunction(id => {
    const node = document.querySelector(`[data-object="${id}"]`), stage = document.querySelector('#graph-stage');
    if (!node || !stage || node.inert) return false;
    const orb = node.querySelector('.node-orb');
    if (!orb) return false;
    const a = orb.getBoundingClientRect(), b = stage.getBoundingClientRect();
    return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 3 && Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 3;
  }, id);
  const hit = await f.frame.locator(`[data-object="${id}"] .node-orb`).evaluate(orb => { const box = orb.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[data-object]')?.dataset.object; });
  assert.equal(hit, id, 'The front-center visible sphere must be its own click target');
  if (!f.standalone) await f.page.waitForFunction(({ key, id }) => { const state = JSON.parse(sessionStorage.getItem(key) || 'null'); return state?.focused === id && state?.selected === null && state?.drawer === false; }, { key: stateKey, id });
}
async function expanded(f, id, name, childCount) {
  await f.frame.locator('#drawer-title').filter({ hasText: name }).waitFor();
  assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'false');
  assert.equal(await f.frame.locator('.child-node').count(), childCount);
  await (await f.doc()).waitForFunction(id => {
    const node = document.querySelector(`[data-object="${id}"]`), stage = document.querySelector('#graph-stage');
    const a = node.querySelector('.node-orb').getBoundingClientRect(), b = stage.getBoundingClientRect();
    return Math.abs(a.x + a.width / 2 - b.x - b.width * (b.width < 600 ? .28 : .30)) < 3;
  }, id);
}
async function stateCleared(f) {
  await f.page.waitForFunction(key => { const state = JSON.parse(sessionStorage.getItem(key) || 'null'); return state?.focused === null && state?.selected === null && state?.drawer === false; }, stateKey);
  assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'true');
  assert.equal(await f.frame.locator('.child-node,.property-node').count(), 0);
}
async function snapshot(f, name) {
  const geometry = await f.frame.locator('.focused-node,.selected-node').evaluateAll(nodes => {
    const stage = document.querySelector('#graph-stage').getBoundingClientRect();
    return nodes.map(node => { const orb = node.querySelector('.node-orb').getBoundingClientRect(); return { id: node.dataset.object, centerX: (orb.x + orb.width / 2 - stage.x) / stage.width, centerY: (orb.y + orb.height / 2 - stage.y) / stage.height }; });
  });
  observations.push({ name, mode: await f.frame.locator('#orbit-app').getAttribute('data-mode'), state: f.standalone ? null : await f.saved(), geometry });
  await f.page.screenshot({ path: resolve(output, `${name}.png`) });
}

try {
  for (const standalone of [true, false]) for (const mode of ['3d', '2d']) await check(`${standalone ? 'source' : 'OrbitHome'}-${mode}-locate-then-expand`, { standalone, mode }, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order'); await snapshot(f, `${standalone ? 'source' : 'host'}-${mode}-focused`);
    await f.frame.locator('[data-object="order"] .node-orb').click(); await expanded(f, 'order', '订单', 2); await snapshot(f, `${standalone ? 'source' : 'host'}-${mode}-expanded`);
  });
  await check('OrbitHome-search-Enter-only-locates', {}, async f => {
    await searchFor(f, 'order', '订单', true); await focused(f, 'order');
    await f.frame.locator('[data-object="order"] .node-orb').click(); await expanded(f, 'order', '订单', 2);
  });
  await check('repeat-and-replace-search-never-skips-focus-phase', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    await f.frame.locator('[data-object="order"] .node-orb').click(); await expanded(f, 'order', '订单', 2);
    await searchFor(f, 'resource', '业务资源'); await focused(f, 'resource');
  });
  await check('clearing-search-and-Escape-cancel-focus', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    await f.frame.getByRole('combobox', { name: '搜索本体' }).fill(''); await stateCleared(f);
    await searchFor(f, 'customer', '客户'); await focused(f, 'customer');
    await f.frame.getByRole('combobox', { name: '搜索本体' }).press('Escape'); await stateCleared(f);
    await f.page.reload({ waitUntil: 'networkidle' }); await f.ready(); await stateCleared(f);
  });
  await check('no-results-recovers-without-stale-expanded-state', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    await f.frame.getByRole('combobox', { name: '搜索本体' }).fill('__no_orbit_match__');
    await f.frame.locator('#search-results').filter({ hasText: '没有匹配的本体' }).waitFor(); await stateCleared(f);
    await searchFor(f, 'customer', '客户'); await focused(f, 'customer');
  });
  await check('focus-survives-theme-and-view-changes', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    for (const theme of ['light', 'dark']) {
      await f.page.evaluate(theme => window.setHostTheme(theme), theme);
      await (await f.doc()).waitForFunction(theme => document.querySelector('#orbit-app').dataset.theme === theme, theme); await focused(f, 'order');
    }
    await f.frame.locator('#view-toggle').click(); assert.equal(await f.frame.locator('#orbit-app').getAttribute('data-mode'), '2d'); await focused(f, 'order');
  });
  await check('focused-stage-persists-through-reload-and-model-recovery', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    await f.page.reload({ waitUntil: 'networkidle' }); await f.ready(); await focused(f, 'order');
    assert.equal(await f.frame.locator('#ontology-search').inputValue(), '订单');
    await f.update('{broken'); await f.frame.locator('#stat-objects').filter({ hasText: /^—$/ }).waitFor(); assert.equal((await f.saved()).focused, 'order');
    const update = structuredClone(model); update.working.objects.find(object => object.id === 'order').name = '更新后的订单';
    await f.update(update); await f.ready(); await f.frame.locator('[data-object="order"] .node-name').filter({ hasText: '更新后的订单' }).waitFor(); await focused(f, 'order');
  });
  await check('deleting-focused-object-does-not-resurrect-it-on-recovery', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    const update = structuredClone(model); update.working.objects = update.working.objects.filter(object => !['order', 'sales_order', 'purchase_order'].includes(object.id));
    await f.update(update); await f.ready(7); await stateCleared(f);
    await f.update(model); await f.ready(); await stateCleared(f);
  });
  await check('expanded-child-and-parent-navigation-stays-direct', { standalone: true }, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order'); await f.frame.locator('[data-object="order"] .node-orb').click(); await expanded(f, 'order', '订单', 2);
    await f.frame.locator('.child-node[data-object="sales_order"]').click(); await expanded(f, 'sales_order', '销售订单', 0);
    await f.frame.locator('.ancestor-node[data-object="order"] .node-orb').click(); await expanded(f, 'order', '订单', 2);
    await f.frame.locator('#graph-breadcrumb [data-go="all"]').click(); assert.equal(await f.frame.locator('.selected-node,.child-node,.property-node').count(), 0);
  });
  await check('reduced-motion-focus-and-expansion-settle-to-static', {}, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order'); await f.page.waitForTimeout(250);
    let doc = await f.doc(), count = await doc.evaluate(() => window.globeFrames); await f.page.waitForTimeout(350); assert.equal(await doc.evaluate(() => window.globeFrames), count);
    await f.frame.locator('[data-object="order"] .node-orb').click(); await expanded(f, 'order', '订单', 2); await f.page.waitForTimeout(250);
    doc = await f.doc(); count = await doc.evaluate(() => window.globeFrames); await f.page.waitForTimeout(350); assert.equal(await doc.evaluate(() => window.globeFrames), count);
  });
  await check('mobile-focus-remains-centered-and-clickable', { width: 335 }, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order'); await snapshot(f, 'mobile-focused');
    assert.equal(await f.frame.locator('#graph-stage').evaluate(stage => stage.inert), false);
    await f.frame.locator('[data-object="order"] .node-orb').click();
    await f.frame.locator('#drawer-title').filter({ hasText: '订单' }).waitFor(); assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'false');
    await f.frame.locator('#drawer-close').click();
    assert.equal(await f.frame.locator('.child-node').count(), 2);
    await (await f.doc()).waitForFunction(() => {
      const orb = document.querySelector('[data-object="order"] .node-orb').getBoundingClientRect(), stage = document.querySelector('#graph-stage').getBoundingClientRect();
      return Math.abs(orb.x + orb.width / 2 - stage.x - stage.width * .28) < 3;
    });
    await snapshot(f, 'mobile-expanded');
  });
  for (const mode of ['3d', '2d']) await check(`manual-drag-${mode}-exits-focus-and-persists-free-browsing`, { mode }, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order');
    const canvas = f.frame.locator('#network-canvas'), box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width * .1, y: box.height * .65 } }); await focused(f, 'order');
    await f.page.mouse.move(box.x + box.width * .1, box.y + box.height * .65);
    await f.page.mouse.down();
    await f.page.mouse.move(box.x + box.width * .1 + 90, box.y + box.height * .65 + 36, { steps: 8 });
    await f.page.mouse.up();
    await stateCleared(f); assert.equal(await f.frame.locator('#orbit-app').getAttribute('data-phase'), 'overview');
    assert.equal(await f.frame.locator('.focused-node').count(), 0);
    assert.equal(await f.frame.locator('#ontology-search').inputValue(), '订单');
    await f.page.reload({ waitUntil: 'networkidle' }); await f.ready(); await stateCleared(f);
    assert.equal(await f.frame.locator('.focused-node').count(), 0);
  });
  await check('mobile-ancestor-spheres-remain-separate-and-return-directly', { width: 335 }, async f => {
    await searchFor(f, 'sales_order', '销售订单'); await focused(f, 'sales_order');
    await f.frame.locator('[data-object="sales_order"] .node-orb').click();
    await f.frame.locator('#drawer-title').filter({ hasText: '销售订单' }).waitFor(); await f.frame.locator('#drawer-close').click();
    const hits = await f.frame.locator('.ancestor-node .node-orb,.selected-node .node-orb').evaluateAll(orbs => orbs.map(orb => {
      const box = orb.getBoundingClientRect(), id = orb.closest('[data-object]').dataset.object;
      return { id, x: box.x, y: box.y, width: box.width, height: box.height, hit: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[data-object]')?.dataset.object };
    }).sort((a, b) => a.y - b.y));
    assert.equal(hits.length, 3);
    for (const item of hits) assert.equal(item.hit, item.id, `Mobile parent sphere is blocked: ${JSON.stringify(item)}`);
    for (let index = 1; index < hits.length; index++) assert.ok(hits[index].y >= hits[index - 1].y + hits[index - 1].height + 2, `Mobile hierarchy spheres overlap: ${JSON.stringify(hits.slice(index - 1, index + 1))}`);
    await f.frame.locator('.ancestor-node[data-object="order"] .node-orb').click();
    await f.frame.locator('#drawer-title').filter({ hasText: '订单' }).waitFor();
    assert.equal(await f.frame.locator('.child-node').count(), 2);
    await f.frame.locator('#drawer-close').click();
    await f.frame.locator('.ancestor-node[data-object="work_item"] .node-orb').click();
    await f.frame.locator('#drawer-title').filter({ hasText: '业务事项' }).waitFor();
    assert.equal(await f.frame.locator('.child-node').count(), 3);
    await snapshot(f, 'mobile-parent-return');
  });
  await check('animated-search-focus-holds-the-front-center-target', { standalone: true, reducedMotion: 'no-preference' }, async f => {
    await searchFor(f, 'order', '订单'); await focused(f, 'order'); await f.page.waitForTimeout(650); await focused(f, 'order');
  });
} finally {
  const after = await fingerprints(), sourceStable = JSON.stringify(before) === JSON.stringify(after);
  const report = { at: new Date().toISOString(), scope: 'Exact standalone sources and actual OrbitHome/theme adapter in isolated browser fixtures; local test model only, no business calls or saved-settings writes', passed: checks.filter(check => check.ok).length, failed: checks.filter(check => !check.ok).length, checks, observations, errors, unexpectedRequests: requests, before, after, sourceStable };
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2)); await browser.close();
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, errors, unexpectedRequests: requests, sourceStable, report: resolve(output, 'report.json') }));
  if (report.failed || errors.length || requests.length || !sourceStable) process.exitCode = 1;
}
