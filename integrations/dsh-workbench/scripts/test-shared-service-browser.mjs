import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {dismissNativeSetup} from './browser-support.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),platformDir=process.env.METAONTOOS_PLATFORM_DIR||'.local/platform';
const runtime=JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE||resolve(root,platformDir,'runtime.json'),'utf8'));
const config=JSON.parse(await readFile(resolve(root,'../../backend/.local/runtime-config.json'),'utf8'));
const restarting=process.argv.includes('--restart-readback'),readonly=process.argv.includes('--read-only');
if(!restarting&&!readonly&&process.env.CI!=='true'&&process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Explicit acceptance mutation authorization is required.');
if(process.env.CI!=='true'&&!config.workspaceId.startsWith('shared-acceptance-'))throw Error('Local browser acceptance requires a separate shared-acceptance workspace.');
const {chromium}=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const postgres=createRequire(resolve(root,'../../backend/package.json'))('postgres'),sql=postgres(config.databaseUrl,{max:2,onnotice:()=>{}});
const out=resolve(root,'verification/shared-service');await mkdir(out,{recursive:true});
const client=await readFile(resolve(root,platformDir,'plugin/client.js'));
const report=restarting||readonly?JSON.parse(await readFile(resolve(out,'report.json'),'utf8')):{at:new Date().toISOString(),origin:runtime.origin,workspace:config.workspaceId,database:process.env.CI==='true'?'disposable CI PostgreSQL':'verified existing Supabase PostgreSQL',clientSha256:createHash('sha256').update(client).digest('hex'),checks:[],errors:[],modelRequests:[],servedClientMatches:false,limitations:['当前操作员由可信工作台绑定，企业SSO未接入。','执行策略计算确认要求，应用消费者须独立组织业务执行。','本组验证dsh发布与宿主读回；实际Agent工具验证见dsh-runtime验收。']};
const browser=await chromium.launch({headless:true}),contexts=[],prefix='/metaontoos-platform/shared-api';let page;
const clean=value=>String(value).split(runtime.entryUrl).join('[private entry]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi,'$1[redacted]');
async function check(name,run){try{await run();report.checks.push({name,passed:true});console.log('PASS '+name);}catch(e){report.checks.push({name,passed:false,error:clean(e.message)});await page?.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});throw e;}}
async function open(){const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai'});contexts.push(context);const p=await context.newPage();p.setDefaultTimeout(12000);
  p.on('pageerror',e=>report.errors.push(clean(e.message)));p.on('request',r=>{if(r.method()==='POST'&&/\b(?:prompt|send-message|chat\/completions|responses)\b/.test(new URL(r.url()).pathname))report.modelRequests.push(new URL(r.url()).pathname);});
  p.on('response',async r=>{if(new URL(r.url()).pathname==='/plugins/'){const body=await r.body().catch(()=>Buffer.alloc(0));report.servedClientMatches ||= body.includes(client);}});
  await p.goto(runtime.entryUrl,{waitUntil:'domcontentloaded'});await dismissNativeSetup(p);await ensurePlatformShell(p);await dismissNativeSetup(p);await openSharedCenter(p);await p.getByRole('heading',{name:'人员与执行身份',exact:true}).waitFor();return p;
}
/** The shell login story can reappear after a reload or a native session change; re-enter preview and wait it out. */
async function ensurePlatformShell(current){
  for(let attempt=0;attempt<3;attempt++){
    const preview=current.getByRole('button',{name:'进入本地预览',exact:true});
    if(await preview.isVisible().catch(()=>false))await preview.click({timeout:4000}).catch(()=>{});
    const overlay=current.locator('[data-shell-overlay="true"]');
    if(!await overlay.count())return;
    try{await overlay.waitFor({state:'hidden',timeout:6000});return;}catch{await current.waitForTimeout(500);}
  }
}
/** Select the shared center, re-entering the shell if a login overlay appears between admission and the click. */
async function openSharedCenter(current){
  const shared=current.getByTestId('metaontoos-center-SHARED');
  for(let attempt=0;attempt<3;attempt++){
    try{await shared.click({timeout:5000});break;}
    catch{await ensurePlatformShell(current);await current.waitForTimeout(300);}
  }
  await current.getByTestId('shared-frontend').waitFor();
}

async function api(path,method='GET',payload,current=page){return current.evaluate(async({prefix,path,method,payload})=>{const r=await fetch(prefix+path,{method,credentials:'same-origin',headers:payload===undefined?{}:{'Content-Type':'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:r.status,body:await r.json()};},{prefix,path,method,payload});}
async function state(current=page){const r=await api('/state','GET',undefined,current);assert.equal(r.status,200);return r.body.state;}
async function dbState(){return sql.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;return (await tx`select state from metaontoos_shared.workspaces where id=${config.workspaceId}`)[0]?.state;});}
async function tab(name){await page.getByRole('navigation',{name:'共享配置主题'}).getByRole('button',{name,exact:true}).click();}
const dialog=name=>page.getByRole('dialog',{name,exact:true});
async function save(d,label='保存草稿与修改'){await d.getByRole('button',{name:label,exact:true}).click();await d.waitFor({state:'hidden'});}
async function confirm(){const d=page.getByRole('dialog');await d.getByRole('button',{name:'确认',exact:true}).click();await d.waitFor({state:'hidden'});}
async function publishRow(name){const row=page.getByRole('row').filter({hasText:name});await row.getByRole('button',{name:'发布',exact:true}).click();await confirm();}
try{
  page=await open();
  if(restarting){const saved=JSON.parse(await readFile(resolve(out,'state.json'),'utf8'));await check('服务重启后，新浏览器与数据库读回相同共享配置',async()=>{const proof=JSON.parse(await readFile(resolve(out,'restart-proof.json'),'utf8'));assert.notEqual(proof.beforePid,proof.afterPid);const current=await state();assert.equal(current.settings.effective.platformName,saved.platformName);assert.equal(current.members.find(x=>x.id===saved.memberId)?.name,saved.memberName);assert.deepEqual(current,await dbState());report.serviceRestartReadback=true;});}
  else if(readonly){await check('服务端只读能力禁用页面写入且直接请求仍被拒绝',async()=>{const current=await api('/state');assert.equal(current.body.canManage,false);assert.equal(await page.getByRole('button',{name:'新建身份',exact:true}).isDisabled(),true);const denied=await api('/commands','POST',{revision:current.body.state.revision,action:'settings-publish',payload:{}});assert.equal(denied.status,403);report.readOnlyVerified=true;});}
  else {
    const suffix=randomUUID().slice(0,8),memberName='验收成员 '+suffix,groupName='核对组 '+suffix,resourceName='业务资源 '+suffix,resourceId='acceptance_'+suffix,roleName='业务角色 '+suffix,policyName='执行策略 '+suffix,credentialName='连接凭据 '+suffix,platformName='验收工作台 '+suffix;
    let memberId,groupId,roleId,credentialId;
    await check('正式页面直接挂载，来源隔离遵守运行绑定且初始无虚构成员',async()=>{assert.equal(await page.getByTestId('shared-frontend').locator('iframe').count(),0);assert.equal((await fetch(runtime.origin+prefix+'/state')).status,config.auth?401:200);assert.equal((await page.request.post(runtime.origin+prefix+'/commands',{headers:{Origin:'https://hostile.example'},data:{}})).status(),403);const current=await state();assert.equal(current.members.length,1);assert.equal(current.credentials.length,0);await page.screenshot({path:resolve(out,'members-initial.png')});});
    await check('人员和用户组通过正式表单保存并数据库读回',async()=>{await page.getByRole('button',{name:'新建身份',exact:true}).click();let d=dialog('新建身份');await d.getByLabel('名称',{exact:true}).fill(memberName);await d.getByLabel('联系邮箱',{exact:true}).fill(suffix+'@example.test');await save(d);memberId=(await state()).members.find(x=>x.name===memberName).id;
      await page.getByRole('button',{name:'新建用户组',exact:true}).click();d=dialog('新建用户组');await d.getByLabel('名称',{exact:true}).fill(groupName);await d.getByLabel('工作台操作员',{exact:true}).check();await save(d);groupId=(await state()).groups.find(x=>x.name===groupName).id;assert.equal((await dbState()).members.find(x=>x.id===memberId).name,memberName);});
    await check('资源与角色草稿保存，未发布授权拒绝；多字段可逐字输入',async()=>{await tab('角色与授权');await page.getByRole('button',{name:'登记资源',exact:true}).click();let d=dialog('登记资源');await d.getByLabel('名称',{exact:true}).fill(resourceName);await d.getByLabel('资源标识',{exact:true}).fill(resourceId);await save(d);
      await page.getByRole('button',{name:'新建角色',exact:true}).click();d=dialog('新建角色');await d.getByLabel('名称',{exact:true}).fill(roleName);await d.getByLabel('授权资源',{exact:true}).selectOption(resourceId);await d.getByLabel('写入',{exact:true}).check();await d.getByLabel('隐藏字段',{exact:true}).pressSequentially('salary,ssn');assert.equal(await d.getByLabel('隐藏字段',{exact:true}).inputValue(),'salary,ssn');await save(d);roleId=(await state()).roles.find(x=>x.name===roleName).id;
      await tab('成员与身份');await page.getByRole('row').filter({hasText:memberName}).getByRole('button',{name:'编辑',exact:true}).click();d=dialog('编辑身份');await d.getByLabel(roleName,{exact:true}).check();await save(d);assert.equal((await api('/evaluate','POST',{subjectId:memberId,resourceId,action:'read'})).body.decision,'deny');});
    await check('发布角色后授权允许，试算条件变化立即清除旧结果',async()=>{await tab('角色与授权');await publishRow(roleName);const r=await api('/evaluate','POST',{subjectId:memberId,resourceId,action:'read'});assert.equal(r.body.decision,'allow');assert.deepEqual(r.body.hiddenFields,['salary','ssn']);const probe=page.locator('.moo-shared-probe');await probe.getByLabel('检查身份',{exact:true}).selectOption(memberId);await probe.getByLabel('检查资源',{exact:true}).selectOption(resourceId);await probe.getByRole('button',{name:'运行权限试算',exact:true}).click();await probe.locator('.moo-shared-result').waitFor();await probe.getByLabel('会话已用分钟',{exact:true}).fill('121');assert.equal(await probe.locator('.moo-shared-result').count(),0);await probe.getByRole('button',{name:'运行权限试算',exact:true}).click();await probe.locator('.moo-shared-result').filter({hasText:'拒绝'}).waitFor();await page.screenshot({path:resolve(out,'authorization.png')});});
    await check('执行策略真实发布并返回人工确认要求',async()=>{await tab('执行策略');await page.getByRole('button',{name:'新建执行策略',exact:true}).click();const d=dialog('新建执行策略');await d.getByLabel('名称',{exact:true}).fill(policyName);await d.getByLabel('业务资源',{exact:true}).selectOption(resourceId);await d.getByLabel('人工确认组',{exact:true}).selectOption(groupId);await save(d);await publishRow(policyName);const r=await api('/evaluate','POST',{subjectId:memberId,resourceId,action:'write',amount:1});assert.equal(r.body.decision,'confirm');assert.deepEqual(r.body.reviewers,['工作台操作员']);});
    await check('凭据真实录入、轮换与失效，响应和浏览器缓存不包含秘密',async()=>{await tab('凭据引用');await page.getByRole('button',{name:'录入凭据',exact:true}).click();let d=dialog('录入凭据'),secret='test-only-'+randomBytes(20).toString('hex');await d.getByLabel('名称',{exact:true}).fill(credentialName);await d.getByLabel(memberName,{exact:true}).check();await d.getByLabel(resourceName,{exact:true}).check();await d.getByLabel('凭据内容',{exact:true}).fill(secret);await save(d,'保存凭据');const snapshot=await api('/state');assert.equal(JSON.stringify(snapshot.body).includes(secret),false);credentialId=snapshot.body.state.credentials.find(x=>x.name===credentialName).id;assert.equal(await page.evaluate(secret=>JSON.stringify({...localStorage,...sessionStorage}).includes(secret),secret),false);
      const row=page.getByRole('row').filter({hasText:credentialName});await row.getByRole('button',{name:'轮换',exact:true}).click();d=dialog('轮换凭据');await d.getByLabel('凭据内容',{exact:true}).fill('rotated-'+randomBytes(20).toString('hex'));await save(d,'确认轮换');assert.equal((await state()).credentials.find(x=>x.id===credentialId).version,2);await row.getByRole('button',{name:'失效',exact:true}).click();await confirm();assert.equal((await api('/credentials/check','POST',{id:credentialId,subjectId:memberId,resourceId})).body.ok,false);await page.screenshot({path:resolve(out,'credentials.png')});});
    await check('公共参数及中心覆盖草稿隔离，发布后正式参数接口读回',async()=>{await tab('公共参数');await page.getByRole('button',{name:'编辑参数草稿',exact:true}).click();let d=dialog('编辑公共参数草稿');await d.getByLabel('平台名称',{exact:true}).fill(platformName);await d.getByLabel('默认并发限额',{exact:true}).fill('8');await save(d);assert.notEqual((await state()).settings.effective.platformName,platformName);await page.getByRole('button',{name:'编辑中心覆盖',exact:true}).click();d=dialog('编辑中心覆盖草稿');await d.getByLabel('覆盖值',{exact:true}).fill('2');await save(d);assert.equal((await api('/parameters/AI/concurrency')).body.value,5);await page.getByRole('button',{name:'核对并发布公共参数',exact:true}).click();await confirm();assert.equal((await api('/parameters/AI/concurrency')).body.value,2);assert.equal((await api('/parameters/SHARED/platformName')).body.value,platformName);});
    await check('dsh互斥草稿与发布隔离，官方宿主应用并读回相同版本和开关',async()=>{
      await tab('dsh 功能开关');await page.getByRole('switch',{name:'AgentTeam 团队协作',exact:true}).click();await confirm();let current=await state();
      assert.equal(current.dsh.draft.agentTeams,true);assert.equal(current.dsh.draft.subagents,false);assert.equal(current.dsh.effective.agentTeams,false);
      await page.getByRole('button',{name:'核对并发布开关',exact:true}).click();await confirm();const snapshot=await api('/state'),published=snapshot.body.state.dsh;
      assert.equal(published.effective.agentTeams,true);assert.equal(snapshot.body.runtime.dsh,'host-managed');
      const panel=page.getByTestId('dsh-runtime-panel');
      await panel.locator('dl > div').filter({hasText:'实例应用版本'}).getByText('v'+published.version,{exact:true}).waitFor({timeout:30000});
      await panel.getByText('已应用',{exact:true}).waitFor();
      const response=await page.request.get(runtime.origin+'/metaontoos-platform/dsh-runtime');assert.equal(response.status(),200);const applied=await response.json();
      assert.equal(applied.status,'applied');assert.equal(applied.publishedVersion,published.version);assert.equal(applied.appliedVersion,published.version);assert.deepEqual(applied.flags,published.effective);assert.equal(applied.features.length,11);
      await page.screenshot({path:resolve(out,'dsh.png')});
    });
    await check('发布Team后官方网页可新建会话，原生输入区可编辑且无模型请求',async()=>{
      const created=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/session/create'&&r.request().method()==='POST');
      await page.getByRole('button',{name:'新建会话',exact:true}).first().click();const response=await created;assert.equal(response.status(),200);
      const envelope=await response.json();assert.equal(envelope.type,'server-response');assert.equal(envelope.rpcId,response.request().postDataJSON().rpcId);
      const result=envelope.result;assert.equal(result?.ok,true,result?.error?.message??'Native session creation failed');const id=result.value.sessionId;assert.match(id,/^session-[a-z0-9-]+$/);
      const editor=page.locator(`[data-conversation-session="${id}"] [contenteditable="true"]`);await editor.waitFor();assert.equal(await editor.isEditable(),true);
      assert.deepEqual(report.modelRequests,[]);await page.screenshot({path:resolve(out,'dsh-native-session.png')});
      await openSharedCenter(page);
    });
    let finalName='核对后成员 '+suffix;
    await check('第二浏览器修改触发409，输入保留并核对当前值后重试',async()=>{const other=await open();await tab('成员与身份');await page.getByRole('row').filter({hasText:memberName}).getByRole('button',{name:'编辑',exact:true}).click();const d=dialog('编辑身份');await d.getByLabel('名称',{exact:true}).fill(finalName);const current=await state(other),member=current.members.find(x=>x.id===memberId);assert.equal((await api('/commands','POST',{revision:current.revision,action:'member-save',payload:{id:member.id,name:'并发名称 '+suffix,kind:member.kind,email:member.email,roleIds:member.roleIds,delegateId:member.delegateId}},other)).status,200);await d.getByRole('button',{name:'保存草稿与修改',exact:true}).click();await d.getByRole('alert').waitFor();assert.equal(await d.getByLabel('名称',{exact:true}).inputValue(),finalName);await d.getByRole('button',{name:'读取最新配置并核对',exact:true}).click();await d.getByText('当前：并发名称 '+suffix,{exact:false}).waitFor();await d.getByRole('button',{name:'已核对，使用当前配置修订提交',exact:true}).click();await save(d);assert.equal((await dbState()).members.find(x=>x.id===memberId).name,finalName);await other.close();});
    await check('连接失败保留输入，重读核对后提交；未保存输入刷新恢复',async()=>{await page.getByRole('row').filter({hasText:finalName}).getByRole('button',{name:'编辑',exact:true}).click();let d=dialog('编辑身份');finalName='恢复成员 '+suffix;await d.getByLabel('名称',{exact:true}).fill(finalName);await page.route('**/shared-api/commands',route=>route.fulfill({status:503,contentType:'application/json',body:'{"message":"临时连接失败，输入保留。"}'}));await d.getByRole('button',{name:'保存草稿与修改',exact:true}).click();await d.getByRole('alert').waitFor();assert.equal(await d.getByLabel('名称',{exact:true}).inputValue(),finalName);await page.unroute('**/shared-api/commands');await d.getByRole('button',{name:'读取最新配置并核对',exact:true}).click();await d.getByRole('button',{name:'已核对，使用当前配置修订提交',exact:true}).click();await save(d);
      await page.getByRole('row').filter({hasText:finalName}).getByRole('button',{name:'编辑',exact:true}).click();d=dialog('编辑身份');await d.getByLabel('名称',{exact:true}).fill('未保存恢复 '+suffix);page.once('dialog',dialog=>dialog.accept());await page.reload({waitUntil:'networkidle'});await dismissNativeSetup(page);await openSharedCenter(page);d=dialog('编辑身份');await d.waitFor();assert.equal(await d.getByLabel('名称',{exact:true}).inputValue(),'未保存恢复 '+suffix);await d.getByRole('button',{name:'取消',exact:true}).click();await dialog('放弃未保存的修改？').getByRole('button',{name:'放弃修改',exact:true}).click();});
    await check('390px多规则表单可滚动保存，页面和深浅主题无外部横向溢出',async()=>{await page.setViewportSize({width:390,height:844});await tab('角色与授权');await page.getByRole('row').filter({hasText:roleName}).getByRole('button',{name:'编辑',exact:true}).click();const d=dialog('编辑角色草稿');await d.getByRole('button',{name:'添加授权规则',exact:true}).click();const saveButton=d.getByRole('button',{name:'保存草稿与修改',exact:true});const b=await saveButton.boundingBox();assert.ok(b.y>=0&&b.y+b.height<=844);await save(d);for(const mode of ['dark','light']){await page.emulateMedia({colorScheme:mode});assert.equal(await page.getByTestId('shared-frontend').evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);await page.screenshot({path:resolve(out,'mobile-'+mode+'.png')});}await page.setViewportSize({width:1440,height:1000});});
    await check('跨浏览器与数据库状态一致，变更记录来自真实服务且无模型请求',async()=>{const other=await open();assert.deepEqual(await state(other),await dbState());await other.close();await tab('变更记录');await page.getByRole('heading',{name:'最近100条变更',exact:true}).waitFor();assert.ok((await api('/history')).body.length>10);assert.deepEqual(report.errors,[]);assert.deepEqual(report.modelRequests,[]);await page.screenshot({path:resolve(out,'history.png')});});
    await writeFile(resolve(out,'state.json'),JSON.stringify({memberId,memberName:finalName,platformName},null,2));
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.modelRequests,[]);assert.equal(report.servedClientMatches,true,'current built client was served by the official runtime');
}catch(e){process.exitCode=1;console.error(clean(e.message));}
finally{report.finishedAt=new Date().toISOString();await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');await Promise.all(contexts.map(c=>c.close()));await browser.close();await sql.end();}
