import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {dismissNativeSetup} from './browser-support.mjs';
import {assertModelingMutationScope} from './modeling-acceptance-guard.mjs';
import {DRAFT_SEMANTIC_VERSION,objectDraftSnapshot,objectSemanticVersion} from '../../../frontend/packages/workbench/src/services/object-publication.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const runtimeFile=process.env.METAONTOOS_RUNTIME_FILE||resolve(root,'.local/platform/runtime.json');
const runtime=JSON.parse(await readFile(runtimeFile,'utf8'));
const config=JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG||resolve(root,'../../backend/.local/runtime-config.json'),'utf8'));
const output=process.env.METAONTOOS_MODELING_OUTPUT||resolve(root,'verification/ontology-modeling');
const readonly=process.argv.includes('--read-only'),restart=process.argv.includes('--restart-readback');
// Explicit opt-in is insufficient for normal data. The local host itself must bind a UUID test workspace.
assertModelingMutationScope({readonly,ci:process.env.CI==='true',optIn:process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true',workspaceId:config.workspaceId,port:config.port,origin:runtime.origin});
await mkdir(output,{recursive:true});
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright'),dbRequire=createRequire(resolve(root,'../../backend/package.json')),postgres=dbRequire('postgres');
const sql=postgres(config.databaseUrl,{max:2,prepare:false,onnotice:()=>{}});
const client=await readFile(process.env.METAONTOOS_MODELING_CLIENT_FILE||resolve(dirname(runtimeFile),'plugin/client.js'));
const hash=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const report=restart?JSON.parse(await readFile(resolve(output,'report.json'),'utf8')):{generatedAt:new Date().toISOString(),origin:runtime.origin,scope:readonly?'configured workspace read-only':process.env.CI==='true'?'disposable CI fixture':'UUID isolated real Supabase',clientSha256:hash(client),checks:[],pageErrors:[],modelRequests:[],blockedWrites:[],commands:[],limitations:['来源记录为已登记、持久化的副本；示例标识及缺失更新时间原样保留，不声称外部企业连接。','动作与编排仅定义契约；不执行企业动作、表达式、调度或模型消息。','本机操作员绑定工作区，不代表企业SSO与多租户登录。']};
const browser=await chromium.launch({headless:true}),contexts=[];
const prefix='/metaontoos-platform/ontology-api';let page;
const clean=value=>String(value).split(runtime.entryUrl).join('[private entry URL]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi,'$1[redacted]');
async function check(name,run){try{await run();report.checks.push({name,status:'passed'});console.log('PASS '+name);}catch(error){report.checks.push({name,status:'failed',error:clean(error.message)});await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}}
async function open(){
  const context=await browser.newContext({viewport:{width:1440,height:980},locale:'zh-CN',timezoneId:'Asia/Shanghai'});contexts.push(context);
  // Read-only system theme fixture, never a persisted host preference.
  await context.route('**/api/settings/describe',async route=>{const response=await route.fetch(),body=await response.json();const theme=body.result?.value?.namespaces?.find(v=>v.ns==='ui-theme');if(theme){theme.value={...theme.value,preference:'system'};if(theme.user)theme.user={...theme.user,preference:'system'};}await route.fulfill({response,json:body});});
  if(readonly)await context.route('**'+prefix+'/**',async route=>{const r=route.request(),path=new URL(r.url()).pathname.slice(prefix.length);if(r.method()==='GET'||r.method()==='POST'&&['/modeling/check','/modeling/preview'].includes(path))return route.continue();report.blockedWrites.push({method:r.method(),path});await route.abort('blockedbyclient');});
  const current=await context.newPage();current.setDefaultTimeout(15000);
  current.on('pageerror',e=>report.pageErrors.push(clean(e.message)));
  current.on('request',r=>{const path=new URL(r.url()).pathname;if(r.method()==='POST'&&/\b(?:prompt|send-message|chat\/completions|responses)\b/.test(path))report.modelRequests.push(path);if(path===prefix+'/modeling/command')report.commands.push(r.postDataJSON()?.command?.type);});
  current.on('response',async r=>{if(new URL(r.url()).pathname==='/plugins/'){const bytes=await r.body().catch(()=>Buffer.alloc(0));if(bytes.includes(client)){if(restart)report.restartServedClientMatches=true;else report.servedClientMatches=true;}}});
  await current.goto(runtime.entryUrl);await current.waitForLoadState('networkidle');
  const preview=current.getByRole('button',{name:'进入本地预览',exact:true});if(await preview.isVisible())await preview.click();await dismissNativeSetup(current);
  if(!readonly){await current.getByRole('button',{name:'新建会话',exact:true}).first().click();const workspace=current.getByRole('button',{name:'选择工作区',exact:true});await workspace.waitFor();if(await workspace.innerText()!=='默认工作区'){await workspace.click();try{await current.getByRole('menuitem',{name:'默认工作区',exact:true}).click({timeout:5000});}catch{/* alpha.5 keeps the default workspace active without a menu item */}}}
  await current.getByTestId('metaontoos-center-ONTO').click();await current.getByRole('button',{name:'既有建模'}).click();await current.getByTestId('ontology-frontend').waitFor();await current.getByRole('button',{name:'刷新目录',exact:true}).waitFor();return current;
}
async function api(path,method='GET',body){return page.evaluate(async({path,method,body,prefix})=>{const r=await fetch(prefix+path,{method,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};},{path,method,body,prefix});}
async function model(){const r=await api('/model');assert.equal(r.status,200);assert.equal(r.body.source,'database');return r.body;}
async function command(command){const current=await model(),r=await api('/modeling/command','POST',{command,revision:current.revision});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function db(){return sql.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;return {snapshot:(await tx`select snapshot from metaontoos_ontology.workspaces where id=${config.workspaceId}`)[0]?.snapshot,objects:(await tx`select definition from metaontoos_ontology.objects where workspace_id=${config.workspaceId} order by id`).map(r=>r.definition),drafts:(await tx`select payload from metaontoos_ontology.drafts where workspace_id=${config.workspaceId} order by id`).map(r=>r.payload),history:(await tx`select snapshot from metaontoos_ontology.model_history where workspace_id=${config.workspaceId} order by revision desc limit 1`)[0]?.snapshot};});}
async function durableModel(){const saved=await model(),stored=await db();assert.deepEqual(stored.snapshot,saved);assert.deepEqual(stored.history,saved);assert.deepEqual(stored.objects.toSorted((a,b)=>a.id.localeCompare(b.id)),saved.model.working.objects.toSorted((a,b)=>a.id.localeCompare(b.id)));return saved;}
async function eventually(read,predicate,label){const until=Date.now()+15000;while(Date.now()<until){const v=await read();if(predicate(v))return v;await new Promise(r=>setTimeout(r,80));}throw Error(label);}
const nav=name=>page.getByRole('navigation',{name:'本体业务导航'}).getByRole('button',{name,exact:true}).click();
const tab=name=>page.getByRole('tablist',{name:'对象定义'}).getByRole('tab',{name:new RegExp('^'+name+'(?:\\s|$)')}).click();
const card=name=>page.locator('article.moo-modeling-card').filter({has:page.getByRole('heading',{name,exact:true})});
const escapeRegex=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const releaseCard=(version,ownerName=state.objectName)=>page.locator('article.moo-modeling-card').filter({has:page.getByRole('heading',{name:new RegExp('^'+escapeRegex(ownerName)+' v'+escapeRegex(version)+'(?:\\s|$)')})});
const dialog=()=>page.getByRole('dialog').last();
async function selectObject(name){await nav('对象目录');await page.getByPlaceholder('搜索本体对象').fill(name);await page.getByRole('button',{name:new RegExp('选择'+name)}).click();await page.getByRole('heading',{name,exact:true}).waitFor();}
async function fillFields(d,fields){for(const [label,value] of Object.entries(fields)){const c=d.getByLabel(label,{exact:true});const tag=await c.evaluate(e=>e.tagName);if(tag==='SELECT')await c.selectOption(value);else if(typeof value==='boolean')await c.setChecked(value);else await c.fill(String(value));}}
async function assertFields(d,fields){for(const [label,value] of Object.entries(fields)){const c=d.getByLabel(label,{exact:true});await c.waitFor();assert.equal(typeof value==='boolean'?await c.isChecked():await c.inputValue(),typeof value==='boolean'?value:String(value),label);}}
async function saveEditor(d=dialog(),label='保存定义草稿'){await d.getByRole('button',{name:label,exact:true}).click();await d.waitFor({state:'hidden'});}
async function definition(kind,name,fields,rows){await page.getByRole('button',{name:'创建'+kind,exact:true}).click();const d=dialog();await fillFields(d,{'名称':name,'定义编码':'test_'+randomUUID().slice(0,8),'业务说明':'隔离验收定义；仅契约，不执行企业动作',...fields});if(rows)await rows(d);await saveEditor(d);await card(name).waitFor();return d;}
async function inspectDefinition(name,fields,rows){await card(name).getByRole('button',{name:'详情',exact:true}).click();const d=dialog();await assertFields(d,{'名称':name,...fields});if(rows)await rows(d);await d.getByRole('button',{name:'关闭详情',exact:true}).click();await d.waitFor({state:'hidden'});}
async function removeDefinition(name){await card(name).getByRole('button',{name:'删除',exact:true}).click();const d=dialog();await d.getByRole('button',{name:'确认删除',exact:true}).click();await d.waitFor({state:'hidden'});assert.equal(await card(name).count(),0);}
async function globalDefinitions(collection,objectId=''){
  await nav(collection==='relations'?'本体图谱':collection==='bindings'?'数据源绑定':'动作与编排');
  if(collection==='relations'){await graph().waitFor();return;}
  if(collection!=='bindings')await page.getByRole('tablist',{name:'全局动作与规则'}).getByRole('tab',{name:['actions','flows'].includes(collection)?'动作与语义编排':'规则与取值',exact:true}).click();
  await page.getByLabel('对象范围',{exact:true}).selectOption(objectId);
}
const graph=()=>page.getByRole('img',{name:'已保存的本体对象关系图',exact:true});
const graphNode=name=>graph().locator('[role="button"][aria-label='+JSON.stringify(name)+']');
const graphEdge=name=>graph().locator('g[aria-label='+JSON.stringify(name+' · 双向')+']');
async function assertGraphRelation(name,present=true){await page.getByLabel('搜索图谱对象',{exact:true}).fill(state.objectName);await graphNode(state.objectName).waitFor();if(present){await graphEdge(name).waitFor();const path=graphEdge(name).locator('path');assert.ok(await path.getAttribute('marker-start'));assert.ok(await path.getAttribute('marker-end'));}else assert.equal(await graphEdge(name).count(),0);}
async function assertFlowTopology(name){const c=card(name),summary=c.getByText('查看步骤拓扑 · 2 个步骤',{exact:true});await summary.waitFor();if(await summary.locator('..').getAttribute('open')===null)await summary.click();const topology=c.getByRole('img',{name:'语义编排后续步骤拓扑',exact:true});await topology.waitFor();for(const step of ['核对动作','完成'])await topology.locator('g[aria-label='+JSON.stringify(step)+']').waitFor();assert.ok(await topology.locator('g[aria-label="action · 单向"] path').getAttribute('marker-end'));}
async function assertSemanticPin(version,definition){const title=state.semanticName+' · '+(version===DRAFT_SEMANTIC_VERSION?'草稿（随本体发布）':state.objectName+' v'+version);const pinned=card(title);await pinned.waitFor();await pinned.getByText(definition,{exact:true}).waitFor();await pinned.getByRole('button',{name:version===DRAFT_SEMANTIC_VERSION?'查看关联草稿':'查看冻结副本',exact:true}).click();const d=dialog();await assertFields(d,{'规范名称':state.semanticName,'定义':definition});await d.getByRole('button',{name:'关闭详情',exact:true}).click();await d.waitFor({state:'hidden'});}
async function discardRetained(){const b=page.getByRole('button',{name:'放弃保留输入',exact:true});if(await b.isVisible()){page.once('dialog',d=>d.accept());await b.click();}}
async function discardPublication(){const b=page.getByRole('button',{name:'放弃发布输入',exact:true});if(await b.isVisible()){page.once('dialog',d=>d.accept());await b.click();}}
async function versions(objectId=state.objectId){await nav('版本与发布');await page.getByLabel('发布对象',{exact:true}).selectOption(objectId);}
async function publish(version){const d=dialog();await fillFields(d,{'发布版本':version,'发布变更说明':'浏览器保存并核对的本体对象隔离测试发布','生效范围':'隔离验收'});await d.getByRole('button',{name:'核对当前保存内容',exact:true}).click();await d.getByRole('heading',{name:/^核对结果/}).waitFor();const ack=d.getByRole('checkbox');if(await ack.count())await ack.check();await d.getByRole('button',{name:'确认正式发布',exact:true}).click();await d.waitFor({state:'hidden'});}
async function publishObject(objectId,version,deleted=false){await versions(objectId);await page.getByRole('button',{name:deleted?'核对并发布删除':'核对并发布本体',exact:true}).click();await publish(version);return durableModel();}
async function restoreObject(objectId,version,ownerName=state.objectName){await versions(objectId);await releaseCard(version,ownerName).getByRole('button',{name:'核对恢复为本体草稿',exact:true}).click();const d=dialog();await d.getByRole('button',{name:'核对当前保存内容',exact:true}).click();await d.getByRole('heading',{name:/^核对结果/}).waitFor();const ack=d.getByRole('checkbox');if(await ack.count())await ack.check();await d.getByRole('button',{name:'确认恢复为新草稿',exact:true}).click();await d.waitFor({state:'hidden'});return durableModel();}

let state;
try{
  page=await open();
  if(readonly){
    const before=await db();
    await check('配置工作区六导航九页签及全局规则只读覆盖，无原型挂载',async()=>{
      assert.equal(await page.getByTestId('ontology-frontend').locator('iframe').count(),0);assert.equal(await page.locator('[data-metaontoos-reference]').count(),0);assert.equal(await page.getByRole('button',{name:/原型/}).count(),0);
      for(const name of ['对象目录','本体图谱','语义与口径','动作与编排','数据源绑定','版本与发布'])await nav(name);
      await nav('动作与编排');await page.getByRole('tablist',{name:'全局动作与规则'}).getByRole('tab',{name:'规则与取值',exact:true}).click();await page.getByLabel('对象范围',{exact:true}).selectOption('');
      const object=(await model()).model.working.objects[0];if(object){await selectObject(object.name);for(const name of ['概览','属性','关联语义','关系','动作与编排','数据源绑定','规则与取值','数据预览','版本'])await tab(name);await tab('数据预览');await page.getByLabel('预览方式',{exact:true}).selectOption('draft');await page.locator('.moo-modeling-panel [role="status"]').waitFor();}
    });
    await check('未提交原生编辑器保留背景隔离、焦点、390px、主题与单一官方输入',async()=>{
      await nav('语义与口径');await page.getByRole('button',{name:'新建语义',exact:true}).click();const d=dialog();await d.waitFor();await page.evaluate(()=>document.querySelector('.moo-ontology-background button')?.focus());assert.equal(await d.evaluate(e=>e.contains(document.activeElement)),true);assert.equal(await page.locator('.moo-ontology-background').evaluate(e=>e.inert),true);await page.getByTestId('metaontoos-chat-dock').waitFor({state:'hidden'});await d.getByRole('button',{name:'关闭并保留输入',exact:true}).click();await discardRetained();
      await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await page.screenshot({path:resolve(output,'readonly-390-'+theme+'.png')});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}assert.ok(await page.locator('[data-conversation-content] [contenteditable="true"]').count()<=1);
    });
    assert.deepEqual(await db(),before);assert.deepEqual(report.blockedWrites,[]);report.configuredSnapshotUnchanged=true;
  }else if(restart){
    state=JSON.parse(await readFile(resolve(output,'state.json'),'utf8'));const proof=JSON.parse(await readFile(resolve(output,'restart-proof.json'),'utf8'));assert.notEqual(proof.beforePid,proof.afterPid);
    await check('新API进程与全新浏览器读回完整建模发布及SQL镜像和历史',async()=>{
      const saved=await model(),stored=await db();assert.equal(hash(saved),state.snapshotHash);assert.deepEqual(stored.snapshot,saved);assert.deepEqual(stored.history,saved);assert.deepEqual(stored.objects.toSorted((a,b)=>a.id.localeCompare(b.id)),saved.model.working.objects.toSorted((a,b)=>a.id.localeCompare(b.id)));
      await selectObject(state.objectName);await tab('关系');await card(state.names.relations).waitFor();await tab('数据预览');await page.getByLabel('预览方式',{exact:true}).selectOption('published');await page.getByLabel('本体对象版本',{exact:true}).selectOption(state.version);await page.getByRole('columnheader',{name:'来源值',exact:true}).waitFor();await page.screenshot({path:resolve(output,'restart-preview.png')});
      for(const [collection,name]of Object.entries(state.names))assert.ok(saved.model.working[collection].some(v=>v.name===name));assert.equal(saved.model.semantics.items.find(s=>s.id===state.semanticId).versions.length,3);
    });
    await check('重启后五个全局入口与对象页签读回同一定义、固定语义和正式版本，跨入口删除保持',async()=>{
      const saved=await durableModel(),object=saved.model.working.objects.find(o=>o.id===state.objectId);
      assert.deepEqual(object.semanticRefs,[{semanticId:state.semanticId,version:state.semanticVersion}]);assert.equal(object.properties.find(p=>p.id===state.propertyId).semanticIdVersion,state.semanticVersion);
      for(const [collection,name]of Object.entries(state.names)){
        assert.equal(saved.model.working[collection].find(v=>v.name===name).id,state.definitionIds[collection]);
        await globalDefinitions(collection,state.objectId);await card(name).waitFor();if(collection==='flows')await assertFlowTopology(name);if(collection==='relations'){await assertGraphRelation(name);await graphNode(state.objectName).click();await page.getByRole('heading',{name:state.objectName,exact:true}).waitFor();}else await selectObject(state.objectName);
        await tab(collection==='relations'?'关系':collection==='bindings'?'数据源绑定':['actions','flows'].includes(collection)?'动作与编排':'规则与取值');await card(name).waitFor();if(collection==='flows')await assertFlowTopology(name);
        for(const deleted of state.deletedDefinitions.filter(v=>v.collection===collection)){assert.equal(saved.model.working[collection].some(v=>v.id===deleted.id||v.name===deleted.name),false);assert.equal(await card(deleted.name).count(),0);}
      }
      await tab('关联语义');await assertSemanticPin('0.1','设备的隔离测试业务含义');await nav('语义与口径');const semantic=page.locator('article.moo-modeling-card').filter({hasText:state.semanticName}).first();for(const version of ['0.1','0.2'])await semantic.getByRole('button',{name:state.semanticName+' · '+state.objectName+' v'+version,exact:true}).waitFor();
      await versions();await releaseCard(state.version).waitFor();await selectObject(state.objectName);await tab('版本');const release=releaseCard(state.version);await release.waitFor();await release.getByText('冻结语义引用：',{exact:false}).waitFor();assert.ok((await release.innerText()).includes(state.semanticName+' · '+state.objectName+' v0.1'));
      assert.deepEqual(saved.model.sources.find(s=>s.id===state.source.id),state.source);await page.screenshot({path:resolve(output,'restart-object-versions.png')});
    });report.serviceRestartReadback=true;report.globalNavigationRestartReadback=true;
  }else{
    const suffix=randomUUID().slice(0,8),objectName='隔离建模设备 '+suffix,key='modeling_'+suffix;
    state={objectName,key,names:{},definitionIds:{},deletedDefinitions:[],version:'1.0'};
    await check('仅隔离空工作区显式导入已有数据库来源副本；无浏览器业务缓存',async()=>{
      const saved=await model();if(saved.revision===0){assert.ok(process.env.METAONTOOS_MODELING_SOURCE_FILE,'Empty local fixture requires explicit persisted-source catalog');const sources=JSON.parse(await readFile(process.env.METAONTOOS_MODELING_SOURCE_FILE,'utf8'));const fixture=structuredClone(saved.model);fixture.sources=sources;assert.equal((await api('/import','POST',{model:fixture,revision:0})).status,200);await page.getByRole('button',{name:'刷新目录',exact:true}).click();}
      assert.equal(await page.evaluate(()=>localStorage.getItem('metaontoos-ontology-frontend-v1')),null);assert.equal(await page.getByTestId('ontology-frontend').locator('iframe').count(),0);
      const sources=(await model()).model.sources;state.source=sources.find(s=>s.status!=='unavailable'&&s.entities?.some(e=>e.records?.length));assert.ok(state.source);state.entity=state.source.entities.find(e=>e.records?.length);state.field=state.entity.fields.find(f=>f!==state.entity.keyField)||state.entity.fields[0];
    });
    await check('UI四步创建对象及属性保存到真实API和SQL',async()=>{
      await page.getByRole('button',{name:/^[+＋] 创建$/}).click();const w=page.getByTestId('object-creation');await w.locator('[name="name"]').fill(objectName);await w.locator('[name="key"]').fill(key);await w.locator('[name="description"]').fill('隔离建模全链路验收');
      for(let i=0;i<3;i++)await w.getByRole('button',{name:'下一步',exact:true}).click();await w.getByRole('button',{name:'保存对象草稿并进入目录',exact:true}).click();await w.waitFor({state:'hidden'});await selectObject(objectName);
      state.objectId=(await model()).model.working.objects.find(o=>o.key===key).id;
      await tab('属性');await page.getByRole('button',{name:'新增属性',exact:true}).click();const d=dialog();await fillFields(d,{'属性名称':'来源值','属性编码':'source_value','业务类型':'string','属性来源':'source','属性说明':'来源副本中的原始字段值'});await saveEditor(d,'保存本体草稿');
      const stored=await db();state.propertyId=stored.objects.find(o=>o.id===state.objectId).properties.find(p=>p.key==='source_value').id;assert.ok(state.propertyId);assert.deepEqual(stored.snapshot,await model());
    });
    await check('UI对象及属性完整修改/删除CRUD不残留测试定义',async()=>{
      await page.getByRole('button',{name:'新增属性',exact:true}).click();let d=dialog();await fillFields(d,{'属性名称':'临时属性','属性编码':'temporary_value','业务类型':'string','属性来源':'platform'});await saveEditor(d,'保存本体草稿');
      let row=page.getByRole('row').filter({hasText:'temporary_value'});await row.getByRole('button',{name:'编辑',exact:true}).click();d=dialog();await d.getByLabel('属性说明',{exact:true}).fill('待删除属性已修改');await saveEditor(d,'保存本体草稿');await row.getByRole('button',{name:'删除',exact:true}).click();await dialog().getByRole('button',{name:'确认删除',exact:true}).click();await dialog().waitFor({state:'hidden'});assert.equal(await row.count(),0);
      await page.getByRole('button',{name:/^[+＋] 创建$/}).click();const w=page.getByTestId('object-creation'),temporary='临时对象 '+suffix;await w.locator('[name="name"]').fill(temporary);await w.locator('[name="key"]').fill('temporary_'+suffix);for(let i=0;i<3;i++)await w.getByRole('button',{name:'下一步',exact:true}).click();await w.getByRole('button',{name:'保存对象草稿并进入目录',exact:true}).click();await w.waitFor({state:'hidden'});await selectObject(temporary);await page.getByRole('button',{name:'修改对象',exact:true}).click();d=dialog();await d.getByLabel('业务说明',{exact:true}).fill('临时对象已修改');await saveEditor(d,'保存本体草稿');const other=(await durableModel()).model.working.objects.find(o=>o.name===temporary);assert.equal(other.description,'临时对象已修改');state.otherObjectName=temporary;state.otherObjectId=other.id;
      // Reuse this existing disposable object for a negative global-scope read before its original deletion below.
      await selectObject(objectName);
    });
    await check('语义草稿CRUD与对象和属性关联持久化，无独立发布入口',async()=>{
      await nav('语义与口径');await page.getByRole('button',{name:'新建语义',exact:true}).click();let d=dialog();
      const fields={'规范名称':'设备口径 '+suffix,'语义编码':'semantic_'+suffix,'定义':'设备的隔离测试业务含义','适用范围':'隔离验收','依据标题':'测试依据','依据版本':'1','依据位置':'第一节','依据片段':'设备定义','依据可用':true,'变更说明':'首次定义'};
      await fillFields(d,fields);await saveEditor(d);let item=(await model()).model.semantics.items.find(s=>s.draft?.key==='semantic_'+suffix);state.semanticName=item.draft.name;
      let c=page.locator('article.moo-modeling-card').filter({hasText:state.semanticName}).first();await c.getByRole('button',{name:'详情与引用影响',exact:true}).click();await dialog().getByRole('button',{name:'关闭详情',exact:true}).click();await c.getByRole('button',{name:'删除语义草稿',exact:true}).click();await dialog().getByRole('button',{name:'确认删除',exact:true}).click();await dialog().waitFor({state:'hidden'});
      await page.getByRole('button',{name:'新建语义',exact:true}).click();await fillFields(dialog(),fields);await saveEditor();state.semanticId=(await model()).model.semantics.items.find(s=>s.draft?.key==='semantic_'+suffix).id;
      assert.equal(await page.getByRole('button',{name:/独立发布/}).count(),0);const legacy=await api('/modeling/check','POST',{target:{kind:'semantic',id:state.semanticId}});assert.equal(legacy.status,200);assert.equal(legacy.body.canPublish,false);assert.ok(legacy.body.errors.some(e=>e.code==='LEGACY_PUBLICATION_DISABLED'));
      await selectObject(objectName);await tab('关联语义');await page.getByRole('button',{name:'维护对象关联 / 切换草稿 / 解除',exact:true}).click();d=dialog();await d.getByLabel('关联语义',{exact:true}).selectOption(state.semanticId+'@'+DRAFT_SEMANTIC_VERSION);await saveEditor(d,'保存本体草稿');await tab('关联语义');await assertSemanticPin(DRAFT_SEMANTIC_VERSION,'设备的隔离测试业务含义');
      await tab('属性');await page.getByRole('row').filter({hasText:'source_value'}).getByRole('button',{name:'编辑',exact:true}).click();d=dialog();await d.getByLabel('规范语义',{exact:true}).selectOption(state.semanticId+'@'+DRAFT_SEMANTIC_VERSION);await saveEditor(d,'保存本体草稿');
      const saved=await model(),b=saved.model.working.objects.find(o=>o.id===state.otherObjectId);await command({type:'save-definition',collection:'objects',definition:{...b,semanticRefs:[{semanticId:state.semanticId,version:DRAFT_SEMANTIC_VERSION}]}});
      const durable=await durableModel();assert.equal(durable.model.semantics.items.find(s=>s.id===state.semanticId).versions.length,0);assert.equal(durable.model.working.objects.find(o=>o.id===state.objectId).properties.find(p=>p.id===state.propertyId).semanticIdVersion,DRAFT_SEMANTIC_VERSION);await page.getByRole('button',{name:'刷新目录',exact:true}).click();
    });
    await check('发布A只冻结A语义且保留B草稿，修改共享草稿不改A正式历史',async()=>{
      const before=await durableModel(),other=structuredClone(before.model.working.objects.find(o=>o.id===state.otherObjectId));
      const saved=await publishObject(state.objectId,'0.1'),release=saved.model.releases.find(r=>r.objectId===state.objectId&&r.version==='0.1');
      state.semanticVersion=objectSemanticVersion(state.objectId,'0.1');assert.deepEqual(release.snapshot.objects.map(o=>o.id),[state.objectId]);assert.deepEqual(saved.model.working.objects.find(o=>o.id===state.otherObjectId),other);assert.equal(saved.model.working.objects.find(o=>o.id===state.objectId).semanticRefs[0].version,state.semanticVersion);assert.equal(saved.model.working.objects.find(o=>o.id===state.objectId).properties[0].semanticIdVersion,state.semanticVersion);assert.ok(saved.model.semantics.items.find(s=>s.id===state.semanticId).draft);
      await nav('语义与口径');const c=page.locator('article.moo-modeling-card').filter({hasText:state.semanticName}).first();await c.getByRole('button',{name:'编辑语义草稿',exact:true}).click();await dialog().getByLabel('定义',{exact:true}).fill('第二版设备业务含义');await saveEditor();
      const updated=await durableModel();assert.deepEqual(updated.model.releases.find(r=>r.objectId===state.objectId&&r.version==='0.1'),release);assert.equal(updated.model.working.objects.find(o=>o.id===state.otherObjectId).semanticRefs[0].version,DRAFT_SEMANTIC_VERSION);
      await selectObject(objectName);await tab('关联语义');await assertSemanticPin('0.1','设备的隔离测试业务含义');
    });
    await check('跨对象继续保留语义编辑明确显示原归属，保存仅重绑A',async()=>{
      await selectObject(objectName);await tab('关联语义');const c=page.locator('article.moo-modeling-card').filter({hasText:state.semanticName}).filter({has:page.getByRole('button',{name:'编辑语义草稿',exact:true})});await c.getByRole('button',{name:'编辑语义草稿',exact:true}).click();await dialog().getByText('保存归属：'+objectName,{exact:true}).waitFor();await dialog().getByRole('button',{name:'关闭并保留输入',exact:true}).click();
      await selectObject(state.otherObjectName);await tab('关联语义');const before=await durableModel(),b=structuredClone(before.model.working.objects.find(o=>o.id===state.otherObjectId));await page.getByText('保存归属：'+objectName,{exact:true}).waitFor();await page.getByRole('button',{name:'继续未提交编辑',exact:true}).click();await dialog().getByText('保存归属：'+objectName,{exact:true}).waitFor();await saveEditor();
      const saved=await durableModel();assert.deepEqual(saved.model.working.objects.find(o=>o.id===state.otherObjectId),b);assert.equal(saved.model.working.objects.find(o=>o.id===state.objectId).semanticRefs[0].version,DRAFT_SEMANTIC_VERSION);assert.equal(saved.model.working.objects.find(o=>o.id===state.objectId).properties[0].semanticIdVersion,DRAFT_SEMANTIC_VERSION);assert.deepEqual(saved.model.releases,before.model.releases);
    });
    await check('对象明确切换语义草稿、解除、再次发布及回选历史冻结副本',async()=>{
      const edit=async()=>{await selectObject(objectName);await tab('关联语义');await page.getByRole('button',{name:'维护对象关联 / 切换草稿 / 解除',exact:true}).click();return dialog();};
      let d=await edit();await d.getByLabel('切换语义'+state.semanticId+'引用版本',{exact:true}).selectOption(DRAFT_SEMANTIC_VERSION);await saveEditor(d,'保存本体草稿');await tab('关联语义');await assertSemanticPin(DRAFT_SEMANTIC_VERSION,'第二版设备业务含义');
      d=await edit();await d.getByLabel('解除语义'+state.semanticId,{exact:true}).click();await saveEditor(d,'保存本体草稿');assert.equal((await model()).model.working.objects.find(o=>o.id===state.objectId).semanticRefs.length,0);
      d=await edit();await d.getByLabel('关联语义',{exact:true}).selectOption(state.semanticId+'@'+DRAFT_SEMANTIC_VERSION);await saveEditor(d,'保存本体草稿');
      await tab('属性');await page.getByRole('row').filter({hasText:'source_value'}).getByRole('button',{name:'编辑',exact:true}).click();await dialog().getByLabel('规范语义',{exact:true}).selectOption(state.semanticId+'@'+DRAFT_SEMANTIC_VERSION);await saveEditor(dialog(),'保存本体草稿');
      const second=await publishObject(state.objectId,'0.2');state.semanticVersion2=objectSemanticVersion(state.objectId,'0.2');assert.equal(second.model.semantics.items.find(s=>s.id===state.semanticId).versions.find(v=>v.version===state.semanticVersion2).snapshot.definition,'第二版设备业务含义');assert.equal(second.model.working.objects.find(o=>o.id===state.otherObjectId).semanticRefs[0].version,DRAFT_SEMANTIC_VERSION);
      d=await edit();await d.getByLabel('切换语义'+state.semanticId+'引用版本',{exact:true}).selectOption(state.semanticVersion);await saveEditor(d,'保存本体草稿');await tab('属性');await page.getByRole('row').filter({hasText:'source_value'}).getByRole('button',{name:'编辑',exact:true}).click();await dialog().getByLabel('规范语义',{exact:true}).selectOption(state.semanticId+'@'+state.semanticVersion);await saveEditor(dialog(),'保存本体草稿');
      await tab('关联语义');await assertSemanticPin('0.1','设备的隔离测试业务含义');await nav('语义与口径');const c=page.locator('article.moo-modeling-card').filter({hasText:state.semanticName}).first();await c.getByRole('button',{name:'详情与引用影响',exact:true}).click();await dialog().getByText(objectName+' · 对象引用该语义，随本体对象发布固定版本。',{exact:true}).waitFor();await dialog().getByText(objectName+' / 来源值 · 属性引用该语义，随本体对象发布固定版本。',{exact:true}).waitFor();await dialog().getByRole('button',{name:'关闭详情',exact:true}).click();
    });
    await check('单位/枚举/时间/指标类型专属结构化表单真实保存并API读回',async()=>{
      await nav('语义与口径');
      for(const [kind,fields,expected]of [
        ['unit',{'单位符号':'台','单位含义':'设备计数'},{symbol:'台',meaning:'设备计数'}],
        ['enum',{},null],
        ['time',{'时区（IANA）':'Asia/Shanghai','周期':'日','起始':'00:00','结束':'24:00'},{timezone:'Asia/Shanghai',cycle:'日',start:'00:00',end:'24:00'}],
        ['metric',{'公式含义':'逐项人工计数','单位口径':'台','粒度':'设备','时间口径':'每日','纳入条件':'有效设备','排除条件':'停用设备'},{formula:'逐项人工计数',unit:'台',grain:'设备',time:'每日',inclusion:'有效设备',exclusion:'停用设备'}],
      ]){
        await page.getByRole('button',{name:'新建语义',exact:true}).click();const d=dialog();await fillFields(d,{'规范名称':kind+'特殊口径 '+suffix,'语义编码':kind+'_'+suffix,'语义类型':kind,'定义':'隔离测试的'+kind+'定义','适用范围':'隔离验收','依据标题':'测试依据','依据版本':'1','依据位置':'类型专属节','依据片段':'口径原文','依据可用':true,'变更说明':'结构化表单往返',...fields});
        if(kind==='enum'){await d.getByRole('button',{name:'添加枚举值',exact:true}).click();await fillFields(d.locator('fieldset'),{'值':'active','名称':'有效','含义':'设备仍有效'});}
        if(kind==='metric')await d.getByLabel('添加输入概念',{exact:true}).selectOption(state.semanticId+'@'+state.semanticVersion);
        await saveEditor(d);const saved=(await model()).model.semantics.items.find(s=>s.draft?.key===kind+'_'+suffix);assert.ok(saved);if(expected)for(const [key,value]of Object.entries(expected))assert.equal(saved.draft.settings[key],value);if(kind==='enum'){assert.equal(saved.draft.settings.values[0].meaning,'设备仍有效');assert.equal(saved.draft.settings.values[0].value,'active');}if(kind==='metric')assert.deepEqual(saved.draft.settings.inputConcepts,[{semanticId:state.semanticId,version:state.semanticVersion}]);
        const c=page.locator('article.moo-modeling-card').filter({hasText:kind+'特殊口径 '+suffix}).first();await c.getByRole('button',{name:'编辑语义草稿',exact:true}).click();if(kind==='unit')assert.equal(await dialog().getByLabel('单位符号',{exact:true}).inputValue(),'台');if(kind==='time')assert.equal(await dialog().getByLabel('时区（IANA）',{exact:true}).inputValue(),'Asia/Shanghai');if(kind==='enum')assert.equal(await dialog().getByLabel('含义',{exact:true}).inputValue(),'设备仍有效');if(kind==='metric')assert.equal(await dialog().getByLabel('公式含义',{exact:true}).inputValue(),'逐项人工计数');await dialog().getByRole('button',{name:'关闭并保留输入',exact:true}).click();await discardRetained();
      }
    });
    const specs=[
      ['relations','关系','关系',{'起点对象':state.objectId,'终点对象':state.objectId,'方向':'bidirectional','数量约束':'1:n','关联条件':'设备自关联的定义'}],
      ['actions','动作','动作与编排',{'所属对象':state.objectId,'动作目标':'核对目标','实施能力来源':state.source.id,'失败含义':'人工处理','结果未知时的核对含义':'重新核对','补偿含义':'人工确认'}],
      ['flows','语义编排','动作与编排',{'所属对象':state.objectId,'编排目标':'只定义拓扑','适用范围':'隔离验收'}],
      ['bindings','数据源绑定','数据源绑定',{'所属对象':state.objectId,'已登记来源':state.source.id,'源实体':state.entity.id,'源记录标识字段':state.entity.keyField||state.entity.fields[0],'维护位置':'已登记来源副本'}],
      ['rules','业务规则','规则与取值',{'所属对象':state.objectId,'规则用途':'人工核对','表达含义':'只记录业务含义','优先级':1,'适用范围':'隔离验收'}],
      ['identityRules','识别规则','规则与取值',{'所属对象':state.objectId,'匹配含义':'按字段核对','合并影响':'人工确认','拆分影响':'保持来源'}],
      ['valueRules','取值规则','规则与取值',{'所属对象':state.objectId,'业务属性':state.propertyId,'权威来源':state.source.id,'采用条件':'明确来源优先','例外处理':'人工确认'}],
    ];
    const globalCrud=new Set(['relations','actions','flows','bindings']);
    for(const [collection,kind,tabName,fields] of specs)await check((globalCrud.has(collection)?'全局与对象双向 ':'UI ')+kind+'创建/详情/编辑/删除、过滤及SQL读回',async()=>{
      const crossEntry=globalCrud.has(collection);if(crossEntry)await globalDefinitions(collection,state.objectId);else{await selectObject(objectName);await tab(tabName);}const name=kind+' '+suffix;state.names[collection]=name;
      const rows=async d=>{
        if(collection==='actions'){await d.getByRole('button',{name:'添加动作参数',exact:true}).click();await fillFields(d.locator('fieldset'),{'参数名称':'input','参数类型':'string','必填':true,'对应属性':state.propertyId});}
        if(collection==='flows'){await d.getByRole('button',{name:'添加步骤',exact:true}).click();const action=(await model()).model.working.actions.find(a=>a.name===state.names.actions);await fillFields(d.locator('fieldset').nth(0),{'步骤名称':'核对动作','步骤用途':'action','动作引用':action.id,'条件含义':'人工确认','输入':'设备字段','输出':'核对结果'});await d.getByRole('button',{name:'添加步骤',exact:true}).click();await fillFields(d.locator('fieldset').nth(1),{'步骤名称':'完成','步骤用途':'end'});await d.locator('fieldset').nth(0).getByRole('checkbox',{name:'完成',exact:true}).check();}
        if(collection==='bindings'){await d.getByRole('button',{name:'添加属性来源映射',exact:true}).click();await fillFields(d.locator('fieldset'),{'业务属性':state.propertyId,'源字段':state.field});}
        if(['rules','identityRules'].includes(collection))await d.getByRole('checkbox',{name:'来源值',exact:true}).check();
        if(collection==='valueRules')await d.getByRole('checkbox',{name:state.source.name,exact:true}).check();
      };
      const inspectRows=async d=>{
        if(collection==='actions')await assertFields(d.locator('fieldset'),{'参数名称':'input','参数类型':'string','必填':true,'对应属性':state.propertyId});
        if(collection==='flows'){await assertFields(d.locator('fieldset').nth(0),{'步骤名称':'核对动作','步骤用途':'action','动作引用':state.definitionIds.actions,'条件含义':'人工确认','输入':'设备字段','输出':'核对结果'});await assertFields(d.locator('fieldset').nth(1),{'步骤名称':'完成','步骤用途':'end'});assert.equal(await d.locator('fieldset').nth(0).getByRole('checkbox',{name:'完成',exact:true}).isChecked(),true);}
        if(collection==='bindings')await assertFields(d.locator('fieldset'),{'业务属性':state.propertyId,'源字段':state.field});
      };
      await definition(kind,name,fields,rows);const created=(await durableModel()).model.working[collection].find(v=>v.name===name);assert.ok(created);state.definitionIds[collection]=created.id;
      if(crossEntry){
        if(collection==='relations'){await assertGraphRelation(name);await graphNode(objectName).click();await page.getByRole('heading',{name:objectName,exact:true}).waitFor();assert.equal(await page.getByRole('tablist',{name:'对象定义'}).getByRole('tab',{name:'概览',exact:true}).getAttribute('aria-selected'),'true');}
        else await selectObject(objectName);
        await tab(tabName);await card(name).waitFor();
      }
      await inspectDefinition(name,fields,inspectRows);if(collection==='flows')await assertFlowTopology(name);
      await card(name).getByRole('button',{name:'编辑',exact:true}).click();await dialog().getByLabel('业务说明',{exact:true}).fill('已编辑的隔离验收定义');await saveEditor();
      assert.equal((await durableModel()).model.working[collection].find(v=>v.id===created.id).description,'已编辑的隔离验收定义');
      if(crossEntry){
        await globalDefinitions(collection,state.objectId);await card(name).waitFor();if(collection!=='relations')await card(name).getByText('已编辑的隔离验收定义',{exact:true}).waitFor();await inspectDefinition(name,{'业务说明':'已编辑的隔离验收定义',...fields},inspectRows);
        await card(name).getByRole('button',{name:'编辑',exact:true}).click();await dialog().getByLabel('业务说明',{exact:true}).fill('全局已编辑的隔离验收定义');await saveEditor();assert.equal((await durableModel()).model.working[collection].find(v=>v.id===created.id).description,'全局已编辑的隔离验收定义');
        if(collection!=='relations'){
          const search=page.getByLabel('搜索建模定义',{exact:true});await search.fill(name);await card(name).waitFor();await search.fill('不匹配定义 '+suffix);await card(name).waitFor({state:'hidden'});assert.equal(await card(name).count(),0);await search.fill('');await card(name).waitFor();
          await page.getByLabel('对象范围',{exact:true}).selectOption(state.otherObjectId);await card(name).waitFor({state:'hidden'});assert.equal(await card(name).count(),0);await page.getByLabel('对象范围',{exact:true}).selectOption('');await card(name).waitFor();await page.getByLabel('对象范围',{exact:true}).selectOption(state.objectId);if(collection==='flows')await assertFlowTopology(name);
          await card(name).getByRole('button',{name:'查看对象',exact:true}).click();await page.getByRole('heading',{name:objectName,exact:true}).waitFor();
        }else{await assertGraphRelation(name);await graphNode(objectName).click();await page.getByRole('heading',{name:objectName,exact:true}).waitFor();}
        await tab(tabName);await inspectDefinition(name,{'业务说明':'全局已编辑的隔离验收定义',...fields},inspectRows);
      }
      const disposable=name+' 待删除';await definition(kind,disposable,fields,rows);let temporary=(await durableModel()).model.working[collection].find(v=>v.name===disposable);assert.ok(temporary);state.deletedDefinitions.push({collection,id:temporary.id,name:disposable});
      if(crossEntry)await globalDefinitions(collection,state.objectId);await card(disposable).waitFor();await removeDefinition(disposable);assert.equal((await durableModel()).model.working[collection].some(v=>v.id===temporary.id),false);
      if(crossEntry){
        await selectObject(objectName);await tab(tabName);assert.equal(await card(disposable).count(),0);
        // The same disposable name now exercises the reverse entry: global create, object delete, global absence.
        await globalDefinitions(collection,state.objectId);await definition(kind,disposable,fields,rows);temporary=(await durableModel()).model.working[collection].find(v=>v.name===disposable);assert.ok(temporary);state.deletedDefinitions.push({collection,id:temporary.id,name:disposable});if(collection==='relations')await assertGraphRelation(disposable);
        await selectObject(objectName);await tab(tabName);await card(disposable).waitFor();await removeDefinition(disposable);await globalDefinitions(collection,state.objectId);assert.equal(await card(disposable).count(),0);if(collection==='relations')await assertGraphRelation(disposable,false);
      }
      const saved=await durableModel();assert.equal(saved.model.working[collection].find(v=>v.name===name).description,crossEntry?'全局已编辑的隔离验收定义':'已编辑的隔离验收定义');for(const deleted of state.deletedDefinitions.filter(v=>v.collection===collection))assert.equal(saved.model.working[collection].some(v=>v.id===deleted.id||v.name===deleted.name),false);
      if(!crossEntry){await globalDefinitions(collection,state.objectId);await card(name).getByText('已编辑的隔离验收定义',{exact:true}).waitFor();}
    });
    await check('B独立发布同号1.0、草稿删除不影响正式版、删除发布与历史恢复只改B',async()=>{
      const before=await durableModel(),a=objectDraftSnapshot(before.model,state.objectId),aHistory=before.model.releases.filter(r=>r.objectId===state.objectId);
      let saved=await publishObject(state.otherObjectId,'1.0');assert.deepEqual(objectDraftSnapshot(saved.model,state.objectId),a);assert.deepEqual(saved.model.releases.filter(r=>r.objectId===state.objectId),aHistory);assert.equal(saved.model.working.objects.find(o=>o.id===state.otherObjectId).semanticRefs[0].version,objectSemanticVersion(state.otherObjectId,'1.0'));
      await selectObject(state.otherObjectName);await page.getByRole('button',{name:'删除对象',exact:true}).click();await dialog().getByRole('button',{name:'确认删除',exact:true}).click();await dialog().waitFor({state:'hidden'});saved=await durableModel();assert.equal(saved.model.working.objects.some(o=>o.id===state.otherObjectId),false);
      let preview=await api('/modeling/preview','POST',{request:{objectId:state.otherObjectId}});assert.equal(preview.status,200);assert.equal(preview.body.modelVersion,'1.0');assert.equal(preview.body.status,'unbound');
      saved=await publishObject(state.otherObjectId,'2.0',true);assert.ok(saved.model.releases.find(r=>r.objectId===state.otherObjectId&&r.version==='2.0').deleted);preview=await api('/modeling/preview','POST',{request:{objectId:state.otherObjectId}});assert.equal(preview.body.status,'object-missing');preview=await api('/modeling/preview','POST',{request:{objectId:state.otherObjectId,version:'1.0'}});assert.equal(preview.body.status,'unbound');
      const histories=structuredClone(saved.model.releases);saved=await restoreObject(state.otherObjectId,'1.0',state.otherObjectName);assert.deepEqual(saved.model.releases,histories);assert.deepEqual(objectDraftSnapshot(saved.model,state.objectId),a);assert.deepEqual(saved.model.releases.filter(r=>r.objectId===state.objectId),aHistory);state.otherDraft=objectDraftSnapshot(saved.model,state.otherObjectId);await selectObject(objectName);
    });
    await check('真实动作/绑定依赖拒绝；失败保留输入、关闭继续及CAS三方重放',async()=>{
      await selectObject(objectName);await tab('动作与编排');await card(state.names.actions).getByRole('button',{name:'删除',exact:true}).click();assert.equal(await dialog().getByRole('button',{name:'确认删除',exact:true}).isDisabled(),true);await dialog().getByRole('button',{name:'取消',exact:true}).click();
      let saved=await model();const action=saved.model.working.actions.find(a=>a.name===state.names.actions);assert.equal((await api('/modeling/command','POST',{command:{type:'delete-definition',collection:'actions',id:action.id},revision:saved.revision})).status,422);
      await tab('数据源绑定');const binding=saved.model.working.bindings.find(b=>b.name===state.names.bindings);assert.equal((await api('/modeling/command','POST',{command:{type:'delete-definition',collection:'bindings',id:binding.id},revision:saved.revision})).status,422);
      await tab('关系');await card(state.names.relations).getByRole('button',{name:'编辑',exact:true}).click();let d=dialog();await d.getByLabel('名称',{exact:true}).fill('');await d.getByLabel('业务说明',{exact:true}).fill('本人保留修改');await d.getByRole('button',{name:'保存定义草稿',exact:true}).click();assert.equal(await d.isVisible(),true);await d.getByLabel('名称',{exact:true}).fill(state.names.relations);
      const beforeFailure=await model();const transport='**'+prefix+'/modeling/command';await page.route(transport,route=>route.abort('failed'),{times:1});await d.getByRole('button',{name:'保存定义草稿',exact:true}).click();await d.getByRole('alert').waitFor();assert.equal(await d.getByLabel('业务说明',{exact:true}).inputValue(),'本人保留修改');assert.deepEqual(await model(),beforeFailure);await page.unroute(transport);const rel=(await model()).model.working.relations.find(r=>r.name===state.names.relations);await command({type:'save-definition',collection:'relations',definition:{...rel,condition:'另一操作员的新条件'}});
      await d.getByRole('button',{name:'保存定义草稿',exact:true}).click();await d.getByRole('alert').waitFor();assert.equal(await d.getByLabel('业务说明',{exact:true}).inputValue(),'本人保留修改');await d.getByRole('button',{name:'关闭并保留输入',exact:true}).click();await page.getByRole('button',{name:'继续未提交编辑',exact:true}).click();d=dialog();assert.equal(await d.getByLabel('业务说明',{exact:true}).inputValue(),'本人保留修改');await d.getByRole('button',{name:'核对最新修订',exact:true}).click();await d.getByRole('button',{name:'确认仅重放我的修改',exact:true}).click();await saveEditor(d);const recovered=(await model()).model.working.relations.find(r=>r.id===rel.id);assert.equal(recovered.condition,'另一操作员的新条件');assert.equal(recovered.description,'本人保留修改');
    });
    await check('UI本体发布拒绝旧修订和跨对象核对凭据，重审后仅发布A',async()=>{
      const before=await durableModel(),other=objectDraftSnapshot(before.model,state.otherObjectId),checkA=await api('/modeling/check','POST',{target:{kind:'object',objectId:state.objectId}});assert.equal(checkA.status,200);assert.equal(checkA.body.canPublish,true);
      const cross=await api('/modeling/command','POST',{revision:before.revision,command:{type:'publish-object',objectId:state.otherObjectId,version:'3.0',scope:'隔离验收',changeNote:'不应成功',reviewToken:checkA.body.reviewToken,acknowledgeBreaking:true}});assert.equal(cross.status,409);assert.deepEqual(await durableModel(),before);
      await versions();await page.getByRole('button',{name:'核对并发布本体',exact:true}).click();let d=dialog();await fillFields(d,{'发布版本':state.version,'生效范围':'隔离验收','发布变更说明':'正式保存的本体对象验收'});await d.getByRole('button',{name:'核对当前保存内容',exact:true}).click();await d.getByRole('heading',{name:/^核对结果/}).waitFor();const initialAck=d.getByRole('checkbox');if(await initialAck.count())await initialAck.check();await eventually(()=>d.getByRole('button',{name:'确认正式发布',exact:true}).isEnabled(),Boolean,'本体核对失败');
      let current=await model();const o=current.model.working.objects.find(o=>o.id===state.objectId);await command({type:'save-definition',collection:'objects',definition:{...o,description:'并发更新后核对'}});await d.getByRole('button',{name:'确认正式发布',exact:true}).click();await d.getByRole('alert').waitFor();assert.equal(await d.getByLabel('发布版本',{exact:true}).inputValue(),state.version);assert.equal(await d.getByRole('button',{name:'确认正式发布',exact:true}).isDisabled(),true);
      await d.getByRole('button',{name:'核对当前保存内容',exact:true}).click();await d.getByRole('button',{name:'已审阅数据库变化，重新核对',exact:true}).waitFor();assert.equal(await d.getByRole('button',{name:'确认正式发布',exact:true}).isDisabled(),true);await d.getByRole('button',{name:'已审阅数据库变化，重新核对',exact:true}).click();await d.getByRole('heading',{name:/^核对结果/}).waitFor();const ack=d.getByRole('checkbox');if(await ack.count())await ack.check();await d.getByRole('button',{name:'确认正式发布',exact:true}).click();await d.waitFor({state:'hidden'});
      const saved=await durableModel(),release=saved.model.releases.find(r=>r.objectId===state.objectId&&r.version===state.version);assert.equal(release.publication,'formal');assert.deepEqual(release.snapshot,objectDraftSnapshot(saved.model,state.objectId));assert.equal(release.scope,'隔离验收');assert.deepEqual(objectDraftSnapshot(saved.model,state.otherObjectId),other);assert.ok(saved.model.releases.some(r=>r.objectId===state.otherObjectId&&r.version===state.version));state.publishedRelease=structuredClone(release);await releaseCard(state.version).waitFor();
      await selectObject(objectName);await tab('版本');const objectRelease=releaseCard(state.version);await objectRelease.waitFor();assert.ok((await objectRelease.innerText()).includes(state.semanticName+' · '+state.objectName+' v0.1'));await page.screenshot({path:resolve(output,'published-object-versions.png')});
    });
    await check('来源预览使用正式历史列名与草稿列名；真实记录/示例/无时间的来源追踪',async()=>{
      await selectObject(objectName);await tab('属性');await page.getByRole('row').filter({hasText:'source_value'}).getByRole('button',{name:'编辑',exact:true}).click();await dialog().getByLabel('属性名称',{exact:true}).fill('草稿改名值');await saveEditor(dialog(),'保存本体草稿');await tab('数据预览');await page.getByLabel('预览方式',{exact:true}).selectOption('published');await page.getByLabel('本体对象版本',{exact:true}).selectOption(state.version);await page.getByRole('columnheader',{name:'来源值',exact:true}).waitFor();assert.equal(await page.getByRole('columnheader',{name:'草稿改名值',exact:true}).count(),0);
      const published=await api('/modeling/preview','POST',{request:{objectId:state.objectId,version:state.version}});assert.equal(published.status,200);assert.ok(published.body.sources[0].rows.length);assert.equal(published.body.sources[0].sourceId,state.source.id);const stored=(await db()).snapshot.model.sources.find(s=>s.id===state.source.id),entity=stored.entities.find(e=>e.id===state.entity.id);assert.equal(published.body.sources[0].rows[0].values[state.propertyId],entity.records[0][state.field]);
      if(!published.body.sources[0].sourceUpdatedAt)await page.getByText('来源更新时间：未记录更新时间',{exact:true}).waitFor();if(published.body.sources[0].example)await page.getByText('示例来源副本',{exact:true}).waitFor();await page.screenshot({path:resolve(output,'published-preview.png')});await page.getByLabel('预览方式',{exact:true}).selectOption('draft');await page.getByRole('columnheader',{name:'草稿改名值',exact:true}).waitFor();assert.equal(await page.getByRole('columnheader',{name:'来源值',exact:true}).count(),0);
    });
    await check('全局及对象版本比较和恢复只修改A草稿，B、历史与来源副本不变',async()=>{
      const before=await durableModel();assert.deepEqual(before.model.releases.find(r=>r.objectId===state.objectId&&r.version===state.version),state.publishedRelease);const b=objectDraftSnapshot(before.model,state.otherObjectId);await selectObject(objectName);await tab('版本');let c=releaseCard(state.version);await c.locator('summary').click();await c.getByText('草稿改名值',{exact:false}).first().waitFor();assert.ok((await c.innerText()).includes('来源值'));
      const after=await restoreObject(state.objectId,state.version);assert.deepEqual(after.model.sources,before.model.sources);assert.deepEqual(after.model.releases,before.model.releases);assert.deepEqual(objectDraftSnapshot(after.model,state.objectId),state.publishedRelease.snapshot);assert.deepEqual(objectDraftSnapshot(after.model,state.otherObjectId),b);assert.equal(after.model.working.objects.find(o=>o.id===state.objectId).properties[0].name,'来源值');
      await selectObject(objectName);await tab('属性');const row=page.getByRole('row').filter({hasText:'source_value'});await row.getByText('来源值',{exact:true}).waitFor();assert.equal(await row.getByText('草稿改名值',{exact:true}).count(),0);await tab('版本');c=releaseCard(state.version);await c.locator('summary').click();await c.getByText('未发现字段差异。',{exact:true}).waitFor();await tab('关联语义');await assertSemanticPin('0.1','设备的隔离测试业务含义');await versions();c=releaseCard(state.version);await c.locator('summary').click();await c.getByText('未发现字段差异。',{exact:true}).waitFor();
      await selectObject(state.otherObjectName);await page.getByRole('button',{name:'删除对象',exact:true}).click();await dialog().getByRole('button',{name:'确认删除',exact:true}).click();await dialog().waitFor({state:'hidden'});const cleaned=await durableModel();assert.equal(cleaned.model.working.objects.some(o=>o.id===state.otherObjectId),false);assert.deepEqual(cleaned.model.releases,after.model.releases);await selectObject(objectName);
    });
    await check('五个全局导航切换实际内容容器回到顶部，保存模型不受导航和搜索影响',async()=>{
      const before=await durableModel();await page.setViewportSize({width:1440,height:600});const scroll=page.locator('[data-metaontoos-scroll="ontology"]');
      for(const target of ['本体图谱','语义与口径','动作与编排','数据源绑定','版本与发布']){
        // The object definition is already saved and tall enough at this viewport; no fabricated spacer is injected.
        await selectObject(objectName);await tab('概览');const offset=await scroll.evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop;});assert.ok(offset>20,'验收必须先产生实际内容滚动');await nav(target);await eventually(()=>scroll.evaluate(e=>e.scrollTop),v=>v<=1,'切换'+target+'未回到顶部');
      }
      await page.setViewportSize({width:1440,height:980});assert.deepEqual(await durableModel(),before);report.globalNavigationScrollReset=true;
    });
    await check('六导航九页签、全局规则、原生弹窗焦点主题390px和官方单一composer',async()=>{
      for(const name of ['对象目录','本体图谱','语义与口径','动作与编排','数据源绑定','版本与发布'])await nav(name);await nav('动作与编排');await page.getByRole('tablist',{name:'全局动作与规则'}).getByRole('tab',{name:'规则与取值',exact:true}).click();await page.getByLabel('对象范围',{exact:true}).selectOption(state.objectId);for(const name of [state.names.rules,state.names.identityRules,state.names.valueRules])await card(name).waitFor();await page.getByLabel('对象范围',{exact:true}).selectOption('');
      await selectObject(objectName);for(const name of ['概览','属性','关联语义','关系','动作与编排','数据源绑定','规则与取值','数据预览','版本'])await tab(name);await tab('关系');await card(state.names.relations).getByRole('button',{name:'编辑',exact:true}).click();const d=dialog();assert.equal(await page.locator('.moo-ontology-background').evaluate(e=>e.inert),true);await page.evaluate(()=>document.querySelector('.moo-ontology-background button')?.focus());assert.equal(await d.evaluate(e=>e.contains(document.activeElement)),true);const controls=d.locator('button:enabled:visible,input:enabled:visible,select:enabled:visible,textarea:enabled:visible');await controls.last().focus();await page.keyboard.press('Tab');assert.equal(await d.evaluate(e=>e.contains(document.activeElement)),true);await page.getByTestId('metaontoos-chat-dock').waitFor({state:'hidden'});assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(),1);await d.getByRole('button',{name:'关闭并保留输入',exact:true}).click();await discardRetained();
      await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){
        await page.emulateMedia({colorScheme:theme});await page.screenshot({path:resolve(output,'modeling-390-'+theme+'.png')});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await nav('语义与口径');await page.locator('article.moo-modeling-card').filter({hasText:state.semanticName}).first().getByRole('button',{name:'详情与引用影响',exact:true}).click();
        const semanticDialog=dialog();assert.ok(await semanticDialog.locator('.moo-modeling-dialog-body').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'390px语义表单不应横向溢出弹窗');await page.screenshot({path:resolve(output,'semantic-detail-390-'+theme+'.png')});await semanticDialog.getByRole('button',{name:'关闭详情',exact:true}).click();
        await selectObject(objectName);await tab('关系');await card(state.names.relations).getByRole('button',{name:'详情',exact:true}).click();const relationDialog=dialog();assert.ok(await relationDialog.locator('.moo-modeling-dialog-body').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'390px关系表单不应横向溢出弹窗');await page.screenshot({path:resolve(output,'relation-detail-390-'+theme+'.png')});await relationDialog.getByRole('button',{name:'关闭详情',exact:true}).click();
      }await page.setViewportSize({width:1440,height:980});await page.screenshot({path:resolve(output,'native-modeling.png')});assert.equal(await page.getByTestId('ontology-frontend').locator('iframe').count(),0);assert.equal(await page.getByRole('button',{name:/执行动作|运行编排|模拟/}).count(),0);
    });
    const saved=await durableModel();assert.deepEqual(saved.model.releases.find(r=>r.objectId===state.objectId&&r.version===state.version),state.publishedRelease);assert.equal(saved.model.working.objects.some(o=>o.id===state.otherObjectId),false);for(const deleted of state.deletedDefinitions)assert.equal(saved.model.working[deleted.collection].some(v=>v.id===deleted.id||v.name===deleted.name),false);state.snapshotHash=hash(saved);await writeFile(resolve(output,'state.json'),JSON.stringify(state,null,2));report.finalRevision=saved.revision;report.sqlMatchesApi=true;report.globalObjectSyncCrud=true;
  }
  assert.deepEqual(report.pageErrors,[]);assert.deepEqual(report.modelRequests,[]);assert.ok(restart?report.restartServedClientMatches:report.servedClientMatches,'Final native client bytes must match served bundle');report.ok=true;
}catch(error){report.ok=false;console.error(clean(error.stack));process.exitCode=1;}
finally{await writeFile(resolve(output,readonly?'readonly-report.json':restart?'restart-report.json':'report.json'),JSON.stringify(report,null,2));for(const c of contexts)await c.close();await browser.close();await sql.end();}
