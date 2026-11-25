import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app';
const shots=resolve(here,'screenshots');
await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
const report={steps:[]};
try{
  await page.goto(origin+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForURL(url=>!String(url).includes('dev-login'),{timeout:30000}).catch(()=>{});
  await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});
  await page.waitForTimeout(3000);
  await page.screenshot({path:resolve(shots,'00-workbench.png')});
  const info=await page.evaluate(()=>({
    url:location.href,
    title:document.title,
    mainText:(document.querySelector('main')?.innerText??document.body.innerText).slice(0,1200),
    labelled:[...document.querySelectorAll('[aria-label]')].slice(0,60).map(e=>({tag:e.tagName,label:e.getAttribute('aria-label')})),
    buttons:[...document.querySelectorAll('button')].slice(0,80).map(e=>({text:(e.textContent??'').trim().slice(0,40),label:e.getAttribute('aria-label')})),
  }));
  report.steps.push({name:'workbench',ok:true,info});
  const api=await page.evaluate(async()=>{
    const out={};
    for(const [key,url] of Object.entries({
      assets:'/metaontoos-platform/data-api/assets?page=1&pageSize=5',
      integrationSources:'/metaontoos-platform/data-api/integration/sources',
      applicationCapability:'/metaontoos-platform/application-api/capability',
      knowledgeDocuments:'/metaontoos-platform/knowledge-api/documents',
      aiResources:'/metaontoos-platform/ai-api/resources',
      semanticStatus:'/metaontoos-platform/semantic-data-api/status',
      semanticCatalog:'/metaontoos-platform/semantic-data-api/catalog',
    })){
      const t0=performance.now();
      try{
        const r=await fetch(url,{credentials:'same-origin'});
        const text=await r.text();
        out[key]={status:r.status,ms:Math.round(performance.now()-t0),len:text.length,body:text.slice(0,300)};
      }catch(e){out[key]={error:String(e)};}
    }
    return out;
  });
  report.steps.push({name:'api-smoke',ok:true,api});
}catch(e){
  report.steps.push({name:'fatal',ok:false,error:String(e)});
  await page.screenshot({path:resolve(shots,'00-fatal.png')}).catch(()=>{});
}finally{
  await writeFile(resolve(here,'raw','browse-smoke.json'),JSON.stringify(report,null,2),'utf8');
  await browser.close();
}
console.log(JSON.stringify(report,null,2).slice(0,4000));
