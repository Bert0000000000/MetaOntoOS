// Read-only authenticated API smoke + login timing + lock-contention burst for the local baseline.
// HEAD 0fbdaf69. Writes ../probe-api-smoke-local.json and ../login-timing-local.json. No writes to product data:
// all requests are GET/read or an object page query (POST body but read-only semantics).
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const rev=process.env.LOCAL_REV??'unknown';
const browser=await chromium.launch({headless:true});

async function loginTiming(){
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 const t0=Date.now();
 await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
 const tForm=Date.now();
 await page.locator('input[type="email"],input[name="email"],input[autocomplete="username"]').first().fill(account.email);
 await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
 await page.locator('button[type="submit"]').first().click();
 const navigated=await page.waitForURL(url=>!url.pathname.startsWith('/login'),{timeout:60000}).then(()=>true).catch(()=>false);
 const tNav=Date.now();
 const bodyBefore=await page.locator('body').innerText().catch(()=>'');
 let ready=false;
 try{await page.locator('button[aria-label="本体中心"]').first().waitFor({state:'visible',timeout:60000});ready=true;}catch{}
 const tReady=Date.now();
 const bodyAfter=await page.locator('body').innerText().catch(()=>'');
 await context.close();
 return {startedAt:new Date(t0).toISOString(),formReadyMs:tForm-t0,loginToUrlMs:tNav-t0,navigated,workbenchReady:ready,readyAfterSubmitMs:tReady-tForm,shellBeforeReady:bodyBefore.replace(/\s+/g,' ').slice(0,200),bodyAfterReady:bodyAfter.replace(/\s+/g,' ').slice(0,300)};
}

const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage();
const login=await (async()=>{const t0=Date.now();await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);await page.locator('input[type="password"]').first().fill(account.password);await page.locator('button[type="submit"]').first().click();await page.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:60000});await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});await page.waitForLoadState('networkidle').catch(()=>{});await page.waitForTimeout(4000);return {ms:Date.now()-t0};})();

const reads=[
 ['auth/session','GET','/metaontoos-platform/auth/session'],
 ['personal-runtime','GET','/metaontoos-platform/personal-runtime'],
 ['kernel/models','GET','/metaontoos-platform/ontology-kernel-api/models'],
 ['kernel/model-detail','GET','/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/snapshot-5'],
 ['semantic/status','GET','/metaontoos-platform/semantic-data-api/status'],
 ['semantic/objects-page','GET','/metaontoos-platform/ontology-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5'],
 ['shared/state','GET','/metaontoos-platform/shared-api/state'],
 ['shared/history','GET','/metaontoos-platform/shared-api/history'],
 ['knowledge/search','POST','/metaontoos-platform/knowledge-api/search'],
 ['ai/employees','GET','/metaontoos-platform/ai-api/employees'],
 ['data/assets','GET','/metaontoos-platform/data-api/assets?page=1&pageSize=5'],
 ['data/services','GET','/metaontoos-platform/data-api/services'],
 ['data/governance','GET','/metaontoos-platform/data-api/governance?staleAfterHours=24'],
 ['semantic/mapping-runs','GET','/metaontoos-platform/semantic-data-api/mapping/runs?page=1&pageSize=5'],
 ['application/capability','POST','/metaontoos-platform/application-api/capability'],
];
const bodies={'knowledge/search':JSON.stringify({query:'设备',limit:3}),'application/capability':JSON.stringify({})};

const run=async(name,method,path,body)=>{
 const started=Date.now();
 try{
  const response=await page.evaluate(async({method,path,body})=>{const r=await fetch(path,{method,headers:body?{'Content-Type':'application/json'}:undefined,body,credentials:'same-origin',signal:AbortSignal.timeout(30000)});const text=await r.text();return {status:r.status,text:text.slice(0,500),bytes:text.length};},{method,path,body});
  return {name,status:response.status,ms:Date.now()-started,bytes:response.bytes,snippet:response.text};
 }catch(error){return {name,error:String(error?.message??error),ms:Date.now()-started};}
};

const rounds=[];
for(let i=0;i<2;i++){
 const results=[];
 for(const [name,method,path] of reads)results.push(await run(name,method,path,bodies[name]));
 rounds.push({round:i+1,at:new Date().toISOString(),results});
}

// Concurrency burst: 16 simultaneous workspace-state reads through the authenticated host path.
const burstStarted=Date.now();
const burst=await page.evaluate(async()=>{
 const one=async()=>{const started=performance.now();try{const r=await fetch('/metaontoos-platform/data-api/services',{credentials:'same-origin',signal:AbortSignal.timeout(30000)});await r.text();return {status:r.status,ms:Math.round(performance.now()-started)};}catch(error){return {status:0,ms:Math.round(performance.now()-started),error:String(error?.message??error)};}};
 return await Promise.all(Array.from({length:16},one));
});
const burstMs=Date.now()-burstStarted;

// Object page query (POST but read-only) against the published snapshot.
const objectQuery=await run('ontology/objects-query','POST','/metaontoos-platform/ontology-api/objects/query',JSON.stringify({request:{objectId:'object-poc-material',mode:'published',version:'snapshot-5',page:1,pageSize:5,aggregates:[]}}));

// A fresh login timing run, executed warm.
const timing=await loginTiming();
await writeFile(resolve(here,'..','login-timing-local.json'),JSON.stringify({probedAt:new Date().toISOString(),runtimeRevision:rev,timing},null,2)+'\n','utf8');
const report={probedAt:new Date().toISOString(),runtimeRevision:rev,login,rounds,burst:{concurrency:16,totalMs:burstMs,statuses:burst.map(x=>x.status),latenciesMs:burst.map(x=>x.ms).sort((a,b)=>a-b)},objectQuery};
await writeFile(resolve(here,'..','probe-api-smoke-local.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify({login,summary:rounds.map(r=>r.results.map(x=>x.name+':'+(x.status??x.error))),burst:{totalMs:burstMs,statuses:burst.map(x=>x.status),maxMs:Math.max(...burst.map(x=>x.ms))},objectQuery:{status:objectQuery.status,ms:objectQuery.ms,snippet:objectQuery.snippet},timing},null,2));
await browser.close();
