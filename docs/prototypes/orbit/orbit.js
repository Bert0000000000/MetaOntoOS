/* Independent effect study. No model writes, record access, or production calls. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const app = $('orbit-app'), stage = $('graph-stage'), shell = $('stage-shell');
  const canvas = $('network-canvas'), ctx = canvas.getContext('2d');
  const escape = value => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const tau = Math.PI * 2;
  // Fictional model used only in this visual study. All counts derive from it.
  const definitions = [
    ['partner','业务伙伴','', '组织或个人参与企业业务的共同对象'],
    ['customer','客户','partner','购买企业产品或服务的业务伙伴'],
    ['supplier','供应商','partner','提供材料、产品或服务的业务伙伴'],
    ['employee','员工','partner','在企业中承担岗位与业务职责的人员'],
    ['service_provider','服务商','partner','为企业提供专业服务的业务伙伴'],
    ['work_item','业务事项','','企业业务中可识别、可协作的业务事项'],
    ['order','订单','work_item','约定产品或服务交付的业务事项'],
    ['sales_order','销售订单','order','向客户提供产品或服务的订单'],
    ['purchase_order','采购订单','order','向供应商采购的订单'],
    ['contract','合同','work_item','约定业务权利义务的事项'],
    ['project','项目','work_item','为特定目标组织的一组业务工作'],
    ['task','任务','work_item','可分配与跟进的业务工作'],
    ['invoice','发票','work_item','与业务结算关联的票据事项'],
    ['resource','业务资源','','在业务中使用、配置与交付的资源'],
    ['product','产品','resource','企业向外部提供的产品或服务'],
    ['material','物料','resource','用于生产或交付的材料'],
    ['equipment','设备','resource','支撑业务活动的设备资源'],
    ['production_equipment','生产设备','equipment','用于生产活动的设备'],
    ['office_equipment','办公设备','equipment','用于办公活动的设备'],
    ['document','业务文档','resource','业务活动相关的文档资源'],
    ['organization','组织','','企业业务参与者的组织单元'],
    ['company','公司','organization','独立开展企业业务的组织'],
    ['department','部门','organization','企业内承担特定职责的组织'],
    ['team','团队','organization','围绕业务目标组成的协作单元']
  ];
  const extraProperties = {
    customer:[['客户编码','customer_code','文本'],['客户等级','customer_level','枚举']],
    supplier:[['供应商编码','supplier_code','文本'],['服务范围','service_scope','文本']],
    employee:[['员工编号','employee_no','文本'],['入职日期','hire_date','日期']],
    service_provider:[['服务类别','service_type','枚举'],['联系邮箱','contact_email','文本']],
    sales_order:[['订单金额','amount','数值'],['交付日期','delivery_date','日期']],
    purchase_order:[['采购金额','amount','数值'],['预计到货日','arrival_date','日期']],
    contract:[['合同编号','contract_no','文本'],['签订日期','signed_at','日期']],
    project:[['计划开始日','start_date','日期'],['计划结束日','end_date','日期']],
    task:[['优先级','priority','枚举'],['到期时间','due_at','日期时间']],
    invoice:[['发票号码','invoice_no','文本'],['开票金额','amount','数值']],
    product:[['产品编码','product_code','文本'],['参考单价','unit_price','数值']],
    material:[['物料编码','material_code','文本'],['计量单位','unit','枚举']],
    production_equipment:[['设备编码','equipment_code','文本'],['运行状态','run_status','枚举']],
    office_equipment:[['资产编码','asset_code','文本'],['购置日期','purchased_at','日期']],
    document:[['文档类型','document_type','枚举'],['文件引用','file_ref','引用']],
    company:[['统一信用代码','credit_code','文本'],['注册地区','region','文本']],
    department:[['部门编码','department_code','文本'],['职责范围','responsibility','文本']],
    team:[['团队编码','team_code','文本'],['协作目标','goal','文本']]
  };
  const sampleObjects = definitions.map(([id,name,parentId,description],index) => ({
    id, key:id, name, parentId, description, index,
    lifecycle:['active','inactive'],
    properties:[['统一标识','id','文本'],['名称','name','文本'],['状态','status','枚举'],...(extraProperties[id] || [])].map(([name,key,type],i) => ({id:key,name,key,type,required:i<2,identifier:i===0})),
  }));
  const input=window.MetaOntoOSOrbitInput;
  const modelReady=!input||input.status==='ready';
  const objects=input?(Array.isArray(input.objects)?input.objects:[]):sampleObjects;
  const byId = new Map(objects.map(object => [object.id,object]));
  const children = id => objects.filter(object => object.parentId===id);
  const roots = objects.filter(object => !object.parentId);
  const hierarchy = objects.filter(object => object.parentId).map(object => ({a:object.parentId,b:object.id,type:'hierarchy'}));
  const sampleRelations = [
    ['customer','sales_order','发起'],['supplier','purchase_order','承接'],['sales_order','product','交付'],
    ['purchase_order','material','采购'],['production_equipment','material','使用'],['employee','task','执行'],
    ['project','task','安排'],['company','contract','签订'],['invoice','sales_order','结算'],
    ['department','employee','任职'],['team','project','协作'],['document','contract','记载']
  ].map(([a,b,name]) => ({a,b,name,type:'relation'}));
  const relations=input?(Array.isArray(input.relations)?input.relations:[]):sampleRelations;
  const links = [...hierarchy,...relations];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ui = {mode:reduced.matches?'2d':'3d',selected:null,drawer:false,tab:'children',property:null,query:'',hover:null,paused:reduced.matches,reduceMotion:reduced.matches,zoom:1,yaw:.38,pitch:.2,time:0,panX:0,panY:0};
  const positions = new Map(), propPositions = new Map(), nodeElements = new Map();
  let width = 0,height = 0,frame = 0,lastTime = 0,onScreen = true,drag = null,searchIndex = -1,searchMatches = [],startTime = performance.now(),selectionTime = 0;

  function pathTo(id) {
    const path = []; let object = byId.get(id);
    while (object) { path.unshift(object); object = byId.get(object.parentId); }
    return path;
  }
  function rootOf(id) { return pathTo(id)[0]; }
  function status(message) { $('status-message').textContent = message; }
  function publishState() {
    // A transient empty loading/error view cannot invalidate a ready-model selection.
    if(!window.MetaOntoOSOrbitBridge||!modelReady)return;
    window.parent.postMessage({type:'metaontoos:orbit-state',state:{mode:ui.mode,selected:ui.selected,drawer:ui.drawer,tab:ui.tab,property:ui.property,query:ui.query,zoom:ui.zoom,yaw:ui.yaw,pitch:ui.pitch}},window.MetaOntoOSOrbitBridge);
  }
  $('stat-objects').textContent = modelReady?objects.length:'—';
  $('stat-relations').textContent = modelReady?relations.length:'—';
  $('stat-properties').textContent = modelReady?objects.reduce((sum,object) => sum+object.properties.length,0):'—';
  $('hierarchy-count').textContent = modelReady?hierarchy.length:'—';
  $('relation-count').textContent = modelReady?relations.length:'—';
  $('graph-notice').hidden=modelReady&&objects.length>0;
  $('graph-notice').textContent=input?.message||(!objects.length?'尚无本体对象':'');
  if(input)$('orbit-app').querySelector('.bottom-note span').textContent=!modelReady?'本体模型尚未加载':input.source==='saved'?'当前本体模型 · 本地原型数据':'本体中心初始示例';
  const manage=$('insight-drawer').querySelector('a');
  if(window.MetaOntoOSOrbitBridge){
    manage.textContent='进入本体中心 ↗';
    manage.addEventListener('click',event=>{event.preventDefault();publishState();window.parent.postMessage({type:'metaontoos:orbit-manage',objectId:ui.selected},window.MetaOntoOSOrbitBridge);});
  }

  for (const object of objects) {
    const node = document.createElement('button');
    node.type = 'button'; node.className = 'ontology-node'; node.dataset.object = object.id;
    node.setAttribute('aria-label',`本体：${object.name}，${children(object.id).length} 个下级，${object.properties.length} 个属性`);
    node.innerHTML = `<span class="node-orb" aria-hidden="true"></span><span class="node-name">${escape(object.name)}</span><span class="node-key">${escape(object.key)}</span><span class="node-level"></span>`;
    node.addEventListener('click', () => selectObject(object.id));
    node.addEventListener('pointerenter', () => {ui.hover=object.id;requestFrame();});
    node.addEventListener('pointerleave', () => {ui.hover=null;requestFrame();});
    node.addEventListener('focus', () => {ui.hover=object.id;requestFrame();});
    node.addEventListener('blur', () => {ui.hover=null;requestFrame();});
    $('node-layer').append(node); nodeElements.set(object.id,node);
  }

  function renderState() {
    const selected = byId.get(ui.selected), branch = selected ? children(selected.id) : [];
    const isLeaf = selected && !branch.length;
    const ancestors = selected ? pathTo(selected.id).slice(0,-1) : [];
    app.dataset.mode = ui.mode;
    app.dataset.reduced = String(ui.reduceMotion);
    shell.classList.toggle('drawer-open',ui.drawer);
    shell.classList.toggle('has-selection',!!selected);
    $('insight-drawer').inert = !ui.drawer;
    $('insight-drawer').setAttribute('aria-hidden',String(!ui.drawer));
    stage.inert = ui.drawer && innerWidth<=760;
    $('view-toggle').setAttribute('aria-pressed',String(ui.mode==='3d'));
    $('view-toggle').setAttribute('aria-label',ui.mode==='3d'?'切换到2D视图':'切换到3D视图');
    $('view-name').textContent=ui.mode==='3d'?'3D':'2D';
    $('next-view').textContent=ui.mode==='3d'?'切换 2D':'切换 3D';
    $('view-symbol').textContent=ui.mode==='3d'?'◉':'◎';
    $('interaction-hint').textContent = selected ? (isLeaf?'点击属性查看 · 点击父级返回':'点击下级展开 · 点击父级返回') : (ui.mode==='3d'?'拖动旋转 · 滚轮缩放':'拖动平移 · 滚轮缩放');
    $('graph-breadcrumb').hidden=!selected;
    $('graph-breadcrumb').innerHTML = `<button type="button" data-go="all">全部本体</button>` + (selected?pathTo(selected.id).map(object => `<span aria-hidden="true">/</span><button type="button" data-go="${escape(object.id)}" ${object.id===selected.id?'aria-current="location"':''}>${escape(object.name)}</button>`).join(''):'');
    $('graph-breadcrumb').querySelectorAll('button').forEach(button => button.addEventListener('click',() => button.dataset.go==='all'?overview():selectObject(button.dataset.go)));
    for (const object of objects) {
      const node = nodeElements.get(object.id), active = selected?.id===object.id, child = selected && branch.some(item=>item.id===object.id), ancestor = ancestors.some(item=>item.id===object.id);
      node.className = `ontology-node ${object.parentId?'':'root-node'} ${active?'selected-node':''} ${child?'child-node':''} ${ancestor?'ancestor-node':''}`;
      node.tabIndex = !selected || active || child || ancestor ? 0 : -1;
      node.setAttribute('aria-pressed',String(active));
      node.setAttribute('aria-hidden',String(!!selected&&!active&&!child&&!ancestor));
      node.inert = !!selected&&!active&&!child&&!ancestor;
      node.querySelector('.node-level').textContent=ancestor?(object.id===selected.parentId?'父级':'上级'):'';
      node.setAttribute('aria-label',ancestor?`返回上级本体：${object.name}`:`本体：${object.name}，${children(object.id).length} 个下级，${object.properties.length} 个属性`);
    }
    $('selection-caption').hidden = !selected;
    $('branch-caption').hidden = !selected;
    if (selected) {
      $('selection-caption').innerHTML = `${escape(selected.description)}<span>${branch.length?branch.length+' 个直属下级':'末级本体'} · ${selected.properties.length} 个自身属性</span>`;
      $('branch-caption').textContent = branch.length ? `下级本体 · ${branch.length} 个` : `本体属性 · ${selected.properties.length} 个`;
      $('drawer-title').textContent = selected.name;
      $('drawer-summary').innerHTML = `<span class="drawer-code">${escape(selected.key)}</span><p class="drawer-description">${escape(selected.description)}</p><div class="definition-tags"><span>${branch.length?'含下级本体':'末级本体'}</span><span>${selected.parentId?'上级：'+escape(byId.get(selected.parentId).name):'根对象'}</span>${(selected.lifecycle||[]).map(state=>'<span>'+escape(state)+'</span>').join('')}</div>`;
      renderDrawer();
    }
    $('property-layer').innerHTML = '';
    propPositions.clear();
    if (isLeaf) selected.properties.forEach((property,index) => {
      const node = document.createElement('button');
      node.type = 'button'; node.className = `property-node ${ui.property===property.id?'is-active':''}`; node.dataset.property = property.id;
      node.title = `${property.name} · ${property.key} · ${property.type}`;
      node.setAttribute('aria-label',`属性：${property.name}，${property.type}`);
      node.innerHTML = `<span class="property-symbol" aria-hidden="true">${property.type==='数值'?'#':property.type==='枚举'?'≡':property.type==='日期'||property.type==='日期时间'?'◷':'Aa'}</span><span><strong>${escape(property.name)}</strong><small>${escape(property.key)}</small></span><span>${escape(property.type)}</span>`;
      node.addEventListener('click',() => {
        ui.property=property.id; ui.tab='properties'; setDrawer(true); renderDrawer();
        $('property-layer').querySelectorAll('button').forEach(item=>item.classList.toggle('is-active',item.dataset.property===property.id));
        const row=$('drawer-body').querySelector(`[data-attribute="${CSS.escape(property.id)}"]`);
        row?.scrollIntoView({block:'nearest',behavior:ui.reduceMotion?'instant':'smooth'});
        status(`查看${selected.name}的${property.name}属性定义`);
        publishState();
      });
      $('property-layer').append(node);
      propPositions.set(property.id,{...anchor(),vx:0,vy:0,opacity:0,element:node,index});
    });
    requestFrame();
    publishState();
  }

  function renderDrawer() {
    const selected = byId.get(ui.selected); if (!selected) return;
    const branch = children(selected.id);
    $('drawer-tabs').innerHTML = (branch.length?`<button type="button" role="tab" data-tab="children" aria-selected="${ui.tab==='children'}">下级本体<b>${branch.length}</b></button>`:'') + `<button type="button" role="tab" data-tab="properties" aria-selected="${ui.tab==='properties'}">本体属性<b>${selected.properties.length}</b></button>`;
    $('drawer-tabs').querySelectorAll('button').forEach(button => button.addEventListener('click',() => {ui.tab=button.dataset.tab;renderDrawer();}));
    if (ui.tab==='children' && branch.length) {
      $('drawer-body').innerHTML = `<p class="list-eyebrow">直属下级 · 点击继续展开</p>` + branch.map(object => `<button type="button" class="child-row" data-child="${escape(object.id)}"><span class="row-mark" aria-hidden="true">◇</span><span class="row-text"><strong>${escape(object.name)}</strong><small>${escape(object.key)}</small></span><span class="row-count">${children(object.id).length?children(object.id).length+' 下级':object.properties.length+' 属性'} ›</span></button>`).join('');
      $('drawer-body').querySelectorAll('[data-child]').forEach(button=>button.addEventListener('click',()=>selectObject(button.dataset.child)));
    } else {
      $('drawer-body').innerHTML = `<p class="list-eyebrow">当前本体自身定义 · ${selected.properties.length} 个属性</p>` + selected.properties.map(property => `<section class="attribute-row ${ui.property===property.id?'is-active':''}" data-attribute="${escape(property.id)}"><div class="attribute-title"><strong>${escape(property.name)}</strong><span>${property.identifier?'统一标识':''}</span></div><div class="attribute-code">${escape(property.key)}</div><div class="attribute-meta"><span>${escape(property.type)}</span><span>${property.required?'必填':'可选'}</span><span>自身定义</span></div></section>`).join('');
    }
  }
  function selectObject(id) {
    if (!byId.has(id)) return;
    ui.selected=id; ui.property=null; ui.tab=children(id).length?'children':'properties'; ui.drawer=true;
    ui.hover=null; ui.panX=0; ui.panY=0; selectionTime=performance.now();
    $('search-results').hidden=true; $('ontology-search').setAttribute('aria-expanded','false');
    renderState(); updateHash();
    const selected = byId.get(id);
    status(`已选中${selected.name}，${children(id).length?children(id).length+'个直属下级':selected.properties.length+'个自身属性'}，清单已展开`);
    if (innerWidth<=760) $('drawer-close').focus({preventScroll:true});
    else nodeElements.get(id).focus({preventScroll:true});
  }
  function setDrawer(open) {
    ui.drawer=!!ui.selected&&open;
    shell.classList.toggle('drawer-open',ui.drawer);
    $('insight-drawer').inert=!ui.drawer;
    $('insight-drawer').setAttribute('aria-hidden',String(!ui.drawer));
    stage.inert=ui.drawer&&innerWidth<=760;
    requestFrame();
    publishState();
  }
  function overview() {
    ui.selected=null;ui.drawer=false;ui.property=null;ui.hover=null;ui.panX=0;ui.panY=0;
    renderState();updateHash();status('已返回全部本体总览');
  }
  function updateHash() {
    if(window.MetaOntoOSOrbitBridge){publishState();return;}
    const hash = new URLSearchParams({view:ui.mode});
    if (ui.selected) hash.set('object',ui.selected);
    history.replaceState(null,'','#'+hash);
  }
  function setMode(mode) {
    ui.mode=mode;ui.panX=0;ui.panY=0;
    ui.reduceMotion=mode==='2d'&&reduced.matches;ui.paused=ui.reduceMotion;
    renderState();updateHash();
    status(`已切换到${mode==='3d'?'3D神经球':'2D珍珠星图'}，当前本体与搜索条件已保留`);
  }
  $('view-toggle').addEventListener('click',()=>setMode(ui.mode==='3d'?'2d':'3d'));
  $('drawer-close').addEventListener('click',()=>{setDrawer(false);nodeElements.get(ui.selected)?.focus({preventScroll:true});});
  function zoom(delta) { ui.zoom=clamp(Math.round((ui.zoom+delta)*100)/100,.65,1.45);requestFrame();publishState(); }
  canvas.addEventListener('wheel',event=>{event.preventDefault();if(!ui.selected)zoom(event.deltaY<0?.06:-.06);},{passive:false});
  canvas.addEventListener('pointerdown',event=>{if(ui.selected)return;drag={x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);canvas.style.cursor='grabbing';});
  canvas.addEventListener('pointermove',event=>{
    if(!drag)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(ui.mode==='3d'){ui.yaw+=dx*.007;ui.pitch=clamp(ui.pitch+dy*.006,-1.2,1.2);}
    else {ui.panX=clamp(ui.panX+dx,-width*.3,width*.3);ui.panY=clamp(ui.panY+dy,-height*.3,height*.3);}
    drag={x:event.clientX,y:event.clientY};requestFrame();
  });
  const releasePointer=()=>{drag=null;canvas.style.cursor='grab';publishState();};
  canvas.addEventListener('pointerup',releasePointer);canvas.addEventListener('pointercancel',releasePointer);
  canvas.style.cursor='grab';

  function search() {
    ui.query=$('ontology-search').value.trim().toLowerCase();searchIndex=-1;
    searchMatches=ui.query?objects.filter(object=>(object.name+' '+object.key).toLowerCase().includes(ui.query)):[];
    const panel=$('search-results');panel.hidden=!ui.query;
    $('ontology-search').setAttribute('aria-expanded',String(!!ui.query));
    $('ontology-search').removeAttribute('aria-activedescendant');
    panel.innerHTML=ui.query?`<span class="search-summary">${searchMatches.length?'找到 '+searchMatches.length+' 个本体':'没有匹配的本体'}</span>`+searchMatches.map((object,index)=>`<button type="button" class="search-option" role="option" id="orbit-search-${index}" aria-selected="false" data-result="${escape(object.id)}"><span><strong>${escape(object.name)}</strong><small>${escape(pathTo(object.id).map(item=>item.name).join(' / '))}</small></span><span>${escape(object.key)}</span></button>`).join(''):'';
    panel.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>selectObject(button.dataset.result)));
    requestFrame();
    publishState();
  }
  $('ontology-search').addEventListener('input',search);
  $('ontology-search').addEventListener('focus',()=>{if(ui.query)search();});
  $('ontology-search').addEventListener('keydown',event=>{
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();if(!searchMatches.length)return;
      searchIndex=(searchIndex+(event.key==='ArrowDown'?1:-1)+searchMatches.length)%searchMatches.length;
      $('search-results').hidden=false;$('ontology-search').setAttribute('aria-expanded','true');
      $('ontology-search').setAttribute('aria-activedescendant',`orbit-search-${searchIndex}`);
      $('search-results').querySelectorAll('[role="option"]').forEach((button,index)=>button.setAttribute('aria-selected',String(index===searchIndex)));
      $(`orbit-search-${searchIndex}`).scrollIntoView({block:'nearest'});
    } else if(event.key==='Enter'&&searchMatches.length){event.preventDefault();selectObject(searchMatches[Math.max(0,searchIndex)].id);}
  });
  document.addEventListener('pointerdown',event=>{if(!event.target.closest('.search-wrap')){$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');}});
  app.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      if(!$('search-results').hidden){$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');event.preventDefault();return;}
      if(ui.drawer){setDrawer(false);nodeElements.get(ui.selected)?.focus({preventScroll:true});}
      else if(ui.selected){const parent=byId.get(ui.selected).parentId;parent?selectObject(parent):overview();}
      event.preventDefault();
    }
    if(event.target.matches('input'))return;
    if(event.key==='/'){event.preventDefault();$('ontology-search').focus();}
    if(event.key==='+'||event.key==='=')zoom(.1);
    if(event.key==='-')zoom(-.1);
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)&&event.target.matches('.ontology-node')){
      const current=positions.get(event.target.dataset.object);if(!current)return;
      const dx=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0,dy=event.key==='ArrowUp'?-1:event.key==='ArrowDown'?1:0;
      const candidates=[...positions.entries()].filter(([id,pos])=>id!==event.target.dataset.object&&pos.opacity>.2&&nodeElements.get(id).tabIndex===0).map(([id,pos])=>({id,along:(pos.x-current.x)*dx+(pos.y-current.y)*dy,cross:Math.abs((pos.x-current.x)*dy-(pos.y-current.y)*dx)})).filter(item=>item.along>5).sort((a,b)=>(a.along+a.cross*2)-(b.along+b.cross*2));
      if(candidates.length){event.preventDefault();nodeElements.get(candidates[0].id).focus({preventScroll:true});}
    }
  });

  function dimensions() {
    width=stage.clientWidth;height=stage.clientHeight;
    const dpr=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.max(1,Math.round(width*dpr));canvas.height=Math.max(1,Math.round(height*dpr));ctx.setTransform(dpr,0,0,dpr,0,0);
    requestFrame();
  }
  new ResizeObserver(dimensions).observe(stage);
  window.addEventListener('resize',()=>{stage.inert=ui.drawer&&innerWidth<=760;requestFrame();});
  reduced.addEventListener('change',event=>{ui.reduceMotion=event.matches;if(event.matches){ui.paused=true;setMode('2d');}renderState();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;lastTime=0;}else requestFrame();});
  const observer=new IntersectionObserver(entries=>{onScreen=entries[0].isIntersecting;if(onScreen)requestFrame();else{cancelAnimationFrame(frame);frame=0;lastTime=0;}});
  observer.observe(stage);

  function radius() { return Math.min(width*.31,height*.37,310)*ui.zoom; }
  function project(x,y,z,scale=radius()) {
    const cy=Math.cos(ui.yaw),sy=Math.sin(ui.yaw),cp=Math.cos(ui.pitch),sp=Math.sin(ui.pitch);
    const rx=x*cy-z*sy,rz=x*sy+z*cy,ry=y*cp-rz*sp,depth=y*sp+rz*cp;
    const perspective=1/(1-depth*.23);
    return {x:width*.5+rx*scale*perspective,y:height*.5+ry*scale*perspective,z:depth,scale:perspective};
  }
  function spherePoint(index,count) {
    const y=1-2*(index+.5)/count,r=Math.sqrt(1-y*y),angle=index*Math.PI*(3-Math.sqrt(5));
    return {x:Math.cos(angle)*r,y,z:Math.sin(angle)*r};
  }
  function flatTarget(object) {
    const root=rootOf(object.id),group=roots.findIndex(item=>item.id===root.id),angle=-Math.PI*.75+group*tau/Math.max(1,roots.length);
    const r=radius(),cx=width*.5+ui.panX,cy=height*.5+ui.panY;
    if(!object.parentId)return {x:cx+Math.cos(angle)*r*.48,y:cy+Math.sin(angle)*r*.48,z:.2,scale:1};
    const groupObjects=objects.filter(item=>item.parentId&&rootOf(item.id).id===root.id),index=groupObjects.findIndex(item=>item.id===object.id);
    const a=angle+(index-(groupObjects.length-1)/2)*.2;
    const ring=object.parentId===root.id?.91:1.14;
    return {x:cx+Math.cos(a)*r*ring,y:cy+Math.sin(a)*r*ring,z:0,scale:1};
  }
  function anchor() {return {x:width*(innerWidth<=760?.44:.46),y:height*.5};}
  function ancestorLayout(index,count) {
    const current=anchor(),gap=Math.min(innerWidth<=760?76:170,width*.19,(current.x-(innerWidth<=760?45:65))/Math.max(count,1));
    return {x:current.x-gap*(count-index),y:current.y,z:1,scale:1};
  }
  function branchLayout(count,index) {
    const gap=Math.min(76,(height-160)/Math.max(count-1,1)),start=height*.5-gap*(count-1)/2;
    return {x:width*(innerWidth<=760?.80:.80),y:start+index*gap,z:1,scale:1};
  }
  function spring(pos,target,step) {
    if(ui.reduceMotion){pos.x=target.x;pos.y=target.y;pos.vx=0;pos.vy=0;pos.opacity=target.opacity;return;}
    const damping=Math.pow(.71,step);
    pos.vx=(pos.vx+(target.x-pos.x)*.085*step)*damping;
    pos.vy=(pos.vy+(target.y-pos.y)*.085*step)*damping;
    pos.x+=pos.vx*step;pos.y+=pos.vy*step;pos.opacity+=(target.opacity-pos.opacity)*Math.min(1,.11*step);
  }
  function positionNodes(step,now) {
    const selected=byId.get(ui.selected),branch=selected?children(selected.id):[],visible=new Set(branch.map(item=>item.id)),ancestors=selected?pathTo(selected.id).slice(0,-1):[];
    for(const object of objects){
      const p=spherePoint(object.index,objects.length);
      let target=ui.mode==='3d'?project(p.x,p.y,p.z):flatTarget(object);
      let opacity=ui.mode==='3d'?clamp(.70+target.z*.28,.38,1):1;
      if(ui.query&&!searchMatches.some(item=>item.id===object.id))opacity*=.22;
      if(ui.hover&&!ui.query&&!selected){const neighbors=new Set([ui.hover,...links.filter(link=>link.a===ui.hover||link.b===ui.hover).flatMap(link=>[link.a,link.b])]);if(!neighbors.has(object.id))opacity*=.35;}
      if(selected){
        if(object.id===selected.id){target={...anchor(),z:1,scale:1};opacity=1;}
        else if(visible.has(object.id)){target=branchLayout(branch.length,branch.findIndex(item=>item.id===object.id));opacity=1;}
        else if(ancestors.some(item=>item.id===object.id)){target=ancestorLayout(ancestors.findIndex(item=>item.id===object.id),ancestors.length);opacity=.82;}
        else opacity=0;
      }
      let pos=positions.get(object.id);
      if(!pos){pos={x:width*.5,y:height*.5,vx:0,vy:0,opacity:0};positions.set(object.id,pos);}
      if(!ui.reduceMotion&&!selected){const intro=clamp((now-startTime-object.index*13)/1300,0,1),ease=1-Math.pow(1-intro,3);target={...target,x:width*.5+(target.x-width*.5)*ease,y:height*.5+(target.y-height*.5)*ease};opacity*=ease;}
      spring(pos,{...target,opacity},step);pos.z=target.z;pos.targetOpacity=opacity;
      const scale=selected?1:ui.mode==='3d'?clamp(target.scale,.82,1.1):1;
      const element=nodeElements.get(object.id);
      element.style.transform=`translate(${pos.x-element.offsetWidth/2}px,${pos.y-element.offsetHeight/2}px) scale(${scale})`;
      element.style.opacity=pos.opacity.toFixed(3);element.style.zIndex=selected?10:Math.round((target.z+1)*4+2);
      element.style.visibility=pos.opacity<.01?'hidden':'visible';
    }
    if(selected){
      const source=positions.get(selected.id),caption=$('selection-caption');
      caption.style.left=`${source.x-caption.offsetWidth/2}px`;caption.style.top=`${source.y+95}px`;
      const label=$('branch-caption');label.style.left=`${width*.80-70}px`;label.style.top=`${height*.5-Math.min(76,(height-160)/Math.max((branch.length||selected.properties.length)-1,1))*((branch.length||selected.properties.length)-1)/2-53}px`;
      for(const pos of propPositions.values()){
        const target=branchLayout(selected.properties.length,pos.index),delay=pos.index*65;
        const opacity=ui.reduceMotion||now-selectionTime>200+delay?1:0;
        spring(pos,{...target,opacity},step);pos.targetOpacity=opacity;
        pos.element.style.transform=`translate(${pos.x-pos.element.offsetWidth/2}px,${pos.y-pos.element.offsetHeight/2}px)`;
        pos.element.style.opacity=pos.opacity.toFixed(3);
      }
    }
  }

  function polyline(points,color,lineWidth=1,alpha=1) {
    ctx.strokeStyle=color;ctx.lineWidth=lineWidth;ctx.globalAlpha=alpha;ctx.beginPath();
    points.forEach((point,index)=>index?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y));ctx.stroke();ctx.globalAlpha=1;
  }
  function sphereMesh(alpha) {
    const dark=ui.mode==='3d',r=radius(),cx=width*.5,cy=height*.5;
    if(!dark){
      const fill=ctx.createRadialGradient(cx-r*.1,cy-r*.13,0,cx,cy,r*.35);
      fill.addColorStop(0,'#ffffff');fill.addColorStop(.45,'#f4f8ff');fill.addColorStop(.78,'#dde9eb');fill.addColorStop(1,'#bdccd366');
      ctx.globalAlpha=alpha;ctx.fillStyle=fill;ctx.beginPath();ctx.arc(cx,cy,r*.34,0,tau);ctx.fill();ctx.strokeStyle='#b1c6d267';ctx.lineWidth=1;ctx.stroke();ctx.globalAlpha=1;
      for(const factor of [.73,1.15]){ctx.beginPath();ctx.ellipse(cx+ui.panX,cy+ui.panY,r*factor,r*factor*.85,0,0,tau);ctx.strokeStyle='#7696ae26';ctx.setLineDash([2,6]);ctx.stroke();ctx.setLineDash([]);}
      return;
    }
    const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,r*1.35);
    glow.addColorStop(0,`rgba(159,178,213,${.13*alpha})`);glow.addColorStop(.6,`rgba(128,161,216,${.06*alpha})`);glow.addColorStop(1,'rgba(128,161,216,0)');
    ctx.fillStyle=glow;ctx.fillRect(cx-r*1.4,cy-r*1.4,r*2.8,r*2.8);
    const orb=ctx.createRadialGradient(cx-r*.15,cy-r*.18,0,cx,cy,r*.6);
    orb.addColorStop(0,`rgba(223,233,250,${.12*alpha})`);orb.addColorStop(.5,`rgba(160,181,216,${.065*alpha})`);orb.addColorStop(1,'rgba(160,181,216,0)');ctx.fillStyle=orb;ctx.beginPath();ctx.arc(cx,cy,r*.6,0,tau);ctx.fill();
    for(let latitude=-2;latitude<=2;latitude++){
      const y=latitude*.29,rr=Math.sqrt(1-y*y),points=[];
      for(let i=0;i<=90;i++){const angle=i/90*tau;points.push(project(Math.cos(angle)*rr,y,Math.sin(angle)*rr));}
      polyline(points,'#a4bdd0',.65,.16*alpha);
    }
    for(let longitude=0;longitude<6;longitude++){
      const angle=longitude/6*Math.PI,points=[];
      for(let i=0;i<=90;i++){const a=i/90*tau;points.push(project(Math.cos(a)*Math.cos(angle),Math.sin(a),Math.cos(a)*Math.sin(angle)));}
      polyline(points,'#a4bdd0',.65,.15*alpha);
    }
    for(let ring=0;ring<2;ring++){
      const points=[],angle=ui.time*.07+ring*1.9;
      for(let i=0;i<=110;i++){const a=i/110*tau;points.push(project(Math.cos(a)*1.14,Math.sin(a)*Math.sin(angle)*1.14,Math.sin(a)*Math.cos(angle)*1.14));}
      polyline(points,ring?'#d8c596':'#aabfd7',.85,(ring?.17:.23)*alpha);
    }
  }
  function pointAt(a,c1,c2,b,t) {
    const s=1-t;return {x:s*s*s*a.x+3*s*s*t*c1.x+3*s*t*t*c2.x+t*t*t*b.x,y:s*s*s*a.y+3*s*s*t*c1.y+3*s*t*t*c2.y+t*t*t*b.y};
  }
  function connection(a,b,color,alpha,index,focused=false) {
    if(alpha<.02)return;
    const dx=b.x-a.x,dy=b.y-a.y;
    const c1=focused?{x:a.x+dx*.48,y:a.y}:{x:a.x+dx*.35-dy*.12,y:a.y+dy*.35+dx*.12};
    const c2=focused?{x:b.x-dx*.35,y:b.y}:{x:a.x+dx*.7-dy*.12,y:a.y+dy*.7+dx*.12};
    ctx.globalAlpha=alpha;ctx.strokeStyle=color;ctx.lineWidth=focused?1.15:.7;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,b.x,b.y);ctx.stroke();
    const t=((ui.time*(focused?.22:.10)+index*.137)%1+1)%1;
    const pulse=pointAt(a,c1,c2,b,t),dark=ui.mode==='3d';
    if(dark){ctx.shadowColor=color;ctx.shadowBlur=focused?10:6;}
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(pulse.x,pulse.y,focused?2.3:1.6,0,tau);ctx.fill();
    ctx.shadowBlur=0;ctx.globalAlpha=alpha*.15;ctx.beginPath();ctx.arc(pulse.x,pulse.y,focused?7:4,0,tau);ctx.fill();ctx.globalAlpha=1;
  }
  function paint(now) {
    frame=0;if(document.hidden||!onScreen||!width||!height)return;
    const dt=lastTime?Math.min(40,now-lastTime):16.7;lastTime=now;const step=dt/16.7;
    if(!ui.paused&&!ui.reduceMotion){ui.time+=dt/1000;if(!ui.selected&&!drag&&!ui.hover&&ui.mode==='3d')ui.yaw+=dt*.000045;}
    positionNodes(step,now);ctx.clearRect(0,0,width,height);
    const dark=ui.mode==='3d';
    if(dark){
      for(let i=0;i<75;i++){const x=((Math.sin(i*73.21)+1)*.5)*width,y=((Math.sin(i*47.38+4)+1)*.5)*height;ctx.fillStyle=`rgba(206,221,245,${.1+.14*(.5+.5*Math.sin(ui.time*.7+i))})`;ctx.fillRect(x,y,i%11?1:1.6,i%11?1:1.6);}
    }
    if(!ui.selected){
      if(objects.length)sphereMesh(ui.reduceMotion?1:clamp((now-startTime)/1500,0,1));
      links.forEach((link,index)=>{
        const a=positions.get(link.a),b=positions.get(link.b);
        const focused=ui.hover&&(link.a===ui.hover||link.b===ui.hover),alpha=Math.min(a.opacity,b.opacity)*(focused?.95:link.type==='relation'?.53:.32);
        connection(a,b,link.type==='relation'?(dark?'#d8c596':'#5086c0'):(dark?'#a2bacf':'#879dab'),alpha,index);
      });
    } else {
      const source=positions.get(ui.selected),branch=children(ui.selected),targets=branch.length?branch.map(object=>positions.get(object.id)):[...propPositions.values()];
      const fade=ui.reduceMotion?1:clamp((now-selectionTime)/650,0,1);
      targets.forEach((target,index)=>connection({x:source.x+27,y:source.y-20},{x:target.x-(branch.length?(innerWidth<=760?66:82):(innerWidth<=760?71:91)),y:target.y},dark?'#b7c8df':'#7499b8',Math.min(source.opacity,target.opacity)*.68*fade,index,true));
      const path=pathTo(ui.selected);
      path.slice(0,-1).forEach((object,index)=>{
        const parent=positions.get(object.id),child=positions.get(path[index+1].id);
        connection({x:parent.x+15,y:parent.y-24},{x:child.x-28,y:child.y-24},dark?'#b7c8df':'#7499b8',Math.min(parent.opacity,child.opacity)*.8,index+7,true);
      });
      // A small persistent ring ties the selection to the overview's visual language.
      ctx.globalAlpha=.12;ctx.strokeStyle=dark?'#d8c596':'#286fe7';ctx.beginPath();ctx.ellipse(source.x,source.y-18,57,57,0,0,tau);ctx.stroke();ctx.globalAlpha=1;
    }
    // Keep transitions responsive even while the user pauses ambient motion.
    const unsettled=[...positions.values(),...propPositions.values()].some(pos=>Math.abs(pos.vx)+Math.abs(pos.vy)>.12||Math.abs(pos.opacity-pos.targetOpacity)>.01);
    const entering=now-startTime<1900||now-selectionTime<1300;
    if(!ui.paused&&!ui.reduceMotion||unsettled||entering)requestFrame();
  }
  function requestFrame(){if(!frame&&!document.hidden&&onScreen)frame=requestAnimationFrame(paint);}
  const initial=new URLSearchParams(location.hash.slice(1));
  if(['2d','3d'].includes(initial.get('view')))ui.mode=initial.get('view');
  if(initial.get('view')==='3d'){ui.reduceMotion=false;ui.paused=false;}
  if(byId.has(initial.get('object'))){ui.selected=initial.get('object');ui.tab=children(ui.selected).length?'children':'properties';ui.drawer=true;}
  const restored=window.MetaOntoOSOrbitInitial;
  if(restored&&typeof restored==='object'){
    if(['2d','3d'].includes(restored.mode)){ui.mode=restored.mode;ui.reduceMotion=ui.mode==='2d'&&reduced.matches;ui.paused=ui.reduceMotion;}
    if(byId.has(restored.selected)){ui.selected=restored.selected;ui.drawer=!!restored.drawer;ui.tab=children(ui.selected).length&&restored.tab==='children'?'children':'properties';ui.property=byId.get(ui.selected).properties.some(property=>property.id===restored.property)?restored.property:null;selectionTime=performance.now();}
    ui.zoom=Number.isFinite(restored.zoom)?clamp(restored.zoom,.65,1.45):1;
    ui.yaw=Number.isFinite(restored.yaw)?restored.yaw:ui.yaw;ui.pitch=Number.isFinite(restored.pitch)?clamp(restored.pitch,-1.2,1.2):ui.pitch;
    $('ontology-search').value=typeof restored.query==='string'?restored.query.slice(0,500):'';
    if($('ontology-search').value){search();$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');}
  }
  dimensions();renderState();
})();
