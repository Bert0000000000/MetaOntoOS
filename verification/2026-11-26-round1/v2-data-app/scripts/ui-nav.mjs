import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app';
const shots=resolve(here,'screenshots');await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:980}});
const log=[];const errors=[];
page.on('response',async r=>{const u=r.url();if(u.includes('/metaontoos-platform/')||u.includes('/api/')){let len=null;try{len=(await r.headerValue('content-length'));}catch{};log.push({url:u.replace(origin,''),status:r.status(),len});}});
page.on('requestfailed',r=>{const u=r.url();if(u.includes('/metaontoos-platform/')||u.includes('/api/'))errors.push({url:u.replace(origin,''),failure:r.failure()?.errorText});});
const out={nav:[],log,errors};
const snap=async(name)=>{const s=await page.evaluate(()=>({url:location.href,text:(document.querySelector('main')?.innerText??document.body.innerText).slice(0,2500),title:document.title})).catch(e=>({err:String(e)}));await page.screenshot({path:resolve(shots,name+'.png')}).catch(()=>{});return s;};
const clickNav=async(label)=>{for(const role of ['link','button']){const el=page.getByRole(role,{name:label,exact:true}).first();if(await el.count()){const pre=log.length;await el.click({timeout:8000}).catch(e=>errors.push({click:label,error:String(e)}));await page.waitForTimeout(1200);await page.waitForLoadState('networkidle',{timeout:15000}).catch(()=>{});await page.waitForTimeout(1500);return {role,requests:log.slice(pre)};}}return {missing:true};};
try{
  await page.goto(origin+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForURL(url=>!String(url).includes('dev-login'),{timeout:30000}).catch(()=>{});
  await page.goto(origin+'/workbench',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
  await page.waitForTimeout(3000);
  out.landing=await snap('10-workbench-landing');
  for(const [label,name] of [['数据中心','11-data-center'],['应用中心','12-application-center'],['AI 中心','13-ai-center']]){
    const r=await clickNav(label);
    const s=await snap(name);
    out.nav.push({label,...r,s});
  }
  // inspect nav structure and testids
  out.navStructure=await page.evaluate(()=>[...document.querySelectorAll('[aria-label],a,button')].slice(0,120).map(e=>({tag:e.tagName,label:e.getAttribute('aria-label'),text:(e.textContent??'').trim().slice(0,30),href:e.getAttribute('href'),testid:e.getAttribute('data-testid')})));
}catch(e){out.fatal=String(e);await snap('19-fatal').catch(()=>{});}
await writeFile(resolve(here,'raw','ui-nav.json'),JSON.stringify(out,null,2),'utf8');
await browser.close();
console.log(JSON.stringify({fatal:out.fatal,nav:out.nav.map(n=>({label:n.label,role:n.role,requests:(n.requests??[]).map(r=>r.status+' '+r.url),snap:{url:n.s?.url,textStart:(n.s?.text??'').slice(0,300)}})),errors:out.errors.slice(0,10),logCount:log.length},null,2).slice(0,6000));
