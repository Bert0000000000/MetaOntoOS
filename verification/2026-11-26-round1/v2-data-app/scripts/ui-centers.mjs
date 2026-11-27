import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app';
const shots=resolve(here,'screenshots');await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:1000}});
const out={steps:[],network:[]};let mark=0;
page.on('response',async r=>{const u=r.url();if(u.includes('/metaontoos-platform/data-api')||u.includes('/semantic-data-api')||u.includes('/ai-api')||u.includes('/knowledge-api')||u.includes('/application-api')||u.includes('/ontology-kernel-api')){out.network.push({url:u.replace(origin,''),status:r.status()});}});
page.on('pageerror',e=>out.steps.push({pageerror:String(e).slice(0,300)}));
const settle=async()=>{await page.waitForLoadState('networkidle',{timeout:12000}).catch(()=>{});await page.waitForTimeout(2500);};
const snap=async(name,note)=>{const t=await page.evaluate(()=>({url:location.href,text:(document.querySelector('main')?.innerText??document.body.innerText).slice(0,3500),testids:[...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')),buttons:[...document.querySelectorAll('button')].map(e=>(e.textContent??'').trim()).filter(Boolean).slice(0,60)})).catch(e=>({err:String(e)}));await page.screenshot({path:resolve(shots,name+'.png'),fullPage:false}).catch(()=>{});out.steps.push({name,note,...t});return t;};
const click=async(label,exact=false)=>{const el=page.getByRole('button',{name:label,exact}).first();if(!await el.count())return false;const before=out.network.length;await el.click({timeout:10000}).catch(()=>{});await settle();out.steps.push({clicked:label,newNet:out.network.slice(before)});return true;};
try{
  await page.goto(origin+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForURL(u=>!String(u).includes('dev-login'),{timeout:30000}).catch(()=>{});
  await page.goto(origin+'/workbench',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
  await page.waitForTimeout(3000);
  await snap('20-landing','landing');
  await click('数据中心',true).catch(()=>{});
  await snap('21-datacenter-default','data center default');
  for(const [label,file] of [['数据目录','22-data-catalog'],['数据接入','23-data-access'],['业务对象','24-data-objects'],['待处理','25-data-issues'],['数据运算','26-data-operations'],['运行记录','27-data-runs'],['数据服务','28-data-services']]){
    const ok=await click(label,true);
    await snap(file,label+(ok?'':' (nav missing)'));
  }
  await click('应用中心',true).catch(()=>{});
  await snap('30-application','application center');
  const propose=page.getByTestId('application-propose').first();
  if(await propose.count()){await propose.click().catch(()=>{});await page.waitForTimeout(3000);await snap('31-application-propose','propose click');}
  await click('AI 中心',true).catch(()=>{});
  await snap('40-ai-center','ai center');
  await click('知识库',true).catch(()=>{});
  await snap('41-ai-knowledge','knowledge tab');
  const search=page.getByLabel('检索知识库').first();
  if(await search.count()){await search.fill('设备').catch(()=>{});await search.press('Enter').catch(()=>{});await page.waitForTimeout(3500);await snap('42-ai-knowledge-search','search 设备');}
  out.networkSummary=out.network.reduce((a,n)=>{const k=n.url.split('?')[0];a[k]=a[k]||{count:0,statuses:{}};a[k].count++;a[k].statuses[n.status]=(a[k].statuses[n.status]||0)+1;return a;},{});
}catch(e){out.fatal=String(e);await snap('49-fatal','fatal').catch(()=>{});}
await writeFile(resolve(here,'raw','ui-centers.json'),JSON.stringify(out,null,2),'utf8');
await browser.close();
console.log(JSON.stringify({fatal:out.fatal,steps:out.steps.map(s=>({name:s.name,clicked:s.clicked,url:s.url,newNet:(s.newNet??[]).map(n=>n.status+' '+n.url.split('?')[0]),textStart:(s.text??'').slice(0,260)})),network:out.networkSummary},null,2).slice(0,12000));
