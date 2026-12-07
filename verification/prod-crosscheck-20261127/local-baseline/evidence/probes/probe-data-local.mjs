// Read-only data-center runtime probe for the 2026-11-27 local baseline (HEAD 0fbdaf69).
// Adapted from verification/2026-11-26-round1/acceptance/probe-data.mjs; output goes to ../probe-data-local.json.
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);
await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL(url=>!url.pathname.startsWith('/login'),{timeout:60000});
await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
// The workbench performs one more client-side redirect after mount; let it settle before evaluating.
await page.waitForLoadState('networkidle').catch(()=>{});
await page.waitForTimeout(5000);
const endpoints=[
 ['assets','GET','/metaontoos-platform/data-api/assets?page=1&pageSize=5'],
 ['services','GET','/metaontoos-platform/data-api/services'],
 ['governance','GET','/metaontoos-platform/data-api/governance?staleAfterHours=24'],
 ['computeDefinitions','GET','/metaontoos-platform/data-api/compute/definitions'],
 ['computeRuns','GET','/metaontoos-platform/data-api/compute/runs?limit=20'],
 ['operations','GET','/metaontoos-platform/data-api/operations?limit=20'],
 ['serviceCalls','GET','/metaontoos-platform/data-api/service-calls?limit=20'],
 ['metrics','GET','/metaontoos-platform/data-api/metrics'],
 ['mappingRuns','GET','/metaontoos-platform/semantic-data-api/mapping/runs?page=1&pageSize=5'],
 ['mappingAssets','GET','/metaontoos-platform/semantic-data-api/mapping/assets?page=1&pageSize=5'],
];
const evaluateWithRetry=async(fn,arg)=>{let last;for(let attempt=0;attempt<3;attempt++){try{return await page.evaluate(fn,arg);}catch(error){last=error;await page.waitForTimeout(3000);}}throw last;};
const result=await evaluateWithRetry(async endpoints=>{
 const out={};
 for(const [name,method,path] of endpoints){
  const started=performance.now();
  try{
   const response=await fetch(path,{method,credentials:'same-origin',signal:AbortSignal.timeout(30000)});
   const text=await response.text();
   out[name]={status:response.status,ms:Math.round(performance.now()-started),body:text.slice(0,text.length>1200?1200:text.length)};
   if(name==='assets')out.assets.parsed=JSON.parse(text);
  }catch(error){out[name]={error:String(error?.message??error),ms:Math.round(performance.now()-started)};}
 }
 return out;
},endpoints);
const first=result.assets?.parsed?.items?.[0];
if(first?.id){
 result.assetDetail=await evaluateWithRetry(async id=>{
  const response=await fetch('/metaontoos-platform/data-api/assets/'+encodeURIComponent(id),{credentials:'same-origin',signal:AbortSignal.timeout(30000)});
  return {status:response.status,body:(await response.text()).slice(0,1000)};
 },first.id);
 result.assetRows=await evaluateWithRetry(async id=>{
  const response=await fetch('/metaontoos-platform/data-api/assets/'+encodeURIComponent(id)+'/rows?page=1&pageSize=5',{credentials:'same-origin',signal:AbortSignal.timeout(30000)});
  return {status:response.status,body:(await response.text()).slice(0,1000)};
 },first.id);
}
delete result.assets?.parsed?.items;
await writeFile(resolve(here,'..','probe-data-local.json'),JSON.stringify({probedAt:new Date().toISOString(),runtimeRevision:process.env.LOCAL_REV??'unknown',result},null,2)+'\n','utf8');
console.log(JSON.stringify(result,null,2));
await browser.close();
