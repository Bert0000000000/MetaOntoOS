// Read-only UI probe v3 for the 2026-11-27 local baseline (HEAD 0fbdaf69).
// Adapted from verification/2026-11-26-round1/acceptance/probe-ui-v3.mjs; outputs go to ../ and ../shots.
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
const report={probedAt:new Date().toISOString(),runtimeRevision:process.env.LOCAL_REV??'unknown',steps:[],shots:[],http5xx:[],httpErrors:[],pageErrors:[]};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const step=async(name,fn)=>{const started=Date.now();try{const detail=await fn();report.steps.push({name,ok:true,ms:Date.now()-started,detail});return detail;}catch(error){report.steps.push({name,ok:false,ms:Date.now()-started,error:String(error?.message??error)});return undefined;}};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
page.on('response',response=>{const status=response.status();if(status>=500&&report.http5xx.length<30)report.http5xx.push({status,url:response.url().slice(0,200)});if(status>=400&&report.httpErrors.length<40)report.httpErrors.push({status,url:response.url().slice(0,200),method:response.request().method()});});
page.on('pageerror',error=>{if(report.pageErrors.length<20)report.pageErrors.push(String(error?.message??error).slice(0,300));});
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
 await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
 await page.locator('button[aria-label="本体中心"]').first().waitFor({state:'visible',timeout:45000});
 await delay(1500);
 await step('personal-runtime-version',async()=>{
  return await page.evaluate(async()=>{
   const response=await fetch('/metaontoos-platform/personal-runtime',{credentials:'same-origin'});
   const text=await response.text();
   return {status:response.status,body:text.slice(0,3000)};
  });
 });
 const centreText={};
 for(const label of ['数据中心','应用中心','AI 中心','共享配置']){
  await step('centre-'+label,async()=>{
   await page.locator('button[aria-label="'+label+'"]').first().click({timeout:20000});
   await delay(2200);
   const text=(await page.locator('body').innerText()).replace(/\s+/g,' ').slice(0,1200);
   centreText[label]=text;
   await shot('16-centre-'+label.replace(/\s/g,'')+'.png');
   return {text:text.slice(0,600)};
  });
 }
 await step('application-capability',async()=>{
  await page.locator('button[aria-label="应用中心"]').first().click({timeout:20000});
  await delay(1500);
  return await page.evaluate(async()=>{
   const response=await fetch('/metaontoos-platform/application-api/capability',{credentials:'same-origin'});
   const text=await response.text();
   return {status:response.status,body:text.slice(0,1500)};
  });
 });
 await step('release-impact-placeholder',async()=>{
  await page.locator('button[aria-label="本体中心"]').first().click({timeout:20000});
  await page.locator('.model-object-row').first().waitFor({state:'visible',timeout:45000});
  await page.locator('.model-object-row').first().click();
  await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:45000});
  await delay(1200);
  const buttonTexts=await page.locator('button').evaluateAll(nodes=>nodes.map(n=>n.textContent?.trim()).filter(Boolean).slice(0,80));
  const target=page.getByRole('button',{name:/发布|版本与历史|发布与历史|历史/}).first();
  let clicked=false;
  if(await target.count()){await target.click({timeout:20000}).catch(()=>{});clicked=true;await delay(1500);}
  const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
  await shot('17-ontology-release-tab.png');
  return {clicked,buttonTexts,impactPlaceholder:/数据中心影响分析接口尚未接入/.test(body),snippet:body.slice(0,1200)};
 });
}catch(error){report.fatal=String(error?.stack??error);}
report.pageErrorCount=report.pageErrors.length;
await writeFile(resolve(here,'..','probe-ui-v3-local.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify({steps:report.steps.map(s=>({name:s.name,ok:s.ok,ms:s.ms})),http5xx:report.http5xx.length,httpErrors:report.httpErrors.length,pageErrors:report.pageErrors.length,fatal:report.fatal},null,2));
await browser.close();
