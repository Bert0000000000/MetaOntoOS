// Read-only UI/API probe for the 2026-11-27 local baseline (HEAD 0fbdaf69).
// Adapted from verification/2026-11-26-round1/acceptance/probe-ui-v2.mjs; outputs go to ../ and ../shots.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const shots=resolve(here,'..','shots');
await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const report={probedAt:new Date().toISOString(),runtimeRevision:process.env.LOCAL_REV??'unknown',sourceHead:process.env.LOCAL_REV??'unknown',steps:[],shots:[],http5xx:[],httpErrors:[],consoleErrors:[],pageErrors:[]};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const step=async(name,fn)=>{const started=Date.now();try{const detail=await fn();report.steps.push({name,ok:true,ms:Date.now()-started,detail});return detail;}catch(error){report.steps.push({name,ok:false,ms:Date.now()-started,error:String(error?.message??error)});return undefined;}};
const browser=await chromium.launch({headless:true});

// 1) login-config failure/timeout must leave loading and offer retry (#58)
const timeoutContext=await browser.newContext({viewport:{width:1480,height:960}});
const timeoutPage=await timeoutContext.newPage();
await timeoutPage.route('**/metaontoos-platform/auth/config',async route=>{
  await new Promise(r=>setTimeout(r,10000));
  await route.continue().catch(()=>{});
});
await step('login-config-timeout',async()=>{
  await timeoutPage.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
  await timeoutPage.getByRole('alert').filter({hasText:'暂时无法读取登录配置'}).waitFor({state:'visible',timeout:20000});
  const shotPath=resolve(shots,'10-login-config-timeout.png');
  await timeoutPage.screenshot({path:shotPath});
  report.shots.push('shots/10-login-config-timeout.png');
  return {
    alert:await timeoutPage.getByRole('alert').innerText(),
    retryButtons:await timeoutPage.getByRole('button',{name:'重新加载'}).count(),
    stillLoading:/正在准备登录/.test(await timeoutPage.locator('body').innerText()),
  };
});
await timeoutContext.close();

// 2) normal authenticated runtime probe
const page=await browser.newPage({viewport:{width:1480,height:960}});
page.on('response',response=>{const status=response.status();if(status>=500&&report.http5xx.length<30)report.http5xx.push({status,url:response.url().slice(0,200)});if(status>=400&&report.httpErrors.length<40)report.httpErrors.push({status,url:response.url().slice(0,200),method:response.request().method()});});
page.on('console',message=>{if(message.type()==='error'&&report.consoleErrors.length<30)report.consoleErrors.push(message.text().slice(0,300));});
page.on('pageerror',error=>{if(report.pageErrors.length<30)report.pageErrors.push(String(error?.message??error).slice(0,300));});
const shot=async name=>{await page.screenshot({path:resolve(shots,name),fullPage:false});report.shots.push('shots/'+name);};
try{
 await step('login',async()=>{
  await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
  const email=page.locator('input[type="email"],input[name="email"],input[autocomplete="username"]').first();
  await email.waitFor({state:'visible',timeout:30000});
  await email.fill(account.email);
  await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
  const submit=page.locator('button[type="submit"]').first();
  if(await submit.count())await submit.click();else await page.locator('input[type="password"]').first().press('Enter');
  await page.waitForURL(url=>!url.pathname.startsWith('/login'),{timeout:60000});
  return {url:page.url()};
 });
 await step('workbench-first-screen',async()=>{
  const started=Date.now();
  await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});
  await page.locator('[data-metaontoos-main],button[aria-label="本体中心"]').first().waitFor({state:'visible',timeout:45000}).catch(()=>{});
  await delay(1200);
  const state=await page.evaluate(()=>({url:location.href,htmlBytes:document.documentElement.outerHTML.length,main:!!document.querySelector('[data-metaontoos-main],main'),centres:[...document.querySelectorAll('button[aria-label]')].map(button=>button.getAttribute('aria-label')).filter(Boolean).slice(0,20),text:(document.body.innerText||'').slice(0,300),loadingPlugins:/Loading plugins|正在加载插件/.test(document.body.innerText||'')}));
  await shot('11-workbench-first-screen.png');
  return {...state,ms:Date.now()-started};
 });
 await step('authenticated-api-reads',async()=>{
  await delay(2500);
  const result=await page.evaluate(async()=>{
   const once=async(method,path,body)=>{const started=performance.now();const response=await fetch(path,{method,credentials:'same-origin',headers:{...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const text=await response.text();return {status:response.status,ms:Math.round(performance.now()-started),headers:{cacheControl:response.headers.get('cache-control'),nosniff:response.headers.get('x-content-type-options')},body:text.slice(0,600)};};
   const call=async(method,path,body)=>{const value=await once(method,path,body);if(value.status===409){await new Promise(r=>setTimeout(r,2500));const retry=await once(method,path,body);retry.retriedAfter409=true;return retry;}return value;};
   return {
    kernelDirectory:await call('GET','/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50'),
    kernelMissingVersion:await call('GET','/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/999'),
    kernelObjectMissing:await call('GET','/metaontoos-platform/ontology-kernel-api/models/local-ontology/objects/999999'),
    knowledgeSearch:await call('POST','/metaontoos-platform/knowledge-api/search',{query:'设备'}),
    aiEmployees:await call('GET','/metaontoos-platform/ai-api/employees'),
   };
  });
  return result;
 });
 await step('ontology-editor-close-button',async()=>{
  await page.locator('button[aria-label="本体中心"]').first().click({timeout:30000});
  await page.locator('.model-object-row').first().waitFor({state:'visible',timeout:45000});
  const listRows=await page.locator('.model-object-row').count();
  await shot('12-ontology-list.png');
  await page.locator('.model-object-row').first().click();
  await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:45000});
  await delay(800);
  const close=page.getByRole('button',{name:'返回本体列表'}).first();
  const closeCount=await page.getByRole('button',{name:'返回本体列表'}).count();
  const closeVisible=closeCount>0&&await close.isVisible();
  const closeDisabled=closeCount>0?await close.isDisabled():null;
  await shot('13-ontology-editor-before-close.png');
  if(!closeVisible)return {listRows,closeCount,closeVisible,closeDisabled,clicked:false,note:'runtime has no 返回本体列表 button'};
  await close.click();
  await delay(1000);
  const after=await page.evaluate(()=>({
    workbench:!!document.querySelector('[data-testid="ontology-kernel-workbench"]'),
    listVisible:!!document.querySelector('main[aria-label="本体对象列表"]'),
    draftInbox:!!document.querySelector('[data-testid="object-draft-inbox"]'),
    notice:(document.querySelector('[role="status"]')?.textContent??'').slice(0,200),
  }));
  await shot('14-ontology-after-close.png');
  return {listRows,closeCount,closeVisible,closeDisabled,clicked:true,after};
 });
 await step('centres-navigation-5xx',async()=>{
  const before=report.http5xx.length;
  for(const label of ['数据中心','应用中心','AI 中心','共享配置']){
   const button=page.locator('button[aria-label="'+label+'"]').first();
   if(!await button.count()){report.steps.push({name:'centre-missing',ok:false,detail:label});continue;}
   await button.click({timeout:20000}).catch(()=>{});
   await delay(1800);
  }
  await shot('15-centres-navigation.png');
  return {new5xx:report.http5xx.slice(before)};
 });
}catch(error){report.fatal=String(error?.stack??error);}
report.consoleErrorCount=report.consoleErrors.length;
report.pageErrorCount=report.pageErrors.length;
await writeFile(resolve(here,'..','probe-ui-local.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));
await browser.close();
