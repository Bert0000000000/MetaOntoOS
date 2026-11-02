import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, basename, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { createOntologySeed } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import { dismissNativeSetup } from './browser-support.mjs';

const root = resolve(import.meta.dirname, '..'), repository = resolve(root, '../..');
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')); }
const origin = 'http://orbit-effects.test';
const output = resolve(process.env.ORBIT_EFFECTS_REPORT_DIR || resolve(root, 'verification/orbit-effects'));
await mkdir(output, { recursive: true });
const rawSource = { name: 'orbit-effect-sources', setup(builder) {
  builder.onResolve({ filter: /\?source$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -7)), namespace: 'orbit-source' }));
  builder.onLoad({ filter: /.*/, namespace: 'orbit-source' }, async args => ({ contents: `export default ${JSON.stringify(await readFile(args.path, 'utf8'))}`, loader: 'js' }));
} };
// Exercise the production theme adapter and actual OrbitHome. The small Context
// supplies only the host's resolved theme/event contract, without saved settings.
const entry = `import React from 'react';
import {createRoot} from 'react-dom/client';
import {OrbitHome} from './OrbitHome';
import {registerPlatformTheme} from './theme';
const media=matchMedia('(prefers-color-scheme: dark)'), listeners=new Set();
let preference='system',registered={};
const scheme=()=>preference==='system'?(media.matches?'dark':'light'):preference;
const changed=()=>{document.body.dataset.dsDarkTheme=String(scheme()==='dark');for(const [key,value]of Object.entries(registered))document.body.style.setProperty(key,typeof value==='string'?value:value[scheme()]);for(const fn of listeners)fn();};
window.setHostTheme=value=>{preference=value;changed();};
media.addEventListener('change',changed);
registerPlatformTheme({effect:fn=>fn(),on:(_,fn)=>{listeners.add(fn);return()=>listeners.delete(fn);},theme:{overrideTokens:(_,tokens)=>{registered=tokens;changed();return()=>{};},getTheme:()=>({active:{colorScheme:scheme()}})}});
createRoot(document.getElementById('root')).render(React.createElement(OrbitHome,{onOpenCenter:id=>{window.openedCenter=id;}}));`;
const bundle = await build({ stdin: { contents: entry, resolveDir: resolve(root, 'src/framework'), loader: 'tsx', sourcefile: 'orbit-effects-entry.tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', alias: { react: resolve(repository, 'frontend/node_modules/react'), 'react-dom': resolve(repository, 'frontend/node_modules/react-dom') }, plugins: [rawSource], loader: { '.css': 'text' }, nodePaths: [resolve(repository, 'frontend/node_modules'), resolve(root, 'node_modules')] });
const sources = ['docs/prototypes/orbit/index.html', 'docs/prototypes/orbit/orbit.js', 'docs/prototypes/orbit/orbit-effects.js', 'docs/prototypes/orbit/orbit.css', 'integrations/dsh-workbench/src/framework/theme.ts', 'integrations/dsh-workbench/src/framework/OrbitHome.tsx'];
const fingerprints = async () => Object.fromEntries(await Promise.all(sources.map(async file => [file, createHash('sha256').update(await readFile(resolve(repository, file))).digest('hex')])));
const before = await fingerprints(), browser = await chromium.launch({ headless: true });
const checks = [], errors = [], network = [];
async function fixture({ colorScheme = 'light', reducedMotion = 'no-preference', width = 1440, height, standalone = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: height??(width < 600 ? 844 : 950) }, colorScheme, reducedMotion, locale: 'zh-CN' });
  await context.addInitScript(model => {
    if (window === window.top) localStorage.setItem('metaontoos-ontology-workbench-v2', JSON.stringify(model));
    const proto=CanvasRenderingContext2D.prototype, arc=proto.arc, clear=proto.clearRect;
    const draws=window.canvasDraws={frames:0,arcs:0,lastArcs:0};
    proto.arc=function(...args){draws.arcs++;return arc.apply(this,args);};
    proto.clearRect=function(...args){draws.frames++;draws.lastArcs=draws.arcs;draws.peak=Math.max(draws.peak||0,draws.arcs);draws.arcs=0;return clear.apply(this,args);};
  }, createOntologySeed());
  await context.route(`${origin}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (standalone) {
      const file = path.endsWith('/') ? 'index.html' : basename(path);
      return route.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html', body: await readFile(resolve(repository, 'docs/prototypes/orbit', file)) });
    }
    if (path === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text });
    if (path.startsWith('/metaontoos/assets/')) return route.fulfill({ contentType: 'text/javascript', body: await readFile(resolve(repository, 'docs/prototypes/assets', basename(path))) });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>html,body,#root,section,iframe{width:100%;height:100%;margin:0;border:0}</style></head><body><div id="root"></div><script src="/harness.js"></script></body></html>' });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith(origin) && !request.url().startsWith('about:')) network.push(request.url()); });
  page.setDefaultTimeout(7000);
  await page.goto(origin, { waitUntil: 'networkidle' });
  const frame = standalone ? page : page.frameLocator('[data-testid="platform-home-orbit"]');
  await frame.locator('#stat-objects').filter({ hasText: standalone ? /^24$/ : /^3$/ }).waitFor();
  const doc = async () => standalone ? page : await (await page.locator('iframe').elementHandle()).contentFrame();
  const mode = async value => {
    if (await frame.locator('#orbit-app').getAttribute('data-mode') !== value) await frame.locator('#view-toggle').click();
    await(await doc()).evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  return { context, page, frame, doc, mode };
}
async function check(name, action) {
  if(process.env.ORBIT_EFFECTS_FILTER&&!name.includes(process.env.ORBIT_EFFECTS_FILTER))return;
  try { await action(); checks.push({ name, ok: true }); console.log(`PASS ${name}`); }
  catch (error) { checks.push({ name, ok: false, error: error.message }); console.error(`FAIL ${name}: ${error.message}`); }
}
async function expandSearchResult(frame, id) {
  await frame.locator(`[data-result="${id}"]`).click();
  assert.equal(await frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'true', 'A search result only locates the ontology');
  assert.equal(await frame.locator('.selected-node').count(), 0, 'Search must clear an expanded branch before locating its target');
  await frame.locator(`[data-object="${id}"] .node-orb`).click();
}
const palette = f => f.frame.locator('#orbit-app').evaluate(app => {
  const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(Number);
  const luma = color => rgb(color).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const background=getComputedStyle(app).backgroundColor, label=getComputedStyle(document.querySelector('.node-name')).color;
  const a=luma(background), b=luma(label);
  return { theme: app.dataset.theme, background, luminance: a, contrast: (Math.max(a,b)+.05)/(Math.min(a,b)+.05) };
});
try {
  await check('follow-up: explicit playback overrides reduced motion and survives mode changes and reload',async()=>{
    for(const standalone of [true,false]){
    const f=await fixture({standalone,colorScheme:'dark',reducedMotion:'reduce'});
    try {
      await f.mode('3d');
      await f.frame.getByRole('button',{name:'播放动效',exact:true}).click();
      const sample=await f.frame.locator('[data-object="partner"]').getAttribute('style');
      await f.page.waitForTimeout(1000);
      assert.notEqual(await f.frame.locator('[data-object="partner"]').getAttribute('style'),sample,'Explicit play must actually rotate the globe');
      await f.mode('2d');await f.mode('3d');
      assert.equal(await f.frame.getByRole('button',{name:'暂停动效',exact:true}).getAttribute('aria-pressed'),'true');
      await f.page.reload({waitUntil:'networkidle'});
      await f.frame.getByRole('button',{name:'暂停动效',exact:true}).waitFor();
      await f.frame.getByRole('button',{name:'暂停动效',exact:true}).click();
      await f.page.waitForTimeout(1200);
      const before=await(await f.doc()).evaluate(()=>window.canvasDraws.frames);
      await f.page.waitForTimeout(600);
      assert.equal(await(await f.doc()).evaluate(()=>window.canvasDraws.frames),before,'Explicit pause must stop idle drawing');
      await f.page.reload({waitUntil:'networkidle'});
      await f.frame.getByRole('button',{name:'播放动效',exact:true}).waitFor();
    }finally{await f.context.close();}
    }
  });
  await check('follow-up: graph background and canvas material use live platform palette tokens',async()=>{
    const f=await fixture({reducedMotion:'reduce'});
    try {
      for(const theme of ['dark','light']){
        await f.page.evaluate(value=>window.setHostTheme(value),theme);
        for(const mode of ['3d','2d']){
          await f.mode(mode);
          const expected={background:theme==='dark'?'rgb(16, 16, 15)':'rgb(246, 247, 249)',accent:theme==='dark'?'rgb(216, 184, 113)':'rgb(8, 126, 164)'};
          await f.page.evaluate(value=>{document.body.style.setProperty('--moo-color-canvas',value.background);document.body.style.setProperty('--moo-color-accent',value.accent);},expected);
          await(await f.doc()).waitForFunction(value=>getComputedStyle(document.querySelector('#orbit-app')).backgroundColor===value.background,expected);
          assert.equal(await f.frame.locator('#stat-objects').evaluate(node=>getComputedStyle(node).color),expected.accent);
        }
      }
      // A palette update can keep the same light/dark scheme.
      const custom={background:'rgb(238, 244, 247)',accent:'rgb(173, 74, 137)'};
      await f.page.evaluate(value=>{document.body.style.setProperty('--moo-color-canvas',value.background);document.body.style.setProperty('--moo-color-accent',value.accent);},custom);
      await(await f.doc()).waitForFunction(value=>getComputedStyle(document.querySelector('#orbit-app')).backgroundColor===value.background,custom);
      assert.equal(await f.frame.locator('#stat-objects').evaluate(node=>getComputedStyle(node).color),custom.accent);
      await(await f.doc()).waitForFunction(()=>{
        const canvas=document.querySelector('#network-canvas'),orb=document.querySelector('.node-orb').getBoundingClientRect(),box=canvas.getBoundingClientRect(),ratio=canvas.width/box.width;
        const pixel=canvas.getContext('2d').getImageData(Math.round((orb.x+orb.width/2-box.x)*ratio),Math.round((orb.y+orb.height/2-box.y)*ratio),1,1).data;
        return pixel[0]>pixel[1]+15&&pixel[2]>pixel[1]+15;
      });
    }finally{await f.context.close();}
  });
  for (const colorScheme of ['light', 'dark']) await check(`${colorScheme}: both 2D and 3D follow the resolved platform theme`, async () => {
    const f = await fixture({ colorScheme });
    try {
      const colors=[];
      for (const view of ['3d', '2d']) {
        await f.mode(view);
        await (await f.doc()).waitForFunction(theme => document.querySelector('#orbit-app').dataset.theme === theme, colorScheme);
        const value=await palette(f); colors.push(value.background);
        assert.ok(colorScheme === 'light' ? value.luminance > .7 : value.luminance < .08, JSON.stringify(value));
        assert.ok(value.contrast >= 4.5, `Unreadable labels: ${JSON.stringify(value)}`);
        await f.page.waitForTimeout(1500);
        await f.page.screenshot({ path: resolve(output, `${colorScheme}-${view}.png`) });
      }
      assert.equal(colors[0], colors[1], 'View changes must not change the theme');
    } finally { await f.context.close(); }
  });
  await check('live platform theme changes preserve search, selection, drawer and view, including explicit overrides', async () => {
    const f=await fixture();
    try {
      await f.mode('2d');
      await f.frame.getByRole('combobox', { name: '搜索本体' }).fill('业务伙伴');
      await expandSearchResult(f.frame, 'partner');
      for(const theme of ['dark','light','dark']) {
        await f.page.evaluate(value => window.setHostTheme(value), theme);
        await (await f.doc()).waitForFunction(value => document.querySelector('#orbit-app').dataset.theme === value, theme);
        assert.equal(await f.frame.locator('#ontology-search').inputValue(), '业务伙伴');
        assert.equal(await f.frame.locator('#drawer-title').innerText(), '业务伙伴');
        assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'false');
        assert.equal(await f.frame.locator('#orbit-app').getAttribute('data-mode'), '2d');
      }
      await f.page.emulateMedia({ colorScheme: 'dark' });
      await f.page.evaluate(() => window.setHostTheme('light'));
      await (await f.doc()).waitForFunction(() => document.querySelector('#orbit-app').dataset.theme === 'light');
      await (await f.doc()).waitForFunction(()=>[...document.querySelectorAll('.property-node')].every(node=>Number(node.style.opacity)>.95));
      await f.page.screenshot({ path: resolve(output, 'light-selection.png') });
      await f.page.reload({ waitUntil: 'networkidle' });
      await f.frame.locator('#drawer-title').filter({ hasText: '业务伙伴' }).waitFor();
      await (await f.doc()).waitForFunction(() => document.querySelector('#orbit-app').dataset.theme === 'dark');
    } finally { await f.context.close(); }
  });
  await check('standalone star map follows live OS theme changes in both views', async () => {
    const f=await fixture({ standalone: true });
    try {
      for(const view of ['3d','2d']) {
        await f.mode(view);
        for(const colorScheme of ['dark','light']) {
          await f.page.emulateMedia({ colorScheme });
          await f.page.waitForFunction(value => document.querySelector('#orbit-app').dataset.theme === value, colorScheme);
        }
      }
    } finally { await f.context.close(); }
  });
  await check('clicking empty space emits transient particles and preserves the model', async () => {
    const f=await fixture({ colorScheme: 'dark' });
    try {
      await f.page.waitForTimeout(2300);
      const doc=await f.doc(), baseline=await doc.evaluate(() => window.canvasDraws.lastArcs);
      await f.frame.locator('#network-canvas').click({ position: { x: 70, y: 200 } });
      await doc.waitForFunction(value => window.canvasDraws.lastArcs > value+35, baseline, { timeout: 1500 });
      await f.page.screenshot({ path: resolve(output, 'particle-burst.png') });
      assert.equal(await f.frame.locator('#stat-objects').innerText(), '3');
      assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'true');
    } finally { await f.context.close(); }
  });
  await check('idle particle playback does not repeatedly measure a settled selected layout',async()=>{
    const f=await fixture({colorScheme:'dark'});
    try {
      await f.mode('2d');
      await f.frame.getByRole('combobox',{name:'搜索本体'}).fill('业务伙伴');await expandSearchResult(f.frame, 'partner');
      await f.page.waitForTimeout(2600);
      const doc=await f.doc();
      await doc.evaluate(()=>{const original=Element.prototype.getBoundingClientRect;window.idleRectReads=0;Element.prototype.getBoundingClientRect=function(...args){window.idleRectReads++;return original.apply(this,args);};});
      const frames=await doc.evaluate(()=>window.canvasDraws.frames);
      await f.page.waitForTimeout(650);
      const result=await doc.evaluate(()=>({reads:window.idleRectReads,frames:window.canvasDraws.frames}));
      assert.equal(result.reads,0,'Settled ambient frames must reuse measured geometry');
      assert.ok(result.frames>frames+5,'Particles must keep playing without interaction');
    }finally{await f.context.close();}
  });
  await check('idle graph automatically emits a gentle particle pulse without a click',async()=>{
    const f=await fixture({colorScheme:'dark'});
    try {
      await f.mode('2d');
      await f.page.waitForTimeout(2500);
      const doc=await f.doc(),baseline=await doc.evaluate(()=>{window.canvasDraws.peak=window.canvasDraws.lastArcs;return window.canvasDraws.lastArcs;});
      await doc.waitForFunction(value=>window.canvasDraws.peak>=value+20,baseline,{timeout:7500});
      assert.equal(await f.frame.locator('#stat-objects').innerText(),'3');
    }finally{await f.context.close();}
  });
  await check('ontology nodes render as filled luminous spheres in both themes',async()=>{
    const f=await fixture({colorScheme:'dark',reducedMotion:'reduce'});
    try {
      const samples=await(await f.doc()).evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
        const ctx=canvas.getContext('2d'),material=window.createOrbitCosmos(ctx),samples=[];
        for(const theme of ['dark','light']) {
          material.setTheme(theme);ctx.clearRect(0,0,128,128);
          material.neuron({x:64,y:64,radius:30,time:0,seed:0,family:0,alpha:1});
          const pixels=ctx.getImageData(0,0,128,128).data;let inside=0,solid=0;
          for(let y=45;y<=83;y++)for(let x=45;x<=83;x++)if(Math.hypot(x-64,y-64)<19){inside++;if(pixels[(y*128+x)*4+3]>220)solid++;}
          samples.push({theme,coverage:solid/inside});
        }
        return samples;
      });
      for(const sample of samples)assert.ok(sample.coverage>.95,`Sphere body must be filled rather than sparse fibres: ${JSON.stringify(sample)}`);
    }finally{await f.context.close();}
  });
  await check('interactive objects have particle material rendered at their visible hit targets', async () => {
    const f=await fixture({colorScheme:'dark',reducedMotion:'reduce'});
    try {
      await f.mode('3d');
      const sampled=await(await f.doc()).evaluate(()=>{
        const canvas=document.querySelector('#network-canvas'),ctx=canvas.getContext('2d'),stage=canvas.getBoundingClientRect(),ratio=canvas.width/stage.width;
        return [...document.querySelectorAll('.ontology-node')].map(node=>{
          const orb=node.querySelector('.node-orb').getBoundingClientRect(),x=(orb.x+orb.width/2-stage.x)*ratio,y=(orb.y+orb.height/2-stage.y)*ratio;
          const pixels=ctx.getImageData(Math.round(x)-12,Math.round(y)-12,24,24).data;
          let bright=0;
          for(let i=0;i<pixels.length;i+=4)bright=Math.max(bright,(pixels[i]+pixels[i+1]+pixels[i+2])/3*pixels[i+3]/255);
          return {id:node.dataset.object,bright};
        });
      });
      assert.equal(sampled.length,3);
      for(const sample of sampled)assert.ok(sample.bright>95,`Particle body does not coincide with its ontology hit target: ${JSON.stringify(sample)}`);
    } finally {await f.context.close();}
  });
  await check('reference fan layout keeps eighteen child rows separate and clickable', async () => {
    const f=await fixture({colorScheme:'dark',reducedMotion:'reduce'});
    try {
      const model=createOntologySeed();
      for(let index=0;index<18;index++)model.working.objects.push({id:`fan-child-${index}`,key:`fan_child_${index}`,name:`参考扇出对象 ${index+1}`,parentId:'partner',description:'隔离视觉验收对象',identifier:'id',semanticRefs:[],lifecycle:[],properties:[]});
      await f.page.evaluate(value=>{localStorage.setItem('metaontoos-ontology-workbench-v2',JSON.stringify(value));window.dispatchEvent(new StorageEvent('storage',{key:'metaontoos-ontology-workbench-v2'}));},model);
      await f.frame.locator('#stat-objects').filter({hasText:/^21$/}).waitFor();
      await f.frame.getByRole('combobox',{name:'搜索本体'}).fill('业务伙伴');
      await expandSearchResult(f.frame, 'partner');
      await f.frame.locator('.child-node').nth(17).waitFor();
      await f.page.waitForTimeout(650);
      const rows=await f.frame.locator('.child-node').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {y:box.y,height:box.height};}).sort((a,b)=>a.y-b.y));
      for(let index=1;index<rows.length;index++)assert.ok(rows[index].y-rows[index-1].y>=rows[index-1].height+2,`Fan rows overlap: ${JSON.stringify(rows.slice(index-1,index+1))}`);
      await f.page.screenshot({path:resolve(output,'reference-dark-fan.png')});
      await f.frame.locator('[data-object="fan-child-9"]').click();
      assert.equal(await f.frame.locator('#drawer-title').innerText(),'参考扇出对象 10');
    } finally {await f.context.close();}
  });
  await check('dense overview particle centers select their own objects instead of transparent neighbors',async()=>{
    const f=await fixture({colorScheme:'dark',reducedMotion:'reduce',standalone:true});
    try {
      for(const mode of ['2d','3d']) {
        await f.mode(mode);
        const hits=await f.frame.locator('.ontology-node').evaluateAll(nodes=>nodes.map(node=>{
          const orb=node.querySelector('.node-orb').getBoundingClientRect(),x=orb.x+orb.width/2,y=orb.y+orb.height/2;
          const hit=document.elementFromPoint(x,y);
          return {id:node.dataset.object,hit:hit?.closest('[data-object]')?.dataset.object,part:hit?.className,x,y,hitBounds:hit?{x:hit.getBoundingClientRect().x,y:hit.getBoundingClientRect().y,width:hit.getBoundingClientRect().width,height:hit.getBoundingClientRect().height}:null};
        }));
        for(const hit of hits)assert.equal(hit.hit,hit.id,`${mode} particle hit intercepted: ${JSON.stringify(hit)}`);
      }
    }finally{await f.context.close();}
  });
  await check('short windows keep fan rows readable and let the last child scroll into view',async()=>{
    for(const viewport of [{width:1440,height:768},{width:1024,height:700}]) {
      const f=await fixture({...viewport,colorScheme:'dark',reducedMotion:'reduce'});
      try {
        const model=createOntologySeed();
        for(let index=0;index<18;index++)model.working.objects.push({id:`short-child-${index}`,key:`short_child_${index}`,name:`窄屏分支对象 ${index+1}`,parentId:'partner',description:'隔离视觉验收对象',identifier:'id',semanticRefs:[],lifecycle:[],properties:[]});
        await f.page.evaluate(value=>{localStorage.setItem('metaontoos-ontology-workbench-v2',JSON.stringify(value));window.dispatchEvent(new StorageEvent('storage',{key:'metaontoos-ontology-workbench-v2'}));},model);
        await f.frame.locator('#stat-objects').filter({hasText:/^21$/}).waitFor();
        await f.frame.getByRole('combobox',{name:'搜索本体'}).fill('业务伙伴');await expandSearchResult(f.frame, 'partner');
        await f.page.waitForTimeout(650);
        const rows=await f.frame.locator('.child-node:not([inert])').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {y:box.y,height:box.height};}).sort((a,b)=>a.y-b.y));
        for(let i=1;i<rows.length;i++)assert.ok(rows[i].y-rows[i-1].y>=rows[i-1].height+2,`Short-window rows overlap: ${JSON.stringify({viewport,rows:rows.slice(i-1,i+1)})}`);
        const box=await f.frame.locator('#network-canvas').boundingBox();await f.page.mouse.move(box.x+box.width*.6,box.y+box.height*.5);
        for(let i=0;i<3;i++)await f.page.mouse.wheel(0,400);
        await f.frame.locator('[data-object="short-child-17"]:not([inert])').waitFor();
        await f.page.screenshot({path:resolve(output,`fan-${viewport.width}x${viewport.height}.png`)});
        await f.frame.locator('[data-object="short-child-17"]').click();
        assert.equal(await f.frame.locator('#drawer-title').innerText(),'窄屏分支对象 18');
      }finally{await f.context.close();}
    }
  });
  await check('narrow graph keeps complete child and property rows inside the canvas',async()=>{
    for(const standalone of [false,true]) {
      const f=await fixture({width:335,colorScheme:'light',reducedMotion:'reduce',standalone});
      try {
        await f.frame.getByRole('combobox',{name:'搜索本体'}).fill(standalone?'业务事项':'业务伙伴');
        await expandSearchResult(f.frame, standalone?'work_item':'partner');
        await f.frame.getByRole('button',{name:'关闭清单',exact:true}).click();
        const bounds=await(await f.doc()).evaluate(()=>{
          const stage=document.querySelector('#graph-stage').getBoundingClientRect();
          return [...document.querySelectorAll('.child-node:not([inert]),.property-node:not([inert])')].map(node=>{const box=node.getBoundingClientRect();return {left:box.left-stage.left,right:box.right-stage.right};});
        });
        assert.ok(bounds.length);
        for(const box of bounds)assert.ok(box.left>=8&&box.right<=-8,`Graph row clipped at 335px: ${JSON.stringify(box)}`);
      }finally{await f.context.close();}
    }
  });
  async function keyboardFan() {
    const f=await fixture({width:1024,height:700,colorScheme:'dark',reducedMotion:'reduce'});
    const model=createOntologySeed();
    for(let index=0;index<18;index++)model.working.objects.push({id:`key-child-${index}`,key:`key_child_${index}`,name:`键盘分支对象 ${index+1}`,parentId:'partner',description:'隔离键盘验收对象',identifier:'id',semanticRefs:[],lifecycle:[],properties:[]});
    await f.page.evaluate(value=>{localStorage.setItem('metaontoos-ontology-workbench-v2',JSON.stringify(value));window.dispatchEvent(new StorageEvent('storage',{key:'metaontoos-ontology-workbench-v2'}));},model);
    await f.frame.locator('#stat-objects').filter({hasText:/^21$/}).waitFor();
    await f.frame.getByRole('combobox',{name:'搜索本体'}).fill('业务伙伴');await expandSearchResult(f.frame, 'partner');
    await f.frame.locator('[data-object="key-child-0"]:not([inert])').waitFor();
    return f;
  }
  await check('drawer PageDown scrolls its own list without paging the graph',async()=>{
    const f=await keyboardFan();
    try {
      const before=await f.frame.locator('#branch-caption').innerText();
      await f.frame.locator('.child-row').first().focus();await f.page.keyboard.press('PageDown');
      await(await f.doc()).waitForFunction(()=>document.querySelector('#drawer-body').scrollTop>50);
      assert.equal(await f.frame.locator('#branch-caption').innerText(),before);
    }finally{await f.context.close();}
  });
  await check('paging a focused graph row retains graph focus and permits paging back',async()=>{
    const f=await keyboardFan();
    try {
      const first=await f.frame.locator('#branch-caption').innerText();
      await f.frame.locator('[data-object="key-child-0"]').focus();await f.page.keyboard.press('PageDown');
      await f.frame.locator('[data-object="key-child-0"][inert]').waitFor({state:'attached'});
      assert.ok(await(await f.doc()).evaluate(()=>document.querySelector('#graph-stage').contains(document.activeElement)&&!document.activeElement.closest('[inert]')),'Paging must keep focus on an interactive graph item');
      await f.page.keyboard.press('PageUp');
      await(await f.doc()).waitForFunction(value=>document.querySelector('#branch-caption').textContent===value,first);
    }finally{await f.context.close();}
  });
  await check('reduced motion remains static when switching to 3D', async () => {
    const f=await fixture({ reducedMotion: 'reduce', colorScheme: 'dark' });
    try {
      assert.equal(await f.frame.locator('#orbit-app').getAttribute('data-mode'), '2d');
      await f.mode('3d');
      assert.equal(await f.frame.locator('#orbit-app').getAttribute('data-reduced'), 'true');
      await f.page.waitForTimeout(2100);
      const doc=await f.doc(), count=await doc.evaluate(() => window.canvasDraws.frames);
      await f.page.waitForTimeout(250);
      assert.equal(await doc.evaluate(() => window.canvasDraws.frames), count, 'Static mode must stop scheduling frames');
    } finally { await f.context.close(); }
  });
  await check('390px: both themes and modes retain usable search, statistics and drawer', async () => {
    const f=await fixture({ width: 390 });
    try {
      for(const colorScheme of ['dark','light']) {
        await f.page.emulateMedia({ colorScheme });
        await (await f.doc()).waitForFunction(value => document.querySelector('#orbit-app').dataset.theme === value, colorScheme);
        for(const view of ['2d','3d']) {
          await f.mode(view);
          const size=await (await f.doc()).evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
          assert.ok(size.scroll <= size.width);
          await f.page.screenshot({ path: resolve(output, `mobile-${colorScheme}-${view}.png`) });
        }
      }
      await f.frame.getByRole('combobox', { name: '搜索本体' }).fill('业务伙伴');
      await expandSearchResult(f.frame, 'partner');
      await f.frame.getByRole('button', { name: '关闭清单', exact: true }).click();
      assert.equal(await f.frame.locator('#insight-drawer').getAttribute('aria-hidden'), 'true');
    } finally { await f.context.close(); }
  });
  if(process.env.ORBIT_EFFECTS_HOST_RUNTIME) await check('official dsh host serves the built client and follows live OS theme in all four combinations', async () => {
    const runtimeFile=resolve(process.env.ORBIT_EFFECTS_HOST_RUNTIME),runtime=JSON.parse(await readFile(runtimeFile,'utf8'));
    const client=await readFile(resolve(dirname(runtimeFile),'plugin/client.js'),'utf8');
    const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',locale:'zh-CN'});
    let served=false;
    const writes=[];
    try {
      await context.route('**/metaontoos-platform/recognition-session',route=>route.fulfill({contentType:'application/json',body:'{"bound":true}'}));
      // Read-only fixtures isolate visuals from business data and saved preferences.
      await context.route('**/api/settings/describe', async route=>{
        const response=await route.fetch(),body=await response.json();
        const theme=body.result.value.namespaces.find(item=>item.ns==='ui-theme');
        assert.ok(theme);theme.value={...theme.value,preference:'system'};
        if(theme.user)theme.user={...theme.user,preference:'system'};
        await route.fulfill({response,json:body});
      });
      let hostModel=createOntologySeed();
      await context.route('**/metaontoos-platform/ontology-api/model', route=>route.fulfill({contentType:'application/json',body:JSON.stringify({schemaVersion:1,source:'database',revision:1,updatedAt:new Date().toISOString(),model:hostModel})}));
      const page=await context.newPage();page.setDefaultTimeout(12000);
      page.on('pageerror',error=>errors.push(error.message));
      page.on('response',async response=>{if(response.url().includes('@metaontoos/platform-frontend/client.js'))served=(await response.text()).includes(client);});
      page.on('request',request=>{
        const path=new URL(request.url()).pathname;
        if(request.method()!=='GET'&&(/\/ontology-api\//.test(path)||/^\/api\/settings\/(update|replace|mutate)$/.test(path)))writes.push(request.url());
      });
      await page.goto(runtime.entryUrl,{waitUntil:'networkidle'});
      await page.getByRole('button',{name:'进入本地预览',exact:true}).click();
      await page.locator('.moo-auth-layer').waitFor({state:'hidden'});
      await dismissNativeSetup(page);
      const frame=page.frameLocator('[data-testid="platform-home-orbit"]');
      await frame.locator('#stat-objects').filter({hasText:/^3$/}).waitFor();
      const doc=async()=>await(await page.locator('[data-testid="platform-home-orbit"]').elementHandle()).contentFrame();
      for(const colorScheme of ['dark','light']) {
        await page.emulateMedia({colorScheme});
        await(await doc()).waitForFunction(theme=>document.querySelector('#orbit-app').dataset.theme===theme,colorScheme);
        for(const mode of ['3d','2d']) {
          if(await frame.locator('#orbit-app').getAttribute('data-mode')!==mode)await frame.locator('#view-toggle').click();
          await page.waitForTimeout(1600);
          await page.screenshot({path:resolve(output,`host-${colorScheme}-${mode}.png`)});
          assert.equal(await frame.locator('#orbit-app').getAttribute('data-theme'),colorScheme);
          const graphColors=await frame.locator('#orbit-app').evaluate(app=>({background:getComputedStyle(app).backgroundColor,accent:getComputedStyle(document.querySelector('#stat-objects')).color}));
          assert.deepEqual(graphColors,{background:colorScheme==='dark'?'rgb(16, 16, 15)':'rgb(246, 247, 249)',accent:colorScheme==='dark'?'rgb(216, 184, 113)':'rgb(8, 126, 164)'},'The hosted graph must use the platform canvas and accent tokens');
        }
      }
      hostModel=createOntologySeed();
      for(let index=0;index<18;index++)hostModel.working.objects.push({id:`fan-child-${index}`,key:`fan_child_${index}`,name:`参考扇出对象 ${index+1}`,parentId:'partner',description:'隔离视觉验收对象',identifier:'id',semanticRefs:[],lifecycle:[],properties:[]});
      await page.setViewportSize({width:2796,height:1290});
      await page.emulateMedia({colorScheme:'dark'});
      await page.reload({waitUntil:'networkidle'});
      await dismissNativeSetup(page);
      await frame.locator('#stat-objects').filter({hasText:/^21$/}).waitFor();
      await frame.getByRole('combobox',{name:'搜索本体'}).fill('业务伙伴');
      await expandSearchResult(frame, 'partner');
      if(await frame.locator('#orbit-app').getAttribute('data-mode')!=='3d')await frame.locator('#view-toggle').click();
      await frame.locator('.child-node').nth(17).waitFor();
      await page.waitForTimeout(1300);
      await page.screenshot({path:resolve(output,'reference-viewport-dark.png')});
      await page.emulateMedia({colorScheme:'light'});
      await(await doc()).waitForFunction(()=>document.querySelector('#orbit-app').dataset.theme==='light');
      await frame.locator('#view-toggle').click();
      await page.waitForTimeout(1000);
      await page.screenshot({path:resolve(output,'reference-viewport-light.png')});
      await page.setViewportSize({width:1440,height:1000});
      hostModel=createOntologySeed();
      await page.reload({waitUntil:'networkidle'});
      await dismissNativeSetup(page);
      await frame.locator('#stat-objects').filter({hasText:/^3$/}).waitFor();
      await frame.getByRole('combobox',{name:'搜索本体'}).fill('业务伙伴');
      await expandSearchResult(frame, 'partner');
      assert.equal(await frame.locator('#drawer-title').innerText(),'业务伙伴');
      await frame.getByRole('button',{name:'关闭清单',exact:true}).click();
      await page.setViewportSize({width:390,height:844});
      await page.waitForTimeout(500);
      await page.screenshot({path:resolve(output,'host-mobile.png')});
      assert.ok(served,'The real host must serve this exact built client');assert.deepEqual(writes,[]);
      const latest=JSON.parse(await readFile(runtimeFile,'utf8'));
      assert.equal(latest.pid,runtime.pid);assert.equal(latest.prototypeDigest,runtime.prototypeDigest);
      await writeFile(resolve(output,'host-receipt.json'),JSON.stringify({origin:runtime.origin,pid:runtime.pid,clientSha256:createHash('sha256').update(client).digest('hex'),servedClientMatches:served,settingsAndBusinessWrites:writes,prototypeDigest:runtime.prototypeDigest},null,2));
    } finally {await context.close();}
  });
} finally {
  const after=await fingerprints();
  const report={ at: new Date().toISOString(), scope: 'Actual OrbitHome and registerPlatformTheme, isolated browser, local seed model, no business API or saved-settings writes', passed: checks.filter(c=>c.ok).length, failed: checks.filter(c=>!c.ok).length, checks, errors, externalRequests: network, before, after, sourceStable: JSON.stringify(before)===JSON.stringify(after) };
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, errors, externalRequests: network.length, sourceStable: report.sourceStable }));
  if(report.failed || errors.length || network.length || !report.sourceStable) process.exitCode=1;
}
