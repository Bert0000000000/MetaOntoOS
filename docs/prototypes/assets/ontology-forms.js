(() => {
  'use strict';
  const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const option = (value, label) => ({value, label});
  const kinds = {concept:'概念',term:'术语',unit:'单位',enum:'枚举',time:'时间口径',metric:'指标口径'};
  const types = {string:'文本',number:'数值',boolean:'布尔',date:'日期',enum:'枚举',reference:'对象引用'};
  function definitions(store, collection, objectId, data = {}) {
    const w = store.working, object = w.objects.find(o => o.id === (data.objectId || objectId));
    const objectOptions = w.objects.map(o => option(o.id,o.name));
    const tree = window.OntologyState.objectHierarchy(store);
    const parentOptions = w.objects.filter(o=>o.id!==data.id&&!tree.find(node=>node.id===o.id)?.path.includes(data.id)).map(o=>option(o.id,o.name));
    const props = (object?.properties || []).map(p => option(p.id,p.name));
    const sources = store.sources.map(s => option(s.id,s.name));
    const semantics = store.semantics.items.filter(s => s.versions.length).map(s => option(s.id,s.versions.at(-1).snapshot.name));
    const field = (key,label,type='text',options=null) => ({key,label,type,options});
    const base = [field('name','名称'),field('key','定义标识'),field('description','业务说明','textarea'),field('examples','业务示例','textarea')];
    const owner = field('objectId','所属本体对象','select',objectOptions);
    const schemas = {
      objects: [...base,field('parentId','上级对象（组织层级）','select',parentOptions),field('identifier','对象身份说明'),field('lifecycle','生命周期状态','list')],
      properties: [field('name','属性名称'),field('key','属性标识'),field('type','业务类型','select',Object.entries(types).map(([v,n])=>option(v,n))),field('origin','属性来源','select',[option('source','来源属性'),option('platform','平台维护属性'),option('derived','计算推导属性')]),field('required','是否必填','boolean'),field('description','业务说明','textarea'),field('examples','属性示例','textarea'),field('semanticId','关联语义','select',semantics),field('unitSemanticId','单位语义','select',semantics.filter(s=>store.semantics.items.find(i=>i.id===s.value).versions.at(-1).snapshot.kind==='unit')),field('enumSemanticId','枚举口径','select',semantics.filter(s=>store.semantics.items.find(i=>i.id===s.value).versions.at(-1).snapshot.kind==='enum')),field('formula','推导含义（适用于计算属性）','textarea')],
      relations: [...base,field('from','起点对象','select',objectOptions),field('to','终点对象','select',objectOptions),field('direction','关系方向','select',[option('forward','从起点到终点'),option('bidirectional','双向关联')]),field('cardinality','数量约束','select',[option('1:1','一对一'),option('1:n','一对多'),option('n:n','多对多')]),field('condition','关联条件','textarea')],
      actions: [...base,owner,field('goal','动作目标','textarea'),field('precondition','业务前置条件','textarea'),field('expectedResult','预期结果与核对要求','textarea'),field('providerId','可实施能力（示例引用）','select',sources),field('maintenanceTarget','目标维护位置'),field('confirmation','确认要求（引用企业策略）','select',[option('policy','由企业策略判断'),option('human','示例：需要当次人工确认'),option('preauthorized','示例：满足预授权范围')]),field('failureMeaning','失败的业务含义','textarea'),field('unknownMeaning','结果不明的核对方式','textarea'),field('compensationMeaning','补偿条件与业务含义','textarea')],
      flows: [...base,owner,field('goal','编排目标','textarea'),field('trigger','触发条件'),field('participants','参与者说明'),field('endCondition','结束条件','textarea'),field('scope','适用范围'),field('exceptionPath','异常路径','textarea')],
      bindings: [field('name','绑定名称'),owner,field('sourceId','引用数据源','select',sources),field('sourceEntity','源结构 / 实体名称','select',(store.sources.find(s=>s.id===(data.sourceId||store.sources[0]?.id))?.entities||[]).map(entity=>option(entity.id,objectOptions.find(o=>o.value===entity.id)?.label||entity.name||entity.id))),field('sourceKey','源记录标识字段'),field('maintenanceLocation','维护位置'),field('description','业务对应说明','textarea')],
      rules: [...base,owner,field('kind','规则用途','select',[option('constraint','业务约束'),option('validation','属性校验'),option('condition','业务有效条件'),option('derived','计算推导'),option('metric','指标计算含义')]),field('expression','业务条件 / 计算含义','textarea'),field('priority','优先级','number'),field('scope','适用范围'),field('exceptionCondition','例外条件','textarea'),field('propertyIds','依赖的对象属性','multi',props),field('dependsOnRuleIds','依赖的业务规则','multi',w.rules.filter(r=>r.id!==data.id&&r.objectId===(data.objectId||objectId)).map(r=>option(r.id,r.name)))],
      identityRules: [field('name','识别规则名称'),owner,field('keys','对象识别属性','multi',props),field('matchPolicy','识别与匹配方式','select',[option('exact','精确字段对应（示例）'),option('manual','人工核对（示例）')]),field('description','识别含义','textarea'),field('mergeImpact','合并展示前的影响核对','textarea'),field('splitImpact','解除或拆分前的影响核对','textarea')],
      valueRules: [field('name','取值规则名称'),owner,field('propertyId','业务属性','select',props),field('authoritativeSourceId','权威来源','select',sources),field('prioritySources','来源优先顺序','ordered',sources),field('condition','采用条件','textarea'),field('exceptionHandling','差异与失效处理说明','textarea')],
      semantics: [field('name','规范名称'),field('key','语义标识'),field('kind','语义类别','select',Object.entries(kinds).map(([v,n])=>option(v,n))),field('definition','概念定义','textarea'),field('synonyms','同义词','list'),field('description','业务说明','textarea'),field('examples','正反示例','textarea'),field('scope','适用范围'),field('changeNote','变更说明','textarea'),field('source.title','依据名称'),field('source.version','来源版本'),field('source.location','资料位置'),field('source.excerpt','引用片段','textarea'),field('source.available','依据可用（模拟）','boolean')]
    };
    if(collection==='properties')for(const key of ['semanticId','unitSemanticId','enumSemanticId']){const index=schemas.properties.findIndex(f=>f.key===key);schemas.properties.splice(index+1,0,field(key+'Version',{semanticId:'关联语义版本',unitSemanticId:'单位语义版本',enumSemanticId:'枚举口径版本'}[key]));}
    return schemas[collection] || [];
  }
  function get(data,path) { return path.split('.').reduce((value,key)=>value?.[key],data); }
  function set(data,path,value) { const keys=path.split('.'); const key=keys.pop(); let target=data; for(const k of keys){if(target[k]==null)target[k]={}; target=target[k];} target[key]=value; }
  function control(f,value) {
    const name=e(f.key);
    if(f.type==='textarea') return `<textarea class="textarea" name="${name}" rows="3">${e(value)}</textarea>`;
    if(f.type==='list') return `<input class="input" name="${name}" value="${e((value||[]).join('、'))}" placeholder="以顿号或逗号分隔">`;
    if(f.type==='multi') return `<div class="chip-row">${(f.options||[]).map(o=>`<label class="chip-button"><input type="checkbox" name="${name}" value="${e(o.value)}" ${(value||[]).includes(o.value)?'checked':''}>${e(o.label)}</label>`).join('')||'<span class="muted">请先创建相关定义</span>'}</div>`;
    if(f.type==='ordered'){const selected=(value||[]).map(v=>(f.options||[]).find(o=>o.value===v)).filter(Boolean),choices=[...selected,...(f.options||[]).filter(o=>!selected.some(s=>s.value===o.value))];return `<div class="section-stack">${choices.map(o=>{const i=(value||[]).indexOf(o.value);return `<div class="binding-field-row"><label class="chip-button"><input type="checkbox" name="${name}" value="${e(o.value)}" ${i>=0?'checked':''}>${e(o.label)}</label>${i>=0?`<span>优先 ${i+1}</span><button type="button" class="button small" data-action="row-up" data-array="${name}" data-index="${i}" ${i===0?'disabled':''}>上移</button><button type="button" class="button small" data-action="row-down" data-array="${name}" data-index="${i}" ${i===value.length-1?'disabled':''}>下移</button>`:''}</div>`;}).join('')}</div>`;}
    if(f.type==='boolean') return `<select class="select" name="${name}"><option value="true" ${value===true?'selected':''}>是</option><option value="false" ${value!==true?'selected':''}>否</option></select>`;
    if(f.type==='select') {const choices=[...(f.options||[])];if(value&&!choices.some(o=>o.value===value))choices.unshift(option(value,value==='text'?'文本':value));return `<select class="select" name="${name}"><option value="">${f.key==='parentId'?'无上级（根对象）':'请选择'}</option>${choices.map(o=>`<option value="${e(o.value)}" ${value===o.value?'selected':''}>${e(o.label)}</option>`).join('')}</select>`;}
    return `<input class="input" name="${name}" type="${f.type==='number'?'number':'text'}" value="${e(value)}">`;
  }
  function fieldMarkup(f,data) { const tag=f.type==='multi'||f.type==='ordered'?'div':'label';return `<${tag} class="field ${f.type==='textarea'||f.type==='multi'||f.type==='ordered'?'full':''}"><span class="field-label">${e(f.label)}</span>${control(f,get(data,f.key))}</${tag}>`; }
  function nestedRows(store,collection,data,objectId) {
    const row = (name,fields,values) => `<div class="form-section-title"><h3>${name}</h3><button type="button" class="button small" data-action="row-add" data-array="${fields.array}">添加${name}</button></div>${(values||[]).map((v,i)=>`<section class="reference-card"><div class="panel-heading"><strong>${name} ${i+1}</strong><div>${['steps','parameters','settings.values'].includes(fields.array)?`<button type="button" class="button small" data-action="row-up" data-array="${fields.array}" data-index="${i}" ${i===0?'disabled':''}>上移</button><button type="button" class="button small" data-action="row-down" data-array="${fields.array}" data-index="${i}" ${i===values.length-1?'disabled':''}>下移</button>`:''}<button type="button" class="button small quiet" data-action="row-remove" data-array="${fields.array}" data-index="${i}">移除此项</button></div></div><div class="field-grid">${(typeof fields.entries==='function'?fields.entries(v,i):fields.entries).map(f=>fieldMarkup({...f,key:`${fields.array}.${i}.${f.key}`},data)).join('')}</div>${fields.extra?fields.extra(v,i):''}</section>`).join('')}`;
    const optionObjects=store.working.objects.map(o=>option(o.id,o.name));
    if(collection==='actions')return row('动作参数',{array:'parameters',entries:[{key:'name',label:'参数名称'},{key:'type',label:'业务类型',type:'select',options:Object.entries(types).map(([v,n])=>option(v,n))},{key:'required',label:'必填',type:'boolean'},{key:'propertyId',label:'对应对象属性',type:'select',options:(store.working.objects.find(o=>o.id===(data.objectId||objectId))?.properties||[]).map(p=>option(p.id,p.name))},{key:'constraint',label:'业务参数约束',type:'textarea'},{key:'description',label:'参数说明',type:'textarea'}]},data.parameters);
    if(collection==='flows'){
      const R=window.ApplicationFlowReference,catalog=R.readCatalog(window.localStorage,window.ApplicationState);
      const entries=step=>[{key:'name',label:'步骤名称'},{key:'kind',label:'步骤用途',type:'select',options:[option('start','开始'),option('action','引用本体动作'),option('application-flow','引用应用流程'),option('condition','条件分支'),option('end','结束')]},...(step.kind==='application-flow'?[
        {key:'applicationId',label:'所属应用',type:'select',options:catalog.apps.filter(app=>!app.deleted).map(app=>option(app.id,app.name+' · '+app.id))},
        {key:'flowId',label:'应用内已发布流程（独立 ID）',type:'select',options:R.listFlows(catalog,step.applicationId).map(flow=>option(flow.id,flow.name+' · '+flow.id))},
        {key:'flowVersion',label:'固定流程发布版本',type:'select',options:R.listVersions(catalog,step.applicationId,step.flowId).map(version=>option(version.version,'v'+version.version+' · '+version.snapshot.name))}
      ]:[{key:'actionId',label:'引用本体动作',type:'select',options:store.working.actions.filter(a=>a.objectId===(data.objectId||objectId)).map(a=>option(a.id,a.name))}]),{key:'condition',label:'分支条件',type:'textarea'},{key:'nextIds',label:'后续步骤',type:'multi',options:(data.steps||[]).map(s=>option(s.id,s.name||'未命名步骤'))},{key:'inputs',label:'输入说明'},{key:'outputs',label:'输出说明'}];
      return `<div class="draft-notice">本体保存语义组合与固定引用。业务流程和表单在所属应用中创建、编辑与发布。</div>`+row('编排步骤',{array:'steps',entries,extra:step=>step.kind==='application-flow'?`<p class="muted">共享本体关联：${e(R.listVersions(catalog,step.applicationId,step.flowId).find(version=>version.version===step.flowVersion)?.snapshot.objectRefs?.map(ref=>store.working.objects.find(object=>object.id===ref.id)?.name||ref.name||ref.id).join('、')||'先选择已发布流程版本')}。移除此项仅解除本体引用。</p><a class="button small" href="${e(R.applicationUrl(step.applicationId,step.flowId,window.DshEmbed))}" data-testid="edit-source-application-flow">去所属应用编辑流程</a>`:''},data.steps);
    }
    if(collection==='bindings')return row('属性对应',{array:'mappings',entries:[{key:'propertyId',label:'本体属性',type:'select',options:(store.working.objects.find(o=>o.id===(data.objectId||objectId))?.properties||[]).map(p=>option(p.id,p.name))},{key:'sourceField',label:'源字段名称'}]},data.mappings);
    if(collection==='semantics') {
      const settings=data.settings||{};
      const sf=(key,label,type='text')=>fieldMarkup({key:'settings.'+key,label,type},data);
      let content='';
      if(data.kind==='unit')content=sf('symbol','单位符号')+sf('meaning','单位业务含义')+sf('referenceUnit','参考单位')+sf('attributes','适用属性');
      if(data.kind==='enum')content=row('枚举项',{array:'settings.values',entries:[{key:'value',label:'示例值'},{key:'label',label:'规范含义'},{key:'description',label:'业务说明'}]},settings.values);
      if(data.kind==='time')content=sf('timezone','时区')+sf('period','周期')+sf('start','示例开始日期')+sf('end','示例结束日期');
      if(data.kind==='metric')content=sf('inputConcept','输入概念')+sf('unit','指标单位')+sf('formula','计算含义','textarea')+sf('grain','统计粒度')+sf('timeScope','时间范围')+sf('include','纳入条件','textarea')+sf('exclude','排除条件','textarea');
      content=`<div class="field-grid">${content}</div>`+row('语义映射',{array:'mappings',entries:[{key:'sourceType',label:'来源类别',type:'select',options:[option('system','系统词汇'),option('knowledge','知识资料'),option('ontology','本体概念')]},{key:'sourceName',label:'来源名称'},{key:'sourceVersion',label:'来源版本'},{key:'sourceTerm',label:'原始表述'},{key:'targetRef',label:'目标语义 / 本体概念'},{key:'targetVersion',label:'目标版本'},{key:'status',label:'核对状态',type:'select',options:[option('confirmed','已核对'),option('pending','待核对或有差异')]},{key:'available',label:'来源可用（模拟）',type:'boolean'},{key:'note',label:'对应说明与差异',type:'textarea'}]},data.mappings);
      return content;
    }
    return '';
  }
  function render(store,collection,data,objectId) {return `<form id="definition-form" class="editor-form" novalidate><div class="field-grid">${definitions(store,collection,objectId,data).map(f=>fieldMarkup(f,data)).join('')}</div>${nestedRows(store,collection,data,objectId)}</form>`;}
  function gather(form,store,collection,original,objectId) {
    const data=JSON.parse(JSON.stringify(original)); const values=new FormData(form);
    const fields=definitions(store,collection,objectId,data);
    for(const f of fields){let value=values.get(f.key); if(f.type==='multi'||f.type==='ordered')value=values.getAll(f.key); else if(f.type==='boolean')value=value==='true'; else if(f.type==='number')value=Number(value);else if(f.type==='list')value=String(value||'').split(/[、，,\n]/).map(s=>s.trim()).filter(Boolean);set(data,f.key,value??'');}
    for(const [name,value] of values){if(fields.some(f=>f.key===name))continue; let next=value;if(/\.required$|\.available$/.test(name))next=value==='true';if(/\.nextIds$/.test(name))next=values.getAll(name);set(data,name,next);}
    for(const step of data.steps||[]){const i=data.steps.indexOf(step);step.nextIds=values.getAll(`steps.${i}.nextIds`);}
    return data;
  }
  window.OntologyForms={definitions,render,gather,get,set,kinds,types};
})();
