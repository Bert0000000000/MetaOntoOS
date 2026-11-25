import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:3103';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:1000}});
const out={console:[],failed:[],responses:[]};
page.on('console',m=>{if(['error','warning'].includes(m.type()))out.console.push(m.type()+': '+m.text().slice(0,400));});
page.on('requestfailed',r=>out.failed.push({url:r.url().replace(origin,''),error:r.failure()?.errorText}));
page.on('response',r=>{const u=r.url();if(u.includes('/workbench')||u.includes('/assets/')||u.endsWith('.js')||u.includes('personal-runtime'))out.responses.push({url:u.replace(origin,''),status:r.status()});});
try{
  await page.goto(origin+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForURL(u=>!String(u).includes('dev-login'),{timeout:30000}).catch(()=>{});
  await page.waitForTimeout(1500);
  out.afterLogin=await page.evaluate(()=>({url:location.href,html:document.body.innerHTML.length,text:document.body.innerText.slice(0,300)}));
  await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
  for(const ms of [3000,7000,15000,25000]){await page.waitForTimeout(ms===3000?3000:ms-(out.prev??3000));out.prev=ms;out['at'+ms]=await page.evaluate(()=>({ready:document.readyState,html:document.body.innerHTML.length,text:document.body.innerText.slice(0,500),scripts:document.scripts.length,root:(document.getElementById('root')?.innerHTML.length??-1)})).catch(e=>({err:String(e)}));}
  await page.screenshot({path:'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app/screenshots/50-blank-diag.png'});
  out.runtime=await page.evaluate(async()=>{try{const r=await fetch('/metaontoos-platform/personal-runtime',{credentials:'same-origin'});return {status:r.status,text:(await r.text()).slice(0,300)};}catch(e){return String(e);}});
}catch(e){out.fatal=String(e);}
await writeFile('D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app/raw/blank-diag.json',JSON.stringify(out,null,2),'utf8');
await browser.close();
console.log(JSON.stringify(out,null,2).slice(0,7000));
