// Read-only: list objects via semantic-data-api page route, then query one published object.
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
const page=await (await browser.newContext()).newPage();
await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);
await page.locator('input[type="password"]').first().fill(account.password);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:60000});
await page.goto(origin+'/workbench',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
await page.waitForTimeout(2000);
const out={};
out.page=await page.evaluate(async()=>{const r=await fetch('/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=5',{credentials:'same-origin'});const t=await r.text();return {status:r.status,text:t.slice(0,1500)};});
let items=[];try{items=JSON.parse(out.page.text).items??[];}catch{}
out.firstItems=items.slice(0,5).map(x=>({objectId:x.objectId,id:x.id,name:x.name,label:x.label}));
const candidate=items.find(x=>/^object-/.test(x.objectId??x.id??''))??items[0];
out.candidate=candidate;
if(candidate){
 const objectId=candidate.objectId??candidate.id;
 for(const mode of ['published','draft']){
  out['query-'+mode]=await page.evaluate(async({objectId,mode})=>{const r=await fetch('/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({request:{objectId,mode,version:'snapshot-5',page:1,pageSize:5,aggregates:[]}})});const t=await r.text();return {status:r.status,text:t.slice(0,600)};},{objectId,mode});
 }
}
await writeFile(resolve(here,'..','probe-object-read2-local.json'),JSON.stringify({probedAt:new Date().toISOString(),runtimeRevision:process.env.LOCAL_REV??'unknown',out},null,2)+'\n','utf8');
console.log(JSON.stringify(out,null,2).slice(0,4000));
await browser.close();
