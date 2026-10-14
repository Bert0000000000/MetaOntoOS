(function(){
  'use strict';
  const D=window.OntologyObjectDrafts,key='metaontoos-ontology-object-drafts-v1';
  const e=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]));
  const ordinal=['第一步','第二步','第三步','第四步'];
  let context,overlay,dialog,state,returnFocus,priorOverflow='',inertNodes=[];
  const writable=()=>['editor','no-publish'].includes(context.role());
  const button=(label,action,extra='',primary=false)=>`<button type='button' class='button ${primary?'primary':''}' data-create-action='${action}' ${extra}>${label}</button>`;
  const validRecord=draft=>draft&&typeof draft.id==='string'&&['draft','removed','completed'].includes(draft.status)&&draft.data&&typeof draft.data.id==='string'&&Array.isArray(draft.data.lifecycle)&&draft.data.lifecycle.every(value=>typeof value==='string')&&Array.isArray(draft.data.semanticRefs)&&draft.data.semanticRefs.every(ref=>ref&&typeof ref.semanticId==='string'&&typeof ref.version==='string')&&Number.isInteger(draft.revision)&&Number.isInteger(draft.step)&&Number.isInteger(draft.maxStep)&&draft.step>=1&&draft.step<=4&&draft.maxStep>=draft.step&&draft.maxStep<=4;
  function read(){
    try{const raw=localStorage.getItem(key);if(!raw)return D.createBox();const value=JSON.parse(raw);if(value?.schemaVersion===1&&Array.isArray(value.drafts)&&value.drafts.every(validRecord))return value;}catch(_){}
    return {...D.createBox(),unreadable:true};
  }
  const transferred=draft=>draft.completionRequested&&context.model().working.objects.some(object=>object.id===draft.data.id);
  const active=()=>read().drafts.filter(draft=>draft.status==='draft'&&!transferred(draft));
  function changed(){document.dispatchEvent(new CustomEvent('ontology-object-drafts-changed'));}
  function write(box){if(box.unreadable)return false;try{localStorage.setItem(key,JSON.stringify(box));changed();return true;}catch(_){return false;}}
  function mount(){
    if(overlay)return;
    overlay=document.createElement('div');overlay.id='object-creation-backdrop';overlay.className='object-creation-backdrop';overlay.hidden=true;
    overlay.innerHTML=`<section id='object-creation-drawer' class='drawer object-creation-drawer' role='dialog' aria-modal='true' aria-labelledby='object-creation-title' tabindex='-1'></section>`;
    document.body.append(overlay);dialog=overlay.firstElementChild;
    overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
    dialog.addEventListener('click',handle);
    dialog.addEventListener('input',event=>{if(event.target.closest('#object-creation-form'))saveCurrent();});
    dialog.addEventListener('change',event=>{if(event.target.closest('#object-creation-form'))saveCurrent();});
    dialog.addEventListener('submit',event=>{event.preventDefault();if(state?.view==='wizard')go(state.record.step+1);});
    document.addEventListener('keydown',event=>{
      if(overlay.hidden||document.querySelector('#confirm-dialog')?.open)return;
      if(event.key==='Escape'){event.preventDefault();close();return;}
      if(event.key!=='Tab')return;
      const nodes=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')].filter(node=>node.offsetParent!==null);
      if(!nodes.length){event.preventDefault();dialog.focus();return;}
      if(event.shiftKey&&(document.activeElement===nodes[0]||document.activeElement===dialog)){event.preventDefault();nodes.at(-1).focus();}
      else if(!event.shiftKey&&document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0].focus();}
    });
    window.addEventListener('beforeunload',event=>{if(hasUnsavedChanges()){event.preventDefault();event.returnValue='';}});
    window.addEventListener('storage',event=>{
      if(event.key!==key)return;changed();
      if(state?.view==='inbox')renderInbox();
      else if(state?.view==='wizard'&&!state.readonly){const latest=D.get(read(),state.record.id);if(latest?.revision!==state.record.revision){state.pending=true;state.errors=['此草稿已在另一页面更新，当前输入仍保留。可以另存为新草稿。'];paintSave();}}
    });
  }
  function show(){
    mount();
    if(overlay.hidden){returnFocus=document.activeElement;priorOverflow=document.body.style.overflow;inertNodes=[...document.querySelectorAll('.app-header,.app-layout,#drawer-backdrop')].map(node=>({node,inert:node.inert}));for(const item of inertNodes)item.node.inert=true;}
    overlay.hidden=false;document.body.style.overflow='hidden';
  }
  function hide(){
    overlay.hidden=true;dialog.replaceChildren();state=null;document.body.style.overflow=priorOverflow;
    for(const item of inertNodes)item.node.inert=item.inert;inertNodes=[];
    if(returnFocus?.isConnected)returnFocus.focus();returnFocus=null;
  }
  function capture(){
    if(state?.view!=='wizard'||state.readonly)return;
    const form=dialog.querySelector('#object-creation-form');if(!form)return;
    for(const name of ['name','key','description','parentId','identifier']){const control=form.elements.namedItem(name);if(control)state.record.data[name]=control.value;}
    const lifecycle=form.elements.namedItem('lifecycle');if(lifecycle)state.record.data.lifecycle=lifecycle.value.split(/[,，;；\n]+/).map(value=>value.trim()).filter(Boolean);
    if(form.querySelector('[data-semantic-list]'))state.record.data.semanticRefs=[...form.querySelectorAll('[data-semantic-id]:checked')].map(control=>({semanticId:control.dataset.semanticId,version:[...form.querySelectorAll('[data-version-for]')].find(select=>select.dataset.versionFor===control.dataset.semanticId).value}));
  }
  function paintSave(){
    if(!state)return;
    const status=dialog.querySelector('#creation-save-state'),errors=dialog.querySelector('#creation-errors');
    if(status){status.textContent=state.readonly?'只读查看':state.pending?'暂未保存，当前输入已保留':'已自动保存至草稿箱';status.classList.toggle('failed',!!state.pending);}
    if(errors){errors.hidden=!state.errors?.length;const content=(state.errors||[]).map(error=>`<p>${e(error)}</p>`).join('')+(state.pending?button('另存为新草稿','save-copy'):'');if(errors.dataset.content!==content){errors.innerHTML=content;errors.dataset.content=content;}}
  }
  function saveCurrent(){
    if(state?.view!=='wizard'||state.readonly)return true;
    capture();const box=read();if(box.unreadable){state.pending=true;state.errors=['创建草稿箱暂不可读取，当前输入与原有草稿仍保留。'];paintSave();return false;}const result=D.save(box,state.record,state.record.revision,context.role());
    if(!result.ok){state.pending=true;state.errors=result.errors;paintSave();return false;}
    if(!write(box)){state.pending=true;state.errors=['草稿暂未保存。请重新保存，当前填写内容仍保留在页面中。'];paintSave();return false;}
    state.record=result.draft;state.pending=false;state.errors=[];paintSave();return true;
  }
  async function close(){if(state?.view==='wizard'&&!saveCurrent())return false;hide();return true;}
  function start(preset={}){
    if(!writable())return context.toast('当前模拟身份只允许查看创建草稿。');
    const record=D.makeDraft(preset);state={view:'wizard',record,readonly:false,pending:false,errors:[],modelBaseline:context.modelSignature()};
    const box=read(),result=D.save(box,record,0,context.role());
    if(result.ok&&write(box))state.record=result.draft;else{state.pending=true;state.errors=['草稿暂未保存。填写内容会保留在当前页面，请重试保存。'];}
    show();renderWizard();
  }
  function resume(id){
    const record=D.get(read(),id);if(record?.status!=='draft')return context.toast('该创建草稿已离开草稿箱。');
    state={view:'wizard',record:D.clone(record),readonly:!writable(),pending:false,errors:[],modelBaseline:context.modelSignature()};show();renderWizard();
  }
  function inbox(){state={view:'inbox',tab:'draft',search:''};show();renderInbox();}
  function header(title,subtitle){return `<header class='drawer-header creation-header'><div><span class='eyebrow'>本体中心 · 示例原型</span><h2 id='object-creation-title'>${e(title)}</h2><p>${e(subtitle)}</p></div><button type='button' class='button quiet' data-create-action='close' aria-label='关闭创建抽屉'>✕</button></header>`;}
  function field(name,label,value,textarea=false,help=''){
    const readonly=state.readonly?'disabled':'';
    return `<label class='creation-field ${textarea?'full':''}'><span>${e(label)}</span>${textarea?`<textarea class='textarea' name='${name}' ${readonly}>${e(value)}</textarea>`:`<input class='input' name='${name}' value='${e(value)}' ${readonly}>`}${help?`<small>${e(help)}</small>`:''}</label>`;
  }
  function semanticChoice(item,ref){
    const id=item?.id||ref.semanticId,versions=item?.versions||[],snapshot=versions.at(-1)?.snapshot,name=snapshot?.name||item?.draft?.name||'不可用的语义引用',pinned=ref?.version||versions.at(-1)?.version;
    const missing=!!ref&&!versions.some(version=>version.version===ref.version),disabled=state.readonly?'disabled':'';
    return `<div class='creation-semantic-row'><label><input type='checkbox' data-semantic-id='${e(id)}' ${ref?'checked':''} ${disabled}><span><strong>${e(name)}</strong><small>${e(missing?'引用版本已不可用，请重新选择版本或取消关联。':snapshot?.definition||'')}</small></span></label><select class='select' aria-label='${e(name)}的引用版本' data-version-for='${e(id)}' ${state.readonly||!versions.length?'disabled':''}>${missing?`<option value='${e(ref.version)}' selected>v${e(ref.version)} · 不可用</option>`:''}${versions.slice().reverse().map(version=>`<option value='${e(version.version)}' ${version.version===pinned?'selected':''}>v${e(version.version)}</option>`).join('')}</select></div>`;
  }
  function stepContent(){
    const data=state.record.data,model=context.model(),disabled=state.readonly?'disabled':'';
    if(state.record.step===1)return `<h3>描述这个业务对象</h3><p class='creation-description'>给对象一个清楚的名称、唯一标识和业务说明。</p><div class='creation-fields'>${field('name','对象名称 *',data.name,false,'例如：设备、业务事项或业务伙伴')}${field('key','对象标识 *',data.key,false,'唯一的业务对象编码，例如 equipment 或设备编号')}${field('description','业务说明',data.description,true)}</div>`;
    if(state.record.step===2){const hierarchy=window.OntologyState.objectHierarchy(model);return `<h3>确定组织位置和对象身份</h3><p class='creation-description'>选择上级对象，并说明如何统一识别这个对象。</p><div class='creation-fields'><label class='creation-field full'><span>上级对象</span><select class='select' name='parentId' ${disabled}><option value=''>无上级，创建为根对象</option>${hierarchy.filter(node=>node.id!==data.id).map(node=>{const object=model.working.objects.find(object=>object.id===node.id);return `<option value='${e(node.id)}' ${node.id===data.parentId?'selected':''}>${e('　'.repeat(node.depth)+object.name)}</option>`;}).join('')}${data.parentId&&!model.working.objects.some(object=>object.id===data.parentId)?`<option value='${e(data.parentId)}' selected>上级对象已不可用，请重新选择</option>`:''}</select><small>上级用于父子组织，属性和动作分别维护。</small></label>${field('identifier','对象身份说明 *',data.identifier,true,'例如：以设备编号作为统一对象标识')}</div>`;}
    if(state.record.step===3){const items=model.semantics.items.filter(item=>item.versions.length),missing=data.semanticRefs.filter(ref=>!items.some(item=>item.id===ref.semanticId));return `<h3>定义生命周期与关联语义</h3><p class='creation-description'>可以在这里定义状态、关联已发布语义，也可以在对象工作台继续维护。</p><div class='creation-fields'>${field('lifecycle','生命周期状态',data.lifecycle.join('，'),false,'多个状态用逗号分隔；例如：有效，停用')}</div><h4>关联语义 <small>可选 · 按固定发布版本引用</small></h4><div class='creation-semantics' data-semantic-list>${items.map(item=>semanticChoice(item,data.semanticRefs.find(ref=>ref.semanticId===item.id))).join('')+missing.map(ref=>semanticChoice(model.semantics.items.find(item=>item.id===ref.semanticId),ref)).join('')||'<p class=muted>尚无可引用的已发布语义。</p>'}</div>`;}
    const parent=model.working.objects.find(object=>object.id===data.parentId),rows=[['对象名称',data.name],['对象标识',data.key],['业务说明',data.description||'暂未填写'],['上级对象',parent?.name|| (data.parentId?'上级对象已不可用':'根对象')],['对象身份',data.identifier]];
    const issues=D.issues(state.record,model);
    return `<h3>核对本体对象</h3><p class='creation-description'>完成后加入对象目录，并作为模型草稿继续维护属性、关系、动作和来源绑定。</p>${issues.length?`<div class='alert warning'>${issues.map(issue=>`<p>${e(issue)}</p>`).join('')}</div>`:`<div class='alert success'>创建信息核对通过，可以完成创建。</div>`}<dl class='creation-review'>${rows.map(([label,value])=>`<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`).join('')}<div><dt>生命周期</dt><dd>${data.lifecycle.map(value=>`<span class='badge neutral'>${e(value)}</span>`).join(' ')||'暂未设置'}</dd></div><div><dt>关联语义</dt><dd>${data.semanticRefs.map(ref=>{const item=model.semantics.items.find(item=>item.id===ref.semanticId),snapshot=item?.versions.find(version=>version.version===ref.version)?.snapshot;return `<span class='badge neutral'>${e(snapshot?.name||'语义引用待核对')} · v${e(ref.version)}</span>`;}).join(' ')||'暂未关联'}</dd></div></dl><div class='creation-completion-note'>完成创建后，使用原有的“核对与发布”流程发布模型。</div>`;
  }
  function renderWizard(){
    const record=state.record,step=record.step;
    dialog.innerHTML=header(state.readonly?'查看本体对象创建草稿':'创建本体对象','四步完成对象定义，填写内容自动保存至创建草稿箱。')+`<nav class='creation-steps' aria-label='本体对象创建步骤'>${D.steps.map((name,index)=>`<button type='button' class='creation-step ${index+1===step?'current':''} ${index+1<step?'visited':''}' data-create-action='step' data-step='${index+1}' ${index+1>record.maxStep?'disabled':''} ${index+1===step?`aria-current='step'`:''}><span>${index+1<step?'✓':index+1}</span><strong>${ordinal[index]}<small>${name}</small></strong></button>`).join('')}</nav><div class='drawer-body creation-body'><div class='creation-content'><div id='creation-errors' class='alert error' role='alert' hidden></div><form id='object-creation-form'>${stepContent()}</form></div></div><footer class='drawer-footer creation-footer'><span id='creation-save-state' class='creation-save-state' role='status' aria-live='polite'></span><div class='creation-footer-actions'>${button(state.readonly?'返回草稿箱':'保存并返回草稿箱','inbox')}${step>1?button('上一步','step',`data-step='${step-1}'`):''}${step<4?button('下一步','step',`data-step='${step+1}' ${state.readonly&&step+1>record.maxStep?'disabled':''}`,true):button('完成创建并进入目录','complete',state.readonly?'disabled':'',true)}</div></footer>`;
    paintSave();dialog.querySelector('[data-create-action=close]').focus();
  }
  function renderInbox(){
    const model=context.model(),box=read(),drafts=box.drafts.filter(draft=>draft.status=== (state.tab==='removed'?'removed':'draft')&&(state.tab==='removed'||!transferred(draft))).filter(draft=>(draft.data.name+' '+draft.data.key).toLowerCase().includes(state.search.toLowerCase())).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    dialog.innerHTML=header('本体对象创建草稿箱','继续未完成的对象创建，已移除的草稿可以恢复。')+`<div class='drawer-body creation-body'><div class='creation-inbox'><div class='creation-inbox-toolbar'><div class='creation-inbox-tabs'>${button('待完成（'+active().length+'）','inbox-tab',`data-tab='draft' ${state.tab==='draft'?`aria-current='page'`:''}`)}${button('已移除','inbox-tab',`data-tab='removed' ${state.tab==='removed'?`aria-current='page'`:''}`)}</div><div>${button('＋ 创建本体对象','new',writable()&&!box.unreadable?'':'disabled',true)}</div></div>${box.unreadable?`<div class='alert error' role='alert'>创建草稿箱暂不可读取，原有内容保持保留。</div>`:''}<label class='creation-inbox-search'><span class='sr-only'>搜索创建草稿</span><input class='input' id='creation-inbox-search' value='${e(state.search)}' placeholder='搜索对象名称或标识'></label><div class='creation-draft-list'>${drafts.map(draft=>`<article class='creation-draft-card' data-draft-id='${e(draft.id)}'><div><strong>${e(draft.data.name||'未命名本体对象')}</strong><span class='badge draft'>${state.tab==='removed'?'已移除':'创建草稿'}</span><p>${e(draft.data.key||'对象标识待填写')} · ${ordinal[draft.step-1]} / ${D.steps[draft.step-1]}</p><small>保存时间：${new Date(draft.updatedAt).toLocaleString('zh-CN',{hour12:false})}</small></div><div class='creation-draft-actions'>${state.tab==='removed'?button('恢复草稿','restore',`data-id='${e(draft.id)}' ${writable()?'':'disabled'}`):button(writable()?'继续创建':'查看草稿','resume',`data-id='${e(draft.id)}'`,true)+button('移出草稿箱','remove',`data-id='${e(draft.id)}' ${writable()?'':'disabled'}`)}</div></article>`).join('')||(box.unreadable?'':`<div class='creation-inbox-empty'><span>◇</span><h3>${state.search?'没有匹配的创建草稿':state.tab==='removed'?'暂无已移除草稿':'草稿箱为空'}</h3><p>未完成的对象创建会保存到这里。</p></div>`)}</div></div></div><footer class='drawer-footer creation-footer'><span class='muted'>示例原型 · 本地创建草稿</span>${button('关闭草稿箱','close')}</footer>`;
    dialog.querySelector('#creation-inbox-search').addEventListener('input',event=>{const value=event.target.value;state.search=value;renderInbox();const input=dialog.querySelector('#creation-inbox-search');input.focus();input.setSelectionRange(value.length,value.length);});
    dialog.querySelector('[data-create-action=close]').focus();
  }
  function go(step){
    if(state.readonly){if(step>=1&&step<=state.record.maxStep){state.record.step=step;renderWizard();}return;}
    if(!saveCurrent())return;
    const box=read(),result=D.go(box,state.record.id,step,state.record.revision,context.model(),context.role());
    if(!result.ok){state.errors=result.errors;paintSave();return;}
    if(!write(box)){state.pending=true;state.errors=['步骤暂未保存，请重试。'];paintSave();return;}
    state.record=result.draft;state.errors=[];renderWizard();
  }
  function saveCopy(){
    if(!writable())return;capture();const record=D.makeDraft({parentId:state.record.data.parentId});record.data={...D.clone(state.record.data),id:record.data.id};
    const box=read(),result=D.save(box,record,0,context.role());if(!result.ok||!write(box))return context.toast('副本暂未保存，当前输入仍保留。');
    state={view:'wizard',record:result.draft,readonly:false,pending:false,errors:[],modelBaseline:context.modelSignature()};renderWizard();
  }
  async function complete(){
    if(!writable()||!saveCurrent())return;
    const box=read(),result=D.requestCompletion(box,state.record.id,state.record.revision,context.model(),context.role());
    if(!result.ok){state.errors=result.errors;paintSave();return;}
    if(!write(box)){state.pending=true;state.errors=['创建核对暂未保存，请重试。'];paintSave();return;}
    state.record=result.draft;
    const created=context.commitObject(result.data,state.modelBaseline);
    if(!created.ok){state.errors=created.errors;if(Object.hasOwn(created,'modelBaseline')){state.modelBaseline=created.modelBaseline;renderWizard();}else paintSave();return;}
    const latest=read();D.complete(latest,state.record.id,created.id);const archived=write(latest);
    hide();context.onCreated(created.id);changed();
    if(!archived)context.toast('对象已加入目录；创建草稿归档暂未保存，下次进入时会核对已创建对象。');
  }
  async function handle(event){
    const target=event.target.closest('[data-create-action]');if(!target||target.disabled)return;
    const action=target.dataset.createAction;
    if(action==='close')return close();
    if(action==='new')return start();
    if(action==='resume')return resume(target.dataset.id);
    if(action==='step')return go(Number(target.dataset.step));
    if(action==='save-copy')return saveCopy();
    if(action==='complete')return complete();
    if(action==='inbox'){if(saveCurrent())inbox();return;}
    if(action==='inbox-tab'){state.tab=target.dataset.tab;renderInbox();return;}
    if(action==='remove'||action==='restore'){
      if(!writable())return;
      if(action==='remove'&&await context.confirm('移出创建草稿箱','草稿保留在“已移除”中，可以恢复。')!=='yes')return;
      const box=read(),draft=D.get(box,target.dataset.id),result=action==='remove'?D.moveToRemoved(box,draft.id,draft.revision,context.role()):D.restore(box,draft.id,context.role());
      if(!result.ok)return context.toast(result.errors.join(' '));if(!write(box))return context.toast('草稿状态暂未保存，请重试。');renderInbox();
    }
  }
  function initialize(value){context=value;mount();}
  function hasUnsavedChanges(){return !!state&&state.view==='wizard'&&!state.readonly&&!!state.pending;}
  window.OntologyObjectCreation={initialize,start,inbox,count:()=>read().unreadable?'—':active().length,hasUnsavedChanges,storageKey:key};
})();
