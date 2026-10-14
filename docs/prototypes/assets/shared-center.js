(() => {
  'use strict';
  const S=window.SharedState,V=window.SharedViews,embed=window.DshEmbed,KEY='metaontoos-shared-center-v1';
  const aiLink=document.querySelector('.center-nav a[href="index.html#AI"]');
  if(aiLink)aiLink.href=embed?.enabled?embed.urlFor('ai-center.html','AI','AI-05').href:'ai-center.html';
  const $=id=>document.getElementById(id), copy=v=>JSON.parse(JSON.stringify(v));
  const modulePages={'SHARED-01':'members','SHARED-02':'roles','SHARED-03':'policies','SHARED-04':'credentials','SHARED-05':'settings'};
  const collections={member:'users',group:'groups',actor:'actors',role:'roles',policy:'policies',credential:'credentials'};
  const defaults={users:'user-lin',groups:'group-business',actors:'agent-assistant',roles:'role-reader',policies:'policy-crm',credentials:'credential-crm'};
  let baseline=null,state=S.createDemo(),modal=null,pendingNavigation=null,stale=false;
  const ui={page:'members',tab:'members',selected:'user-lin',search:'',role:'admin',scene:'normal',centre:'AI',loadError:''};
  function valid(s){return s?.schemaVersion===1&&Number.isInteger(s.revision)&&['users','groups','actors','roles','policies','credentials','changes','resources'].every(k=>Array.isArray(s[k]))&&s.identity?.effective&&s.settings?.effective&&window.SharedDsh.validate(s.dsh?.draft).ok&&window.SharedDsh.validate(s.dsh?.effective).ok;}
  function read(){try{const raw=localStorage.getItem(KEY),s=raw?S.normalize(JSON.parse(raw)):S.createDemo();if(!valid(s))throw new Error('保存的示例格式不完整');return {raw,state:s};}catch(error){return {error:'无法读取本地示例：'+error.message};}}
  const loaded=read();if(loaded.error)ui.loadError=loaded.error;else{baseline=loaded.raw;state=loaded.state;}
  let routeError=embed?.enabled?(embed.route.error||(embed.route.center!=='SHARED'?'请求页面不属于共享配置中心。':'')):'';
  if(embed?.enabled&&!routeError){if(modulePages[embed.route.page])ui.page=modulePages[embed.route.page];else ui.page=embed.route.page==='SHARED-07'?'deferred-ops':'deferred-audit';}
  else if(!embed?.enabled){const [page,tab]=location.hash.slice(1).split('/');if(V.topics[page])ui.page=page;if(['members','groups','identity','actors'].includes(tab))ui.tab=tab;}
  function collection(){return ui.page==='members'?({members:'users',groups:'groups',actors:'actors'}[ui.tab]||'users'):ui.page;}
  function rows(){return Array.isArray(state[collection()])?state[collection()]:[];}
  function selectDefault(){const c=collection(),items=rows();ui.selected=items.find(x=>x.id===defaults[c])?.id||items[0]?.id||'';}
  selectDefault();
  if(embed?.enabled&&!routeError){const views=new URLSearchParams(location.search);if(views.has('view')){if(views.getAll('view').length!==1||views.get('view')!=='dsh'||embed.route.page!=='SHARED-05')routeError='此工作主题不属于请求页面。';else ui.page='dsh';}}
  function feedback(message,error=false){$('shared-feedback').textContent=message;$('shared-feedback').classList.toggle('error',error);$('shared-feedback').hidden=false;}
  function formError(message,conflict=false){const el=$('shared-dialog-error');el.replaceChildren(document.createTextNode(message));el.hidden=false;if(conflict){const button=document.createElement('button');button.className='button';button.dataset.act='reload-preserve';button.textContent='重新读取并保留输入';el.append(button);}}
  function saveState(next){try{const current=localStorage.getItem(KEY);if(stale||current!==baseline){stale=true;formError('其他页面已修改共享配置。当前输入保留，请重新读取并核对后保存。',true);return false;}const raw=JSON.stringify(next);localStorage.setItem(KEY,raw);baseline=raw;state=next;return true;}catch(error){formError('本地保存失败，原配置与输入保留：'+error.message);return false;}}
  function run(action,p={}){
    if(ui.loadError){formError('先恢复本地示例后再修改。');return false;}
    const result=S.dispatch(state,action,p,{role:ui.role,saveFailure:ui.scene==='saveFailure',applyFailure:ui.scene==='applyFailure'});
    if(!result.ok){formError(result.message);return false;}if(!saveState(result.state))return false;
    const id=result.id;if(id&&rows().some(x=>x.id===id))ui.selected=id;else if(!rows().some(x=>x.id===ui.selected))selectDefault();
    close(true);render();feedback(result.message);return true;
  }
  function render(){
    $('shared-nav').innerHTML=Object.entries(V.topics).map(([id,[name]])=>`<button class="${ui.page===id?'active':''}" data-page="${id}"${ui.page===id?' aria-current="page"':''}>${V.icon(id)}${name}</button>`).join('');
    const [title,description]=V.topics[ui.page]||['共享配置','首版范围与后续工作'];$('shared-title').textContent=title;$('shared-description').textContent=description;$('breadcrumb').textContent='共享配置 / '+title;
    const readonly=ui.role==='viewer';
    let actions=V.btn('权限试算','simulate');
    if(ui.page==='dsh')actions=V.btn('功能试算','dsh-check')+V.btn('核对并生效','dsh-apply','','',readonly||!window.SharedDsh.diff(state.dsh).length,true);
    else if(ui.page==='settings')actions=V.btn('核对并生效','apply','','settings',readonly||!V.hasDraft(state.settings))+V.btn('编辑公共参数','edit','','settings',readonly,true);
    else if(V.topics[ui.page]){const kind=ui.page==='members'?({members:'member',groups:'group',actors:'actor'}[ui.tab]):({roles:'role',policies:'policy',credentials:'credential'}[ui.page]);if(kind)actions+=V.btn(({member:'添加成员',group:'创建用户组',actor:'创建执行身份',role:'创建角色',policy:'创建策略',credential:'添加凭据引用'}[kind]),'new','',kind,readonly,true);}
    $('shared-actions').innerHTML=actions;$('demo-role').value=ui.role;$('demo-scene').value=ui.scene;
    if(routeError){$('shared-content').innerHTML=`<div class="shared-route-error" role="alert"><h2>无法打开请求的共享配置页面</h2><p>${V.esc(routeError)}</p>${V.btn('返回成员目录','retry')}</div>`;return;}
    if(ui.loadError){$('shared-content').innerHTML=V.empty('本地示例读取失败',ui.loadError)+V.btn('恢复共享示例','reset');return;}
    if(ui.page.startsWith('deferred')){$('shared-content').innerHTML=V.empty(ui.page==='deferred-ops'?'公共运维暂缓':'公共审计工作台留待后续','首版聚焦身份、授权、凭据与公共参数。配置操作保留必要的本地变更记录。')+V.btn('返回成员目录','retry');return;}
    if(embed?.enabled){embed.sync('SHARED',ui.page==='dsh'?'SHARED-05':Object.entries(modulePages).find(([,p])=>p===ui.page)[0]);if(ui.page==='dsh'){const url=new URL(location.href);url.searchParams.set('view','dsh');history.replaceState(null,'',url);}}
    else history.replaceState(null,'','#'+ui.page+(ui.page==='members'?'/'+ui.tab:''));
    $('shared-content').innerHTML=V.render(state,ui);
  }
  function open(title,html,data){if(modal)return;modal={dirty:false,trigger:document.activeElement,...data};$('shared-dialog-title').textContent=title;$('shared-dialog-body').innerHTML=html;$('shared-dialog-error').hidden=true;$('shared-dialog').showModal();document.body.classList.add('modal-open');$('shared-dialog').querySelector('input:not([type=checkbox]),select,button')?.focus();}
  function edit(kind,id){const result=V.form(state,kind,id);open(result.title,result.html,{kind,id,mutation:!['simulate','identity-test','credential-test','dsh-check'].includes(kind)});}
  function close(force=false){if(modal?.dirty&&!force){$('shared-discard').showModal();return false;}const trigger=modal?.trigger;modal=null;stale=false;$('shared-dialog').close();if($('shared-discard').open)$('shared-discard').close();document.body.classList.remove('modal-open');if(embed?.enabled)embed.writeBuffer('SHARED',null);if(trigger?.isConnected)trigger.focus();return true;}
  function formValues(form){const data=new FormData(form),value=Object.fromEntries(data);for(const key of ['roleIds','groupIds','memberIds','actions','hiddenFields','subjectIds','resourceIds'])if(form.querySelector(`[name="${key}"]`))value[key]=data.getAll(key);return value;}
  function capture(){if(!modal?.mutation||!modal.dirty||!embed?.enabled||!$('shared-form'))return;embed.writeBuffer('SHARED',{kind:modal.kind,id:modal.id,values:formValues($('shared-form'))});}
  function confirmAction(title,operation,p,body){open(title,`${body}<div class="shared-form-footer">${V.btn('取消','close')}${V.btn('确认模拟操作','confirm','','',ui.role==='viewer',true)}</div>`,{operation,p,mutation:true});}
  function doAction(button){const a=button.dataset.act,id=button.dataset.id,kind=button.dataset.kind;
    if(a==='select'){ui.selected=id;render();return;}
    if(a==='tab'){ui.tab=id;ui.search='';selectDefault();render();return;}
    if(a==='new'||a==='edit'){if(ui.role==='viewer')return feedback('只读身份不能修改配置。',true);edit(kind,id);return;}
    if(['simulate','identity-test','credential-test','dsh-check'].includes(a)){edit(a,id);return;}
    if(a==='dsh-toggle'){if(ui.role==='viewer')return feedback('只读身份不能修改配置。',true);const enabled=!state.dsh.draft[id];confirmAction('保存 dsh 功能草稿','dsh-save',{id,enabled},window.SharedDshViews.proposal(state.dsh,id,enabled));return;}
    if(a==='dsh-apply'){confirmAction('核对并模拟生效 dsh 功能','dsh-apply',{},window.SharedDshViews.apply(state.dsh));return;}
    if(a==='close'){close();return;}if(a==='keep-editing'){$('shared-discard').close();return;}
    if(a==='discard'){close(true);if(pendingNavigation){const next=pendingNavigation;pendingNavigation=null;location.href=next;}return;}
    if(a==='reload-preserve'){const r=read();if(r.error){formError(r.error);return;}state=r.state;baseline=r.raw;stale=false;ui.loadError='';if(modal?.operation==='dsh-save')$('shared-dialog-body').innerHTML=window.SharedDshViews.proposal(state.dsh,modal.p.id,modal.p.enabled)+`<div class="shared-form-footer">${V.btn('取消','close')}${V.btn('确认模拟操作','confirm','','',ui.role==='viewer',true)}</div>`;formError('已重新读取其他页面的配置。输入保留，请核对后再次保存。');return;}
    if(a==='retry'){routeError='';ui.page=ui.page.startsWith('deferred')?'members':ui.page;ui.scene='normal';render();return;}
    if(a==='reset'){confirmAction('重置共享配置示例','reset',{},V.hint('仅重置本页面成员、授权、凭据和参数；其他中心示例保留。'));return;}
    if(a==='confirm'){
      if(modal.operation==='reset'){if(ui.role==='viewer')return formError('只读身份不能重置配置');try{const next=S.createDemo(),raw=JSON.stringify(next);localStorage.setItem(KEY,raw);baseline=raw;state=next;ui.loadError='';ui.page='members';ui.tab='members';ui.scene='normal';ui.search='';selectDefault();close(true);render();feedback('共享配置示例已重置。');}catch(e){formError('重置失败，原示例保留。');}return;}
      run(modal.operation,modal.p);return;
    }
    if(a==='apply'){confirmAction('核对配置差异并模拟生效',kind+'-apply',{id},V.comparison(state,kind,id));return;}
    if(a==='rotate'){const item=state.credentials.find(c=>c.id===id);confirmAction('模拟轮换凭据引用','credential-rotate',{id},V.hint(`引用 ${item.name} 将从 v${item.version} 变为 v${item.version+1}。保留使用者和资源，责任中心收到待核对记录。`));return;}
    if(a==='expire'){confirmAction('模拟凭据失效','credential-status',{id,status:'expired'},V.hint('此引用变为失效状态，责任中心需要核对受影响的专业配置。'));return;}
    if(a==='ack'){confirmAction('责任中心模拟核对','credential-ack',{id,consumerId:kind},V.hint('本次操作只标记当前引用版本与状态已模拟核对，不表示真实服务已接收配置。'));return;}
    if(['status','delete'].includes(a)){
      const key=collections[kind],item=state[key].find(x=>x.id===id),prefix=kind==='member'?'user':kind;
      if(a==='delete')confirmAction('核对依赖并删除示例',prefix+'-delete',{id},V.hint('将删除“'+item.name+'”。存在分配、委托、消费者或确认引用时，系统阻止删除并显示原因。'));
      else {const status=item.status==='active'?'disabled':'active';confirmAction(status==='disabled'?'核对影响并停用':'核对配置并启用',prefix+'-status',{id,status},V.hint('“'+item.name+'”的状态变化参与下一次身份、授权或引用检查；变更会保留本地记录。'));}return;
    }
  }
  document.addEventListener('click',event=>{const nav=event.target.closest('[data-page]');if(nav){if(modal)return;ui.page=nav.dataset.page;ui.search='';routeError='';selectDefault();$('shared-feedback').hidden=true;render();return;}const button=event.target.closest('[data-act]');if(button&&!button.disabled){event.preventDefault();doAction(button);}const link=event.target.closest('a[href]');if(link&&modal?.dirty){event.preventDefault();pendingNavigation=link.href;$('shared-discard').showModal();}});
  document.addEventListener('submit',event=>{if(event.target.id!=='shared-form')return;event.preventDefault();const values=formValues(event.target),kind=modal.kind;
    if(kind==='simulate'){$('simulation-result').innerHTML=V.simulation(S.evaluate(state,{...values,amount:Number(values.amount)}),kind);return;}
    if(kind==='identity-test'){$('simulation-result').innerHTML=V.simulation(S.checkIdentity(state,{...values,sessionAgeMinutes:Number(values.sessionAgeMinutes)}),kind);return;}
    if(kind==='credential-test'){$('simulation-result').innerHTML=V.simulation(S.credentialCheck(state,{...values,id:modal.id}),kind);return;}
    if(kind==='dsh-check'){$('simulation-result').innerHTML=window.SharedDshViews.result(window.SharedDsh.check(state.dsh,{id:values.featureId,authorized:values.authorized==='allowed'}));return;}
    const payload={...values,id:modal.id};if(kind==='policy')payload.action='write';if(kind==='credential')payload.kind=values.fixture.replace('sample-','');
    run((kind==='member'?'user':kind)+'-save',payload);
  });
  document.addEventListener('input',event=>{if(event.target.closest('#shared-form')&&modal?.mutation){modal.dirty=true;capture();}if(event.target.id==='shared-search'){const input=event.target,pos=input.selectionStart;ui.search=input.value;render();$('shared-search').focus();$('shared-search').setSelectionRange(pos,pos);}});
  document.addEventListener('change',event=>{if(event.target.closest('#shared-form')&&modal?.mutation){
    if(modal.kind==='role'&&event.target.name==='resourceId'){const form=$('shared-form'),g=state.roles.find(r=>r.id===modal.id)?.draft.grants.find(g=>g.resourceId===event.target.value)||{actions:['read'],hiddenFields:[],recordScope:'all',effect:'allow'};for(const key of ['actions','hiddenFields'])for(const input of form.querySelectorAll(`[name="${key}"]`))input.checked=g[key].includes(input.value);form.elements.recordScope.value=g.recordScope;form.elements.effect.value=g.effect;}
    modal.dirty=true;capture();}if(event.target.id==='demo-role'){ui.role=event.target.value;render();}if(event.target.id==='demo-scene'){ui.scene=event.target.value;render();}if(event.target.id==='settings-centre'){ui.centre=event.target.value;render();}});
  $('shared-dialog').addEventListener('cancel',event=>{event.preventDefault();close();});$('shared-discard').addEventListener('cancel',event=>{event.preventDefault();$('shared-discard').close();});
  window.addEventListener('beforeunload',event=>{if(modal?.dirty){capture();event.preventDefault();event.returnValue='';}});
  window.addEventListener('storage',event=>{if(event.storageArea!==localStorage||(event.key!==KEY&&event.key!==null))return;if(modal?.mutation){stale=true;formError('其他页面已修改共享配置。当前输入保留，请重新读取并核对后保存。',true);return;}const r=read();if(r.error){ui.loadError=r.error;render();return;}state=r.state;baseline=r.raw;render();feedback('已重新读取其他页面保存的共享配置。');});
  if(embed?.enabled){embed.registerDirtyCheck(()=>Boolean(modal?.dirty));for(const a of document.querySelectorAll('.app-header a[href]')){const url=new URL(a.href),center=url.pathname.endsWith('data-center.html')?'DATA':url.pathname.endsWith('application-center.html')?'APP':url.pathname.endsWith('shared-center.html')?'SHARED':url.hash==='#AI'?'AI':'ONTO';a.href=embed.urlFor(url.pathname.split('/').at(-1),center,center==='ONTO'?'objects':center+'-01').href;}}
  window.SharedCenter=Object.freeze({getState:()=>copy(state),storageKey:KEY});
  render();
  if(embed?.enabled&&!routeError){const buffer=embed.readBuffer('SHARED');if(buffer&&['member','group','actor','role','policy','credential','settings','identity'].includes(buffer.kind)){edit(buffer.kind,buffer.id);for(const [key,value]of Object.entries(buffer.values||{})){for(const el of $('shared-form').querySelectorAll('[name="'+key+'"]')){if(el.type==='checkbox')el.checked=Array.isArray(value)&&value.includes(el.value);else el.value=value;}}modal.dirty=true;}}
})();
