import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {dismissNativeSetup} from '../../scripts/browser-support.mjs';

export async function loginOwner(page,origin,owner,password) {
 await page.goto(origin+'/website/login');
 await page.getByLabel('工作邮箱',{exact:true}).fill(owner.email);
 await page.getByLabel('密码',{exact:true}).fill(password);
 await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
 await page.waitForURL(url=>url.pathname==='/');
 await page.getByTestId('platform-home').waitFor();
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
 for(const route of ['acceptance-primary','acceptance-secondary']){
  onProgress(owner.id+'-'+route+'-begin');
  await dialog.getByRole('button',{name:'添加模型提供商',exact:true}).click();
  await dialog.getByRole('tab',{name:'自定义模型 API',exact:true}).click();
  const editor=dialog.getByRole('tabpanel',{name:'自定义模型 API',exact:true});
  await editor.getByLabel('Provider ID',{exact:true}).fill(route);
  await editor.getByLabel('显示名称',{exact:true}).fill(route);
  await editor.getByLabel('API 地址',{exact:true}).fill(baseURL);
  await editor.getByLabel('API 协议',{exact:true}).selectOption('openai-completions');
  await editor.getByLabel('API 密钥',{exact:true}).fill(owner.key);
  await editor.getByRole('button',{name:'添加模型',exact:true}).click();
  await editor.getByLabel('模型 ID 1',{exact:true}).fill(owner.model);
  await editor.getByRole('button',{name:'创建提供商',exact:true}).click();
  const card=dialog.getByRole('listitem').filter({hasText:route});
  await card.getByText(route,{exact:true}).waitFor();await card.getByRole('button',{name:/^编辑/}).waitFor();
  assert.equal((await page.content()).includes(owner.key),false);
  owner.savedProviders=(owner.savedProviders??0)+1;onProgress(owner.id+'-'+route+'-saved');
 }
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
}
export async function nativeChat(page,owner) {
 await page.getByRole('button',{name:'新建会话',exact:true}).click();
 await dismissNativeSetup(page,500);
 await page.getByRole('button',{name:/^(请选择模型|选择模型，当前)/}).click();
 await page.getByRole('menuitemradio').filter({hasText:owner.model}).first().click();
 const composer=page.locator('[contenteditable="true"][role="textbox"],textarea').filter({visible:true}).first();
 await composer.fill('Return the controlled acceptance answer for my account.');
 await composer.press('Enter');
 await page.getByText(owner.answer,{exact:false}).first().waitFor({timeout:45000});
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
 assert.equal(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true,'Personal models dialog must fit mobile');
 const active=await dialog.getByRole('button',{name:'模型',exact:true}).boundingBox();assert.ok(active&&active.x>=0&&active.x+active.width<=391);
 await safeScreenshot(page,resolve(output,'models-mobile-dark.png'),secrets);
 await page.keyboard.press('Escape');await page.setViewportSize({width:1440,height:1000});
}
