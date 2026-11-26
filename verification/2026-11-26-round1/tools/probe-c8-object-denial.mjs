import fs from 'node:fs';
import crypto from 'node:crypto';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE='http://127.0.0.1:3103';
const stamp=Date.now().toString(36),suffix=stamp.slice(-6);
const roleId=`c8-deny-role-${suffix}`,memberId=`c8-deny-member-${suffix}`,email=`c8-deny-${suffix}@example.test`,passphrase=`C8-${crypto.randomUUID()}!Aa1`;
const out={startedAt:new Date().toISOString(),checks:{},setup:{},cleanup:{},verdict:false};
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
  const page=await call(admin,'GET','/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&pageSize=2');
  const realId=page.body?.items?.[0]?.objectId,otherId=page.body?.items?.[1]?.objectId;
  if(!realId||!otherId)throw new Error(`object discovery ${page.status} ${JSON.stringify(page.body).slice(0,400)}`);
  out.setup.realObjectId=realId;out.setup.otherObjectId=otherId;
  await command('role-save',{id:roleId,name:`C8 对象拒绝验收角色 ${suffix}`,grants:[{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}]});
  await command('role-publish',{id:roleId});
  await command('member-save',{id:memberId,name:`C8 对象拒绝成员 ${suffix}`,kind:'human',email,roleIds:[roleId],delegateId:''});
  const created=await call(admin,'POST','/auth/accounts',{principalId:memberId,email,password:passphrase});
  out.setup.accountStatus=created.status;
  if(created.status!==200)throw new Error(`account ${created.status}`);
  await login(member,email,passphrase);
  const real=await call(member,'GET',`/semantic-data-api/objects/${encodeURIComponent(realId)}`);
  const fake=await call(member,'GET',`/semantic-data-api/objects/${encodeURIComponent('not-a-real-object-'+suffix)}`);
  const catalog=await call(member,'GET','/semantic-data-api/catalog');
  const paths=await call(member,'GET',`/semantic-data-api/paths?modelId=local-ontology&version=23.1&from=${encodeURIComponent(realId)}&to=${encodeURIComponent(otherId)}&maxDepth=2`);
  out.checks.realObject={status:real.status,code:real.body?.code,message:real.body?.message};
  out.checks.fakeObject={status:fake.status,code:fake.body?.code,message:fake.body?.message};
  out.checks.catalog={status:catalog.status,code:catalog.body?.code};
  out.checks.paths={status:paths.status,code:paths.body?.code,message:paths.body?.message};
  out.checks.sameDenial=real.status===fake.status&&real.body?.code===fake.body?.code&&real.status===403;
  out.checks.noExistenceLeak=JSON.stringify(real.body).replaceAll(realId,'<real>')===JSON.stringify(fake.body).replaceAll('not-a-real-object-'+suffix,'<fake>');
  out.checks.pathQuery={status:paths.status,code:paths.body?.code??null,message:paths.body?.message};
  out.verdict=out.checks.sameDenial===true&&out.checks.noExistenceLeak===true&&out.checks.catalog.status===403&&out.checks.pathQuery.status===403;
}catch(error){out.error=String(error?.stack??error)}finally{
  try{await call(admin,'POST','/shared-api/commands',{revision:rev((await call(admin,'GET','/shared-api/state')).body),action:'member-status',payload:{id:memberId,status:'disabled'}});out.cleanup.memberDisabled=true}catch(e){out.cleanup.memberDisabled=String(e)}
  try{await call(admin,'POST','/shared-api/commands',{revision:rev((await call(admin,'GET','/shared-api/state')).body),action:'role-status',payload:{id:roleId,status:'disabled'}});out.cleanup.roleDisabled=true}catch(e){out.cleanup.roleDisabled=String(e)}
  out.finishedAt=new Date().toISOString();
  fs.mkdirSync('verification/2026-11-26-round1/acceptance/c8-object-denial',{recursive:true});
  fs.writeFileSync('verification/2026-11-26-round1/acceptance/c8-object-denial/result.json',JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify(out,null,2));
  await browser.close();
}
