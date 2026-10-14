(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SharedState = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const D=typeof module==='object'&&module.exports?require('./shared-dsh.js'):globalThis.SharedDsh;
  const copy = v => JSON.parse(JSON.stringify(v));
  const actions = ['read', 'write', 'publish', 'manage'];
  const centres = {AI:'AI 中心',ONTO:'本体中心',DATA:'数据中心',APP:'应用中心'};
  const grant = (resourceId, acts, recordScope='all', hiddenFields=[], effect='allow') => ({resourceId,actions:acts,recordScope,hiddenFields,effect});
  const versioned = value => ({draft:copy(value),effective:copy(value),version:1,history:[]});
  function createDemo() {
    const role = (id,name,grants,builtin=false) => ({id,name,status:'active',builtin,...versioned({grants})});
    const policy = {name:'CRM 业务维护',resourceId:'app-crm',action:'write',mode:'manual',maxAmount:5000,confirmGroupId:'group-review',validMinutes:30};
    return {
      schemaVersion:1,revision:1,nextId:10,dsh:D.createConfig(),
      users:[
        {id:'user-admin',name:'周予安',email:'admin@example.test',status:'active',roleIds:['role-admin']},
        {id:'user-lin',name:'林知远',email:'lin@example.test',status:'active',roleIds:[]},
        {id:'user-chen',name:'陈雨禾',email:'chen@example.test',status:'active',roleIds:['role-operator']},
        {id:'user-wang',name:'王清和',email:'wang@example.test',status:'active',roleIds:['role-reader']}
      ],
      groups:[{id:'group-business',name:'业务团队',memberIds:['user-lin','user-chen'],roleIds:['role-reader']},{id:'group-review',name:'业务核对人',memberIds:['user-wang'],roleIds:[]}],
      actors:[{id:'agent-assistant',name:'业务分析助手',kind:'agent',status:'active',roleIds:['role-agent'],delegateId:''},{id:'service-sync',name:'CRM 同步服务',kind:'service',status:'active',roleIds:['role-service'],delegateId:'user-chen'}],
      resources:[{id:'app-crm',name:'客户协作应用',kind:'应用',centre:'APP'},{id:'object-customer',name:'客户对象 · 联系电话',kind:'对象 / 字段 / 记录',centre:'ONTO'},{id:'object-order',name:'订单对象',kind:'对象',centre:'ONTO'},{id:'source-crm',name:'CRM 数据源',kind:'数据源',centre:'DATA'},{id:'tool-update',name:'客户维护工具',kind:'工具',centre:'APP'},{id:'model-service',name:'企业模型服务',kind:'模型服务',centre:'AI'},{id:'platform',name:'平台公共配置',kind:'平台',centre:'SHARED'}],
      roles:[role('role-admin','平台管理员',[grant('*',actions)],true),role('role-reader','业务查看者',[grant('app-crm',['read']),grant('object-customer',['read'],'own',['phone']),grant('source-crm',['read'])]),role('role-operator','应用维护者',[grant('app-crm',['read','write']),grant('tool-update',['read','write'])]),role('role-agent','智能助手',[grant('app-crm',['read']),grant('object-customer',['read'],'own',['phone'])]),role('role-service','数据读取服务',[grant('source-crm',['read'])])],
      policies:[{id:'policy-crm',name:policy.name,status:'active',...versioned(policy)}],
      credentials:[{id:'credential-crm',name:'CRM 连接凭据',kind:'api',status:'active',version:1,subjectIds:['service-sync'],resourceIds:['source-crm'],history:[],consumers:[{id:'consumer-crm',name:'CRM 数据源',centre:'DATA',resourceId:'source-crm',acknowledgedVersion:1}],notifications:[]},{id:'credential-model',name:'企业模型凭据',kind:'api',status:'active',version:1,subjectIds:['agent-assistant'],resourceIds:['model-service'],history:[],consumers:[{id:'consumer-model',name:'企业模型服务',centre:'AI',resourceId:'model-service',acknowledgedVersion:1}],notifications:[]}],
      identity:versioned({method:'local',sessionMinutes:120}),
      settings:{...versioned({platformName:'MetaOntoOS',timezone:'Asia/Shanghai',language:'zh-CN',concurrency:5,notification:'in-app'}),overrides:[{centre:'AI',key:'concurrency',value:3,source:'AI 中心专业配置示例'}]},
      changes:[{id:'event-seed',at:'2026-10-14T09:00:00+08:00',action:'example',resource:'共享配置示例',detail:'已载入虚构成员与配置；等待体验反馈。',actor:'示例管理员'}]
    };
  }
  function checkIdentity(s, {subjectId,sessionAgeMinutes=0}) {
    const subject=[...s.users,...s.actors].find(u=>u.id===subjectId);
    if(!subject || subject.status!=='active') return {ok:false,reason:'主体不存在或已经停用'};
    if(!Number.isFinite(Number(sessionAgeMinutes)) || Number(sessionAgeMinutes)<0 || Number(sessionAgeMinutes)>=s.identity.effective.sessionMinutes) return {ok:false,reason:'模拟会话已失效，请重新登录'};
    return {ok:true,reason:'模拟身份有效',subject};
  }
  function roleIds(s,subject) { return [...new Set([...subject.roleIds,...s.groups.filter(g=>g.memberIds.includes(subject.id)).flatMap(g=>g.roleIds)])]; }
  function access(s,subject,r,ownerSubjectId=subject.id) {
    const roles=s.roles.filter(role=>role.status==='active'&&roleIds(s,subject).includes(role.id));
    const grants=roles.flatMap(role=>role.effective?.grants||[]).filter(g=>(g.resourceId===r.resourceId||g.resourceId==='*')&&g.actions.includes(r.action));
    const common={roles:roles.map(role=>role.name),scope:'none',hiddenFields:[]};
    if(grants.some(g=>g.effect==='deny')) return {...common,ok:false,reason:'匹配显式拒绝规则'};
    const allows=grants.filter(g=>g.effect==='allow');
    if(!allows.length) return {...common,ok:false,reason:'当前资源与动作没有授权'};
    const applicable=allows.filter(g=>g.recordScope==='all'||(g.recordScope==='own'&&r.ownerId===ownerSubjectId));
    if(!applicable.length) return {...common,ok:false,reason:'记录不在当前允许范围'};
    return {...common,ok:true,reason:'访问检查通过',scope:applicable.some(g=>g.recordScope==='all')?'all':'own',hiddenFields:[...new Set(applicable.flatMap(g=>g.hiddenFields))]};
  }
  function evaluate(s,r) {
    const deny = (reason,extra={}) => ({decision:'deny',access:false,reason,roles:[],scope:'none',hiddenFields:[],policyVersion:null,...extra});
    if(!actions.includes(r.action)||!s.resources.some(x=>x.id===r.resourceId))return deny('资源或动作未登记');
    const identity=checkIdentity(s,r); if(!identity.ok)return deny(identity.reason);
    const delegateId=identity.subject.kind?(r.delegateId||identity.subject.delegateId):null;
    const delegate=identity.subject.kind?s.users.find(u=>u.id===delegateId&&u.status==='active'):null;
    if(identity.subject.kind&&!delegate)return deny('服务或 Agent 需要有效的人员委托人');
    let result=access(s,identity.subject,r,delegate?.id||identity.subject.id); if(!result.ok)return deny(result.reason,result);
    if(identity.subject.kind) {
      const delegated=access(s,delegate,r); if(!delegated.ok)return deny('委托人：'+delegated.reason,{roles:[...result.roles,...delegated.roles]});
      result={...result,roles:[...new Set([...result.roles,...delegated.roles])],scope:result.scope==='all'&&delegated.scope==='all'?'all':'own',hiddenFields:[...new Set([...result.hiddenFields,...delegated.hiddenFields])],delegateName:delegate.name};
    }
    const base={...result,access:true,decision:'allow',policyVersion:null};
    if(r.action!=='write')return {...base,reason:'访问允许；实际提供者仍需在操作时复核'};
    if(!Number.isFinite(Number(r.amount))||Number(r.amount)<0)return deny('动作金额必须是非负有效数值',{access:true});
    const matches=s.policies.filter(p=>p.status==='active'&&p.effective?.resourceId===r.resourceId&&p.effective?.action===r.action);
    if(matches.length!==1)return deny(matches.length?'存在冲突的执行策略，需核对':'没有当前有效执行策略',{access:true,roles:result.roles});
    const policy=matches[0], p=policy.effective;
    if(p.mode==='auto'&&Number(r.amount)<=p.maxAmount)return {...base,reason:'符合当前预授权条件；由应用组织执行并关联实际结果',policyVersion:policy.version,policyId:policy.id};
    const group=s.groups.find(g=>g.id===p.confirmGroupId), reviewers=s.users.filter(u=>u.status==='active'&&group?.memberIds.includes(u.id));
    if(!reviewers.length)return deny('确认组没有有效成员，无法进入执行确认',{access:true,roles:result.roles,policyVersion:policy.version});
    return {...base,decision:'confirm',reason:p.mode==='auto'?'超出预授权条件，需要应用中心组织人工确认':'需要应用中心组织本次人工确认',policyVersion:policy.version,policyId:policy.id,confirmation:{groupName:group.name,reviewers:reviewers.map(u=>u.name),validMinutes:p.validMinutes}};
  }
  function credentialCheck(s,r) {
    const c=s.credentials.find(c=>c.id===r.id); if(!c||c.status!=='active')return {ok:false,reason:'凭据引用不存在、停用或失效'};
    if(!checkIdentity(s,{subjectId:r.subjectId}).ok)return {ok:false,reason:'使用主体不存在或停用'};
    if(!c.subjectIds.includes(r.subjectId)||!c.resourceIds.includes(r.resourceId))return {ok:false,reason:'主体或资源不在引用允许范围'};
    return {ok:true,version:c.version,reason:'模拟凭据引用可用；业务授权需要单独判断'};
  }
  function resolveSetting(s,centre,key) {
    const override=s.settings.overrides.find(o=>o.centre===centre&&o.key===key);
    return override?{value:override.value,source:'centre',sourceName:override.source}:{value:s.settings.effective[key],source:'global',sourceName:'平台公共默认值 v'+s.settings.version};
  }
  function normalize(state){const next=copy(state);if(!Object.hasOwn(next,'dsh'))next.dsh=D.createConfig();return next;}
  function dispatch(original,action,p={},context={}) {
    const reject = message => ({ok:false,state:original,message});
    if(context.role && context.role!=='admin')return reject('只读身份不能修改共享配置');
    if(context.saveFailure)return reject('模拟保存失败；原配置与输入均保留');
    if(action.endsWith('-apply')&&context.applyFailure)return reject('模拟应用失败；当前生效版本保持原样');
    const s=copy(original), fail=message=>{throw new Error(message);};
    const text=(v,label)=>{const t=String(v||'').trim();if(!t||t.length>100)fail(label+'必填且不超过 100 字');return t;};
    const validIds=(ids,items)=>{if(!Array.isArray(ids)||ids.some(id=>!items.some(i=>i.id===id)))fail('引用不存在，请重新核对');return [...new Set(ids)];};
    const get=(list,id)=>{const item=list.find(x=>x.id===id);if(!item)fail('记录不存在，请重新读取');return item;};
    const newId=prefix=>prefix+'-'+s.nextId++;
    const apply=item=>{if(!item.draft)fail('没有可生效草稿');if(item.effective)item.history.unshift({...copy(item.effective),version:item.version});item.effective=copy(item.draft);item.version++;};
    let id=p.id, item, detail='配置已更新';
    try {
      if(action==='dsh-save') {
        if(Object.keys(p).some(k=>!['id','enabled'].includes(k)))fail('功能开关只接受功能标识与布尔值');
        const proposal=D.propose(s.dsh.draft,p.id,p.enabled);if(!proposal.ok)fail(proposal.reason);
        s.dsh.draft=proposal.flags;item={name:D.byId(p.id).name};detail='已保存 dsh 功能草稿；尚未改变生效版本';
      } else if(action==='dsh-apply') {
        const valid=D.validate(s.dsh.draft);if(!valid.ok)fail(valid.reason);
        apply(s.dsh);item={name:'dsh 功能开关'};detail='dsh 开关已在本地示例生效；运行时尚未对接';
      } else if(['user-save','actor-save'].includes(action)) {
        const actor=action==='actor-save', list=actor?s.actors:s.users; item=id?get(list,id):null;
        const value={id:id||newId(actor?'actor':'user'),name:text(p.name,'名称'),status:item?.status||'active',roleIds:validIds(p.roleIds||[],s.roles)};
        if(actor) { if(!['agent','service'].includes(p.kind))fail('身份类型无效');value.kind=p.kind;value.delegateId=p.delegateId||'';if(value.delegateId&&!s.users.some(u=>u.id===value.delegateId&&u.status==='active'))fail('委托人无效'); }
        else { value.email=text(p.email,'邮箱').toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)||list.some(u=>u.id!==id&&u.email===value.email))fail('邮箱格式无效或重复');validIds(p.groupIds||[],s.groups); }
        if(item)Object.assign(item,value);else list.push(value);id=value.id;
        if(!actor)for(const g of s.groups){g.memberIds=g.memberIds.filter(x=>x!==id);if((p.groupIds||[]).includes(g.id))g.memberIds.push(id);}
      } else if(['user-status','actor-status','user-delete','actor-delete'].includes(action)) {
        const list=action.startsWith('user')?s.users:s.actors;item=get(list,id);
        if(action.endsWith('status')){if(!['active','disabled'].includes(p.status))fail('状态无效');item.status=p.status;}
        else {if(s.actors.some(a=>a.delegateId===id)||s.credentials.some(c=>c.subjectIds.includes(id)))fail('该身份存在委托或凭据引用，先处理依赖');list.splice(list.indexOf(item),1);for(const g of s.groups)g.memberIds=g.memberIds.filter(x=>x!==id);}
      } else if(action==='group-save') {
        item=id?get(s.groups,id):null; const value={id:id||newId('group'),name:text(p.name,'用户组名称'),memberIds:validIds(p.memberIds||[],s.users),roleIds:validIds(p.roleIds||[],s.roles)};
        if(item)Object.assign(item,value);else s.groups.push(value);id=value.id;
      } else if(action==='group-delete') {
        item=get(s.groups,id);if(s.policies.some(policy=>policy.effective?.confirmGroupId===id||policy.draft?.confirmGroupId===id))fail('该组仍被执行确认策略引用');s.groups.splice(s.groups.indexOf(item),1);
      } else if(action==='role-save') {
        item=id?get(s.roles,id):null;if(item?.builtin)fail('系统管理员角色受保护');
        if(!s.resources.some(r=>r.id===p.resourceId)||!Array.isArray(p.actions)||!p.actions.length||p.actions.some(a=>!actions.includes(a))||!['all','own'].includes(p.recordScope)||!['allow','deny'].includes(p.effect))fail('资源、动作或授权范围无效');
        if(p.hiddenFields?.some(f=>f!=='phone'))fail('未知字段');
        const previous=item?.draft?.grants||[],updated=grant(p.resourceId,[...new Set(p.actions)],p.recordScope,p.hiddenFields||[],p.effect);
        const value={grants:previous.some(g=>g.resourceId===p.resourceId)?previous.map(g=>g.resourceId===p.resourceId?updated:g):[...previous,updated]};
        if(item){item.name=text(p.name,'角色名称');item.draft=value;}else {id=newId('role');s.roles.push({id,name:text(p.name,'角色名称'),status:'active',builtin:false,draft:value,effective:null,version:0,history:[]});}
        detail='已保存角色草稿；当前授权保持原样';
      } else if(['role-apply','role-status','role-delete'].includes(action)) {
        item=get(s.roles,id);if(item.builtin)fail('系统管理员角色受保护');
        if(action==='role-apply'){apply(item);detail='角色已模拟生效；后续试算采用当前授权';}
        if(action==='role-status'){if(!['active','disabled'].includes(p.status))fail('状态无效');item.status=p.status;}
        if(action==='role-delete'){if([...s.users,...s.actors,...s.groups].some(u=>u.roleIds.includes(id)))fail('角色仍有人员、组或执行身份分配');s.roles.splice(s.roles.indexOf(item),1);}
      } else if(action==='policy-save') {
        item=id?get(s.policies,id):null;
        if(!s.resources.some(r=>r.id===p.resourceId)||p.action!=='write'||!['manual','auto'].includes(p.mode)||!s.groups.some(g=>g.id===p.confirmGroupId)||!Number.isFinite(Number(p.maxAmount))||Number(p.maxAmount)<0||!Number.isInteger(Number(p.validMinutes))||Number(p.validMinutes)<1||Number(p.validMinutes)>120)fail('执行条件、确认组或有效期无效');
        const value={name:text(p.name,'策略名称'),resourceId:p.resourceId,action:'write',mode:p.mode,maxAmount:Number(p.maxAmount),confirmGroupId:p.confirmGroupId,validMinutes:Number(p.validMinutes)};
        if(item){item.name=value.name;item.draft=value;}else{id=newId('policy');s.policies.push({id,name:value.name,status:'active',draft:value,effective:null,version:0,history:[]});}
        detail='已保存执行策略草稿；不会生成业务确认';
      } else if(['policy-apply','policy-status','policy-delete'].includes(action)) {
        item=get(s.policies,id);
        if(action==='policy-apply'){if(s.policies.some(x=>x.id!==id&&x.status==='active'&&x.effective?.resourceId===item.draft.resourceId&&x.effective?.action===item.draft.action))fail('同一资源动作已有有效策略，先核对或停用');apply(item);detail='策略已模拟生效；应用需在执行时重新核对';}
        if(action==='policy-status'){if(!['active','disabled'].includes(p.status))fail('状态无效');if(p.status==='active'&&s.policies.some(x=>x.id!==id&&x.status==='active'&&x.effective?.resourceId===item.effective?.resourceId&&x.effective?.action===item.effective?.action))fail('策略与当前有效策略冲突');item.status=p.status;}
        if(action==='policy-delete'){if(item.status==='active'&&item.effective)fail('先停用已生效策略，再核对删除');s.policies.splice(s.policies.indexOf(item),1);}
      } else if(action==='credential-save') {
        if(['secret','token','password','apiKey','material'].some(k=>k in p))fail('原型不接受真实凭据材料，请选择固定模拟材料');
        item=id?get(s.credentials,id):null;if(!['api','password','certificate'].includes(p.kind)||(!item&&!['sample-api','sample-password','sample-certificate'].includes(p.fixture)))fail('请选择固定模拟材料');
        const value={name:text(p.name,'凭据名称'),kind:p.kind,subjectIds:validIds(p.subjectIds||[],[...s.users,...s.actors]),resourceIds:validIds(p.resourceIds||[],s.resources)};
        if(!value.subjectIds.length||!value.resourceIds.length)fail('必须限定至少一个使用主体和资源');
        if(item){Object.assign(item,value);for(const c of item.consumers){if(!item.resourceIds.includes(c.resourceId))fail('不能移除已有消费者的绑定资源');}notify(item);}
        else {id=newId('credential');s.credentials.push({id,...value,status:'active',version:1,history:[],consumers:[],notifications:[]});}
      } else if(['credential-rotate','credential-status','credential-delete','credential-ack'].includes(action)) {
        item=get(s.credentials,id);
        if(action==='credential-rotate'){item.history.unshift({version:item.version,status:item.status});item.version++;item.status='active';notify(item);detail='已模拟轮换；责任中心待核对';}
        if(action==='credential-status'){if(!['active','disabled','expired'].includes(p.status))fail('凭据状态无效');item.status=p.status;notify(item);detail='状态已更新；责任中心待核对';}
        if(action==='credential-delete'){if(item.consumers.length)fail('凭据仍有专业配置引用；可停用后核对影响');s.credentials.splice(s.credentials.indexOf(item),1);}
        if(action==='credential-ack'){const consumer=get(item.consumers,p.consumerId);consumer.acknowledgedVersion=item.version;for(const n of item.notifications.filter(n=>n.consumerId===consumer.id&&n.status==='pending'))n.status='acknowledged';detail='责任中心已模拟核对当前引用与状态';}
      } else if(['settings-save','identity-save'].includes(action)) {
        item=action==='settings-save'?s.settings:s.identity;
        if(action==='settings-save'){
          if(!['Asia/Shanghai','UTC'].includes(p.timezone)||!['zh-CN','en'].includes(p.language)||!['in-app','off'].includes(p.notification)||!Number.isInteger(Number(p.concurrency))||Number(p.concurrency)<1||Number(p.concurrency)>50)fail('公共参数格式或运行限额无效');
          item.draft={platformName:text(p.platformName,'平台名称'),timezone:p.timezone,language:p.language,concurrency:Number(p.concurrency),notification:p.notification};
        } else {if(!['local','enterprise'].includes(p.method)||!Number.isInteger(Number(p.sessionMinutes))||Number(p.sessionMinutes)<15||Number(p.sessionMinutes)>480)fail('身份方式或会话有效期无效');item.draft={method:p.method,sessionMinutes:Number(p.sessionMinutes)};}
        detail='已保存配置草稿；尚未改变当前生效值';
      } else if(['settings-apply','identity-apply'].includes(action)) {apply(action==='settings-apply'?s.settings:s.identity);detail='配置已模拟立即生效；保留旧版记录';}
      else fail('不支持此管理操作');
      const administrators=s.users.filter(u=>u.status==='active'&&roleIds(s,u).includes('role-admin'));
      if(!administrators.length)fail('必须保留至少一位有效平台管理员');
      s.revision++;
      s.changes.unshift({id:newId('event'),at:new Date().toISOString(),action,resource:item?.name||p.name||id||'公共配置',detail,actor:'示例管理员'});
      return {ok:true,state:s,id,message:'模拟操作完成 · '+detail};
    } catch(error) {return reject(error.message);}
    function notify(credential) {for(const c of credential.consumers)credential.notifications.unshift({consumerId:c.id,centre:c.centre,version:credential.version,status:'pending'});}
  }
  return Object.freeze({createDemo,dispatch,evaluate,credentialCheck,checkIdentity,resolveSetting,normalize,roleIds,centres});
});
