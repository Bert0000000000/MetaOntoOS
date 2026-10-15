import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

if (process.argv.includes('--help')) {
  console.log('node scripts/test-orbit-performance-browser.mjs\nORBIT_PERF_SOURCE_DIR: exact orbit source directory (defaults to docs/prototypes/orbit)\nORBIT_PERF_REPORT_DIR: evidence directory\nORBIT_PERF_MODEL_FILE: isolated model JSON; defaults to the built-in 180-object fixture\nORBIT_PERF_FILTER: optional case-name substring, for example 600\nAssertions are enabled by default: autoplay, settled-layout geometry caching, reduced motion, visibility lifecycle and idle frame budgets.\nORBIT_PERF_ASSERT=0: collect measurements without enforcing behavioral or frame-budget assertions\nORBIT_PERF_WARMUP_MS=3000 ORBIT_PERF_SAMPLE_MS=2000\nBrowser contexts use deviceScaleFactor=1; reports also record the observed devicePixelRatio.');
  process.exit(0);
}

const root = resolve(import.meta.dirname, '..');
const repository = resolve(root, '../..');
const sourceDir = resolve(process.env.ORBIT_PERF_SOURCE_DIR || resolve(repository, 'docs/prototypes/orbit'));
const output = resolve(process.env.ORBIT_PERF_REPORT_DIR || resolve(root, 'verification/orbit-performance/latest'));
const modelFile=process.env.ORBIT_PERF_MODEL_FILE?resolve(process.env.ORBIT_PERF_MODEL_FILE):null;
const modelBytes=modelFile?await readFile(modelFile):null;
const warmupMs = Number(process.env.ORBIT_PERF_WARMUP_MS || 3000);
const sampleMs = Number(process.env.ORBIT_PERF_SAMPLE_MS || 2000);
if (![warmupMs, sampleMs].every(value => Number.isFinite(value) && value > 0)) throw new Error('Warmup and sample durations must be positive milliseconds');
const enforce = process.env.ORBIT_PERF_ASSERT !== '0';
const files = ['index.html', 'orbit.css', 'orbit-effects.js', 'orbit.js'];
const sourceBytes = Object.fromEntries(await Promise.all(files.map(async file => [file, await readFile(resolve(sourceDir, file))])));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const before = Object.fromEntries(files.map(file => [file, sha(sourceBytes[file])]));
const require = createRequire(import.meta.url);
const { chromium } = require(resolve(repository, 'docs/prototypes/tests/browser-runtime.cjs'));
const origin = 'http://orbit-performance.test';
const browser = await chromium.launch({ headless: true });
const results = [], checks = [], errors = [], requests = [];
await mkdir(output, { recursive: true });

function largeModel() {
  const objects = [];
  for (let group = 0; group < 4; group++) {
    const rootId = `perf-root-${group}`;
    for (let child = -1; child < 44; child++) {
      const id = child < 0 ? rootId : `perf-child-${group}-${child}`;
      objects.push({ id, key: id.replaceAll('-', '_'), name: child < 0 ? `性能根对象 ${group + 1}` : `性能子对象 ${group + 1}-${child + 1}`, parentId: child < 0 ? '' : rootId, description: '隔离性能样本，不写入业务数据', lifecycle: [], index: objects.length, properties: [
        { id: 'id', key: 'id', name: '标识', type: '文本', required: true, identifier: true },
        { id: 'name', key: 'name', name: '名称', type: '文本', required: true, identifier: false },
        { id: 'status', key: 'status', name: '状态', type: '枚举', required: false, identifier: false },
      ] });
    }
  }
  return { status: 'ready', source: 'performance-fixture', objects, relations: Array.from({ length: 12 }, (_, i) => ({ a: `perf-child-${i % 4}-${i}`, b: `perf-child-${(i + 1) % 4}-${i + 1}`, name: '性能关系', type: 'relation' })) };
}
const syntheticModel=modelBytes?JSON.parse(modelBytes.toString('utf8')):largeModel();
if(!Array.isArray(syntheticModel.objects)||syntheticModel.objects.length<25||!syntheticModel.objects.some(object=>!object.parentId))throw Error('The isolated model fixture must contain at least 25 objects and a root');
const largeCount=syntheticModel.objects.length,largeRoot=syntheticModel.objects.find(object=>!object.parentId).id;

function instrument() {
  let active = false, started = 0, sample;
  const empty = () => ({ renderFrames: 0, rafRequests: 0, rafCallbacks: 0, rafCpuMs: 0, rafDurations: [], renderTimes: [], rectReads: 0, offsetWidthReads: 0, offsetHeightReads: 0 });
  sample = empty();
  const nativeRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => {
    if (active) sample.rafRequests++;
    return nativeRaf(timestamp => {
      const measuring = active, begin = performance.now();
      try { return callback.call(window, timestamp); }
      finally {
        if (measuring) {
          const duration = performance.now() - begin;
          sample.rafCallbacks++; sample.rafCpuMs += duration; sample.rafDurations.push(duration);
        }
      }
    });
  };
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (...args) {
    if (active) sample.rectReads++;
    return rect.apply(this, args);
  };
  for (const [property, counter] of [['offsetWidth', 'offsetWidthReads'], ['offsetHeight', 'offsetHeightReads']]) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, property);
    Object.defineProperty(HTMLElement.prototype, property, { ...descriptor, get() { if (active) sample[counter]++; return descriptor.get.call(this); } });
  }
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (active && this.canvas.id === 'network-canvas') { sample.renderFrames++; sample.renderTimes.push(performance.now()); }
    return clear.apply(this, args);
  };
  window.__orbitPerf = {
    start() { sample = empty(); started = performance.now(); active = true; },
    stop() { active = false; return { ...sample, wallMs: performance.now() - started }; },
  };
}

async function fixture(config) {
  const context = await browser.newContext({ viewport: { width: config.width, height: config.width < 600 ? 844 : 950 }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: config.reduce ? 'reduce' : 'no-preference', locale: 'zh-CN' });
  await context.addInitScript(instrument);
  if (config.count === largeCount) await context.addInitScript(model => { window.MetaOntoOSOrbitInput = model; }, syntheticModel);
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin || request.method() !== 'GET') { requests.push({ url: request.url(), method: request.method() }); return route.abort(); }
    const name = url.pathname === '/' ? 'index.html' : basename(url.pathname);
    if (!files.includes(name)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html', body: sourceBytes[name] });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push({ case: config.name, message: error.message }));
  const selected = config.selected ? `&object=${config.count === largeCount ? largeRoot : 'partner'}` : '';
  await page.goto(`${origin}/#view=${config.mode}${selected}`, { waitUntil: 'load' });
  await page.locator('#stat-objects').filter({ hasText: new RegExp(`^${config.count}$`) }).waitFor();
  if (config.selected) await page.locator('#drawer-close').click();
  if(config.zoomed)for(let step=0;step<10;step++)await page.getByRole('button',{name:'放大图谱',exact:true}).click();
  const panStart=config.zoomed?await page.evaluate(width=>[[24,130],[width-24,130],[24,650]].find(([x,y])=>document.elementFromPoint(x,y)?.id==='network-canvas'),config.width):null;
  if(config.zoomed&&!panStart)throw Error('No unobstructed canvas point for the interactive pan sample');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  return { context, page, cdp,panStart };
}

const metrics = async cdp => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(item => [item.name, item.value]));
const rounded = value => Math.round(value * 1000) / 1000;
function percentile(values, p) { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0; }
function verify(name, ok, detail) { checks.push({ name, ok: !!ok, detail }); }
async function measure(page, cdp, duration = sampleMs,panStart=null) {
  const prior = await metrics(cdp);
  await page.evaluate(() => window.__orbitPerf.start());
  if(panStart){
    await page.mouse.move(...panStart);await page.mouse.down();
    for(let step=0;step<36;step++){await page.mouse.move(panStart[0]+Math.sin(step/35*Math.PI)*160,panStart[1]+Math.sin(step/35*Math.PI*2)*65);await page.waitForTimeout(duration/36);}
    await page.mouse.up();
  }else await page.waitForTimeout(duration);
  const raw = await page.evaluate(() => window.__orbitPerf.stop());
  const after = await metrics(cdp);
  const intervals = raw.renderTimes.slice(1).map((value, i) => value - raw.renderTimes[i]);
  return {
    wallMs: rounded(raw.wallMs), renderFrames: raw.renderFrames, renderFps: rounded(raw.renderFrames * 1000 / raw.wallMs),
    rafRequests: raw.rafRequests, rafCallbacks: raw.rafCallbacks, rafCpuMs: rounded(raw.rafCpuMs), rafCpuPercent: rounded(raw.rafCpuMs / raw.wallMs * 100),
    rafMeanMs: rounded(raw.rafCpuMs / Math.max(1, raw.rafCallbacks)), rafP95Ms: rounded(percentile(raw.rafDurations, .95)), rafMaxMs: rounded(Math.max(0, ...raw.rafDurations)),
    renderIntervalP95Ms: rounded(percentile(intervals, .95)), rectReads: raw.rectReads, offsetWidthReads: raw.offsetWidthReads, offsetHeightReads: raw.offsetHeightReads,
    geometryReads: raw.rectReads + raw.offsetWidthReads + raw.offsetHeightReads,
    layoutDurationMs: rounded((after.LayoutDuration - prior.LayoutDuration) * 1000), layoutCount: after.LayoutCount - prior.LayoutCount,
    recalcStyleDurationMs: rounded((after.RecalcStyleDuration - prior.RecalcStyleDuration) * 1000), recalcStyleCount: after.RecalcStyleCount - prior.RecalcStyleCount,
    scriptDurationMs: rounded((after.ScriptDuration - prior.ScriptDuration) * 1000), jsHeapUsedBytes: after.JSHeapUsedSize,
  };
}

async function pixels(page) {
  // Readback is deliberately outside CPU/layout samples. A small separate canvas
  // also avoids repeated getImageData calls on the production rendering context.
  return page.evaluate(() => {
    const copy = document.createElement('canvas'); copy.width = 200; copy.height = 132;
    const ctx = copy.getContext('2d'); ctx.drawImage(document.querySelector('#network-canvas'), 0, 0, copy.width, copy.height);
    const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
    let hash = 2166136261;
    for (const byte of data) hash = Math.imul(hash ^ byte, 16777619);
    return hash >>> 0;
  });
}

async function visibilityLifecycle(page, cdp) {
  await page.evaluate(() => { document.querySelector('#orbit-app').style.transform = 'translateY(200vh)'; });
  await page.waitForTimeout(250);
  const hidden = await measure(page, cdp, 500);
  await page.evaluate(() => { document.querySelector('#orbit-app').style.transform = ''; });
  await page.waitForTimeout(250);
  const resumed = await measure(page, cdp, 500);
  verify('offscreen graph stops rendering', hidden.renderFrames === 0, hidden);
  verify('visible graph resumes without interaction', resumed.renderFrames >= 3, resumed);
  return { hidden, resumed };
}

const cases = [
  { name: 'desktop-24-2d', count: 24, mode: '2d', width: 1440 },
  { name: 'desktop-24-3d', count: 24, mode: '3d', width: 1440 },
  { name: 'desktop-24-selected', count: 24, mode: '2d', width: 1440, selected: true },
  { name: `desktop-${largeCount}-2d`, count: largeCount, mode: '2d', width: 1440 },
  { name: `desktop-${largeCount}-3d`, count: largeCount, mode: '3d', width: 1440 },
  { name: `desktop-${largeCount}-selected`, count: largeCount, mode: '2d', width: 1440, selected: true },
  { name: `mobile-${largeCount}-3d`, count: largeCount, mode: '3d', width: 390 },
  ...(modelFile?[{ name: `desktop-${largeCount}-zoomed`,count:largeCount,mode:'2d',width:1440,zoomed:true }]:[]),
  { name: 'mobile-24-selected', count: 24, mode: '2d', width: 390, selected: true },
  { name: 'reduced-24-3d', count: 24, mode: '3d', width: 1440, reduce: true },
];
const selectedCases=cases.filter(config=>!process.env.ORBIT_PERF_FILTER||config.name.includes(process.env.ORBIT_PERF_FILTER));
if(!selectedCases.length)throw Error('Performance filter did not select any cases');
try {
  for (const config of selectedCases) {
    let current;
    try {
      current = await fixture(config);
      await current.page.waitForTimeout(warmupMs);
      const sample = await measure(current.page, current.cdp,sampleMs,current.panStart);
      const a = await pixels(current.page);
      await current.page.waitForTimeout(350);
      const b = await pixels(current.page), pixelsChanged = a !== b;
      const result = { ...config, devicePixelRatio: await current.page.evaluate(() => devicePixelRatio), sample, pixelsChanged };
      if (config.reduce) {
        verify(`${config.name}: reduced motion stays static`, sample.renderFrames === 0 && !pixelsChanged, { frames: sample.renderFrames, pixelsChanged });
      } else {
        verify(`${config.name}: visible material keeps playing`, sample.renderFrames >= 4 && pixelsChanged, { frames: sample.renderFrames, pixelsChanged });
        const maximumFps=config.zoomed?66:config.width<600?30:36;
        verify(`${config.name}: ${config.zoomed?'interactive':'idle'} rendering stays within its frame budget`, sample.renderFps <= maximumFps, { renderFps: sample.renderFps, maximumFps });
        if (config.selected||config.zoomed) verify(`${config.name}: cached layout avoids per-frame geometry reads`, sample.geometryReads === 0, { geometryReads: sample.geometryReads });
      }
      if (config.name === 'desktop-24-2d'||modelFile&&config.name===`desktop-${largeCount}-3d`) result.lifecycle = await visibilityLifecycle(current.page, current.cdp);
      await current.page.screenshot({ path: resolve(output, `${config.name}.png`) });
      results.push(result);
      console.log(JSON.stringify({ name: config.name, fps: sample.renderFps, rafCpuMs: sample.rafCpuMs, rafP95Ms: sample.rafP95Ms, geometryReads: sample.geometryReads, layoutMs: sample.layoutDurationMs, pixelsChanged }));
    } catch (error) {
      errors.push({ case: config.name, message: error.stack || error.message });
      console.error(`ERROR ${config.name}: ${error.message}`);
    } finally { await current?.context.close(); }
  }
} finally {
  const after = Object.fromEntries(await Promise.all(files.map(async file => [file, sha(await readFile(resolve(sourceDir, file)))])));
  const sourceStable = JSON.stringify(before) === JSON.stringify(after);
  const report = {
    at: new Date().toISOString(), scope: 'Exact orbit HTTP fixture bytes, isolated synthetic model, no business or saved-settings writes',
    sourceDir, modelFile, modelSha256:modelBytes?sha(modelBytes):null, caseFilter:process.env.ORBIT_PERF_FILTER||null, browser: browser.version(), viewportHeight: { desktop: 950, mobile: 844 }, configuredDeviceScaleFactor: 1, warmupMs, sampleMs, assertEnabled: enforce,
    notes: ['Canvas readback and screenshots occur outside performance samples.', 'rAF CPU includes synchronous callback work; browser GPU/compositor time is not included.', 'Geometry instrumentation remains enabled identically in before and after samples.', `Warmup is ${warmupMs}ms. ${warmupMs >= 5000 ? 'This clears the old 180-object staggered entry and spring settling.' : 'The old 180-object entry lasts 3.63s plus spring settling; use at least 5000ms for steady-state comparisons.'}`, 'Browser contexts use deviceScaleFactor=1; DPR caps above 1 are not exercised by this comparison.'],
    results, checks, errors, unexpectedRequests: requests, before, after, sourceStable,
  };
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  const failed = checks.filter(check => !check.ok);
  console.log(JSON.stringify({ cases: results.length, checks: checks.length, failed: failed.map(check => check.name), errors: errors.length, unexpectedRequests: requests.length, sourceStable, report: resolve(output, 'report.json') }));
  if (errors.length || requests.length || !sourceStable || (enforce && failed.length)) process.exitCode = 1;
}
