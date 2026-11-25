// Read-only UI probe (Playwright, headless) of the FIXED running instance 3103.
// Running revision 860e6ed3 is older than HEAD 0b6bbb6d; this records runtime behaviour only.
// It performs no product writes: only login, navigation, reads, and Escape.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const shots=resolve(here,'shots');
await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const report={probedAt:new Date().toISOString(),runtimeRevision:'860e6ed36a8de844265c50893fabd65c25ab84b1',sourceHead:'0b6bbb6d1b07a06765b080d6d2409365f34fa6f4',steps:[],shots:[],http5xx:[],consoleErrors:[],pageErrors:[]};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const step=async(name,fn)=>{const started=Date.now();try{const detail=await fn();report.steps.push({name,ok:true,ms:Date.now()-started,detail});return detail;}catch(error){report.steps.push({name,ok:false,ms:Date.now()-started,error:String(error?.message??error)});return undefined;}};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
page.on('response',response=>{const status=response.status();if(status>=500&&report.http5xx.length<30)report.http5xx.push({status,url:response.url().slice(0,200)});});
page.on('console',message=>{if(message.type()==='error'&&report.consoleErrors.length<30)report.consoleErrors.push(message.text().slice(0,300));});
page.on('pageerror',error=>{if(report.pageErrors.length<30)report.pageErrors.push(String(error?.message??error).slice(0,300));});
const shot=async name=>{const path=resolve(shots,name);await page.screenshot({path,fullPage:false});report.shots.push('shots/'+name);};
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
  await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});
  await delay(1200);
  const state=await page.evaluate(()=>({url:location.href,main:!!document.querySelector('[data-metaontoos-main],main'),text:(document.body.innerText||'').slice(0,200),loadingPlugins:/Loading plugins|正在加载插件/.test(document.body.innerText||'')}));
  await shot('01-workbench-first-screen.png');
  return state;
 });
 await step('authenticated-api-reads',async()=>{
  const result=await page.evaluate(async()=>{
   const call=async(method,path,body,extra={})=>{const response=await fetch(path,{method,credentials:'same-origin',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});const text=await response.text();return {status:response.status,headers:{cacheControl:response.headers.get('cache-control'),nosniff:response.headers.get('x-content-type-options')},body:text.slice(0,500)};};
   return {
    kernelDirectory:await call('GET','/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50'),
    kernelMissingVersion:await call('GET','/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/999'),
    knowledgeSearch:await call('POST','/metaontoos-platform/knowledge-api/search',{query:'设备'}),
    aiEmployees:await call('GET','/metaontoos-platform/ai-api/employees'),
   };
  });
  for(const [key,value] of Object.entries(result))if(value.status===200)value.body=value.body.slice(0,500);
  return result;
 });
 await step('ontology-editor-exit',async()=>{
  await page.locator('button[aria-label="本体中心"]').first().click({timeout:30000});
  await page.locator('.model-object-row').first().waitFor({state:'visible',timeout:45000});
  const listRows=await page.locator('.model-object-row').count();
  await shot('02-ontology-list.png');
  await page.locator('.model-object-row').first().click();
  await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:45000});
  await delay(800);
  const before=await page.evaluate(()=>({
   listRows:document.querySelectorAll('.model-object-row').length,
   closeButtons:[...document.querySelectorAll('button')].filter(button=>button.textContent?.trim()==='返回本体列表').length,
   heading:document.querySelector('.moo-workbench-heading h1')?.textContent??null,
  }));
  await page.keyboard.press('Escape');
  await delay(1000);
  const afterEscape=await page.evaluate(()=>({
   workbench:!!document.querySelector('[data-testid="ontology-kernel-workbench"]'),
   draftInbox:!!document.querySelector('[data-testid="object-draft-inbox"]'),
   listVisible:!!document.querySelector('main[aria-label="本体对象列表"]'),
   closeButtons:[...document.querySelectorAll('button')].filter(button=>button.textContent?.trim()==='返回本体列表').length,
   notice:(document.querySelector('[role="status"]')?.textContent??'').slice(0,200),
  }));
  await shot('03-ontology-editor-after-escape.png');
  const inboxClose=page.getByRole('button',{name:'关闭草稿箱'}).first();
  if(await inboxClose.count().catch(()=>0))await inboxClose.click().catch(()=>{});
  return {listRows,before,afterEscape};
 });
 await step('centres-navigation-5xx',async()=>{
  const before=report.http5xx.length;
  for(const label of ['数据中心','应用中心','AI 中心','共享配置']){
   const button=page.locator('button[aria-label="'+label+'"]').first();
   if(!await button.count()){report.steps.push({name:'centre-missing',ok:false,detail:label});continue;}
   await button.click({timeout:20000}).catch(()=>{});
   await delay(1800);
  }
  await shot('04-centres-navigation.png');
  return {new5xx:report.http5xx.slice(before)};
 });
}catch(error){report.fatal=String(error?.stack??error);}
report.consoleErrorCount=report.consoleErrors.length;
report.pageErrorCount=report.pageErrors.length;
await writeFile(resolve(here,'probe-ui.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));
await browser.close();
