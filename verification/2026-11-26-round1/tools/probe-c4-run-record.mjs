// Acceptance probe C4: one run record exposes batch, rows, duration, source snapshot and completeness.
import fs from 'node:fs';
import path from 'node:path';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'networkidle',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();await page.waitForURL('**/workbench',{timeout:30000});
const call=async(method,path,body)=>page.evaluate(async({method,path,body})=>{const r=await fetch(`/metaontoos-platform/data-api${path}`,{method,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let parsed;try{parsed=JSON.parse(text)}catch{parsed=text.slice(0,500)}return{status:r.status,body:parsed}},{method,path,body});
const list=await call('GET','/integration/runs?page=1&pageSize=50');
if(list.status!==200)throw new Error('runs '+list.status+' '+JSON.stringify(list.body).slice(0,300));
const succeeded=list.body.items.find(run=>run.status==='succeeded'&&run.complete);
const failed=list.body.items.find(run=>run.status==='failed'||run.status==='cancelled'||run.status==='interrupted');
const detail=succeeded?await call('GET',`/integration/runs/${succeeded.id}`):null;
const run=detail?.body??succeeded??null;
const checks={
  listStatus:list.status,
  runStatus:detail?.status??null,
  hasBatchId:typeof run?.batchId==='string'&&run.batchId.length>0,
  batchMatchesRequest:run?.batchId===run?.requestId,
  hasRows:Number.isInteger(run?.rowCount)&&run.rowCount>=0,
  hasDuration:Number.isFinite(run?.durationMs)&&run.durationMs>=0,
  completeMarked:run?.complete===true,
  hasSourceSnapshot:Boolean(run?.sourceSnapshot&&/^[a-f0-9]{64}$/.test(run.sourceSnapshot.digest)&&run.sourceSnapshot.sourceId&&run.sourceSnapshot.sourceRevision>=0&&run.sourceSnapshot.columnCount>=0),
  failureRecorded:Boolean(!failed||failed.error?.code),
  partialNotSucceeded:!failed||failed.status!=='succeeded'||failed.complete===true,
};
const verdict=checks.listStatus===200&&checks.runStatus===200&&checks.hasBatchId&&checks.batchMatchesRequest&&checks.hasRows&&checks.hasDuration&&checks.completeMarked&&checks.hasSourceSnapshot&&checks.failureRecorded&&checks.partialNotSucceeded;
const out={verdict,checks,run,runCount:list.body.items.length,failed:failed??null};
const dir='verification/2026-11-26-round1/acceptance/c4-run-record';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify({verdict,checks,run:{id:run?.id,batchId:run?.batchId,rowCount:run?.rowCount,durationMs:run?.durationMs,complete:run?.complete,sourceSnapshot:run?.sourceSnapshot}},null,2));
await browser.close();if(!verdict)process.exit(1);
