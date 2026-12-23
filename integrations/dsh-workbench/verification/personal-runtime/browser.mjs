import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {dismissNativeSetup,openPlatformHome} from '../../scripts/browser-support.mjs';

/**
 * The official shell keeps background boot/lifecycle requests open after the
 * workspace is rendered, so Playwright's `networkidle` is not a readiness
 * signal here (it timed out in CI even though the full workbench was visible).
 * Wait for the mounted native session and a completed document instead.
 */
export async function waitForNativeWorkspace(page,{timeout=30000}={}) {
  await page.locator('[data-conversation-session]').waitFor({timeout});
  await page.waitForFunction(()=>document.readyState==='complete',null,{timeout});
}

/**
 * The official web shell probes remoteConnection/loginUrl on every page load.
 * Personal native mode intentionally allowlists only remoteConnection/status
 * (plus web/listProviders), so that static-shell probe is a known 403 that does
 * not grant or consume any owner capability. Keep the exception exact so every
 * other API denial remains an acceptance failure.
 */
export function isKnownOfficialShellDenial({path,method,status}) {
  return method==='POST'&&path==='/api/remoteConnection/loginUrl'&&status===403;
}

export async function loginOwner(page,origin,owner,password) {
 await page.goto(origin+'/login');
 await page.getByLabel('工作邮箱',{exact:true}).fill(owner.email);
 await page.getByLabel('密码',{exact:true}).fill(password);
 await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
 // Native login may cold-start an account container (90s pool budget + 10s admission).
 await page.waitForURL(url=>url.pathname==='/workbench',{waitUntil:'domcontentloaded',timeout:100000});
 // alpha.5 restores the native session as a panel and can show its preview dialog first;
 // dismiss it and select the platform home instead of assuming it is the visible panel.
 await dismissNativeSetup(page,3000);
  await openPlatformHome(page);
  const session=await page.request.get(origin+'/metaontoos-platform/auth/session',{headers:{Origin:origin}});assert.equal(session.status(),200);assert.equal((await session.json()).user?.id,owner.accountId,'Native home must confirm the intended active owner');
  await waitForNativeWorkspace(page);
  await dismissNativeSetup(page,3000);
}
export async function openOwnerWorkbench(page,origin) {
 await page.goto(origin+'/workbench');
 await dismissNativeSetup(page,3000);
 await openPlatformHome(page);
}
export async function closeSettings(page) {
 for(let attempt=0;attempt<8;attempt++){
  if(await page.getByRole('dialog').count()===0)return;
  await page.keyboard.press('Escape');await page.waitForTimeout(100);
 }
 assert.equal(await page.getByRole('dialog').count(),0,'NATIVE_SETTINGS_CLOSE_LIMIT: dialogs remain after 8 Escape attempts');
}
export async function openModels(page) {
 const trigger=page.getByRole('button',{name:'设置',exact:true});assert.equal(await trigger.getAttribute('aria-haspopup'),'dialog');await trigger.click();
 const dialog=page.locator('[data-shortcut-modal="settings"]');await dialog.waitFor();
 assert.equal(await dialog.getAttribute('role'),'dialog');await dialog.getByText('设置',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'模型',exact:true}).click();
 await dialog.getByRole('button',{name:'添加模型提供商',exact:true}).waitFor();
 assert.equal(await dialog.getByRole('button',{name:'AI 配置',exact:true}).count(),0);
 return dialog;
}
export async function expandModelOptions(editor,position=1) {
 // rc.4 opens a newly appended unnamed model row in the expanded state. Only
 // toggle a collapsed row so model options and their input-type checkboxes
 // stay mounted across official shell versions.
 const toggle=editor.getByRole('button',{name:'模型选项 '+position,exact:true});
 if(await toggle.count()&&await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
}
export async function expandAdvancedSettings(editor) {
 // rc.4 renders the provider's advanced section as a FoldSection button named
 // 高级设置 (collapsed by default). Older shells use a summary named 自定义设置.
 // Open only a collapsed section so an already-expanded editor stays visible.
 const toggle=editor.getByRole('button',{name:'高级设置',exact:true});
 if(await toggle.count()){
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  return;
 }
 const legacy=editor.locator('summary').filter({hasText:'自定义设置'});
 if(await legacy.count()){await legacy.click();return;}
 assert.fail('模型提供商编辑器缺少可展开的设置区域');
}
export async function configureProviders(page,owner,baseURL,onProgress=()=>{}) {
 const dialog=await openModels(page);
 for(const channel of owner.channels){
  const route=channel.route;
  onProgress(owner.id+'-'+route+'-begin');
  await dialog.getByRole('button',{name:'添加模型提供商',exact:true}).click();
  await dialog.getByRole('tab',{name:'自定义模型 API',exact:true}).click();
  const editor=dialog.getByRole('tabpanel',{name:'自定义模型 API',exact:true});
  await editor.getByLabel('Provider ID',{exact:true}).fill(route);
  await editor.getByLabel('显示名称',{exact:true}).fill(route);
  await editor.getByLabel('API 地址',{exact:true}).fill(baseURL);
  await editor.getByLabel('API 协议',{exact:true}).selectOption('openai-completions');
  await editor.getByLabel('API 密钥',{exact:true}).fill(channel.key);
  await editor.getByRole('button',{name:'添加模型',exact:true}).click();
  await editor.getByLabel('模型 ID 1',{exact:true}).fill(channel.model);
  await expandModelOptions(editor);await editor.getByRole('checkbox',{name:'图片',exact:true}).check();
  await editor.getByRole('button',{name:'创建提供商',exact:true}).click();
  const card=dialog.getByRole('listitem').filter({hasText:route});
  await card.getByText(route,{exact:true}).waitFor();await card.getByRole('button',{name:/^编辑/}).waitFor();
  assert.equal((await page.content()).includes(channel.key),false);
  owner.savedProviders=(owner.savedProviders??0)+1;onProgress(owner.id+'-'+route+'-saved');
 }
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
}
export async function selectNativeModel(page,channel) {
 await page.getByRole('button',{name:/^(请选择模型|选择模型，当前)/}).click();
 const rootModel=page.getByRole('menuitem',{name:/^模型/}),modelMenu=page.getByRole('menu',{name:'模型',exact:true});
 await rootModel.or(modelMenu).first().waitFor();if(await rootModel.count())await rootModel.click();
 await page.getByRole('menuitemradio').filter({hasText:channel.model}).click();
 // Official selection closes the menu and restores trigger focus only after its
 // async RPC settles. Filling before that barrier can lose Enter to the trigger.
 await modelMenu.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'选择模型，当前 '+channel.model,exact:true}).waitFor();
}
export async function waitForNativeImageReady(page,attachment,uploadResponse){
 const response=await uploadResponse;
 const result=await response.json().catch(()=>null);
 assert.equal(response.status(),200,'Official image upload must return HTTP 200');
 assert.equal(result?.ok,true,'Official image upload must return an accepted receipt');
 // The official attachment rail mounts the preview (and its remove button)
 // while the upload is still in flight. The preview button carries aria-busy
 // until the official upload runtime has committed the accepted receipt;
 // pressing Enter before that point is silently ignored by the composer.
 const preview=page.getByRole('button',{name:attachment.name,exact:true});
 await preview.waitFor({timeout:30000});
 await preview.and(page.locator('[aria-busy="true"]')).waitFor({state:'detached',timeout:30000});
 await preview.waitFor({state:'visible',timeout:30000});
 return result.value;
}
export async function nativeChat(page,owner,{channel=owner.channels[0],newSession=true,marker='NATIVE_ACCEPTANCE:'+randomUUID(),attachment}={}) {
 if(newSession){
  // Cold workspace initialization may itself create a blank session. Wait for
  // that initial conversation before correlating the user-triggered creation.
  await page.locator('[data-conversation-session]').waitFor();
  // Sidebar.startSession awaits remote creation before replaceMain mounts the new
  // conversation. Clicking its old page's picker during that await loses the menu.
  const creationReplies=[];
  const observeCreation=async response=>{if(new URL(response.url()).pathname!=='/api/session/create'||response.request().method()!=='POST')return;const value=await response.json().catch(()=>null);creationReplies.push({status:response.status(),rpcId:value?.rpcId??null,sessionId:value?.result?.value?.sessionId??null,accountMatches:response.request().headers()['x-metaontoos-account-match']===owner.accountId});};
  page.on('response',observeCreation);
  try{
  const created=page.context().waitForEvent('response',{predicate:response=>new URL(response.url()).pathname==='/api/session/create'&&response.request().method()==='POST'});
  await page.getByRole('button',{name:'新建会话',exact:true}).filter({hasText:'新会话'}).click();
  const response=await created,value=await response.json();assert.equal(response.status(),200);assert.equal(value.result?.ok,true);
  await page.locator('[data-conversation-session="'+value.result.value.sessionId+'"]').waitFor();
  }catch(error){const mountedSessionIds=await page.locator('[data-conversation-session]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-conversation-session')));error.message+='\nNative creation observations: '+JSON.stringify({owner:owner.id,creationReplies,mountedSessionIds});throw error;}
  finally{page.off('response',observeCreation);}
 }
 await dismissNativeSetup(page,500);
 await selectNativeModel(page,channel);
 if(attachment){
  const upload=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/session/uploadFileBinary'&&response.request().method()==='POST',{timeout:30000});
  await page.locator('input[type="file"]').first().setInputFiles(attachment);
  await page.getByRole('button',{name:'移除图片 '+attachment.name,exact:true}).waitFor();
  await waitForNativeImageReady(page,attachment,upload);
 }
 const composer=page.locator('[contenteditable="true"][role="textbox"],textarea').filter({visible:true}).first();
 await composer.fill(marker+' Return the controlled acceptance answer for my selected channel.');
 const sent=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/session/prompt'&&request.method()==='POST'&&JSON.stringify(request.postDataJSON()?.payload?.args?.request?.content).includes(marker));
 await composer.press('Enter');
 const request=(await sent).postDataJSON().payload.args.request;
 await page.getByText(channel.answer,{exact:false}).first().waitFor({timeout:45000});return {marker,sessionId:request.sessionId,requestId:request.requestId};
}
export async function safeScreenshot(page,path,secrets) {
 const state=await page.evaluate(()=>JSON.stringify({html:document.documentElement.outerHTML,local:{...localStorage},session:{...sessionStorage}}));
 for(const secret of secrets)assert.equal(state.includes(secret),false,'Private material must not occur in browser DOM/storage');
 await page.screenshot({path,fullPage:true,mask:[page.locator('input[type="password"]')]});
}
export async function captureThemes(page,output,secrets) {
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({colorScheme:'light'});
 const dialog=await openModels(page);await safeScreenshot(page,resolve(output,'models-desktop-light.png'),secrets);
 const before=await dialog.evaluate(node=>getComputedStyle(node).backgroundColor);
 await page.emulateMedia({colorScheme:'dark'});
 await page.waitForFunction(before=>{const node=document.querySelector('[role="dialog"]');return node&&getComputedStyle(node).backgroundColor!==before;},before);
 await safeScreenshot(page,resolve(output,'models-desktop-dark.png'),secrets);
 await page.setViewportSize({width:390,height:844});
 await safeScreenshot(page,resolve(output,'models-mobile-dark.png'),secrets);
 const layout=await dialog.evaluate(node=>({viewport:innerWidth,clientWidth:node.clientWidth,scrollWidth:node.scrollWidth,rect:node.getBoundingClientRect().toJSON()}));
 const primary=dialog.getByRole('listitem').filter({hasText:'acceptance-primary'});await primary.getByRole('button',{name:/^编辑/}).click();
 await dialog.getByLabel('API 密钥',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('API 密钥',{exact:true}).inputValue(),'','Existing key must never be read back into editor');
 await expandAdvancedSettings(dialog);
 await expandModelOptions(dialog,1);
 layout.controls=[];
 for(const label of ['API 密钥','API 地址','模型 ID 1']){
  const field=dialog.getByLabel(label,{exact:true});await field.scrollIntoViewIfNeeded();const bounds=await field.boundingBox();assert.ok(bounds);
  try{await field.click({trial:true,timeout:1500});layout.controls.push({label,bounds,reachable:true});}
  catch(error){if(error.name!=='TimeoutError'||!error.message.includes('intercepts pointer events'))throw error;layout.controls.push({label,bounds,reachable:false,limitation:'Original native 390px layout: another native input intercepts pointer events'});}
 }
 for(const label of ['API 密钥','API 地址'])assert.equal(layout.controls.find(control=>control.label===label).reachable,true,'Supported original mobile control remains reachable: '+label);
 const cancel=dialog.getByRole('button',{name:'取消',exact:true});await cancel.scrollIntoViewIfNeeded();
 await cancel.click();await dialog.getByLabel('API 密钥',{exact:true}).waitFor({state:'hidden'});await primary.scrollIntoViewIfNeeded();await safeScreenshot(page,resolve(output,'models-mobile-dark.png'),secrets);
 await page.keyboard.press('Escape');await page.setViewportSize({width:1440,height:1000});
 return layout;
}
