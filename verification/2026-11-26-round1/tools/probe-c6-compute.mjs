// Acceptance probe C6: compute definition reproducibility and version truthfulness.
import fs from 'node:fs';
import path from 'node:path';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'networkidle',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();await page.waitForURL('**/workbench',{timeout:30000});
const call=async(p,m,path,body)=>page.evaluate(async({p,m,path,body})=>{const r=await fetch(`/metaontoos-platform/${p}${path}`,{method:m,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const t=await r.text();let b;try{b=JSON.parse(t)}catch{b=t.slice(0,500)}return{status:r.status,body:b}},{p,m,path,body});
const assets=await call('data-api','GET','/assets');if(assets.status!==200)throw new Error('assets '+assets.status);
const asset=assets.body.items.find(x=>x.name==='演示设备台账');
const list=await call('data-api','GET','/compute/definitions');
const name='验收：设备台账可复现派生表';
let def=list.body.items.find(x=>x.name===name);
if(!def){const c=await call('data-api','POST','/compute/definitions',{name,definition:{kind:'query',sources:[{kind:'asset',id:asset.id}],fields:['column-1','column-2'],filters:[],sort:[],limit:3}});if(c.status!==200)throw new Error('create '+c.status+' '+JSON.stringify(c.body));def=c.body;}
const run=(requestId)=>call('data-api','POST',`/compute/definitions/${def.id}/runs`,{requestId});
const r1=await run(`c6-repro-a-${Date.now()}`);const r2=await run(`c6-repro-b-${Date.now()}`);
const replay=await call('data-api','POST',`/compute/definitions/${def.id}/runs`,{requestId:r1.body.evidence.requestId});
const up=await call('data-api','PUT',`/compute/definitions/${def.id}`,{revision:def.revision,name:def.name,definition:{...def.definition,fields:['column-1','column-3'],limit:3}});
const r3=await call('data-api','POST',`/compute/definitions/${def.id}/runs`,{requestId:`c6-repro-c-${Date.now()}`});
const runs=await call('data-api','GET',`/compute/runs?definitionId=${def.id}&limit=10`);
const fresh=await call('data-api','GET',`/compute/definitions/${def.id}`);
const checks={
 createStatus:def.status??200, run1:r1.status, run2:r2.status, replay:replay.status, update:up.status, run3:r3.status,
 sameOutput:r1.body.evidence?.output?.sha256===r2.body.evidence?.output?.sha256 && r1.body.evidence?.output?.rowCount===r2.body.evidence?.output?.rowCount,
 replaySame:replay.body.id===r1.body.id,
 definitionRevisionAdvanced:fresh.body.revision===def.revision+1 && fresh.body.digest!==def.digest,
 oldRunPinned:r1.body.evidence?.definition?.revision===def.revision && r1.body.evidence?.definition?.digest===def.digest,
 newRunCurrent:r3.body.evidence?.definition?.revision===fresh.body.revision && r3.body.evidence?.definition?.digest===fresh.body.digest,
 listCount:Array.isArray(runs.body.items)?runs.body.items.length:null,
};
const verdict=checks.run1===200&&checks.run2===200&&checks.replay===200&&checks.update===200&&checks.run3===200&&checks.sameOutput&&checks.replaySame&&checks.definitionRevisionAdvanced&&checks.oldRunPinned&&checks.newRunCurrent;
const out={verdict,checks,definitionId:def.id,original:{revision:def.revision,digest:def.digest},updated:{revision:fresh.body.revision,digest:fresh.body.digest},run1:{id:r1.body.id,evidence:r1.body.evidence},run3:{id:r3.body.id,evidence:r3.body.evidence},replay:{id:replay.body.id,evidence:replay.body.evidence}};
const dir='verification/2026-11-26-round1/acceptance/c6-compute';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify({verdict,checks,definitionId:def.id,output:r1.body.evidence?.output,oldRevision:r1.body.evidence?.definition,newRevision:r3.body.evidence?.definition},null,2));
await browser.close();if(!verdict)process.exit(1);
