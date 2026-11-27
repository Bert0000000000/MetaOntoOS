import fs from 'node:fs';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE='http://127.0.0.1:3103',FLAG='sessionLog';
const out={startedAt:new Date().toISOString(),flag:FLAG,checks:{},versions:{},cleanup:{},verdict:false};
const browser=await chromium.launch({headless:true});
const admin=await browser.newPage();
async function login(page,mail,pw){
  await page.goto(`${BASE}/login`,{waitUntil:'domcontentloaded'});
  await page.getByLabel('工作邮箱').fill(mail);await page.getByLabel('密码').fill(pw);
  await page.getByRole('button',{name:'登录并进入工作台'}).click();
  await page.waitForURL('**/workbench',{timeout:60000,waitUntil:'commit'});await page.waitForTimeout(2000);
}
async function call(page,method,path,body){
  return page.evaluate(async({method,path,body})=>{const r=await fetch(`/metaontoos-platform${path}`,{method,credentials:'same-origin',headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let value;try{value=JSON.parse(text)}catch{value=text.slice(0,1000)}return{status:r.status,body:value}},{method,path,body});
}
function rev(snapshot){const v=snapshot?.state?.revision??snapshot?.revision;if(!Number.isSafeInteger(v))throw new Error('shared revision missing');return v}
async function state(){const r=await call(admin,'GET','/shared-api/state');if(r.status!==200)throw new Error(`state ${r.status}`);return r.body.state}
async function command(action,payload){
  const before=await state();
  const r=await call(admin,'POST','/shared-api/commands',{revision:rev(before),action,payload});
  if(r.status!==200)throw new Error(`${action} ${r.status} ${JSON.stringify(r.body).slice(0,500)}`);
  return state();
}
async function save(id,enabled){return command('dsh-save',{id,enabled})}
async function publish(){return command('dsh-publish',{})}
async function rollback(){return command('dsh-rollback',{})}
function flags(value){return JSON.stringify(value)}
async function runtimeVersion(expected){
  for(let i=0;i<30;i++){
    const r=await call(admin,'GET','/dsh-runtime');
    if(r.status===200&&r.body?.status==='applied'&&r.body?.appliedVersion===expected)return r.body;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  return null;
}
let initialEffective,initialDraft;
try{
  await login(admin,account.email,account.password);
  const initial=await state();
  initialEffective=structuredClone(initial.dsh.effective);initialDraft=structuredClone(initial.dsh.draft);
  out.initial={version:initial.dsh.version,effective:initialEffective,draft:initialDraft};
  const current=Boolean(initialEffective[FLAG]);
  const afterFirst=await save(FLAG,!current);const first=await publish();
  const firstEffective=structuredClone(first.dsh.effective);
  out.versions.first={version:first.dsh.version,effective:firstEffective};
  const afterSecond=await save(FLAG,current);const second=await publish();
  const secondEffective=structuredClone(second.dsh.effective);
  out.versions.second={version:second.dsh.version,effective:secondEffective};
  if(firstEffective[FLAG]===secondEffective[FLAG])throw new Error('two publishes did not change the flag');
  const rolled=await rollback();
  out.versions.rollback={version:rolled.dsh.version,effective:structuredClone(rolled.dsh.effective),previous:structuredClone(rolled.dsh.previous)};
  out.checks.rollbackRestoresPrevious=flags(rolled.dsh.effective)===flags(firstEffective);
  out.checks.rollbackUsesNewVersion=rolled.dsh.version===second.dsh.version+1;
  out.checks.rollbackKeepsMonotonic=rolled.dsh.version>second.dsh.version;
  out.checks.previousPointsAtReplacedVersion=rolled.dsh.previous?.version===second.dsh.version&&flags(rolled.dsh.previous?.flags)===flags(secondEffective);
  const runtime=await runtimeVersion(rolled.dsh.version);
  out.checks.runtimeApplied=runtime!==null;
  if(runtime)out.runtime={appliedVersion:runtime.appliedVersion,publishedVersion:runtime.publishedVersion,status:runtime.status,flag:runtime.flags?.[FLAG]};
  out.checks.runtimeFlagMatches=Boolean(runtime&&runtime.flags?.[FLAG]===rolled.dsh.effective[FLAG]);
  const page=await browser.newPage();
  try{
    await login(page,account.email,account.password);
    const session=await call(page,'GET','/dsh-runtime');
    out.newSession={status:session.status,body:session.body};
    out.checks.newSessionReadback=session.status===200&&session.body?.appliedVersion===rolled.dsh.version&&session.body?.flags?.[FLAG]===rolled.dsh.effective[FLAG];
  }finally{await page.close()}
  const toggled=await rollback();
  out.versions.rollbackBack={version:toggled.dsh.version,effective:structuredClone(toggled.dsh.effective)};
  out.checks.secondRollbackRestoresOtherVersion=flags(toggled.dsh.effective)===flags(secondEffective);
  out.verdict=Object.values(out.checks).every(Boolean);
}catch(error){out.error=String(error?.stack??error)}finally{
  try{
    if(initialEffective){
      let current=await state();
      for(const [id,enabled] of Object.entries(initialEffective))current=await save(id,enabled);
      current=await publish();
      out.cleanup.effective=structuredClone(current.dsh.effective);
      for(const [id,enabled] of Object.entries(initialDraft))current=await save(id,enabled);
      current=await state();
      out.cleanup.draft=structuredClone(current.dsh.draft);
      out.cleanup.version=current.dsh.version;
      out.cleanup.matchesInitial=flags(current.dsh.effective)===flags(initialEffective)&&flags(current.dsh.draft)===flags(initialDraft);
    }
  }catch(error){out.cleanup.error=String(error?.stack??error)}
  out.finishedAt=new Date().toISOString();
  fs.mkdirSync('verification/2026-11-26-round1/acceptance/b6-rollback',{recursive:true});
  fs.writeFileSync('verification/2026-11-26-round1/acceptance/b6-rollback/result.json',JSON.stringify(out,null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify(out,null,2));
process.exit(out.verdict&&out.cleanup.matchesInitial?0:1);
