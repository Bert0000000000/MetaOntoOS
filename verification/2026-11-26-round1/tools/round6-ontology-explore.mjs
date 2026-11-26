// Round 6 ontology acceptance — exploratory read-only UI walk to fixture the A1/A3/B2/F1 probes.
// Login + navigate the ontology center; never saves/publishes. Writes JSON + shots only.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const out=resolve(here,'..','acceptance','round6-probes','ontology');
await mkdir(out,{recursive:true});
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const origin=account.origin||'http://127.0.0.1:3103';
const report={probedAt:new Date().toISOString(),origin,steps:[],net:[]};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const step=async(name,fn)=>{const t=Date.now();try{const detail=await fn();report.steps.push({name,ok:true,ms:Date.now()-t,detail});return detail;}catch(e){report.steps.push({name,ok:false,ms:Date.now()-t,error:String(e?.message??e)});return undefined;}};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
page.on('response',r=>{const u=r.url();if(/\/api\/|\/metaontoos-platform\//.test(u)&&report.net.length<120)report.net.push({status:r.status(),method:r.request().method(),url:u.slice(0,180)});});
const text=async()=> (await page.locator('body').innerText()).replace(/\s+/g,' ');
const shot=async name=>{await page.screenshot({path:resolve(out,name),fullPage:false});return 'shots/'+name;};
try{
 await step('login',async()=>{
  await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button',{name:'登录并进入工作台'}).click();
  await page.waitForURL('**/workbench',{timeout:60000});
  return page.url();
 });
 await step('open-ontology-center',async()=>{
  await page.locator('button[aria-label="本体中心"]').first().waitFor({state:'visible',timeout:45000});
  await page.locator('button[aria-label="本体中心"]').first().click({timeout:20000});
  await delay(2500);
  await shot('01-ontology-landing.png');
  return {body:(await text()).slice(0,1600),rows:await page.locator('.model-object-row').count(),buttons:(await page.locator('button').evaluateAll(ns=>ns.map(n=>n.textContent?.trim()).filter(Boolean).slice(0,60)))};
 });
 await step('landing-directory-api',async()=>{
  return await page.evaluate(async()=>{
   const out={};
   for(const url of ['/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=20','/metaontoos-platform/ontology-kernel-api/models/active','/metaontoos-platform/semantic-data-api/catalog']){
    try{const r=await fetch(url,{credentials:'same-origin'});const body=await r.text();out[url]={status:r.status,body:body.slice(0,4000)};}catch(e){out[url]={error:String(e)};}
   }
   return out;
  });
 });
 await step('open-new-model-editor',async()=>{
  await page.getByRole('button',{name:'新建本体'}).click({timeout:20000});
  await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:45000});
  await delay(1500);
  await shot('02-new-model-editor.png');
  const toolbar=await page.locator('.moo-workbench-heading').innerText().catch(()=>'');
  const nav=await page.locator('nav[aria-label="本体业务导航"]').innerText().catch(()=>'');
  return {toolbar:toolbar.replace(/\s+/g,' '),nav:nav.replace(/\s+/g,' '),snippet:(await text()).slice(0,900)};
 });
 await step('releases-page-identity-fields',async()=>{
  await page.locator('nav[aria-label="本体业务导航"]').getByRole('button',{name:'版本与发布'}).click({timeout:20000});
  await delay(1200);
  await shot('03-releases-page.png');
  const labels=await page.locator('label').evaluateAll(ns=>ns.map(n=>n.textContent?.trim()).filter(Boolean).slice(0,40));
  return {labels,snippet:(await text()).slice(0,1200)};
 });
 await step('api-probe-publish-route',async()=>{
  // Read-only probe: GET on the publish route must not create anything (405/404 expected).
  return await page.evaluate(async()=>{
   const out={};
   for(const method of ['GET','OPTIONS']){
    try{const r=await fetch('/api/ontology/model/publish',{method,credentials:'same-origin'});out[method]={status:r.status,body:(await r.text()).slice(0,300)};}catch(e){out[method]={error:String(e)};}
   }
   try{const r=await fetch('/metaontoos-platform/shared-api/history',{credentials:'same-origin'});const b=await r.text();out.sharedHistory={status:r.status,body:b.slice(0,3000)};}catch(e){out.sharedHistory={error:String(e)};}
   return out;
  });
 });
}catch(e){report.fatal=String(e?.stack??e);}
await writeFile(resolve(out,'_explore.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify({steps:report.steps.map(s=>({name:s.name,ok:s.ok,ms:s.ms,error:s.error})),fatal:report.fatal},null,2));
await browser.close();
