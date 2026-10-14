const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),{createHash}=require('node:crypto');
const {chromium}=require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..'),output=path.join(root,'verification/object-creation');
const modelKey='metaontoos-ontology-workbench-v2',draftKey='metaontoos-ontology-object-drafts-v1';
const files=['index.html','assets/prototype.css','assets/ontology-workbench.css','assets/ontology-object-creation.css','assets/dsh-embed.css','assets/module-catalog.js','assets/semantic-state.js','assets/application-state.js','assets/application-flow-reference.js','assets/ontology-state.js','assets/ontology-forms.js','assets/ontology-inspection.js','assets/ontology-workbench.js','assets/ontology-object-drafts.js','assets/ontology-object-creation.js','assets/dsh-embed.js','tests/ontology-object-creation-browser.cjs'];
const report={label:'本体对象全屏四步创建与创建草稿箱',generatedAt:new Date().toISOString(),checks:[],pageErrors:[],consoleErrors:[],resourceErrors:[],externalRequests:[],limitations:['数据、角色与发布均为本地原型模拟。','创建草稿独立存储，完成创建后仅加入模型草稿；没有写入企业记录或发布模型。']};
let browser,server,origin;
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async file=>[file,createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')])));
const model=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'null')||window.OntologyState.createDemo(),modelKey);
const box=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'null'),draftKey);
const input=(page,name)=>page.locator('#object-creation-form [name='+name+']');
const action=(page,name)=>page.locator('#object-creation-drawer [data-create-action='+name+']');
const step=page=>page.locator('.creation-step[aria-current=step]').getAttribute('data-step');
async function settled(page){await page.locator('#object-creation-drawer').evaluate(async node=>{await Promise.all(node.getAnimations().map(animation=>animation.finished.catch(()=>{})));});}
async function start(page){await page.locator('.object-rail-heading [data-action=edit]').click();await page.locator('#object-creation-backdrop').waitFor({state:'visible'});await settled(page);}
async function next(page){const n=Number(await step(page));await page.locator('.creation-footer [data-create-action=step][data-step="'+(n+1)+'"]').click();assert.equal(await step(page),String(n+1),'Next blocked: '+await page.locator('#creation-errors').textContent());}
async function named(page,name='示例设备对象',key='wizard_equipment'){await input(page,'name').fill(name);await input(page,'key').fill(key);}
async function ready(page,name='示例设备对象',key='wizard_equipment'){await start(page);await named(page,name,key);await next(page);await input(page,'parentId').selectOption('work-item');await input(page,'identifier').fill('以设备编号统一识别对象');await next(page);await next(page);}
async function close(page){await page.locator('.creation-header [data-create-action=close]').click();await page.locator('#object-creation-backdrop').waitFor({state:'hidden'});}
async function inbox(page){await page.locator('[data-action=object-drafts]').click();await page.locator('#object-creation-title').waitFor();assert.match(await page.locator('#object-creation-title').textContent(),/草稿箱/);}
async function noOverflow(page){const widths=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,drawer:document.querySelector('#object-creation-drawer').scrollWidth}));assert.ok(widths.document<=widths.viewport+1,JSON.stringify(widths));assert.ok(widths.drawer<=widths.viewport+1,JSON.stringify(widths));}
async function check(name,work,viewport={width:1776,height:1180}){
  const context=await browser.newContext({viewport,locale:'zh-CN',timezoneId:'Asia/Shanghai'}),page=await context.newPage();page.setDefaultTimeout(5000);
  page.on('pageerror',error=>report.pageErrors.push({name,error:error.message}));page.on('console',event=>{if(event.type()==='error')report.consoleErrors.push({name,error:event.text()});});page.on('response',response=>{if(response.status()>=400)report.resourceErrors.push({name,url:response.url(),status:response.status()});});
  await page.route('**/*',route=>{const url=route.request().url();if(/^https?:/.test(url)&&new URL(url).origin!==origin){report.externalRequests.push({name,url});return route.abort();}return route.continue();});
  try{await page.goto(origin+'/index.html#ONTO/ONTO-01',{waitUntil:'networkidle'});await work(page,context);report.checks.push({name,status:'passed'});process.stdout.write('PASS '+name+'\n');}
  catch(error){report.checks.push({name,status:'failed',error:error.message});await page.screenshot({path:path.join(output,'failure-'+report.checks.length+'.png'),animations:'disabled'}).catch(()=>{});process.stdout.write('FAIL '+name+': '+error.message+'\n');}
  finally{await context.close();}
}
async function cases(){
  await check('full screen four steps autosave unfinished creation and resume after reload',async page=>{
    const before=await model(page);await start(page);
    const bounds=await page.locator('#object-creation-drawer').evaluate(node=>{const r=node.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,top:r.top,viewport:innerWidth,viewportHeight:innerHeight};});
    assert.equal(bounds.width,bounds.viewport);assert.equal(bounds.height,bounds.viewportHeight);assert.equal(bounds.left,0);assert.equal(bounds.top,0);assert.equal(await page.locator('.creation-step').count(),4);
    await input(page,'name').fill('示例设备（未完成）');assert.equal((await box(page)).drafts[0].status,'draft');assert.deepEqual((await model(page)).working,before.working);assert.deepEqual((await model(page)).releases,before.releases);
    await page.screenshot({path:path.join(output,'desktop.png'),animations:'disabled'});await close(page);assert.equal(await page.locator('[data-object-draft-count]').textContent(),'1');
    await page.screenshot({path:path.join(output,'directory.png'),animations:'disabled'});await page.reload({waitUntil:'networkidle'});await inbox(page);assert.match(await page.locator('.creation-draft-list').textContent(),/示例设备（未完成）/);
    await page.screenshot({path:path.join(output,'draft-box.png'),animations:'disabled'});await action(page,'resume').click();assert.equal(await input(page,'name').inputValue(),'示例设备（未完成）');assert.equal(await input(page,'key').inputValue(),'');await close(page);
  });
  await check('four step completion creates one organized model draft with fixed semantic references',async page=>{
    const before=await model(page);await start(page);await named(page);await next(page);await input(page,'parentId').selectOption('work-item');await input(page,'identifier').fill('设备编号');await next(page);
    await input(page,'lifecycle').fill('在用，停用');await page.locator('[data-semantic-id=partner]').check();await page.locator('[data-version-for=partner]').selectOption('1.0');await next(page);assert.match(await page.locator('.creation-review').textContent(),/业务事项/);
    await page.screenshot({path:path.join(output,'review.png'),animations:'disabled'});await action(page,'complete').click();await page.locator('#object-creation-backdrop').waitFor({state:'hidden'});
    const after=await model(page),created=after.working.objects.find(object=>object.key==='wizard_equipment');assert.ok(created);assert.equal(after.working.objects.length,before.working.objects.length+1);assert.equal(created.parentId,'work-item');assert.equal(created.identifier,'设备编号');assert.deepEqual(created.lifecycle,['在用','停用']);assert.deepEqual(created.semanticRefs,[{semanticId:'partner',version:'1.0'}]);assert.deepEqual(created.properties,[]);
    assert.deepEqual(after.releases,before.releases);assert.deepEqual(after.sources,before.sources);assert.equal((await box(page)).drafts[0].status,'completed');assert.equal(await page.locator('[data-object-draft-count]').textContent(),'0');assert.match(await page.locator('.object-heading').textContent(),/示例设备对象/);assert.equal(await page.locator('[data-testid="tree-'+created.id+'"]').getAttribute('aria-level'),'2');
  });
  await check('required fields duplicates and backward edits block completion but remain saved drafts',async page=>{
    await start(page);await page.locator('.creation-footer [data-step="2"]').click();assert.equal(await step(page),'1');assert.match(await page.locator('#creation-errors').textContent(),/名称|标识/);
    await named(page,'验证中的对象','partner');await page.locator('.creation-footer [data-step="2"]').click();assert.match(await page.locator('#creation-errors').textContent(),/标识已存在/);
    await input(page,'key').fill('validation_object');await next(page);await input(page,'identifier').fill('');await page.locator('.creation-footer [data-step="3"]').click();assert.equal(await step(page),'2');assert.match(await page.locator('#creation-errors').textContent(),/身份说明/);
    await input(page,'identifier').fill('业务编号');await next(page);await input(page,'lifecycle').fill('active，active');await page.locator('.creation-footer [data-step="4"]').click();assert.equal(await step(page),'3');assert.match(await page.locator('#creation-errors').textContent(),/状态不能重复/);
    await input(page,'lifecycle').fill('active，inactive');await next(page);await page.locator('.creation-step[data-step="1"]').click();await input(page,'name').fill('');await page.locator('.creation-step[data-step="4"]').click();assert.equal(await step(page),'1');assert.equal((await box(page)).drafts[0].data.name,'');assert.equal((await model(page)).working.objects.length,3);await close(page);
  });
  await check('draft inbox supports multiple drafts search removal and recovery',async page=>{
    await start(page);await input(page,'name').fill('示例草稿甲');await action(page,'inbox').click();await action(page,'new').click();await input(page,'name').fill('示例草稿乙');await action(page,'inbox').click();assert.equal(await page.locator('.creation-draft-card').count(),2);
    const first=(await box(page)).drafts.find(draft=>draft.data.name==='示例草稿甲');await page.locator('[data-draft-id="'+first.id+'"] [data-create-action=remove]').click();await page.locator('#confirm-dialog [data-choice=yes]').click();assert.equal(await page.locator('.creation-draft-card').count(),1);
    await page.locator('[data-create-action=inbox-tab][data-tab=removed]').click();assert.match(await page.locator('.creation-draft-list').textContent(),/示例草稿甲/);await action(page,'restore').click();await page.locator('[data-create-action=inbox-tab][data-tab=draft]').click();assert.equal(await page.locator('.creation-draft-card').count(),2);
    await page.locator('#creation-inbox-search').fill('草稿甲');assert.equal(await page.locator('.creation-draft-card').count(),1);assert.equal((await model(page)).working.objects.length,3);await close(page);
  });
  await check('storage failure retains current input and closes only after a successful draft save',async page=>{
    await start(page);await page.evaluate(key=>{window.originalDraftSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,value){if(k===key)throw new DOMException('Test quota','QuotaExceededError');return window.originalDraftSet.call(this,k,value);};},draftKey);
    await input(page,'name').fill('保存失败仍保留的示例输入');assert.match(await page.locator('#creation-save-state').textContent(),/暂未保存/);assert.equal(await page.evaluate(()=>window.OntologyObjectCreation.hasUnsavedChanges()),true);
    await action(page,'close').click();assert.equal(await page.locator('#object-creation-backdrop').isVisible(),true);assert.equal(await input(page,'name').inputValue(),'保存失败仍保留的示例输入');
    await page.evaluate(()=>{Storage.prototype.setItem=window.originalDraftSet;});await action(page,'inbox').click();assert.match(await page.locator('.creation-draft-list').textContent(),/保存失败仍保留的示例输入/);await close(page);
  });
  await check('model save failure keeps fourth step creation draft and retries without duplicate objects',async page=>{
    await page.locator('#review-panel > summary').click();await page.locator('#save-failure').check();await ready(page);await action(page,'complete').click();assert.equal(await step(page),'4');assert.match(await page.locator('#creation-errors').textContent(),/模拟模型保存失败/);assert.equal((await model(page)).working.objects.length,3);assert.equal((await box(page)).drafts[0].status,'draft');
    await close(page);await page.locator('#save-failure').uncheck();await inbox(page);await action(page,'resume').click();assert.equal(await step(page),'4');await action(page,'complete').click();await page.locator('#object-creation-backdrop').waitFor({state:'hidden'});assert.equal((await model(page)).working.objects.filter(object=>object.key==='wizard_equipment').length,1);
  });
  await check('model changes during creation require review and preserve other workspace edits',async page=>{
    await page.evaluate(key=>localStorage.setItem(key,JSON.stringify(window.OntologyState.createDemo())),modelKey);await page.reload({waitUntil:'networkidle'});await ready(page);
    await page.evaluate(key=>{const current=JSON.parse(localStorage.getItem(key));current.working.objects[0].description='另一页面更新的示例说明';localStorage.setItem(key,JSON.stringify(current));},modelKey);
    await action(page,'complete').click();assert.match(await page.locator('#creation-errors').textContent(),/模型草稿已更新/);assert.equal((await model(page)).working.objects.length,3);await action(page,'complete').click();await page.locator('#object-creation-backdrop').waitFor({state:'hidden'});
    assert.equal((await model(page)).working.objects[0].description,'另一页面更新的示例说明');assert.equal((await model(page)).working.objects.length,4);
  });
  await check('concurrent draft edits preserve latest saved input and allow an independent copy',async(page,context)=>{
    await start(page);await named(page,'页面甲初始输入','concurrent_draft');await close(page);await inbox(page);await action(page,'resume').click();
    const other=await context.newPage();await other.goto(origin+'/index.html',{waitUntil:'networkidle'});await inbox(other);await action(other,'resume').click();await input(other,'name').fill('页面乙已保存输入');
    await input(page,'name').fill('页面甲待保留输入');assert.match(await page.locator('#creation-errors').textContent(),/另一页面/);assert.equal((await box(page)).drafts[0].data.name,'页面乙已保存输入');await action(page,'save-copy').click();
    const records=(await box(page)).drafts;assert.equal(records.length,2);assert.ok(records.some(draft=>draft.data.name==='页面乙已保存输入'));assert.ok(records.some(draft=>draft.data.name==='页面甲待保留输入'));assert.equal((await model(page)).working.objects.length,3);
  });
  await check('read only users can view existing creation drafts without modifying them',async page=>{
    await start(page);await input(page,'name').fill('供只读查看的示例草稿');await close(page);const before=await box(page);await page.locator('#review-panel > summary').click();await page.locator('#demo-role').selectOption('viewer');assert.equal(await page.locator('.object-rail-heading [data-action=edit]').isDisabled(),true);
    await inbox(page);assert.equal(await action(page,'new').isDisabled(),true);assert.equal(await action(page,'remove').isDisabled(),true);await action(page,'resume').click();assert.equal(await input(page,'name').isDisabled(),true);assert.equal(await input(page,'name').inputValue(),'供只读查看的示例草稿');await close(page);assert.deepEqual(await box(page),before);
  });
  await check('unavailable semantic pins remain explicit until user removes the invalid reference',async page=>{
    await ready(page);await close(page);await page.evaluate(key=>{const current=JSON.parse(localStorage.getItem(key));current.drafts[0].data.semanticRefs=[{semanticId:'partner',version:'999'}];current.drafts[0].step=3;localStorage.setItem(key,JSON.stringify(current));},draftKey);
    await inbox(page);await action(page,'resume').click();assert.equal(await page.locator('[data-version-for=partner]').inputValue(),'999');await input(page,'lifecycle').fill('有效，停用');assert.equal((await box(page)).drafts[0].data.semanticRefs[0].version,'999');await page.locator('.creation-footer [data-step="4"]').click();assert.match(await page.locator('#creation-errors').textContent(),/固定发布版本不可用/);
    await page.locator('[data-semantic-id=partner]').uncheck();await next(page);assert.equal((await box(page)).drafts[0].data.semanticRefs.length,0);await close(page);
  });
  await check('unreadable draft storage reports failure and preserves the original stored content',async page=>{
    await page.evaluate(key=>localStorage.setItem(key,'{invalid-existing-draft-data'),draftKey);await page.reload({waitUntil:'networkidle'});assert.equal(await page.locator('[data-object-draft-count]').textContent(),'—');await inbox(page);assert.match(await page.locator('#object-creation-drawer').textContent(),/草稿箱暂不可读取/);assert.equal(await action(page,'new').isDisabled(),true);await close(page);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),draftKey),'{invalid-existing-draft-data');
  });
  await check('mobile full screen wizard maintains focus steps scrolling and resumable child organization',async page=>{
    await page.locator('#object-list .object-item[data-id=work-item]').click();await page.locator('.object-heading [data-action=create-child]').click();await settled(page);await named(page,'手机子对象示例','mobile_child_example');await next(page);assert.equal(await input(page,'parentId').inputValue(),'work-item');
    const bounds=await page.locator('#object-creation-drawer').evaluate(node=>{const r=node.getBoundingClientRect();return {width:r.width,height:r.height,viewport:innerWidth,viewportHeight:innerHeight};});assert.equal(bounds.width,bounds.viewport);assert.equal(bounds.height,bounds.viewportHeight);await noOverflow(page);
    await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.dataset.createAction),'step');await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'关闭创建抽屉');
    await page.screenshot({path:path.join(output,'mobile.png'),animations:'disabled'});await page.keyboard.press('Escape');await page.locator('#object-creation-backdrop').waitFor({state:'hidden'});assert.equal(await page.locator('.object-item.active').getAttribute('data-id'),'work-item');
    await inbox(page);await action(page,'resume').click();assert.equal(await step(page),'2');assert.equal(await input(page,'parentId').inputValue(),'work-item');await noOverflow(page);await close(page);
  },{width:390,height:844});
  await check('embedded creation drafts are saved view state and recover after frame reload',async page=>{
    await page.goto(origin+'/index.html?embed=dsh&center=ONTO&page=objects',{waitUntil:'networkidle'});await start(page);await named(page,'嵌入创建草稿示例','embedded_draft_example');await next(page);assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false);
    await page.reload({waitUntil:'networkidle'});await inbox(page);await action(page,'resume').click();assert.equal(await step(page),'2');assert.equal((await box(page)).drafts[0].data.name,'嵌入创建草稿示例');await close(page);
  });
}
(async()=>{
  await fs.mkdir(output,{recursive:true});server=http.createServer(async(req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}try{const contents=await fs.readFile(file),type={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'}[path.extname(file)]||'text/plain';res.writeHead(200,{'content-type':type,'cache-control':'no-store'});res.end(contents);}catch(_){res.writeHead(404);res.end('Not found');}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({headless:true});report.sourceBefore=await hashes();await cases();report.sourceAfter=await hashes();report.sourceChanged=JSON.stringify(report.sourceBefore)!==JSON.stringify(report.sourceAfter);report.passed=report.checks.filter(check=>check.status==='passed').length;report.failed=report.checks.length-report.passed;report.ok=report.failed===0&&!report.sourceChanged&&!report.pageErrors.length&&!report.consoleErrors.length&&!report.resourceErrors.length&&!report.externalRequests.length;
})().catch(error=>{report.ok=false;report.fatalError=error.message;process.stdout.write('FATAL '+error.message+'\n');}).finally(async()=>{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');process.stdout.write(JSON.stringify({ok:report.ok,passed:report.passed,failed:report.failed,pageErrors:report.pageErrors.length,consoleErrors:report.consoleErrors.length,resourceErrors:report.resourceErrors.length,externalRequests:report.externalRequests.length})+'\n');process.exitCode=report.ok?0:1;});
