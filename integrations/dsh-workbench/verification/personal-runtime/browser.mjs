import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {dismissNativeSetup} from '../../scripts/browser-support.mjs';

export async function loginOwner(page,origin,owner,password) {
 await page.goto(origin+'/website/login');
 await page.getByLabel('工作邮箱',{exact:true}).fill(owner.email);
 await page.getByLabel('密码',{exact:true}).fill(password);
 await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
 await page.waitForURL(url=>url.pathname==='/',{waitUntil:'domcontentloaded'});
 await page.getByTestId('platform-home').waitFor();
 const session=await page.request.get(origin+'/metaontoos-platform/auth/session',{headers:{Origin:origin}});assert.equal(session.status(),200);assert.equal((await session.json()).user?.id,owner.accountId,'Native home must confirm the intended active owner');
 await dismissNativeSetup(page,1200);
}
export async function openModels(page) {
 await page.getByRole('button',{name:'个人配置',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'个人配置',exact:true});await dialog.waitFor();
 await dialog.getByRole('button',{name:'模型',exact:true}).click();
 await dialog.getByRole('button',{name:'添加模型提供商',exact:true}).waitFor();
 assert.equal(await dialog.getByRole('button',{name:'AI 配置',exact:true}).count(),0);
 return dialog;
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
  await editor.getByRole('button',{name:'模型选项 1',exact:true}).click();await editor.getByRole('checkbox',{name:'图片',exact:true}).check();
  await editor.getByRole('button',{name:'创建提供商',exact:true}).click();
  const card=dialog.getByRole('listitem').filter({hasText:route});
  await card.getByText(route,{exact:true}).waitFor();await card.getByRole('button',{name:/^编辑/}).waitFor();
  assert.equal((await page.content()).includes(channel.key),false);
  owner.savedProviders=(owner.savedProviders??0)+1;onProgress(owner.id+'-'+route+'-saved');
 }
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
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
 await page.getByRole('button',{name:/^(请选择模型|选择模型，当前)/}).click();
 // Official ModelSelect.show(): an existing selection first opens the root pane;
 // its Model menuitem drills into the radio menu. An empty selection opens it directly.
 const rootModel=page.getByRole('menuitem',{name:/^模型/}),modelMenu=page.getByRole('menu',{name:'模型',exact:true});
 await rootModel.or(modelMenu).first().waitFor();if(await rootModel.count())await rootModel.click();
 await page.getByRole('menuitemradio').filter({hasText:channel.model}).click();
 // Official selection closes the menu and restores trigger focus only after its
 // async RPC settles. Filling before that barrier can lose Enter to the trigger.
 await modelMenu.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'选择模型，当前 '+channel.model,exact:true}).waitFor();
 if(attachment){await page.locator('input[type="file"]').first().setInputFiles(attachment);await page.getByRole('button',{name:'移除图片 '+attachment.name,exact:true}).waitFor();}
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
 assert.equal(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true,'Personal models dialog must fit mobile');
 const active=await dialog.getByRole('button',{name:'模型',exact:true}).boundingBox();assert.ok(active&&active.x>=0&&active.x+active.width<=391);
 for(const route of ['acceptance-primary','acceptance-secondary']){
  const card=dialog.getByRole('listitem').filter({hasText:route}),bounds=await card.boundingBox(),label=await card.getByText(route,{exact:true}).boundingBox();assert.ok(bounds&&label);
  const controls=await card.getByRole('button').all();for(const control of controls){const box=await control.boundingBox();assert.ok(box&&box.x>=bounds.x-1&&box.x+box.width<=bounds.x+bounds.width+1,'Mobile provider actions must fit their card');assert.ok(label.x+label.width<=box.x+1||box.x+box.width<=label.x+1||label.y+label.height<=box.y+1||box.y+box.height<=label.y+1,'Mobile provider name and actions must not overlap');}
  const tag=await card.getByText('自定义',{exact:true}).boundingBox();assert.ok(tag&&tag.x>=bounds.x-1&&tag.x+tag.width<=bounds.x+bounds.width+1,'Mobile provider tag must remain visible inside its card');
 }
 const primary=dialog.getByRole('listitem').filter({hasText:'acceptance-primary'});await primary.getByRole('button',{name:/^编辑/}).click();
 await dialog.getByLabel('API 密钥',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('API 密钥',{exact:true}).inputValue(),'','Existing key must never be read back into editor');
 await dialog.locator('summary').filter({hasText:'自定义设置'}).click();
 for(const label of ['API 密钥','API 地址','模型 ID 1']){
  const field=dialog.getByLabel(label,{exact:true});await field.scrollIntoViewIfNeeded();const box=await field.boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=391&&box.width>40,'Mobile editor field must remain fully reachable: '+label);
  const caption=await field.evaluate(node=>{const previous=node.previousElementSibling;if(!previous||previous.tagName!=='SPAN')return null;const r=previous.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});if(caption)assert.ok(caption.y+caption.height<=box.y+1||box.y+box.height<=caption.y+1||caption.x+caption.width<=box.x+1||box.x+box.width<=caption.x+1,'Mobile editor label must not overlap input: '+label);
 }
 const cancel=dialog.getByRole('button',{name:'取消',exact:true}),save=dialog.getByRole('button',{name:'保存',exact:true});await cancel.scrollIntoViewIfNeeded();const cancelBox=await cancel.boundingBox(),saveBox=await save.boundingBox();assert.ok(cancelBox&&saveBox&&cancelBox.x>=0&&saveBox.x+saveBox.width<=391&&cancelBox.x+cancelBox.width<=saveBox.x+1,'Mobile editor footer actions must fit without overlap');
 await cancel.click();await dialog.getByLabel('API 密钥',{exact:true}).waitFor({state:'hidden'});await primary.scrollIntoViewIfNeeded();await safeScreenshot(page,resolve(output,'models-mobile-dark.png'),secrets);
 await page.keyboard.press('Escape');await page.setViewportSize({width:1440,height:1000});
}
