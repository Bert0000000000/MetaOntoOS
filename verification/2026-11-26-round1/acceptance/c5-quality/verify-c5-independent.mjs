// Read-only independent check of C5 evidence: dataset rules, sync run, latest quality check.
import fs from 'node:fs';

const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const datasetId='d73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const runId='4b5f4774-a914-4255-be52-c2d00efa2f8b';
const sourceId='fb74c705-0e8d-4a5f-a736-eebb00de8b82';
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
await page.goto('http://127.0.0.1:3103/login',{waitUntil:'networkidle',timeout:30000});
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button',{name:'登录并进入工作台'}).click();
await page.waitForURL('**/workbench',{timeout:30000});
const call=async(m,route)=>page.evaluate(async({m,route})=>{
  const r=await fetch(`/metaontoos-platform/data-api${route}`,{method:m,credentials:'same-origin'});
  const t=await r.text();let b;try{b=JSON.parse(t)}catch{b=t.slice(0,500)}
  return{status:r.status,body:b};
},{m,route});

const [datasetRes,runRes,checkRes,sourcesRes]=await Promise.all([
  call('GET',`/integration/datasets/${datasetId}`),
  call('GET',`/integration/runs/${runId}`),
  call('GET',`/integration/datasets/${datasetId}/quality-checks`),
  call('GET','/integration/sources'),
]);
const sources=sourcesRes.body?.items??sourcesRes.body?.sources??[];
const dataset=datasetRes.body?.dataset??null;
const run=runRes.body??null;
const check=checkRes.body??null;
const source=sources.find(x=>x.id===sourceId)??null;
const rules=dataset?.qualityRules??[];
const missing=check?.rules?.find(r=>r.ruleId==='rule_missing1');
const range=check?.rules?.find(r=>r.ruleId==='rule_range1');
const raw=JSON.stringify(check??{});
const assertions={
  datasetReadable:datasetRes.status===200&&dataset!==null,
  datasetActive:dataset?.status==='active',
  policyOff:dataset?.qualityPolicy==='off',
  twoRules:rules.length===2,
  missingRuleColumn:rules.find(r=>r.id==='rule_missing1')?.columnIds?.includes('/note')??false,
  rangeRuleColumn:rules.find(r=>r.id==='rule_range1')?.columnIds?.includes('/amount')??false,
  fieldsIncludePaths:['/id','/amount','/note'].every(p=>(dataset?.fields??[]).some(f=>f.path===p)),
  runSucceeded:run?.status==='succeeded'&&run?.rowCount===3,
  checkFailed:check?.status==='failed',
  checkRows:check?.rowCount===3&&check?.issueCount===2,
  missingIssue:missing?.issues?.length===1&&missing.issues[0].row===2&&missing.issues[0].columnIds?.includes('/note')&&missing.issues[0].message==='必填列为空。',
  rangeIssue:range?.issues?.length===1&&range.issues[0].row===3&&range.issues[0].columnIds?.includes('/amount'),
  noRawValues:!raw.includes('2026-01-01')&&!raw.includes('"bad"'),
  sourceListed:sourcesRes.status===200&&source!==null,
  sourceActive:source?.status==='active',
  checkHasRuleVersion:typeof check?.ruleVersion==='string'&&check.ruleVersion.length>0,
  checkScopeAllRows:check?.scope==='all-committed-rows',
};
const result={runtimeRevision:'b98df28f3cd89dde98a2a8668bcbd7fe2e35a625',probedAt:new Date().toISOString(),datasetId,runId,sourceId,assertions,dataset:{status:dataset?.status,qualityPolicy:dataset?.qualityPolicy,fieldCount:dataset?.fields?.length,rules:rules.map(r=>({id:r.id,type:r.type,columnIds:r.columnIds,enabled:r.enabled}))},run:{status:run?.status,rowCount:run?.rowCount},check:{status:check?.status,rowCount:check?.rowCount,issueCount:check?.issueCount,ruleVersion:check?.ruleVersion,scope:check?.scope,rules:(check?.rules??[]).map(r=>({ruleId:r.ruleId,columnIds:r.columnIds,issueCount:r.issues?.length,issues:r.issues}))},source:{listed:source!==null,status:source?.status,listStatus:sourcesRes.status}};
fs.writeFileSync('verification/2026-11-26-round1/acceptance/c5-quality/independent.json',JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
await browser.close();
if(!assertions.datasetReadable||!assertions.twoRules||!assertions.checkFailed||!assertions.checkRows||!assertions.missingIssue||!assertions.rangeIssue||!assertions.noRawValues)process.exit(1);
