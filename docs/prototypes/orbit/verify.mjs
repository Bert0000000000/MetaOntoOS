import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const base = process.env.ORBIT_PREVIEW_URL || 'http://127.0.0.1:8786/docs/prototypes/orbit/';
const out = path.resolve(import.meta.dirname,'verification');
await mkdir(out,{recursive:true});
const browser = await chromium.launch({headless:true});
const results = [], errors = [];
async function check(name, action) {
  try { await action(); results.push({name,ok:true}); }
  catch(error) {results.push({name,ok:false,error:error.message});throw error;}
}
const page = await browser.newPage({viewport:{width:1440,height:950},deviceScaleFactor:1});
async function setView(page,mode) {
  if(await page.locator('#orbit-app').getAttribute('data-mode')!==mode) await page.getByRole('button',{name:mode==='2d'?'切换到2D视图':'切换到3D视图',exact:true}).click();
}
page.on('pageerror',error=>errors.push(error.message));
page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
try {
  await page.goto(base,{waitUntil:'networkidle'});
  await page.waitForFunction(()=>[...document.querySelectorAll('.ontology-node')].every(node=>Number(node.style.opacity)>.2));
  await check('首屏展示全部24个本体与同源统计',async()=>{
    assert.equal(await page.locator('.ontology-node').count(),24);
    assert.equal(await page.locator('#stat-objects').innerText(),'24');
    assert.equal(await page.locator('#stat-relations').innerText(),'12');
    assert.equal(await page.locator('#stat-properties').innerText(),'108');
    assert.equal(await page.locator('#hierarchy-count').innerText(),'20');
    assert.equal(await page.locator('#orbit-app').getAttribute('data-mode'),'3d');
    assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'true');
  });
  await check('无页面标题，只保留一个模式切换控件',async()=>{
    assert.equal(await page.locator('h1,.app-bar,.explorer-heading').count(),0);
    assert.equal(await page.locator('.explorer > button').count(),1);
    assert.equal(await page.locator('#motion-toggle,#replay,.zoom-controls').count(),0);
    assert.equal(await page.getByRole('button',{name:'切换到2D视图',exact:true}).count(),1);
  });
  await check('搜索底部居中，统计固定右上',async()=>{
    const search=await page.locator('.search-wrap').boundingBox(),stats=await page.locator('.model-stats').boundingBox();
    assert.ok(Math.abs(search.x+search.width/2-720)<2);
    assert.ok(search.y>800&&search.y+search.height<940);
    assert.ok(stats.x>1000&&stats.y<40&&stats.x+stats.width<=1440);
  });
  await page.waitForTimeout(750);
  await page.screenshot({path:path.join(out,'3d-overview.png'),fullPage:true});
  await check('拖拽实际改变3D节点投影',async()=>{
    const before=await page.locator('[data-object="customer"]').boundingBox();
    const box=await page.locator('#network-canvas').boundingBox();
    await page.mouse.move(box.x+35,box.y+180);await page.mouse.down();
    await page.mouse.move(box.x+180,box.y+230,{steps:10});await page.mouse.up();
    await page.waitForFunction(old=>{const box=document.querySelector('[data-object="customer"]').getBoundingClientRect();return Math.hypot(box.x-old.x,box.y-old.y)>40;},before);
  });
  await check('搜索定位并展开父本体与直属下级',async()=>{
    await page.getByRole('combobox',{name:'搜索本体'}).fill('业务事项');
    await page.locator('[data-result="work_item"]').click();
    await page.waitForFunction(()=>document.querySelector('#drawer-title').textContent==='业务事项');
    assert.equal(await page.locator('.child-row').count(),5);
    assert.equal(await page.locator('.child-node').count(),5);
    assert.equal(await page.locator('.property-node').count(),0);
    assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'false');
    assert.equal(await page.locator('#graph-breadcrumb').innerText(),'全部本体\n/\n业务事项');
  });
  await page.waitForFunction(()=>document.querySelector('#graph-stage').clientWidth<1100);
  await page.waitForTimeout(800);
  await page.screenshot({path:path.join(out,'3d-children.png'),fullPage:true});
  await check('切换2D保留搜索、选中对象与抽屉',async()=>{
    await setView(page,'2d');
    assert.equal(await page.locator('#ontology-search').inputValue(),'业务事项');
    assert.equal(await page.locator('#drawer-title').innerText(),'业务事项');
    assert.equal(await page.locator('.child-node').count(),5);
    assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'false');
  });
  await check('继续下钻订单，显示第二级路径',async()=>{
    await page.locator('[data-child="order"]').click();
    assert.equal(await page.locator('.child-row').count(),2);
    assert.match(await page.locator('#graph-breadcrumb').innerText(),/业务事项[\s\S]*订单/);
  });
  await check('下钻后父级保留在画布左侧并可反向选择',async()=>{
    await page.waitForTimeout(650);
    const parent=page.locator('.ancestor-node[data-object="work_item"]'),current=page.locator('.selected-node');
    assert.equal(await parent.getAttribute('aria-hidden'),'false');
    const a=await parent.boundingBox(),b=await current.boundingBox();
    assert.ok(a.x+a.width/2<b.x+b.width/2);
    assert.ok(Math.abs(a.y+a.height/2-b.y-b.height/2)<3);
    await parent.click();
    assert.equal(await page.locator('#drawer-title').innerText(),'业务事项');
    assert.equal(await page.locator('.child-node').count(),5);
    assert.equal(await page.locator('.ancestor-node').count(),0);
    await page.locator('.child-node[data-object="order"]').click();
  });
  await check('末级本体展开5个自身属性',async()=>{
    await page.locator('[data-child="sales_order"]').click();
    assert.equal(await page.locator('.property-node').count(),5);
    assert.equal(await page.locator('.attribute-row').count(),5);
    assert.equal(await page.locator('.child-node').count(),0);
    assert.match(await page.locator('#drawer-summary').innerText(),/末级本体/);
    assert.equal(await page.locator('#drawer-tabs button').count(),1);
  });
  await check('三级父子路径全部可点击，当前居中，属性在右',async()=>{
    await page.waitForTimeout(650);
    assert.equal(await page.locator('.ancestor-node').count(),2);
    assert.equal(await page.locator('.ancestor-node[data-object="order"] .node-level').innerText(),'父级');
    const root=await page.locator('.ancestor-node[data-object="work_item"]').boundingBox(),parent=await page.locator('.ancestor-node[data-object="order"]').boundingBox(),current=await page.locator('.selected-node').boundingBox(),property=await page.locator('.property-node').first().boundingBox(),stage=await page.locator('#graph-stage').boundingBox();
    assert.ok(root.x+root.width/2<parent.x+parent.width/2&&parent.x+parent.width/2<current.x+current.width/2);
    assert.ok(current.x+current.width/2<property.x+property.width/2);
    assert.ok(Math.abs((current.x+current.width/2-stage.x)/stage.width-.5)<.08);
  });
  await check('属性节点打开抽屉并高亮对应属性',async()=>{
    await page.getByRole('button',{name:'关闭清单',exact:true}).click();
    await page.locator('[data-property="amount"]').click();
    assert.equal(await page.locator('[data-attribute="amount"]').getAttribute('class'),'attribute-row is-active');
    assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'false');
  });
  await page.waitForFunction(()=>document.querySelector('#graph-stage').clientWidth<1100);
  await page.waitForTimeout(850);
  await page.screenshot({path:path.join(out,'2d-properties.png'),fullPage:true});
  await check('快速切换模式保留末级和属性状态',async()=>{
    for (const mode of ['3d','2d','3d','2d']) await setView(page,mode);
    assert.equal(await page.locator('#drawer-title').innerText(),'销售订单');
    assert.equal(await page.locator('.property-node').count(),5);
    assert.equal(await page.locator('.attribute-row.is-active').count(),1);
    assert.equal(await page.locator('.ancestor-node').count(),2);
  });
  await check('3D中同样支持从祖先节点重新下钻',async()=>{
    await setView(page,'3d');
    await page.locator('.ancestor-node[data-object="work_item"]').click();
    assert.equal(await page.locator('#drawer-title').innerText(),'业务事项');
    await page.locator('.child-node[data-object="order"]').click();
    assert.equal(await page.locator('.ancestor-node').count(),1);
    await page.locator('.child-node[data-object="sales_order"]').click();
    assert.equal(await page.locator('.ancestor-node').count(),2);
    await page.waitForTimeout(800);
    await page.screenshot({path:path.join(out,'3d-parent-chain.png'),fullPage:true});
    await setView(page,'2d');
  });
  await check('Esc关闭抽屉后逐层返回父本体',async()=>{
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'true');
    assert.equal(await page.locator('#drawer-title').innerText(),'销售订单');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#drawer-title').innerText(),'订单');
  });
  await check('返回总览与空搜索可恢复',async()=>{
    await page.getByRole('button',{name:'全部本体',exact:true}).click();
    await page.getByRole('combobox',{name:'搜索本体'}).fill('不存在的本体');
    assert.match(await page.locator('#search-results').innerText(),/没有匹配/);
    await page.getByRole('combobox',{name:'搜索本体'}).fill('');
    assert.equal(await page.locator('#ontology-search').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.ontology-node[tabindex="0"]').count(),24);
    assert.equal(await page.locator('#insight-drawer').getAttribute('aria-hidden'),'true');
  });
  await page.waitForFunction(()=>document.querySelector('[data-object="customer"]').style.opacity>.98);
  await page.waitForTimeout(700);
  await page.screenshot({path:path.join(out,'2d-overview.png'),fullPage:true});
  await check('搜索支持方向键与回车选中',async()=>{
    await page.getByRole('combobox',{name:'搜索本体'}).fill('客户');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    assert.equal(await page.locator('#drawer-title').innerText(),'客户');
  });
  const mobile = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  mobile.on('pageerror',error=>errors.push(error.message));
  await check('手机与减少动态默认2D静态，页面不横向溢出',async()=>{
    await mobile.goto(base,{waitUntil:'networkidle'});
    assert.equal(await mobile.locator('#orbit-app').getAttribute('data-mode'),'2d');
    assert.equal(await mobile.locator('#orbit-app').getAttribute('data-reduced'),'true');
    assert.equal(await mobile.locator('.explorer > button').count(),1);
    const size=await mobile.evaluate(()=>({viewport:innerWidth,body:document.documentElement.scrollWidth}));
    assert.ok(size.body<=size.viewport,JSON.stringify(size));
    await mobile.getByRole('combobox',{name:'搜索本体'}).fill('客户');
    await mobile.locator('[data-result="customer"]').click();
    assert.equal(await mobile.locator('#drawer-title').innerText(),'客户');
    assert.equal(await mobile.locator('#graph-stage').evaluate(element=>element.inert),true);
    await mobile.getByRole('button',{name:'关闭清单',exact:true}).click();
    assert.equal(await mobile.locator('#graph-stage').evaluate(element=>element.inert),false);
    assert.equal(await mobile.locator('.property-node').count(),5);
    await mobile.screenshot({path:path.join(out,'mobile-2d-properties.png'),fullPage:true});
  });
  await mobile.close();
  await check('浏览器无脚本或资源错误',async()=>assert.deepEqual(errors,[]));
  await check('2D画布绘制关系和珍珠球',async()=>{
    await page.getByRole('button',{name:'全部本体',exact:true}).click();
    await page.getByRole('combobox',{name:'搜索本体'}).fill('');
    await page.waitForTimeout(800);
    const alpha=await page.locator('#network-canvas').evaluate(element=>{
      const context=element.getContext('2d'),pixel=context.getImageData(Math.floor(element.width/2),Math.floor(element.height/2),1,1).data;
      return pixel[3];
    });
    assert.ok(alpha>200,'珍珠球中心应有实际绘制内容');
  });
  await check('减少动态默认静态，唯一模式开关可主动进入3D',async()=>{
    const explicit=await browser.newPage({viewport:{width:1000,height:800},reducedMotion:'reduce'});
    await explicit.goto(base,{waitUntil:'networkidle'});
    await setView(explicit,'3d');
    assert.equal(await explicit.locator('#orbit-app').getAttribute('data-reduced'),'false');
    assert.equal(await explicit.getByRole('button',{name:'切换到2D视图',exact:true}).count(),1);
    const before=await explicit.locator('[data-object="customer"]').getAttribute('style');
    await explicit.waitForFunction(old=>document.querySelector('[data-object="customer"]').getAttribute('style')!==old,before);
    await explicit.close();
  });
} catch(error) {
  console.error(error.message);
  await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});
  process.exitCode=1;
} finally {
  await writeFile(path.join(out,'report.json'),JSON.stringify({url:base,at:new Date().toISOString(),scope:'Local independent example prototype only',passed:results.filter(item=>item.ok).length,failed:results.filter(item=>!item.ok).length,results,errors},null,2));
  console.log(JSON.stringify({passed:results.filter(item=>item.ok).length,failed:results.filter(item=>!item.ok).length,results,errors}));
  await browser.close();
}
