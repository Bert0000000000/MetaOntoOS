(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.DataState = api;
  else if (!(typeof module === 'object' && module.exports)) root.DataState = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Deliberately local simulation: no network, DOM, credentials or cross-center writes.
  const clone = x => JSON.parse(JSON.stringify(x));
  const now = () => new Date().toISOString();
  const str = x => typeof x === 'string' ? x.trim() : '';
  const obj = x => x && typeof x === 'object' && !Array.isArray(x);
  const reject = message => ({ok:false,message,errors:[message]});
  const done = (message, extra) => ({ok:true,message,errors:[],...extra});
  const find = (s,key,id) => s[key].find(x=>x.id===id);
  const next = (s,prefix) => { s.sequence = (s.sequence || 0) + 1; return `${prefix}-${s.sequence}`; };
  const running = j => !!j && ['running','paused','failed','partial'].includes(j.status) && j.type==='sync';
  const log = (s,type,extra) => { const e={id:next(s,'event'),type,time:now(),simulated:true,...extra}; s.events.push(e); return e; };
  const defaults = () => ({mode:'sync',scope:'all',frequency:'manual',incremental:true,limit:100,alert:'on-failure'});
  const credentialCapabilities = {'demo-read':{readable:true,writable:false},'demo-reader':{readable:true,writable:false},'demo-read-write':{readable:true,writable:true},'demo-writer':{readable:true,writable:true},'demo-api':{readable:true,writable:true},'demo-platform':{readable:true,writable:true},'platform-identity':{readable:true,writable:true},'demo-files':{readable:true,writable:false}};
  const checkedPermission = (source,key) => !!source && source.checkStatus==='success' && !!source.checkResult && ['credentialRef','address','kind','mode','version'].every(k=>source.checkResult[k]===source[k]) && source.checkResult[key]===true && credentialCapabilities[source.credentialRef]?.[key]===true && source[key]===true && source[key==='writable'?'declaredWritable':'declaredReadable']!==false;
  function contractFields(value) {
    let list=value;
    if(typeof list==='string') {const v=list.trim();if(v.startsWith('[')||v.startsWith('{')){try{list=JSON.parse(v);}catch(_){return null;}}else list=v.split(/[,，\s]+/).filter(Boolean);}
    if(!Array.isArray(list)||!list.length)return null;
    const names=[];
    for(const field of list){const name=typeof field==='string'?field:obj(field)?field.name:null;if(!str(name)||!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)||names.includes(name))return null;if(obj(field)&&field.type&&!['string','number','boolean','date'].includes(field.type))return null;names.push(name);}
    return clone(list);
  }
  const standardFields = () => [{name:'id',type:'string'},{name:'name',type:'string',required:true},{name:'amount',type:'number'},{name:'date',type:'date'},{name:'status',type:'string'}];
  const fieldMappings = fields => fields.map((f,i)=>({id:`mapping-${i+1}`,sourceField:f.name,targetField:f.name,transform:f.type==='date'?'date':'identity'}));
  const record = (id, values, sourceRecordId=id) => ({id,values:{id,...values},sourceRecordId,version:1,updatedAt:'2026-10-14T01:00:00.000Z',links:[]});
  function newAsset(p) {
    const fields = p.kind==='documents' ? [{name:'name',type:'string'},{name:'content',type:'string'},{name:'scope',type:'string'}] : standardFields();
    const cfg = defaults(); if(p.kind==='api') cfg.mode='live'; if(p.kind==='documents'){cfg.incremental=false;cfg.scope='team';}
    cfg.mappings=fieldMappings(fields);cfg.structureVersion=1;cfg.structure=clone(fields);
    return {...p,status:'available',fields,mappings:fieldMappings(fields),effectiveMappings:fieldMappings(fields),records:[],files:[],quality:[],consumers:[],draftConfig:clone(cfg),effectiveConfig:clone(cfg),configVersion:1,configHistory:[],configStatus:'effective',structureVersion:1,structureHistory:[],impacts:[],updatedAt:now()};
  }
  function createDemo() {
    const s={schemaVersion:1,sequence:100,meta:{name:'数据中心 · 静态示例',simulated:true},sources:[],assets:[],jobs:[],capabilities:[],receipts:[],events:[],publishedModels:[]};
    s.sources=[
      {id:'crm',name:'示例 CRM',kind:'database',address:'demo://crm/partners',credentialRef:'demo-read-write',scope:'all',mode:'both',version:'1.0',status:'available',checkStatus:'success',readable:true,writable:true,incremental:true},
      {id:'erp',name:'示例 ERP',kind:'api',address:'demo://erp/orders',credentialRef:'demo-api',scope:'all',mode:'both',version:'1.0',status:'available',checkStatus:'success',readable:true,writable:true,incremental:true},
      {id:'platform',name:'MetaOntoOS 平台',kind:'platform',address:'demo://platform/records',credentialRef:'demo-platform',scope:'all',mode:'both',version:'1.0',status:'available',checkStatus:'success',readable:true,writable:true,incremental:true},
      {id:'files',name:'示例资料目录',kind:'file',address:'demo://files',credentialRef:'demo-files',scope:'team',mode:'sync',version:'1.0',status:'available',checkStatus:'success',readable:true,writable:false,incremental:false}
    ];
    s.sources.forEach(source=>{source.declaredReadable=source.readable;source.declaredWritable=source.writable;source.checkResult={scenario:'success',connection:'connected',credential:'valid',permission:'allowed',credentialRef:source.credentialRef,address:source.address,kind:source.kind,mode:source.mode,version:source.version,readable:source.readable,writable:source.writable,time:'2026-10-14T01:00:00.000Z',simulated:true};});
    s.publishedModels=[{id:'model-partner',name:'伙伴 · 固定已发布示例',version:'1.0',status:'published',fields:standardFields(),metrics:[{id:'count',name:'记录数',aggregate:'count'},{id:'sum',name:'金额合计',aggregate:'sum',field:'amount'},{id:'avg',name:'平均金额',aggregate:'avg',field:'amount'}],relations:[{name:'related',target:'model-partner',max:3}],simulated:true}];
    s.assets=[newAsset({id:'crm-partners',name:'CRM 伙伴表',kind:'table',sourceId:'crm',entity:'partners',primaryKey:'id',objectRef:'model-partner',modelVersion:'1.0',maintenance:'示例 CRM'}),newAsset({id:'erp-orders',name:'ERP 订单接口',kind:'api',sourceId:'erp',entity:'orders',primaryKey:'id',objectRef:'model-partner',modelVersion:'1.0',maintenance:'示例 ERP'}),newAsset({id:'platform-records',name:'平台伙伴记录',kind:'platform',sourceId:'platform',entity:'partners',primaryKey:'id',objectRef:'model-partner',modelVersion:'1.0',maintenance:'MetaOntoOS'}),newAsset({id:'reference-docs',name:'资料原文集合',kind:'documents',sourceId:'files',entity:'documents',primaryKey:'documentId',objectRef:'',modelVersion:'',maintenance:'示例资料目录'})];
    s.assets[0].records=[record('crm-1',{name:'华东伙伴',amount:120,date:'2026/10/01',status:'active'}),record('crm-2',{name:'',amount:80,date:'invalid-date',status:'active'}),record('crm-3',{name:'待核对伙伴',amount:90,date:'2026-10-03',status:'inactive'})];
    s.assets[0].records[2].values.id='crm-1'; s.assets[0].records[2].links=['missing-source-record'];
    s.assets[1].records=[record('order-1',{name:'订单 A',amount:100,date:'2026-10-01',status:'open'}),record('order-2',{name:'订单 B',amount:200,date:'2026-10-02',status:'open'}),record('order-3',{name:'订单 C',amount:300,date:'2026-10-03',status:'closed'})];
    s.assets[2].records=[record('platform-1',{name:'平台伙伴甲',amount:10,date:'2026-10-01',status:'active'}),record('platform-2',{name:'平台伙伴乙',amount:20,date:'2026-10-02',status:'active'})];
    s.assets[3].files=[{id:'doc-handbook',documentId:'handbook',name:'伙伴协作手册.txt',type:'text/plain',size:132,content:'示例原文：伙伴协作需保留来源标识、访问范围和版本依据。此资料仅供静态原型展示。',scope:'team',version:1,status:'available',updatedAt:'2026-10-14T01:00:00.000Z',history:[],simulated:true}];
    s.assets[0].consumers=[{id:'binding-partner',name:'本体伙伴绑定 · 模拟引用',center:'ontology',type:'binding',modelVersion:'1.0',simulated:true}];
    s.assets[1].consumers=[{id:'analysis-amount',name:'订单金额分析 · 模拟引用',center:'application',type:'analysis',modelVersion:'1.0',simulated:true}];
    s.assets[2].consumers=[{id:'app-operations',name:'应用协作示例',center:'application',type:'records',simulated:true}];
    s.assets[3].consumers=[{id:'ai-input',name:'AI 知识库资料输入预览 · 未建立索引',center:'ai',type:'documents',simulated:true}];
    s.capabilities=[{id:'cap-crm-update',name:'CRM 状态实施示例',sourceId:'crm',assetId:'crm-partners',operation:'update',input:['targetId','status'],output:['receipt','readback'],limits:'仅示例伙伴；最多 2 个目标',idempotent:true,readback:true,version:'1.0',exampleInput:{targetId:'crm-1',status:'active'}},{id:'cap-erp-submit',name:'ERP 提交实施示例',sourceId:'erp',assetId:'erp-orders',operation:'submit',input:['targetId'],output:['receipt'],limits:'仅示例订单；不支持自动重试',idempotent:false,readback:false,version:'1.0',exampleInput:{targetId:'order-1'}}];
    return s;
  }
  function dependencies(s,collection,id) {
    const refs=[];
    if(collection==='sources'||collection==='source') {
      s.assets.filter(a=>a.sourceId===id).forEach(a=>refs.push({type:'asset',id:a.id,name:a.name}));
      s.capabilities.filter(c=>c.sourceId===id).forEach(c=>refs.push({type:'capability',id:c.id,name:c.name}));
    }
    if(collection==='assets'||collection==='asset') {
      const a=find(s,'assets',id); if(a) a.consumers.forEach(c=>refs.push({type:'consumer',...c}));
      s.jobs.filter(j=>j.assetId===id).forEach(j=>refs.push({type:'job',id:j.id,status:j.status}));
      s.capabilities.filter(c=>c.assetId===id).forEach(c=>refs.push({type:'capability',id:c.id,name:c.name}));
      s.receipts.filter(r=>r.assetId===id).forEach(r=>refs.push({type:'receipt',id:r.id,status:r.status}));
    }
    if(collection==='capabilities'||collection==='capability') s.receipts.filter(r=>r.capabilityId===id).forEach(r=>refs.push({type:'receipt',id:r.id,status:r.status}));
    return refs;
  }
  function convert(value,mapping={}) {
    const transform=mapping.transform||'identity';
    if(transform==='identity') return {ok:true,value};
    if(transform==='number'||transform==='unit') {
      if((typeof value!=='number'&&typeof value!=='string')||str(String(value))===''||!Number.isFinite(Number(value))) return {ok:false,value,error:'无效数值，保留原值'};
      const factor=transform==='unit'?Number(mapping.factor):1;
      if(!Number.isFinite(factor)||factor<=0) return {ok:false,value,error:'单位换算需明确正数系数'};
      const result=Number(value)*factor; return Number.isFinite(result)?{ok:true,value:result}:{ok:false,value,error:'数值溢出'};
    }
    if(transform==='date') {
      const match=typeof value==='string'&&value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T.*)?$/);
      if(!match) return {ok:false,value,error:'无效日期，需 YYYY-MM-DD 或 YYYY/MM/DD'};
      const y=Number(match[1]),m=Number(match[2]),d=Number(match[3]),date=new Date(Date.UTC(y,m-1,d));
      if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d) return {ok:false,value,error:'日期不存在'};
      return {ok:true,value:`${match[1]}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`};
    }
    return {ok:false,value,error:'不支持的技术转换'};
  }
  function availability(s,a,checkScope=true) {
    const source=a&&find(s,'sources',a.sourceId);
    if(!a||!source) return '资产或来源引用缺失';
    if(source.status!=='available'||a.status==='unavailable') return '来源停用或不可用';
    if(!checkedPermission(source,'readable')) return '来源无可信读取权限；凭据或声明改变后请重新检查';
    if(checkScope&&source.scope!=='all'&&a.effectiveConfig.scope!==source.scope) return '来源授权范围已缩减；旧生效范围失效，请保存并应用范围修订';
    return '';
  }
  function query(s,options={}) {
    const a=find(s,'assets',options.assetId), source=a&&find(s,'sources',a.sourceId), scenario=options.scenario||'success', issue=availability(s,a);
    const page=Math.max(1,Number(options.page)||1), pageSize=Math.min(100,Math.max(1,Number(options.pageSize)||10));
    const result={ok:true,rows:[],total:0,page,pageSize,aggregate:null,complete:true,gaps:[],source:source?clone(source):null,queriedAt:now(),latency:12,scope:a?a.effectiveConfig.scope:'',modelVersion:a?a.modelVersion:null,configVersion:a?a.configVersion:null,message:'固定示例集合读取完成',simulated:true};
    if(issue||['timeout','unavailable','denied'].includes(scenario)) return {...result,ok:false,total:null,complete:false,gaps:[{type:issue?'unavailable':scenario,message:issue||({timeout:'查询超时；未取得完整集合',unavailable:'模拟来源不可用',denied:'当次范围无读取权限'})[scenario]}],message:issue||'查询未完成'};
    if(!['success','partial'].includes(scenario)) return {...result,ok:false,total:null,complete:false,gaps:[{type:'invalid',message:'不支持的查询情境'}],message:'查询情境无效'};
    let rows=a.kind==='documents'?a.files.filter(f=>f.status==='available').map(f=>({id:f.id,values:{name:f.name,content:f.content,scope:f.scope},version:f.version,sourceRecordId:f.documentId,updatedAt:f.updatedAt,file:clone(f)})):a.records.filter(r=>!r.archived&&!r.sourceDeleted).map(clone);
    const filter=options.filter;
    if(typeof filter==='string'&&filter) rows=rows.filter(r=>Object.values(r.values).some(v=>String(v).toLowerCase().includes(filter.toLowerCase())));
    if(obj(filter)&&filter.field) {
      if(!a.fields.some(f=>f.name===filter.field)) return {...result,ok:false,complete:false,message:'过滤字段不存在',gaps:[{type:'filter',message:'过滤字段不存在'}]};
      const op=filter.operator||'contains';
      if(!['eq','contains','gt','lt','gte','lte'].includes(op)) return {...result,ok:false,complete:false,message:'不支持的过滤条件',gaps:[{type:'filter',message:'不支持的过滤条件'}]};
      if(['gt','lt','gte','lte'].includes(op)&&!Number.isFinite(Number(filter.value))) return {...result,ok:false,complete:false,message:'数值过滤值无效',gaps:[{type:'filter',message:'数值过滤值无效'}]};
      rows=rows.filter(r=>{const v=r.values[filter.field]; return op==='eq'?String(v)===String(filter.value):op==='contains'?String(v).includes(String(filter.value)):op==='gt'?Number(v)>Number(filter.value):op==='lt'?Number(v)<Number(filter.value):op==='gte'?Number(v)>=Number(filter.value):Number(v)<=Number(filter.value);});
    }
    if(options.sort) {const key=typeof options.sort==='string'?options.sort:options.sort.field; if(!a.fields.some(f=>f.name===key)) return {...result,ok:false,complete:false,message:'排序字段不存在',gaps:[{type:'sort',message:'排序字段不存在'}]}; const desc=(options.direction||(obj(options.sort)&&options.sort.direction))==='desc'; rows.sort((x,y)=>{const v=x.values[key],w=y.values[key]; return (typeof v==='number'&&typeof w==='number'?v-w:String(v??'').localeCompare(String(w??''),'zh'))*(desc?-1:1);});}
    const matchedTotal=rows.length;
    const readLimit=Number(a.effectiveConfig.limit)||100;
    if(rows.length>readLimit){const missing=rows.length-readLimit;rows=rows.slice(0,readLimit);result.complete=false;result.gaps.push({type:'limit',missingCount:missing,message:`运行读取限制 ${readLimit} 条，剩余 ${missing} 条未读取`});result.message='运行限制截断读取；仅对已读取集合聚合';result.limit=readLimit;result.alert=a.effectiveConfig.alert;}
    if(scenario==='partial') { rows=rows.slice(0,Math.ceil(rows.length/2)); result.complete=false; result.gaps.push({type:'partial',message:`已读取 ${rows.length} 条；剩余 ${matchedTotal-rows.length} 条未核验`,missingCount:matchedTotal-rows.length}); result.message='部分读取；聚合只含已读取集合'; }
    result.total=rows.length; result.requestedTotal=matchedTotal;
    const model=s.publishedModels.find(m=>m.id===a.objectRef&&m.version===a.modelVersion&&m.status==='published');
    const metricRequested=options.metric&&options.metric!=='none';
    const selectedMetric=metricRequested&&model?.metrics.find(m=>m.id===options.metric);
    if(metricRequested&&(!selectedMetric||(options.modelId&&options.modelId!==model.id)||(options.modelVersion&&options.modelVersion!==model.version))) return {...result,ok:false,complete:false,message:'所选口径不属于资产引用的已发布模型及版本',gaps:[{type:'metric',message:'已发布口径引用不兼容'}]};
    let aggregate=selectedMetric?selectedMetric.aggregate:options.aggregate||'none'; if(obj(aggregate)) aggregate=aggregate.type||aggregate.operation;
    if(aggregate!=='none') {
      if(!model||!['count','sum','avg','min','max'].includes(aggregate)) return {...result,ok:false,complete:false,message:'口径未发布或计算类型未实现',gaps:[{type:'metric',message:'口径不可用'}]};
      const field=selectedMetric?.field||options.field||options.aggregateField||'amount', numbers=rows.map(r=>r.values[field]);
      if(aggregate!=='count'&&!a.fields.some(f=>f.name===field&&f.type==='number')) return {...result,ok:false,complete:false,message:'聚合字段不存在或类型不兼容',gaps:[{type:'metric',field,message:'聚合字段不可用'}]};
      if(aggregate!=='count'&&numbers.some(v=>typeof v!=='number'||!Number.isFinite(v))) return {...result,ok:false,complete:false,message:'聚合字段含无效值；不计为零',gaps:[{type:'format',field,message:'聚合字段含无效值'}]};
      const total=numbers.reduce((n,v)=>n+(typeof v==='number'?v:0),0);
      result.aggregate={type:aggregate,field,value:aggregate==='count'?rows.length:aggregate==='sum'?total:aggregate==='avg'?(rows.length?total/rows.length:null):rows.length?(aggregate==='min'?Math.min(...numbers):Math.max(...numbers)):null,count:rows.length,scope:'筛选后的已读取集合，分页前',complete:result.complete,modelId:model.id,modelVersion:model.version};
    }
    result.rows=rows.slice((page-1)*pageSize,page*pageSize).map(r=>{ const converted={},conversionErrors=[]; (a.effectiveConfig.mappings||a.effectiveMappings).forEach(m=>{const c=convert(r.values[m.sourceField],m); if(c.ok) converted[m.targetField]=c.value; else conversionErrors.push({mappingId:m.id,field:m.sourceField,error:c.error});}); return {...r,converted,conversionErrors}; });
    return result;
  }
  function validateConfig(s,a,c,requireAvailable=false) {
    if(requireAvailable) {const issue=availability(s,a,false); if(issue) return issue;}
    const source=find(s,'sources',a.sourceId);
    if(!source) return '来源引用缺失';
    if(!['sync','live','both'].includes(c.mode)||(source.mode!=='both'&&c.mode!==source.mode)) return '源能力不支持所选获取模式';
    if(!str(c.scope)) return '读取范围必填';
    if(source.scope!=='all'&&c.scope!==source.scope) return '读取范围不能扩大来源授权';
    if(!['manual','hourly','daily','weekly'].includes(c.frequency)) return '无效频率；示例仅支持 manual/hourly/daily/weekly';
    if(!Number.isInteger(Number(c.limit))||Number(c.limit)<1||Number(c.limit)>10000) return '运行限制需为 1–10000 的整数';
    if(c.incremental&&!source.incremental) return '来源不支持增量';
    return '';
  }
  function validateValues(values,model,create) {
    if(!obj(values)) return '记录字段必须为对象';
    if(Object.keys(values).some(k=>!model.fields.some(f=>f.name===k))) return '字段不属于已发布对象定义';
    for(const f of model.fields) {
      const v=values[f.name];
      if(create&&f.required&&(v===undefined||v===null||str(String(v))==='')) return `${f.name} 为必填字段`;
      if(v===undefined) continue;
      if(f.required&&(v===null||str(String(v))==='')) return `${f.name} 为必填字段`;
      if(f.type==='number'&&(typeof v!=='number'||!Number.isFinite(v))) return `${f.name} 数值类型不兼容`;
      if(f.type==='string'&&typeof v!=='string') return `${f.name} 文本类型不兼容`;
      if(f.type==='date'&&!convert(v,{transform:'date'}).ok) return `${f.name} 日期格式无效`;
    }
    return '';
  }
  const signature = p => JSON.stringify(Object.fromEntries(Object.keys(p).filter(k=>k!=='scenario').sort().map(k=>[k,p[k]])));
  function dispatch(s,action,p={},context={}) {
    if(!s||s.schemaVersion!==1||!Array.isArray(s.assets)) return reject('示例状态格式无效');
    if(context.role==='viewer'&&!['discover','connection-check','query','operation-verify'].includes(action)) return reject('只读身份不能变更示例状态');
    if(context.role==='viewer'&&['connection-check','query','operation-verify'].includes(action)) {
      if(action==='query') {const result=query(s,p);return {ok:result.ok,message:result.message,result};}
      if(action==='operation-verify') return reject('只读身份不能保存核对记录；可查看既有回执');
      return reject('只读身份不能保存检查结果');
    }
    if(context.role==='no-execute'&&['record-request','operation-request'].includes(action)) return reject('当前身份没有实施业务写权限');
    if(context.saveFailure&&['source-save','asset-save','mapping-save','config-save','job-save','capability-save'].includes(action)) return reject('模拟保存失败；已保存事实保持不变');
    const a=p.assetId&&find(s,'assets',p.assetId), source=p.id&&find(s,'sources',p.id);
    if(action==='source-save') {
      if(p.id&&!source) return reject('来源不存在');
      const value={...(source||{status:'available',checkStatus:'unchecked',readable:false,writable:false,declaredReadable:true,declaredWritable:true,incremental:p.kind!=='file'}),...p};
      if(!str(value.name)||!str(value.address)||!str(value.credentialRef)||!str(value.scope)||!str(value.version)) return reject('来源名称、地址、凭据引用、范围和版本必填');
      if(!['database','api','file','platform'].includes(value.kind)||!['sync','live','both'].includes(value.mode)) return reject('来源类型或模式无效');
      if((p.readable!==undefined&&typeof p.readable!=='boolean')||(p.writable!==undefined&&typeof p.writable!=='boolean'))return reject('来源读取与实施能力必须明确为布尔值');
      if(value.kind==='file'&&p.writable===true)return reject('示例文件连接器不支持源实施写入');
      if(p.readable!==undefined)value.declaredReadable=p.readable;if(p.writable!==undefined)value.declaredWritable=p.writable;
      if(source&&value.kind!==source.kind&&dependencies(s,'sources',source.id).length) return reject('来源被引用，不能直接改变其类型与维护位置');
      if(s.sources.some(x=>x.id!==p.id&&x.name===value.name)) return reject('来源名称重复');
      const invalidate=!source||['credentialRef','address','kind','mode','version','declaredReadable','declaredWritable'].some(key=>source[key]!==value[key]);
      if(invalidate){if(value.checkResult)value.lastCheckResult=clone(value.checkResult);value.checkStatus='unchecked';value.checkResult=null;value.readable=false;value.writable=false;}
      else{value.readable=checkedPermission({...value,readable:source.readable},'readable');value.writable=checkedPermission({...value,writable:source.writable},'writable');}
      if(!source) {value.id=next(s,'source'); s.sources.push(value);} else Object.assign(source,value);
      log(s,action,{sourceId:value.id}); return done('来源配置已保存；连接与权限仍需检查',{id:value.id});
    }
    if(action==='source-delete'||action==='source-status'||action==='connection-check') {
      if(!source) return reject('来源不存在');
      if(action==='source-delete') {const refs=dependencies(s,'sources',p.id); if(refs.length) return {...reject('来源被资产或能力引用，不能移除'),dependencies:refs}; s.sources.splice(s.sources.indexOf(source),1); log(s,action,{sourceId:p.id}); return done('已移除无引用来源配置',{id:p.id});}
      if(action==='source-status') {
        if(!['available','disabled','unavailable'].includes(p.status)) return reject('来源状态无效');
        source.status=p.status; const impacts=s.jobs.filter(j=>find(s,'assets',j.assetId)?.sourceId===source.id&&running(j)); impacts.forEach(j=>{j.sourceImpact=p.status; if(p.status!=='available') {j.status='paused'; j.reason='来源停用或失效，保留检查点';}}); log(s,action,{sourceId:p.id,status:p.status}); return done('来源状态已更新；作业影响已记录',{id:p.id,impacts});
      }
      const scenario=p.scenario||'success'; if(!['success','credential','permission','failure'].includes(scenario)) return reject('检查情境无效');
      const credential=credentialCapabilities[source.credentialRef]||{readable:false,writable:false};
      source.checkStatus=scenario;source.readable=scenario==='success'&&credential.readable&&source.declaredReadable!==false;source.writable=scenario==='success'&&credential.writable&&source.kind!=='file'&&source.declaredWritable!==false;source.status=scenario==='success'&&source.readable?'available':'unavailable';source.checkResult={scenario,connection:scenario==='failure'?'failed':'connected',credential:scenario==='credential'?'expired':credentialCapabilities[source.credentialRef]?'valid':'unknown-reference',permission:scenario==='permission'?'denied':scenario==='success'?'allowed':'unchecked',credentialRef:source.credentialRef,address:source.address,kind:source.kind,mode:source.mode,version:source.version,readable:source.readable,writable:source.writable,time:now(),simulated:true};log(s,action,{sourceId:p.id,scenario});return done(scenario==='success'?`模拟连接检查完成；读取${source.readable?'可用':'不可用'}，源实施${source.writable?'可用':'不可用'}`:({credential:'凭据失效：已记录检查失败，来源不可用',permission:'权限不足：已记录检查失败，来源不可用',failure:'连接失败：已记录检查失败，来源不可用'})[scenario],{id:p.id,result:source.checkResult});
    }
    if(action==='discover') {
      const src=find(s,'sources',p.sourceId); if(!src||src.status!=='available'||!src.readable) return reject('来源不可读取，不能发现结构');
      const kind=src.kind==='file'?'documents':src.kind==='api'?'api':src.kind==='platform'?'platform':'table';
      return done('已发现固定示例结构，登记资产后可维护',{sourceId:src.id,structures:[{name:`${src.name} · 发现结构`,kind,entity:kind==='documents'?'documents':'partners',primaryKey:kind==='documents'?'documentId':'id',fields:kind==='documents'?[{name:'name',type:'string'},{name:'content',type:'string'},{name:'scope',type:'string'}]:standardFields(),sourceRelations:[{field:'related',target:'示例伙伴',simulated:true}],operations:s.capabilities.filter(c=>c.sourceId===src.id).map(clone)}]});
    }
    if(action==='asset-save') {
      const old=p.id&&find(s,'assets',p.id); if(p.id&&!old) return reject('资产不存在'); const value={...(old||{}),...p}, src=find(s,'sources',value.sourceId);
      if(!str(value.name)||!src||!str(value.entity)||!str(value.primaryKey)) return reject('资产名称、来源、实体和源标识必填');
      if(!['table','api','platform','documents'].includes(value.kind)) return reject('资产类型无效');
      if(({database:'table',api:'api',file:'documents',platform:'platform'})[src.kind]!==value.kind) return reject('资产类型与来源维护位置不匹配');
      if(s.assets.some(x=>x.id!==p.id&&(x.name===value.name||(x.sourceId===value.sourceId&&x.entity===value.entity)))) return reject('资产名称或来源实体重复');
      if(value.objectRef&&!s.publishedModels.some(m=>m.id===value.objectRef&&m.version===value.modelVersion&&m.status==='published')) return reject('引用模型及版本未明确发布');
      if(old&&running(s.jobs.find(j=>j.assetId===old.id&&running(j)))) return reject('资产有未完成批次，先处理批次再更改结构定位');
      if(old) Object.assign(old,value); else {value.id=next(s,'asset'); const created=newAsset(value); if(src.kind==='file') {created.draftConfig.incremental=false;created.effectiveConfig.incremental=false;created.draftConfig.scope=src.scope;created.effectiveConfig.scope=src.scope;} s.assets.push(created);}
      log(s,action,{assetId:value.id,sourceId:src.id}); return done('资产已登记；源标识仅用于源内定位',{id:value.id});
    }
    if(action==='asset-delete') { const target=find(s,'assets',p.id); if(!target) return reject('资产不存在'); const refs=dependencies(s,'assets',p.id); if(refs.length) return {...reject('资产有消费者、作业或能力引用，不能移除'),dependencies:refs}; s.assets.splice(s.assets.indexOf(target),1); log(s,action,{assetId:p.id}); return done('已移除无引用资产配置',{id:p.id}); }
    if(['mapping-save','mapping-delete','config-save','config-apply','structure-change','sync-start','quality-check','quality-note','record-request','operation-request','file-add','file-status'].includes(action)&&!a) return reject('资产不存在');
    if(action==='mapping-save') {
      const old=p.id&&a.mappings.find(m=>m.id===p.id); if(p.id&&!old) return reject('映射不存在'); const m={...(old||{}),...p}; delete m.assetId;
      const model=s.publishedModels.find(x=>x.id===a.objectRef&&x.version===a.modelVersion&&x.status==='published');
      if(!a.fields.some(f=>f.name===m.sourceField)||!(model?model.fields:a.fields).some(f=>f.name===m.targetField)) return reject('源字段或已发布目标字段不存在');
      if(!['identity','date','number','unit'].includes(m.transform)||(m.transform==='unit'&&(!Number.isFinite(Number(m.factor))||Number(m.factor)<=0))) return reject('转换类型或单位系数无效');
      if(a.mappings.some(x=>x.id!==p.id&&x.targetField===m.targetField)) { const existing=a.mappings.find(x=>x.targetField===m.targetField); if(!p.id) m.id=existing.id; else return reject('目标字段已有映射'); }
      const replace=a.mappings.find(x=>x.id===m.id); if(replace) Object.assign(replace,m); else {m.id=next(s,'mapping');a.mappings.push(m);} a.configStatus='pending'; log(s,action,{assetId:a.id,mappingId:m.id}); return done('映射修订已保存；应用后用于新运行',{id:m.id,assetId:a.id,mappingPreview:a.records.slice(0,3).map(r=>({recordId:r.id,raw:r.values[m.sourceField],...convert(r.values[m.sourceField],m)}))});
    }
    if(action==='mapping-delete') {const m=a.mappings.find(x=>x.id===p.id); if(!m) return reject('映射不存在'); a.mappings.splice(a.mappings.indexOf(m),1); a.configStatus='pending'; log(s,action,{assetId:a.id,mappingId:p.id}); return done('待应用映射已移除；生效映射保留至应用',{id:p.id});}
    if(action==='config-save') {
      const c={...a.draftConfig,...Object.fromEntries(['mode','scope','frequency','incremental','limit','alert'].filter(k=>p[k]!==undefined).map(k=>[k,p[k]]))}; const issue=validateConfig(s,a,c); if(issue) return reject(issue);
      c.limit=Number(c.limit); a.draftConfig=c; a.configStatus='pending'; log(s,action,{assetId:a.id}); return done('已保存待应用修订；生效版本保持不变',{id:a.id});
    }
    if(action==='config-apply') {
      const issue=validateConfig(s,a,a.draftConfig,true); if(issue) return reject(issue);
      if(context.applyFailure) return reject('模拟应用失败；旧生效配置和批次快照保持不变');
      if(a.mappings.some(m=>!a.fields.some(f=>f.name===m.sourceField))) return reject('源结构已改变；先修订失效映射');
      a.configHistory.push({version:a.configVersion,config:clone(a.effectiveConfig),mappings:clone(a.effectiveMappings),structureVersion:a.effectiveStructureVersion||1,time:now()}); a.effectiveMappings=clone(a.mappings); a.effectiveConfig={...clone(a.draftConfig),mappings:clone(a.mappings),structureVersion:a.structureVersion,structure:clone(a.fields)}; a.effectiveStructureVersion=a.structureVersion; a.configVersion++; a.configStatus='effective'; log(s,action,{assetId:a.id,configVersion:a.configVersion}); return done('配置核对通过，后续运行采用新版本',{id:a.id,configVersion:a.configVersion,impacts:clone(a.consumers)});
    }
    if(action==='structure-change') {
      if(a.kind==='documents') return reject('资料结构无需模拟源表字段变化'); const field=a.fields.find(f=>f.name==='amount'); if(!field) return reject('字段变化示例已执行，请修订映射');
      a.structureHistory.push({version:a.structureVersion,fields:clone(a.fields),time:now()}); a.fields=a.fields.filter(f=>f.name!=='amount'); const date=a.fields.find(f=>f.name==='date'); if(date) date.type='string'; a.structureVersion++; a.configStatus='structure-changed'; a.impacts=a.mappings.filter(m=>m.sourceField==='amount'||m.sourceField==='date').map(m=>({mappingId:m.id,field:m.sourceField,type:m.sourceField==='amount'?'removed':'type-changed',message:'源结构变化；保留旧映射以便核对',consumers:clone(a.consumers)})); log(s,action,{assetId:a.id,structureVersion:a.structureVersion}); return done('已模拟字段移除与类型变化；旧配置证据保留',{id:a.id,impacts:a.impacts});
    }
    if(action==='sync-start') {
      if(a.kind==='platform'||find(s,'sources',a.sourceId)?.kind==='platform')return reject('平台记录的变更必须经应用协调请求，不能技术同步写入');
      const issue=availability(s,a); if(issue) return reject(issue); if(a.kind==='documents') return reject('资料获取通过资料版本操作完成');
      if(a.effectiveConfig.mode==='live') return reject('当前生效配置为按需查询，请应用同步配置');
      if(a.structureVersion!==a.effectiveConfig.structureVersion) return reject('源结构已变更，先核对映射并应用配置再启动新批次');
      if(s.jobs.some(j=>j.assetId===a.id&&running(j))) return reject('资产存在未完成同步批次，先恢复或完成该批次');
      if((p.incremental===undefined?a.effectiveConfig.incremental:!!p.incremental)&&!find(s,'sources',a.sourceId).incremental) return reject('来源不支持增量');
      const scenario=p.scenario||'success'; if(!['success','failure','partial'].includes(scenario)) return reject('同步情境无效');
      const j={id:next(s,'job'),assetId:a.id,type:'sync',status:'running',progress:0,checkpoint:0,configSnapshot:clone(a.effectiveConfig),configVersion:a.configVersion,structureVersion:a.effectiveConfig.structureVersion,batchId:next(s,'batch'),startedAt:now(),updatedAt:now(),counts:{inserted:0,updated:0,deleted:0,duplicates:0},scenario,incremental:p.incremental===undefined?a.effectiveConfig.incremental:!!p.incremental,events:[],processed:[],simulated:true};
      s.jobs.push(j); j.events.push(log(s,action,{assetId:a.id,jobId:j.id,batchId:j.batchId,configVersion:j.configVersion})); return done('已创建模拟批次；配置快照已冻结',{id:j.id,job:j});
    }
    if(['job-pause','job-resume','job-step','job-save'].includes(action)) {
      const j=find(s,'jobs',p.id), target=j&&find(s,'assets',j.assetId); if(!j||!target) return reject('作业或资产不存在');
      if(action==='job-save') {const cfg={...j.configSnapshot,...Object.fromEntries(['frequency','limit','alert'].filter(k=>p[k]!==undefined).map(k=>[k,p[k]]))}; const issue=validateConfig(s,target,cfg); if(issue) return reject(issue); j.schedule={frequency:cfg.frequency,limit:Number(cfg.limit),alert:cfg.alert}; log(s,action,{jobId:j.id,assetId:target.id}); return done('调度修订已保存；当前批次快照保持不变',{id:j.id,job:j});}
      if(j.type!=='sync') return reject('此技术作业为读取结果，不支持暂停或重复实施');
      if((action==='job-step'||action==='job-resume')&&(target.kind==='platform'||find(s,'sources',target.sourceId)?.kind==='platform'))return reject('平台记录禁止通过历史技术批次写入，请经应用协调');
      const currentSource=find(s,'sources',target.sourceId);
      if((action==='job-step'||action==='job-resume')&&currentSource&&currentSource.scope!=='all'&&j.configSnapshot.scope!==currentSource.scope)return reject('当前来源授权已缩减，旧批次冻结范围不再获准；禁止按旧授权推进或恢复');
      if(action==='job-pause') {if(j.status!=='running') return reject('仅运行批次可暂停'); j.status='paused'; j.updatedAt=now(); j.events.push(log(s,action,{jobId:j.id,assetId:target.id,checkpoint:j.checkpoint})); return done('已暂停并保留检查点',{id:j.id,job:j});}
      if(action==='job-resume') {const issue=availability(s,target); if(issue) return reject(issue); if(!['paused','failed','partial'].includes(j.status)) return reject('仅暂停、失败或部分批次可恢复'); j.status='running'; j.recovered=true; j.updatedAt=now(); j.events.push(log(s,action,{jobId:j.id,assetId:target.id,checkpoint:j.checkpoint})); return done('从已保存检查点恢复；不会重复追加已处理源键',{id:j.id,job:j});}
      if(j.status!=='running') return reject('仅运行中批次可推进'); const issue=availability(s,target); if(issue) return reject(issue);
      const runtimeLimit=Number(j.schedule?.limit??j.configSnapshot.limit)||100,runtimeAlert=j.schedule?.alert??j.configSnapshot.alert;
      if(j.checkpoint>=runtimeLimit&&j.checkpoint<4){j.status='partial';j.reason=`当前运行限制 ${runtimeLimit} 个源事件；剩余 ${4-j.checkpoint} 个未处理`;j.runtimePolicy={limit:runtimeLimit,alert:runtimeAlert,origin:j.schedule?'schedule':'configSnapshot'};j.events.push(log(s,'sync-limit',{assetId:target.id,jobId:j.id,limit:runtimeLimit,checkpoint:j.checkpoint,remaining:4-j.checkpoint}));if(runtimeAlert&&runtimeAlert!=='none'&&runtimeAlert!=='off')j.events.push(log(s,'alert',{assetId:target.id,jobId:j.id,condition:'limit',policy:runtimeAlert,message:'示例运行超限告警；未发送外部通知'}));return done('已按当前运行限制暂停为部分完成，提升限制后可从检查点恢复',{id:j.id,job:j});}
      if(j.scenario==='failure'&&j.checkpoint===1&&!j.recovered) {j.status='failed';j.reason='模拟读取失败；检查点保留';j.updatedAt=now();j.events.push(log(s,'sync-failure',{assetId:target.id,jobId:j.id,checkpoint:j.checkpoint}));if(runtimeAlert&&runtimeAlert!=='none'&&runtimeAlert!=='off')j.events.push(log(s,'alert',{assetId:target.id,jobId:j.id,condition:'failure',policy:runtimeAlert,message:'示例读取失败告警；未发送外部通知'}));return done('批次已记录失败；可从检查点恢复',{id:j.id,job:j});}
      if(j.scenario==='partial'&&j.checkpoint===2&&!j.recovered) {j.status='partial';j.reason='剩余范围未读取';j.updatedAt=now();j.events.push(log(s,'sync-partial',{assetId:target.id,jobId:j.id,checkpoint:j.checkpoint}));return done('已完成部分范围；可恢复剩余检查点',{id:j.id,job:j});}
      const base=target.records[0], eventTypes=['insert','update','delete','duplicate'], eventType=eventTypes[j.checkpoint];
      if(!eventType) return reject('批次已到末尾');
      if(eventType==='insert') {const key=`${target.id}-source-new`, existing=target.records.find(r=>r.sourceRecordId===key); if(existing) j.counts.duplicates++; else {const r=record(next(s,'record'),{name:'增量新增示例',amount:45,date:'2026-10-14',status:'active'},key);r.batchId=j.batchId;r.configVersion=j.configVersion;target.records.push(r);j.counts.inserted++;}}
      if(eventType==='update'&&base) {base.values.name=`${base.values.name} · 源更新`;base.version++;base.updatedAt=now();base.batchId=j.batchId;base.configVersion=j.configVersion;j.counts.updated++;}
      if(eventType==='delete') {const r=target.records[1];if(r){r.sourceDeleted=true;r.version++;r.updatedAt=now();r.batchId=j.batchId;j.counts.deleted++;}}
      if(eventType==='duplicate') j.counts.duplicates++;
      j.processed.push(`${j.batchId}:${j.checkpoint}`);j.checkpoint++;j.progress=j.checkpoint*25;j.updatedAt=now();if(j.checkpoint===4){j.status='success';target.lastSyncAt=j.updatedAt;target.updatedAt=j.updatedAt;} j.events.push(log(s,`sync-${eventType}`,{assetId:target.id,jobId:j.id,batchId:j.batchId,checkpoint:j.checkpoint,configVersion:j.configVersion})); return done('模拟源事件已按检查点处理',{id:j.id,job:j});
    }
    if(action==='query') {
      const result=query(s,p); if(!result.ok) return {...reject(result.message),result}; const j={id:next(s,'query'),assetId:p.assetId,type:'query',status:result.complete?'success':'partial',progress:100,checkpoint:result.rows.length,configSnapshot:clone(a?a.effectiveConfig:find(s,'assets',p.assetId).effectiveConfig),configVersion:result.configVersion,batchId:null,startedAt:result.queriedAt,updatedAt:result.queriedAt,counts:{read:result.total},result:clone(result),options:clone(p),events:[],simulated:true};s.jobs.push(j);j.events.push(log(s,action,{assetId:p.assetId,jobId:j.id,configVersion:j.configVersion}));const alertPolicy=j.configSnapshot.alert;if(!result.complete&&alertPolicy&&alertPolicy!=='none'&&alertPolicy!=='off')j.events.push(log(s,'alert',{assetId:p.assetId,jobId:j.id,condition:result.gaps.some(g=>g.type==='limit')?'limit':'partial',policy:alertPolicy,message:'示例查询缺口告警；未发送外部通知'}));return done(result.message,{id:j.id,job:j,result});
    }
    if(action==='quality-check') {
      const issue=availability(s,a);if(issue)return reject(issue);const problems=[]; const add=(type,r,field,message)=>problems.push({id:`quality-${problems.length+1}`,type,recordId:r?.id||null,field:field||null,value:r&&field?r.values[field]??null:null,message,sourceId:a.sourceId,sourceRecordId:r?.sourceRecordId||null,updatedAt:r?.updatedAt||null,notes:[]}); const seen=new Set();
      for(const r of a.records.filter(r=>!r.sourceDeleted)) {
        for(const f of a.fields) {const v=r.values[f.name]; if(f.required&&(v===undefined||v===null||v==='')) add('missing',r,f.name,'必填源字段缺失，保留原事实'); if(f.type==='date'&&!convert(v,{transform:'date'}).ok) add('format',r,f.name,'源日期格式异常'); if(f.type==='number'&&(typeof v!=='number'||!Number.isFinite(v))) add('format',r,f.name,'源数值格式异常');}
        const key=r.values[a.primaryKey];if(seen.has(key))add('duplicate',r,a.primaryKey,'源主键值重复，需核对源事实');seen.add(key);
        if((r.links||[]).some(id=>!a.records.some(other=>other.id===id)))add('relation',r,'links','源关联目标缺失');
      }
      if(a.kind==='documents') a.files.filter(f=>f.status!=='available').forEach(f=>add('freshness',null,null,`${f.name} 来源失效`));
      add('freshness',null,null,'固定示例更新时间；未验证真实来源时效');a.quality=problems; const j={id:next(s,'quality'),assetId:a.id,type:'quality',status:'success',progress:100,checkpoint:problems.length,configSnapshot:clone(a.effectiveConfig),configVersion:a.configVersion,batchId:null,startedAt:now(),updatedAt:now(),counts:{issues:problems.length},events:[],simulated:true};s.jobs.push(j);j.events.push(log(s,action,{assetId:a.id,jobId:j.id}));return done('四类技术事实已检查；不会修复或决定业务采用值',{id:j.id,job:j,result:problems});
    }
    if(action==='quality-note') {const q=a.quality[Number(p.index)];if(!q||!str(p.note))return reject('问题或核对解释为空');q.notes.push({note:p.note,time:now(),simulated:true});q.reviewed=true;log(s,action,{assetId:a.id,qualityId:q.id});return done('已追加核对解释；源记录保持不变',{id:q.id});}
    if(action==='capability-save'||action==='capability-delete') {
      const old=p.id&&find(s,'capabilities',p.id);if(p.id&&!old)return reject('能力不存在');
      if(action==='capability-delete'){const refs=dependencies(s,'capabilities',p.id);if(refs.length)return {...reject('能力被历史回执引用，不能移除'),dependencies:refs};s.capabilities.splice(s.capabilities.indexOf(old),1);log(s,action,{capabilityId:p.id});return done('能力配置已移除',{id:p.id});}
      const c={...(old||{}),...p},src=find(s,'sources',c.sourceId),target=find(s,'assets',c.assetId);if(!str(c.name)||!str(c.operation)||!src||!target||target.sourceId!==src.id)return reject('能力名称、来源、资产和操作必填且须匹配');c.input=contractFields(c.input);c.output=contractFields(c.output);if(!c.input||!c.output||!str(c.limits))return reject('输入与输出须为有效字段数组、JSON数组或逗号字段清单；限制必填');if(typeof c.idempotent!=='boolean'||typeof c.readback!=='boolean')return reject('须明确幂等与读回支持');if(!checkedPermission(src,'writable'))return reject('来源没有经当前可信检查支持的写入实施能力');if(old&&dependencies(s,'capabilities',old.id).length)return reject('能力被实施回执引用，请新增契约版本');if(old)Object.assign(old,c);else{c.id=next(s,'capability');c.version=c.version||'1.0';s.capabilities.push(c);}log(s,action,{capabilityId:c.id,assetId:c.assetId});return done('源实施能力已登记',{id:c.id});
    }
    if(action==='record-request'||action==='operation-request') {
      if(p.authorized!==true||p.confirmed!==true)return reject('请求必须携带当次授权与明确确认');if(!str(p.requestId))return reject('请求标识必填');const issue=availability(s,a);if(issue)return reject(issue);
      const model=s.publishedModels.find(m=>m.id===a.objectRef&&m.version===p.modelVersion&&m.status==='published');if(!model||p.modelVersion!==a.modelVersion)return reject('请求模型不兼容或未发布');const src=find(s,'sources',a.sourceId);if(!checkedPermission(src,'writable'))return reject('来源未取得当前可信检查支持的写入能力，请核对声明并重新检查');
      const previous=s.receipts.find(r=>r.requestId===p.requestId), fingerprint=signature(p),cap=action==='operation-request'&&find(s,'capabilities',p.capabilityId);
      if(action==='operation-request'&&(!cap||cap.assetId!==a.id||cap.sourceId!==a.sourceId))return reject('源能力引用与资产不一致');
      if(previous){if(previous.fingerprint!==fingerprint)return reject('重复请求标识对应不同内容，拒绝覆盖');if(previous.status==='unknown')return reject('结果不明，先查询核对；禁止再次实施');if(action==='operation-request'&&!cap.idempotent)return reject('此能力未声明幂等，禁止重复实施');return done('返回原请求回执；未重复写入',{id:previous.recordId||previous.id,receipt:previous,replayed:true});}
      if(action==='operation-request') {
        const inputs=p.params===undefined?cap.exampleInput:p.params;
        if(!obj(inputs))return reject('请求缺少明确的源实施参数');
        const inputFields=Array.isArray(cap.input)?cap.input:typeof cap.input==='string'?cap.input.split(/[,，\s]+/).filter(Boolean):[];
        for(const entry of inputFields){const key=typeof entry==='string'?entry:entry.name;if(!key||inputs[key]===undefined||inputs[key]===null||String(inputs[key]).trim()==='')return reject(`源实施参数 ${key||'未知字段'} 必填`);}
        if(inputs.targetId&&!a.records.some(r=>r.id===inputs.targetId&&!r.archived&&!r.sourceDeleted))return reject('实施目标不属于当前资产可用范围');
        if(inputs.status!==undefined&&!['active','inactive'].includes(inputs.status))return reject('状态参数不符合示例实施契约');
        if(p.targetId&&p.targetId!==inputs.targetId)return reject('目标上下文与实施参数不一致');
        const scenario=p.scenario||'success';if(!['success','failure','partial','unknown'].includes(scenario))return reject('实施情境无效');
        const targets=p.targets===undefined?[{targetId:inputs.targetId,authorized:p.authorized}]:p.targets;
        if(!Array.isArray(targets)||!targets.length||targets.some(t=>!obj(t)||t.authorized!==true||!a.records.some(r=>r.id===t.targetId&&!r.archived&&!r.sourceDeleted)))return reject('每个实施目标必须属于当前资产并携带当次单独授权');
        if(new Set(targets.map(t=>t.targetId)).size!==targets.length||!targets.some(t=>t.targetId===inputs.targetId))return reject('实施目标重复或未包括明确参数中的主目标');
        const maxTargets=Number(cap.limits.match(/最多\s*(\d+)/)?.[1]||2);if(targets.length>maxTargets)return reject(`能力单次最多允许 ${maxTargets} 个明确目标`);
        if(scenario==='partial'&&targets.length<2)return reject('部分实施情境需要至少两个明确且逐项授权的目标');
        const results=targets.map((t,index)=>({target:t.targetId,status:scenario==='partial'?(index===0?'success':'failure'):scenario,inputs:{...clone(inputs),targetId:t.targetId},message:scenario==='partial'&&index>0?'模拟实施失败':'固定示例实施结果'}));
        const receipt={id:next(s,'receipt'),requestId:p.requestId,assetId:a.id,sourceId:a.sourceId,capabilityId:cap.id,operation:cap.operation,target:src.name,targets:clone(targets),status:scenario,originalStatus:scenario,inputs:clone(inputs),params:clone(inputs),results,currentResults:clone(results),readback:cap.readback&&scenario==='success'?{sourceId:a.sourceId,queriedAt:now(),scope:a.effectiveConfig.scope,values:{...clone(inputs)},targets:targets.map(t=>t.targetId),simulated:true}:null,modelVersion:p.modelVersion,recordVersion:null,contractVersion:cap.version,authorized:true,confirmed:true,actorRole:context.role||'editor',fingerprint,executedAt:now(),verifications:[],simulated:true};s.receipts.push(receipt);receipt.eventId=log(s,action,{assetId:a.id,requestId:p.requestId,receiptId:receipt.id,status:receipt.status}).id;return done('已记录源实施结果；由应用判断业务完成',{id:receipt.id,receipt});
      }
      if(a.kind!=='platform')return reject('源副本禁止直接业务写入；请使用明确登记的源实施能力');
      if(!['create','update','link','unlink','import','archive','delete'].includes(p.operation))return reject('记录动作未实现');
      let target=p.recordId&&a.records.find(r=>r.id===p.recordId);
      if(!['create','import'].includes(p.operation)) {if(!target)return reject('目标记录不存在');if(p.expectedVersion!==target.version)return reject('并发记录版本冲突；先刷新读回');if(target.archived&&!['delete'].includes(p.operation))return reject('归档记录只读');}
      if(p.operation==='create'||p.operation==='update') {const error=validateValues(p.values,model,p.operation==='create');if(error)return reject(error);if(p.values.id!==undefined&&p.values.id!==target?.values.id)return reject('记录标识由平台生成且不能修改');}
      if(p.operation==='link'||p.operation==='unlink') {const related=a.records.find(r=>r.id===p.targetId);if(!related||related.archived||related.id===target.id)return reject('关联目标不存在、归档或自关联');if(p.operation==='link'&&!(target.links||[]).includes(related.id)&&(target.links||[]).length>=model.relations[0].max)return reject('已发布关联数量约束不满足');if(p.operation==='unlink'&&!(target.links||[]).includes(related.id))return reject('关联事实不存在，不能解除');}
      if(p.operation==='delete'&&a.records.some(r=>(r.links||[]).includes(target.id)))return reject('记录被其他记录关联，先协调解除关联');
      if(p.operation==='import'){if(!Array.isArray(p.records)||!p.records.length||p.records.length>Number(a.effectiveConfig.limit))return reject('导入记录为空或超过当前限制');for(const values of p.records){const error=validateValues(values,model,true);if(error)return reject(error);if(values.id!==undefined)return reject('导入标识由平台生成');}}
      const created=[];
      const add=values=>{const r=record(next(s,'platform-record'),clone(values));r.updatedAt=now();r.requestId=p.requestId;r.modelVersion=model.version;r.maintenance='MetaOntoOS';a.records.push(r);created.push(r);return r;};
      if(p.operation==='create')target=add(p.values);
      if(p.operation==='import')p.records.forEach(add);
      if(p.operation==='update')Object.assign(target.values,clone(p.values));
      if(p.operation==='link')target.links=Array.from(new Set([...(target.links||[]),p.targetId]));
      if(p.operation==='unlink')target.links=(target.links||[]).filter(id=>id!==p.targetId);
      if(p.operation==='archive')target.archived=true;
      let readback=target?clone(target):created.map(clone);
      if(target&&!['create'].includes(p.operation)) {target.version++;target.updatedAt=now();target.requestId=p.requestId;target.modelVersion=model.version;readback=clone(target);}
      if(p.operation==='delete'){readback={id:target.id,deleted:true,version:target.version,queriedAt:now()};a.records.splice(a.records.indexOf(target),1);}
      const receipt={id:next(s,'receipt'),requestId:p.requestId,assetId:a.id,sourceId:a.sourceId,operation:p.operation,target:'MetaOntoOS',status:'success',results:[{target:target?.id||'导入集合',status:'success',count:created.length||1}],readback,recordId:target?.id||null,recordVersion:target?.version||null,modelVersion:model.version,authorized:true,confirmed:true,actorRole:context.role||'editor',fingerprint,executedAt:now(),verifications:[],simulated:true};s.receipts.push(receipt);log(s,action,{assetId:a.id,requestId:p.requestId,receiptId:receipt.id});return done('应用协调请求已实施并读回',{id:target?.id||receipt.id,receipt,records:created});
    }
    if(action==='operation-verify') {
      const r=find(s,'receipts',p.id),cap=r&&find(s,'capabilities',r.capabilityId);if(!r||!cap)return reject('源实施回执或能力不存在');if(!cap.readback)return reject('该能力无读取核对支持，保留原回执');if(r.status!=='unknown'&&r.status!=='partial')return reject('明确终态回执无需再次核对');const a=find(s,'assets',r.assetId),issue=availability(s,a);if(issue)return reject(issue);const scenario=p.scenario||'success';if(!['success','failure','unknown'].includes(scenario))return reject('核对情境无效');const currentResults=r.results.map(result=>({target:result.target,status:scenario,queriedAt:now(),method:'read-only',message:'固定示例源结果核对，未再次实施'}));r.verifications.push({status:scenario,results:clone(currentResults),queriedAt:now(),scope:a.effectiveConfig.scope,sourceId:a.sourceId,method:'read-only',simulated:true});r.originalStatus=r.originalStatus||r.status;r.currentResults=currentResults;r.status=scenario;r.readback=scenario==='unknown'?null:{queriedAt:now(),status:scenario,sourceId:a.sourceId,scope:a.effectiveConfig.scope,values:clone(r.inputs||{}),results:clone(currentResults),simulated:true};log(s,action,{assetId:a.id,requestId:r.requestId,receiptId:r.id,status:scenario});return done('仅查询核对原请求；未再次实施源操作',{id:r.id,receipt:r});
    }
    if(action==='file-add') {
      if(a.kind!=='documents')return reject('仅资料资产支持原始文件');const issue=availability(s,a);if(issue)return reject(issue);if(p.scenario==='failure'||p.scenario==='cancel')return reject(p.scenario==='cancel'?'示例上传已取消；未新增资料':'模拟上传失败；未新增资料');
      if(!str(p.name)||!str(p.content)||!str(p.scope))return reject('名称、原文和访问范围必填');if(!['text/plain','text/markdown','application/pdf','txt','md','pdf'].includes(p.type))return reject('示例仅支持文本、Markdown 和 PDF 原文资料');if(!Number.isFinite(Number(p.size))||Number(p.size)<=0||Number(p.size)>5*1024*1024)return reject('资料大小须为 1 B–5 MB');const src=find(s,'sources',a.sourceId);if(src.scope!=='all'&&p.scope!==src.scope)return reject('资料访问范围不能扩大来源授权');
      const existing=a.files.find(f=>f.name===p.name||p.documentId&&f.documentId===p.documentId);if(existing&&p.duplicate!=='version')return reject('资料标识重复；须明确选择新增源版本');
      let f;if(existing){f=existing;const history=clone({...f,history:[]});f.history.push(history);f.version++;Object.assign(f,{content:p.content,type:p.type,size:Number(p.size),scope:p.scope,status:'available',updatedAt:now()});}else{f={id:next(s,'file'),documentId:p.documentId||next(s,'document'),name:p.name,type:p.type,size:Number(p.size),content:p.content,scope:p.scope,version:1,status:'available',updatedAt:now(),history:[],simulated:true};a.files.push(f);}log(s,action,{assetId:a.id,fileId:f.id,version:f.version});return done('固定示例资料已添加；可追溯输入不代表知识索引完成',{id:f.id,file:f});
    }
    if(action==='file-status') {const f=a.files.find(x=>x.id===p.id);if(!f)return reject('资料不存在');if(!['available','unavailable'].includes(p.status))return reject('资料状态无效');if(p.newVersion){const issue=availability(s,a);if(issue)return reject(issue);f.history.push(clone({...f,history:[]}));f.version++;f.content=`${f.content}\n示例源版本 ${f.version} 更新。`;}f.status=p.status;f.updatedAt=now();log(s,action,{assetId:a.id,fileId:f.id,version:f.version});return done('资料来源状态及版本依据已更新',{id:f.id,file:f});}
    return reject('动作尚未实现或无效');
  }
  return {createDemo,dispatch,query,convert,dependencies};
});
