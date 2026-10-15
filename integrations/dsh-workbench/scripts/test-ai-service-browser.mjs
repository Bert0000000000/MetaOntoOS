import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {assertAiAcceptanceScope} from '../../../scripts/ai-acceptance-scope.mjs';
import {dismissNativeSetup} from './browser-support.mjs';

const integration=fileURLToPath(new URL('../',import.meta.url));
const runtime=JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE,'utf8'));
const config=JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG,'utf8'));
assertAiAcceptanceScope({optIn:process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true',workspaceId:config.workspaceId,apiPort:config.port,origin:runtime.origin});
const out=process.env.METAONTOOS_AI_OUTPUT||resolve(integration,'verification/ai-service/method');
await mkdir(out,{recursive:true});
const {chromium}=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const sql=createRequire(resolve(integration,'../../backend/package.json'))('postgres')(config.databaseUrl,{max:1,onnotice:()=>{}});
const client=await readFile(resolve(integration,'.local/platform/plugin/client.js'));
async function sourceHashes(){
  const project=resolve(integration,'../..');
  const files=['backend/src/app.ts','backend/src/shared/domain.ts','frontend/packages/workbench/src/contracts/ai.ts','frontend/packages/workbench/src/contracts/method-config.ts','frontend/packages/workbench/src/services/http-ai-service.ts','integrations/dsh-workbench/src/client.tsx','integrations/dsh-workbench/src/host.mjs','integrations/dsh-workbench/src/ai-api-host.mjs'];
  for(const directory of ['backend/src/ai','frontend/packages/workbench/src/features/ai'])for(const entry of await readdir(resolve(project,directory),{withFileTypes:true,recursive:true}))if(entry.isFile())files.push(resolve(entry.parentPath,entry.name).slice(project.length+1).replaceAll('\\','/'));
  const result={};for(const file of files.sort())result[file]=createHash('sha256').update(await readFile(resolve(project,file))).digest('hex');return result;
}
const report={at:new Date().toISOString(),origin:runtime.origin,workspaceId:config.workspaceId,clientSha256:createHash('sha256').update(client).digest('hex'),checks:[],errors:[],modelRequests:[],servedClientMatches:false,limitations:['本组使用独立、可信宿主绑定的测试工作区；正式账号授权另由既有账号测试及固定入口验收。','当前功能仅为方法目标、情形与前提，未开启模型、团队或业务写操作。']};
report.sourceHashes=await sourceHashes();
const browser=await chromium.launch({headless:true}),contexts=[];
let page,resourceId;
const prefix='/metaontoos-platform/ai-api';
const clean=value=>String(value).split(runtime.entryUrl).join('[private admission]').split(config.apiToken).join('[REDACTED]').replace(/([?&](?:token|secret|key|password|auth)[^=\s]*=)[^&\s"'<>]+/gi,'$1[REDACTED]');
async function check(name,run){try{await run();report.checks.push({name,passed:true});console.log('PASS '+name);}catch(error){report.checks.push({name,passed:false,error:clean(error.message)});await page?.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});throw error;}}
async function open(){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai'});contexts.push(context);
  const tab=await context.newPage();tab.setDefaultTimeout(15000);
  tab.on('pageerror',error=>report.errors.push(clean(error.message)));
  tab.on('request',request=>{if(request.method()==='POST'&&/\b(?:prompt|send-message|chat\/completions|responses)\b/.test(new URL(request.url()).pathname))report.modelRequests.push(new URL(request.url()).pathname);});
  tab.on('response',async response=>{if(new URL(response.url()).pathname==='/plugins/'){const bytes=await response.body().catch(()=>Buffer.alloc(0));report.servedClientMatches ||= bytes.includes(client);}});
  await tab.goto(runtime.entryUrl,{waitUntil:'networkidle'});
  await tab.getByRole('button',{name:'进入本地预览',exact:true}).click();
  await tab.locator('.moo-auth-layer').waitFor({state:'hidden'});await dismissNativeSetup(tab);
  await tab.getByTestId('metaontoos-center-AI').click();await tab.getByTestId('ai-frontend').waitFor();
  return tab;
}
async function api(path,method='GET',payload,tab=page,shared=false){
  const response=await tab.request.fetch(runtime.origin+(shared?'/metaontoos-platform/shared-api':prefix)+path,{method,headers:{Origin:runtime.origin,...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{data:payload})});
  return {status:response.status(),body:await response.json()};
}
async function catalog(tab=page){const response=await api('/resources','GET',undefined,tab);assert.equal(response.status,200);return response.body;}
const editor=()=>page.locator('.moo-ai-editor');
async function select(name,tab=page){await tab.getByRole('button').filter({hasText:name}).click();await tab.getByRole('heading',{name,exact:true}).waitFor();}
async function save(name){await editor().getByRole('button',{name:'保存草稿',exact:true}).click();await page.getByRole('heading',{name,exact:true}).waitFor();}
async function dbResource(){return sql.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;return (await tx`select name,draft,revision,published_version from metaontoos_ai.resources where workspace_id=${config.workspaceId} and id=${resourceId}`)[0];});}
async function sharedCommand(action,payload){const state=(await api('/state','GET',undefined,page,true)).body.state;const response=await api('/commands','POST',{revision:state.revision,action,payload},page,true);assert.equal(response.status,200);return response.body.state;}
async function restartApi(){
  if(!process.send)throw Error('API restart proof requires the owned acceptance launcher.');
  return new Promise((ok,no)=>{
    const timer=setTimeout(()=>{process.off('message',receive);no(Error('API restart proof timed out.'));},45000);
    function receive(message){if(!['api-restarted','restart-failed'].includes(message?.type))return;clearTimeout(timer);process.off('message',receive);if(message.type==='restart-failed')no(Error(message.message));else ok(message);}
    process.on('message',receive);process.send({type:'restart-api'});
  });
}

try{
  page=await open();
  const suffix=randomUUID().slice(0,8),key='method_'+suffix;
  let name='资料核对方法 '+suffix;
  await check('正式页面空目录，无匿名或跨来源写入',async()=>{
    assert.equal((await catalog()).resources.length,0);
    assert.equal(await page.getByTestId('ai-frontend').locator('iframe').count(),0);
    assert.equal((await fetch(runtime.origin+prefix+'/resources')).status,401);
    assert.equal((await page.request.post(runtime.origin+prefix+'/resources',{headers:{Origin:'https://hostile.example'},data:{}})).status(),403);
    await page.getByRole('button',{name:'新建方法',exact:true}).waitFor();
    await page.screenshot({path:resolve(out,'empty-desktop.png')});
  });
  await check('方法目标、情形与前提经表单保存，真实数据库读回',async()=>{
    await page.getByRole('button',{name:'新建方法',exact:true}).click();
    await editor().getByLabel('方法标识',{exact:true}).fill(key);await editor().getByLabel('方法名称',{exact:true}).fill(name);
    await editor().getByLabel('描述',{exact:true}).fill('从资料中整理可核对的结论');await editor().getByLabel('方法目标',{exact:true}).fill('形成带出处的差异结论');
    await editor().getByLabel('适用情形 1',{exact:true}).fill('资料口径不一致');await editor().getByLabel('假设 1',{exact:true}).fill('已取得资料访问权限');
    await save(name);
    const saved=(await catalog()).resources.find(item=>item.key===key);assert.ok(saved);resourceId=saved.id;
    assert.equal(saved.draft.goal,'形成带出处的差异结论');assert.equal(saved.publishedVersion,null);
    const row=await dbResource();assert.equal(row.name,name);assert.equal(row.draft.goal,'形成带出处的差异结论');assert.deepEqual(row.draft.assumptions,['已取得资料访问权限']);
    await page.screenshot({path:resolve(out,'saved-desktop.png')});
  });
  for(const returnWhen of ['settled','pending'])await check(`保存提交中切换中心，${returnWhen==='settled'?'响应已返回':'响应仍在途'}时恢复不重复写入`,async()=>{
    const pendingName='提交中恢复 '+returnWhen+' '+suffix,pendingKey='pending_'+returnWhen+'_'+suffix;
    let release,observedResolve,observedReject,work,writes=0;
    const gate=new Promise(ok=>{release=ok;}),observed=new Promise((ok,no)=>{observedResolve=ok;observedReject=no;});
    const hold=route=>{
      if(route.request().method()!=='POST')return route.continue();
      writes++;
      work=(async()=>{try{const response=await route.fetch();observedResolve({status:response.status(),body:await response.json()});await gate;await route.fulfill({response});}catch(error){observedReject(error);throw error;}})();
      return work;
    };
    await page.route('**/ai-api/resources',hold);
    try{
      await page.getByRole('button',{name:'新建方法',exact:true}).click();await editor().getByLabel('方法标识',{exact:true}).fill(pendingKey);await editor().getByLabel('方法名称',{exact:true}).fill(pendingName);
      await editor().getByLabel('方法目标',{exact:true}).fill('延迟回执核对');await editor().getByLabel('适用情形 1',{exact:true}).fill('保存时切换中心');await editor().getByLabel('假设 1',{exact:true}).fill('服务已经写入');
      await editor().getByRole('button',{name:'保存草稿',exact:true}).click();const receipt=await observed;assert.equal(receipt.status,200);
      await page.getByTestId('metaontoos-center-SHARED').click();await page.getByTestId('shared-frontend').waitFor();
      if(returnWhen==='settled'){release();await work;await page.evaluate(()=>Promise.resolve());}
      await page.getByTestId('metaontoos-center-AI').click();await page.getByTestId('ai-frontend').waitFor();
      if(returnWhen==='pending'){
        await editor().getByRole('button',{name:/保存|读取/}).waitFor();assert.equal(await editor().getByRole('button',{name:/保存|读取/}).isDisabled(),true,'A restored pending write must not allow a second mutation.');release();await work;
      }
      const heading=page.getByRole('heading',{name:pendingName,exact:true}),readback=editor().getByRole('button',{name:'重试读取已保存草稿',exact:true});
      await Promise.race([heading.waitFor(),readback.waitFor()]);if(!await heading.isVisible()){await readback.click();await heading.waitFor();}
      assert.equal(writes,1);assert.equal((await catalog()).resources.filter(item=>item.key===pendingKey).length,1);
    }finally{release();if(work)await work.catch(()=>{});await page.unroute('**/ai-api/resources',hold);}
  });
  await check('键盘移动表单焦点、逐字输入并提交，完成后焦点返回方法标题',async()=>{
    await select(name);await page.getByRole('button',{name:'编辑草稿',exact:true}).click();
    await editor().getByLabel('方法标识',{exact:true}).press('Tab');const field=editor().getByLabel('方法名称',{exact:true});assert.equal(await field.evaluate(node=>document.activeElement===node),true);
    name='键盘核对方法 '+suffix;await field.press('Control+A');await field.pressSequentially(name);assert.equal(await field.inputValue(),name);
    const submit=editor().getByRole('button',{name:'保存草稿',exact:true});await submit.focus();await page.keyboard.press('Enter');const heading=page.getByRole('heading',{name,exact:true});await heading.waitFor();
    assert.equal(await heading.evaluate(node=>new Promise(ok=>requestAnimationFrame(()=>ok(document.activeElement===node)))),true);assert.equal((await dbResource()).name,name);
  });
  await check('独立浏览器与刷新从服务重新读取，无浏览器业务缓存依赖',async()=>{
    const other=await open();assert.equal((await catalog(other)).resources.find(item=>item.id===resourceId).name,name);await select(name,other);await other.close();
    await page.reload({waitUntil:'networkidle'});await dismissNativeSetup(page);await page.getByTestId('metaontoos-center-AI').click();await select(name);
    await page.getByText('形成带出处的差异结论',{exact:true}).waitFor();
    await page.getByLabel('搜索方法',{exact:true}).fill('不会命中的查询');await page.getByText('没有匹配的方法。',{exact:true}).waitFor();await page.getByLabel('搜索方法',{exact:true}).fill('');
  });
  await check('方法步骤增删排序、输入输出与判断依据经真实表单持久化',async()=>{
    await page.getByRole('button',{name:'编辑草稿',exact:true}).click();
    await editor().getByLabel('方法输入',{exact:true}).fill('原文资料及已发布语义');
    await editor().getByLabel('方法输出',{exact:true}).fill('差异清单及出处');
    for(const [index,id,title,instructions] of [[1,'collect','收集依据','保留来源和原文版本'],[2,'compare','比较口径','记录有出处的差异'],[3,'discard','临时步骤','此步骤不应保存']]){
      await editor().getByRole('button',{name:'添加步骤',exact:true}).click();
      await editor().getByLabel('步骤标识 '+index,{exact:true}).fill(id);
      await editor().getByLabel('步骤标题 '+index,{exact:true}).fill(title);
      await editor().getByLabel('步骤说明 '+index,{exact:true}).fill(instructions);
    }
    await editor().getByRole('button',{name:'删除步骤 3',exact:true}).click();
    await editor().getByRole('button',{name:'上移步骤 2',exact:true}).click();
    assert.equal(await editor().getByLabel('步骤标识 1',{exact:true}).inputValue(),'compare');
    await editor().getByRole('button',{name:'添加判断依据',exact:true}).click();
    await editor().getByLabel('判断依据 1',{exact:true}).fill('每条结论有依据');
    await save(name);await page.getByText('差异清单及出处',{exact:true}).waitFor();
    const row=await dbResource();assert.deepEqual(row.draft.steps.map(x=>x.id),['compare','collect']);assert.equal(row.draft.input,'原文资料及已发布语义');assert.equal(row.draft.output,'差异清单及出处');assert.deepEqual(row.draft.criteria,['每条结论有依据']);
    await page.screenshot({path:resolve(out,'steps-desktop.png')});
  });
  await check('重复步骤拒绝且不改修订；旧页面保存不清空新步骤和输入输出',async()=>{
    const before=(await api('/resources/'+resourceId)).body;
    const invalid=await api('/resources/'+resourceId,'PUT',{revision:before.revision,name:before.name,config:{...before.draft,steps:[before.draft.steps[0],before.draft.steps[0]]}});
    assert.equal(invalid.status,422);assert.equal((await dbResource()).revision,String(before.revision));
    const {description,goal,situations,assumptions}=before.draft;
    const legacy=await api('/resources/'+resourceId,'PUT',{revision:before.revision,name:before.name,config:{description,goal,situations,assumptions}});
    assert.equal(legacy.status,200);assert.deepEqual(legacy.body.draft,before.draft);assert.deepEqual((await dbResource()).draft,before.draft);
  });
  await check('并发保存返回409，保留输入并显式核对后提交',async()=>{
    await page.getByRole('button',{name:'编辑草稿',exact:true}).click();name='本地核对后方法 '+suffix;await editor().getByLabel('方法名称',{exact:true}).fill(name);
    const before=(await api('/resources/'+resourceId)).body;
    assert.equal((await api('/resources/'+resourceId,'PUT',{revision:before.revision,name:'另一个编辑者 '+suffix,config:before.draft})).status,200);
    await editor().getByRole('button',{name:'保存草稿',exact:true}).click();await editor().getByRole('alert').waitFor();
    assert.equal(await editor().getByLabel('方法名称',{exact:true}).inputValue(),name);
    await editor().getByRole('button',{name:'读取最新方法用于比较',exact:true}).click();await editor().getByText('另一个编辑者 '+suffix,{exact:false}).waitFor();
    await editor().getByRole('button',{name:'保留输入并采用最新修订号',exact:true}).click();await save(name);assert.equal((await dbResource()).name,name);
  });
  await check('连接失败不丢输入；未保存离开需明确放弃',async()=>{
    await page.getByRole('button',{name:'编辑草稿',exact:true}).click();name='失败后保留方法 '+suffix;await editor().getByLabel('方法名称',{exact:true}).fill(name);
    const route=route=>route.request().method()==='PUT'?route.fulfill({status:503,contentType:'application/json',body:'{"message":"连接暂不可用，输入保留。"}'}):route.continue();
    await page.route('**/ai-api/resources/*',route);await editor().getByRole('button',{name:'保存草稿',exact:true}).click();await editor().getByRole('alert').waitFor();assert.equal(await editor().getByLabel('方法名称',{exact:true}).inputValue(),name);
    await page.unroute('**/ai-api/resources/*',route);await save(name);
    await page.getByRole('button',{name:'编辑草稿',exact:true}).click();await editor().getByLabel('方法目标',{exact:true}).fill('尚未保存的目标');await editor().getByRole('button',{name:'取消编辑',exact:true}).click();
    await page.getByRole('dialog',{name:'放弃未保存的输入？',exact:true}).getByRole('button',{name:'继续编辑',exact:true}).filter({hasText:'继续编辑'}).click();assert.equal(await editor().getByLabel('方法目标',{exact:true}).inputValue(),'尚未保存的目标');
    await editor().getByRole('button',{name:'取消编辑',exact:true}).click();await page.getByRole('dialog',{name:'放弃未保存的输入？',exact:true}).getByRole('button',{name:'放弃输入并继续',exact:true}).click();
    assert.equal((await dbResource()).draft.goal,'形成带出处的差异结论');
  });
  await check('只读能力在页面禁用且直接写入被服务拒绝，撤权立即阻断读取',async()=>{
    const roleId='ai-deny-'+suffix;
    await sharedCommand('role-save',{id:roleId,name:'AI验收拒绝角色',grants:[{resourceId:'ai',actions:['write','publish'],effect:'deny',recordScope:'all',hiddenFields:[]}]});await sharedCommand('role-publish',{id:roleId});
    const original=(await api('/state','GET',undefined,page,true)).body.state.members.find(item=>item.id===config.operatorId);
    const member={id:original.id,name:original.name,email:original.email,kind:original.kind,delegateId:original.delegateId,roleIds:[...original.roleIds,roleId]};
    try{
      await sharedCommand('member-save',member);await page.getByRole('button',{name:'刷新目录',exact:true}).click();await page.getByText('当前身份具有只读权限。',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'新建方法',exact:true}).isDisabled(),true);
      assert.equal((await api('/resources','POST',{key:'blocked_'+suffix,kind:'method',name:'禁止创建',config:{description:'',goal:'拒绝',situations:['拒绝'],assumptions:['拒绝']}})).status,403);
      await sharedCommand('role-save',{id:roleId,name:'AI验收拒绝角色',grants:[{resourceId:'ai',actions:['read','write','publish'],effect:'deny',recordScope:'all',hiddenFields:[]}]});await sharedCommand('role-publish',{id:roleId});assert.equal((await api('/resources')).status,403);
    }finally{await sharedCommand('member-save',{...member,roleIds:original.roleIds});}
    await page.getByRole('button',{name:'刷新目录',exact:true}).click();await page.getByRole('button',{name:'新建方法',exact:true}).waitFor();
  });
  await check('跨中心返回恢复未提交输入，保持原修订且不自动写入',async()=>{
    await select(name);await page.getByRole('button',{name:'编辑草稿',exact:true}).click();await editor().getByLabel('方法目标',{exact:true}).fill('切换中心前未保存的目标');
    await page.getByTestId('metaontoos-center-SHARED').click();await page.getByTestId('shared-frontend').waitFor();await page.getByTestId('metaontoos-center-AI').click();
    await editor().getByLabel('方法目标',{exact:true}).waitFor();assert.equal(await editor().getByLabel('方法目标',{exact:true}).inputValue(),'切换中心前未保存的目标');assert.equal((await dbResource()).draft.goal,'形成带出处的差异结论');
    await editor().getByRole('button',{name:'取消编辑',exact:true}).click();await page.getByRole('dialog',{name:'放弃未保存的输入？',exact:true}).getByRole('button',{name:'放弃输入并继续',exact:true}).click();
  });
  await check('API进程重启后持久化读回仍一致',async()=>{
    const proof=await restartApi();assert.notEqual(proof.beforePid,proof.afterPid);report.restartProof=proof;
    const record=(await api('/resources/'+resourceId)).body;assert.equal(record.name,name);assert.equal(record.draft.goal,'形成带出处的差异结论');assert.equal((await dbResource()).name,name);
  });
  await check('390px深浅主题可查看和编辑，页面无横向溢出',async()=>{
    await page.setViewportSize({width:390,height:844});await select(name);
    for(const theme of ['dark','light']){await page.emulateMedia({colorScheme:theme});assert.equal(await page.getByTestId('ai-frontend').evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);await page.screenshot({path:resolve(out,'mobile-'+theme+'.png')});}
    await page.getByRole('button',{name:'编辑草稿',exact:true}).click();await editor().getByLabel('方法目标',{exact:true}).fill('移动端核对后的目标');await editor().getByLabel('步骤说明 1',{exact:true}).fill('移动端更新后的比较说明');await save(name);assert.equal((await dbResource()).draft.goal,'移动端核对后的目标');assert.equal((await dbResource()).draft.steps[0].instructions,'移动端更新后的比较说明');
  });
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.modelRequests,[]);assert.equal(report.servedClientMatches,true,'The served official client must contain the current build bytes.');
  assert.equal(createHash('sha256').update(await readFile(resolve(integration,'.local/platform/plugin/client.js'))).digest('hex'),report.clientSha256,'The client build changed during acceptance.');
  assert.deepEqual(await sourceHashes(),report.sourceHashes,'AI source changed during acceptance.');report.stableSource=true;
}catch(error){process.exitCode=1;console.error(clean(error.message));}
finally{report.finishedAt=new Date().toISOString();await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');for(const context of contexts)await context.close();await browser.close();await sql.end();}
