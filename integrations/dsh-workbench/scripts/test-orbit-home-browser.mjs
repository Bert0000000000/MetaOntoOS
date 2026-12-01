import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { dismissNativeSetup } from './browser-support.mjs';
import { createOntologySeed } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
const platformDir=process.env.METAONTOOS_PLATFORM_DIR||'.local/platform';
const runtimeFile=process.env.METAONTOOS_RUNTIME_FILE||resolve(root,platformDir,'runtime.json');
const runtime=JSON.parse(await readFile(runtimeFile,'utf8'));
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const out=process.env.METAONTOOS_BROWSER_OUTPUT||resolve(root,'verification/orbit-home');await mkdir(out,{recursive:true});
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const client=await readFile(resolve(root,platformDir,'plugin/client.js'),'utf8');
const report={at:new Date().toISOString(),origin:runtime.origin,pid:runtime.pid,prototypeDigest:runtime.prototypeDigest,clientSha256:sha(client),checks:[],errors:[],resourceErrors:[],source:'isolated browser; explicit read-only HTTP model fixture for home presentation; no database mutation or LLM calls'};
const clean=message=>String(message).split(runtime.entryUrl).join('[private entry]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi,'$1[redacted]');
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai'}),page=await context.newPage();
// The client-only host has no recognition binding service. Keep this unrelated
// session write inside the isolated fixture instead of calling a live backend.
await context.route('**/metaontoos-platform/recognition-session',route=>route.fulfill({contentType:'application/json',body:'{"bound":true}'}));
// The home suite varies model shapes for visualization; persistence is tested separately against PostgreSQL.
await context.route('**/metaontoos-platform/ontology-api/model',async route=>{
  const raw=await page.evaluate(()=>localStorage.getItem('metaontoos-ontology-workbench-v2'));
  let value;try{value=raw===null?createOntologySeed():JSON.parse(raw);}catch{return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'本体模型暂时无法读取。'})});}
  await route.fulfill({contentType:'application/json',body:JSON.stringify({schemaVersion:1,source:'database',revision:1,updatedAt:new Date().toISOString(),model:value})});
});
await context.route('**/metaontoos-platform/ontology-api/drafts',route=>route.fulfill({contentType:'application/json',body:'[]'}));
page.setDefaultTimeout(12000);
page.on('pageerror',error=>report.errors.push(clean(error.message)));
page.on('response',response=>{if(response.status()>=400)report.resourceErrors.push({path:new URL(response.url()).pathname,status:response.status()});});
const orbit=()=>page.frameLocator('[data-testid="platform-home-orbit"]');
const frame=async()=>await(await page.locator('[data-testid="platform-home-orbit"]').elementHandle()).contentFrame();
async function check(name,action){try{await action();report.checks.push({name,ok:true});console.log('PASS '+name);}catch(error){report.checks.push({name,ok:false,error:clean(error.message)});await page.screenshot({path:resolve(out,'failure.png'),fullPage:true}).catch(()=>{});throw error;}}
async function home(){await page.getByTestId('metaontoos-home').click();await orbit().locator('#stat-objects').waitFor();}
async function save(state){await(await frame()).evaluate(value=>localStorage.setItem('metaontoos-ontology-workbench-v2',JSON.stringify(value)),state);await page.evaluate(()=>document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed')));}
async function expandSearchResult(id){
  await orbit().locator(`[data-result="${id}"]`).click();
  assert.equal(await orbit().locator('#insight-drawer').getAttribute('aria-hidden'),'true','搜索结果只定位，不展开详情');
  assert.equal(await orbit().locator('.selected-node').count(),0,'搜索定位不能保留已展开对象');
  await orbit().locator(`[data-object="${id}"] .node-orb`).click();
}
try {
  await page.goto(runtime.entryUrl,{waitUntil:'domcontentloaded'});
  // A fresh native profile shows its onboarding above the platform login; close it first.
  await dismissNativeSetup(page);
  // The fresh fixture must enter preview; configuration and React can finish after navigation.
  await page.getByRole('button',{name:'进入本地预览',exact:true}).click();
  await page.locator('.moo-auth-layer').waitFor({state:'hidden'});
  await dismissNativeSetup(page);
  if(await page.getByTestId('metaontoos-home').count())await page.getByTestId('metaontoos-home').click();
  await page.getByTestId('platform-home').waitFor();
  await check('隔离HTTP模型fixture展示3个初始对象、2条关系和9个属性',async()=>{
    await orbit().locator('#stat-objects').filter({hasText:'3'}).waitFor();
    assert.equal(await orbit().locator('.ontology-node').count(),3);
    assert.equal(await orbit().locator('#stat-relations').innerText(),'2');assert.equal(await orbit().locator('#stat-properties').innerText(),'9');
    assert.equal(await page.locator('.moo-home__welcome,.moo-home__metric-grid').count(),0);
    assert.equal(await orbit().locator('h1').count(),0);assert.equal(await orbit().locator('#view-toggle').count(),1);assert.equal(await orbit().locator('#motion-toggle').count(),1);
  });
  await page.waitForTimeout(850);await page.screenshot({path:resolve(out,'desktop-initial.png'),fullPage:true});
  const fixture=createOntologySeed(),parent=fixture.working.objects.find(object=>object.key==='work_item').id;
  const property=(id,name,type)=>({id,key:id,name,type,required:true,origin:'platform',description:''});
  fixture.working.objects.push({id:'home-order',key:'home_order',name:'首页测试订单',parentId:parent,description:'本轮隔离核验',identifier:'id',semanticRefs:[],lifecycle:['active','inactive'],properties:[property('id','标识','string')]},
    {id:'home-sale',key:'home_sale',name:'首页测试销售订单',parentId:'home-order',description:'隔离核验末级',identifier:'id',semanticRefs:[],lifecycle:[],properties:[property('id','标识','string'),property('amount','订单金额','number')]},
    {id:'home-purchase',key:'home_purchase',name:'首页测试采购订单',parentId:'home-order',description:'隔离核验末级',identifier:'id',semanticRefs:[],lifecycle:[],properties:[property('id','标识','string'),property('amount','采购金额','number')]});
  fixture.working.relations.push({id:'home-rel',name:'参与测试订单',from:'partner',to:'home-order',direction:'forward'});
  await check('跨文档保存的模型更新到首页，未采用固定24对象示例',async()=>{
    await save(fixture);await orbit().locator('#stat-objects').filter({hasText:'6'}).waitFor();
    assert.equal(await orbit().locator('.ontology-node').count(),6);assert.equal(await orbit().locator('#stat-relations').innerText(),'3');assert.equal(await orbit().locator('#stat-properties').innerText(),'14');
  });
  await check('按当前模型搜索、下钻和父级直接返回',async()=>{
    await orbit().getByRole('combobox',{name:'搜索本体'}).fill('首页测试订单');await expandSearchResult('home-order');
    assert.equal(await orbit().locator('.child-node').count(),2);
    await orbit().locator('.child-node[data-object="home-sale"]').click();
    assert.equal(await orbit().locator('.property-node').count(),2);assert.equal(await orbit().locator('.ancestor-node').count(),2);
    await orbit().locator('.ancestor-node[data-object="home-order"]').click();assert.equal(await orbit().locator('#drawer-title').innerText(),'首页测试订单');
  });
  await check('首页2D/3D开关保留选中的模型路径',async()=>{
    await orbit().getByRole('button',{name:'切换到2D视图',exact:true}).click();assert.equal(await orbit().locator('#drawer-title').innerText(),'首页测试订单');
    await orbit().getByRole('button',{name:'切换到3D视图',exact:true}).click();assert.equal(await orbit().locator('.ancestor-node').count(),1);
  });
  await check('保存更新保留选择、搜索和视图状态',async()=>{
    const update=structuredClone(fixture);update.working.objects.find(object=>object.id==='home-sale').name='已更新的销售订单';
    await save(update);await orbit().locator('.child-node[data-object="home-sale"] .node-name').filter({hasText:'已更新'}).waitFor();
    assert.equal(await orbit().locator('#drawer-title').innerText(),'首页测试订单');assert.equal(await orbit().locator('#ontology-search').inputValue(),'首页测试订单');assert.equal(await orbit().locator('#orbit-app').getAttribute('data-mode'),'3d');
  });
  await check('模型脚本慢加载时刷新仍保留对象、搜索和视图',async()=>{
    await page.route('**/metaontoos/assets/ontology-state.js',async route=>{await new Promise(resolve=>setTimeout(resolve,600));await route.continue();});
    await page.reload({waitUntil:'networkidle'});
    await dismissNativeSetup(page);
    if(await page.getByTestId('metaontoos-home').count())await page.getByTestId('metaontoos-home').click();
    await page.getByTestId('platform-home').waitFor();
    await orbit().locator('#stat-objects').filter({hasText:'6'}).waitFor();
    assert.equal(await orbit().locator('#drawer-title').innerText(),'首页测试订单');
    assert.equal(await orbit().locator('#ontology-search').inputValue(),'首页测试订单');
    assert.equal(await orbit().locator('#orbit-app').getAttribute('data-mode'),'3d');
    await page.unroute('**/metaontoos/assets/ontology-state.js');
    await dismissNativeSetup(page);
  });
  await page.waitForTimeout(650);await page.screenshot({path:resolve(out,'desktop-model.png'),fullPage:true});
  await check('详情管理入口进入真实对象目录，正式工作台没有原型跳转',async()=>{
    await orbit().getByRole('link',{name:'进入本体中心 ↗',exact:true}).click();
    await page.getByRole('button',{name:'既有建模'}).click();
    await page.getByTestId('ontology-frontend').waitFor();
    await page.getByRole('button',{name:'选择首页测试订单',exact:true}).waitFor();
    assert.equal(await page.locator('[data-metaontoos-main="ONTO"] iframe').count(),0);
    assert.equal(await page.getByRole('button',{name:/原型/}).count(),0);
    await home();assert.equal(await orbit().locator('#stat-objects').innerText(),'6');
  });
  await check('官方对话输入与搜索框保持可见且不重叠',async()=>{
    const create=page.getByRole('button',{name:'新建会话',exact:true}).first();await create.click();
    const workspace=page.getByRole('button',{name:'选择工作区',exact:true});await workspace.waitFor();
    if(await workspace.innerText()!=='默认工作区'){await workspace.click();try{await page.getByRole('menuitem',{name:'默认工作区',exact:true}).click({timeout:5000});}catch{/* default workspace stays active */}}
    await home();
    const dock=page.getByTestId('metaontoos-chat-dock');await dock.waitFor();
    await page.waitForTimeout(850);
    const frameBox=await page.locator('[data-testid="platform-home-orbit"]').boundingBox(),search=await orbit().locator('.search-wrap').boundingBox(),dockBox=await dock.boundingBox();
    assert.ok(search.y+search.height<=dockBox.y+2,JSON.stringify({frame:frameBox,search,dock:dockBox}));
    const input=dock.locator('textarea,[contenteditable="true"],.cm-content').first();await input.waitFor();
    await input.fill('首页星图核验草稿，未发送');
    assert.match(await input.innerText().catch(()=>input.inputValue()),/首页星图核验/);
    await orbit().getByRole('combobox',{name:'搜索本体'}).fill('首页测试销售');
    assert.equal(await orbit().locator('#search-results').getAttribute('hidden'),null);
    await page.screenshot({path:resolve(out,'desktop-composer.png'),fullPage:true});
  });
  await check('有效空模型显示0，删除选中对象后返回总览',async()=>{
    const empty=structuredClone(fixture);for(const key of Object.keys(empty.working))empty.working[key]=[];
    await save(empty);await orbit().locator('#stat-objects').filter({hasText:'0'}).waitFor();
    assert.equal(await orbit().locator('.ontology-node').count(),0);assert.equal(await orbit().locator('#stat-properties').innerText(),'0');assert.equal(await orbit().locator('#insight-drawer').getAttribute('aria-hidden'),'true');
    assert.match(await orbit().locator('#graph-notice').innerText(),/尚无本体对象/);
  });
  await check('损坏保存显示暂无数据，恢复后正常读取',async()=>{
    await(await frame()).evaluate(()=>localStorage.setItem('metaontoos-ontology-workbench-v2','{broken'));await page.evaluate(()=>document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed')));await orbit().locator('#stat-objects').filter({hasText:'—'}).waitFor();
    assert.equal(await orbit().locator('.ontology-node').count(),0);assert.match(await orbit().locator('#graph-notice').innerText(),/业务服务暂不可用/);
    await save(fixture);await orbit().locator('#stat-objects').filter({hasText:'6'}).waitFor();
  });
  await check('包含标记的名称按文本显示，不执行HTML',async()=>{
    const escaped=structuredClone(fixture);escaped.working.objects[0].name='</script><img data-orbit-attack src=x>';
    await save(escaped);await orbit().locator('[data-object="partner"] .node-name').filter({hasText:'data-orbit-attack'}).waitFor();assert.equal(await orbit().locator('img[data-orbit-attack]').count(),0);
    await save(fixture);await orbit().locator('[data-object="partner"] .node-name').filter({hasText:'业务伙伴'}).waitFor();
  });
  await check('手机首页搜索、统计与抽屉仍可用，无横向溢出',async()=>{
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(500);
    const size=await(await frame()).evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(size.scroll<=size.width);
    await orbit().getByRole('combobox',{name:'搜索本体'}).fill('首页测试订单');await expandSearchResult('home-order');
    assert.equal(await orbit().locator('#drawer-title').innerText(),'首页测试订单');await orbit().getByRole('button',{name:'关闭清单',exact:true}).click();
    await page.screenshot({path:resolve(out,'mobile.png'),fullPage:true});
  });
  await check('账户入口、既有中心导航及服务快照保持可用',async()=>{
    await page.setViewportSize({width:1440,height:1000});await page.locator('.moo-home__account-trigger').click();assert.equal(await page.getByRole('button',{name:'退出预览',exact:true}).count(),1);
    await page.keyboard.press('Escape');await page.getByTestId('metaontoos-center-DATA').click();await page.locator('[data-metaontoos-main="DATA"]').waitFor();await home();
    const latest=JSON.parse(await readFile(runtimeFile,'utf8'));assert.equal(latest.pid,runtime.pid);assert.equal(latest.prototypeDigest,runtime.prototypeDigest);
    assert.equal(sha(await readFile(resolve(root,platformDir,'plugin/client.js'))),report.clientSha256);assert.deepEqual(report.errors,[]);
    // Both endpoints are intentionally unavailable in this isolated home-only
    // suite: the model fixture replaces the database API, and the ontology
    // kernel is not configured in CI. Any other failure still fails the check.
    const expectedUnavailable=new Set(['/metaontoos-platform/ontology-api/model','/metaontoos-platform/ontology-kernel-api/models']);
    assert.ok(report.resourceErrors.every(item=>item.status===503&&expectedUnavailable.has(item.path)),'非预期资源请求失败');
  });
} catch(error) {console.error(clean(error.message));process.exitCode=1;}
finally{report.passed=report.checks.filter(item=>item.ok).length;report.failed=report.checks.filter(item=>!item.ok).length;await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,failed:report.failed,errors:report.errors,resourceErrors:report.resourceErrors}));await browser.close();}
