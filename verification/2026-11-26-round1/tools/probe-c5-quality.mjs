// Acceptance probe C5: dataset quality rules produce field-locatable issues through the public data API.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {randomUUID} from 'node:crypto';

const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const records=[
  {id:'A',amount:10,note:'2026-01-01'},
  {id:'A',amount:20,note:''},
  {id:'C',amount:200,note:'bad'},
];
const server=http.createServer((req,res)=>{
  if(req.url!=='/items'){res.statusCode=404;res.end('not found');return;}
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({data:records}));
});
await new Promise((resolve,reject)=>server.listen(3137,'127.0.0.1',resolve).once('error',reject));
const port=server.address().port;

const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'networkidle',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();await page.waitForURL('**/workbench',{timeout:30000});
const call=async(p,m,route,body)=>page.evaluate(async({p,m,route,body})=>{const r=await fetch(`/metaontoos-platform/${p}${route}`,{method:m,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const t=await r.text();let b;try{b=JSON.parse(t)}catch{b=t.slice(0,500)}return{status:r.status,body:b}},{p,m,route,body});

const source=await call('data-api','POST','/integration/sources',{
  requestId:randomUUID(),name:`验收：C5质量来源-${Date.now()}`,description:'C5 质量规则验证',status:'active',
  config:{url:`http://127.0.0.1:${port}/items`,method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath:'',pagination:{kind:'none'}},
});
if(source.status!==200)throw new Error('create source '+source.status+' '+JSON.stringify(source.body));
const sourceId=source.body.id,sourceRevision=source.body.revision;
const inspected=await call('data-api','POST',`/integration/sources/${sourceId}/inspect`,{revision:sourceRevision});
if(inspected.status!==200)throw new Error('inspect '+inspected.status+' '+JSON.stringify(inspected.body));
const inspectRevision=inspected.body.revision??sourceRevision;
const fields=[{name:'编号',path:'/id'},{name:'金额',path:'/amount'},{name:'日期',path:'/note'}];
const dataset=await call('data-api','POST','/integration/datasets',{
  requestId:randomUUID(),name:`验收：C5订单质量-${Date.now()}`,description:'C5 质量规则验证',sourceId,sourceRevision:inspectRevision,mode:'copy',fields,status:'active',
});
if(dataset.status!==200)throw new Error('create dataset '+dataset.status+' '+JSON.stringify(dataset.body));
const datasetId=dataset.body.dataset.id;
const sync=await call('data-api','POST',`/integration/datasets/${datasetId}/runs`,{requestId:randomUUID(),revision:dataset.body.dataset.revision,kind:'sync'});
if(sync.status!==200)throw new Error('sync '+sync.status+' '+JSON.stringify(sync.body));
let run=sync.body;
for(let i=0;i<100&&['pending','running'].includes(run.status);i++){await new Promise(r=>setTimeout(r,200));const got=await call('data-api','GET',`/integration/runs/${run.id}`);run=got.body;}
if(run.status!=='succeeded')throw new Error('sync run '+run.status+' '+JSON.stringify(run));

const fresh=await call('data-api','GET',`/integration/datasets/${datasetId}`);
if(fresh.status!==200)throw new Error('dataset '+fresh.status);
const detail=fresh.body.dataset;
const rules=[
  {id:'rule_missing1',name:'日期必填',type:'missing',columnIds:['/note'],severity:'error',enabled:true,params:{}},
  {id:'rule_range1',name:'金额范围',type:'range',columnIds:['/amount'],severity:'error',enabled:true,params:{kind:'number',min:0,max:100}},
];
const saved=await call('data-api','PUT',`/integration/datasets/${datasetId}`,{
  name:detail.name,description:detail.description,sourceId:detail.sourceId,sourceRevision:detail.sourceRevision,
  mode:detail.mode,fields:detail.fields,status:detail.status,revision:detail.revision,qualityRules:rules,qualityPolicy:'off',
  ...(detail.schedule?{schedule:detail.schedule}:{}),
});
if(saved.status!==200)throw new Error('save rules '+saved.status+' '+JSON.stringify(saved.body));
const check=await call('data-api','POST',`/integration/datasets/${datasetId}/quality-checks`,{revision:saved.body.dataset.revision});
if(check.status!==200)throw new Error('quality check '+check.status+' '+JSON.stringify(check.body));
const result=check.body;
const missing=result.rules?.find(r=>r.ruleId==='rule_missing1');
const range=result.rules?.find(r=>r.ruleId==='rule_range1');
const firstIssue=missing?.issues?.[0]??null;
const checks={
  sourceCreated:source.status===200,
  inspected:inspected.status===200,
  datasetCreated:dataset.status===200,
  syncSucceeded:run.status==='succeeded',
  rulesSaved:saved.body.dataset?.qualityRules?.length===2,
  checkFailed:result.status==='failed',
  issueCount:result.issueCount,
  missingRow:firstIssue?.row??null,
  missingColumns:firstIssue?.columnIds??null,
  rangeRows:range?.issues?.map(i=>i.row)??null,
  noRawValues:!JSON.stringify(result).includes('2026-01-01'),
};
const verdict=checks.sourceCreated&&checks.inspected&&checks.datasetCreated&&checks.syncSucceeded&&checks.rulesSaved&&checks.checkFailed&&checks.issueCount===2&&checks.missingRow===2&&Array.isArray(checks.missingColumns)&&checks.missingColumns.includes('/note')&&Array.isArray(checks.rangeRows)&&checks.rangeRows.length===1&&checks.rangeRows[0]===3&&checks.noRawValues;
const out={verdict,checks,source:{id:sourceId,revision:sourceRevision},inspectRevision,datasetId,datasetRevision:saved.body.dataset.revision,run:{id:run.id,status:run.status,rowCount:run.rowCount},check:{
  id:result.id,status:result.status,rowCount:result.rowCount,issueCount:result.issueCount,
  rules:(result.rules??[]).map(r=>({ruleId:r.ruleId,columnIds:r.columnIds,issueCount:r.issues?.length,issues:r.issues})),
}};
const dir='verification/2026-11-26-round1/acceptance/c5-quality';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify({verdict,checks,datasetId,check:out.check},null,2));
await browser.close();server.close();if(!verdict)process.exit(1);
