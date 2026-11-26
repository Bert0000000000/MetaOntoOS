import fs from 'node:fs';
import crypto from 'node:crypto';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE='http://127.0.0.1:3103',SERVICE='32ce328b-a5ab-4c07-8b77-a0fc8ce153b7',HIDDEN='property-poc-material-name';
const stamp=Date.now().toString(36),suffix=stamp.slice(-6);
const roleId=`c8-role-${suffix}`,memberId=`c8-member-${suffix}`,email=`c8-${suffix}@example.test`,passphrase=`C8-${crypto.randomUUID()}!Aa1`;
const out={startedAt:new Date().toISOString(),serviceId:SERVICE,hiddenField:HIDDEN,checks:{},setup:{},cleanup:{},verdict:false};
const browser=await chromium.launch({headless:true});
const admin=await browser.newPage(),member=await browser.newPage();
async function login(page,mail,pw){
  await page.goto(`${BASE}/login`,{waitUntil:'domcontentloaded'});
  await page.getByLabel('工作邮箱').fill(mail);await page.getByLabel('密码').fill(pw);
  await page.getByRole('button',{name:'登录并进入工作台'}).click();
  await page.waitForURL('**/workbench',{timeout:60000,waitUntil:'commit'});await page.waitForTimeout(2500);
}
async function call(page,method,path,body){
  return page.evaluate(async({method,path,body})=>{const r=await fetch(`/metaontoos-platform${path}`,{method,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let value;try{value=JSON.parse(text)}catch{value=text.slice(0,1000)}return{status:r.status,body:value}},{method,path,body});
}
function rev(snapshot){const v=snapshot?.state?.revision??snapshot?.revision;if(!Number.isSafeInteger(v))throw new Error('shared revision missing');return v}
async function command(action,payload){const s=await call(admin,'GET','/shared-api/state');if(s.status!==200)throw new Error(`state ${s.status}`);const r=await call(admin,'POST','/shared-api/commands',{revision:rev(s.body),action,payload});if(r.status!==200)throw new Error(`${action} ${r.status} ${JSON.stringify(r.body).slice(0,500)}`);return r.body}
try{
  await login(admin,account.email,account.password);
  const state=await call(admin,'GET','/shared-api/state');
  const resources=state.body.state.resources.map(r=>r.id);
  out.setup.resources=resources;
  if(!resources.includes('data')||!resources.includes('ontology'))throw new Error('platform resources missing');
  const grants=[
    {resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[HIDDEN]},
    {resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}
  ];
  await command('role-save',{id:roleId,name:`C8 字段掩码验收角色 ${suffix}`,grants});
  await command('role-publish',{id:roleId});
  await command('member-save',{id:memberId,name:`C8 验收成员 ${suffix}`,kind:'human',email,roleIds:[roleId],delegateId:''});
  const created=await call(admin,'POST','/auth/accounts',{principalId:memberId,email,password:passphrase});
  out.setup.roleId=roleId;out.setup.memberId=memberId;out.setup.accountStatus=created.status;
  if(created.status!==200)throw new Error(`account ${created.status} ${JSON.stringify(created.body).slice(0,500)}`);
  await login(member,email,passphrase);
  const denied=await call(member,'POST',`/data-api/services/${SERVICE}/invoke`,{requestId:crypto.randomUUID(),consumerId:memberId,limit:2});
  out.checks.unapproved={status:denied.status,code:denied.body?.code};
  const registered=await call(admin,'POST',`/data-api/services/${SERVICE}/consumers`,{consumerId:memberId,label:'C8 字段掩码验收',quotaPerHour:100});
  out.setup.register=registered.status;
  const approved=await call(admin,'POST',`/data-api/services/${SERVICE}/consumers/${memberId}/approve`,{});
  out.setup.approve=approved.status;
  const invoked=await call(member,'POST',`/data-api/services/${SERVICE}/invoke`,{requestId:crypto.randomUUID(),consumerId:memberId,limit:2});
  out.invocation={status:invoked.status,columns:invoked.body?.columns?.map(c=>c.id),rows:invoked.body?.rows,evidence:invoked.body?.evidence?{maskedColumns:invoked.body.evidence.maskedColumns,source:invoked.body.evidence.source}:undefined,code:invoked.body?.code,message:invoked.body?.message};
  const cols=invoked.body?.columns?.map(c=>c.id)??[];
  out.checks.masked=invoked.status===200&&!cols.includes(HIDDEN)&&cols.includes('property-poc-material-code')&&(invoked.body.rows??[]).length>0&&(invoked.body.rows??[]).every(r=>r.values.length===cols.length);
  out.checks.beforeMasked=!cols.includes(HIDDEN);
  out.checks.codeVisible=cols.includes('property-poc-material-code');
  out.checks.rowsPresent=(invoked.body?.rows??[]).length>0;
  const oracle=await call(member,'POST',`/data-api/services/${SERVICE}/invoke`,{requestId:crypto.randomUUID(),consumerId:memberId,filters:[{columnId:'property-poc-material-safety-stock',op:'eq',value:'0'}]});
  out.checks.filterOracle={status:oracle.status,code:oracle.body?.code};
  out.verdict=out.checks.unapproved.status===403&&out.checks.masked===true&&oracle.status===422&&oracle.body?.code==='SERVICE_UNKNOWN_COLUMN';
}catch(error){out.error=String(error?.stack??error)}finally{
  try{if(out.setup.register===200){await call(admin,'POST',`/data-api/services/${SERVICE}/consumers/${memberId}/revoke`,{});out.cleanup.revoke=200}}catch(e){out.cleanup.revoke=String(e)}
  try{await call(admin,'POST','/shared-api/commands',{revision:rev((await call(admin,'GET','/shared-api/state')).body),action:'member-status',payload:{id:memberId,status:'disabled'}});out.cleanup.memberDisabled=true}catch(e){out.cleanup.memberDisabled=String(e)}
  try{await call(admin,'POST','/shared-api/commands',{revision:rev((await call(admin,'GET','/shared-api/state')).body),action:'role-status',payload:{id:roleId,status:'disabled'}});out.cleanup.roleDisabled=true}catch(e){out.cleanup.roleDisabled=String(e)}
  out.finishedAt=new Date().toISOString();
  fs.mkdirSync('verification/2026-11-26-round1/acceptance/c8-field-mask',{recursive:true});
  fs.writeFileSync('verification/2026-11-26-round1/acceptance/c8-field-mask/result.json',JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify(out,null,2));
  await browser.close();
}
