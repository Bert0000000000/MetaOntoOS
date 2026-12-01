import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {dismissNativeSetup} from './browser-support.mjs';
import {createOntologySeed} from '../../../frontend/packages/workbench/src/services/ontology-service.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const runtime=JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE||resolve(root,'.local/platform/runtime.json'),'utf8'));
const config=JSON.parse(await readFile(resolve(root,'../../backend/.local/runtime-config.json'),'utf8'));
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const dbRequire=createRequire(resolve(root,'../../backend/package.json')),postgres=dbRequire('postgres');
const sql=postgres(config.databaseUrl,{max:2,prepare:false});
const output=resolve(root,'verification/ontology-persistence');await mkdir(output,{recursive:true});
const readbackOnly=process.argv.includes('--restart-readback');
const finalFixOnly=process.argv.includes('--final-fix-readback');
if(!readbackOnly&&process.env.CI!=='true'&&process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Mutating acceptance requires disposable CI or explicit METAONTOOS_ACCEPTANCE_MUTATIONS=true for this configured test workspace.');
const client=await readFile(resolve(root,'.local/platform/plugin/client.js'));
const hash=value=>createHash('sha256').update(value).digest('hex');
const ciFixture=process.env.CI==='true';
const report=readbackOnly?JSON.parse(await readFile(resolve(output,'report.json'),'utf8')):{generatedAt:new Date().toISOString(),origin:runtime.origin,databaseTarget:ciFixture?'disposable CI PostgreSQL fixture':'existing local Supabase PostgreSQL',clientSha256:hash(client),servedClientMatches:false,checks:[],pageErrors:[],modelRequests:[],limitations:['使用官方 dsh 授权的本地操作员工作区，不代表企业身份和多租户登录完成。',ciFixture?'CI 使用一次性 PostgreSQL 验证同一持久化链路，本机 Supabase 验收单独执行。':'实际定义及创建草稿通过 NestJS/Drizzle 保存到现有 Supabase PostgreSQL。','来源示例副本只在空验收工作区经明确导入；完整原生建模由独立ontology-modeling套件核验并使用其专属重启证明。','主题核验只对 settings.describe 使用只读系统主题 fixture，不写宿主设置或发送模型消息。']};
if(readbackOnly){report.restartClientSha256=hash(client);report.restartServedClientMatches=false;}
const browser=await chromium.launch({headless:true});const contexts=[];let page;
const prefix='/metaontoos-platform/ontology-api';
const clean=value=>String(value).split(runtime.entryUrl).join('[private entry URL]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi,'$1[redacted]');
async function check(name,run){try{await run();report.checks.push({name,status:'passed'});console.log('PASS '+name);}catch(error){report.checks.push({name,status:'failed',error:clean(error.message)});await page?.screenshot({path:resolve(output,'failure-'+report.checks.length+'.png')}).catch(()=>{});throw error;}}
async function open(){
  const context=await browser.newContext({viewport:{width:1440,height:980},locale:'zh-CN',timezoneId:'Asia/Shanghai'});contexts.push(context);
  await context.route('**/api/settings/describe',async route=>{const response=await route.fetch(),body=await response.json();const theme=body.result?.value?.namespaces?.find(item=>item.ns==='ui-theme');if(theme){theme.value={...theme.value,preference:'system'};if(theme.user)theme.user={...theme.user,preference:'system'};}await route.fulfill({response,json:body});});
  const current=await context.newPage();current.setDefaultTimeout(12000);
  current.on('pageerror',error=>report.pageErrors.push(clean(error.message)));
  current.on('request',request=>{if(request.method()==='POST'&&/\b(?:prompt|send-message|chat\/completions|responses)\b/.test(new URL(request.url()).pathname))report.modelRequests.push(new URL(request.url()).pathname);});
  current.on('response',async response=>{if(new URL(response.url()).pathname==='/plugins/'){const delivered=await response.body().catch(()=>Buffer.alloc(0));if(readbackOnly)report.restartServedClientMatches ||= delivered.includes(client);else report.servedClientMatches ||= delivered.includes(client);}});
  await current.goto(runtime.entryUrl,{waitUntil:'domcontentloaded'});await dismissNativeSetup(current);
  const preview=current.getByRole('button',{name:'进入本地预览',exact:true});if(await preview.isVisible())await preview.click();
  await dismissNativeSetup(current);if(await current.getByTestId('metaontoos-home').count())await current.getByTestId('metaontoos-home').click();await current.getByTestId('metaontoos-center-ONTO').click();await current.getByRole('button',{name:'既有建模'}).click();await current.getByTestId('ontology-frontend').waitFor();
  return {page:current,context};
}
async function api(current,path,method='GET',body){return await current.evaluate(async({path,method,body,prefix})=>{const response=await fetch(prefix+path,{method,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json()};},{path,method,body,prefix});}
async function model(current=page){const response=await api(current,'/model');assert.equal(response.status,200);assert.equal(response.body.source,'database');return response.body;}
async function drafts(current=page){const response=await api(current,'/drafts');assert.equal(response.status,200);return response.body;}
async function eventually(read,predicate,label){const deadline=Date.now()+12000;let value;while(Date.now()<deadline){value=await read();if(predicate(value))return value;await new Promise(resolve=>setTimeout(resolve,100));}assert.fail(label);}
async function dbDraft(id){return await sql.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;return (await tx`select payload from metaontoos_ontology.drafts where workspace_id=${config.workspaceId} and id=${id}`)[0]?.payload;});}
async function dbObject(id){return await sql.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;return (await tx`select definition from metaontoos_ontology.objects where workspace_id=${config.workspaceId} and id=${id}`)[0]?.definition;});}
const wizard=current=>current.getByTestId('object-creation');
const inbox=current=>current.getByTestId('object-draft-inbox');
const officialEditor=current=>current.locator('[data-conversation-content] [contenteditable="true"]:visible');
const chatDraft='本体持久化核验草稿，保留且未发送';
async function chatSession(current){
  await current.getByRole('button',{name:'新建会话',exact:true}).first().click();
  const workspace=current.getByRole('button',{name:'选择工作区',exact:true});await workspace.waitFor();
  if(await workspace.innerText()!=='默认工作区'){await workspace.click();try{await current.getByRole('menuitem',{name:'默认工作区',exact:true}).click({timeout:5000});}catch{/* default workspace stays active */}}
  await current.getByTestId('metaontoos-center-ONTO').click();await current.getByRole('button',{name:'既有建模'}).click();await current.getByTestId('ontology-frontend').waitFor();await officialEditor(current).waitFor();await officialEditor(current).fill(chatDraft);
}
async function create(current){await current.getByRole('button',{name:/^[+＋] 创建$/}).click();await wizard(current).waitFor();}
async function next(current){await wizard(current).getByRole('button',{name:'下一步',exact:true}).click();}
async function box(current){await current.getByRole('button',{name:/^查看草稿箱/}).click();await inbox(current).waitFor();}
async function closeBox(current){await inbox(current).locator('footer').getByRole('button',{name:'关闭草稿箱',exact:true}).click();await inbox(current).waitFor({state:'hidden'});}
async function selectObject(current,name){await current.getByPlaceholder('搜索本体对象').fill(name);await current.getByRole('button',{name:new RegExp('选择'+name)}).click();await current.getByRole('heading',{name,exact:true}).waitFor();}

try {
  const first=await open();page=first.page;
  if(finalFixOnly){
    const state=JSON.parse(await readFile(resolve(output,'state.json'),'utf8'));
    await check('实际属性类型选项与原型一致，日期和文本经API保存并数据库读回',async()=>{
      await selectObject(page,state.objectName);await page.getByRole('tab',{name:'属性',exact:true}).click();
      const edit=async()=>{await page.getByRole('row').filter({hasText:state.propertyKey}).getByRole('button',{name:'编辑',exact:true}).click();return page.getByRole('dialog',{name:'编辑属性',exact:true});};
      let dialog=await edit();const types=await dialog.getByLabel('业务类型',{exact:true}).locator('option').evaluateAll(options=>options.map(option=>option.value));
      assert.deepEqual(types,['string','number','boolean','date','enum','reference']);
      await dialog.getByLabel('业务类型',{exact:true}).selectOption('date');await dialog.getByRole('button',{name:'保存本体草稿',exact:true}).click();await dialog.waitFor({state:'hidden'});
      assert.equal((await dbObject(state.objectId)).properties.find(property=>property.key===state.propertyKey).type,'date');
      dialog=await edit();await dialog.getByLabel('业务类型',{exact:true}).selectOption('string');await dialog.getByRole('button',{name:'保存本体草稿',exact:true}).click();await dialog.waitFor({state:'hidden'});
      assert.equal((await dbObject(state.objectId)).properties.find(property=>property.key===state.propertyKey).type,'string');
    });
    await check('实际草稿箱按最近保存排序，搜索保持正确且不修改草稿',async()=>{
      const loaded=page.waitForResponse(response=>new URL(response.url()).pathname===prefix+'/drafts'&&response.request().method()==='GET');await box(page);
      const saved=await(await loaded).json();const expected=saved.filter(draft=>draft.status==='draft').sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(draft=>draft.id);
      assert.deepEqual(await inbox(page).locator('[data-draft-id]').evaluateAll(cards=>cards.map(card=>card.dataset.draftId)),expected);
      await inbox(page).getByPlaceholder('搜索对象名称或标识').fill(state.draftName);assert.equal(await inbox(page).locator('[data-draft-id]').count(),1);
      assert.equal(await inbox(page).locator('[data-draft-id]').getAttribute('data-draft-id'),state.draftId);
      await inbox(page).getByPlaceholder('搜索对象名称或标识').fill('');await page.screenshot({path:resolve(output,'inbox.png')});await closeBox(page);
      await selectObject(page,state.objectName);await page.screenshot({path:resolve(output,'directory.png')});
    });
  }else if(readbackOnly){
    const state=JSON.parse(await readFile(resolve(output,'state.json'),'utf8'));
    const restart=JSON.parse(await readFile(resolve(output,'restart-proof.json'),'utf8'));assert.notEqual(restart.beforePid,restart.afterPid);
    await check('业务服务重启后，新浏览器从数据库读回对象、属性和创建草稿',async()=>{
      const saved=await model();const object=saved.model.working.objects.find(item=>item.id===state.objectId);assert.equal(object?.key,state.objectKey);assert.ok(object.properties.some(item=>item.key===state.propertyKey));
      const direct=await dbObject(state.objectId);assert.equal(direct.key,state.objectKey);assert.ok(direct.properties.some(item=>item.key===state.propertyKey));
      await box(page);await inbox(page).locator(`[data-draft-id="${state.draftId}"]`).getByRole('button',{name:'继续创建',exact:true}).click();await wizard(page).waitFor();
      assert.equal(await wizard(page).locator('[name="name"]').inputValue(),state.draftName);assert.equal((await dbDraft(state.draftId)).data.name,state.draftName);
      await page.screenshot({path:resolve(output,'restart-resume.png')});
      await wizard(page).getByRole('button',{name:'保存并返回草稿箱',exact:true}).click();await closeBox(page);
      await selectObject(page,state.objectName);await page.screenshot({path:resolve(output,'directory.png')});
      assert.equal(await page.evaluate(()=>localStorage.getItem('metaontoos-ontology-frontend-v1')),null);
    });
    report.serviceRestartReadback=true;report.restartVerifiedAt=new Date().toISOString();
  } else {
    const suffix=randomUUID().slice(0,8),name='演示设备 '+suffix,key='demo_equipment_'+suffix.replaceAll('-','_');
    let record,completionRevision,objectId,unfinished;
    await check('正式本体直接挂载，API授权拒绝且数据库为空时无自动示例写入',async()=>{
      assert.equal(await page.getByTestId('ontology-frontend').locator('iframe').count(),0);
      const unauthorized=await fetch(runtime.origin+prefix+'/model');assert.equal(unauthorized.status,401);
      const saved=await model();assert.equal(saved.source,'database');
      if(saved.revision===0){assert.equal(saved.model.working.objects.length,0);assert.equal((await drafts()).length,0);}
      await chatSession(page);
      assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(),1);
    });
    await check('验收工作区显式初始化示例定义，正式目录不提供原型数据导入',async()=>{
      const saved=await model();
      if(saved.revision===0&&(await drafts()).length===0){const sample=createOntologySeed();sample.exampleData=true;const imported=await api(page,'/import','POST',{model:sample,revision:0});assert.equal(imported.status,200);await page.getByRole('button',{name:'刷新目录',exact:true}).click();await eventually(()=>model(),value=>value.revision>0,'验收工作区初始化未提交');}
      assert.equal(await page.locator('.moo-object-storage-banner').count(),0);
      assert.equal(await page.getByRole('combobox',{name:'编辑模式',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'导入原型工作副本',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:/原型/}).count(),0);
      assert.equal(await page.locator('[data-metaontoos-reference]').count(),0);
      await page.getByRole('button',{name:/^[+＋] 创建$/}).waitFor();await page.getByPlaceholder('搜索本体对象').waitFor();
      assert.equal(await page.getByRole('button',{name:'对象目录',exact:true}).count(),1);
      await page.screenshot({path:resolve(output,'directory-initial.png')});
    });
    await check('第一步自动保存实际草稿，直接数据库读回名称标识说明',async()=>{
      await create(page);await wizard(page).locator('[name="name"]').fill(name);await wizard(page).locator('[name="key"]').fill(key);await wizard(page).locator('[name="description"]').fill('示例定义：由浏览器经业务API写入并读回。');
      record=await eventually(()=>drafts(),items=>items.some(item=>item.data.key===key),'创建输入未保存到服务');record=record.find(item=>item.data.key===key);
      const stored=await dbDraft(record.id);assert.equal(stored.data.name,name);assert.equal(stored.step,1);
      await page.screenshot({path:resolve(output,'step-1.png')});
    });
    await check('挂载后的四步流程隔离背景并约束键盘焦点',async()=>{
      assert.equal(await wizard(page).getAttribute('aria-modal'),'true');
      await page.evaluate(()=>document.querySelector('.moo-ontology-background button')?.focus());
      assert.ok(await wizard(page).evaluate(element=>element.contains(document.activeElement)));
      const controls=wizard(page).locator('button:enabled:visible,input:enabled:visible,select:enabled:visible,textarea:enabled:visible');
      await controls.last().focus();await page.keyboard.press('Tab');
      assert.ok(await wizard(page).evaluate(element=>element.contains(document.activeElement)));
      await wizard(page).getByRole('button',{name:'关闭创建本体对象'}).focus();await page.keyboard.press('Shift+Tab');
      assert.ok(await wizard(page).evaluate(element=>element.contains(document.activeElement)));
      assert.equal(await page.locator('.moo-ontology-background').evaluate(element=>element.inert),true);
      await page.getByTestId('metaontoos-chat-dock').waitFor({state:'hidden'});
      assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(),1);
    });
    await check('第二步保存层级与身份，Escape等待在途保存后进入草稿箱',async()=>{
      await next(page);await wizard(page).locator('[name="identifier"]').fill('使用设备编号统一识别');
      const saved=await model();const parent=saved.model.working.objects.find(item=>item.properties.length>0);if(parent)await wizard(page).locator('[name="parentId"]').selectOption(parent.id);
      await eventually(()=>dbDraft(record.id),value=>value?.step===2&&value.data.identifier==='使用设备编号统一识别','第二步未保存');
      await page.screenshot({path:resolve(output,'step-2.png')});
      const filter=runtime.origin+prefix+`/drafts/${record.id}`;let releaseSave,requestStarted;
      const started=new Promise(resolve=>requestStarted=resolve),released=new Promise(resolve=>releaseSave=resolve);
      await first.context.route(filter,async route=>{if(route.request().method()==='PUT'){requestStarted();await released;}await route.continue();});
      await wizard(page).locator('[name="identifier"]').fill('使用设备编号统一识别，保存后关闭');
      await page.keyboard.press('Escape');
      await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error('Escape未触发在途保存')),5000))]);
      assert.equal(await wizard(page).isVisible(),true);releaseSave();await inbox(page).waitFor();await first.context.unroute(filter);
      assert.equal((await dbDraft(record.id)).data.identifier,'使用设备编号统一识别，保存后关闭');
      await inbox(page).locator(`[data-draft-id="${record.id}"]`).waitFor();await page.screenshot({path:resolve(output,'inbox.png')});
    });
    const second=await open();page=second.page;
    await chatSession(page);
    await check('另一独立浏览器可继续数据库中的创建草稿，精确恢复第二步',async()=>{
      await box(page);await inbox(page).locator(`[data-draft-id="${record.id}"]`).getByRole('button',{name:'继续创建',exact:true}).click();await wizard(page).waitFor();
      assert.equal(await wizard(page).locator('[name="identifier"]').inputValue(),'使用设备编号统一识别，保存后关闭');assert.equal((await dbDraft(record.id)).step,2);
    });
    await check('第三步保留可选固定语义版本，第四步核对全部创建内容',async()=>{
      await next(page);await wizard(page).locator('[name="lifecycle"]').fill('有效，停用');
      const semantic=wizard(page).getByRole('checkbox',{name:/业务伙伴/});const hasSemantic=await semantic.count()>0;if(hasSemantic)await semantic.check();
      const third=await eventually(()=>dbDraft(record.id),value=>value?.step===3&&value.data.lifecycle.join(',')==='有效,停用'&&(!hasSemantic||value.data.semanticRefs.some(ref=>ref.semanticId==='partner'&&ref.version==='1.0')),'第三步及固定语义版本未保存');
      if(hasSemantic)assert.deepEqual(third.data.semanticRefs.find(ref=>ref.semanticId==='partner'),{semanticId:'partner',version:'1.0'});
      await page.screenshot({path:resolve(output,'step-3.png')});
      await next(page);const saved=await eventually(()=>dbDraft(record.id),value=>value?.step===4&&value.maxStep===4,'第四步未保存');completionRevision=saved.revision;
      await wizard(page).getByText(name,{exact:true}).waitFor();await page.screenshot({path:resolve(output,'step-4.png')});
    });
    await check('完成创建原子写入目录且不继承属性，重复完成不增加对象',async()=>{
      await wizard(page).getByRole('button',{name:'保存对象草稿并进入目录',exact:true}).click();await wizard(page).waitFor({state:'hidden'});await page.getByRole('heading',{name,exact:true}).waitFor();
      const saved=await model();const object=saved.model.working.objects.find(item=>item.key===key);objectId=object.id;assert.equal(object.properties.length,0);assert.equal((await dbDraft(record.id)).status,'completed');assert.equal((await dbObject(objectId)).key,key);
      const repeat=await api(page,`/drafts/${record.id}/complete`,'POST',{revision:completionRevision});assert.equal(repeat.status,200);assert.equal(repeat.body.objectId,objectId);assert.equal((await model()).revision,saved.revision);assert.equal((await model()).model.working.objects.filter(item=>item.key===key).length,1);
    });
    await check('对象属性保存经数据库读回，独立于创建草稿',async()=>{
      await page.getByRole('tab',{name:/^属性/}).click();await page.getByRole('button',{name:/新增属性|创建属性/}).click();
      const editor=page.getByRole('dialog',{name:'新增属性',exact:true});const dialog=await editor.count()?editor:page.getByRole('dialog',{name:/属性/});
      await dialog.getByLabel('属性名称',{exact:true}).fill('设备编号');await dialog.getByLabel('属性编码',{exact:true}).fill('asset_code');await dialog.getByRole('button',{name:/^保存/}).click();await dialog.waitFor({state:'hidden'});
      assert.ok((await dbObject(objectId)).properties.some(item=>item.key==='asset_code'));
    });
    await check('业务保存失败时保留输入并阻止关闭，恢复连接后继续保存',async()=>{
      await create(page);let fail=true;const filter=runtime.origin+prefix+'/drafts/*';
      await second.context.route(filter,async route=>{if(fail&&route.request().method()==='PUT')return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'验证保存暂不可用，当前输入仍保留。'})});return route.continue();});
      const failedName='未完成设备示例 '+suffix,failedKey='demo_draft_'+suffix;
      await wizard(page).locator('[name="name"]').fill(failedName);await wizard(page).locator('[name="key"]').fill(failedKey);await wizard(page).getByText(/验证保存暂不可用/).waitFor();
      await wizard(page).getByRole('button',{name:'保存并返回草稿箱',exact:true}).click();assert.equal(await wizard(page).isVisible(),true);assert.equal(await wizard(page).locator('[name="name"]').inputValue(),failedName);
      await page.keyboard.press('Escape');assert.equal(await wizard(page).isVisible(),true);assert.equal(await wizard(page).locator('[name="key"]').inputValue(),failedKey);
      fail=false;await wizard(page).locator('[name="key"]').fill(failedKey+'_saved');await wizard(page).getByRole('button',{name:'重试保存',exact:true}).click();
      unfinished=await eventually(()=>drafts(),items=>items.some(item=>item.data.key===failedKey+'_saved'),'恢复连接后草稿未保存');unfinished=unfinished.find(item=>item.data.key===failedKey+'_saved');
      await wizard(page).getByRole('button',{name:'保存并返回草稿箱',exact:true}).click();await inbox(page).waitFor();await second.context.unroute(filter);
    });
    await check('草稿箱移除与恢复使用服务端修订，保留原草稿进度',async()=>{
      const card=inbox(page).locator(`[data-draft-id="${unfinished.id}"]`);await card.getByRole('button',{name:'移出草稿箱',exact:true}).click();
      const confirm=page.getByRole('button',{name:/确认.*移|^移出$/});if(await confirm.count())await confirm.last().click();
      await eventually(()=>dbDraft(unfinished.id),value=>value?.status==='removed','移出草稿箱未持久化');await inbox(page).getByRole('tab',{name:/^已移除/}).click();
      await inbox(page).locator(`[data-draft-id="${unfinished.id}"]`).getByRole('button',{name:'恢复草稿',exact:true}).click();await eventually(()=>dbDraft(unfinished.id),value=>value?.status==='draft','恢复草稿未持久化');
      await inbox(page).getByRole('tab',{name:/^待完成/}).click();await page.screenshot({path:resolve(output,'inbox.png')});await closeBox(page);
    });
    await check('390px及明暗主题仍可操作，工作台保留单一官方输入',async()=>{
      await selectObject(page,name);await officialEditor(page).waitFor();assert.equal(await officialEditor(page).innerText(),chatDraft);
      await page.waitForFunction(()=>{const bounds=document.querySelector('[data-metaontoos-input-bounds]')?.getBoundingClientRect(),dock=document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect();return bounds&&dock&&dock.left>=bounds.left+4&&dock.right<=bounds.right-4;});
      report.nativeComposerBounds=await page.evaluate(()=>{const box=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};return {definition:box('[data-metaontoos-input-bounds]'),dock:box('[data-testid="metaontoos-chat-dock"]')};});
      await page.screenshot({path:resolve(output,'directory.png')});const light=await page.getByTestId('ontology-frontend').evaluate(element=>getComputedStyle(element).backgroundColor);
      await page.emulateMedia({colorScheme:'dark'});await eventually(()=>page.getByTestId('ontology-frontend').evaluate(element=>getComputedStyle(element).backgroundColor),value=>value!==light,'深色主题未应用到业务页');await page.screenshot({path:resolve(output,'directory-dark.png')});
      await page.emulateMedia({colorScheme:'light'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(output,'directory-mobile.png')});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'出现页面横向溢出');assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(),1);
      await box(page);await inbox(page).locator(`[data-draft-id="${unfinished.id}"]`).getByRole('button',{name:'继续创建',exact:true}).click();await wizard(page).waitFor();
      await page.screenshot({path:resolve(output,'step-mobile.png')});const bounds=await wizard(page).boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=390&&bounds.y+bounds.height<=844);
      await page.keyboard.press('Escape');await inbox(page).waitFor();await closeBox(page);await page.setViewportSize({width:1440,height:980});
    });
    await writeFile(resolve(output,'state.json'),JSON.stringify({objectId,objectName:name,objectKey:key,propertyKey:'asset_code',draftId:unfinished.id,draftName:unfinished.data.name},null,2));
  }
  assert.equal(report.pageErrors.length,0);assert.equal(report.modelRequests.length,0);assert.equal(readbackOnly?report.restartServedClientMatches:report.servedClientMatches,true);
}finally{
  await writeFile(resolve(output,finalFixOnly?'final-fix-browser.json':'report.json'),JSON.stringify(report,null,2));await Promise.all(contexts.map(context=>context.close()));await browser.close();await sql.end();
}
