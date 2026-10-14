(() => {
  'use strict';
  const M = window.ApplicationState;
  const R = window.ApplicationResourceViews;
  const API = window.ApplicationApi;
  const ApiViews = window.ApplicationApiViews;
  const embed = window.DshEmbed;
  const embedded = embed?.enabled;
  let routeError = embedded ? embed.route.error || (embed.route.center !== 'APP' ? '此页面属于应用中心，请选择应用中心入口。' : '') : '';
  const key = 'metaontoos-application-center-v1';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let state = M.createDemo();
  try { const saved = JSON.parse(localStorage.getItem(key) || 'null'); if (saved?.schemaVersion === 1 && Array.isArray(saved.apps)) state = saved; } catch (_) { /* A local sample remains available. */ }
  M.upgrade(state);
  let durableState=M.clone(state);
  let persistenceError='';
  const routes = { overview:'应用概览', flows:'流程设计', forms:'表单管理', ontology:'本体关联', designer:'页面设计', records:'业务工作台', analysis:'分析与决策', tasks:'流程任务', actions:'动作与确认', api:'对外 API', releases:'版本与发布', collaboration:'协作记录' };
  const savedContext=embedded?embed.readBuffer('APP_CONTEXT'):null;
  const ui = { route:'catalog', appId:embedded?(state.apps.some(a=>a.id===savedContext?.appId)?savedContext.appId:state.apps[0]?.id):null, pageId:'overview', role:'editor', scenario:'normal', available:true, search:'', review:false, modal:null, dirty:false, analysis:state.analysis||null, moduleId:embedded?embed.route.page:'', flowId:savedContext?.flowId||'', formId:savedContext?.formId||'', resourceDraft:null };
  let formTrigger=null;
  ui.apiOperation='app.read';ui.apiInputs={};ui.apiResult=null;
  let restoringResourceDraft=null;
  let staleForm=false;
  const conflictMessage='其他工作台已更新应用草稿。当前输入已保留，请复制需要的修改，放弃本次编辑并重新打开最新应用后再保存。';
  function showConflict(){staleForm=true;const error=$('form-error');if(error){ui.dirty=true;error.hidden=false;error.textContent=conflictMessage;}captureFormBuffer();toast(conflictMessage);}
  const storeGuard=embedded?embed.createStorageGuard(key,{isDirty:()=>ui.dirty||!!$('app-form'),apply:value=>{if(value?.schemaVersion!==1||!Array.isArray(value.apps))return false;state=M.upgrade(value);durableState=M.clone(state);ui.analysis=state.analysis||null;return true;},onUpdate:()=>render(),onConflict:showConflict}):null;
  const formOpeners=new Set(['create-app','edit-app','references','page-new','page-edit','exception-note','new-action','record-new','analyze','task-new','migration','release-form','feedback-new','analysis-action','analysis-task','task-action','flow-new','flow-edit','flow-publish','form-new','form-edit','form-publish','api-config']);
  function captureFormBuffer(){
    if(!embedded)return;const form=$('app-form');
    if(!ui.dirty||!form||!formTrigger){embed.writeBuffer('APP',null);return;}
    embed.writeBuffer('APP',{version:1,route:ui.route,appId:ui.appId,pageId:ui.pageId,trigger:formTrigger,resourceDraft:ui.resourceDraft?M.clone(ui.resourceDraft):null,storageBaseline:storeGuard.snapshot(),fields:[...form.elements].filter(control=>control.name).map(control=>({name:control.name,type:control.type,value:control.value,checked:control.checked}))});
  }
  function restoreFormBuffer(){
    if(!embedded||routeError)return;const buffer=embed.readBuffer('APP');
    const newApplication=buffer?.route==='catalog'&&buffer.appId===null&&buffer.trigger?.do==='create-app';
    if(buffer?.version!==1||(!newApplication&&(!Object.hasOwn(routes,buffer.route)||!state.apps.some(item=>item.id===buffer.appId)))||!formOpeners.has(buffer.trigger?.do)||!Array.isArray(buffer.fields))return;
    ui.route=buffer.route;ui.appId=buffer.appId;ui.pageId=buffer.pageId;render();
    restoringResourceDraft=buffer.resourceDraft||null;
    const trigger=document.createElement('button');for(const [name,value]of Object.entries(buffer.trigger))if(typeof value==='string')trigger.dataset[name]=value;trigger.hidden=true;document.body.append(trigger);trigger.click();trigger.remove();restoringResourceDraft=null;
    const form=$('app-form');if(!form)return;
    const controls=[...form.elements].filter(control=>control.name);
    for(const [index,value]of buffer.fields.entries()){const control=controls[index];if(control?.name===value.name&&control.type===value.type){control.value=String(value.value??'');if(['checkbox','radio'].includes(control.type))control.checked=Boolean(value.checked);}}
    formTrigger=buffer.trigger;ui.dirty=true;staleForm=buffer.storageBaseline!==storeGuard.snapshot();if(staleForm)showConflict();else toast('已恢复未保存的表单；尚未写入应用草稿。');
  }
  const app = () => state.apps.find(a => a.id === ui.appId);
  const edit = () => ui.role === 'editor';
  const attrs = () => edit() ? '' : 'disabled title="当前模拟身份只有查看权限"';
  const btn = (label, action, extra = '', style = '') => `<button type="button" class="button ${style}" data-do="${action}" ${extra}>${label}</button>`;
  const tag = (text, style = 'neutral') => `<span class="badge ${style}">${esc(text)}</span>`;
  const statusTag = status => tag(status, ['published','成功','已完成','可执行'].includes(status) ? 'published' : ['失败','结果不明','部分成功'].includes(status) ? 'warning' : 'draft');
  const field = (label, name, value = '', type = 'text', extra = '') => `<label class="field"><span class="field-label">${label}</span><input class="input" name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  const select = (label, name, options, value) => `<label class="field"><span class="field-label">${label}</span><select class="select" name="${name}">${options.map(([id,text]) => `<option value="${esc(id)}" ${value===id?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
  const area = (label,name,value='') => `<label class="field"><span class="field-label">${label}</span><textarea class="textarea" name="${name}" rows="3">${esc(value)}</textarea></label>`;
  const notice = (text, style = '') => `<div class="app-notice ${style}">${text}</div>`;
  const empty = (title, description) => `<div class="app-empty"><h3>${esc(title)}</h3><p>${esc(description)}</p></div>`;
  const time = value => value ? new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '本轮模拟';
  const title = (name, description, actions='') => `<div class="breadcrumb">应用中心${ui.route==='catalog'?'':' / '+esc(app()?.draft.name||app()?.name)}</div><div class="app-page-header"><div><span class="app-eyebrow">${ui.route==='catalog'?'APPLICATION CENTER':'APPLICATION WORKSPACE'}</span><h1>${esc(name)}</h1><p>${description}</p></div><div class="heading-actions">${actions}</div></div>`;
  const stat = (name,value,note) => `<div class="app-stat"><span>${name}</span><strong>${value}</strong><small>${note}</small></div>`;
  const panel = (name,body,action='') => `<section class="app-panel"><div class="app-panel-title"><h2>${name}</h2>${action}</div>${body}</section>`;
  const activeRelease = a => a?.releases.find(r=>r.version===a.activeVersion) || null;
  const currentRecords = () => ui.scenario==='empty' ? [] : state.records;
  let toastTimer;
  function toast(text) { clearTimeout(toastTimer); $('toast').textContent = text; $('toast').hidden = false; toastTimer = setTimeout(()=>$('toast').hidden=true,5500); }
  function persist(text='示例已保存在当前浏览器。') {
    persistenceError='';
    try {
      if(storeGuard){if(!storeGuard.write(state)){persistenceError=conflictMessage;captureFormBuffer();return false;}}
      else localStorage.setItem(key,JSON.stringify(state));
      durableState=M.clone(state);if(text)toast(text);return true;
    } catch (_) {
      state=M.clone(durableState);ui.analysis=state.analysis||null;
      persistenceError='当前浏览器保存失败，尚未写入修改。表单输入已保留，请恢复存储后再保存。';
      const error=$('form-error');if(error){ui.dirty=true;error.hidden=false;error.textContent=persistenceError;captureFormBuffer();}
      toast(persistenceError);return false;
    }
  }
  function result(value, text) {
    if(value?.ok===false){
      const saved=JSON.stringify(state)===JSON.stringify(durableState)||persist('');
      const message=[...value.errors,...(saved?[]:[persistenceError])].join(' '),error=$('form-error');
      if(error){error.hidden=false;error.textContent=message;captureFormBuffer();}else toast(message);return false;
    }
    if(!persist(text))return false;
    ui.dirty=false;return true;
  }
  function route(name, id=ui.appId) { if(id!==ui.appId){ui.flowId='';ui.formId='';ui.resourceDraft=null;ui.apiInputs={};ui.apiResult=null;ui.apiOperation='app.read';}routeError='';ui.route=name;ui.appId=name==='catalog'?null:id;ui.search='';ui.moduleId=embedded?Object.entries(embed.appRoutes).find(([,route])=>route===name)?.[0]||'APP-01':'';if(!embedded)location.hash=name==='catalog'?'catalog':encodeURIComponent(id)+'/'+name+(name==='flows'&&ui.flowId?'/'+encodeURIComponent(ui.flowId):name==='forms'&&ui.formId?'/'+encodeURIComponent(ui.formId):'');render(); }
  function readHash() { const [id,name,resource]=location.hash.slice(1).split('/');if(id==='catalog'||!id){ui.route='catalog';ui.appId=null;return;}if(state.apps.some(a=>a.id===decodeURIComponent(id))&&routes[name]){if(ui.appId!==decodeURIComponent(id)){ui.apiInputs={};ui.apiResult=null;ui.apiOperation='app.read';}ui.appId=decodeURIComponent(id);ui.route=name;if(name==='flows')ui.flowId=decodeURIComponent(resource||'');if(name==='forms')ui.formId=decodeURIComponent(resource||'');} }
  function publishedDefinitions(allVersions=false) {
    let ontology=window.OntologyState.createDemo();
    try { const saved=JSON.parse(localStorage.getItem('metaontoos-ontology-workbench-v2')||'null'); if(saved?.schemaVersion===2)ontology=saved; } catch(_) {}
    const releases=allVersions?ontology.releases:[ontology.releases.at(-1)].filter(Boolean);if(!releases.length)return [];
    const definitions=[];
    for(const release of releases){
    for(const [kind,collection] of [['object','objects'],['relation','relations'],['action','actions']]) for(const item of release.snapshot[collection]||[]) definitions.push({id:item.id,kind,name:item.name,version:release.version,status:'published',scope:release.scope,properties:item.properties||[]});
    definitions.push({id:'active-count',kind:'metric',name:'有效业务对象数',version:release.version,status:'published',scope:release.scope});
    }
    return definitions;
  }
  function nav() {
    $('center-nav').innerHTML=['ONTO','DATA','AI','APP','SHARED'].map(id=>{const c=window.ModuleCatalog.find(c=>c.id===id);const destination=id==='AI'?(embedded?embed.urlFor('ai-center.html','AI','AI-05').href:'ai-center.html'):id==='APP'?'application-center.html':id==='SHARED'?'shared-center.html':'index.html#'+id;return `<a class="center-button ${id==='APP'?'active':''}" href="${destination}" ${id==='APP'?'aria-current="page"':''}>${esc(id==='SHARED'?'共享配置':c.name)}</a>`;}).join('');
    if(ui.route==='catalog'){ $('module-nav').innerHTML='<button class="module-button active" data-route="catalog" aria-current="page"><span class="module-number">⊞</span>业务应用目录</button><div class="app-context"><strong>先选择或创建业务应用</strong><small>流程、表单和本体关联在应用内管理。</small></div>';return; }
    $('module-nav').innerHTML=`<button class="module-button ${ui.route==='catalog'?'active':''}" data-route="catalog"><span class="module-number">⊞</span>应用目录</button><div class="app-section-label">当前应用</div><div class="app-context"><strong>${esc(app()?.draft.name||'请选择业务应用')}</strong><small>${esc(app()?.key||'')} · ${app()?.activeVersion?'v'+esc(app().activeVersion):'未发布'}</small></div>`+Object.entries(routes).map(([id,name],i)=>`<button class="module-button ${ui.route===id?'active':''}" data-route="${id}" ${ui.route===id?'aria-current="page"':''}><span class="module-number">${['◈','↳','▤','⌘','▧','⊡','◷','▷','✓','⇄','↗','☷'][i]||'◇'}</span><span>${name}</span>${id==='actions'&&state.actions.filter(a=>a.appId===ui.appId&&['待确认','结果不明'].includes(a.status)).length?tag(state.actions.filter(a=>a.appId===ui.appId&&['待确认','结果不明'].includes(a.status)).length,'draft'):''}</button>`).join('');
  }
  function review() { return `<details class="app-review" id="review" ${ui.review?'open':''}><summary>原型评审与情境演示</summary><div class="app-review-controls"><label>模拟身份<select class="select" id="demo-role"><option value="editor" ${edit()?'selected':''}>应用维护与执行</option><option value="viewer" ${!edit()?'selected':''}>只读使用者</option></select></label><label>页面情境<select class="select" id="demo-scenario"><option value="normal">正常数据</option><option value="empty" ${ui.scenario==='empty'?'selected':''}>无业务记录</option><option value="error" ${ui.scenario==='error'?'selected':''}>加载失败</option></select></label><label>模拟实施能力<select class="select" id="demo-provider"><option value="available">可用</option><option value="unavailable" ${!ui.available?'selected':''}>不可用</option></select></label>${btn('重置应用示例','reset','','small')}${btn('导出应用示例','export','','small')}</div><p>当前设计为可评审方案；数据、身份、发布、AI 调用与动作执行均为模拟。确认有效性、部分成功、结果不明和补偿细则仍待讨论。<a href="application/design.md" target="_blank" rel="noopener">设计说明</a> · <a href="application/coverage.md" target="_blank" rel="noopener">40 项功能范围</a></p></details>`; }
  function render() {
    if(ui.route!=='catalog'&&!app())ui.route='catalog';
    nav();const pages={catalog:catalog,overview:overview,flows:flows,forms:forms,ontology:ontology,designer:designer,records:records,analysis:analysis,tasks:tasks,actions:actions,api:externalApi,releases:releases,collaboration:collaboration};
    if(routeError){$('main-content').innerHTML=`<section class="app-panel embed-route-error" role="alert"><h1>无法打开请求的应用页面</h1><p>${esc(routeError)}</p>${btn('返回应用目录','goto','data-route="catalog"','primary')}</section>`;return;}
    if(embedded){const module=ui.moduleId&&embed.appRoutes[ui.moduleId]===ui.route?ui.moduleId:Object.entries(embed.appRoutes).find(([,route])=>route===ui.route)?.[0]||'APP-01';embed.sync('APP',module);embed.writeBuffer('APP_CONTEXT',{appId:ui.appId,flowId:ui.flowId,formId:ui.formId,route:ui.route});}
    $('main-content').innerHTML=(ui.scenario==='error'?title('示例加载失败','恢复后继续当前应用工作。',btn('重新加载示例','retry','','primary'))+empty('暂时无法加载','这是原型错误情境，已保存的示例不受影响。'):pages[ui.route]())+review();
    $('review').addEventListener('toggle',event=>ui.review=event.target.open);
    $('demo-role').addEventListener('change',event=>{ui.role=event.target.value;render();});
    $('demo-scenario').addEventListener('change',event=>{ui.scenario=event.target.value;render();});
    $('demo-provider').addEventListener('change',event=>{ui.available=event.target.value==='available';render();});
    $('application-search')?.addEventListener('input',event=>{ui.search=event.target.value;document.querySelectorAll('[data-app-card]').forEach(card=>card.hidden=!card.dataset.search.includes(ui.search.toLowerCase()));});
    $('record-search')?.addEventListener('input',event=>{document.querySelectorAll('[data-record-row]').forEach(row=>row.hidden=!row.dataset.search.includes(event.target.value.toLowerCase()));});
  }
  function catalog() {
    return title('业务应用目录','先创建或选择业务应用，再在应用内管理流程、表单与本体关联。',btn('创建应用','create-app',attrs(),'primary'))+`<section class="app-hero"><div><span class="app-eyebrow">FROM BUSINESS LANGUAGE TO DAILY WORK</span><h2>以业务应用为核心，组织完整业务内容</h2><p>在应用内创建流程与表单，关联共享本体、业务数据和智能能力。流程具有独立 ID，可由本体编排选择引用。</p><div class="form-actions">${btn('进入示例工作台','open-app',`data-id="${esc(state.apps[0]?.id)}"`,'primary')}${btn('了解设计路径','design-guide')}</div></div><div class="app-blueprint" aria-label="已发布本体、数据与AI经应用组合提供对象分析任务"><div class="blueprint-inputs"><span>业务应用</span></div><div class="blueprint-line"></div><div class="blueprint-core">应用内容<small>流程 · 表单 · 本体关联</small></div><div class="blueprint-line"></div><div class="blueprint-inputs"><span>独立流程 ID</span><span>表单资源</span><span>共享本体</span></div></div></section><div class="app-stats">${stat('全部应用',state.apps.length,'当前浏览器的应用示例')}${stat('已发布',state.apps.filter(a=>a.status==='published').length,'应用配置与本体分别发布')}${stat('运行中任务',state.tasks.filter(t=>!['已完成','已取消'].includes(t.status)).length,'保持启动时流程版本')}${stat('需要处理',state.actions.filter(a=>['待核对','待确认','结果不明','部分成功'].includes(a.status)).length,'确认、结果核对与例外')}</div><div class="app-toolbar"><div class="search-field"><input class="input" id="application-search" placeholder="搜索应用名称、用途或标识" aria-label="搜索应用"></div>${tag('全部应用')}<span class="muted">本地示例</span></div><div class="app-cards">${state.apps.map(a=>`<article class="app-card" data-app-card data-search="${esc((a.draft.name+a.key+a.draft.purpose).toLowerCase())}"><div class="app-card-top"><span class="app-icon" aria-hidden="true">⊞</span>${statusTag(a.status==='published'?'已发布':a.status==='disabled'?'已停用':'草稿')}</div><h3>${esc(a.draft.name)}</h3><p>${esc(a.draft.purpose)}</p><div class="app-meta"><span>${M.listFlows(state,a.id).length} 个流程</span><span>${M.listForms(state,a.id).length} 个表单</span><span>${a.draft.pages.length} 个页面</span><span>${esc(a.draft.audience)}</span></div><div class="app-card-bottom"><span class="muted">${a.activeVersion?'v'+esc(a.activeVersion):'待核对发布'}</span>${btn('进入应用 →','open-app',`data-id="${esc(a.id)}"`,'small')}</div></article>`).join('')}<article class="app-card"><div class="app-card-top"><span class="app-icon">＋</span>${tag('新的业务空间')}</div><h3>从业务定义开始</h3><p>先创建业务应用，再创建应用内流程、表单和页面，并关联共享本体。</p><div class="app-card-bottom"><span class="muted">应用草稿</span>${btn('创建应用','create-app',attrs(),'small')}</div></article></div>`;
  }
  function overview() {
    const a=app(),r=activeRelease(a),available=publishedDefinitions();
    return title('应用概览','围绕当前业务应用组织流程、表单、页面与本体关联。',btn('运行预览','preview')+btn('对外 API','goto','data-route="api"')+btn('修改应用','edit-app',attrs(),'primary'))+`<div class="app-stats">${stat('配置页面',a.draft.pages.length,'页面配置不改变业务定义')}${stat('业务引用',a.draft.refs.length,'固定已发布定义及版本')}${stat('智能能力',a.draft.ai?'1':'0','通过 AI 中心模拟委托')}${stat('当前发布',r?'v'+esc(r.version):'—',r?esc(r.scope):'尚未投入模拟使用')}</div><div class="app-grid">${panel('应用信息',`<dl class="app-definition"><dt>应用名称</dt><dd>${esc(a.draft.name)}</dd><dt>应用标识</dt><dd>${esc(a.key)}</dd><dt>用途</dt><dd>${esc(a.draft.purpose)}</dd><dt>目标用户</dt><dd>${esc(a.draft.audience)}</dd><dt>智能资源</dt><dd>${esc(a.draft.ai||'未选择')}</dd><dt>应用内容</dt><dd>流程设计 · 表单管理 · 本体关联 · 页面与运行</dd></dl>${notice('流程与表单归当前应用管理；本体定义由共享本体中心统一维护。应用通过关联使用相同的定义 ID 与版本。')}`)}${panel('业务协作路径',`<div class="app-timeline"><p>设计页面与已发布依赖</p><p>查看对象与来源，分析业务问题</p><p>发起任务或明确业务动作</p><p>核对权限、必要确认与实际结果</p></div>${btn('查看任务与待办','goto',`data-route="tasks"`,'small')}`)}</div>`+panel('应用内的共享本体关联',a.draft.refs.filter(ref=>ref.kind!=='flow').map(ref=>`<div class="app-list-row"><div><strong>${esc(ref.name)}</strong><small>${esc({object:'业务对象',relation:'对象关系',metric:'分析指标',action:'业务动作',flow:'业务流程'}[ref.kind]||ref.kind)} · v${esc(ref.version)} · ${esc(ref.scope||'示例企业业务范围')}</small></div><div class="form-actions">${tag(ref.status==='published'?'已发布定义':'不可发布引用',ref.status==='published'?'published':'warning')}${available.some(d=>d.id===ref.id&&d.version!==ref.version)?tag('可用新版本','draft'):''}</div></div>`).join('')||empty('未配置引用','在应用内关联已发布对象、关系、指标和动作。流程在当前应用内创建。'),btn('选择与核对引用','references',attrs(),'small'))+notice('本页显示应用草稿。引用更新须保存草稿并核对后发布；运行任务继续保留各自的启动版本。');
  }
  const apiHelpers = {title,stat,panel,btn,tag,notice,field,select,area,attrs};
  function externalApi() { if(ui.apiOperation==='run.start'&&ui.apiInputs.idempotencyKey===undefined)ui.apiInputs.idempotencyKey='request-'+Date.now().toString(36);return ApiViews.body(state,ui.appId,ui.apiOperation,ui.apiInputs,ui.apiResult,apiHelpers); }
  function updateApiInput() {
    const call=$('api-call-form');if(!call||!app())return;
    ui.apiInputs=Object.fromEntries(new FormData(call));
    $('api-curl').textContent=API.curl(API.request(state,app().id,call.dataset.operation,ui.apiInputs));
  }
  document.addEventListener('input',event=>{if(event.target.closest('#api-call-form'))updateApiInput();});
  document.addEventListener('change',event=>{if(event.target.closest('#api-call-form'))updateApiInput();});
  function resourceDefinitions() {
    return publishedDefinitions(true).filter(d=>app()?.draft.refs.some(ref=>ref.kind===d.kind&&ref.id===d.id&&ref.version===d.version&&ref.status==='published'));
  }
  function flows() {
    return title('流程设计','在当前业务应用内创建流程，管理独立 ID、表单与共享本体关联。',btn('本体关联','goto','data-route="ontology"')+btn('创建流程','flow-new',attrs(),'primary'))+R.flowPage(state,app().id,ui.flowId,attrs());
  }
  function forms() {
    return title('表单管理','表单属于当前应用；流程与页面可以选用同一份表单资源。',btn('本体关联','goto','data-route="ontology"')+btn('创建表单','form-new',attrs(),'primary'))+R.formPage(state,app().id,ui.formId,attrs());
  }
  function ontology() {
    return title('本体关联','在应用内选择共享本体对象、关系、指标和动作；正式定义继续由本体中心维护。',btn('选择共享本体','references',attrs(),'primary'))+panel('当前应用采用的共享定义',app().draft.refs.filter(ref=>ref.kind!=='flow').map(ref=>`<div class="app-list-row"><div><strong>${esc(ref.name)}</strong><small>${esc(ref.kind)} · ${esc(ref.id||'')} · v${esc(ref.version)}</small></div>${tag('共享本体 · 已发布','published')}</div>`).join('')||empty('尚未关联共享本体','先选择已发布对象，再配置表单字段和流程的业务关联。'))+panel('应用流程关联到本体',(state.flows||[]).filter(f=>f.appId===app().id&&!f.deleted).map(flow=>`<div class="app-list-row"><div><strong>${esc(flow.draft.name)}</strong><small>${esc(flow.id)} · ${(flow.draft.objectRefs||[]).map(r=>esc(r.name)).join('、')||'未关联对象'}</small></div>${btn('进入流程关联','flow-select',`data-id="${esc(flow.id)}"`,'small')}</div>`).join('')||empty('当前应用暂无流程','流程在应用内创建；本体编排引用其独立 ID 和发布版本。'))+notice('应用保存的是共享本体关联与应用资源。两个入口使用同一份定义，不复制或改写共享本体。');
  }
  function openFlowEditor(id='',override=null) {
    if(!app()||!edit())return toast('请先选择业务应用，并使用可维护身份。');
    const view=R.flowForm(state,app().id,resourceDefinitions(),id,override||restoringResourceDraft);ui.resourceDraft=view.draft;ui.flowId=id;
    form(id?'编辑应用流程':'创建应用流程',view.body,'save-flow',`data-resource="${esc(id)}"`);
  }
  function openFormEditor(id='',override=null) {
    if(!app()||!edit())return toast('请先选择业务应用，并使用可维护身份。');
    const view=R.formForm(state,app().id,resourceDefinitions(),id,override||restoringResourceDraft);ui.resourceDraft=view.draft;ui.formId=id;
    form(id?'编辑应用表单':'创建应用表单',view.body,'save-form',`data-resource="${esc(id)}"`);
    $('app-form').querySelector('[name="objectId"]').addEventListener('change',()=>{
      const draft=R.gatherForm($('app-form'),resourceDefinitions(),ui.resourceDraft);draft.fields=[];
      openFormEditor(id,draft);ui.dirty=true;captureFormBuffer();
    });
  }
  function resourcePublication(kind,id) {
    const collection=kind==='flow'?state.flows:state.forms,resource=collection.find(item=>item.id===id&&item.appId===app().id&&!item.deleted);
    if(!resource)return toast('资源不存在或不属于当前应用。');
    form('发布应用'+(kind==='flow'?'流程':'表单'),notice('所属应用：'+esc(app().name)+' · 独立 ID：'+esc(resource.id)+'。发布后将固定版本加入当前应用草稿，应用仍须另行核对发布。')+field('生效范围','scope',app().draft.audience,'text','required'),'publish-'+kind,`data-resource="${esc(id)}"`);
  }
  function componentMarkup(name) {
    if(name==='指标卡')return `<div class="app-stats">${stat('业务对象',currentRecords().length,'当前示例范围')}${stat('待核对',state.actions.filter(a=>a.appId===ui.appId&&a.status==='待核对').length,'动作协调')}${stat('任务',state.tasks.filter(t=>t.appId===ui.appId).length,'业务流程')}</div>`;
    if(name==='对象列表')return state.records.slice(0,2).map(r=>`<div class="app-list-row"><strong>${esc(r.name)}</strong>${tag(r.status)}</div>`).join('');
    if(name==='智能建议')return '<p>基于业务口径与来源事实形成行动候选，经核对后进入业务动作。</p>';
    if(name==='业务动作')return `<div class="form-actions">${btn('维护记录','new-action',`data-record="${esc(state.records[0]?.id)}" ${attrs()}`,'small')}${btn('智能辅助','goto','data-route="analysis"','small')}</div>`;
    if(name==='记录详情')return '<p>统一业务标识 · 采用值 · 来源时间 · 维护位置</p>';
    if(name==='关联对象')return '<p>业务伙伴 → 参与业务事项 → 使用业务资源（示例关系）</p>';
    return '<p>来自已发布业务契约的输入控件与校验说明。</p>';
  }
  function designer() {
    const a=app(),p=a.draft.pages.find(p=>p.id===ui.pageId)||a.draft.pages[0];if(p)ui.pageId=p.id;
    return title('页面设计','围绕业务对象配置页面，保持字段、动作与本体引用一致。',btn('运行预览','preview')+btn('新增页面','page-new',attrs(),'primary'))+`<div class="app-designer"><section class="app-design-nav"><h3>应用导航</h3>${a.draft.pages.map(p=>btn(esc(p.name),'page-select',`data-id="${esc(p.id)}"`,p.id===ui.pageId?'selected':'')).join('')}</section><section class="app-design-canvas"><div class="app-canvas-chrome"><span>页面画布 · 草稿预览</span><span>桌面布局</span></div><div class="app-preview">${p?`<h3>${esc(p.name)}</h3>${p.components.map((name,index)=>`<div class="app-component"><div class="app-row"><strong>${esc(name)}</strong><div>${btn('↑','component-up',`data-index="${index}" ${attrs()}`,'small quiet')}${btn('移除','component-remove',`data-index="${index}" ${attrs()}`,'small quiet')}</div></div>${componentMarkup(name)}</div>`).join('')}`:empty('还没有页面','新增页面后，从组件面板添加业务内容。')}</div></section><aside class="app-design-inspector"><h3>页面配置</h3>${p?`<dl class="app-definition"><dt>名称</dt><dd>${esc(p.name)}</dd><dt>类型</dt><dd>${esc(p.type)}</dd><dt>字段来源</dt><dd>已发布本体对象</dd></dl>${btn('修改页面','page-edit',attrs(),'small')}${btn('删除页面','page-delete',attrs(),'small quiet')}`:''}<h3 style="margin-top:24px">业务组件</h3>${['指标卡','对象列表','记录详情','关联对象','表单','业务动作','智能建议'].map(name=>btn('+ '+name,'component-add',`data-name="${name}" ${attrs()}`,'small')).join('')}<p class="muted">组件绑定现有业务定义。只读身份预览隐藏维护操作，动作实施仍需核对权限。</p>${btn('字段与控件','fields','','small')}</aside></div>`;
  }
  function records() {
    const a=app(),usable=a.status==='published';
    return title('业务工作台','统一查看对象、来源差异和采用值，从明确的维护位置发起业务操作。',btn('新建平台记录','record-new',`${attrs()} ${usable?'':'disabled'}`,'primary'))+(usable?'':notice('应用尚未发布或已停用，当前仅可查看示例。核对并发布应用后再发起运行操作。','warning'))+`<div class="app-toolbar"><div class="search-field"><input class="input" id="record-search" placeholder="搜索名称、统一业务标识" aria-label="搜索业务对象"></div>${tag('业务伙伴 · 已发布引用')}${tag('来源 A + 平台记录')}</div>`+panel('统一业务对象',`<div class="app-table-wrap"><table class="app-table"><thead><tr><th>对象 / 统一标识</th><th>采用值与状态</th><th>来源信息</th><th>维护位置</th><th>操作</th></tr></thead><tbody>${currentRecords().map(r=>`<tr data-record-row data-search="${esc((r.name+r.id).toLowerCase())}"><td><button class="app-link" data-do="record-detail" data-id="${esc(r.id)}">${esc(r.name)}</button><small>${esc(r.id)}</small></td><td>${tag({active:'有效',inactive:'待核对'}[r.status]||r.status)}<small>权威来源：${esc(r.adoptedSource||'来源 A')}</small></td><td>${r.sources?.length||0} 个来源<small>${ui.available?'示例获取 · 来源可用':'来源不可用 · 存在缺口'}</small></td><td>${esc(r.target||'平台内记录')}<small>取值不自动改变写入位置</small></td><td>${btn('查看','record-detail',`data-id="${esc(r.id)}"`,'small')}${btn('维护','new-action',`data-record="${esc(r.id)}" ${attrs()} ${usable?'':'disabled'}`,'small')}</td></tr>`).join('')}</tbody></table></div>${!currentRecords().length?empty('暂无业务记录','可以创建平台内记录，或切换原型情境恢复示例。'):''}`)+notice('来源例外核对与本次执行确认分别记录。所有业务写入口均进入应用统一动作协调。');
  }
  function analysis() {
    const rows=currentRecords(),active=rows.filter(r=>['active','有效','正常'].includes(r.status)).length;
    return title('分析与决策','让结论保留业务口径和来源依据，让建议成为可核对的行动。',btn('委托智能分析','analyze',`${rows.length&&ui.available&&app().status==='published'?'':'disabled'}`,'primary'))+notice(ui.available?'数据范围：当前应用的业务伙伴示例 · 来源 A 与平台记录 · 计算发生于本次页面读取。':'来源暂不可用，分析存在数据缺口；恢复来源后重新获取。',ui.available?'':'warning')+`<div class="app-stats">${stat('统一业务对象',rows.length,'统一标识去重后的示例')}${stat('有效对象',active,'按已发布生命周期口径')}${stat('来源差异',rows.filter(r=>new Set((r.sources||[]).map(s=>s.value)).size>1).length,'保留原值与核对记录')}${stat('业务任务',state.tasks.filter(t=>t.appId===ui.appId).length,'关联当前应用')}</div><div class="app-grid">${panel('对象状态分布',`<div class="app-bars"><div style="height:${rows.length?Math.max(15,active/rows.length*90):4}%"><span>有效 ${active}</span></div><div style="height:${rows.length?Math.max(15,(rows.length-active)/rows.length*90):4}%"><span>待核对 ${rows.length-active}</span></div><div style="height:${rows.length?90:4}%"><span>全部 ${rows.length}</span></div></div><p>本体提供指标含义，数据能力提供模拟计算结果。图表显示当前示例分布。</p>`)}${panel('智能解释与行动候选',ui.analysis?.appId===ui.appId?`<p>${esc(ui.analysis.question)}</p><p><strong>模拟分析结论</strong>：当前有 ${rows.length} 个对象，其中 ${rows.filter(r=>new Set((r.sources||[]).map(s=>s.value)).size>1).length} 个存在来源差异。建议先核对来源依据，再维护记录。</p>${tag('候选建议 · 需核对','draft')}<div class="form-actions">${btn('转为明确动作','analysis-action',attrs(),'small primary')}${btn('转为业务任务','analysis-task',attrs(),'small')}</div>`:'<p>提出业务问题，委托 AI 使用限定对象范围与已发布口径提供解释、比较或推演。</p><p class="muted">智能结论与企业业务事实分别记录。</p>',btn('查看分析依据','analysis-evidence','','small'))}</div>`;
  }
  function tasks() {
    const list=state.tasks.filter(t=>!t.appId||t.appId===ui.appId);
    return title('流程任务','跟踪业务步骤与待办，关联智能任务，并保留启动时的流程版本。',btn('启动业务任务','task-new',attrs(),'primary'))+notice('已有任务保持所属应用流程的启动版本。迁移只能选用该流程真实存在的已发布版本，并明确核对衔接位置。')+panel('业务任务与待办',list.map(t=>`<div class="app-list-row"><div><button class="app-link" data-do="task-detail" data-id="${esc(t.id)}"><strong>${esc(t.name)}</strong></button><small>${esc(t.id)} · ${esc(state.records.find(r=>r.id===t.recordId)?.name||t.recordId)} · 流程 v${esc(t.flowVersion)}</small></div><div class="form-actions">${statusTag(t.status)}<span class="muted">${esc(t.step)}</span>${btn('处理任务','task-detail',`data-id="${esc(t.id)}"`,'small')}</div></div>`).join('')||empty('没有业务任务','选择对象与已发布流程，启动一个新的示例任务。'));
  }
  function actions() {
    const list=state.actions.filter(a=>a.appId===ui.appId);
    return title('动作与确认','统一组织人员、流程与 AI 发起的业务写动作，记录确认、实施与结果。',btn('发起业务动作','new-action',`data-record="${esc(state.records[0]?.id)}" ${attrs()}`,'primary'))+panel('动作执行记录',`<div class="app-table-wrap"><table class="app-table"><thead><tr><th>动作 / 业务对象</th><th>发起方</th><th>维护位置</th><th>确认方式</th><th>业务结果</th><th></th></tr></thead><tbody>${list.map(a=>`<tr><td>${esc({create:'创建平台记录',update:'维护业务记录',archive:'归档业务记录'}[a.kind]||a.kind)}<small>${esc(a.recordId||'新记录')} · ${esc(a.id)}</small></td><td>${esc(a.origin)}</td><td>${esc(a.target||'平台内记录')}</td><td>${a.policy==='preauthorized'?'预授权范围':'本次人工确认'}</td><td>${statusTag(a.status)}</td><td>${btn('查看与处理','action-detail',`data-id="${esc(a.id)}"`,'small')}</td></tr>`).join('')}</tbody></table></div>${!list.length?empty('还没有业务动作','从对象工作台、智能建议或流程任务发起，使用同一协调面板。'):''}`)+notice('结果不明时先查询核对实施结果；部分成功展示各维护位置回执。重试与补偿条件为待讨论规则。','warning');
  }
  function releases() {
    const a=app(),check=M.checkApp(state,a.id);
    return title('版本与发布','核对应用配置、业务依赖和使用范围，让应用以明确版本投入使用。',btn('核对应用草稿','release-check')+btn('发布应用','release-form',attrs(),'primary'))+`<div class="app-grid">${panel('当前草稿核对',check.checks.map(c=>`<div class="app-list-row"><div><strong>${esc(c.name)}</strong><small>${esc(c.detail)}</small></div>${tag(c.ok?'通过':'需处理',c.ok?'published':'warning')}</div>`).join(''))}${panel('发布与运行边界',`<p>应用配置与本体定义分别发布。应用采用明确引用，不改变本体发布记录。</p><p>应用回退或停用不会撤销已经发生的业务操作，也不会自动回退、结束或迁移业务任务。</p>${notice('生效安排、发布参与者与任务兼容机制为原型建议，等待进一步反馈。')}`)}</div>`+panel('应用发布历史',a.releases.slice().reverse().map(r=>`<div class="app-list-row"><div><strong>应用 v${esc(r.version)}</strong><small>${esc(r.scope)} · ${time(r.time||r.publishedAt)} · ${r.snapshot.pages.length} 个页面</small></div><div class="form-actions">${r.version===a.activeVersion?tag('当前生效','published'):tag('历史版本')}${btn('比较配置','release-compare',`data-version="${esc(r.version)}"`,'small')}${r.version!==a.activeVersion?btn('回退到此版','rollback',`data-version="${esc(r.version)}" ${attrs()}`,'small'):''}</div></div>`).join('')||empty('应用尚未发布','先完善页面和引用，再核对使用范围。'),btn(a.status==='disabled'?'恢复当前版本':'停用应用',a.status==='disabled'?'enable-app':'disable-app',attrs(),'small'));
  }
  function collaboration() {
    const list=state.feedback.filter(f=>f.appId===ui.appId);
    return title('协作记录','围绕业务任务补充信息、核对结果，并将问题反馈给相应中心。',btn('添加协作记录','feedback-new',attrs(),'primary'))+`<div class="app-grid">${panel('协作与反馈',list.map(f=>`<div class="app-list-row"><div><strong>${esc(f.body)}</strong><small>${esc(f.center)} 中心 · ${esc(f.taskId||'应用级协作')} · ${time(f.time||f.createdAt)}</small></div>${tag('本地模拟记录')}</div>`).join('')||empty('暂无协作记录','记录讨论、补充材料、结果核对意见，或反馈定义和来源问题。'))}${panel('待处理事项',`<div class="app-list-row"><div><strong>业务任务</strong><small>查看当前步骤、智能委托与运行版本。</small></div>${btn('查看','goto','data-route="tasks"','small')}</div><div class="app-list-row"><div><strong>业务动作与例外</strong><small>人工确认、部分成功与结果不明核对。</small></div>${btn('查看','goto','data-route="actions"','small')}</div>${notice('反馈仅保存在浏览器；本轮没有连接外部通知或消息渠道。')}`)}</div>`;
  }
  function modal(name,body,caption=app()?.draft.name) { ui.modal=name;ui.dirty=false;$('app-dialog-title').textContent=name;$('app-dialog-caption').textContent=caption||'应用中心';$('app-dialog-body').innerHTML=body;if(!$('app-dialog').open)$('app-dialog').showModal(); }
  function close(force=false) { if(!force&&(ui.dirty||staleForm)&&!window.confirm('有未保存的修改，放弃并关闭？'))return false;$('app-dialog').close();ui.modal=null;ui.dirty=false;staleForm=false;if(embedded)embed.writeBuffer('APP',null);storeGuard?.refresh();return true; }
  function form(name,body,submit,extra='') { const labels={'propose-action':'提交动作请求',analyze:'开始模拟分析','task-new':'启动模拟任务',migrate:'确认模拟迁移',publish:'模拟发布应用',feedback:'保存协作意见','save-exception':'保存核对意见','save-api':'保存接口草稿','save-flow':'保存流程草稿','save-form':'保存表单草稿','publish-flow':'模拟发布流程','publish-form':'模拟发布表单'};modal(name,`<form id="app-form" data-submit="${submit}" ${extra}>${body}<div id="form-error" class="app-form-error" role="alert" hidden></div><div class="form-actions">${btn('取消','close')}<button class="button primary" type="submit">${labels[submit]||'保存模拟草稿'}</button></div></form>`); }
  function recordDetail(id) {
    const r=state.records.find(r=>r.id===id);if(!r)return toast('示例记录不存在。');
    modal('统一对象与来源对照',`<div class="app-row"><h3>${esc(r.name)}</h3>${tag({active:'有效',inactive:'待核对'}[r.status]||r.status)}</div><dl class="app-definition"><dt>统一业务标识</dt><dd>${esc(r.id)}</dd><dt>业务数量</dt><dd data-testid="record-amount">${esc(r.amount)}</dd><dt>采用值依据</dt><dd>${esc(r.adoptedSource||'来源 A')} · 本体已发布取值规则示例</dd><dt>业务关系</dt><dd>参与业务事项 → 使用业务资源（示例事实）</dd><dt>维护位置</dt><dd>${esc(r.target||'平台内记录')}</dd></dl><div class="app-table-wrap"><table class="app-table"><thead><tr><th>来源</th><th>原值</th><th>更新时间</th><th>写入位置</th></tr></thead><tbody>${(r.sources||[]).map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.value)}</td><td>${esc(s.time)}</td><td>${esc(s.target)}</td></tr>`).join('')}</tbody></table></div>${r.exceptionNote?notice('例外核对记录：'+esc(r.exceptionNote)):''}${notice('采用值核对不等于本次执行确认；维护动作仍须独立核对事实、权限与确认要求。')}<div class="form-actions">${btn('记录取值核对','exception-note',`data-id="${esc(id)}" ${attrs()}`)}${btn('发起维护动作','new-action',`data-record="${esc(id)}" ${attrs()}`,'primary')}</div>`);
  }
  function actionForm(recordId,origin='人员',kind='update',taskId='') {
    if(!edit())return toast('当前模拟身份没有维护权限。');if(app().status!=='published')return toast('应用尚未发布或已停用，不能发起运行操作。');
    const r=state.records.find(r=>r.id===recordId);
    form('发起明确业务动作',notice('保存后进入统一协调面板。这里准备参数；执行前仍需核对、授权与必要确认。')+`<div class="app-field-grid">${select('业务动作','kind',[['update','维护业务记录'],['create','创建平台记录'],['archive','归档业务记录']],kind)}${select('确认方式（模拟企业策略）','policy',[['manual','本次人工确认'],['preauthorized','预授权范围内执行']],'manual')}${field('业务名称','name',r?.name||'','text','required maxlength="80"')}${select('业务状态','status',[['active','有效'],['inactive','待核对']],r?.status||'active')}${field('业务数量（示例属性）','amount',r?.amount||0,'number','min="0" step="1"')}${field('实际维护位置','target',kind==='create'?'平台内记录':r?.target||'平台内记录','text','required readonly')}</div>`, 'propose-action',`data-record="${esc(recordId||'')}" data-origin="${esc(origin)}" data-task="${esc(taskId)}"`);
  }
  function actionDetail(id) {
    const a=state.actions.find(a=>a.id===id);if(!a)return;
    const terminal=['成功','失败','部分成功','结果不明'].includes(a.status);
    modal('业务动作协调',`<div class="app-row"><strong>${esc(a.id)} · ${esc(a.params.name||a.recordId)}</strong>${statusTag(a.status)}</div><dl class="app-definition"><dt>发起来源</dt><dd>${esc(a.origin)}${a.taskId?' · 业务任务 '+esc(a.taskId):''}</dd><dt>业务动作</dt><dd>${esc({create:'创建平台记录',update:'维护业务记录',archive:'归档业务记录'}[a.kind]||a.kind)} · 维护位置：${esc(a.target||'平台内记录')}</dd><dt>参数</dt><dd>${esc('名称：'+(a.params.name||'—')+'；状态：'+(a.params.status||'—')+'；数量：'+(a.params.amount??'—'))}</dd><dt>实施职责</dt><dd>应用组织核对；共享策略支持；数据或领域工具模拟实施。</dd><dt>确认要求</dt><dd>${a.policy==='manual'?'本次人工确认':'模拟预授权范围'} · ${a.confirmed?'已记录执行确认':'未人工确认'}</dd></dl><div class="app-flow"><div class="app-flow-step ${a.status==='待核对'?'current':''}"><strong>01 核对</strong>对象事实 · 条件 · 权限</div><div class="app-flow-step ${a.status==='待确认'?'current':''}"><strong>02 确认</strong>企业策略 · 本次确认</div><div class="app-flow-step ${a.status==='可执行'?'current':''}"><strong>03 实施</strong>维护位置 · 结果回执</div><div class="app-flow-step ${terminal?'current':''}"><strong>04 核对结果</strong>读回 · 差异 · 例外</div></div>${a.status==='待核对'?`<label class="field"><span><input type="checkbox" id="action-condition" checked> 当前对象满足业务前置条件（模拟）</span></label>${btn('核对事实、权限与能力','action-review',`data-id="${id}" ${attrs()}`,'primary')}`:''}${a.status==='待确认'?notice('本次动作需要人工确认。确认记录只用于当前动作。')+btn('确认本次执行','action-approve',`data-id="${id}" ${attrs()}`,'primary'):''}${a.status==='可执行'?select('模拟实施情境','result-scenario',[['success','成功并读回相符'],['failure','失败'],['partial','部分成功'],['unknown','结果不明']],'success')+btn('模拟实施动作','action-execute',`data-id="${id}" ${attrs()}`,'primary'):''}${a.results?.length?panel('各维护位置实施结果',a.results.map(r=>`<p>${esc(typeof r==='string'?r:(r.kind==='query'?'结果查询':'实施回执')+' · '+({success:'成功',failure:'失败',partial:'部分成功',unknown:'结果不明'}[r.outcome]||r.outcome)+' · '+r.target+' · '+time(r.time))}</p>`).join('')):''}${a.status==='结果不明'?notice('存在待核对结果，当前不能直接当作业务成功。结果不明先查询核对；部分成功的补偿须有提供者支持。','warning')+`<div class="form-actions">${btn('模拟读回：成功','action-reconcile',`data-id="${id}" data-outcome="success" ${attrs()}`)}${btn('模拟读回：未实施','action-reconcile',`data-id="${id}" data-outcome="failure" ${attrs()}`)}</div>`:''}${a.status==='部分成功'?notice('部分结果尚未核对。当前原型保留异常回执；需要逐维护位置核对，并在提供者明确支持且获得授权后讨论补偿。','warning'):''}${terminal?`<div class="app-timeline">${a.history.map(h=>`<p>${esc(typeof h==='string'?h:h.event+' · '+h.detail)}</p>`).join('')}</div><div class="form-actions">${btn('返回对象查看','action-record',`data-id="${esc(a.recordId)}"`)}${btn('记录结果意见','feedback-new',attrs())}</div>`:''}`);
  }
  function taskDetail(id) {
    const t=state.tasks.find(t=>t.id===id);if(!t)return;const operationAttrs=edit()&&t.status==='进行中'?'':'disabled title="任务已结束或当前身份无维护权限"';
    modal('业务任务与待办',`<div class="app-row"><strong>${esc(t.name)}</strong>${statusTag(t.status)}</div><dl class="app-definition"><dt>业务对象</dt><dd>${esc(t.recordId)}</dd><dt>应用流程 ID</dt><dd>${esc(t.flowId||'历史任务待关联')}</dd><dt>运行流程版本</dt><dd>v${esc(t.flowVersion)} · 启动时固定，更新不自动替换</dd><dt>任务输入</dt><dd>${esc(t.input||'未补充输入')}</dd><dt>当前步骤</dt><dd>${esc(t.step)}</dd><dt>业务动作</dt><dd>${esc(t.actionId||'尚未关联')}</dd><dt>智能委托</dt><dd>${t.aiResult?esc(typeof t.aiResult==='string'?t.aiResult:JSON.stringify(t.aiResult)):'尚未委托'}（模拟）${t.aiResult?' · '+(t.aiAccepted?'产出已核对采纳':'候选产出待核对'):''}</dd></dl>${notice('智能任务完成只表示候选产出可供核对；业务任务完成需要动作成功与流程条件依据。')}<div class="app-flow"><div class="app-flow-step"><strong>核对对象</strong>来源、业务条件</div><div class="app-flow-step current"><strong>${esc(t.step)}</strong>参与者：示例业务使用者</div><div class="app-flow-step"><strong>维护与读回</strong>依据动作实际结果</div></div><div class="form-actions">${btn('委托智能核对','task-ai',`data-id="${id}" ${operationAttrs}`)}${btn('核对并采纳产出','task-accept',`data-id="${id}" ${operationAttrs}`)}${btn('发起流程动作','task-action',`data-id="${id}" ${operationAttrs}`,'primary')}${btn('按动作结果推进','task-advance',`data-id="${id}" ${operationAttrs}`)}</div><div class="form-actions">${btn('迁移影响核对','migration',`data-id="${id}" ${operationAttrs}`)}${btn('模拟超时','task-timeout',`data-id="${id}" ${operationAttrs}`)}${btn('取消任务','task-cancel',`data-id="${id}" ${operationAttrs}`)}${btn('补充信息','feedback-new',`data-task="${id}" ${attrs()}`)}</div>${t.history.length?`<div class="app-timeline">${t.history.map(h=>`<p>${esc(typeof h==='string'?h:h.event+' · '+h.detail)}</p>`).join('')}</div>`:''}`);
  }
  function migration(id) {
    const t=state.tasks.find(t=>t.id===id),flow=state.flows.find(f=>f.id===t.flowId&&f.appId===t.appId&&!f.deleted);
    const versions=(flow?.versions||[]).filter(v=>v.version!==t.flowVersion),target=versions[0];
    form('核对运行任务迁移',notice('迁移使用当前任务所属应用流程的真实已发布版本，保留已有操作及历史。')+`<dl class="app-definition"><dt>任务</dt><dd>${esc(t.name)}</dd><dt>所属流程</dt><dd>${esc(t.flowId)}</dd><dt>当前版本</dt><dd>v${esc(t.flowVersion)}</dd><dt>变更影响</dt><dd>比较目标流程步骤，选择明确衔接位置；待执行动作重新核对条件。</dd></dl>`+select('目标版本','targetVersion',versions.map(v=>[v.version,'v'+v.version+' · '+flow.name]),target?.version||'')+select('迁移后的衔接位置','position',[['','请选择衔接位置'],...(target?.snapshot.steps||[]).map(step=>[step.name,step.name])], '')+select('迁移情境','scenario',[['success','迁移成功'],['failure','模拟迁移失败']],'success')+(versions.length?'':notice('此流程暂无其他已发布版本，请先在所属应用发布新版本。','warning'))+`<label class="field"><span><input name="confirmed" type="checkbox" required> 已核对影响与衔接位置，保留已完成操作</span></label>`,'migrate',`data-id="${id}"`);
    $('app-form').querySelector('[name="targetVersion"]').addEventListener('change',event=>{
      const selected=versions.find(v=>v.version===event.target.value),control=$('app-form').querySelector('[name="position"]');
      control.innerHTML='<option value="">请选择衔接位置</option>'+(selected?.snapshot.steps||[]).map(step=>`<option value="${esc(step.name)}">${esc(step.name)}</option>`).join('');ui.dirty=true;captureFormBuffer();
    });
  }
  function preview() {
    const a=app(),r=activeRelease(a),p=a.draft.pages.find(p=>p.id===ui.pageId)||a.draft.pages[0];
    modal('应用运行预览',notice('当前展示草稿配置 · '+(r?'应用当前生效版本 v'+esc(r.version):'应用未发布')+'。页面布局预览与真实业务实施分别验证。')+`<div class="app-preview"><h3>${esc(p?.name||a.draft.name)}</h3>${p?.components.map(name=>`<div class="app-component"><strong>${esc(name)}</strong>${componentMarkup(name)}</div>`).join('')||empty('暂无页面','先添加页面与组件。')}</div>${!edit()?'<p class="app-preview-readonly">模拟只读身份：维护入口不可执行。真实权限还须由提供者核对。</p>':''}<div class="form-actions">${btn('进入已发布业务工作台','preview-run',`${a.status==='published'?'':'disabled'}`,'primary')}</div>`);
  }
  document.addEventListener('click', async event => {
    const target=event.target.closest('[data-do],[data-route]');if(!target||target.disabled)return;
    const action=target.dataset.do,id=target.dataset.id;
    if(storeGuard&&!['close','goto','open-app'].includes(action)&&!(!action&&target.dataset.route)&&(staleForm||!storeGuard.refresh()))return showConflict();
    if(formOpeners.has(action))formTrigger={...target.dataset};
    if(!action&&target.dataset.route){if(close())route(target.dataset.route);return;}
    if(action==='close')return close();
    if(action==='goto'){if(close())route(target.dataset.route);return;}
    if(action==='open-app'){if(close())route('overview',id);return;}
    if(action==='retry'){ui.scenario='normal';render();return;}
    if(action==='reset'){if(!window.confirm('只重置当前浏览器中的应用中心示例？本体示例保持原样。'))return;state=M.createDemo();ui.appId=state.apps[0]?.id;ui.analysis=null;close(true);route('catalog');if(!persist('应用示例已重置。'))render();return;}
    if(action==='export'){const url=URL.createObjectURL(new Blob([JSON.stringify({simulated:true,...state},null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='metaontoos-application-demo.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
    if(action==='design-guide')return modal('应用设计路径',`<div class="app-timeline"><p>创建应用：明确用途、用户和入口</p><p>引用业务：选择已发布对象、关系、指标、动作和流程</p><p>配置页面：组合业务组件与智能入口</p><p>核对发布：明确依赖版本与使用范围</p><p>投入运行：对象、分析、任务经统一动作协调形成结果</p></div>${notice('当前交互是设计草案，等待用户反馈；不表示后端能力已经接入。')}`);
    if(action==='preview')return preview();
    if(action==='preview-run'){close(true);route('records');return;}
    if(action==='api-config')return form('配置应用对外 API',ApiViews.settings(API.contract(state,app().id),apiHelpers),'save-api');
    if(action==='api-select'){ui.apiOperation=id;ui.apiInputs={};ui.apiResult=null;render();return;}
    if(action==='api-new-request'){ui.apiInputs.idempotencyKey='request-'+Date.now().toString(36);ui.apiResult=null;render();return;}
    if(action==='api-task'){const task=state.tasks.find(task=>task.id===id&&task.appId===ui.appId);if(task){route('tasks');taskDetail(task.id);}return;}
    if(action==='api-copy-curl'){try{await navigator.clipboard.writeText($('api-curl').textContent);toast('调用示例已复制。');}catch(_){toast('复制暂时不可用，请在调用示例中选择并复制文本。');}return;}
    if(action==='api-export'){const url=URL.createObjectURL(new Blob([JSON.stringify(API.openApi(state,app().id),null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download=app().id+'-openapi-design.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
    if(action==='flow-select'){close(true);ui.flowId=id;route('flows');return;}
    if(action==='form-select'){close(true);ui.formId=id;route('forms');return;}
    if(action==='flow-new')return openFlowEditor();
    if(action==='flow-edit')return openFlowEditor(id);
    if(action==='form-new')return openFormEditor();
    if(action==='form-edit')return openFormEditor(id);
    if(action==='flow-publish')return resourcePublication('flow',id);
    if(action==='form-publish')return resourcePublication('form',id);
    if(action==='flow-step-add'||action==='flow-step-remove'){
      const draft=R.gatherFlow($('app-form'),resourceDefinitions(),ui.resourceDraft);
      if(action==='flow-step-add')draft.steps.push({id:'step-'+Date.now().toString(36),name:'新步骤',kind:'form',formId:draft.formId,actionId:'',condition:''});
      else draft.steps.splice(Number(target.dataset.index),1);
      const flowId=$('app-form').dataset.resource;openFlowEditor(flowId,draft);ui.dirty=true;captureFormBuffer();return;
    }
    if(action==='flow-delete'||action==='form-delete'){
      if(!edit()||!app())return;
      if(!window.confirm('删除当前应用内的资源草稿？已发布或被任务、本体引用的资源会先核对依赖。'))return;
      if(action==='flow-delete'){
        const flow=state.flows.find(f=>f.id===id);
        try { const ontology=JSON.parse(localStorage.getItem('metaontoos-ontology-workbench-v2')||'null');flow.externalReferences=[...(ontology?.working.flows||[]),...(ontology?.releases||[]).flatMap(release=>release.snapshot?.flows||[])].filter(f=>f.steps?.some(step=>step.kind==='application-flow'&&step.flowId===id)).map(f=>f.name); } catch (_) { return toast('本体依赖暂时无法核对，请稍后再删除。'); }
      }
      if(result(action==='flow-delete'?M.removeFlow(state,app().id,id):M.removeForm(state,app().id,id),'应用资源已模拟删除；历史继续保留。'))render();return;
    }
    if(action==='create-app'||action==='edit-app'){const a=action==='edit-app'?app():null;return form(a?'修改应用草稿':'创建应用',`<div class="app-field-grid">${field('应用名称','name',a?.draft.name,'text','required maxlength="80"')}${field('应用标识','key',a?.key,'text',a?'readonly':'required pattern="[a-z](?:[a-z0-9]|-)*"')}${field('目标用户','audience',a?.draft.audience||'示例业务团队','text','required')}${field('智能能力引用','ai',a?.draft.ai||'分析助手')}</div>`+area('业务用途','purpose',a?.draft.purpose||''),a?'save-app':'create-app');}
    if(action==='references')return form('选择已发布业务引用',notice('读取当前浏览器本体工作台的已发布快照；草稿定义不进入此列表。本轮所有引用仍是模拟。')+publishedDefinitions().map(ref=>`<label class="field"><span><input type="checkbox" name="ref" value="${esc(ref.kind+':'+ref.id)}" ${app().draft.refs.some(r=>r.id===ref.id||r.name===ref.name)?'checked':''}> ${esc(ref.name)} · v${esc(ref.version)} · ${esc(ref.kind)}</span></label>`).join('')+`<p><a href="index.html">进入本体中心维护定义 →</a></p>`,'save-refs');
    if(action==='page-select'){ui.pageId=id;render();return;}
    if(['page-new','page-edit'].includes(action)){const p=action==='page-edit'?app().draft.pages.find(p=>p.id===ui.pageId):null;return form(p?'修改页面':'新增页面',field('页面名称','name',p?.name||'','text','required maxlength="60"')+select('页面类型','type',[['dashboard','业务概览'],['records','对象工作台'],['form','业务表单'],['relations','关联对象视图']],p?.type||'records'),'save-page',`data-id="${esc(p?.id||'')}"`);}
    if(['component-add','component-remove','component-up','page-delete'].includes(action)){if(!edit())return;const draft=M.clone(app().draft),p=draft.pages.find(p=>p.id===ui.pageId);if(!p)return;if(action==='component-add'){if(p.components.includes(target.dataset.name))return toast('当前页面已包含此组件。');p.components.push(target.dataset.name);}if(action==='component-remove')p.components.splice(Number(target.dataset.index),1);if(action==='component-up'){const i=Number(target.dataset.index);if(i>0)[p.components[i-1],p.components[i]]=[p.components[i],p.components[i-1]];}if(action==='page-delete'){if(!window.confirm('删除当前应用草稿页面？已发布配置保留。'))return;draft.pages=draft.pages.filter(page=>page.id!==p.id);}if(result(M.saveDraft(state,app().id,draft),'应用页面草稿已模拟保存。'))render();return;}
    if(action==='fields'){const object=publishedDefinitions().find(r=>r.kind==='object');return modal('对象属性与输入控件',notice('控件依据本体已发布属性生成。这里不创建第二份正式业务字段定义。')+`<div class="app-table-wrap"><table class="app-table"><thead><tr><th>业务属性</th><th>控件</th><th>校验与维护</th></tr></thead><tbody>${(object?.properties||[]).map(p=>`<tr><td>${esc(p.name)}</td><td>${esc(p.type)} · ${['number','integer','decimal'].includes(p.type)?'数字输入':'文本输入'}</td><td>${p.required?'必填':'可选'} · ${esc(p.kind||'本体契约')}</td></tr>`).join('')}</tbody></table></div><p>所有业务表单经统一动作协调发起维护；可见性情境使用“原型评审”中的身份切换。</p>`);}
    if(action==='record-detail')return recordDetail(id);
    if(action==='exception-note')return form('记录取值例外核对',notice('保存核对意见，不改变来源原值或批准执行动作。')+area('核对意见','note',state.records.find(r=>r.id===id).exceptionNote||''),'save-exception',`data-id="${id}"`);
    if(action==='record-new')return actionForm('','人员','create');
    if(action==='new-action')return actionForm(target.dataset.record||state.records[0]?.id);
    if(action==='action-detail')return actionDetail(id);
    if(action==='action-record'){close(true);route('records');if(id)recordDetail(id);return;}
    if(['action-review','action-approve','action-execute','action-reconcile'].includes(action)){
      const a=state.actions.find(a=>a.id===id);let outcome;
      if(action==='action-review')outcome=M.reviewAction(state,id,{role:ui.role,available:ui.available,precondition:$('action-condition').checked});
      if(action==='action-approve'){if(!edit())return toast('当前身份没有执行确认权限。');outcome=M.approveAction(state,id);}
      if(action==='action-execute'&&!ui.available)return toast('实施能力当前不可用，请恢复后重新核对动作。');
      if(action==='action-execute')outcome=M.executeAction(state,id,$('app-dialog-body').querySelector('[name="result-scenario"]').value,ui.role);
      if(action==='action-reconcile'){if(!edit())return;outcome=M.reconcileAction(state,id,target.dataset.outcome);}
      if(result(outcome,'动作协调状态已模拟更新：'+a.status)){render();actionDetail(id);}return;
    }
    if(action==='analyze')return form('委托智能分析',area('业务问题','question',(ui.analysis?.appId===ui.appId?ui.analysis.question:'')||'比较当前对象的来源差异，说明核对优先级并提出维护建议。')+select('分析范围','scope',[['current','当前应用全部示例对象']],'current')+select('分析方式','method',[['explain','解释与比较'],['simulate','情景推演（非业务事实）']],'explain'),'analyze');
    if(action==='analysis-evidence')return modal('分析结论的依据',`<dl class="app-definition"><dt>数据依据</dt><dd>${currentRecords().length} 个示例对象 · 来源 A 与平台记录 · 当前应用范围</dd><dt>语义依据</dt><dd>${esc((ui.analysis?.appId===ui.appId?ui.analysis.evidence?.refs||activeRelease(app())?.snapshot.refs||[]:activeRelease(app())?.snapshot.refs||[]).filter(r=>r.kind==='object'||r.kind==='metric').map(r=>r.name+' v'+r.version).join('；'))}</dd><dt>规则依据</dt><dd>权威来源优先、保留差异 · 初始已发布本体示例</dd><dt>资料依据</dt><dd>示例业务维护说明 · 未连接真实知识库</dd><dt>智能委托</dt><dd>${esc((ui.analysis?.appId===ui.appId?ui.analysis.evidence?.ai??activeRelease(app())?.snapshot.ai:activeRelease(app())?.snapshot.ai)||'未关联智能能力')} · ${ui.analysis?.appId===ui.appId?'智能候选已生成':'尚未执行'} · 模拟</dd></dl>`);
    if(action==='analysis-action'){if(!ui.analysis||ui.analysis.appId!==ui.appId)return toast('先委托当前应用的智能分析形成候选。');return actionForm(state.records[0]?.id,'AI');}
    if(action==='analysis-task'){if(!ui.analysis||ui.analysis.appId!==ui.appId)return toast('先委托当前应用的智能分析形成候选。');const flow=activeRelease(app())?.snapshot.flowRefs?.[0];if(!flow)return toast('当前生效应用没有已发布流程引用。');const t=M.startTask(state,{appId:app().id,recordId:state.records[0]?.id,name:'来源差异核对 · 智能建议',flowId:flow.flowId,flowVersion:flow.version});if(result(t,'智能建议已转为模拟业务任务。')){route('tasks');taskDetail(t.id);}return;}
    if(action==='task-new')return form('启动业务任务',field('任务名称','name','业务伙伴信息核对','text','required')+select('作用对象','recordId',state.records.map(r=>[r.id,r.name]),state.records[0]?.id)+select('当前应用已发布流程','flowId',(activeRelease(app())?.snapshot.flowRefs||[]).map(r=>{const f=state.flows.find(f=>f.id===r.flowId);return [r.flowId,f?.name+' · '+r.flowId+' · v'+r.version];}),'')+area('任务输入','input','核对来源依据与维护信息。'),'task-new');
    if(action==='task-detail')return taskDetail(id);
    if(action==='task-action'){const t=state.tasks.find(t=>t.id===id);if(!t||t.status!=='进行中')return toast('此业务任务已经结束，不能继续发起流程动作。');return actionForm(t.recordId,'流程','update',id);}
    if(action==='migration')return migration(id);
    if(['task-ai','task-accept','task-advance','task-timeout','task-cancel'].includes(action)){if(!edit())return;const t=state.tasks.find(t=>t.id===id),op={'task-ai':'ai','task-accept':'accept-ai','task-advance':'advance','task-timeout':'timeout','task-cancel':'cancel'}[action];if(result(M.advanceTask(state,id,op,t.actionId),'业务任务已模拟更新。')){render();taskDetail(id);}return;}
    if(action==='release-check')return modal('应用草稿核对',M.checkApp(state,app().id).checks.map(c=>`<div class="app-list-row"><div><strong>${esc(c.name)}</strong><small>${esc(c.detail)}</small></div>${tag(c.ok?'通过':'需处理',c.ok?'published':'warning')}</div>`).join('')+notice('当前核对只验证本地示例配置；服务可用性、真实权限与发布机制需要后续实现。'));
    if(action==='release-form')return form('核对并发布应用',notice('发布应用配置快照，包含当前接口开放配置。已发布本体保持原样，运行中的任务不会自动迁移。')+field('生效用户范围','scope',app().draft.audience,'text','required')+select('生效安排','timing',[['immediate','立即生效（模拟）']],'immediate')+`<label class="field"><span><input type="checkbox" name="confirmed" required> 已核对页面、业务引用、动作与访问范围</span></label>`,'publish');
    if(action==='release-compare'){const r=app().releases.find(r=>r.version===target.dataset.version),draft=app().draft;return modal('应用配置版本比较',`<div class="app-table-wrap"><table class="app-table"><thead><tr><th>配置</th><th>发布 v${esc(r.version)}</th><th>当前草稿</th></tr></thead><tbody>${[['名称',r.snapshot.name,draft.name],['目标用户',r.snapshot.audience,draft.audience],['页面',r.snapshot.pages.map(p=>p.name).join('、'),draft.pages.map(p=>p.name).join('、')],['业务引用',r.snapshot.refs.map(r=>r.name+' v'+r.version).join('、'),draft.refs.map(r=>r.name+' v'+r.version).join('、')]].map(row=>`<tr>${row.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${notice('比较应用配置；本体版本和任务运行版本分别核对。')}`);}
    if(['disable-app','enable-app','rollback'].includes(action)){if(!edit())return;if(!window.confirm('确认模拟'+(action==='disable-app'?'停用应用':action==='rollback'?'回退应用配置':'恢复应用')+'？业务任务和已经发生的操作继续保留。'))return;const op=action==='disable-app'?'disable':'rollback',version=target.dataset.version||app().activeVersion;if(result(M.manageRelease(state,app().id,op,version),'应用配置状态已模拟更新，任务与记录继续保留。'))render();return;}
    if(action==='feedback-new')return form('协作记录与中心反馈',area('讨论、补充信息或结果意见','body','')+select('关联业务任务','taskId',[['','应用级协作'],...state.tasks.filter(t=>t.appId===ui.appId).map(t=>[t.id,t.name])],target.dataset.task||'')+select('反馈归属','center',[['APP','应用中心'],['ONTO','本体中心 · 定义问题'],['DATA','数据中心 · 来源问题'],['AI','AI 中心 · 产出质量']],'APP'),'feedback');
  });
  document.addEventListener('submit',event=>{
    if(event.target.id==='api-call-form'){
      event.preventDefault();if(storeGuard&&!storeGuard.refresh())return showConflict();if(!app())return;
      updateApiInput();const operationId=event.target.dataset.operation,mode=ui.apiInputs.credentialMode;
      const scopes=['app:read','resource:read','run:read',...((edit()&&mode!=='readonly')?['run:start']:[])];
      const credential=mode==='missing'?null:{appId:mode==='foreign'?'different-application':app().id,scopes};
      const response=API.simulate(state,API.request(state,app().id,operationId,ui.apiInputs,{credential}));
      ui.apiResult={appId:app().id,operationId,response};
      if(response.ok&&operationId==='run.start'&&!persist(response.replayed?'已返回原模拟任务，没有重复启动。':'模拟接口已创建流程任务；业务动作继续按应用策略核对。'))ui.apiResult.response={ok:false,status:503,simulated:true,body:{simulated:true,error:{code:'LOCAL_SAVE_FAILED',message:persistenceError}}};
      render();return;
    }
    const form=event.target;if(form.id!=='app-form')return;event.preventDefault();const data=Object.fromEntries(new FormData(form)),submit=form.dataset.submit;
    if(storeGuard&&(staleForm||!storeGuard.refresh()))return showConflict();
    if(!edit()&&!['analyze'].includes(submit))return toast('当前模拟身份没有维护权限。');
    let value;
    if(submit==='save-api')value=API.saveConfig(state,app().id,{enabled:data.enabled==='on',operations:new FormData(form).getAll('operation')});
    if(submit==='save-flow'||submit==='save-form'){
      if(!app())return result({ok:false,errors:['请先创建或进入业务应用。']});
      const flow=submit==='save-flow',draft=flow?R.gatherFlow(form,resourceDefinitions(),ui.resourceDraft):R.gatherForm(form,resourceDefinitions(),ui.resourceDraft);
      value=flow?M.saveFlow(state,app().id,draft,form.dataset.resource):M.saveForm(state,app().id,draft,form.dataset.resource);
      if(result(value,'应用'+(flow?'流程':'表单')+'草稿已保存，独立 ID 保持不变。')){close(true);if(flow)ui.flowId=value.id;else ui.formId=value.id;route(flow?'flows':'forms');}return;
    }
    if(submit==='publish-flow'||submit==='publish-form'){
      const flow=submit==='publish-flow',id=form.dataset.resource;
      value=flow?M.publishFlow(state,app().id,id,data.scope):M.publishForm(state,app().id,id,data.scope);
      if(value.ok){const draft=M.clone(app().draft),property=flow?'flowRefs':'formRefs',idField=flow?'flowId':'formId';draft[property]=(draft[property]||[]).filter(ref=>ref[idField]!==id);draft[property].push({[idField]:id,version:value.version});const saved=M.saveDraft(state,app().id,draft);if(!saved.ok)value=saved;}
      if(result(value,'应用资源已发布为固定版本并加入应用草稿；应用需另行发布。')){close(true);route(flow?'flows':'forms');}return;
    }
    if(submit==='create-app'){value=M.createApp(state,data);if(result(value,'应用草稿已模拟创建。')){close(true);route('overview',value.id);}return;}
    if(submit==='save-app'){const draft={...M.clone(app().draft),name:data.name,audience:data.audience,purpose:data.purpose,ai:data.ai};value=M.saveDraft(state,app().id,draft);}
    if(submit==='save-refs'){const selected=new FormData(form).getAll('ref');const draft=M.clone(app().draft);draft.refs=publishedDefinitions().filter(r=>selected.includes(r.kind+':'+r.id)).map(({properties,...r})=>r);value=M.saveDraft(state,app().id,draft);}
    if(submit==='save-page'){const draft=M.clone(app().draft),existing=draft.pages.find(p=>p.id===form.dataset.id);if(existing){existing.name=data.name;existing.type=data.type;}else{const p={id:'page-'+Date.now(),name:data.name,type:data.type,components:data.type==='form'?['表单','业务动作']:['对象列表','业务动作']};draft.pages.push(p);ui.pageId=p.id;}value=M.saveDraft(state,app().id,draft);}
    if(submit==='save-exception'){if(!data.note?.trim())return result({ok:false,errors:['请填写取值核对意见。']});state.records.find(r=>r.id===form.dataset.id).exceptionNote=data.note.trim();value={ok:true};}
    if(submit==='propose-action'){const task=form.dataset.task&&state.tasks.find(t=>t.id===form.dataset.task);if(form.dataset.task&&(!task||task.status!=='进行中'||task.appId!==app().id))return result({ok:false,errors:['关联业务任务已经结束或不属于当前应用，不能发起流程动作。']});value=M.proposeAction(state,{appId:app().id,recordId:data.kind==='create'?'':form.dataset.record,kind:data.kind,origin:form.dataset.origin,params:{name:data.name,status:data.status,amount:Number(data.amount)},policy:data.policy,target:data.kind==='create'?'平台内记录':data.target});if(value.ok!==false&&task){value.taskId=task.id;task.actionId=value.id;}if(result(value,'动作请求与任务关联已保存，尚未实施业务改变。')){close(true);render();actionDetail(value.id);}return;}
    if(submit==='analyze'){if(!data.question?.trim())return result({ok:false,errors:['请填写业务问题。']});ui.analysis={appId:ui.appId,question:data.question,method:data.method,scope:data.scope,time:new Date().toISOString(),evidence:{refs:M.clone(activeRelease(app())?.snapshot.refs||[]),ai:activeRelease(app())?.snapshot.ai||''}};state.analysis=ui.analysis;if(!persist('分析候选与依据已保存在当前浏览器。'))return;close(true);route('analysis');toast('模拟智能分析已返回候选，业务事实未改变。');return;}
    if(submit==='task-new'){const ref=activeRelease(app())?.snapshot.flowRefs.find(r=>r.flowId===data.flowId);value=M.startTask(state,{appId:app().id,...data,flowVersion:ref?.version});if(result(value,'业务任务已模拟启动，流程版本已固定。')){close(true);route('tasks');taskDetail(value.id);}return;}
    if(submit==='migrate'){const impact=M.migrationImpact(state,form.dataset.id,data.targetVersion,data.position);if(!impact.ok)return result(impact);value=M.migrateTask(state,form.dataset.id,data.targetVersion,data.position,data.scenario);if(result(value,'任务版本已模拟迁移，历史操作继续保留。')){close(true);render();taskDetail(form.dataset.id);}return;}
    if(submit==='publish')value=M.publish(state,app().id,data.scope);
    if(submit==='feedback'){value=M.addFeedback(state,{appId:app().id,taskId:data.taskId,body:data.body,center:data.center});if(result(value,'协作意见已模拟保存，仅记录在当前浏览器。')){close(true);route('collaboration');}return;}
    if(result(value,submit==='publish'?'应用版本已模拟发布。':'草稿已模拟保存。')){close(true);render();}
  });
  $('app-dialog').addEventListener('input',event=>{if(event.target.closest('#app-form')){ui.dirty=true;captureFormBuffer();}});
  $('app-dialog').addEventListener('change',event=>{if(event.target.closest('#app-form')){ui.dirty=true;captureFormBuffer();}});
  $('app-dialog').addEventListener('cancel',event=>{event.preventDefault();close();});
  $('app-dialog').addEventListener('keydown',event=>{
    if(event.key!=='Tab')return;
    const controls=[...$('app-dialog').querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter(control=>control.offsetParent!==null);
    if(!controls.length)return;
    if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1).focus();}
    else if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0].focus();}
  });
  window.addEventListener('beforeunload',event=>{if(ui.dirty){event.preventDefault();event.returnValue='';}});
  window.addEventListener('hashchange',()=>{readHash();render();});
  if(embedded&&!routeError)ui.route=savedContext?.route==='api'&&embed.route.page==='APP-01'?'api':embed.appRoutes[embed.route.page]||'overview';
  else if(!embedded)readHash();
  if(embedded&&location.hash)readHash();
  embed?.registerDirtyCheck(()=>ui.dirty||staleForm);
  render();restoreFormBuffer();
})();
