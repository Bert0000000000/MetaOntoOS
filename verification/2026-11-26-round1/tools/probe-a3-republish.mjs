// Acceptance probe A3: republishing the same published version is an idempotent success.
import fs from 'node:fs';
import path from 'node:path';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'domcontentloaded',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();await page.waitForURL('**/workbench',{timeout:60000,waitUntil:'commit'});await page.waitForTimeout(3000);
const call=async(method,path,body)=>page.evaluate(async({method,path,body})=>{const r=await fetch(`/metaontoos-platform/ontology-kernel-api${path}`,{method,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let parsed;try{parsed=JSON.parse(text)}catch{parsed=text.slice(0,500)}return{status:r.status,body:parsed}},{method,path,body});
const modelId='acceptance-r6-f1-20261126000349',version='1';
const before=await call('GET',`/models/${modelId}/versions/${version}`);
const directoryBefore=await call('GET','/models?page=1&pageSize=50');
if(before.status!==200||before.body?.status!=='published')throw new Error('target is not published: '+before.status);
const beforeRevision=before.body.revision,beforeDigest=before.body.digest;
const operationId=`a3-republish-${Date.now()}`;
const republish=await call('POST','/commands',{operationId,expectedRevision:beforeRevision,kind:'publishModel',payload:{modelId,version}});
const replay=await call('POST','/commands',{operationId,expectedRevision:beforeRevision,kind:'publishModel',payload:{modelId,version}});
const after=await call('GET',`/models/${modelId}/versions/${version}`);
const directoryAfter=await call('GET','/models?page=1&pageSize=50');
const targetCount=(directory)=>directory.body?.items?.filter(item=>item.modelId===modelId&&item.version===version).length??null;
const checks={
  beforePublished:before.body.status==='published',
  republishStatus:republish.status,
  already:republish.body?.already===true,
  republishCommitted:republish.body?.state==='committed',
  replayAlready:replay.body?.already===true,
  revisionUnchanged:after.body?.revision===beforeRevision,
  digestUnchanged:after.body?.digest===beforeDigest,
  versionCountUnchanged:targetCount(directoryBefore)===1&&targetCount(directoryAfter)===1,
  statusStillPublished:after.body?.status==='published',
};
const verdict=Object.values(checks).every(value=>value===true||value===200);
const out={verdict,checks,modelId,version,operationId,before:{status:before.status,revision:beforeRevision,digest:beforeDigest},republish:republish.body,replay:replay.body,after:{revision:after.body?.revision,digest:after.body?.digest,status:after.body?.status},versionCountBefore:targetCount(directoryBefore),versionCountAfter:targetCount(directoryAfter)};
const dir='verification/2026-11-26-round1/acceptance/a3-republish';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,2));await browser.close();if(!verdict)process.exit(1);
