import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'..'),repository=resolve(root,'../..'),require=createRequire(import.meta.url);
const {chromium}=require(resolve(repository,'docs/prototypes/tests/browser-runtime.cjs'));
const output=resolve(process.env.ORBIT_LAYOUT_REPORT_DIR||resolve(root,'verification/orbit-layout/latest'));
await mkdir(output,{recursive:true});
const files=['index.html','orbit.css','orbit-effects.js','orbit.js'],sha=value=>createHash('sha256').update(value).digest('hex');
const contents=Object.fromEntries(await Promise.all(files.map(async file=>[file,await readFile(resolve(repository,'docs/prototypes/orbit',file))])));
const before=Object.fromEntries(files.map(file=>[file,sha(contents[file])]));
const objects=[];
const add=(id,name,parentId='')=>objects.push({id,key:id.replaceAll('-','_'),name,parentId,index:objects.length,description:'600 本体布局隔离样本',lifecycle:[],properties:[{id:'id',key:'id',name:'标识',type:'文本',required:true,identifier:true}]});
for(let group=0;group<6;group++){const rootId=`layout-${group}`;add(rootId,`主题 ${group+1}`);for(let category=0;category<9;category++){const parent=`${rootId}-${category}`;add(parent,`分类 ${group+1}-${category+1}`,rootId);for(let leaf=0;leaf<10;leaf++)add(`${parent}-${leaf}`,`对象 ${group+1}-${category+1}-${leaf+1}`,parent);}}
const model={status:'ready',source:'layout-fixture',objects,relations:[]};
const browser=await chromium.launch({headless:true}),checks=[],errors=[];
async function fixture(mode,width=1440,theme='dark'){
 const context=await browser.newContext({viewport:{width,height:width<600?844:950},colorScheme:theme,reducedMotion:'reduce',locale:'zh-CN'});
 await context.addInitScript(model=>{window.MetaOntoOSOrbitInput=model;const proto=CanvasRenderingContext2D.prototype,clear=proto.clearRect,curve=proto.bezierCurveTo;window.layoutCurves=0;window.lastLayoutCurves=0;proto.clearRect=function(...args){if(this.canvas.id==='network-canvas'){window.lastLayoutCurves=window.layoutCurves;window.layoutCurves=0;}return clear.apply(this,args);};proto.bezierCurveTo=function(...args){if(this.canvas.id==='network-canvas')window.layoutCurves++;return curve.apply(this,args);};},model);
 await context.route('http://orbit-layout.test/**',route=>{const name=new URL(route.request().url()).pathname==='/'?'index.html':basename(new URL(route.request().url()).pathname);return route.fulfill({contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html',body:contents[name]||''});});
 const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`http://orbit-layout.test/#view=${mode}`,{waitUntil:'networkidle'});await page.locator('#stat-objects').filter({hasText:/^600$/}).waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 return{page,context};
}
async function check(name,action){if(process.env.ORBIT_LAYOUT_FILTER&&!name.includes(process.env.ORBIT_LAYOUT_FILTER))return;let f;try{f=await action();checks.push({name,ok:true});console.log('PASS '+name);}catch(error){checks.push({name,ok:false,error:error.message});console.error('FAIL '+name+': '+error.message);}finally{await f?.context.close();}}
async function scenario(name,config,fn){await check(name,async()=>{const f=await fixture(...config);try{await fn(f.page);await f.page.screenshot({path:resolve(output,`${name}.png`)});return f;}catch(error){await f.page.screenshot({path:resolve(output,`${name}-failure.png`)}).catch(()=>{});await f.context.close();throw error;}});}
try{
 for(const theme of ['dark','light'])await scenario(`atomic-core-and-orbits-${theme}`,['3d',1440,theme],async page=>{
  const value=await page.evaluate(()=>{const stage=document.querySelector('#graph-stage').getBoundingClientRect();return{limit:Math.min(stage.width,stage.height)*.12,roots:[...document.querySelectorAll('.root-node .node-orb')].map(orb=>{const box=orb.getBoundingClientRect();return Math.hypot(box.x+box.width/2-stage.x-stage.width/2,box.y+box.height/2-stage.y-stage.height/2);})};});
  assert.ok(value.roots.every(distance=>distance<value.limit),`Root ontologies must form the atomic nucleus: ${JSON.stringify(value)}`);
  const core=await page.locator('.node-orb').evaluateAll(nodes=>{const stage=document.querySelector('#graph-stage').getBoundingClientRect(),limit=Math.min(stage.width,stage.height)*.30;return{limit,farthest:Math.max(...nodes.map(node=>{const box=node.getBoundingClientRect();return Math.hypot(box.x+box.width/2-stage.x-stage.width/2,box.y+box.height/2-stage.y-stage.height/2);}))};});
  assert.ok(core.farthest<core.limit,`All ontology particles should belong to the central sphere: ${JSON.stringify(core)}`);
  assert.ok(await page.evaluate(()=>window.layoutCurves)<100,'Atomic overview must not draw the entire hierarchy as a hairball');
 });
 for(const theme of ['dark','light'])for(const width of [1440,390])await scenario(`knowledge-graph-${width}-${theme}`,['2d',width,theme],async page=>{
  const collision=await page.locator('.ontology-node .node-orb').evaluateAll(orbs=>{const points=orbs.map(orb=>{const box=orb.getBoundingClientRect();return{x:box.x+box.width/2,y:box.y+box.height/2,r:box.width*.46};});let overlaps=0;for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)if(Math.hypot(points[i].x-points[j].x,points[i].y-points[j].y)<points[i].r+points[j].r)overlaps++;return{count:points.length,overlaps};});
  assert.equal(collision.count,600);assert.equal(collision.overlaps,0,`Knowledge graph particles overlap: ${JSON.stringify(collision)}`);
  const names=await page.locator('.node-name').evaluateAll(nodes=>nodes.filter(node=>getComputedStyle(node).opacity!=='0'&&getComputedStyle(node).visibility!=='hidden').length);
  assert.ok(names<=80,`600 names must not be drawn over each other (${names})`);
  const shape=await page.locator('.node-orb').evaluateAll(nodes=>{const centers=nodes.map(node=>{const box=node.getBoundingClientRect();return{x:box.x+box.width/2,y:box.y+box.height/2};}),xs=centers.map(p=>p.x),ys=centers.map(p=>p.y);return{width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};});
  assert.ok(shape.width/shape.height>.88&&shape.width/shape.height<1.12,`The whole knowledge network must form one circle: ${JSON.stringify(shape)}`);
  await page.getByRole('button',{name:'放大图谱',exact:true}).click();await page.getByRole('button',{name:'适应画布',exact:true}).click();
 });
 await scenario('knowledge-zoom-pan-and-fit',['2d'],async page=>{
  const orb=page.locator('[data-object="layout-0"] .node-orb'),before=await orb.boundingBox();
  await page.getByRole('button',{name:'放大图谱',exact:true}).click();await page.waitForTimeout(120);
  assert.ok((await orb.boundingBox()).width>before.width*1.2,'Zoom must enlarge graph particles');
  await page.getByRole('button',{name:'适应画布',exact:true}).click();
  const from={x:110,y:130};await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(from.x+160,from.y+80,{steps:6});await page.mouse.up();
  const moved=await orb.boundingBox();assert.ok(moved.x>before.x+150&&moved.y>before.y+70,'Free camera must pan the world');
  await page.getByRole('button',{name:'适应画布',exact:true}).click();
  await page.waitForFunction(expected=>{const box=document.querySelector('[data-object="layout-0"] .node-orb').getBoundingClientRect();return Math.abs(box.x-expected.x)<2&&Math.abs(box.y-expected.y)<2;},before);
 });
 await scenario('knowledge-search-focus-and-expand',['2d'],async page=>{
  await page.getByRole('combobox',{name:'搜索本体'}).fill('layout_3_4');await page.locator('[data-result="layout-3-4"]').click();
  assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'true');
  await page.waitForFunction(()=>{const a=document.querySelector('[data-object="layout-3-4"] .node-orb').getBoundingClientRect(),b=document.querySelector('#graph-stage').getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<3&&Math.abs(a.y+a.height/2-b.y-b.height/2)<3;});
  await page.locator('[data-object="layout-3-4"] .node-orb').click();assert.equal(await page.locator('.child-node').count(),10);
 });
 await scenario('knowledge-fit-after-search',['2d'],async page=>{
  const orb=page.locator('[data-object="layout-0"] .node-orb'),before=await orb.boundingBox();
  await page.getByRole('combobox',{name:'搜索本体'}).fill('layout_3_4');await page.locator('[data-result="layout-3-4"]').click();
  await page.getByRole('button',{name:'适应画布',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#orbit-app').dataset.phase==='overview');
  assert.equal(await page.getByRole('combobox',{name:'搜索本体'}).inputValue(),'layout_3_4','Fit should preserve the typed search');
  await page.waitForFunction(expected=>{const box=document.querySelector('[data-object="layout-0"] .node-orb').getBoundingClientRect();return Math.abs(box.x-expected.x)<2&&Math.abs(box.y-expected.y)<2;},before);
 });
}finally{
 const after=Object.fromEntries(await Promise.all(files.map(async file=>[file,sha(await readFile(resolve(repository,'docs/prototypes/orbit',file)))])));
 const report={at:new Date().toISOString(),scope:'Exact graph sources; synthetic 600-object hierarchy; no business writes',checks,passed:checks.filter(check=>check.ok).length,failed:checks.filter(check=>!check.ok).length,errors,before,after,sourceStable:JSON.stringify(before)===JSON.stringify(after)};
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,failed:report.failed,errors,sourceStable:report.sourceStable}));if(report.failed||errors.length||!report.sourceStable)process.exitCode=1;
}
