// Read-only data-center runtime probe v2 with corrected host routes.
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
const result=await page.evaluate(async endpoints=>{
 const out={};
 for(const [name,method,path] of endpoints){
  const started=performance.now();
  try{
   const response=await fetch(path,{method,credentials:'same-origin'});
   const text=await response.text();
   out[name]={status:response.status,ms:Math.round(performance.now()-started),body:text.slice(0,text.length>1200?1200:text.length)};
   if(name==='assets')out.assets.parsed=JSON.parse(text);
  }catch(error){out[name]={error:String(error?.message??error)};}
 }
 return out;
},endpoints);
const first=result.assets?.parsed?.items?.[0];
if(first?.id){
 result.assetDetail=await page.evaluate(async id=>{
  const response=await fetch('/metaontoos-platform/data-api/assets/'+encodeURIComponent(id),{credentials:'same-origin'});
  return {status:response.status,body:(await response.text()).slice(0,1000)};
 },first.id);
 result.assetRows=await page.evaluate(async id=>{
  const response=await fetch('/metaontoos-platform/data-api/assets/'+encodeURIComponent(id)+'/rows?page=1&pageSize=5',{credentials:'same-origin'});
  return {status:response.status,body:(await response.text()).slice(0,1000)};
 },first.id);
}
delete result.assets?.parsed?.items;
await writeFile(resolve(here,'probe-data.json'),JSON.stringify({probedAt:new Date().toISOString(),result},null,2)+'\n','utf8');
console.log(JSON.stringify(result,null,2));
await browser.close();
