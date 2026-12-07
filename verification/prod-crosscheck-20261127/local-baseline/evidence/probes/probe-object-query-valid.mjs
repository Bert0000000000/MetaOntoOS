// Read-only: verify the published object query with the *object release* version (not the model snapshot version).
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
const context=await browser.newContext();
const page=await context.newPage();
await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);
await page.locator('input[type="password"]').first().fill(account.password);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:60000});
const call=async(name,method,path,body)=>{
 const started=Date.now();
 const r=await page.evaluate(async({method,path,body})=>{const res=await fetch(path,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:undefined,body,signal:AbortSignal.timeout(30000)});const text=await res.text();return {status:res.status,text:text.slice(0,600),bytes:text.length};},{method,path,body});
 return {name,status:r.status,ms:Date.now()-started,bytes:r.bytes,snippet:r.text};
};
const result=[];
for(const [objectId,version] of [['object-poc-material','v1.0'],['partner','1.1'],['partner','1.0'],['object-poc-material','snapshot-5']]){
 result.push(await call(`query ${objectId}@${version}`,'POST','/metaontoos-platform/ontology-api/objects/query',JSON.stringify({request:{objectId,mode:'published',version,page:1,pageSize:3,aggregates:[]}})));
}
for(const q of ['modelId=local-ontology&version=snapshot-5&page=1&pageSize=3','modelId=local-ontology&modelVersion=snapshot-5&page=1&pageSize=3']){
 result.push(await call('semantic page '+q,'GET','/metaontoos-platform/semantic-data-api/objects?'+q));
}
const out={probedAt:new Date().toISOString(),runtimeRevision:rev,results:result};
await writeFile(resolve(here,'..','probe-object-query-valid-local.json'),JSON.stringify(out,null,2)+'\n','utf8');
console.log(JSON.stringify(result.map(r=>({name:r.name,status:r.status,ms:r.ms,bytes:r.bytes,snippet:r.snippet.slice(0,200)})),null,2));
await browser.close();
