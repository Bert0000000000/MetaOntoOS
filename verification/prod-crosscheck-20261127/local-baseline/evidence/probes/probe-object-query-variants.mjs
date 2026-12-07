// Read-only diagnostic: object query mode/version variants.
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
const variants=[
 ['partner published no version','partner','published',undefined],
 ['partner published 1.1','partner','published','1.1'],
 ['partner published v1.1','partner','published','v1.1'],
 ['partner published 1.0','partner','published','1.0'],
 ['partner draft','partner','draft',undefined],
 ['object-poc-material published no version','object-poc-material','published',undefined],
 ['object-poc-material published v1.0','object-poc-material','published','v1.0'],
 ['object-excel-demo-device-1015 draft','object-excel-demo-device-1015','draft',undefined],
];
const results=[];
for(const [name,objectId,mode,version] of variants){
 const body=JSON.stringify({request:{objectId,mode,...(version===undefined?{}:{version}),page:1,pageSize:3,aggregates:[]}});
 const started=Date.now();
 const r=await page.evaluate(async(body)=>{const res=await fetch('/metaontoos-platform/ontology-api/objects/query',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(30000)});const text=await res.text();return {status:res.status,text:text.slice(0,300)};},body);
 results.push({name,objectId,mode,version,status:r.status,ms:Date.now()-started,snippet:r.text});
}
await writeFile(resolve(here,'..','probe-object-query-variants-local.json'),JSON.stringify({probedAt:new Date().toISOString(),results},null,2)+'\n','utf8');
console.log(JSON.stringify(results.map(r=>[r.name,r.status,r.ms,r.snippet.slice(0,120)]),null,2));
await browser.close();
