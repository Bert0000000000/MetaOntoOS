// Diagnostic: reproduce the login navigation behaviour and record network/auth evidence.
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
const report={probedAt:new Date().toISOString(),network:[],console:[],urls:[],postLogin:{}};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
page.on('response',async response=>{
  const url=response.url();
  if(/auth|token|login|session/i.test(url)&&report.network.length<60){
    const entry={status:response.status(),method:response.request().method(),url:url.slice(0,240)};
    try{const body=await response.text();entry.body=body.slice(0,300);}catch{entry.body='<unreadable>';}
    report.network.push(entry);
  }
});
page.on('console',message=>{if(message.type()==='error'&&report.console.length<30)report.console.push(message.text().slice(0,300));});
const snap=async label=>{
  const state=await page.evaluate(()=>({url:location.href,title:document.title,text:(document.body.innerText||'').replace(/\s+/g,' ').slice(0,400),cookies:document.cookie.length,storageKeys:Object.keys(localStorage).slice(0,20)}));
  report.urls.push({label,...state});
  return state;
};
try{
  await page.goto(origin+'/login',{waitUntil:'networkidle',timeout:60000}).catch(error=>{report.gotoError=String(error?.message??error);});
  await snap('after-goto');
  const email=page.locator('input[type="email"],input[name="email"],input[autocomplete="username"]').first();
  await email.waitFor({state:'visible',timeout:30000});
  await email.fill(account.email);
  await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
  const submit=page.locator('button[type="submit"]').first();
  await submit.click();
  for(const wait of [500,1000,2000,4000,8000,15000]){
    await page.waitForTimeout(wait);
    const state=await snap('after-'+wait+'ms').catch(error=>({error:String(error?.message??error)}));
    if(state.url&&!state.url.startsWith(origin+'/login'))break;
  }
  await page.screenshot({path:resolve(shots,'login-diagnose.png')});
  await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForTimeout(3000);
  report.postLogin=await page.evaluate(()=>({url:location.href,text:(document.body.innerText||'').replace(/\s+/g,' ').slice(0,300)}));
  await page.screenshot({path:resolve(shots,'login-diagnose-workbench.png')});
}catch(error){report.fatal=String(error?.stack??error);}
await writeFile(resolve(here,'..','login-diagnose.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));
await browser.close();
