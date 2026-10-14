/* Local ownership verification: node docs/prototypes/tests/application-ownership-browser.cjs */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {createHash}=require('node:crypto');
const {chromium}=require('./browser-runtime.cjs');
const root=path.resolve(__dirname,'..'),output=path.join(root,'verification','application-ownership');
const key='metaontoos-application-center-v1',ontologyKey='metaontoos-ontology-workbench-v2';
const desktop={width:1536,height:1080},mobile={width:390,height:844};
const filter=process.env.APPLICATION_OWNERSHIP_FILTER?new RegExp(process.env.APPLICATION_OWNERSHIP_FILTER):null;
const sources=['application-center.html','index.html','assets/application-center.js','assets/application-resource-views.js','assets/application-state.js','assets/application-flow-reference.js','assets/ontology-state.js','assets/ontology-workbench.js','assets/ontology-forms.js','assets/ontology-inspection.js','assets/semantic-state.js','assets/module-catalog.js','assets/dsh-embed.js','assets/dsh-embed.css','assets/prototype.css','assets/application-center.css','assets/ontology-workbench.css'];
const report={label:'应用容器、流程/表单与共享本体引用浏览器验收',generatedAt:new Date().toISOString(),checks:[],consoleErrors:[],pageErrors:[],resourceErrors:[],requestFailures:[],externalRequests:[],limitations:['所有资源、身份、发布与执行均为本地模拟。','每项独立 context，不依赖其他用例；首版37项证据不覆盖本轮资源关系。','旧结构与共享本体初始状态使用隔离 fixture，随后通过实际页面操作与存储核对。']};
let server,browser,origin;
async function fingerprints(){return Object.fromEntries(await Promise.all(sources.map(async file=>[file,createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')])));}
async function start(){
  await fs.mkdir(output,{recursive:true});
  server=http.createServer(async(req,res)=>{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if(pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
    const file=path.resolve(root,'.'+(pathname==='/'?'/application-center.html':pathname));
    if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
    try{const bytes=await fs.readFile(file),types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8'};res.writeHead(200,{'content-type':types[path.extname(file)]||'text/plain; charset=utf-8','cache-control':'no-store'});res.end(bytes);}catch(_){res.writeHead(404);res.end('Not found');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({headless:true});
}
async function check(name,work,viewport=desktop){
  if(filter&&!filter.test(name))return;
  const context=await browser.newContext({viewport,locale:'zh-CN',timezoneId:'Asia/Shanghai'}),page=await context.newPage(),started=Date.now();page.setDefaultTimeout(5000);
  page.on('console',event=>{if(event.type()==='error')report.consoleErrors.push({check:name,message:event.text()});});
  page.on('pageerror',error=>report.pageErrors.push({check:name,message:error.message}));
  page.on('requestfailed',request=>report.requestFailures.push({check:name,url:request.url(),error:request.failure()?.errorText}));
  page.on('response',response=>{if(response.status()>=400)report.resourceErrors.push({check:name,status:response.status(),url:response.url()});});
  await page.route('**/*',route=>{const url=route.request().url();if(/^https?:/.test(url)&&new URL(url).origin!==origin){report.externalRequests.push({check:name,url});return route.abort();}return route.continue();});
  try{await page.goto(origin+'/application-center.html',{waitUntil:'networkidle'});await page.locator('#application-search').waitFor();await work(page);report.checks.push({name,status:'passed',durationMs:Date.now()-started});process.stdout.write('PASS '+name+'\n');}
  catch(error){report.checks.push({name,status:'failed',error:error.message,stack:error.stack,url:page.url(),durationMs:Date.now()-started});await page.screenshot({path:path.join(output,'failure-'+report.checks.length+'.png'),fullPage:true,animations:'disabled'}).catch(()=>{});process.stdout.write('FAIL '+name+': '+error.message+'\n');}
  finally{await context.close();}
}
const text=locator=>locator.textContent();
const action=(page,doName,scope='#main-content')=>page.locator(`${scope} [data-do="${doName}"]`);
const field=(page,name)=>page.locator(`#app-form [name="${name}"]`);
const stored=page=>page.evaluate(key=>window.ApplicationState.upgrade(JSON.parse(localStorage.getItem(key)||'null')||window.ApplicationState.createDemo()),key);
async function go(page,route){await page.locator(`#module-nav [data-route="${route}"]`).click();}
async function open(page,id='operations'){await page.locator(`[data-do="open-app"][data-id="${id}"]`).first().click();}
async function close(page){await action(page,'close','#app-dialog').first().click();await page.locator('#app-dialog').waitFor({state:'hidden'});}
async function submit(page){await page.locator('#app-form button[type="submit"]').click();await page.locator('#app-form').waitFor({state:'hidden'});}
async function noOverflow(page){const sizes=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth}));assert.ok(sizes.document<=sizes.width+1,JSON.stringify(sizes));}
async function createApp(page,id='ownership-a'){
  await go(page,'catalog');await action(page,'create-app').first().click();await field(page,'name').fill('资源归属测试 '+id);await field(page,'key').fill(id);await field(page,'purpose').fill('应用内流程与表单闭环');await submit(page);return id;
}
async function share(page){
  await go(page,'ontology');await action(page,'references').click();await page.locator('#app-form [name="ref"][value="object:partner"]').check();await page.locator('#app-form [name="ref"][value="action:maintain-partner"]').check();await submit(page);
}
async function publishResource(page,kind,id){await page.locator(`#main-content [data-do="${kind}-publish"][data-id="${id}"]`).click();await field(page,'scope').fill('应用内资源示例范围');await submit(page);}
async function createForm(page,appId,{publish=true,name='应用内伙伴表单',code='owned-form'}={}){
  await go(page,'forms');await action(page,'form-new').click();await field(page,'name').fill(name);await field(page,'key').fill(code);await field(page,'objectId').selectOption('partner');
  const properties=page.locator('#app-form [name="propertyId"]');assert.ok(await properties.count()>0);for(let i=0;i<await properties.count();i++)await properties.nth(i).check();await submit(page);
  const item=(await stored(page)).forms.filter(form=>form.appId===appId).at(-1);if(publish)await publishResource(page,'form',item.id);return item.id;
}
async function createFlow(page,appId,formId='',{publish=true,name='应用内伙伴流程',code='owned-flow'}={}){
  await go(page,'flows');await action(page,'flow-new').click();await field(page,'name').fill(name);await field(page,'key').fill(code);await field(page,'goal').fill('在应用内核对共享业务伙伴');await field(page,'formId').selectOption(formId);await page.locator('#app-form [name="objectRef"][value="partner"]').check();
  await field(page,'steps.1.name').fill('填写伙伴表单');await field(page,'steps.1.kind').selectOption(formId?'form':'action');await action(page,'flow-step-add','#app-dialog').click();await field(page,'steps.2.name').fill('业务结束');await field(page,'steps.2.kind').selectOption('end');await submit(page);
  const item=(await stored(page)).flows.filter(flow=>flow.appId===appId).at(-1);if(publish)await publishResource(page,'flow',item.id);return item.id;
}
async function resources(page,appId='ownership-a'){
  await createApp(page,appId);await share(page);const formId=await createForm(page,appId),flowId=await createFlow(page,appId,formId);return {appId,formId,flowId};
}
async function publishApp(page){
  await go(page,'designer');await action(page,'page-new').click();await field(page,'name').fill('资源使用工作台');await field(page,'type').selectOption('records');await submit(page);
  await go(page,'releases');await action(page,'release-form').click();await field(page,'scope').fill('资源闭环测试用户');await field(page,'confirmed').check();await submit(page);
}
const ontology=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'null')||window.OntologyState.createDemo(),ontologyKey);
async function reference(page,appId,flowId){
  await page.goto(origin+'/index.html',{waitUntil:'networkidle'});await page.locator('#module-nav [data-page="actions"]').click();await page.locator('#main-content [data-action="reference-application-flow"]').first().click();
  await page.locator('#reference-application').selectOption(appId);await page.locator('#reference-flow').selectOption(flowId);await page.locator('#reference-version').selectOption('1.0');await page.locator('#reference-object').selectOption('partner');await page.locator('#save-app-flow-reference').click();await page.locator('#drawer-backdrop').waitFor({state:'hidden'});
  const match=(await ontology(page)).working.flows.flatMap(flow=>flow.steps.filter(step=>step.kind==='application-flow'&&step.applicationId===appId&&step.flowId===flowId).map(step=>({compositionId:flow.id,step})));assert.equal(match.length,1);return match[0];
}
async function unlink(page,stepId){await page.locator(`[data-testid="ontology-app-flow-${stepId}"] [data-action="unlink-application-flow"]`).click();await page.locator('#confirm-dialog [data-choice="yes"]').click();}
async function publishOntology(page){
  await page.locator('#main-content [data-action="release"]').first().click();await page.locator('#drawer [data-action="check-model"]').click();await page.locator('#drawer [data-action="publish-model"]').click();await page.locator('#confirm-dialog [data-choice="yes"]').click();await page.locator('#drawer-backdrop').waitFor({state:'hidden'});
}
async function cases(){
  await check('catalog requires application selection before any owned resource navigation',async page=>{
    assert.match(await text(page.locator('h1')),/业务应用目录/);assert.equal(await page.locator('#module-nav [data-route]').count(),1);assert.equal(await action(page,'flow-new').count(),0);assert.equal(await action(page,'form-new').count(),0);
    const initial=await stored(page);await noOverflow(page);await page.screenshot({path:path.join(output,'desktop.png'),fullPage:true,animations:'disabled'});
    await page.goto(origin+'/application-center.html#missing-app/flows',{waitUntil:'networkidle'});assert.equal(await action(page,'flow-new').count(),0);const definitions=items=>items.map(item=>({id:item.id,appId:item.appId,draft:item.draft,versions:item.versions.map(version=>({version:version.version,snapshot:version.snapshot}))}));assert.deepEqual(definitions((await stored(page)).flows),definitions(initial.flows));assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
    await page.setViewportSize(mobile);await noOverflow(page);await page.screenshot({path:path.join(output,'mobile.png'),fullPage:true,animations:'disabled'});
  });
  await check('rendered application themes and real resource forms expose ownership context',async page=>{
    await open(page);assert.match(await text(page.locator('h1')),/应用概览/);assert.equal(await page.locator('#module-nav [data-route]').count(),13);assert.equal(await page.locator('#module-nav [data-route="api"]').count(),1);
    const dom={};
    for(const route of ['flows','forms','ontology']){
      await go(page,route);await noOverflow(page);dom[route]=await page.evaluate(()=>({heading:document.querySelector('h1').textContent,text:document.querySelector('#main-content').innerText,buttons:[...document.querySelectorAll('#main-content [data-do]')].map(node=>({do:node.dataset.do,id:node.dataset.id,text:node.textContent}))}));
      if(route==='flows')await action(page,'flow-edit').first().click();else if(route==='forms')await action(page,'form-edit').first().click();else await action(page,'references').click();
      dom[route].form=await page.evaluate(()=>({title:document.querySelector('#app-dialog-title').textContent,submit:document.querySelector('#app-form').dataset.submit,fields:[...document.querySelector('#app-form').elements].filter(node=>node.name).map(node=>({name:node.name,type:node.type,value:node.value,options:node.tagName==='SELECT'?[...node.options].map(o=>({value:o.value,text:o.textContent})):undefined}))}));await close(page);
      if(route!=='ontology'){await action(page,route==='flows'?'flow-publish':'form-publish').first().click();dom[route].publication=await page.evaluate(()=>({title:document.querySelector('#app-dialog-title').textContent,fields:[...document.querySelector('#app-form').elements].filter(node=>node.name).map(node=>({name:node.name,type:node.type,value:node.value}))}));await close(page);}
      await page.screenshot({path:path.join(output,route+'.png'),fullPage:true,animations:'disabled'});
    }
    await fs.writeFile(path.join(output,'rendered-dom.json'),JSON.stringify(dom,null,2)+'\n');
  });
  await check('new business application associates shared ontology without creating or copying resources',async page=>{
    const appId=await createApp(page);await share(page);const state=await stored(page),application=state.apps.find(app=>app.id===appId);assert.ok(application.draft.refs.some(ref=>ref.id==='partner'&&ref.kind==='object'));assert.equal(state.flows.filter(flow=>flow.appId===appId).length,0);assert.equal(state.forms.filter(form=>form.appId===appId).length,0);assert.equal(await page.locator('#module-nav [data-route]').count(),13);assert.equal(await page.locator('#module-nav [data-route="api"]').count(),1);
  });
  await check('owned form selects shared attributes and publishes independent version and app dependency',async page=>{
    const appId=await createApp(page);await share(page);const formId=await createForm(page,appId);const state=await stored(page),form=state.forms.find(item=>item.id===formId),application=state.apps.find(app=>app.id===appId);
    assert.notEqual(formId,appId);assert.equal(form.appId,appId);assert.equal(form.draft.objectRef.id,'partner');assert.ok(form.draft.fields.some(field=>field.propertyId==='partner-name'));assert.equal(form.versions.length,1);assert.deepEqual(application.draft.formRefs,[{formId,version:'1.0'}]);assert.match(await text(page.locator('#main-content')),new RegExp(formId));await page.screenshot({path:path.join(output,'owned-form.png'),fullPage:true,animations:'disabled'});
  });
  await check('owned flow associates form and shared object and preserves explicit step definitions on publication',async page=>{
    const {appId,formId,flowId}=await resources(page);const state=await stored(page),flow=state.flows.find(item=>item.id===flowId);assert.notEqual(flowId,appId);assert.equal(flow.appId,appId);assert.equal(flow.draft.formId,formId);assert.equal(flow.draft.objectRefs[0].id,'partner');assert.equal(flow.draft.steps.length,3);assert.equal(flow.draft.steps[1].formId,formId);assert.equal(flow.versions[0].snapshot.steps[2].kind,'end');assert.deepEqual(state.apps.find(app=>app.id===appId).draft.flowRefs,[{flowId,version:'1.0'}]);await page.screenshot({path:path.join(output,'owned-flow.png'),fullPage:true,animations:'disabled'});
  });
  await check('published application fixes owned resource ids and tasks start from that exact flow id and version',async page=>{
    const {appId,formId,flowId}=await resources(page);await publishApp(page);const state=await stored(page),application=state.apps.find(app=>app.id===appId),snapshot=application.releases.at(-1).snapshot;assert.deepEqual(snapshot.flowRefs,[{flowId,version:'1.0'}]);assert.deepEqual(snapshot.formRefs,[{formId,version:'1.0'}]);
    await go(page,'tasks');await action(page,'task-new').click();await field(page,'name').fill('自有流程启动任务');await field(page,'flowId').selectOption(flowId);await field(page,'input').fill('应用资源引用依据');await submit(page);const task=(await stored(page)).tasks.at(-1);assert.equal(task.appId,appId);assert.equal(task.flowId,flowId);assert.equal(task.flowVersion,'1.0');assert.equal(task.input,'应用资源引用依据');
  });
  await check('ontology chooses application flow by fixed id opens source and unlink only changes ontology relation',async page=>{
    const {appId,flowId}=await resources(page),before=await stored(page);const ref=await reference(page,appId,flowId);assert.equal(ref.step.flowVersion,'1.0');assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),before);
    await page.screenshot({path:path.join(output,'ontology-reference.png'),fullPage:true,animations:'disabled'});await page.locator(`[data-testid="ontology-app-flow-${ref.step.id}"] [data-testid="source-application-flow-link"]`).click();await page.waitForURL(url=>url.pathname.endsWith('/application-center.html'));await page.waitForLoadState('networkidle');assert.equal(new URL(page.url()).hash,'#'+appId+'/flows/'+flowId);assert.equal(await page.locator(`[data-owned-flow="${flowId}"]`).count(),1);
    await page.goto(origin+'/index.html',{waitUntil:'networkidle'});await page.locator('#module-nav [data-page="actions"]').click();await unlink(page,ref.step.id);assert.ok(!(await ontology(page)).working.flows.some(flow=>flow.steps.some(step=>step.kind==='application-flow'&&step.flowId===flowId)));assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),before);
  });
  await check('application resource lists and deep links isolate owners while rename and publication preserve ids',async page=>{
    const a=await resources(page);await page.locator(`[data-do="flow-edit"][data-id="${a.flowId}"]`).first().click();await field(page,'name').fill('改名后仍为同一流程');await submit(page);await publishResource(page,'flow',a.flowId);assert.equal((await stored(page)).flows.find(flow=>flow.id===a.flowId).versions.length,2);
    await go(page,'forms');await page.locator(`[data-do="form-edit"][data-id="${a.formId}"]`).click();await field(page,'name').fill('改名后仍为同一表单');await submit(page);await publishResource(page,'form',a.formId);assert.equal((await stored(page)).forms.find(form=>form.id===a.formId).versions.length,2);assert.equal((await stored(page)).forms.find(form=>form.id===a.formId).appId,a.appId);
    const b=await resources(page,'ownership-b');assert.notEqual(a.flowId,b.flowId);assert.notEqual(a.formId,b.formId);assert.equal(await page.locator(`[data-owned-flow="${a.flowId}"]`).count(),0);assert.equal(await page.locator(`[data-owned-flow="${b.flowId}"]`).count(),1);
    await go(page,'forms');assert.equal(await page.locator(`[data-owned-form="${a.formId}"]`).count(),0);assert.equal(await page.locator(`[data-owned-form="${b.formId}"]`).count(),1);
    await page.goto(origin+'/application-center.html#'+b.appId+'/flows/'+a.flowId,{waitUntil:'networkidle'});assert.equal(await page.locator(`[data-owned-flow="${a.flowId}"]`).count(),0);assert.match(await text(page.locator('#main-content')),/不可用|不属于/);assert.ok(!(await text(page.locator('#main-content'))).includes('改名后仍为同一流程'));
    await page.goto(origin+'/application-center.html#'+a.appId+'/flows/'+a.flowId,{waitUntil:'networkidle'});assert.match(await text(page.locator('#main-content')),/改名后仍为同一流程/);assert.equal((await stored(page)).flows.find(flow=>flow.id===a.flowId).appId,a.appId);
  });
  await check('application form and flow writes leave shared ontology definition fingerprints unchanged',async page=>{
    await page.evaluate(key=>localStorage.setItem(key,JSON.stringify(window.OntologyState.createDemo())),ontologyKey);const before=await page.evaluate(key=>localStorage.getItem(key),ontologyKey);await resources(page);await publishApp(page);const after=await page.evaluate(key=>localStorage.getItem(key),ontologyKey);assert.equal(after,before);report.sharedOntologyFingerprint=createHash('sha256').update(before).digest('hex');
  });
  await check('legacy upgrade preserves unpublished WIP published snapshots facts action receipts and startup version',async page=>{
    const legacy=JSON.parse(await fs.readFile(path.join(root,'verification','application','load-dom.json'),'utf8')).demo;delete legacy.forms;delete legacy.flows;for(const app of legacy.apps){delete app.draft.flowRefs;delete app.draft.formRefs;for(const release of app.releases){delete release.snapshot.flowRefs;delete release.snapshot.formRefs;}for(const ref of app.draft.refs||[]){if(ref.kind==='flow'){delete ref.flowId;delete ref.appId;}}}for(const task of legacy.tasks)delete task.flowId;
    legacy.apps[0].draft.name='尚未发布的历史 WIP';legacy.apps[0].draft.purpose='必须保留的历史业务草稿';legacy.actions.push({id:'historical-action',appId:'operations',recordId:legacy.records[0].id,kind:'update',origin:'人员',policy:'manual',params:{name:'旧操作参数'},target:'原维护位置',status:'成功',confirmed:true,applied:true,results:[{kind:'execution',outcome:'success'}],history:[{event:'历史实施',detail:'保留回执'}]});const facts=JSON.parse(JSON.stringify(legacy.records)),actions=JSON.parse(JSON.stringify(legacy.actions)),oldSnapshot=JSON.parse(JSON.stringify(legacy.apps[0].releases[0].snapshot)),version=legacy.tasks[0].flowVersion;
    await page.evaluate(({key,state})=>localStorage.setItem(key,JSON.stringify(state)),{key,state:legacy});await page.reload({waitUntil:'networkidle'});await open(page);assert.match(await text(page.locator('#main-content')),/尚未发布的历史 WIP/);await action(page,'edit-app').click();await field(page,'purpose').fill('必须保留的历史业务草稿');await submit(page);const state=await stored(page);assert.equal(state.apps[0].draft.name,'尚未发布的历史 WIP');assert.equal(state.apps[0].releases[0].snapshot.name,oldSnapshot.name);assert.deepEqual(state.records,facts);assert.deepEqual(state.actions,actions);assert.equal(state.tasks[0].flowVersion,version);assert.ok(state.tasks[0].flowId);await go(page,'flows');assert.match(await text(page.locator('#main-content')),new RegExp(state.tasks[0].flowId));
  });
  await check('resource editors keep adopted historical ontology properties after a newer model publication',async page=>{
    await page.evaluate(key=>{const onto=window.OntologyState.createDemo(),release=window.OntologyState.clone(onto.releases.at(-1));release.version='2.0';const object=release.snapshot.objects.find(object=>object.id==='partner');object.name='v2 新业务伙伴';object.properties=[{id:'partner-v2-only',name:'只在 v2 的属性',type:'string',required:false}];onto.releases.push(release);onto.working=window.OntologyState.clone(release.snapshot);localStorage.setItem(key,JSON.stringify(onto));},ontologyKey);
    await open(page);await go(page,'forms');await action(page,'form-edit').first().click();assert.equal(await page.locator('#app-form [name="propertyId"][value="partner-name"]').count(),1);assert.equal(await page.locator('#app-form [name="propertyId"][value="partner-v2-only"]').count(),0);assert.equal(await field(page,'objectId').locator('option:checked').textContent(),'业务伙伴 · v1.0');await close(page);
    await go(page,'flows');await action(page,'flow-new').click();assert.match(await text(page.locator('#app-form')),/业务伙伴 · v1.0/);assert.ok(!(await text(page.locator('#app-form'))).includes('v2 新业务伙伴'));
  });
  await check('dsh unsaved resource buffer restores added step structure ids and typed input across refresh',async page=>{
    await page.goto(origin+'/application-center.html?embed=dsh&center=APP&page=APP-05',{waitUntil:'networkidle'});await action(page,'flow-new').click();await field(page,'name').fill('嵌入步骤缓冲');await field(page,'key').fill('buffer-flow');await field(page,'formId').selectOption('FORM-000001');await page.locator('#app-form [name="objectRef"][value="partner"]').check();await action(page,'flow-step-add','#app-dialog').click();await field(page,'steps.2.name').fill('刷新后保留的新步骤');const ids=await page.locator('#app-form [data-flow-step]').evaluateAll(nodes=>nodes.map(node=>node.dataset.stepId)),buffer=await page.evaluate(()=>window.DshEmbed.readBuffer('APP'));assert.equal(buffer.resourceDraft.steps.length,3);
    const accept=dialog=>dialog.accept();page.on('dialog',accept);try{await page.reload({waitUntil:'networkidle'});}finally{page.off('dialog',accept);}await page.locator('#app-form').waitFor();assert.equal(await field(page,'name').inputValue(),'嵌入步骤缓冲');assert.equal(await field(page,'steps.2.name').inputValue(),'刷新后保留的新步骤');assert.deepEqual(await page.locator('#app-form [data-flow-step]').evaluateAll(nodes=>nodes.map(node=>node.dataset.stepId)),ids);assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);page.once('dialog',dialog=>dialog.accept());await close(page);
  });
  await check('published ontology reference still blocks source flow deletion after draft unlink',async page=>{
    const {appId,flowId}=await resources(page),ref=await reference(page,appId,flowId);await publishOntology(page);await page.locator('#module-nav [data-page="actions"]').click();await unlink(page,ref.step.id);const model=await ontology(page);assert.ok(!model.working.flows.some(flow=>flow.steps.some(step=>step.kind==='application-flow'&&step.flowId===flowId)));assert.ok(model.releases.at(-1).snapshot.flows.some(flow=>flow.steps.some(step=>step.kind==='application-flow'&&step.flowId===flowId)));
    await page.goto(origin+'/application-center.html#'+appId+'/flows/'+flowId,{waitUntil:'networkidle'});page.once('dialog',dialog=>dialog.accept());await page.locator(`[data-do="flow-delete"][data-id="${flowId}"]`).click();assert.match(await text(page.locator('#toast')),/本体|外部/);assert.notEqual((await stored(page)).flows.find(flow=>flow.id===flowId).deleted,true);
  });
}
async function main(){await start();report.sourceBefore=await fingerprints();await cases();report.sourceAfter=await fingerprints();report.sourceChanged=JSON.stringify(report.sourceBefore)!==JSON.stringify(report.sourceAfter);report.passed=report.checks.filter(c=>c.status==='passed').length;report.failed=report.checks.filter(c=>c.status==='failed').length;report.ok=report.checks.length>0&&!report.failed&&!report.consoleErrors.length&&!report.pageErrors.length&&!report.resourceErrors.length&&!report.requestFailures.length&&!report.externalRequests.length&&!report.sourceChanged;}
main().catch(error=>{report.ok=false;report.fatalError=error.message;process.stdout.write('FATAL '+error.message+'\n');}).finally(async()=>{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');process.stdout.write(JSON.stringify({ok:report.ok,passed:report.passed,failed:report.failed,consoleErrors:report.consoleErrors.length,pageErrors:report.pageErrors.length,resourceErrors:report.resourceErrors.length,requestFailures:report.requestFailures.length,externalRequests:report.externalRequests.length,sourceChanged:report.sourceChanged})+'\n');process.exitCode=report.ok?0:1;});
