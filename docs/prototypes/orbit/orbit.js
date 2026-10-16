/* Independent effect study. No model writes, record access, or production calls. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const app = $('orbit-app'), stage = $('graph-stage'), shell = $('stage-shell');
  const canvas = $('network-canvas'), ctx = canvas.getContext('2d');
  const escape = value => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const tau = Math.PI * 2;
  const cosmos = window.createOrbitCosmos(ctx);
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
  const childrenByParent=new Map(),paths=new Map(),empty=[];
  for(const object of objects){const siblings=childrenByParent.get(object.parentId)||[];siblings.push(object);childrenByParent.set(object.parentId,siblings);}
  const children = id => childrenByParent.get(id)||empty;
  const roots = objects.filter(object => !object.parentId);
  const groups=new Map(roots.map(root=>[root.id,[]])),modelLayout=new Map();
  for(const object of objects)if(object.parentId)groups.get(rootOf(object.id).id).push(object);
  const orbitalGroups=new Map(roots.map((root,index)=>[root.id,{index,leaves:groups.get(root.id).filter(item=>!children(item.id).length),branches:groups.get(root.id).filter(item=>children(item.id).length)}]));
  for(const object of objects){
    const root=rootOf(object.id),{index:group,branches}=orbitalGroups.get(root.id);
    let point;
    if(!object.parentId&&roots.length<=12){const p=spherePoint(group,roots.length),r=roots.length===1?0:.25;point={x:p.x*r,y:p.y*r,z:p.z*r};}
    else if(children(object.id).length&&object.parentId){const p=spherePoint(branches.indexOf(object)+group*branches.length,Math.max(1,branches.length*roots.length));point={x:p.x*.56,y:p.y*.56,z:p.z*.56};}
    else {const p=spherePoint(object.index,objects.length);point={x:p.x*.82,y:p.y*.82,z:p.z*.82};}
    modelLayout.set(object.id,{sphere:point,flatX:0,flatY:0,family:group%3});
  }
  // Resolve the world layout once. Rendering only transforms cached positions;
  // there is no continuously running force simulation for 600 DOM nodes.
  const flatBounds=knowledgeLayout();
  const hierarchy = objects.filter(object => object.parentId).map(object => ({a:object.parentId,b:object.id,type:'hierarchy'}));
  const sampleRelations = [
    ['customer','sales_order','发起'],['supplier','purchase_order','承接'],['sales_order','product','交付'],
    ['purchase_order','material','采购'],['production_equipment','material','使用'],['employee','task','执行'],
    ['project','task','安排'],['company','contract','签订'],['invoice','sales_order','结算'],
    ['department','employee','任职'],['team','project','协作'],['document','contract','记载']
  ].map(([a,b,name]) => ({a,b,name,type:'relation'}));
  const relations=input?(Array.isArray(input.relations)?input.relations:[]):sampleRelations;
  const links = [...hierarchy,...relations];
  const spatialLinks = [...relations,...hierarchy];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motionKey='metaontoos-orbit-motion-v1';
  let motionPreference='system';
  try{const saved=localStorage.getItem(motionKey);if(['playing','paused'].includes(saved))motionPreference=saved;}catch{/* The in-memory control still works when storage is disabled. */}
  const quiet=()=>motionPreference==='paused'||motionPreference==='system'&&reduced.matches;
  const ui = {mode:quiet()?'2d':'3d',focused:null,selected:null,drawer:false,tab:'children',property:null,query:'',hover:null,paused:quiet(),reduceMotion:quiet(),zoom:1,yaw:.38,pitch:.2,time:0,panX:0,panY:0,branchOffset:0};
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  let palette = {hierarchy:'#188bad',relation:'#8367be',selection:'#087ea4'};
  const positions = new Map(), propPositions = new Map(), nodeElements = new Map(),nodeMetrics=new Map();
  let width = 0,height = 0,frame = 0,lastTime = 0,onScreen = true,drag = null,searchIndex = -1,searchMatches = [],startTime = performance.now(),selectionTime = 0;
  let canvasBounds={x:0,y:0};
  let timer=0,layoutDirty=true,metricsDirty=true,layoutMoving=true,interactionUntil=0,nextPulse=6.5,branchRowWidth=0,captionWidth=0;
  let searchIds=new Set(),focusRotation=null;

  let themeSignature='';
  const colorSample=document.createElement('canvas');colorSample.width=colorSample.height=1;
  const colorBrush=colorSample.getContext('2d',{willReadFrequently:true});
  function colorHex(value){
    colorBrush.fillStyle='#000000';colorBrush.fillStyle=value;colorBrush.fillRect(0,0,1,1);
    return '#'+[...colorBrush.getImageData(0,0,1,1).data].slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('');
  }
  function syncTheme() {
    // The host supplies its resolved theme. Standalone previews follow the OS.
    const host = document.documentElement.dataset.metaontoosTheme;
    const theme = host==='dark'||host==='light'?host:scheme.matches?'dark':'light';
    if(app.dataset.theme!==theme)app.dataset.theme=theme;
    const style=getComputedStyle(app);
    const roles={accent:'--accent',hover:'--accent-hover',ink:'--ink',background:'--bg',surface:'--surface',hierarchy:'--cyan',relation:'--violet'};
    const values=Object.fromEntries(Object.entries(roles).map(([role,key])=>[role,style.getPropertyValue(key).trim()]));
    const signature=JSON.stringify([theme,values]);if(signature===themeSignature)return;themeSignature=signature;
    const colors=Object.fromEntries(Object.entries(values).map(([role,value])=>[role,colorHex(value)]));
    palette={hierarchy:colors.hierarchy,relation:colors.relation,selection:colors.accent};
    cosmos.setTheme(theme,colors);
    requestFrame();
  }
  new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-metaontoos-theme','style']});
  // The platform can change token values while retaining the same light/dark mode.
  new MutationObserver(syncTheme).observe(document.head,{childList:true,subtree:true,characterData:true});
  scheme.addEventListener('change',syncTheme);
  function emitBurst(x,y,power=1) { if(!ui.reduceMotion)cosmos.burst(x,y,ui.time,power);nextPulse=ui.time+6.5;requestFrame(); }

  function pathTo(id) {
    if(paths.has(id))return paths.get(id);
    const path = []; let object = byId.get(id);
    while (object) { path.unshift(object); object = byId.get(object.parentId); }
    paths.set(id,path);
    return path;
  }
  function rootOf(id) { return pathTo(id)[0]; }
  function knowledgeLayout(){
    const points=[],hubs=objects.filter(object=>object.parentId&&children(object.id).length);
    const bodyRadius=object=>!object.parentId?29:children(object.id).length?20:13;
    const boundary=Math.max(110,Math.sqrt(objects.reduce((sum,object)=>sum+(bodyRadius(object)+7)**2,0)/.58));
    const disk=(index,count,radius,offset=0)=>{const angle=index*Math.PI*(3-Math.sqrt(5))+offset,r=count===1?0:Math.sqrt((index+.5)/count)*radius;return{x:Math.cos(angle)*r,y:Math.sin(angle)*r};};
    function seed(object,parent,index,siblings){
      let location;
      if(!parent)location=disk(index,roots.length,boundary*(roots.length>12?.94:.62),-.45);
      else if(children(object.id).length)location=disk(hubs.indexOf(object),hubs.length,boundary*.81,.4);
      else if(object.index%5===0)location=disk(object.index,objects.length,boundary*.97,.7);
      else {const offset=disk(index,siblings,Math.min(boundary*.95,Math.max(64,Math.sqrt(siblings)*26)),parent.index*.63);location={x:parent.x+offset.x,y:parent.y+offset.y};}
      const point={id:object.id,index:points.length,...location,sx:location.x,sy:location.y,r:bodyRadius(object)};points.push(point);
      children(object.id).forEach((child,i,list)=>seed(child,point,i,list.length));
    }
    roots.forEach((root,index)=>seed(root,null,index,roots.length));
    // Spatial hashing bounds the collision pass. A final untethered pass leaves
    // every visible particle with its own space, including mobile fit-to-view.
    for(let pass=0;pass<260;pass++){
      const cells=new Map(),cellSize=84;
      for(const point of points){const key=Math.floor(point.x/cellSize)+','+Math.floor(point.y/cellSize),cell=cells.get(key)||[];cell.push(point);cells.set(key,cell);}
      for(let i=0;i<points.length;i++){
        const a=points[i],cx=Math.floor(a.x/cellSize),cy=Math.floor(a.y/cellSize);
        if(pass<180){a.x+=(a.sx-a.x)*.006;a.y+=(a.sy-a.y)*.006;}
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const b of cells.get((cx+dx)+','+(cy+dy))||[]){
          if(a===b||a.id>b.id)continue;
          let vx=b.x-a.x,vy=b.y-a.y,distance=Math.hypot(vx,vy),minimum=a.r+b.r+9;
          if(distance>=minimum)continue;
          if(distance<.001){vx=Math.cos(i*2.4)*.01;vy=Math.sin(i*2.4)*.01;distance=.01;}
          const push=(minimum-distance)/distance*.51;a.x-=vx*push;a.y-=vy*push;b.x+=vx*push;b.y+=vy*push;
        }
      }
      // One circular boundary contains the complete network. Local hierarchy
      // clusters can overlap in space without splitting the overview into tiles.
      for(const point of points){const distance=Math.hypot(point.x,point.y),limit=boundary-point.r-10;if(distance>limit){point.x*=limit/distance;point.y*=limit/distance;}}
    }
    for(const point of points){const meta=modelLayout.get(point.id);meta.flatX=point.x;meta.flatY=point.y;}
    return {width:(boundary+24)*2,height:(boundary+24)*2};
  }
  function status(message) { $('status-message').textContent = message; }
  function publishState() {
    // A transient empty loading/error view cannot invalidate a ready-model selection.
    if(!window.MetaOntoOSOrbitBridge||!modelReady)return;
    window.parent.postMessage({type:'metaontoos:orbit-state',state:{mode:ui.mode,motion:motionPreference,focused:ui.focused,selected:ui.selected,drawer:ui.drawer,tab:ui.tab,property:ui.property,query:ui.query,zoom:ui.zoom,yaw:ui.yaw,pitch:ui.pitch,branchOffset:ui.branchOffset}},window.MetaOntoOSOrbitBridge);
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
    node.dataset.family = String(Math.max(0,roots.indexOf(rootOf(object.id)))%3);
    node.setAttribute('aria-label',`本体：${object.name}，${children(object.id).length} 个下级，${object.properties.length} 个属性`);
    node.innerHTML = `<span class="node-orb" aria-hidden="true"></span><span class="node-name">${escape(object.name)}</span><span class="node-key">${escape(object.key)}</span><span class="node-level"></span>`;
    node.addEventListener('click', () => selectObject(object.id));
    node.addEventListener('pointerenter', () => {ui.hover=object.id;requestFrame();});
    node.addEventListener('pointerleave', () => {ui.hover=null;requestFrame();});
    node.addEventListener('focus', () => {ui.hover=object.id;requestFrame();});
    node.addEventListener('blur', () => {ui.hover=null;requestFrame();});
    $('node-layer').append(node); nodeElements.set(object.id,node);
    nodeMetrics.set(object.id,{element:node,orb:node.querySelector('.node-orb'),name:node.querySelector('.node-name')});
  }

  function renderState() {
    const selected = byId.get(ui.selected), focused=byId.get(ui.focused), branch = selected ? children(selected.id) : [];
    const isLeaf = selected && !branch.length;
    const ancestors = selected ? pathTo(selected.id).slice(0,-1) : [];
    app.dataset.mode = ui.mode;
    app.dataset.phase = selected?'expanded':focused?'focused':'overview';
    app.dataset.population = objects.length>60?'dense':'normal';
    app.dataset.reduced = String(ui.reduceMotion);
    app.dataset.motion=ui.paused?'paused':'playing';
    $('motion-toggle').setAttribute('aria-pressed',String(!ui.paused));
    $('motion-toggle').setAttribute('aria-label',ui.paused?'播放动效':'暂停动效');
    $('motion-symbol').textContent=ui.paused?'▶':'Ⅱ';
    $('motion-name').textContent=ui.paused?'动效已暂停':'动效播放中';
    app.dataset.density = selected&&(branch.length||selected.properties.length)>10?'compact':'normal';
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
    $('interaction-hint').textContent = selected ? (isLeaf?'点击属性查看 · 点击父级返回':'点击下级展开 · 点击父级返回') : focused?'已定位 · 点击中央本体展开下一级':(ui.mode==='3d'?'拖动旋转 · 搜索定位 · 点击展开':'拖动平移 · 滚轮缩放 · 搜索定位');
    $('graph-controls').hidden=!!selected;
    $('graph-breadcrumb').hidden=!selected&&!focused;
    $('graph-breadcrumb').innerHTML = `<button type="button" data-go="all">全部本体</button>` + (selected?pathTo(selected.id).map(object => `<span aria-hidden="true">/</span><button type="button" data-go="${escape(object.id)}" ${object.id===selected.id?'aria-current="location"':''}>${escape(object.name)}</button>`).join(''):'');
    $('graph-breadcrumb').querySelectorAll('button').forEach(button => button.addEventListener('click',() => button.dataset.go==='all'?overview():selectObject(button.dataset.go)));
    for (const object of objects) {
      const node = nodeElements.get(object.id), active = selected?.id===object.id, child = selected && branch.some(item=>item.id===object.id), ancestor = ancestors.some(item=>item.id===object.id);
      node.className = `ontology-node ${object.parentId?'':'root-node'} ${children(object.id).length?'branch-node':'leaf-node'} ${focused?.id===object.id?'focused-node':''} ${active?'selected-node':''} ${child?'child-node':''} ${ancestor?'ancestor-node':''}`;
      node.tabIndex = !selected || active || child || ancestor ? 0 : -1;
      node.setAttribute('aria-pressed',String(active));
      node.setAttribute('aria-hidden',String(!!selected&&!active&&!child&&!ancestor));
      node.inert = !!selected&&!active&&!child&&!ancestor;
      node.querySelector('.node-level').textContent=ancestor?(object.id===selected.parentId?'父级':'上级'):'';
      node.setAttribute('aria-label',ancestor?`返回上级本体：${object.name}`:`本体：${object.name}，${children(object.id).length} 个下级，${object.properties.length} 个属性`);
    }
    $('selection-caption').hidden = !selected&&!focused;
    $('branch-caption').hidden = !selected;
    if (selected) {
      $('selection-caption').innerHTML = `${escape(selected.description)}<span>${branch.length?branch.length+' 个直属下级':'末级本体'} · ${selected.properties.length} 个自身属性</span>`;
      $('branch-caption').textContent = branch.length ? `下级本体 · ${branch.length} 个` : `本体属性 · ${selected.properties.length} 个`;
      $('drawer-title').textContent = selected.name;
      $('drawer-summary').innerHTML = `<span class="drawer-code">${escape(selected.key)}</span><p class="drawer-description">${escape(selected.description)}</p><div class="definition-tags"><span>${branch.length?'含下级本体':'末级本体'}</span><span>${selected.parentId?'上级：'+escape(byId.get(selected.parentId).name):'根对象'}</span>${(selected.lifecycle||[]).map(state=>'<span>'+escape(state)+'</span>').join('')}</div>`;
      renderDrawer();
    }
    else if(focused)$('selection-caption').innerHTML=`${escape(focused.description)}<span>已定位 · 点击本体展开${children(focused.id).length?' '+children(focused.id).length+' 个下级':'属性定义'}</span>`;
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
    metricsDirty=true;requestFrame();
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
  function aimAt(id,snap=false) {
    const p=modelLayout.get(id)?.sphere;if(!p)return;
    const yaw=Math.atan2(p.x,p.z),pitch=Math.atan2(p.y,Math.hypot(p.x,p.z));
    const delta=Math.atan2(Math.sin(yaw-ui.yaw),Math.cos(yaw-ui.yaw));
    if(snap||ui.reduceMotion){ui.yaw+=delta;ui.pitch=pitch;focusRotation=null;}
    else focusRotation={yaw:ui.yaw,pitch:ui.pitch,toYaw:ui.yaw+delta,toPitch:pitch,start:performance.now()};
  }
  function focusObject(id) {
    if(!byId.has(id))return;
    ui.focused=id;ui.selected=null;ui.drawer=false;ui.property=null;ui.hover=null;ui.branchOffset=0;ui.panX=0;ui.panY=0;
    if(ui.mode==='2d')ui.zoom=clamp(Math.max(ui.zoom,.68/flatScale(false)),.25,10);
    aimAt(id);selectionTime=performance.now();
    $('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');
    renderState();updateHash();
    status(`已定位${byId.get(id).name}，点击中央本体展开下一级`);
  }
  function selectObject(id) {
    if (!byId.has(id)) return;
    if(ui.selected!==id)ui.branchOffset=0;
    const origin=positions.get(id);if(origin)emitBurst(origin.x,origin.y,.8);
    ui.focused=null;focusRotation=null;ui.selected=id; ui.property=null; ui.tab=children(id).length?'children':'properties'; ui.drawer=true;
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
    ui.focused=null;focusRotation=null;ui.selected=null;ui.drawer=false;ui.property=null;ui.hover=null;ui.panX=0;ui.panY=0;ui.branchOffset=0;
    ui.zoom=1;ui.query='';searchIds.clear();$('ontology-search').value='';$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');
    emitBurst(width*.5,height*.5,1.4);
    renderState();updateHash();status('已返回全部本体总览');
  }
  function updateHash() {
    if(window.MetaOntoOSOrbitBridge){publishState();return;}
    const hash = new URLSearchParams({view:ui.mode});
    if (ui.selected) hash.set('object',ui.selected);
    else if(ui.focused)hash.set('focus',ui.focused);
    history.replaceState(null,'','#'+hash);
  }
  function setMode(mode) {
    ui.mode=mode;ui.panX=0;ui.panY=0;ui.zoom=1;
    ui.reduceMotion=quiet();ui.paused=ui.reduceMotion;
    if(ui.focused)aimAt(ui.focused);
    emitBurst(width*.5,height*.5,1.6);
    renderState();updateHash();
    status(`已切换到${mode==='3d'?'3D原子星图':'2D知识图谱'}，当前本体与搜索条件已保留`);
  }
  $('view-toggle').addEventListener('click',()=>setMode(ui.mode==='3d'?'2d':'3d'));
  function applyMotion(){
    ui.reduceMotion=quiet();ui.paused=ui.reduceMotion;lastTime=0;
    if(ui.reduceMotion&&ui.focused)aimAt(ui.focused,true);
    startTime=performance.now()-2000;selectionTime=performance.now()-1500;
    renderState();status(ui.paused?'动效已暂停':'动效已开启，选择将自动保留');
  }
  $('motion-toggle').addEventListener('click',()=>{
    motionPreference=ui.paused?'playing':'paused';
    try{localStorage.setItem(motionKey,motionPreference);}catch{/* Keep the session preference. */}
    applyMotion();
  });
  window.addEventListener('storage',event=>{
    if(event.key!==motionKey)return;
    motionPreference=['playing','paused'].includes(event.newValue)?event.newValue:'system';applyMotion();
  });
  $('drawer-close').addEventListener('click',()=>{setDrawer(false);nodeElements.get(ui.selected)?.focus({preventScroll:true});});
  function zoom(delta) { ui.zoom=ui.mode==='2d'?clamp(ui.zoom*(delta>0?1.25:.8),.25,10):clamp(Math.round((ui.zoom+delta)*100)/100,.65,1.45);requestFrame();publishState(); }
  $('graph-zoom-in').addEventListener('click',()=>zoom(.1));
  $('graph-zoom-out').addEventListener('click',()=>zoom(-.1));
  $('graph-fit').addEventListener('click',()=>{
    ui.focused=null;ui.hover=null;focusRotation=null;ui.zoom=1;ui.panX=ui.panY=0;
    renderState();updateHash();status('已适应画布，显示全部本体');
  });
  stage.addEventListener('wheel',event=>{
    event.preventDefault();
    if(!ui.selected){zoom(event.deltaY<0?.06:-.06);return;}
    const selected=byId.get(ui.selected),count=children(ui.selected).length||selected.properties.length,window=fanWindow(count);
    scrollBranch(Math.sign(event.deltaY)*Math.max(1,Math.floor(window.visible/3)));
  },{passive:false});
  let dragged=false;
  canvas.addEventListener('pointerdown',event=>{dragged=false;if(ui.selected)return;drag={x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY};canvas.setPointerCapture(event.pointerId);canvas.style.cursor='grabbing';});
  canvas.addEventListener('pointermove',event=>{
    if(!drag)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!dragged&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<=6)return;
    if(!dragged&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>6&&ui.focused){
      if(ui.mode==='2d'){const focus=modelLayout.get(ui.focused),scale=flatScale();ui.panX-=focus.flatX*scale;ui.panY-=focus.flatY*scale;}
      ui.focused=null;focusRotation=null;renderState();updateHash();status('已返回自由浏览，拖动旋转本体星球');
    }
    if(ui.mode==='3d'){ui.yaw+=dx*.007;ui.pitch=clamp(ui.pitch+dy*.006,-Math.PI/2,Math.PI/2);}
    else {ui.panX+=dx;ui.panY+=dy;}
    dragged=dragged||Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>6;
    drag={...drag,x:event.clientX,y:event.clientY};requestFrame();
  });
  stage.addEventListener('pointermove',event=>{if(ui.reduceMotion)return;cosmos.point(event.clientX-canvasBounds.x,event.clientY-canvasBounds.y,width,height);requestFrame(false);});
  stage.addEventListener('pointerleave',()=>{cosmos.resetPointer();requestFrame(false);});
  canvas.addEventListener('click',event=>{if(dragged)return;emitBurst(event.clientX-canvasBounds.x,event.clientY-canvasBounds.y);});
  const releasePointer=()=>{drag=null;canvas.style.cursor='grab';publishState();};
  canvas.addEventListener('pointerup',releasePointer);canvas.addEventListener('pointercancel',releasePointer);
  canvas.style.cursor='grab';

  function search(locate=true) {
    ui.query=$('ontology-search').value.trim().toLowerCase();searchIndex=-1;
    searchMatches=ui.query?objects.filter(object=>(object.name+' '+object.key).toLowerCase().includes(ui.query)):[];
    searchIds=new Set(searchMatches.map(object=>object.id));
    const panel=$('search-results');panel.hidden=!ui.query;
    $('ontology-search').setAttribute('aria-expanded',String(!!ui.query));
    $('ontology-search').removeAttribute('aria-activedescendant');
    panel.innerHTML=ui.query?`<span class="search-summary">${searchMatches.length?'找到 '+searchMatches.length+' 个本体':'没有匹配的本体'}</span>`+searchMatches.map((object,index)=>`<button type="button" class="search-option" role="option" id="orbit-search-${index}" aria-selected="false" data-result="${escape(object.id)}"><span><strong>${escape(object.name)}</strong><small>${escape(pathTo(object.id).map(item=>item.name).join(' / '))}</small></span><span>${escape(object.key)}</span></button>`).join(''):'';
    panel.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>focusObject(button.dataset.result)));
    // Typing starts a new navigation intent. A focused or expanded object from
    // the previous query must not survive an empty or unmatched search.
    if(locate&&(ui.focused||ui.selected)){
      ui.focused=null;focusRotation=null;ui.selected=null;ui.drawer=false;ui.property=null;ui.hover=null;ui.branchOffset=0;
      renderState();updateHash();
    }
    requestFrame();
    publishState();
  }
  $('ontology-search').addEventListener('input',()=>search());
  $('ontology-search').addEventListener('focus',()=>{if(ui.query)search(false);});
  $('ontology-search').addEventListener('keydown',event=>{
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();if(!searchMatches.length)return;
      searchIndex=(searchIndex+(event.key==='ArrowDown'?1:-1)+searchMatches.length)%searchMatches.length;
      $('search-results').hidden=false;$('ontology-search').setAttribute('aria-expanded','true');
      $('ontology-search').setAttribute('aria-activedescendant',`orbit-search-${searchIndex}`);
      $('search-results').querySelectorAll('[role="option"]').forEach((button,index)=>button.setAttribute('aria-selected',String(index===searchIndex)));
      $(`orbit-search-${searchIndex}`).scrollIntoView({block:'nearest'});
    } else if(event.key==='Enter'&&searchMatches.length){event.preventDefault();focusObject(searchMatches[Math.max(0,searchIndex)].id);}
  });
  document.addEventListener('pointerdown',event=>{if(!event.target.closest('.search-wrap')){$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');}});
  app.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      if(ui.focused){overview();event.preventDefault();return;}
      if(!$('search-results').hidden){$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');event.preventDefault();return;}
      if(ui.drawer){setDrawer(false);nodeElements.get(ui.selected)?.focus({preventScroll:true});}
      else if(ui.selected){const parent=byId.get(ui.selected).parentId;parent?selectObject(parent):overview();}
      else if(ui.focused)overview();
      event.preventDefault();
    }
    if(event.target.matches('input'))return;
    if(ui.selected&&stage.contains(event.target)&&(event.key==='PageDown'||event.key==='PageUp')){
      event.preventDefault();
      const selected=byId.get(ui.selected),count=children(ui.selected).length||selected.properties.length;
      scrollBranch(fanWindow(count).visible*(event.key==='PageDown'?1:-1));return;
    }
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
    canvasBounds=canvas.getBoundingClientRect();
    const dpr=Math.min(devicePixelRatio||1,width<600?1.25:1.5);
    canvas.width=Math.max(1,Math.round(width*dpr));canvas.height=Math.max(1,Math.round(height*dpr));ctx.setTransform(dpr,0,0,dpr,0,0);
    metricsDirty=true;
    requestFrame();
  }
  new ResizeObserver(dimensions).observe(stage);
  window.addEventListener('resize',()=>{stage.inert=ui.drawer&&innerWidth<=760;requestFrame();});
  reduced.addEventListener('change',()=>{if(motionPreference==='system')applyMotion();});
  function suspend(){cancelAnimationFrame(frame);clearTimeout(timer);frame=0;timer=0;lastTime=0;}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else requestFrame();});
  const observer=new IntersectionObserver(entries=>{onScreen=entries[0].isIntersecting;if(onScreen)requestFrame();else suspend();});
  observer.observe(stage);

  function radius() { return Math.min(width*.29,height*.30,260)*ui.zoom; }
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
    const meta=modelLayout.get(object.id);
    const focus=modelLayout.get(ui.focused),r=flatScale(),cx=width*.5+ui.panX-(focus?.flatX||0)*r,cy=height*.5+ui.panY-(focus?.flatY||0)*r;
    return {x:cx+meta.flatX*r,y:cy+meta.flatY*r,z:object.parentId?0:.2,scale:r};
  }
  function flatScale(withZoom=true){return Math.min(Math.max(80,width-90)/flatBounds.width,Math.max(80,height-275)/flatBounds.height,1.15)*(withZoom?ui.zoom:1);}
  function anchor() {return {x:width*(innerWidth<=760?.28:.30),y:height*.5};}
  function ancestorLayout(index,count) {
    if(innerWidth<=760){
      const current=anchor(),gap=Math.min(96,Math.max(50,(current.y-145)/Math.max(1,count)));
      return {x:current.x,y:current.y-gap*(count-index),z:1,scale:1};
    }
    const current=anchor(),gap=Math.min(innerWidth<=760?76:170,width*.19,(current.x-(innerWidth<=760?45:65))/Math.max(count,1));
    return {x:current.x-gap*(count-index),y:current.y,z:1,scale:1};
  }
  function branchLayout(count,index) {
    const {visible,offset}=fanWindow(count),gap=Math.min(68,Math.max(80,height-268)/Math.max(visible-1,1)),start=height*.5-gap*(visible-1)/2;
    return {x:Math.min(width*.80,width-branchRowWidth/2-16),y:start+(index-offset)*gap,z:1,scale:1,inside:index>=offset&&index<offset+visible};
  }
  function fanWindow(count) {
    const minimumGap=count>10?34:64;
    const visible=Math.min(count,Math.max(1,Math.floor(Math.max(0,height-268)/minimumGap)+1));
    return {visible,offset:clamp(Math.floor(ui.branchOffset),0,Math.max(0,count-visible))};
  }
  function scrollBranch(delta) {
    if(!ui.selected)return;
    const selected=byId.get(ui.selected),count=children(ui.selected).length||selected.properties.length,current=fanWindow(count);
    const offset=clamp(current.offset+delta,0,Math.max(0,count-current.visible));
    if(offset===current.offset)return;
    ui.branchOffset=offset;requestFrame();publishState();
    status(`正在显示第${offset+1}至${offset+current.visible}项，共${count}项`);
  }
  function spring(pos,target,step) {
    if(ui.reduceMotion){pos.x=target.x;pos.y=target.y;pos.vx=0;pos.vy=0;pos.opacity=target.opacity;return;}
    const damping=Math.pow(.71,step);
    pos.vx=(pos.vx+(target.x-pos.x)*.085*step)*damping;
    pos.vy=(pos.vy+(target.y-pos.y)*.085*step)*damping;
    pos.x+=pos.vx*step;pos.y+=pos.vy*step;pos.opacity+=(target.opacity-pos.opacity)*Math.min(1,.11*step);
  }
  function setNodeInteractive(element,interactive) {
    // Scrolling or resizing can move the focused row out of the fan window.
    // Keep keyboard navigation in the graph before making that row inert.
    if(!interactive&&element.contains(document.activeElement))nodeElements.get(ui.selected)?.focus({preventScroll:true});
    if(element.inert!==!interactive)element.inert=!interactive;
    if(element.tabIndex!==(interactive?0:-1))element.tabIndex=interactive?0:-1;
    if(element.getAttribute('aria-hidden')!==String(!interactive))element.setAttribute('aria-hidden',String(!interactive));
  }
  function measureNodes() {
    // Read geometry as one batch after state/size changes, before any frame writes.
    for(const metric of nodeMetrics.values()){
      metric.width=metric.element.offsetWidth;metric.height=metric.element.offsetHeight;
      metric.orbX=metric.orb.offsetLeft+metric.orb.offsetWidth/2;
      metric.orbY=metric.orb.offsetTop+metric.orb.offsetHeight/2;metric.orbWidth=metric.orb.offsetWidth;
      metric.nameX=metric.name.offsetLeft;metric.nameY=metric.name.offsetTop;
      metric.nameWidth=metric.name.offsetWidth;metric.nameHeight=metric.name.offsetHeight;
    }
    for(const pos of propPositions.values()){pos.width=pos.element.offsetWidth;pos.height=pos.element.offsetHeight;}
    branchRowWidth=stage.querySelector('.child-node,.property-node')?.offsetWidth||0;
    captionWidth=$('selection-caption').offsetWidth;metricsDirty=false;
  }
  function positionNodes(step,now) {
    if(metricsDirty)measureNodes();
    const selected=byId.get(ui.selected),branch=selected?children(selected.id):[],window=fanWindow(branch.length||selected?.properties.length||0),visible=new Set(branch.slice(window.offset,window.offset+window.visible).map(item=>item.id)),ancestors=selected?pathTo(selected.id).slice(0,-1):[];
    const neighbors=ui.hover&&!ui.query&&!selected?new Set([ui.hover,...links.filter(link=>link.a===ui.hover||link.b===ui.hover).flatMap(link=>[link.a,link.b])]):null;
    if(selected)ui.branchOffset=window.offset;
    for(const object of objects){
      const p=modelLayout.get(object.id).sphere;
      let target=selected?{x:positions.get(object.id)?.x||width*.5,y:positions.get(object.id)?.y||height*.5,z:0,scale:1}:ui.mode==='3d'?project(p.x,p.y,p.z):flatTarget(object);
      let opacity=ui.mode==='3d'?clamp(.85+target.z*.15,.7,1):1;
      if(ui.query&&!searchIds.has(object.id))opacity*=ui.focused?.5:.35;
      if(neighbors&&!neighbors.has(object.id))opacity*=.35;
      if(selected){
        if(object.id===selected.id){target={...anchor(),z:1,scale:1};opacity=1;}
        else if(visible.has(object.id)){target=branchLayout(branch.length,branch.findIndex(item=>item.id===object.id));opacity=1;}
        else if(ancestors.some(item=>item.id===object.id)){target=ancestorLayout(ancestors.findIndex(item=>item.id===object.id),ancestors.length);opacity=.82;}
        else opacity=0;
      }
      let pos=positions.get(object.id);
      if(!pos){pos={x:width*.5,y:height*.5,vx:0,vy:0,opacity:0};positions.set(object.id,pos);}
      if(!ui.reduceMotion&&!selected){const intro=clamp((now-startTime-object.index*Math.min(13,500/Math.max(objects.length,1)))/1300,0,1),ease=1-Math.pow(1-intro,3);target={...target,x:width*.5+(target.x-width*.5)*ease,y:height*.5+(target.y-height*.5)*ease};opacity*=ease;}
      const scale=selected||ui.focused===object.id?1:ui.mode==='3d'?clamp(target.scale,.78,1.18):target.scale;
      const element=nodeElements.get(object.id);
      const metric=nodeMetrics.get(object.id);
      // Project the visible sphere, rather than the button plus its caption.
      // The same correction keeps a located pole node exactly in the center.
      if(!selected||object.id===selected.id||ancestors.some(item=>item.id===object.id)){
        target.x-=(metric.orbX-metric.width/2)*scale;target.y-=(metric.orbY-metric.height/2)*scale;
      }
      spring(pos,{...target,opacity},step);pos.z=target.z;pos.targetOpacity=opacity;
      const interactive=!selected||object.id===selected.id||visible.has(object.id)||ancestors.some(item=>item.id===object.id);
      element.style.transform=`translate(${pos.x-metric.width/2}px,${pos.y-metric.height/2}px) scale(${scale})`;
      element.style.opacity=pos.opacity.toFixed(3);element.style.zIndex=selected||ui.focused===object.id?10:Math.round((target.z+1)*4+2);
      element.classList.toggle('back-node',!selected&&ui.mode==='3d'&&target.z<-.1);
      const showLabel=!!selected||ui.focused===object.id||ui.hover===object.id||(!object.parentId&&roots.length<=12)||(ui.mode==='2d'&&(children(object.id).length?scale>.48:scale>1.15));
      element.classList.toggle('lod-hidden',!showLabel);
      element.style.setProperty('--label-scale',String(ui.mode==='2d'&&!selected&&ui.focused!==object.id?1/Math.min(scale,1):1));
      pos.material={x:pos.x+(metric.orbX-metric.width/2)*scale,y:pos.y+(metric.orbY-metric.height/2)*scale,radius:metric.orbWidth*.46*scale,compact:visible.has(object.id),family:modelLayout.get(object.id).family};
      const body=pos.material;
      pos.inView=body.x+body.radius>-40&&body.x-body.radius<width+40&&body.y+body.radius>-40&&body.y-body.radius<height+40;
      element.style.visibility=pos.opacity<.01||!pos.inView?'hidden':'visible';
      setNodeInteractive(element,interactive&&pos.inView);
      pos.scale=scale;
    }
    // Query nearby particle centers instead of comparing every label to every
    // object when the knowledge graph is zoomed in. Geometry stays cached.
    const labelCells=new Map(),labelCellSize=96;let maxBodyRadius=0;
    if(!selected)for(const [id,pos] of positions){
      if(pos.opacity<.3||!pos.inView)continue;
      const body=pos.material,key=Math.floor(body.x/labelCellSize)+','+Math.floor(body.y/labelCellSize),cell=labelCells.get(key)||[];
      cell.push({id,body});labelCells.set(key,cell);maxBodyRadius=Math.max(maxBodyRadius,body.radius+2);
    }
    if(!selected)for(const object of objects){
      const pos=positions.get(object.id),metric=nodeMetrics.get(object.id);
      if(ui.focused===object.id||!pos.inView||nodeElements.get(object.id).classList.contains('lod-hidden'))continue;
      const left=pos.x+(metric.nameX-metric.width/2)*pos.scale,top=pos.y+(metric.nameY-metric.height/2)*pos.scale;
      const labelScale=ui.mode==='2d'?Math.max(1,pos.scale):pos.scale;
      const center=left+metric.nameWidth*pos.scale/2,labelWidth=metric.nameWidth*labelScale;
      const right=center+labelWidth/2,bottom=top+metric.nameHeight*labelScale;
      let overlaps=false;
      const firstX=Math.floor((center-labelWidth/2-maxBodyRadius)/labelCellSize),lastX=Math.floor((right+maxBodyRadius)/labelCellSize),firstY=Math.floor((top-maxBodyRadius)/labelCellSize),lastY=Math.floor((bottom+maxBodyRadius)/labelCellSize);
      for(let x=firstX;x<=lastX&&!overlaps;x++)for(let y=firstY;y<=lastY&&!overlaps;y++)for(const {id,body} of labelCells.get(x+','+y)||empty){
        if(id!==object.id&&Math.hypot(body.x-clamp(body.x,center-labelWidth/2,right),body.y-clamp(body.y,top,bottom))<body.radius+2){overlaps=true;break;}
      }
      nodeElements.get(object.id).classList.toggle('label-hidden',overlaps);
    }
    if(!selected&&ui.focused){
      const source=positions.get(ui.focused).material,caption=$('selection-caption');
      caption.style.left=`${source.x-captionWidth/2}px`;caption.style.top=`${source.y+95}px`;
    }
    if(selected){
      const source=positions.get(selected.id),caption=$('selection-caption');
      caption.style.left=`${source.x-captionWidth/2}px`;caption.style.top=`${source.y+95}px`;
      const count=branch.length||selected.properties.length,first=branchLayout(count,window.offset),label=$('branch-caption');label.style.left=`${first.x-90}px`;label.style.top=`${first.y-45}px`;
      const branchText=`${branch.length?'下级本体':'本体属性'} · ${count} 个${window.visible<count?' · '+(window.offset+1)+'–'+(window.offset+window.visible)+' · 滚动查看':''}`;
      if(label.textContent!==branchText)label.textContent=branchText;
      const hint=window.visible<count?'滚轮 / PgUp、PgDn 浏览 · 点击继续展开':branch.length?'点击下级展开 · 点击父级返回':'点击属性查看 · 点击父级返回';
      if($('interaction-hint').textContent!==hint)$('interaction-hint').textContent=hint;
      for(const pos of propPositions.values()){
        const target=branchLayout(selected.properties.length,pos.index),delay=pos.index*65;
        const opacity=target.inside&&(ui.reduceMotion||now-selectionTime>200+delay)?1:0;
        spring(pos,{...target,opacity},step);pos.targetOpacity=opacity;
        pos.element.style.transform=`translate(${pos.x-pos.width/2}px,${pos.y-pos.height/2}px)`;
        pos.element.style.opacity=pos.opacity.toFixed(3);
        setNodeInteractive(pos.element,target.inside);
        pos.element.style.visibility=pos.opacity<.01?'hidden':'visible';
      }
    }
    layoutMoving=[...positions.values(),...propPositions.values()].some(pos=>Math.abs(pos.vx)+Math.abs(pos.vy)>.12||Math.abs(pos.opacity-pos.targetOpacity)>.01);
    layoutDirty=false;
  }

  function coreAnchor() {
    return ui.selected?(positions.get(ui.selected)?.material?.x||anchor().x):width*.5;
  }
  function renderCore(alpha) {
    cosmos.field({width,height,time:ui.time,mode:ui.mode,radius:radius(),alpha,quiet:ui.reduceMotion,selected:!!ui.selected,yaw:ui.yaw,pitch:ui.pitch,intro:ui.reduceMotion?1:clamp((performance.now()-startTime)/1700,0,1)});
  }
  function pointAt(a,c1,c2,b,t) {
    const s=1-t;return {x:s*s*s*a.x+3*s*s*t*c1.x+3*s*t*t*c2.x+t*t*t*b.x,y:s*s*s*a.y+3*s*s*t*c1.y+3*s*t*t*c2.y+t*t*t*b.y};
  }
  function connection(a,b,color,alpha,index,focused=false) {
    if(alpha<.02)return false;
    const length=Math.hypot(b.x-a.x,b.y-a.y),start=a.radius?a.radius+2:0,end=b.radius?b.radius+2:0;
    if(length<=start+end+1)return false;
    const ux=(b.x-a.x)/length,uy=(b.y-a.y)/length;
    a={x:a.x+ux*start,y:a.y+uy*start};b={x:b.x-ux*end,y:b.y-uy*end};
    const dx=b.x-a.x,dy=b.y-a.y;
    const c1=focused?{x:a.x+dx*.48,y:a.y}:{x:a.x+dx*.35-dy*.12,y:a.y+dy*.35+dx*.12};
    const c2=focused?{x:b.x-dx*.35,y:b.y}:{x:a.x+dx*.7-dy*.12,y:a.y+dy*.7+dx*.12};
    ctx.globalAlpha=alpha;ctx.strokeStyle=color;ctx.lineWidth=focused?1.5:ui.mode==='2d'?1.15:1.05;
    const straight=ui.mode==='2d'&&!ui.selected;
    ctx.beginPath();ctx.moveTo(a.x,a.y);if(straight)ctx.lineTo(b.x,b.y);else ctx.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,b.x,b.y);ctx.stroke();
    if(!focused&&(ui.reduceMotion||index%17!==0))return true;
    const t=((ui.time*(focused?.22:.10)+index*.137)%1+1)%1;
    const pulse=straight?{x:a.x+dx*t,y:a.y+dy*t}:pointAt(a,c1,c2,b,t),dark=app.dataset.theme==='dark';
    if(dark)cosmos.glow(pulse.x,pulse.y,focused?10:7,color,alpha*.7);
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(pulse.x,pulse.y,focused?1.8:1.3,0,tau);ctx.fill();
    for(let tail=1;tail<=(focused?8:2);tail++) {
      const at=(t-tail*.009+1)%1,point=straight?{x:a.x+dx*at,y:a.y+dy*at}:pointAt(a,c1,c2,b,at);
      ctx.globalAlpha=alpha*(1-tail/9)*.5;
      ctx.beginPath();ctx.arc(point.x,point.y,focused?1.5:1,0,tau);ctx.fill();
    }
    ctx.globalAlpha=alpha*.15;ctx.beginPath();ctx.arc(pulse.x,pulse.y,focused?7:4,0,tau);ctx.fill();ctx.globalAlpha=1;
    return true;
  }
  function paint(now) {
    frame=0;if(document.hidden||!onScreen||!width||!height)return;
    const paintStarted=performance.now();
    const dt=lastTime?Math.min(100,now-lastTime):16.7;lastTime=now;const step=Math.min(2.4,dt/16.7),ambient=!ui.paused&&!ui.reduceMotion&&objects.length>0;
    const rotating=ambient&&!ui.selected&&!ui.focused&&!focusRotation&&!drag&&!ui.hover&&ui.mode==='3d';
    const entering=!ui.reduceMotion&&objects.length>0&&(now-startTime<1900||now-selectionTime<1300);
    if(ambient)ui.time+=dt/1000;
    if(focusRotation){
      const t=clamp((now-focusRotation.start)/950,0,1),ease=t*t*(3-2*t);
      ui.yaw=focusRotation.yaw+(focusRotation.toYaw-focusRotation.yaw)*ease;
      ui.pitch=focusRotation.pitch+(focusRotation.toPitch-focusRotation.pitch)*ease;
      layoutDirty=true;
      if(t===1){focusRotation=null;publishState();}
    }
    if(rotating){ui.yaw+=dt*.000045;layoutDirty=true;}
    if(layoutDirty||layoutMoving||entering)positionNodes(step,now);
    ctx.clearRect(0,0,width,height);
    cosmos.background({width,height,time:ui.time,quiet:ui.reduceMotion});
    if(objects.length)renderCore(ui.reduceMotion?1:clamp((now-startTime)/1500,0,1));
    if(!ui.selected){
      let visibleConnections=0;
      const spatial=ui.mode==='3d',budget=width<600?48:96;
      (spatial?spatialLinks:links).forEach((link,index)=>{
        const a=positions.get(link.a),b=positions.get(link.b);
        if((a.material.x<0&&b.material.x<0)||(a.material.x>width&&b.material.x>width)||(a.material.y<0&&b.material.y<0)||(a.material.y>height&&b.material.y>height))return;
        const focused=Boolean((ui.hover||ui.focused)&&[link.a,link.b].includes(ui.hover||ui.focused));
        // A bounded relation layer leaves the original sphere, rings and motion intact.
        if(spatial&&!focused&&(visibleConnections>=budget||Math.max(a.z,b.z)<-.15))return;
        const depth=spatial&&!focused ? .6+.4*clamp((Math.min(a.z,b.z)+1)/2,0,1) : 1;
        const alpha=Math.min(a.opacity,b.opacity)*(focused?.85:link.type==='relation'?.56:.46)*depth;
        if(connection(a.material||a,b.material||b,link.type==='relation'?palette.relation:palette.hierarchy,alpha,index,focused)&&spatial&&!focused)visibleConnections++;
      });
    } else {
      const source=positions.get(ui.selected),branch=children(ui.selected),targets=branch.length?branch.map(object=>positions.get(object.id)):[...propPositions.values()];
      const fade=ui.reduceMotion?1:clamp((now-selectionTime)/650,0,1);
      const origin=source.material||source;
      targets.forEach((target,index)=>connection({x:origin.x+(origin.radius||30)*.75,y:origin.y},target.material||{x:target.x-(innerWidth<=760?61:79),y:target.y},palette.hierarchy,Math.min(source.opacity,target.opacity)*.68*fade,index,true));
      const path=pathTo(ui.selected);
      path.slice(0,-1).forEach((object,index)=>{
        const parent=positions.get(object.id),child=positions.get(path[index+1].id);
        const from=parent.material||parent,to=child.material||child;
        connection({x:from.x+(from.radius||20)*.7,y:from.y},{x:to.x-(to.radius||30)*.75,y:to.y},palette.hierarchy,Math.min(parent.opacity,child.opacity)*.65,index+7,true);
      });
    }
    for(const object of [...objects].sort((a,b)=>(positions.get(a.id)?.z||0)-(positions.get(b.id)?.z||0))) {
      const pos=positions.get(object.id);if(!pos?.material||pos.opacity<.02||!pos.inView)continue;
      cosmos.neuron({...pos.material,time:ui.time,seed:object.index,alpha:pos.opacity,knowledge:ui.mode==='2d'&&!ui.selected&&ui.focused!==object.id,active:ui.selected===object.id||ui.focused===object.id||ui.hover===object.id});
    }
    if(ambient&&ui.time>=nextPulse){cosmos.burst(coreAnchor(),height*.5,ui.time,.6,32);nextPulse=ui.time+6.5;}
    cosmos.explosions(ui.time,ui.reduceMotion);
    // Material animation runs independently after the DOM layout has settled.
    if(ambient||layoutMoving||entering||focusRotation){
      const fps=drag||entering||now<interactionUntil||(layoutMoving&&!rotating)?60:width<600?24:30;
      timer=setTimeout(()=>{timer=0;requestFrame(false);},Math.max(0,1000/fps-(performance.now()-paintStarted)));
    }
  }
  function requestFrame(invalidate=true){
    if(invalidate){layoutDirty=true;interactionUntil=performance.now()+700;if(timer){clearTimeout(timer);timer=0;}}
    if(!frame&&!timer&&!document.hidden&&onScreen)frame=requestAnimationFrame(paint);
  }
  const initial=new URLSearchParams(location.hash.slice(1));
  if(['2d','3d'].includes(initial.get('view')))ui.mode=initial.get('view');
  if(byId.has(initial.get('object'))){ui.selected=initial.get('object');ui.tab=children(ui.selected).length?'children':'properties';ui.drawer=true;}
  else if(byId.has(initial.get('focus'))){ui.focused=initial.get('focus');aimAt(ui.focused,true);}
  const restored=window.MetaOntoOSOrbitInitial;
  if(restored&&typeof restored==='object'){
    if(motionPreference==='system'&&['playing','paused'].includes(restored.motion))motionPreference=restored.motion;
    if(['2d','3d'].includes(restored.mode)){ui.mode=restored.mode;ui.reduceMotion=quiet();ui.paused=ui.reduceMotion;}
    if(byId.has(restored.selected)){ui.selected=restored.selected;ui.drawer=!!restored.drawer;ui.tab=children(ui.selected).length&&restored.tab==='children'?'children':'properties';ui.property=byId.get(ui.selected).properties.some(property=>property.id===restored.property)?restored.property:null;selectionTime=performance.now();}
    else if(byId.has(restored.focused)){ui.focused=restored.focused;ui.selected=null;ui.drawer=false;}
    ui.zoom=Number.isFinite(restored.zoom)?clamp(restored.zoom,ui.mode==='2d'?.25:.65,ui.mode==='2d'?10:1.45):1;
    ui.branchOffset=Number.isFinite(restored.branchOffset)?Math.max(0,Math.floor(restored.branchOffset)):0;
    ui.yaw=Number.isFinite(restored.yaw)?restored.yaw:ui.yaw;ui.pitch=Number.isFinite(restored.pitch)?clamp(restored.pitch,-Math.PI/2,Math.PI/2):ui.pitch;
    $('ontology-search').value=typeof restored.query==='string'?restored.query.slice(0,500):'';
    if($('ontology-search').value){search(false);$('search-results').hidden=true;$('ontology-search').setAttribute('aria-expanded','false');}
    if(ui.focused)aimAt(ui.focused,true);
  }
  dimensions();syncTheme();renderState();
  if(modelReady&&objects.length)emitBurst(width*.5,height*.5,1.7);
})();
