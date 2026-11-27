import fs from 'node:fs';
import crypto from 'node:crypto';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE='http://127.0.0.1:3103';
const stamp=Date.now().toString(36),suffix=stamp.slice(-6);
const roleId=`c8-obj-role-${suffix}`,memberId=`c8-obj-member-${suffix}`,email=`c8-obj-${suffix}@example.test`,passphrase=`C8-${crypto.randomUUID()}!Aa1`;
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
async function pickTarget(){
  const catalog=await call(admin,'GET','/semantic-data-api/catalog');
  if(catalog.status!==200)throw new Error(`catalog ${catalog.status}`);
  for(const entry of catalog.body.models??[]){
    const model=entry.model;
    const relations=await call(admin,'GET',`/semantic-data-api/relations?modelId=${encodeURIComponent(model.modelId)}&version=${encodeURIComponent(model.version)}&pageSize=20`);
    for(const relation of relations.status===200?relations.body.items??[]:[]){
      const ids=[...new Set((relation.participants??[]).map(p=>p.objectId))].filter(Boolean);
      if(ids.length<2)continue;
      const a=await call(admin,'GET',`/semantic-data-api/objects/${encodeURIComponent(ids[0])}`);
      const b=await call(admin,'GET',`/semantic-data-api/objects/${encodeURIComponent(ids[1])}`);
      if(a.status===200&&b.status===200)return {model,typeId:a.body?.typeId,objectIds:ids,a:ids[0],b:ids[1],relation,relations:relations.body.items??[]};
    }
  }
  for(const entry of catalog.body.models??[]){
    const model=entry.model;
    for(const type of entry.objectTypes??[]){
      const page=await call(admin,'GET',`/semantic-data-api/objects?modelId=${encodeURIComponent(model.modelId)}&version=${encodeURIComponent(model.version)}&typeId=${encodeURIComponent(type.id)}&pageSize=2`);
      if(page.status===200&&(page.body.items??[]).length>=2){
        const objects=page.body.items;
        return {model,typeId:type.id,a:objects[0].objectId,b:objects[1].objectId,relations:[]};
      }
    }
  }
  throw new Error('no published object with a readable pair');
}
try{
  await login(admin,account.email,account.password);
  const picked=await pickTarget();
  out.setup={modelId:picked.model.modelId,version:picked.model.version,typeId:picked.typeId,objectA:picked.a,objectB:picked.b,relationCount:picked.relations.length};
  const relation=picked.relations.find(r=>r.participants?.some(p=>p.objectId===picked.a)&&r.participants?.some(p=>p.objectId===picked.b))??picked.relations[0];
  if(relation)out.setup.relationId=relation.relationId;
  const grants=[
    {resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},
    {resourceId:`object:${picked.a}`,actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}
  ];
  await command('role-save',{id:roleId,name:`C8 对象授权验收角色 ${suffix}`,grants});
  await command('role-publish',{id:roleId});
  await command('member-save',{id:memberId,name:`C8 对象授权验收成员 ${suffix}`,kind:'human',email,roleIds:[roleId],delegateId:''});
  const created=await call(admin,'POST','/auth/accounts',{principalId:memberId,email,password:passphrase});
  out.setup.accountStatus=created.status;
  if(created.status!==200)throw new Error(`account ${created.status} ${JSON.stringify(created.body).slice(0,500)}`);
  await login(member,email,passphrase);
  const allowed=await call(member,'GET',`/semantic-data-api/objects/${encodeURIComponent(picked.a)}`);
  const denied=await call(member,'GET',`/semantic-data-api/objects/${encodeURIComponent(picked.b)}`);
  const fake=await call(member,'GET',`/semantic-data-api/objects/${encodeURIComponent('obj-missing-'+suffix)}`);
  out.checks.objectA={status:allowed.status,hasValues:Object.keys(allowed.body?.values??{}).length>0};
  out.checks.objectB={status:denied.status,code:denied.body?.code,message:denied.body?.message};
  out.checks.fake={status:fake.status,code:fake.body?.code,message:fake.body?.message};
  out.checks.sameDenial=denied.status===fake.status&&denied.body?.code===fake.body?.code&&denied.body?.message===fake.body?.message;
  let pathStatus=null,pathBodies=null;
  if(relation){
    const pathUrl=`/semantic-data-api/paths?modelId=${encodeURIComponent(picked.model.modelId)}&version=${encodeURIComponent(picked.model.version)}&from=${encodeURIComponent(picked.a)}&to=${encodeURIComponent(picked.b)}&maxDepth=3&limit=5`;
    const adminPath=await call(admin,'GET',pathUrl);
    const memberPath=await call(member,'GET',pathUrl);
    pathStatus={admin:adminPath.status,member:memberPath.status};
    pathBodies={admin:adminPath.body,member:memberPath.body};
    const adminPaths=adminPath.body?.paths??[];
    const memberPaths=memberPath.body?.paths??[];
    out.checks.pathAdmin={status:adminPath.status,count:adminPaths.length};
    out.checks.pathMember={status:memberPath.status,count:memberPaths.length,leak:JSON.stringify(memberPath.body).includes(picked.b)};
    out.checks.pathPruned=adminPaths.length>0&&memberPaths.length===0;
  }
  out.verdict=allowed.status===200&&out.checks.objectA.hasValues&&denied.status===403&&fake.status===403&&out.checks.sameDenial&&(!relation||out.checks.pathPruned===true);
}catch(error){out.error=String(error?.stack??error)}finally{
  try{await call(admin,'POST','/shared-api/commands',{revision:rev((await call(admin,'GET','/shared-api/state')).body),action:'member-status',payload:{id:memberId,status:'disabled'}});out.cleanup.memberDisabled=true}catch(e){out.cleanup.memberDisabled=String(e)}
  try{await call(admin,'POST','/shared-api/commands',{revision:rev((await call(admin,'GET','/shared-api/state')).body),action:'role-status',payload:{id:roleId,status:'disabled'}});out.cleanup.roleDisabled=true}catch(e){out.cleanup.roleDisabled=String(e)}
  out.finishedAt=new Date().toISOString();
  fs.mkdirSync('verification/2026-11-26-round1/acceptance/c8-object-grant',{recursive:true});
  fs.writeFileSync('verification/2026-11-26-round1/acceptance/c8-object-grant/result.json',JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify(out,null,2));
  await browser.close();
}
