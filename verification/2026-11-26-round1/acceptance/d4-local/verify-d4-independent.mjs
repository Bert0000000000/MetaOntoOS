// Read-only independent readback of D4 local model calls and resources.
import fs from 'node:fs';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const calls=[
 {name:'ok',callId:'5a388d8d-e2af-47ad-af83-d1d39a75249f',resourceId:'17ba59bc-aa09-4166-8cc9-6149bef93b61'},
 {name:'rate',callId:'76d8351c-c3f5-48b5-8d0a-3b3200c942c5',resourceId:'be91ddb3-9332-42c2-82b3-b86e8138f5f3'},
 {name:'fail',callId:'7f644775-12b0-4a44-84b6-16e0e8262fdf',resourceId:'c09883a4-6781-44c4-bc90-859d206faf0b'},
 {name:'timeout',callId:'3354b3eb-1a1c-4681-8a55-224aee50f6d6',resourceId:'6076fd19-4adb-4d89-93be-a7d5094d498d'},
 {name:'origin',callId:'196c1dc9-900e-4f75-9967-7af5a0b11739',resourceId:'d4582f16-6849-4850-8095-ea3ced8f3d64'},
];
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'networkidle',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();await page.waitForURL('**/workbench',{timeout:30000});
const call=async(route)=>page.evaluate(async({route})=>{const r=await fetch(`/metaontoos-platform/ai-api${route}`,{credentials:'same-origin'});const t=await r.text();let b;try{b=JSON.parse(t)}catch{b=null}return{status:r.status,body:b,text:t.slice(0,2000)}},{route});
const out={probedAt:new Date().toISOString(),runtimeRevision:'162509dfb2d1e4329f1cab9b72480040b9959fb9',calls:[],resources:[]};
for(const c of calls){
 const r=await call(`/model-calls/${c.callId}`);
 const rec=r.body??{};
 out.calls.push({name:c.name,status:r.status,recordStatus:rec.status,errorCode:rec.errorCode??null,output:rec.output??null,secretLike:r.text.includes('d4-local-secret-')});
 const rr=await call(`/resources/${c.resourceId}`);
 out.resources.push({name:c.name,status:rr.status,resourceStatus:rr.body?.status??null,errorCode:rr.body?.errorCode??null});
}
const secretLeaks=out.calls.filter(x=>x.secretLike);
out.assertions={
 okSucceeded:out.calls.find(x=>x.name==='ok')?.recordStatus==='succeeded'&&out.calls.find(x=>x.name==='ok')?.output==='OK',
 rateLimited:out.calls.find(x=>x.name==='rate')?.errorCode==='PROVIDER_RATE_LIMITED',
 unavailable:out.calls.find(x=>x.name==='fail')?.errorCode==='PROVIDER_UNAVAILABLE',
 timeout:out.calls.find(x=>x.name==='timeout')?.recordStatus==='unknown'&&out.calls.find(x=>x.name==='timeout')?.errorCode==='PROVIDER_TIMEOUT',
 originRejected:out.calls.find(x=>x.name==='origin')?.errorCode==='MODEL_ORIGIN_NOT_APPROVED',
 noSecretLeak:secretLeaks.length===0,
 resourcesDisabled:out.resources.every(x=>x.resourceStatus==='disabled'),
};
fs.writeFileSync('verification/2026-11-26-round1/acceptance/d4-local/independent.json',JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,2));
await browser.close();
if(!Object.values(out.assertions).every(Boolean))process.exit(1);
