// Read-only: compare the kernel head and the legacy archive model (release counts).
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
const context=await browser.newContext();
const page=await context.newPage();
await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);
await page.locator('input[type="password"]').first().fill(account.password);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:60000});
const get=async path=>{const r=await page.evaluate(async path=>{const res=await fetch(path,{credentials:'same-origin',signal:AbortSignal.timeout(30000)});const text=await res.text();return {status:res.status,text};},path);return r;};
const summary=input=>{
 try{const j=typeof input==='string'?JSON.parse(input):input;const m=j.definition??j.model??j.archive?.model??j;const rel=(m.releases??m.snapshot?.model?.releases??[]);
  return {version:m.version??j.version??null,releases:rel.map(r=>({version:r.version,objectId:r.objectId,publication:r.publication})),keys:Object.keys(j).slice(0,12)};
 }catch(e){return {parseError:String(e)}};
};
const out={probedAt:new Date().toISOString(),checks:[]};
for(const path of ['/metaontoos-platform/ontology-kernel-api/models/local-ontology','/metaontoos-platform/ontology-api/archive/model','/metaontoos-platform/ontology-api/modeling/registration-context']){
 const r=await get(path);out.checks.push({path,status:r.status,summary:r.status===200?summary(r.text):r.text.slice(0,200)});
}
await writeFile(resolve(here,'..','probe-kernel-vs-archive-local.json'),JSON.stringify(out,null,2)+'\n','utf8');
console.log(JSON.stringify(out,null,2));
await browser.close();
