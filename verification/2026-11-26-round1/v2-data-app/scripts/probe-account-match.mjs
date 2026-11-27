import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:3103';
const out={};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
try{
  await page.goto(origin+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForURL(url=>!String(url).includes('dev-login'),{timeout:30000}).catch(()=>{});
  await page.goto(origin+'/workbench',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
  await page.waitForTimeout(3000);
  const session=await page.evaluate(async()=>{const r=await fetch('/metaontoos-platform/auth/session',{credentials:'same-origin'});return r.json();});
  out.accountId=session.user?.id;
  const tryFetch=async(path,init)=>{const r=await page.evaluate(async({path,init,am})=>{const h=Object.assign({},init?.headers??{},{'x-metaontoos-account-match':am});const o=Object.assign({credentials:'same-origin'},init,{headers:h});const resp=await fetch(path,o);const t=await resp.text();return {status:resp.status,text:t.slice(0,300)};},{path,init,am:out.accountId});return r;};
  out.assets=await tryFetch('/metaontoos-platform/data-api/assets?page=1&pageSize=5');
  out.semantic=await tryFetch('/metaontoos-platform/semantic-data-api/status');
  out.kb=await tryFetch('/metaontoos-platform/knowledge-api/documents');
  out.ai=await tryFetch('/metaontoos-platform/ai-api/resources');
  out.appCapability=await tryFetch('/metaontoos-platform/application-api/capability',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({objectId:'x',version:'1.0.0',actionId:'y',flowId:'z'})});
  // Try clicking the Data Center nav to generate real app traffic.
  const requests=[];page.on('request',r=>{if(r.url().includes('/data-api'))requests.push({url:r.url().replace(origin,''),am:r.headers()['x-metaontoos-account-match']});});
  const nav=page.getByRole('button',{name:'数据中心'}).first();
  if(await nav.count()){await nav.click().catch(()=>{});await page.waitForTimeout(4000);}
  out.navRequests=requests;
  await page.screenshot({path:'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app/screenshots/03-datacenter-nav.png'});
  out.bodyText=(await page.evaluate(()=>document.body.innerText)).slice(0,1500);
}catch(e){out.fatal=String(e);}
await writeFile('D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app/raw/account-match.json',JSON.stringify(out,null,2),'utf8');
await browser.close();
console.log(JSON.stringify(out,null,2).slice(0,3000));
