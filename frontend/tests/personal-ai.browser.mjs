import assert from 'node:assert/strict';
import {resolve} from 'node:path';
// Called by the isolated Nest/PostgreSQL fixture runner; saves are never intercepted.
export async function verifyPersonalAiBrowser({page,origin,login,password,keys,out,expire,check,personalFingerprint}) {
 const context=page.context(),external=[],errors=[],personalRequests=[];
 page.on('request',request=>{if(new URL(request.url()).origin!==origin)external.push(new URL(request.url()).origin);if(request.url().includes('/personal-ai-api/'))personalRequests.push(request.method());});
 page.on('pageerror',()=>errors.push('Page error'));
 await context.addInitScript(()=>{window.personalStorageWrites=[];const write=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){window.personalStorageWrites.push(String(v));return write.call(this,k,v);};});
 const call=(path,body)=>page.evaluate(async({path,body})=>{let match={};if(path.startsWith('personal-ai-api/')){const session=await(await fetch('/metaontoos-platform/auth/session',{credentials:'same-origin'})).json();match={'X-MetaOntoOS-Account-Match':session.user.id};}const r=await fetch('/metaontoos-platform/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:{...match,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,value:await r.json()};},{path,body});
 const state=async()=>{const r=await call('personal-ai-api/config');assert.equal(r.status,200);return r.value.state;};
 const safe=async()=>{
  assert.equal(await page.getByLabel('API Key',{exact:true}).inputValue(),'','Submitted Key must be cleared');
  const value=await page.evaluate(()=>JSON.stringify({html:document.documentElement.outerHTML,inputs:[...document.querySelectorAll('input,textarea')].map(i=>i.value),local:{...localStorage},session:{...sessionStorage},writes:window.personalStorageWrites}));
  assert.ok(!keys.some(key=>value.includes(key)),'No private Key in DOM, input values or browser storage');
 };
 const save=async()=>{await page.getByRole('button',{name:'保存提供商',exact:true}).click();await page.getByText('配置已保存。',{exact:true}).waitFor();await safe();};
 const edit=async name=>page.getByRole('button',{name:'编辑 '+name,exact:true}).click();
 const providerId=async()=>{await page.getByText('高级设置',{exact:true}).click();await page.getByLabel('提供商标识').fill('mine');};
 await page.goto(origin+'/website/ai-settings');
 await check('anonymous settings entry',async()=>{await page.getByRole('heading',{name:'个人 AI 设置',exact:true}).waitFor();await page.getByRole('link',{name:'登录个人账号'}).waitFor();assert.deepEqual(personalRequests,[],'Settings are loaded only after account verification');await page.getByRole('link',{name:'登录个人账号'}).click();});
 await login('alice');
 await page.getByText('alice@example.test',{exact:true}).waitFor();
 await check('member saves personal Key',async()=>{
  await providerId();await page.getByLabel('名称',{exact:true}).fill('Alice');await page.getByLabel('API Key',{exact:true}).fill(keys[0]);await save();
  assert.equal((await call('auth/accounts')).status,403,'Ordinary member has no shared management');
  assert.equal((await state()).providers[0].hasApiKey,true);
  await page.screenshot({path:resolve(out,'personal-ai-desktop.png'),fullPage:true});
 });
 await check('reload and mobile persistence with cleared Key',async()=>{
  await page.reload();await page.getByRole('button',{name:'编辑 Alice',exact:true}).waitFor();await safe();
  await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:resolve(out,'personal-ai-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});
 });
 await check('cookie switch before POST cannot write A draft or Key into B',async()=>{
  const alice=(await call('auth/session')).value.user.id;
  const aliceBefore=await state();
  const bob=(await call('auth/login',{email:'bob@example.test',password})).value.user.id;
  const baseline={id:'mine',name:'Bob baseline',kind:'deepseek',baseUrl:'https://api.deepseek.com',models:['deepseek-chat']};
  assert.equal((await call('personal-ai-api/commands',{revision:0,action:'provider-save',payload:baseline})).status,200);
  const before=await state();assert.equal(before.revision,1);assert.equal(before.providers[0].hasApiKey,false);
  await call('auth/login',{email:'alice@example.test',password});assert.equal((await state()).revision,before.revision);
  await edit('Alice');await page.getByLabel('名称',{exact:true}).fill('Wrong owner draft');await page.getByLabel('API Key',{exact:true}).fill(keys[2]);
  const inventoryBefore=await personalFingerprint();
  let release,received,held=false;const ready=new Promise(r=>received=r),hold=new Promise(r=>release=r);
  await page.route('**/auth/session',async route=>{if(held){await route.continue();return;}held=true;const response=await route.fetch();received();await hold;await route.fulfill({response});});
  await page.getByRole('button',{name:'保存提供商',exact:true}).click();await ready;
  assert.equal((await call('auth/login',{email:'bob@example.test',password})).value.user.id,bob);release();
  await page.getByRole('link',{name:'登录个人账号'}).waitFor();await page.unroute('**/auth/session');
  assert.deepEqual(await state(),before,'Server must reject old-account payload before any B mutation');
  assert.equal(await personalFingerprint(),inventoryBefore,'Neither account config nor encrypted Key rows may change');
  assert.equal((await call('personal-ai-api/commands',{revision:before.revision,action:'provider-delete',payload:{id:'mine'}})).status,200);
  assert.equal((await call('auth/login',{email:'alice@example.test',password})).value.user.id,alice);assert.deepEqual(await state(),aliceBefore,'Rejected race must leave A unchanged too');await page.reload();await page.getByRole('button',{name:'编辑 Alice',exact:true}).waitFor();await safe();
 });
 await check('rotation omission default removal and keyless settings',async()=>{
  await edit('Alice');await page.getByLabel('API Key',{exact:true}).fill(keys[1]);await save();assert.equal((await state()).providers[0].credentialVersion,2);
  await edit('Alice');await page.getByLabel('名称',{exact:true}).fill('Alice preserved');await save();assert.equal((await state()).providers[0].credentialVersion,2);assert.equal((await state()).providers[0].hasApiKey,true);
  await page.getByLabel('默认模型 Alice preserved',{exact:true}).selectOption('deepseek-chat');await page.getByText('当前默认：deepseek-chat',{exact:true}).waitFor();
  await edit('Alice preserved');await page.getByLabel('明确移除已保存 Key').check();await save();assert.equal((await state()).providers[0].hasApiKey,false);
 });
 await check('conflict retains non-secret edits and clears Key without retry',async()=>{
  await edit('Alice preserved');await page.getByLabel('名称',{exact:true}).fill('Conflict draft');await page.getByLabel('API Key',{exact:true}).fill(keys[2]);
  const s=await state();assert.equal((await call('personal-ai-api/commands',{revision:s.revision,action:'default-set',payload:{providerId:'mine',model:'deepseek-chat'}})).status,200);
  await page.getByRole('button',{name:'保存提供商',exact:true}).click();await page.getByText('配置已变化，请重新读取后核对编辑内容，再手动保存。',{exact:true}).waitFor();await safe();assert.equal(await page.getByLabel('名称',{exact:true}).inputValue(),'Conflict draft');
  assert.equal((await state()).providers[0].hasApiKey,false);
  await page.getByRole('button',{name:'重新读取',exact:true}).click();await page.getByRole('button',{name:'保存提供商',exact:true}).waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('fieldset').disabled);assert.equal(await page.getByLabel('名称',{exact:true}).inputValue(),'Conflict draft');await save();
 });
 await check('uncertain committed response clears Key and requires manual readback',async()=>{
  await edit('Conflict draft');await page.getByLabel('API Key',{exact:true}).fill(keys[2]);
  let writes=0;await page.route('**/personal-ai-api/commands',async route=>{writes++;await route.fetch();await route.abort('failed');});
  await page.getByRole('button',{name:'保存提供商',exact:true}).click();await page.getByText('保存结果尚未确认，请重新读取并核对后再操作。',{exact:true}).waitFor();await page.unroute('**/personal-ai-api/commands');await safe();assert.equal(writes,1);
  await page.getByRole('button',{name:'重新读取',exact:true}).click();await page.getByText('Key 已保存',{exact:false}).waitFor();assert.equal((await state()).providers[0].hasApiKey,true);
 });
 await check('logout then B same provider id has independent state and A readback',async()=>{
  let releaseLogout,logoutReceived;const logoutReady=new Promise(r=>logoutReceived=r),logoutHold=new Promise(r=>releaseLogout=r);
  await page.route('**/auth/logout',async route=>{const response=await route.fetch();logoutReceived();await logoutHold;await route.fulfill({response});});
  await page.getByRole('button',{name:'退出账号',exact:true}).click();await logoutReady;
  try{assert.equal(await page.getByRole('link',{name:'登录个人账号'}).count(),0,'Do not start another login before logout cookie settles');}finally{releaseLogout();}
  await page.getByText('已退出账号。',{exact:true}).waitFor();await page.unroute('**/auth/logout');await page.getByRole('link',{name:'登录个人账号'}).click();await login('bob');assert.deepEqual((await state()).providers,[]);
  await providerId();await page.getByLabel('名称',{exact:true}).fill('Bob');await page.getByLabel('API Key',{exact:true}).fill(keys[0]);await save();
  await page.getByRole('button',{name:'退出账号',exact:true}).click();await page.getByText('已退出账号。',{exact:true}).waitFor();await page.getByRole('link',{name:'登录个人账号'}).click();await login('alice');await page.getByRole('button',{name:'编辑 Conflict draft',exact:true}).waitFor();assert.equal((await state()).providers[0].name,'Conflict draft');await safe();
 });
 await check('stale account mutation response never paints new account',async()=>{
  await edit('Conflict draft');await page.getByLabel('名称',{exact:true}).fill('Alice delayed');await page.getByLabel('API Key',{exact:true}).fill(keys[1]);
  let release,received;const ready=new Promise(r=>received=r),hold=new Promise(r=>release=r);
  await page.route('**/personal-ai-api/commands',async route=>{const response=await route.fetch();received();await hold;await route.fulfill({response});});
  await page.getByRole('button',{name:'保存提供商',exact:true}).click();await ready;assert.equal((await call('auth/login',{email:'bob@example.test',password})).status,200);release();
  await page.getByText('账号已变化，请重新登录。',{exact:true}).waitFor();await page.unroute('**/personal-ai-api/commands');assert.equal(await page.getByRole('button',{name:'编辑 Alice delayed'}).count(),0);
  await page.getByRole('button',{name:'重新读取',exact:true}).click();await page.getByRole('button',{name:'编辑 Bob',exact:true}).waitFor();await safe();assert.equal((await state()).providers[0].name,'Bob');
 });
 await check('delete clears defaults and expiry clears account and form',async()=>{
  await page.getByLabel('默认模型 Bob',{exact:true}).selectOption('deepseek-chat');await page.getByText('当前默认：deepseek-chat',{exact:true}).waitFor();
  await page.getByRole('button',{name:'删除 Bob',exact:true}).click();await page.getByText('暂无提供商，请添加你的个人配置。',{exact:true}).waitFor();assert.equal((await state()).defaultProviderId,null);assert.equal((await state()).defaultModel,null);
  await page.getByLabel('API Key',{exact:true}).fill(keys[2]);await expire();await page.getByRole('button',{name:'重新读取',exact:true}).click();await page.getByRole('link',{name:'登录个人账号'}).waitFor();assert.equal(await page.locator('input[type=password]').count(),0);assert.ok(!(await page.content()).includes(keys[2]));
 });
 await check('default login and hostile return never bypass administrator native gate',async()=>{
  for(const suffix of ['', '?returnTo=https%3A%2F%2Foutside.example%2F', '?returnTo=%2Fwebsite%2Fai-settings%3Fowner%3Dbob']){
   await page.goto(origin+'/website/login'+suffix);await page.getByLabel('工作邮箱',{exact:true}).fill('bob@example.test');await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();await page.getByText('此账号暂无工作台访问权限，请联系管理员。',{exact:true}).waitFor();assert.equal(new URL(page.url()).pathname,'/website/login');
  }
  const result=await page.evaluate(async()=>{const r=await fetch('/metaontoos-platform/auth/enter',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:''});return r.status;});assert.equal(result,403);
 });
 assert.deepEqual(external,[],'No provider or external model request');assert.deepEqual(errors,[]);
}
