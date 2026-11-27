// Acceptance probe B2: shared history carries field-level before/after evidence.
import fs from 'node:fs';
import path from 'node:path';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'networkidle',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();await page.waitForURL('**/workbench',{timeout:30000});
const call=async(method,path,body)=>page.evaluate(async({method,path,body})=>{const r=await fetch(`/metaontoos-platform/shared-api${path}`,{method,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let parsed;try{parsed=JSON.parse(text)}catch{parsed=text.slice(0,500)}return{status:r.status,body:parsed}},{method,path,body});
const before=await call('GET','/history');
const changes=Array.isArray(before.body)?before.body.flatMap(entry=>entry.changes??[]):[];
const modified=changes.find(change=>change.kind==='modified'&&change.before&&change.after);
const checks={
  historyStatus:before.status,
  entries:Array.isArray(before.body)?before.body.length:null,
  entriesWithChanges:Array.isArray(before.body)?before.body.filter(entry=>Array.isArray(entry.changes)&&entry.changes.length>0).length:0,
  hasModified:Boolean(modified),
  hasFieldNames:Boolean(modified&&Array.isArray(modified.fields)&&modified.fields.length),
  hasBeforeAfter:Boolean(modified&&modified.before&&modified.after&&JSON.stringify(modified.before)!==JSON.stringify(modified.after)),
  noSecrets:JSON.stringify(before.body).match(/vault|password|secret|credential-value/i)===null,
};
const verdict=checks.historyStatus===200&&checks.entries>0&&checks.entriesWithChanges>0&&checks.hasModified&&checks.hasFieldNames&&checks.hasBeforeAfter&&checks.noSecrets;
const out={verdict,checks,sample:modified??null,entries:Array.isArray(before.body)?before.body.slice(0,5):before.body};
const dir='verification/2026-11-26-round1/acceptance/b2-history';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify({verdict,checks,response:before.body},null,2));
await browser.close();if(!verdict)process.exit(1);
