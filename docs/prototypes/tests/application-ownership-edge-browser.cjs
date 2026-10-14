/* Independent UI boundary checks. node docs/prototypes/tests/application-ownership-edge-browser.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
const {chromium} = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'verification/application-ownership/edge');
const appKey = 'metaontoos-application-center-v1', ontologyKey = 'metaontoos-ontology-workbench-v2';
const assets = ['application-center.html','index.html','assets/application-center.js','assets/application-resource-views.js','assets/application-state.js','assets/application-flow-reference.js','assets/ontology-state.js','assets/ontology-workbench.js','assets/ontology-forms.js','assets/ontology-inspection.js','assets/semantic-state.js','assets/module-catalog.js','assets/dsh-embed.js','assets/dsh-embed.css','assets/prototype.css','assets/application-center.css','assets/ontology-workbench.css'];
const report = {label: '应用资源归属与历史边界独立浏览器验收',generatedAt: new Date().toISOString(),checks: [],consoleErrors: [],pageErrors: [],resourceErrors: [],requestFailures: [],externalRequests: [],limitations: ['每项使用独立浏览器 context；历史版本及边界资源仅通过隔离 fixture 设置，最终操作通过真实 DOM 与 UI 完成。','全部行为是本地模拟；不证明后端、正式策略或表单执行引擎。','步骤 ID 由 UI 创建，验收其刷新稳定性；资源名称、编码与步骤名称通过可见表单自定义。']};
let server, browser, origin;
const hashes = async () => Object.fromEntries(await Promise.all(assets.map(async file => [file,createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')])));
async function start() {
  await fs.mkdir(output,{recursive:true});
  server = http.createServer(async (req,res) => {
    const pathname = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if (pathname === '/favicon.ico') {res.writeHead(204);res.end();return;}
    const file = path.resolve(root,'.'+(pathname==='/'?'/application-center.html':pathname));
    if (!file.startsWith(root+path.sep)) {res.writeHead(403);res.end();return;}
    try {const bytes=await fs.readFile(file),types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};res.writeHead(200,{'content-type':types[path.extname(file)]||'text/plain; charset=utf-8','cache-control':'no-store'});res.end(bytes);} catch (_) {res.writeHead(404);res.end('Not found');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true});
}
function monitor(page,name) {
  page.setDefaultTimeout(6000);
  page.on('console',event=>{if(event.type()==='error')report.consoleErrors.push({check:name,message:event.text()});});
  page.on('pageerror',error=>report.pageErrors.push({check:name,message:error.message}));
  page.on('requestfailed',request=>report.requestFailures.push({check:name,url:request.url(),error:request.failure()?.errorText}));
  page.on('response',response=>{if(response.status()>=400)report.resourceErrors.push({check:name,status:response.status(),url:response.url()});});
}
async function check(name,work) {
  const context=await browser.newContext({viewport:{width:1536,height:1080},locale:'zh-CN',timezoneId:'Asia/Shanghai'}),started=Date.now(),evidence={};
  context.on('page',page=>monitor(page,name));
  await context.route('**/*',route=>{const url=route.request().url();if(/^https?:/.test(url)&&new URL(url).origin!==origin){report.externalRequests.push({check:name,url});return route.abort();}return route.continue();});
  const page=await context.newPage();page.on('dialog',dialog=>dialog.accept());
  try {
    await page.goto(origin+'/application-center.html',{waitUntil:'networkidle'});
    await page.locator('#application-search').waitFor();
    evidence.initialDom=await dom(page);await work(page,context,evidence);
    report.checks.push({name,status:'passed',durationMs:Date.now()-started,evidence});process.stdout.write('PASS '+name+'\n');
  } catch(error) {
    report.checks.push({name,status:'failed',error:error.message,stack:error.stack,url:page.url(),durationMs:Date.now()-started,evidence});
    await page.screenshot({path:path.join(output,'failure-'+report.checks.length+'.png'),fullPage:true}).catch(()=>{});process.stdout.write('FAIL '+name+': '+error.message+'\n');
  } finally {await context.close();}
}
const action = (page,value,scope='#main-content') => page.locator(`${scope} [data-do="${value}"]`);
const field = (page,name) => page.locator(`#app-form [name="${name}"]`);
const store = page => page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'null')||window.ApplicationState.createDemo(),appKey);
const dom = page => page.evaluate(()=>({url:location.href,heading:document.querySelector('h1')?.textContent,text:document.querySelector('#main-content')?.innerText,dialog:document.querySelector('#app-dialog')?.open?document.querySelector('#app-dialog-body').innerText:null,controls:[...document.querySelectorAll('button,input,select,textarea,a[href]')].map(element=>({tag:element.tagName,id:element.id,name:element.name,action:element.dataset.do||element.dataset.action,value:element.value,text:element.textContent}))}));
async function go(page,route) {await page.locator(`#module-nav [data-route="${route}"]`).click();}
async function open(page,id='operations') {await page.locator(`[data-do="open-app"][data-id="${id}"]`).first().click();}
async function close(page) {await page.locator('#app-dialog [data-do="close"]').first().click();await page.locator('#app-dialog').waitFor({state:'hidden'});}
async function submit(page) {await page.locator('#app-form button[type="submit"]').click();await page.locator('#app-form').waitFor({state:'hidden'});}
const embedUrl = (id='operations',flow='') => origin+'/application-center.html?embed=dsh&center=APP&page=APP-05#'+encodeURIComponent(id)+'/flows'+(flow?'/'+encodeURIComponent(flow):'');

async function cases() {
  await check('historical shared object properties survive real form and flow edits',async(page,context,evidence)=>{
    evidence.fixture=await page.evaluate(({appKey,ontologyKey})=>{
      const O=window.OntologyState,A=window.ApplicationState,ontology=O.createDemo(),state=A.createDemo(),first=ontology.releases[0],property=first.snapshot.objects.find(o=>o.id==='partner').properties[0];
      const second=A.clone(first);second.version='2.0';second.snapshot.objects.find(o=>o.id==='partner').properties[0].name='新版名称';ontology.releases.push(second);
      const oldField={propertyId:property.id,name:property.name,type:property.type,required:!!property.required};state.forms[0].draft.fields=[oldField];state.forms[0].versions[0].snapshot.fields=[A.clone(oldField)];
      localStorage.setItem(appKey,JSON.stringify(state));localStorage.setItem(ontologyKey,JSON.stringify(ontology));return {oldField,oldObject:state.forms[0].draft.objectRef,flowRefs:A.clone(state.flows[0].draft.objectRefs)};
    },{appKey,ontologyKey});
    await page.reload({waitUntil:'networkidle'});await open(page);await go(page,'forms');
    await action(page,'form-edit').first().click();evidence.formDom=await dom(page);
    const old=evidence.fixture.oldField;
    assert.ok(await field(page,'propertyId').count()>=1);
    await page.locator(`#app-form input[name="propertyId"][value="${old.propertyId}"]`).waitFor();
    assert.equal(await page.locator(`#app-form input[name="propertyId"][value="${old.propertyId}"]`).isChecked(),true);
    await field(page,'name').fill('历史对象表单改名');await submit(page);
    let saved=await store(page);assert.deepEqual(saved.forms[0].draft.fields,[old]);assert.deepEqual(saved.forms[0].draft.objectRef,{id:evidence.fixture.oldObject.id,name:evidence.fixture.oldObject.name,version:'1.0',status:'published'});
    await go(page,'flows');await action(page,'flow-edit').first().click();evidence.flowDom=await dom(page);
    assert.equal(await page.locator('#app-form input[name="objectRef"][value="partner"]').isChecked(),true);
    await field(page,'name').fill('历史对象流程改名');await submit(page);saved=await store(page);
    assert.deepEqual(saved.flows[0].draft.objectRefs,evidence.fixture.flowRefs);assert.equal(saved.flows[0].id,'FLOW-000001');
    evidence.saved={form:saved.forms[0].draft,flow:saved.flows[0].draft};
    await page.screenshot({path:path.join(output,'historical-resources.png'),fullPage:true,animations:'disabled'});
  });

  await check('embedded new and edited flow buffers restore step structure identity and dirty input without saving',async(page,context,evidence)=>{
    await page.evaluate(key=>localStorage.setItem(key,JSON.stringify(window.ApplicationState.createDemo())),appKey);
    await page.goto(embedUrl(),{waitUntil:'networkidle'});evidence.embeddedDom=await dom(page);
    const original=await store(page);evidence.modes=[];
    for(const mode of ['new','edit']) {
      await action(page,mode==='new'?'flow-new':'flow-edit').first().click();
      evidence.modes.push({mode,before:await dom(page)});
      await field(page,'name').fill('未保存'+mode+'流程');await field(page,'key').fill('unsaved-'+mode);
      await action(page,'flow-step-add','#app-dialog').click();
      const rows=page.locator('#app-form [data-flow-step]'),index=(await rows.count())-1;
      await field(page,`steps.${index}.name`).fill('独立来源复核 '+mode);
      await field(page,`steps.${index}.kind`).selectOption('action');await field(page,`steps.${index}.condition`).fill('保留未保存输入 '+mode);
      const expected=await rows.evaluateAll(nodes=>nodes.map(node=>({id:node.dataset.stepId,index:node.dataset.flowStep}))),count=expected.length;
      const buffer=await page.evaluate(()=>window.DshEmbed.readBuffer('APP'));assert.ok(buffer.resourceDraft);assert.equal(buffer.resourceDraft.steps.length,count);
      await page.reload({waitUntil:'networkidle'});await page.locator('#app-form').waitFor();
      assert.equal(await field(page,'name').inputValue(),'未保存'+mode+'流程');assert.equal(await field(page,'key').inputValue(),'unsaved-'+mode);
      assert.equal(await field(page,`steps.${index}.name`).inputValue(),'独立来源复核 '+mode);
      assert.equal(await field(page,`steps.${index}.condition`).inputValue(),'保留未保存输入 '+mode);
      assert.deepEqual(await page.locator('#app-form [data-flow-step]').evaluateAll(nodes=>nodes.map(node=>({id:node.dataset.stepId,index:node.dataset.flowStep}))),expected);
      assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
      const state=await store(page);assert.deepEqual(state.flows,original.flows,'Buffer restoration must not save the resource');
      evidence.modes.at(-1).restored=await dom(page);evidence.modes.at(-1).steps=expected;
      if(mode==='edit')await page.screenshot({path:path.join(output,'restored-flow-buffer.png'),fullPage:true,animations:'disabled'});
      await close(page);
    }
  });

  await check('published ontology reference blocks source flow deletion after draft unlink',async(page,context,evidence)=>{
    evidence.fixture=await page.evaluate(({appKey,ontologyKey})=>{
      const M=window.ApplicationState,state=M.createDemo(),app=M.createApp(state,{name:'边界来源应用',key:'edge-source',audience:'业务人员',purpose:'验证已发布引用保留'}),shared=M.clone(state.apps[0].draft.refs.filter(ref=>ref.kind!=='flow'));
      M.saveDraft(state,app.id,{...M.clone(app.draft),refs:shared});
      const flow=M.saveFlow(state,app.id,{name:'边界来源核对流程',key:'source-review',description:'独立来源资源',goal:'资料核对',objectRefs:[shared.find(ref=>ref.kind==='object')],formId:'',steps:[{id:'start',name:'开始核对',kind:'start',formId:'',actionId:'',condition:''},{id:'end',name:'结束核对',kind:'end',formId:'',actionId:'',condition:''}]});
      const published=M.publishFlow(state,app.id,flow.id,'来源引用范围');if(!published.ok)throw Error(published.errors.join(' '));
      localStorage.setItem(appKey,JSON.stringify(state));localStorage.setItem(ontologyKey,JSON.stringify(window.OntologyState.createDemo()));return {appId:app.id,flowId:flow.id,version:published.version};
    },{appKey,ontologyKey});
    await page.reload({waitUntil:'networkidle'});
    const ontology=await context.newPage();ontology.on('dialog',dialog=>dialog.accept());
    await ontology.goto(origin+'/index.html',{waitUntil:'networkidle'});evidence.ontologyInitial=await dom(ontology);
    await ontology.locator('.object-tabs [data-tab="actions"]').click();
    await ontology.locator('[data-action="reference-application-flow"]').first().click();
    await ontology.locator('#reference-application').selectOption(evidence.fixture.appId);
    await ontology.locator('#reference-flow').selectOption(evidence.fixture.flowId);
    await ontology.locator('#reference-version').selectOption('1.0');
    await ontology.locator('#reference-object').selectOption('partner');await ontology.locator('#reference-composition').selectOption('');
    evidence.referenceDom=await dom(ontology);await ontology.locator('#save-app-flow-reference').click();
    await ontology.locator('[data-action="release"]').first().click();await ontology.locator('[data-action="check-model"]').click();
    assert.equal(await ontology.locator('[data-action="publish-model"]').isEnabled(),true,'Default whole model must pass publication review');
    await ontology.locator('[data-action="publish-model"]').click();await ontology.locator('#confirm-dialog [data-choice="yes"]').click();
    const published=await ontology.evaluate(key=>JSON.parse(localStorage.getItem(key)),ontologyKey);
    assert.ok(published.releases.at(-1).snapshot.flows.some(flow=>flow.steps.some(step=>step.flowId===evidence.fixture.flowId)));
    await ontology.locator('#module-nav [data-page="actions"]').click();
    evidence.publishedDom=await dom(ontology);
    await ontology.locator('[data-action="unlink-application-flow"]').first().click();await ontology.locator('#confirm-dialog [data-choice="yes"]').click();
    const after=await ontology.evaluate(key=>JSON.parse(localStorage.getItem(key)),ontologyKey);
    assert.ok(!after.working.flows.some(flow=>flow.steps.some(step=>step.flowId===evidence.fixture.flowId)));
    assert.ok(after.releases.at(-1).snapshot.flows.some(flow=>flow.steps.some(step=>step.flowId===evidence.fixture.flowId)));
    await page.goto(origin+'/application-center.html#'+evidence.fixture.appId+'/flows/'+evidence.fixture.flowId,{waitUntil:'networkidle'});evidence.sourceDom=await dom(page);
    await action(page,'flow-delete').first().click();await page.locator('#toast').waitFor();
    assert.match(await page.locator('#toast').textContent(),/本体|外部|引用/);
    const saved=await store(page),source=saved.flows.find(flow=>flow.id===evidence.fixture.flowId);
    assert.equal(!!source.deleted,false);assert.equal(source.versions.length,1);assert.equal(saved.apps.find(app=>app.id===evidence.fixture.appId).releases.length,0);
    evidence.afterDelete={source,toast:await page.locator('#toast').textContent(),ontologyReleases:after.releases.length};
  });

  await check('application resource isolation and embedded deep links preserve owner and resource across refresh',async(page,context,evidence)=>{
    evidence.fixture=await page.evaluate(key=>{
      const M=window.ApplicationState,state=M.createDemo(),second=M.clone(state.apps[0]),flow=M.clone(state.flows[0]),form=M.clone(state.forms[0]);
      second.id=second.key='edge-b';second.name=second.draft.name='边界应用 B';flow.id='FLOW-000002';form.id='FORM-000002';flow.appId=form.appId=second.id;
      flow.name=flow.draft.name='仅属于 B 的流程';form.name=form.draft.name='仅属于 B 的表单';
      for(const draft of [flow.draft,...flow.versions.map(version=>version.snapshot)]){draft.formId=form.id;for(const step of draft.steps)if(step.formId)step.formId=form.id;}
      for(const draft of [second.draft,...second.releases.map(release=>release.snapshot)]){draft.flowRefs=[{flowId:flow.id,version:'1.0'}];draft.formRefs=[{formId:form.id,version:'1.0'}];draft.refs=draft.refs.map(ref=>ref.kind==='flow'?{...ref,id:flow.id,flowId:flow.id,appId:second.id}:ref);}
      state.apps.push(second);state.flows.push(flow);state.forms.push(form);localStorage.setItem(key,JSON.stringify(state));return {appId:second.id,flowId:flow.id,formId:form.id};
    },appKey);
    await page.goto(embedUrl(evidence.fixture.appId,evidence.fixture.flowId),{waitUntil:'networkidle'});evidence.deepDom=await dom(page);
    assert.deepEqual(await page.locator('[data-owned-flow]').evaluateAll(nodes=>nodes.map(node=>node.dataset.ownedFlow)),[evidence.fixture.flowId]);
    assert.match(await page.locator('#main-content').innerText(),/仅属于 B 的流程/);
    await page.reload({waitUntil:'networkidle'});
    assert.deepEqual(await page.locator('[data-owned-flow]').evaluateAll(nodes=>nodes.map(node=>node.dataset.ownedFlow)),[evidence.fixture.flowId]);
    assert.equal((await page.evaluate(()=>window.DshEmbed.readBuffer('APP_CONTEXT'))).appId,evidence.fixture.appId);
    await go(page,'forms');assert.deepEqual(await page.locator('[data-owned-form]').evaluateAll(nodes=>nodes.map(node=>node.dataset.ownedForm)),[evidence.fixture.formId]);
    await page.goto(embedUrl('operations',evidence.fixture.flowId),{waitUntil:'networkidle'});evidence.wrongScopeDom=await dom(page);
    assert.equal(await page.locator(`[data-owned-flow="${evidence.fixture.flowId}"]`).count(),0);
    assert.doesNotMatch(await page.locator('#main-content').innerText(),/仅属于 B 的流程/);
    await page.reload({waitUntil:'networkidle'});assert.doesNotMatch(await page.locator('#main-content').innerText(),/仅属于 B 的流程/);
    assert.deepEqual(await page.locator('[data-owned-flow]').evaluateAll(nodes=>nodes.map(node=>node.dataset.ownedFlow)),['FLOW-000001']);
  });
}
async function main(){await start();report.sourceBefore=await hashes();await cases();report.sourceAfter=await hashes();report.sourceChanged=JSON.stringify(report.sourceBefore)!==JSON.stringify(report.sourceAfter);report.passed=report.checks.filter(check=>check.status==='passed').length;report.failed=report.checks.filter(check=>check.status==='failed').length;report.ok=report.checks.length===4&&!report.failed&&!report.pageErrors.length&&!report.consoleErrors.length&&!report.resourceErrors.length&&!report.requestFailures.length&&!report.externalRequests.length&&!report.sourceChanged;}
main().catch(error=>{report.ok=false;report.fatalError=error.stack;}).finally(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');process.stdout.write(JSON.stringify({ok:report.ok,passed:report.passed,failed:report.failed,pageErrors:report.pageErrors.length,consoleErrors:report.consoleErrors.length,resourceErrors:report.resourceErrors.length,requestFailures:report.requestFailures.length,externalRequests:report.externalRequests.length,sourceChanged:report.sourceChanged})+'\n');process.exitCode=report.ok?0:1;});
