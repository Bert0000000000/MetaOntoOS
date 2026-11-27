import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE);
const {chromium}=require('playwright');
const o='http://127.0.0.1:3103';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:960}});
const out={steps:[],console:[]};
page.on('console',m=>{if(m.type()==='error')out.console.push(m.text().slice(0,200));});
try{
  await page.goto(o+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForTimeout(2000);
  out.steps.push({url:page.url()});
  const rt=await page.evaluate(async()=>{const r=await fetch('/metaontoos-platform/personal-runtime',{credentials:'same-origin'});return {status:r.status,text:(await r.text()).slice(0,200)};});
  out.personalRuntime=rt;
  const acct=(/\"accountId\":\"([^\"]+)\"/.exec(rt.text)||[])[1];
  out.accountId=acct;
  const call=(url,headers)=>page.evaluate(async({url,headers})=>{const r=await fetch(url,{credentials:'same-origin',headers});return {status:r.status,text:(await r.text()).slice(0,300)};},{url,headers});
  out.assetsNoHeader=await call('/metaontoos-platform/data-api/assets?page=1&pageSize=5',{});
  out.assetsHeader=await call('/metaontoos-platform/data-api/assets?page=1&pageSize=5',{'x-metaontoos-account-match':acct});
  out.kernelHeader=await call('/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=5',{'x-metaontoos-account-match':acct});
  await page.waitForTimeout(8000);
  out.finalText=await page.evaluate(()=>({text:document.body.innerText.slice(0,400),root:document.getElementById('root')?.innerHTML.length||0}));
}catch(e){out.fatal=String(e);}
await writeFile('D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app/raw/fresh-session.json',JSON.stringify(out,null,2),'utf8');
await browser.close();
console.log(JSON.stringify(out,null,2).slice(0,4000));
